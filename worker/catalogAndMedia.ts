/**
 * Cloudflare D1 Catalog Read-Cache & Cloudflare Edge Cache Media Proxy
 *
 * - D1 binding: `CATALOG_DB` (bexobd-catalog)
 * - KV binding: `CATALOG_SNAPSHOT_KV` (bexobd-catalog-snapshots, gzip + chunked manifest)
 * - All public category & product images use Cloudflare Cache API (`caches.default`)
 * - Supabase stays restricted to Auth, Orders, Wallet, and Admin source writes.
 * - Security:
 *   - `cost_price` is never synced into D1 or returned by any storefront endpoint.
 *   - Guest/unauthenticated product responses strip ALL reseller-only pricing fields
 *     in both D1 cache and fallback paths.
 *   - Media proxies validate URLs strictly against host/bucket allowlists + SSRF IP checks.
 */

import { CANONICAL_HOST, PUBLIC_INDEXABLE_ROUTES, normalizeSiteOrigin } from '../src/data/seoRoutes';
import { buildSitemapXml, type SitemapProductInput } from '../src/lib/sitemapBuilder';
import {
  groupProductsIntoPosts,
  paginateGroupedPosts,
  type GroupedPostRecord,
} from '../src/lib/postGrouping';
import {
  compareProductSearchTieBreaker,
  computeProductSearchRank,
  isProductOutOfStock,
  normalizeCategoryDisplayName,
  parseEpochMs,
  reconcileStockFields,
  slugMatchesSegment,
} from '../shared/catalogQuery';

export interface D1ResultLike<T = Record<string, unknown>> {
  results?: T[];
  success?: boolean;
  meta?: {
    changes?: number;
    rows_read?: number;
    rows_written?: number;
    duration?: number;
    last_row_id?: number;
    changed_db?: boolean;
    size_after?: number;
  };
}

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  all<T = Record<string, unknown>>(): Promise<D1ResultLike<T>>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<D1ResultLike>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  batch(statements: D1PreparedStatementLike[]): Promise<D1ResultLike[]>;
  exec(query: string): Promise<unknown>;
}

export interface KVNamespaceLike {
  get(
    key: string,
    options?: 'text' | 'arrayBuffer' | 'json' | { type?: 'text' | 'arrayBuffer' | 'json'; cacheTtl?: number }
  ): Promise<any>;
  put(
    key: string,
    value: string | ArrayBuffer | ArrayBufferView,
    options?: { expirationTtl?: number; metadata?: Record<string, unknown> }
  ): Promise<void>;
  delete?(key: string): Promise<void>;
  list?(options?: {
    prefix?: string;
    cursor?: string;
    limit?: number;
  }): Promise<{
    keys: Array<{ name: string; expiration?: number; metadata?: unknown }>;
    list_complete: boolean;
    cursor?: string;
  }>;
}

export interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
}

export interface AssetsBindingLike {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface CatalogMediaEnv {
  ASSETS?: AssetsBindingLike;
  CATALOG_DB?: D1DatabaseLike;
  CATALOG_SNAPSHOT_KV?: KVNamespaceLike;
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_ANON_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  CATALOG_AUTO_SYNC_ENABLED?: string;
  CATALOG_MANUAL_SYNC_ENABLED?: string;
}

export interface CatalogSnapshotManifest {
  version: string;
  hash: string;
  generated_at: string;
  encoding: 'gzip' | 'identity';
  chunk_count: number;
  chunk_keys: string[];
  uncompressed_bytes: number;
  compressed_bytes: number;
  total_active_products: number;
}

export interface CatalogPublicSnapshot {
  version: string;
  hash: string;
  generated_at: string;
  snapshot_format?: 'slim-v1';
  total_active_products: number;
  products: Array<Record<string, any>>;
  categories: Array<Record<string, any>>;
  subcategories: Array<Record<string, any>>;
  category_counts: Array<{ category_id: string | null; product_count: number }>;
  banners: Array<Record<string, any>>;
  public_settings: Record<string, any>;
  versions: Record<string, number>;
}

export interface SupabaseRuntimeConfig {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
}

export const CATALOG_AUTO_SYNC_ENABLED = false; // Default OFF — Phase 3 forbids automatic/cron Supabase sync
export function isCatalogAutoSyncEnabled(
  env?: Pick<CatalogMediaEnv, 'CATALOG_AUTO_SYNC_ENABLED'>
): boolean {
  if (!CATALOG_AUTO_SYNC_ENABLED) {
    return false;
  }
  const raw = String(env?.CATALOG_AUTO_SYNC_ENABLED ?? '').trim().toLowerCase();
  return raw === 'true' || raw === '1';
}
export const CATALOG_SYNC_TTL_MS = 15 * 60 * 1000; // Retained for informational status only — never triggers auto-sync
export const CATALOG_INCREMENTAL_OVERLAP_MS = 60 * 1000; // 60s overlap window on updated_at > last_successful_sync queries
export const CATALOG_DELETE_RECONCILE_INTERVAL_MS = 24 * 60 * 60 * 1000; // Lightweight ID-only delete reconciliation at most once daily
export const D1_DAILY_WRITE_GUARD_LIMIT = 90_000; // Stop safely before Cloudflare D1 free 100,000 rows written/day limit
export const D1_DEFAULT_MAX_ROWS_PER_RUN = 15_000; // Per-run row write cap to prevent runaway syncs
export const D1_DEFAULT_MAX_REQUESTS_PER_RUN = 40; // Per-run upstream Supabase request cap
const D1_DAILY_DATA_WRITE_CEILING = D1_DAILY_WRITE_GUARD_LIMIT - 15; // Reserve 15 writes to persist sync_meta guard counters cleanly
const PRODUCT_SYNC_PAGE_SIZE = 1000; // PostgREST standard page size
const MAX_PRODUCT_SYNC_PAGES = 250; // Safety cap for keyset pagination (up to 250,000 products)
const D1_ROWS_PER_MULTI_INSERT = 10; // Safely under D1's 100 bound params/statement limit
const D1_STATEMENTS_PER_BATCH = 100;
const D1_DELETE_IN_CHUNK_SIZE = 50;
const D1_MAX_ESTIMATED_WRITES_PER_PRODUCT = 6; // 1 row + PK + active_sort + slug + code_lower indexes
const D1_MAX_ESTIMATED_WRITES_PER_CATEGORY = 2; // 1 row + 1 index
const D1_MAX_ESTIMATED_WRITES_PER_BANNER = 1;
const D1_MAX_ESTIMATED_WRITES_PER_SETTING = 1;
const MAX_MEDIA_IMAGE_BYTES = 15 * 1024 * 1024; // 15MB safety cap per proxied image
const EDGE_IMAGE_CACHE_CONTROL = 'public, max-age=604800, s-maxage=2592000, stale-while-revalidate=86400';
export const CATALOG_EDGE_CACHE_CONTROL =
  'public, max-age=60, s-maxage=300, stale-while-revalidate=86400, stale-if-error=604800';
export const CATALOG_SNAPSHOT_PRIMARY_MANIFEST_KEY = 'catalog/public_snapshot_v1.manifest.json';
export const CATALOG_SNAPSHOT_LAST_GOOD_MANIFEST_KEY = 'catalog/public_snapshot_last_good.manifest.json';
export const CATALOG_SNAPSHOT_PRIMARY_CHUNK_PREFIX = 'catalog/public_snapshot_v1.chunk.';
export const CATALOG_SNAPSHOT_LAST_GOOD_CHUNK_PREFIX = 'catalog/public_snapshot_last_good.chunk.';
export const CATALOG_LAST_CRON_STATUS_KEY = 'catalog/last_cron_status.json';
export const CATALOG_KV_MAX_VALUE_BYTES = 25 * 1024 * 1024; // Cloudflare KV 25 MiB hard cap
export const CATALOG_KV_SAFE_CHUNK_BYTES = 20 * 1024 * 1024; // 20 MiB safe chunk threshold
export const CATALOG_SNAPSHOT_STALE_CACHE_URL = 'https://cache.bexobd.online/internal/catalog-snapshot-stale.json';
export const CATALOG_SNAPSHOT_META_CACHE_URL = 'https://cache.bexobd.online/internal/catalog-snapshot-version.json';
export const CATALOG_STALE_MAX_AGE_S = 604800; // 7 days stale-if-error retention
export const CATALOG_SNAPSHOT_SELF_HEAL_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24h self-heal threshold

// Strict storefront product columns — NEVER includes internal `cost_price`.
const STOREFRONT_PRODUCT_COLUMNS =
  'id, name, slug, code, category_id, image_url, reseller_price, regular_price, stock_status, is_new, is_boosting, is_top_selling, is_verified, unit, rating, sort_order, stock_quantity, sizes, colors, is_active, gallery, description, post_group_key, created_at, updated_at';

// Slim public snapshot columns — excludes `cost_price`, `reseller_price`, AND heavy `gallery` / `description`.
const PUBLIC_SNAPSHOT_PRODUCT_COLUMNS =
  'id, name, slug, code, category_id, image_url, regular_price, stock_status, is_new, is_boosting, is_top_selling, is_verified, unit, rating, sort_order, stock_quantity, sizes, colors, is_active, post_group_key, created_at, updated_at';

export const SLIM_LIST_PRODUCT_FIELDS = [
  'id',
  'name',
  'slug',
  'code',
  'category_id',
  'image_url',
  'regular_price',
  'stock_status',
  'stock_quantity',
  'is_new',
  'is_boosting',
  'is_top_selling',
  'is_verified',
  'unit',
  'rating',
  'sort_order',
  'sizes',
  'colors',
  'is_active',
  'post_group_key',
  'created_at',
  'updated_at',
] as const;

const CATEGORY_COLUMNS = 'id, name, slug, sort_order, is_active, updated_at';
const CATEGORY_COLUMNS_FALLBACK = 'id, name, slug';
const SUBCATEGORY_COLUMNS = 'sub_id, main_id, name, image, sort_order, is_main, is_active, updated_at';
const SUBCATEGORY_COLUMNS_FALLBACK = 'sub_id, main_id, name, image, is_main';

const PUBLIC_VIDEO_SETTING_IDS = [
  'site_social_settings',
  'homepage_about_video',
  'telegram_support',
  'whatsapp_support',
  'site_entry_popup',
  'site_announcement_ticker',
  'delivery_charge_settings',
  'add_account_options',
  'global_payment_settings',
  'passive_income_settings',
  'ecommerce_website_packages',
  'ecommerce_website_config',
  'category_groups_config',
  'course',
];

// All reseller-only / internal pricing keys stripped for guest/unauthenticated callers.
const SENSITIVE_PRICE_FIELDS = [
  'reseller_price',
  'cost_price',
  'wholesale_price',
  'purchase_price',
  'buying_price',
  'supplier_price',
  'admin_price',
] as const;

// Strict allowlist of PUBLIC image buckets only (never private/user document buckets).
const ALLOWED_PUBLIC_IMAGE_BUCKETS = new Set([
  'products',
  'site-assets',
  'banners',
  'categories',
  'logos',
]);

const ALLOWED_IMAGE_EXT_REGEX = /\.(webp|png|jpe?g|gif|avif|svg|ico)$/i;
const SAFE_OBJECT_PATH_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9._/@+() ~-]*$/;
const SUPABASE_OBJECT_PATH_REGEX = /\/storage\/v1\/object\/(?:public|render\/image\/public)\/([^/?#]+)\/([^?#]+)/i;
const INLINE_SUPABASE_STORAGE_REGEX = /https?:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/(?:public|render\/image\/public)\/([^/?#\s"'<>]+)\/([^?\s"'<>#]+)(?:\?[^\s"'<>#]*)?/gi;

export type CatalogSyncMode = 'incremental' | 'full';
export type CatalogSyncScope = 'products' | 'categories' | 'banners' | 'settings';

let d1SchemaReady = false;
let syncInFlight: Promise<CatalogSyncResult> | null = null;
let d1WriteLimitBlockedUntilMs = 0;
let d1WriteLimitBlockedDateUtc = '';
let d1WriteLimitBlockedReason = '';

export interface PerTableSyncStatus {
  count: number;
  last_sync_at: string | null;
  error: string | null;
}

export interface TableSyncStats {
  source_count: number;
  rows_read: number;
  inserted: number;
  updated: number;
  deleted: number;
  rows_changed: number;
  rows_written: number;
  skipped_unchanged: number;
  guard_stopped?: boolean;
  error: string | null;
}

export interface D1WriteGuardStatus {
  date_utc: string;
  rows_written_today: number;
  limit: number;
  remaining: number;
  blocked: boolean;
  blocked_reason: string | null;
  reset_at_utc: string;
}

export interface CatalogSyncResult {
  success: boolean;
  sync_status: 'ok' | 'partial' | 'error' | 'blocked';
  mode: CatalogSyncMode;
  counts: {
    products: number;
    categories: number;
    subcategories: number;
    banners: number;
    public_settings?: number;
  };
  rows_read: number;
  rows_changed: number;
  rows_written: number;
  skipped_unchanged: number;
  meta_rows_written: number;
  guard_stopped?: boolean;
  daily_guard: D1WriteGuardStatus;
  table_stats?: {
    products: TableSyncStats;
    categories: TableSyncStats;
    subcategories: TableSyncStats;
    banners: TableSyncStats;
    public_settings: TableSyncStats;
  };
  per_table?: {
    products: PerTableSyncStatus;
    categories: PerTableSyncStatus;
    subcategories: PerTableSyncStatus;
    banners: PerTableSyncStatus;
    public_settings?: PerTableSyncStatus;
  };
  last_sync_at: string | null;
  source: 'supabase_to_d1' | 'supabase_to_kv';
  snapshot_published?: boolean;
  snapshot_version?: string | null;
  snapshot_hash?: string | null;
  snapshot_bytes?: number;
  snapshot_compressed_bytes?: number;
  snapshot_chunk_count?: number;
  snapshot_encoding?: 'gzip' | 'identity';
  kv_writes?: number;
  d1_quota_blocked?: boolean;
  requests_made?: number;
  error?: string;
}

function getEdgeCache(): Cache | null {
  try {
    const cachesApi = (globalThis as unknown as { caches?: { default?: Cache } }).caches;
    return cachesApi?.default || null;
  } catch {
    return null;
  }
}

function buildEdgeCacheKey(requestUrl: string | URL): Request {
  return new Request(typeof requestUrl === 'string' ? requestUrl : requestUrl.toString(), {
    method: 'GET',
  });
}

function makeJsonResponse(
  data: unknown,
  status: number,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...extraHeaders,
    },
  });
}

/**
 * Strips all reseller-only and internal cost fields for guest/unauthenticated callers.
 * Never mutates the original cached object.
 */
export function stripResellerPricingForGuest<T extends Record<string, any>>(row: T): Record<string, any> {
  if (!row || typeof row !== 'object') return row;
  const copy: Record<string, any> = { ...row };
  for (const field of SENSITIVE_PRICE_FIELDS) {
    if (field in copy) {
      delete copy[field];
    }
  }
  return copy;
}

/**
 * Strips internal cost_price even for authenticated resellers (cost_price is admin-edit only).
 */
function stripInternalCostOnly<T extends Record<string, any>>(row: T): Record<string, any> {
  if (!row || typeof row !== 'object') return row;
  if (!('cost_price' in row)) return row;
  const copy: Record<string, any> = { ...row };
  delete copy.cost_price;
  return copy;
}

export type PublicMediaRouteKind = 'banner' | 'category' | 'product';

function parseSupabaseStoragePartsFromUrl(
  rawUrl: string,
  supabaseConfig?: SupabaseRuntimeConfig
): { bucket: string; objectPath: string } | null {
  if (!rawUrl || !rawUrl.toLowerCase().includes('supabase.co')) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    if (!host.endsWith('.supabase.co')) return null;
    if (supabaseConfig && host !== getConfiguredSupabaseHostname(supabaseConfig)) {
      return null;
    }
    const match = parsed.pathname.match(SUPABASE_OBJECT_PATH_REGEX);
    if (!match) return null;
    const bucket = decodeURIComponent(match[1]).trim();
    const rawObjectPath = decodeURIComponent(match[2]).trim().replace(/^\/+|\/+$/g, '');
    if (
      !ALLOWED_PUBLIC_IMAGE_BUCKETS.has(bucket) ||
      !rawObjectPath ||
      rawObjectPath.includes('..') ||
      rawObjectPath.includes('\\') ||
      rawObjectPath.includes('//') ||
      rawObjectPath.includes('\0') ||
      !SAFE_OBJECT_PATH_REGEX.test(rawObjectPath)
    ) {
      return null;
    }
    const encodedObjectPath = rawObjectPath
      .split('/')
      .filter(Boolean)
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    return { bucket, objectPath: encodedObjectPath };
  } catch {
    return null;
  }
}

function unwrapLegacyProxyMediaUrl(rawUrl: string): string {
  let current = String(rawUrl || '').trim();
  if (!current) return '';

  for (let depth = 0; depth < 3; depth++) {
    if (
      current.includes('/api/media/banner?') ||
      current.includes('/api/media/category?') ||
      current.includes('/api/media/product?') ||
      current.includes('/api/image-proxy?') ||
      current.includes('wsrv.nl/')
    ) {
      try {
        const parsed = new URL(current, CANONICAL_HOST);
        const inner = parsed.searchParams.get('url');
        if (inner && inner.trim() && inner.trim() !== current) {
          current = inner.trim();
          continue;
        }
      } catch {
        break;
      }
    }
    break;
  }

  return current;
}

function isRemoteAllowlistedImageHost(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'bexobd.com' ||
      host.endsWith('.bexobd.com') ||
      host === 'merrono.com' ||
      host.endsWith('.merrono.com') ||
      host === 'shopbasebd.com' ||
      host.endsWith('.shopbasebd.com') ||
      host === 'lh3.googleusercontent.com' ||
      host === 'dl.dropboxusercontent.com' ||
      host === 'dropbox.com' ||
      host === 'www.dropbox.com'
    );
  } catch {
    return false;
  }
}

/**
 * Rewrites any public catalog media URL into a first-party Cloudflare `/api/media/...` route.
 * Never exposes `supabase.co` anywhere in public JSON payloads or `?url=` query strings.
 */
export function rewritePublicMediaUrl(
  rawUrl: unknown,
  kind: PublicMediaRouteKind,
  supabaseConfig?: SupabaseRuntimeConfig
): string {
  if (typeof rawUrl !== 'string') return '';
  let current = unwrapLegacyProxyMediaUrl(rawUrl);
  if (!current) return '';

  if (current.startsWith('data:') || current.startsWith('blob:')) {
    return current;
  }
  if (current.startsWith('//')) {
    current = `https:${current}`;
  }

  // Canonicalize /cdn/images/:bucket/:objectPath or /api/media/{category|banner|product/sb}/...
  const existingPathMatch = current.match(
    /^(?:https?:\/\/(?:www\.)?bexobd\.online)?\/(?:cdn\/images|api\/media\/(?:banner|category|product\/sb))\/([^/?#]+)\/([^?#]+)/i
  );
  if (existingPathMatch) {
    const bucket = existingPathMatch[1].trim();
    const obj = existingPathMatch[2].trim();
    if (ALLOWED_PUBLIC_IMAGE_BUCKETS.has(bucket) && obj && !obj.includes('..')) {
      if (kind === 'banner') return `/api/media/banner/${bucket}/${obj}`;
      if (kind === 'category') return `/api/media/category/${bucket}/${obj}`;
      return `/api/media/product/sb/${bucket}/${obj}`;
    }
    return '';
  }

  if (current.startsWith('/') && !current.startsWith('//')) {
    return current.toLowerCase().includes('supabase.co') ? '' : current;
  }

  const sb = parseSupabaseStoragePartsFromUrl(current, supabaseConfig);
  if (sb) {
    if (kind === 'banner') return `/api/media/banner/${sb.bucket}/${sb.objectPath}`;
    if (kind === 'category') return `/api/media/category/${sb.bucket}/${sb.objectPath}`;
    return `/api/media/product/sb/${sb.bucket}/${sb.objectPath}`;
  }

  // Never leak any non-allowlisted or unrecognized supabase.co URL in public payloads
  if (current.toLowerCase().includes('supabase.co')) {
    return '';
  }

  if (isRemoteAllowlistedImageHost(current)) {
    const baseRoute =
      kind === 'banner'
        ? '/api/media/banner'
        : kind === 'category'
          ? '/api/media/category'
          : '/api/media/product';
    return `${baseRoute}?url=${encodeURIComponent(current)}`;
  }

  return current;
}

function scrubInlineSupabaseUrls(
  text: string,
  kind: PublicMediaRouteKind,
  supabaseConfig?: SupabaseRuntimeConfig
): string {
  if (!text || !text.toLowerCase().includes('supabase.co')) return text;
  let replaced = text.replace(INLINE_SUPABASE_STORAGE_REGEX, (fullMatch) => {
    const sb = parseSupabaseStoragePartsFromUrl(fullMatch, supabaseConfig);
    if (!sb) return '';
    if (/\.(mp4|webm|mov|m4v)(\?|$)/i.test(sb.objectPath)) {
      return `/api/media/video/${sb.bucket}/${sb.objectPath}`;
    }
    if (kind === 'banner') return `/api/media/banner/${sb.bucket}/${sb.objectPath}`;
    if (kind === 'category') return `/api/media/category/${sb.bucket}/${sb.objectPath}`;
    return `/api/media/product/sb/${sb.bucket}/${sb.objectPath}`;
  });
  if (replaced.toLowerCase().includes('supabase.co')) {
    replaced = replaced.replace(/https?:\/\/[a-z0-9.-]*supabase\.co[^\s"'<>]*/gi, '');
  }
  return replaced;
}

export function sanitizeBannerForPublic(
  row: Record<string, any>,
  supabaseConfig?: SupabaseRuntimeConfig
): Record<string, any> {
  if (!row || typeof row !== 'object') return row;
  const copy: Record<string, any> = { ...row };
  for (const field of ['image_url', 'image', 'mobile_image_url', 'thumbnail_url']) {
    if (typeof copy[field] === 'string' && copy[field].trim()) {
      copy[field] = rewritePublicMediaUrl(copy[field], 'banner', supabaseConfig);
    }
  }
  return copy;
}

export function sanitizeCategoryForPublic(
  row: Record<string, any>,
  supabaseConfig?: SupabaseRuntimeConfig
): Record<string, any> {
  if (!row || typeof row !== 'object') return row;
  const copy: Record<string, any> = { ...row };
  for (const field of ['image', 'image_url', 'thumbnail', 'thumbnail_url', 'icon']) {
    if (typeof copy[field] === 'string' && copy[field].trim()) {
      const val = copy[field].trim();
      if (val.startsWith('http') || val.startsWith('/') || val.toLowerCase().includes('supabase.co')) {
        copy[field] = rewritePublicMediaUrl(val, 'category', supabaseConfig);
      }
    }
  }
  return copy;
}

function sanitizeNestedPublicSettingValue(
  value: unknown,
  defaultKind: PublicMediaRouteKind,
  supabaseConfig?: SupabaseRuntimeConfig
): unknown {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return value;
    if (
      (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
      (trimmed.startsWith('[') && trimmed.endsWith(']'))
    ) {
      try {
        const parsed = JSON.parse(trimmed);
        return JSON.stringify(sanitizeNestedPublicSettingValue(parsed, defaultKind, supabaseConfig));
      } catch {
        return scrubInlineSupabaseUrls(value, defaultKind, supabaseConfig);
      }
    }
    if (
      trimmed.startsWith('http://') ||
      trimmed.startsWith('https://') ||
      trimmed.startsWith('//') ||
      trimmed.startsWith('/api/image-proxy') ||
      trimmed.startsWith('/api/media/') ||
      trimmed.startsWith('/cdn/images/')
    ) {
      return rewritePublicMediaUrl(trimmed, defaultKind, supabaseConfig);
    }
    return scrubInlineSupabaseUrls(value, defaultKind, supabaseConfig);
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeNestedPublicSettingValue(item, defaultKind, supabaseConfig));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const fieldKind: PublicMediaRouteKind =
        k === 'sliders' || k === 'banners' || defaultKind === 'banner' ? 'banner' : defaultKind;
      out[k] = sanitizeNestedPublicSettingValue(v, fieldKind, supabaseConfig);
    }
    return out;
  }
  return value;
}

export function sanitizePublicSettingsMap(
  settings: Record<string, Record<string, any>>,
  supabaseConfig?: SupabaseRuntimeConfig
): Record<string, Record<string, any>> {
  const sanitized: Record<string, Record<string, any>> = {};
  for (const [key, row] of Object.entries(settings || {})) {
    const kind: PublicMediaRouteKind =
      key === 'site_entry_popup' || key === 'home_slider_data' ? 'banner' : 'category';
    sanitized[key] = sanitizeNestedPublicSettingValue(row, kind, supabaseConfig) as Record<string, any>;
  }
  return sanitized;
}

export function sanitizeProductForCaller(
  row: Record<string, any>,
  isAuthenticated: boolean,
  supabaseConfig?: SupabaseRuntimeConfig
): Record<string, any> {
  const priced = isAuthenticated ? stripInternalCostOnly(row) : stripResellerPricingForGuest(row);
  if (!priced || typeof priced !== 'object') return priced;

  const copy: Record<string, any> = { ...priced };
  if (typeof copy.image_url === 'string' && copy.image_url.trim()) {
    copy.image_url = rewritePublicMediaUrl(copy.image_url, 'product', supabaseConfig);
  }
  if (typeof copy.thumbnail_url === 'string' && copy.thumbnail_url.trim()) {
    copy.thumbnail_url = rewritePublicMediaUrl(copy.thumbnail_url, 'product', supabaseConfig);
  }
  const parseWorkerGalleryList = (rawGallery: unknown): string[] => {
    const out: string[] = [];
    const addClean = (val: unknown) => {
      if (typeof val !== 'string') return;
      const trimmed = val.trim();
      if (!trimmed) return;
      const rewritten = rewritePublicMediaUrl(trimmed, 'product', supabaseConfig);
      if (rewritten && !out.includes(rewritten)) {
        out.push(rewritten);
      }
    };
    if (Array.isArray(rawGallery)) {
      for (const item of rawGallery) {
        if (typeof item === 'string') addClean(item);
        else if (item && typeof item === 'object' && 'url' in item) {
          addClean((item as { url?: unknown }).url);
        }
      }
      return out;
    }
    if (typeof rawGallery === 'string' && rawGallery.trim()) {
      const trimmed = rawGallery.trim();
      if (trimmed.startsWith('[')) {
        try {
          const parsed = JSON.parse(trimmed);
          if (Array.isArray(parsed)) {
            for (const item of parsed) {
              addClean(typeof item === 'string' ? item : (item as { url?: unknown })?.url);
            }
            return out;
          }
        } catch {
          // Fall through to delimiter parsing
        }
      }
      if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
        const inner = trimmed.slice(1, -1).trim();
        if (!inner) return out;
        const tokens = inner.match(/"(?:[^"\\]|\\.)*"|[^,]+/g) || [];
        for (const token of tokens) {
          const unquoted = token
            .trim()
            .replace(/^"|"$/g, '')
            .replace(/\\"/g, '"')
            .replace(/\\\\/g, '\\');
          addClean(unquoted);
        }
        return out;
      }
      if (/[\r\n]/.test(trimmed)) {
        for (const line of trimmed.split(/[\r\n]+/)) {
          const cleanedLine = line.trim();
          if (/^https?:\/\//i.test(cleanedLine) && !/,\s*https?:\/\//i.test(cleanedLine)) {
            addClean(cleanedLine);
          } else {
            for (const part of cleanedLine.split(/,(?=\s*(?:https?:\/\/|\/|data:|blob:))/i)) {
              addClean(part);
            }
          }
        }
        return out;
      }
      if (/,\s*(?:https?:\/\/|\/|data:|blob:)/i.test(trimmed)) {
        for (const part of trimmed.split(/,(?=\s*(?:https?:\/\/|\/|data:|blob:))/i)) {
          addClean(part);
        }
        return out;
      }
      addClean(trimmed);
    }
    return out;
  };
  if (copy.gallery !== undefined && copy.gallery !== null) {
    copy.gallery = parseWorkerGalleryList(copy.gallery);
  }
  if (typeof copy.description === 'string' && copy.description.toLowerCase().includes('supabase.co')) {
    copy.description = scrubInlineSupabaseUrls(copy.description, 'product', supabaseConfig);
  }
  if (typeof copy.video_url === 'string' && copy.video_url.toLowerCase().includes('supabase.co')) {
    copy.video_url = scrubInlineSupabaseUrls(copy.video_url, 'product', supabaseConfig);
  }
  const reconciledStock = reconcileStockFields({
    stock_status: copy.stock_status,
    stock_quantity: copy.stock_quantity,
    stock_count: copy.stock_count,
  });
  copy.stock_status = reconciledStock.stock_status;
  if (copy.stock_quantity !== undefined || reconciledStock.stock_status === 'out_of_stock') {
    copy.stock_quantity = reconciledStock.stock_quantity;
  }
  return copy;
}

/**
 * Projects a sanitized public product down to slim list-card fields ONLY.
 * Drops heavy `description`, `gallery`, `video_url`, and all reseller/cost price fields.
 * Preserves exact `image_url` (no R2/compression). Detail pages fetch full payload on demand.
 */
export function toSlimListProduct(row: Record<string, any>): Record<string, any> {
  if (!row || typeof row !== 'object') return row;
  const slim: Record<string, any> = {};
  for (const field of SLIM_LIST_PRODUCT_FIELDS) {
    if (field in row && row[field] !== undefined) {
      slim[field] = row[field];
    }
  }
  return stripResellerPricingForGuest(slim);
}

export function extractNormalizedCodeLower(rawCode: unknown): string | null {
  if (typeof rawCode !== 'string') return null;
  const trimmed = rawCode.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : null;
}

const JWT_VERIFY_CACHE_TTL_MS = 60_000;
const JWT_VERIFY_CACHE_MAX_ENTRIES = 500;
const verifiedJwtCache = new Map<string, number>();

async function hashJwtDigest(jwt: string): Promise<string | null> {
  try {
    const encoded = new TextEncoder().encode(jwt);
    const buf = await crypto.subtle.digest('SHA-256', encoded);
    const bytes = new Uint8Array(buf);
    let hex = '';
    for (let i = 0; i < bytes.length; i++) {
      hex += bytes[i].toString(16).padStart(2, '0');
    }
    return hex;
  } catch {
    return null;
  }
}

/**
 * Safely decodes JWT `exp` claim strictly to cap cache TTL.
 * Never used to trust or authenticate a token without server verification.
 */
function extractJwtExpMs(jwt: string): number | null {
  try {
    const parts = jwt.split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const decoded = JSON.parse(atob(padded)) as { exp?: unknown };
    const expSec = Number(decoded?.exp);
    return Number.isFinite(expSec) && expSec > 0 ? expSec * 1000 : null;
  } catch {
    return null;
  }
}

function setVerifiedJwtCache(digest: string, expiresAtMs: number, now: number): void {
  if (expiresAtMs <= now) return;
  if (verifiedJwtCache.has(digest)) {
    verifiedJwtCache.delete(digest);
  } else if (verifiedJwtCache.size >= JWT_VERIFY_CACHE_MAX_ENTRIES) {
    for (const [k, exp] of verifiedJwtCache.entries()) {
      if (exp <= now) verifiedJwtCache.delete(k);
    }
    if (verifiedJwtCache.size >= JWT_VERIFY_CACHE_MAX_ENTRIES) {
      const oldestKey = verifiedJwtCache.keys().next().value;
      if (oldestKey) verifiedJwtCache.delete(oldestKey);
    }
  }
  verifiedJwtCache.set(digest, expiresAtMs);
}

/**
 * Verifies Bearer JWT strictly against Supabase Auth server-side, with a short-lived
 * (max 60s, capped by token exp) SHA-256 digest cache so repeated private pricing
 * requests do not hammer Supabase Auth on every page load.
 * Never stores raw tokens, never caches failures, and is NEVER used on public GET routes.
 */
async function isAuthenticatedRequest(
  request: Request,
  supabaseConfig: SupabaseRuntimeConfig
): Promise<boolean> {
  const authHeader = request.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return false;
  const jwt = authHeader.slice(7).trim();
  if (!jwt || jwt.length < 20) return false;

  const now = Date.now();
  const digest = await hashJwtDigest(jwt);
  if (digest) {
    const cachedExp = verifiedJwtCache.get(digest);
    if (cachedExp && cachedExp > now) {
      return true;
    }
    if (cachedExp) {
      verifiedJwtCache.delete(digest);
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const resp = await fetch(`${supabaseConfig.url}/auth/v1/user`, {
      headers: {
        apikey: supabaseConfig.anonKey,
        Authorization: `Bearer ${jwt}`,
      },
      signal: controller.signal,
    });
    if (!resp.ok) return false;
    const user = (await resp.json().catch(() => null)) as { id?: string } | null;
    if (!user?.id) return false;

    if (digest) {
      const savedNow = Date.now();
      const maxExpires = savedNow + JWT_VERIFY_CACHE_TTL_MS;
      const tokenExpMs = extractJwtExpMs(jwt);
      const expiresAt = tokenExpMs !== null ? Math.min(maxExpires, tokenExpMs) : maxExpires;
      setVerifiedJwtCache(digest, expiresAt, savedNow);
    }
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

const activeAccountStatusCache = new Map<string, { status: 'active' | 'blocked'; expiresAt: number }>();
const ACTIVE_ACCOUNT_CACHE_TTL_MS = 60 * 1000;

async function checkAuthenticatedActiveAccount(
  request: Request,
  supabaseConfig: SupabaseRuntimeConfig
): Promise<'unauthenticated' | 'blocked' | 'active'> {
  const authHeader = request.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return 'unauthenticated';
  const jwt = authHeader.slice(7).trim();
  if (!jwt || jwt.length < 20) return 'unauthenticated';

  const now = Date.now();
  const digest = await hashJwtDigest(jwt);
  if (digest) {
    const cached = activeAccountStatusCache.get(digest);
    if (cached && cached.expiresAt > now) {
      return cached.status;
    }
    if (cached) activeAccountStatusCache.delete(digest);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const userResp = await fetch(`${supabaseConfig.url}/auth/v1/user`, {
      headers: {
        apikey: supabaseConfig.anonKey,
        Authorization: `Bearer ${jwt}`,
      },
      signal: controller.signal,
    });
    if (!userResp.ok) return 'unauthenticated';
    const user = (await userResp.json().catch(() => null)) as { id?: string } | null;
    if (!user?.id) return 'unauthenticated';

    const profileHeaders: Record<string, string> = supabaseConfig.serviceRoleKey
      ? {
          apikey: supabaseConfig.serviceRoleKey,
          Authorization: `Bearer ${supabaseConfig.serviceRoleKey}`,
        }
      : {
          apikey: supabaseConfig.anonKey,
          Authorization: `Bearer ${jwt}`,
        };

    const profileResp = await fetch(
      `${supabaseConfig.url}/rest/v1/profiles?select=account_status&id=eq.${encodeURIComponent(user.id)}&limit=1`,
      { headers: profileHeaders, signal: controller.signal }
    );
    if (!profileResp.ok) {
      // Fail closed when profile status cannot be verified
      return 'blocked';
    }
    const rows = (await profileResp.json().catch(() => [])) as Array<{ account_status?: string | null }>;
    if (!Array.isArray(rows) || rows.length === 0) {
      return 'blocked';
    }
    const rawStatus = String(rows[0]?.account_status ?? 'active').trim().toLowerCase();
    const isActive = rawStatus === '' || rawStatus === 'active';
    const result: 'active' | 'blocked' = isActive ? 'active' : 'blocked';

    if (digest) {
      if (activeAccountStatusCache.size >= 2000) {
        const oldestKey = activeAccountStatusCache.keys().next().value;
        if (oldestKey) activeAccountStatusCache.delete(oldestKey);
      }
      activeAccountStatusCache.set(digest, {
        status: result,
        expiresAt: Math.min(Date.now() + ACTIVE_ACCOUNT_CACHE_TTL_MS, extractJwtExpMs(jwt) ?? (Date.now() + ACTIVE_ACCOUNT_CACHE_TTL_MS)),
      });
    }
    return result;
  } catch {
    return 'blocked';
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Bootstraps D1 schema and composite indexes idempotently in the sync/admin path only.
 * Checks sqlite_master first to avoid redundant DDL writes and skips/defers index creation
 * cleanly if D1 daily write quota is exhausted.
 */
export async function ensureD1Schema(db: D1DatabaseLike): Promise<void> {
  if (d1SchemaReady) return;

  let existingTables = new Set<string>();
  let existingIndexes = new Set<string>();
  try {
    const tableRes = await db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`)
      .all<{ name: string }>();
    existingTables = new Set((tableRes.results || []).map((r) => r.name));

    const indexRes = await db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'index'`)
      .all<{ name: string }>();
    existingIndexes = new Set((indexRes.results || []).map((r) => r.name));
  } catch (err: any) {
    if (isD1WriteLimitError(err)) {
      console.warn('[D1] Schema inspection deferred: write quota exhausted');
      return;
    }
  }

  const tablesToCreate: Array<[string, string]> = [
    [
      'products',
      `CREATE TABLE IF NOT EXISTS products (
        id TEXT PRIMARY KEY,
        slug TEXT,
        code_lower TEXT,
        category_id TEXT,
        is_active INTEGER NOT NULL DEFAULT 1,
        sort_order INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT,
        payload TEXT NOT NULL
      )`,
    ],
    [
      'categories',
      `CREATE TABLE IF NOT EXISTS categories (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        slug TEXT,
        main_id TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT,
        payload TEXT NOT NULL
      )`,
    ],
    [
      'banners',
      `CREATE TABLE IF NOT EXISTS banners (
        id TEXT PRIMARY KEY,
        order_index INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT,
        payload TEXT NOT NULL
      )`,
    ],
    [
      'public_settings',
      `CREATE TABLE IF NOT EXISTS public_settings (
        key TEXT PRIMARY KEY,
        payload TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
    ],
    [
      'sync_meta',
      `CREATE TABLE IF NOT EXISTS sync_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
    ],
    [
      'sync_state',
      `CREATE TABLE IF NOT EXISTS sync_state (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
    ],
    [
      'sync_locks',
      `CREATE TABLE IF NOT EXISTS sync_locks (
        lock_name TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        acquired_at TEXT NOT NULL,
        heartbeat_at TEXT NOT NULL,
        expires_at_ms INTEGER NOT NULL
      )`,
    ],
  ];

  for (const [name, sql] of tablesToCreate) {
    if (!existingTables.has(name)) {
      try {
        await db.prepare(sql).run();
        existingTables.add(name);
      } catch (err: any) {
        if (isD1WriteLimitError(err)) {
          console.warn(`[D1] Table creation deferred for "${name}": write quota exhausted`);
          return;
        }
        throw err;
      }
    }
  }

  try {
    const prodInfo = await db.prepare(`PRAGMA table_info(products)`).all<{ name: string }>();
    const prodCols = new Set((prodInfo.results || []).map((c) => c.name));
    if (prodCols.size > 0 && !prodCols.has('code_lower')) {
      await db.prepare(`ALTER TABLE products ADD COLUMN code_lower TEXT`).run();
    }
  } catch (err: any) {
    if (isD1WriteLimitError(err)) {
      console.warn('[D1] Column upgrade deferred: write quota exhausted');
      return;
    }
  }

  // Phase 5: Selective indexes (3 core indexes + 2 partial detail lookup indexes)
  const indexesToCreate: Array<[string, string]> = [
    [
      'idx_products_active_sort_id',
      `CREATE INDEX IF NOT EXISTS idx_products_active_sort_id ON products (is_active, sort_order DESC, id ASC)`,
    ],
    [
      'idx_products_lookup_slug_p5',
      `CREATE INDEX IF NOT EXISTS idx_products_lookup_slug_p5 ON products (slug) WHERE slug IS NOT NULL`,
    ],
    [
      'idx_products_lookup_code_p5',
      `CREATE INDEX IF NOT EXISTS idx_products_lookup_code_p5 ON products (code_lower) WHERE code_lower IS NOT NULL`,
    ],
    [
      'idx_categories_kind_sort',
      `CREATE INDEX IF NOT EXISTS idx_categories_kind_sort ON categories (kind, sort_order ASC)`,
    ],
    [
      'idx_categories_active_sort',
      `CREATE INDEX IF NOT EXISTS idx_categories_active_sort ON categories (is_active, sort_order ASC)`,
    ],
  ];

  for (const [name, sql] of indexesToCreate) {
    if (!existingIndexes.has(name)) {
      try {
        await db.prepare(sql).run();
        existingIndexes.add(name);
      } catch (err: any) {
        if (isD1WriteLimitError(err)) {
          console.warn(`[D1] Index creation deferred for "${name}": quota exhausted; scheduled sync will retry after reset`);
          return;
        }
        console.warn(`[D1] Index creation note for "${name}":`, err?.message || err);
      }
    }
  }

  d1SchemaReady = true;
}

function getSupabaseReadHeaders(supabaseConfig: SupabaseRuntimeConfig, preferServiceRole = true): Record<string, string> {
  const key =
    preferServiceRole && supabaseConfig.serviceRoleKey
      ? supabaseConfig.serviceRoleKey
      : supabaseConfig.anonKey;
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
  };
}

function computeIncrementalCursorIso(
  lastSuccessfulSyncIso: string | undefined,
  overlapMs = CATALOG_INCREMENTAL_OVERLAP_MS
): string | null {
  const raw = String(lastSuccessfulSyncIso || '').trim();
  if (!raw) return null;
  const parsed = Date.parse(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return new Date(Math.max(0, parsed - overlapMs)).toISOString();
}

/**
 * Full-catalog Supabase download — ONLY permitted inside admin-confirmed `mode: 'full'` sync.
 * Uses id keyset cursor pagination (never OFFSET) so 50k–100k+ tables never scan skipped rows.
 */
async function fetchAllProductsFromSupabase(
  supabaseConfig: SupabaseRuntimeConfig,
  preferServiceRole: boolean
): Promise<{ rows: Array<Record<string, any>>; truncated: boolean }> {
  const headers = getSupabaseReadHeaders(supabaseConfig, preferServiceRole);
  const allRows: Array<Record<string, any>> = [];
  let lastId: string | null = null;
  let truncated = false;

  let activeSelectCols = STOREFRONT_PRODUCT_COLUMNS;
  for (let page = 0; page < MAX_PRODUCT_SYNC_PAGES; page++) {
    const cursorFilter = lastId ? `&id=gt.${encodeURIComponent(lastId)}` : '';
    const buildUrl = (cols: string) =>
      `${supabaseConfig.url}/rest/v1/products` +
      `?select=${encodeURIComponent(cols)}` +
      `${cursorFilter}` +
      `&order=id.asc` +
      `&limit=${PRODUCT_SYNC_PAGE_SIZE}`;
    let resp = await fetch(buildUrl(activeSelectCols), { headers });
    if (!resp.ok && resp.status === 400 && activeSelectCols.includes('post_group_key')) {
      const errText = await resp.clone().text().catch(() => '');
      if (errText.includes('post_group_key')) {
        activeSelectCols = activeSelectCols
          .split(',')
          .map((c) => c.trim())
          .filter((c) => c && c !== 'post_group_key')
          .join(', ');
        resp = await fetch(buildUrl(activeSelectCols), { headers });
      }
    }
    if (!resp.ok) {
      throw new Error(`Supabase products fetch failed (HTTP ${resp.status})`);
    }
    const batch = (await resp.json().catch(() => null)) as Array<Record<string, any>> | null;
    if (!Array.isArray(batch)) {
      throw new Error('Supabase products response was not an array');
    }
    if (batch.length === 0) break;

    for (const row of batch) {
      if (row && row.id) {
        allRows.push(stripInternalCostOnly(row));
      }
    }

    lastId = String(batch[batch.length - 1]?.id || '') || lastId;
    if (batch.length < PRODUCT_SYNC_PAGE_SIZE) break;
    if (page === MAX_PRODUCT_SYNC_PAGES - 1) {
      truncated = true;
    }
  }

  allRows.sort(
    (a, b) => Number(b.sort_order || 0) - Number(a.sort_order || 0) || String(a.id || '').localeCompare(String(b.id || ''))
  );
  return { rows: allRows, truncated };
}

/**
 * Slim active-only public snapshot fetch (strictly excludes `reseller_price`, `cost_price`, `gallery`, `description`).
 * Uses id keyset cursor pagination (never OFFSET).
 * Throws on any page failure so callers never write a partial snapshot as primary.
 */
async function fetchActivePublicProductsFromSupabase(
  supabaseConfig: SupabaseRuntimeConfig,
  preferServiceRole: boolean,
  maxRequests: number
): Promise<{ rows: Array<Record<string, any>>; requestsMade: number; truncated: boolean }> {
  const headers = getSupabaseReadHeaders(supabaseConfig, preferServiceRole);
  const allRows: Array<Record<string, any>> = [];
  let requestsMade = 0;
  let truncated = false;
  let lastId: string | null = null;

  let activePublicSelectCols = PUBLIC_SNAPSHOT_PRODUCT_COLUMNS;
  for (let page = 0; page < MAX_PRODUCT_SYNC_PAGES; page++) {
    if (requestsMade >= maxRequests) {
      if (page === 0) {
        throw new Error(`Per-run request cap (${maxRequests}) reached before fetching products`);
      }
      truncated = true;
      break;
    }

    const cursorFilter = lastId ? `&id=gt.${encodeURIComponent(lastId)}` : '';
    const buildUrl = (cols: string) =>
      `${supabaseConfig.url}/rest/v1/products` +
      `?select=${encodeURIComponent(cols)}` +
      `&is_active=eq.true&slug=neq.freelance_service` +
      `${cursorFilter}` +
      `&order=id.asc` +
      `&limit=${PRODUCT_SYNC_PAGE_SIZE}`;
    let resp = await fetch(buildUrl(activePublicSelectCols), { headers });
    requestsMade++;
    if (!resp.ok && resp.status === 400 && activePublicSelectCols.includes('post_group_key')) {
      const errText = await resp.clone().text().catch(() => '');
      if (errText.includes('post_group_key')) {
        activePublicSelectCols = activePublicSelectCols
          .split(',')
          .map((c) => c.trim())
          .filter((c) => c && c !== 'post_group_key')
          .join(', ');
        resp = await fetch(buildUrl(activePublicSelectCols), { headers });
        requestsMade++;
      }
    }
    if (!resp.ok) {
      throw new Error(`Supabase public products fetch failed (HTTP ${resp.status}, page ${page})`);
    }
    const batch = (await resp.json().catch(() => null)) as Array<Record<string, any>> | null;
    if (!Array.isArray(batch)) {
      throw new Error(`Supabase public products response was not an array (page ${page})`);
    }
    if (batch.length === 0) break;

    for (const row of batch) {
      if (row && row.id) allRows.push(stripInternalCostOnly(row));
    }

    lastId = String(batch[batch.length - 1]?.id || '') || lastId;
    if (batch.length < PRODUCT_SYNC_PAGE_SIZE) {
      break;
    }
    if (page === MAX_PRODUCT_SYNC_PAGES - 1) {
      truncated = true;
    }
  }

  allRows.sort(
    (a, b) => Number(b.sort_order || 0) - Number(a.sort_order || 0) || String(a.id || '').localeCompare(String(b.id || ''))
  );
  return { rows: allRows, requestsMade, truncated };
}

/**
 * Incremental Supabase product fetch using keyset cursor `(updated_at, id)` (`updated_at > sinceIso`).
 * Downloads ONLY new or modified products so unchanged catalog rows cause zero egress.
 */
async function fetchChangedProductsFromSupabase(
  supabaseConfig: SupabaseRuntimeConfig,
  preferServiceRole: boolean,
  sinceIso: string
): Promise<{ rows: Array<Record<string, any>>; truncated: boolean }> {
  const headers = getSupabaseReadHeaders(supabaseConfig, preferServiceRole);
  const changedRows: Array<Record<string, any>> = [];
  let cursorUpdatedAt: string | null = null;
  let cursorId: string | null = null;
  let truncated = false;

  let activeIncSelectCols = STOREFRONT_PRODUCT_COLUMNS;
  for (let page = 0; page < MAX_PRODUCT_SYNC_PAGES; page++) {
    const keysetFilter =
      cursorUpdatedAt && cursorId
        ? `&or=(updated_at.gt.${encodeURIComponent(`"${cursorUpdatedAt}"`)},and(updated_at.eq.${encodeURIComponent(`"${cursorUpdatedAt}"`)},id.gt.${encodeURIComponent(`"${cursorId}"`)}))`
        : `&updated_at=gt.${encodeURIComponent(sinceIso)}`;
    const buildUrl = (cols: string) =>
      `${supabaseConfig.url}/rest/v1/products` +
      `?select=${encodeURIComponent(cols)}` +
      `${keysetFilter}` +
      `&order=updated_at.asc,id.asc` +
      `&limit=${PRODUCT_SYNC_PAGE_SIZE}`;
    let resp = await fetch(buildUrl(activeIncSelectCols), { headers });
    if (!resp.ok && resp.status === 400 && activeIncSelectCols.includes('post_group_key')) {
      const errText = await resp.clone().text().catch(() => '');
      if (errText.includes('post_group_key')) {
        activeIncSelectCols = activeIncSelectCols
          .split(',')
          .map((c) => c.trim())
          .filter((c) => c && c !== 'post_group_key')
          .join(', ');
        resp = await fetch(buildUrl(activeIncSelectCols), { headers });
      }
    }
    if (!resp.ok) {
      throw new Error(`Supabase incremental products fetch failed (HTTP ${resp.status})`);
    }
    const batch = (await resp.json().catch(() => null)) as Array<Record<string, any>> | null;
    if (!Array.isArray(batch)) {
      throw new Error('Supabase incremental products response was not an array');
    }
    if (batch.length === 0) break;

    for (const row of batch) {
      if (row && row.id) {
        changedRows.push(stripInternalCostOnly(row));
      }
    }

    const tail = batch[batch.length - 1];
    cursorUpdatedAt = tail?.updated_at ? String(tail.updated_at) : cursorUpdatedAt;
    cursorId = tail?.id ? String(tail.id) : cursorId;
    if (batch.length < PRODUCT_SYNC_PAGE_SIZE) break;
    if (page === MAX_PRODUCT_SYNC_PAGES - 1) {
      truncated = true;
    }
  }

  return { rows: changedRows, truncated };
}

/**
 * Lightweight ID-only fetch (`select=id`) using id keyset cursor (`id.gt.${lastId}`).
 */
async function fetchProductIdsFromSupabase(
  supabaseConfig: SupabaseRuntimeConfig,
  preferServiceRole: boolean
): Promise<{ ids: Set<string>; truncated: boolean }> {
  const headers = getSupabaseReadHeaders(supabaseConfig, preferServiceRole);
  const ids = new Set<string>();
  let lastId: string | null = null;
  let truncated = false;

  for (let page = 0; page < MAX_PRODUCT_SYNC_PAGES; page++) {
    const cursorFilter = lastId ? `&id=gt.${encodeURIComponent(lastId)}` : '';
    const url =
      `${supabaseConfig.url}/rest/v1/products` +
      `?select=id` +
      `${cursorFilter}` +
      `&order=id.asc` +
      `&limit=${PRODUCT_SYNC_PAGE_SIZE}`;
    const resp = await fetch(url, { headers });
    if (!resp.ok) {
      throw new Error(`Supabase product IDs reconcile fetch failed (HTTP ${resp.status})`);
    }
    const batch = (await resp.json().catch(() => null)) as Array<{ id?: unknown }> | null;
    if (!Array.isArray(batch)) {
      throw new Error('Supabase product IDs response was not an array');
    }
    if (batch.length === 0) break;

    for (const row of batch) {
      if (row?.id) ids.add(String(row.id));
    }

    lastId = batch[batch.length - 1]?.id ? String(batch[batch.length - 1].id) : lastId;
    if (batch.length < PRODUCT_SYNC_PAGE_SIZE) break;
    if (page === MAX_PRODUCT_SYNC_PAGES - 1) {
      truncated = true;
    }
  }

  return { ids, truncated };
}

async function fetchCategoriesFromSupabase(
  supabaseConfig: SupabaseRuntimeConfig,
  preferServiceRole: boolean,
  sinceIso?: string | null
): Promise<{
  categories: Array<Record<string, any>>;
  subcategories: Array<Record<string, any>>;
  subcategoriesError: string | null;
  incrementalFiltered: boolean;
}> {
  const headers = getSupabaseReadHeaders(supabaseConfig, preferServiceRole);
  const updatedFilter = sinceIso ? `&updated_at=gt.${encodeURIComponent(sinceIso)}` : '';
  const orderParam = sinceIso ? 'updated_at.asc,sort_order.asc.nullslast' : 'sort_order.asc.nullslast';

  const [catResp, subResp] = await Promise.all([
    fetch(
      `${supabaseConfig.url}/rest/v1/categories?select=${encodeURIComponent(CATEGORY_COLUMNS)}${updatedFilter}&order=${orderParam}`,
      { headers }
    ),
    fetch(
      `${supabaseConfig.url}/rest/v1/subcategories?select=${encodeURIComponent(SUBCATEGORY_COLUMNS)}${updatedFilter}&order=${orderParam}`,
      { headers }
    ),
  ]);

  let categories: Array<Record<string, any>> = [];
  if (!catResp.ok) {
    if (catResp.status === 400) {
      const retryResp = await fetch(
        `${supabaseConfig.url}/rest/v1/categories?select=${encodeURIComponent(CATEGORY_COLUMNS_FALLBACK)}${updatedFilter}`,
        { headers }
      );
      if (!retryResp.ok) {
        throw new Error(`Supabase categories fetch failed (HTTP ${catResp.status}/${retryResp.status})`);
      }
      const retryData = (await retryResp.json().catch(() => null)) as Array<Record<string, any>> | null;
      if (!Array.isArray(retryData)) {
        throw new Error('Supabase categories fallback response was not an array');
      }
      categories = retryData;
    } else {
      throw new Error(`Supabase categories fetch failed (HTTP ${catResp.status})`);
    }
  } else {
    const parsedCats = (await catResp.json().catch(() => null)) as Array<Record<string, any>> | null;
    if (!Array.isArray(parsedCats)) {
      throw new Error('Supabase categories response was not an array');
    }
    categories = parsedCats;
  }

  let subcategories: Array<Record<string, any>> = [];
  let subcategoriesError: string | null = null;
  if (!subResp.ok) {
    if (subResp.status === 400) {
      const subRetry = await fetch(
        `${supabaseConfig.url}/rest/v1/subcategories?select=${encodeURIComponent(SUBCATEGORY_COLUMNS_FALLBACK)}${updatedFilter}`,
        { headers }
      );
      if (subRetry.ok) {
        const parsedSubs = (await subRetry.json().catch(() => [])) as Array<Record<string, any>>;
        subcategories = Array.isArray(parsedSubs) ? parsedSubs : [];
      } else {
        subcategoriesError = `Supabase subcategories fetch failed (HTTP ${subResp.status}/${subRetry.status})`;
      }
    } else {
      subcategoriesError = `Supabase subcategories fetch failed (HTTP ${subResp.status})`;
    }
  } else {
    const parsedSubs = (await subResp.json().catch(() => null)) as Array<Record<string, any>> | null;
    if (!Array.isArray(parsedSubs)) {
      subcategoriesError = 'Supabase subcategories response was not an array';
    } else {
      subcategories = parsedSubs;
    }
  }

  return { categories, subcategories, subcategoriesError, incrementalFiltered: Boolean(sinceIso) };
}

async function fetchCategoryIdsFromSupabase(
  supabaseConfig: SupabaseRuntimeConfig,
  preferServiceRole: boolean
): Promise<{ categoryIds: Set<string>; subcategoryIds: Set<string>; subcategoriesOk: boolean }> {
  const headers = getSupabaseReadHeaders(supabaseConfig, preferServiceRole);
  const [catResp, subResp] = await Promise.all([
    fetch(`${supabaseConfig.url}/rest/v1/categories?select=id`, { headers }),
    fetch(`${supabaseConfig.url}/rest/v1/subcategories?select=sub_id`, { headers }),
  ]);

  if (!catResp.ok) {
    throw new Error(`Supabase category IDs reconcile fetch failed (HTTP ${catResp.status})`);
  }
  const catRows = (await catResp.json().catch(() => null)) as Array<{ id?: unknown }> | null;
  if (!Array.isArray(catRows)) {
    throw new Error('Supabase category IDs response was not an array');
  }
  const categoryIds = new Set<string>();
  for (const r of catRows) {
    if (r?.id) categoryIds.add(String(r.id));
  }

  const subcategoryIds = new Set<string>();
  let subcategoriesOk = false;
  if (subResp.ok) {
    const subRows = (await subResp.json().catch(() => null)) as Array<{ sub_id?: unknown }> | null;
    if (Array.isArray(subRows)) {
      subcategoriesOk = true;
      for (const r of subRows) {
        if (r?.sub_id) subcategoryIds.add(`sub:${String(r.sub_id)}`);
      }
    }
  }

  return { categoryIds, subcategoryIds, subcategoriesOk };
}

function extractBannersArray(raw: unknown): Array<Record<string, any>> | null {
  if (raw === null || raw === undefined || raw === '') return [];
  let value: unknown = raw;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return [];
    value = JSON.parse(trimmed);
  }
  if (Array.isArray(value)) {
    return value.filter((item) => item && typeof item === 'object') as Array<Record<string, any>>;
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    for (const key of ['sliders', 'banners', 'items', 'data']) {
      if (Array.isArray(obj[key])) {
        return (obj[key] as unknown[]).filter((item) => item && typeof item === 'object') as Array<Record<string, any>>;
      }
    }
  }
  return null;
}

async function fetchBannersFromSupabase(
  supabaseConfig: SupabaseRuntimeConfig,
  preferServiceRole: boolean,
  sinceIso?: string | null
): Promise<{ banners: Array<Record<string, any>>; rowExists: boolean; unchangedSinceCursor: boolean }> {
  const headers = getSupabaseReadHeaders(supabaseConfig, preferServiceRole);
  const updatedFilter = sinceIso ? `&updated_at=gt.${encodeURIComponent(sinceIso)}` : '';
  const resp = await fetch(
    `${supabaseConfig.url}/rest/v1/video_settings?select=id,premium_group_url,youtube_url,updated_at&id=eq.home_slider_data${updatedFilter}&limit=1`,
    { headers }
  );
  if (!resp.ok) {
    throw new Error(`Supabase banners fetch failed (HTTP ${resp.status})`);
  }
  const rows = (await resp.json().catch(() => null)) as Array<{
    premium_group_url?: unknown;
    youtube_url?: unknown;
    updated_at?: string;
  }> | null;
  if (!Array.isArray(rows)) {
    throw new Error('Supabase banners response was not an array');
  }
  if (rows.length === 0) {
    return {
      banners: [],
      rowExists: false,
      unchangedSinceCursor: Boolean(sinceIso),
    };
  }

  const raw = rows[0]?.premium_group_url;
  let parsed: Array<Record<string, any>> | null;
  try {
    parsed = extractBannersArray(raw);
  } catch {
    throw new Error('home_slider_data JSON parse failed');
  }
  if (parsed === null) {
    throw new Error('home_slider_data payload was not a banner array');
  }

  const sourceUpdatedAt = typeof rows[0]?.updated_at === 'string' ? rows[0].updated_at : '';
  const banners = parsed
    .map((b, idx) => ({
      ...b,
      id: String(b?.id || `slide-${idx}`),
      order_index: Number.isFinite(Number(b?.order_index)) ? Number(b.order_index) : idx + 1,
      is_active: b?.is_active !== false,
      ...(sourceUpdatedAt && !b?.updated_at ? { updated_at: sourceUpdatedAt } : {}),
    }))
    .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));

  return { banners, rowExists: true, unchangedSinceCursor: false };
}

async function fetchPublicSettingsFromSupabase(
  supabaseConfig: SupabaseRuntimeConfig,
  preferServiceRole: boolean,
  sinceIso?: string | null
): Promise<{
  settings: Record<string, Record<string, any>>;
  versions: Record<string, number>;
  hasCacheVersionChanges: boolean;
}> {
  const headers = getSupabaseReadHeaders(supabaseConfig, preferServiceRole);
  const inIds = PUBLIC_VIDEO_SETTING_IDS.map((id) => `"${id}"`).join(',');
  const updatedFilter = sinceIso ? `&updated_at=gt.${encodeURIComponent(sinceIso)}` : '';

  const [vsResp, cvResp] = await Promise.all([
    fetch(
      `${supabaseConfig.url}/rest/v1/video_settings?select=id,youtube_url,premium_group_url,premium_price,updated_at&id=in.(${encodeURIComponent(inIds)})${updatedFilter}`,
      { headers }
    ),
    fetch(
      `${supabaseConfig.url}/rest/v1/cache_versions?select=key,version,updated_at${updatedFilter}`,
      { headers }
    ),
  ]);

  const settings: Record<string, Record<string, any>> = {};
  if (vsResp.ok) {
    const rows = (await vsResp.json().catch(() => [])) as Array<Record<string, any>>;
    if (Array.isArray(rows)) {
      for (const r of rows) {
        if (r?.id) {
          settings[String(r.id)] = {
            id: String(r.id),
            youtube_url: r.youtube_url || '',
            premium_group_url: r.premium_group_url || '',
            premium_price: Number(r.premium_price) || 0,
            updated_at: r.updated_at || '',
          };
        }
      }
    }
  } else {
    throw new Error(`Supabase public_settings fetch failed (HTTP ${vsResp.status})`);
  }

  const versions: Record<string, number> = {};
  let hasCacheVersionChanges = false;
  if (cvResp.ok) {
    const vRows = (await cvResp.json().catch(() => [])) as Array<{ key?: string; version?: number }>;
    if (Array.isArray(vRows)) {
      for (const vr of vRows) {
        if (vr?.key) {
          const parsedVer = Number(vr.version);
          versions[String(vr.key)] = Number.isFinite(parsedVer) ? parsedVer : 0;
          hasCacheVersionChanges = true;
        }
      }
    }
  }

  return { settings, versions, hasCacheVersionChanges };
}

function getUtcDateKey(nowMs = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

function getNextUtcResetIso(nowMs = Date.now()): string {
  const d = new Date(nowMs);
  const nextMidnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0);
  return new Date(nextMidnight).toISOString();
}

function isD1WriteLimitError(err: unknown): boolean {
  const msg = String((err as { message?: unknown })?.message ?? err ?? '').toLowerCase();
  if (!msg) return false;
  if (
    msg.includes('rows written') ||
    msg.includes('row write') ||
    msg.includes('write limit') ||
    msg.includes('daily limit') ||
    msg.includes('too many writes') ||
    msg.includes('exceeded quota')
  ) {
    return true;
  }
  if (
    (msg.includes('d1_error') || msg.includes('d1') || msg.includes('cloudflare')) &&
    (msg.includes('exceeded') || msg.includes('quota') || msg.includes('limit') || msg.includes('free tier'))
  ) {
    return true;
  }
  return false;
}

function tripD1WriteLimitCircuitBreaker(reason: string, nowMs = Date.now()): void {
  const resetIso = getNextUtcResetIso(nowMs);
  d1WriteLimitBlockedDateUtc = getUtcDateKey(nowMs);
  d1WriteLimitBlockedUntilMs = Date.parse(resetIso);
  d1WriteLimitBlockedReason = String(reason || 'D1 daily write limit reached').slice(0, 220);
}

function buildWriteGuardStatus(
  meta: Record<string, string>,
  extraWrittenThisRun = 0,
  nowMs = Date.now()
): D1WriteGuardStatus {
  const todayUtc = getUtcDateKey(nowMs);
  const resetAtUtc = getNextUtcResetIso(nowMs);
  const storedDate = meta.d1_write_guard_date || '';
  const storedWritten = storedDate === todayUtc ? Math.max(0, Number(meta.d1_rows_written_today || 0) || 0) : 0;
  const rowsWrittenToday = storedWritten + Math.max(0, extraWrittenThisRun);
  const remaining = Math.max(0, D1_DAILY_WRITE_GUARD_LIMIT - rowsWrittenToday);

  const memBlockedActive =
    d1WriteLimitBlockedUntilMs > nowMs && d1WriteLimitBlockedDateUtc === todayUtc;
  const metaBlockedActive = meta.d1_write_limit_blocked_date === todayUtc;
  const limitExceeded = rowsWrittenToday >= D1_DAILY_WRITE_GUARD_LIMIT;

  let blocked = false;
  let blockedReason: string | null = null;
  if (memBlockedActive) {
    blocked = true;
    blockedReason = d1WriteLimitBlockedReason || 'D1 write-limit error active until UTC reset';
  } else if (metaBlockedActive) {
    blocked = true;
    blockedReason = meta.d1_write_limit_error || 'D1 write-limit error active until UTC reset';
  } else if (limitExceeded) {
    blocked = true;
    blockedReason = `Daily write guard reached (${rowsWrittenToday}/${D1_DAILY_WRITE_GUARD_LIMIT} rows written)`;
  }

  return {
    date_utc: todayUtc,
    rows_written_today: rowsWrittenToday,
    limit: D1_DAILY_WRITE_GUARD_LIMIT,
    remaining,
    blocked,
    blocked_reason: blockedReason,
    reset_at_utc:
      metaBlockedActive && meta.d1_write_limit_reset_at
        ? meta.d1_write_limit_reset_at
        : resetAtUtc,
  };
}

function extractRowsRead(res: D1ResultLike<any> | null | undefined, fallbackCount: number): number {
  const metaVal = res?.meta?.rows_read;
  if (typeof metaVal === 'number' && Number.isFinite(metaVal) && metaVal >= 0) {
    return metaVal;
  }
  return Math.max(0, fallbackCount);
}

function extractRowsWritten(res: D1ResultLike<any> | null | undefined, fallbackCount: number): number {
  const metaVal = res?.meta?.rows_written;
  if (typeof metaVal === 'number' && Number.isFinite(metaVal) && metaVal >= 0) {
    return metaVal;
  }
  return Math.max(0, fallbackCount);
}

function createEmptyTableStats(): TableSyncStats {
  return {
    source_count: 0,
    rows_read: 0,
    inserted: 0,
    updated: 0,
    deleted: 0,
    rows_changed: 0,
    rows_written: 0,
    skipped_unchanged: 0,
    error: null,
  };
}

function safeJsonParseObject(raw: unknown): Record<string, any> | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, any>) : null;
  } catch {
    return null;
  }
}

function canonicalizeForHash(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => (item === undefined ? null : canonicalizeForHash(item)));
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  const normalized: Record<string, unknown> = {};
  for (const key of keys) {
    const v = obj[key];
    if (v !== undefined) {
      normalized[key] = canonicalizeForHash(v);
    }
  }
  return normalized;
}

/**
 * Deterministic 64-bit dual FNV-1a hex hash over key-sorted JSON.
 * Fast synchronous alternative to WebCrypto for comparing thousands of catalog rows in Workers.
 */
export function computeCanonicalContentHash(value: unknown): string {
  const serialized = JSON.stringify(canonicalizeForHash(value)) ?? '';
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ 0x9e3779b9;
  for (let i = 0; i < serialized.length; i++) {
    const c = serialized.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

function normalizeComparableTimestamp(raw: unknown): string {
  const str = typeof raw === 'string' ? raw.trim() : '';
  if (!str) return '';
  const ms = Date.parse(str);
  if (Number.isFinite(ms)) {
    return new Date(ms).toISOString();
  }
  return str;
}

interface WriteBudgetContext {
  nowMs: number;
  dateUtc: string;
  resetAtUtc: string;
  initialWrittenToday: number;
  writtenThisRun: number;
  metaWrittenThisRun: number;
  maxRowsPerRun: number;
  requestsThisRun: number;
  maxRequestsPerRun: number;
  guardStopped: boolean;
  limitErrorBlocked: boolean;
  blockedReason: string | null;
}

function canExecuteWriteChunk(
  budget: WriteBudgetContext,
  estimatedWrites: number,
  isMeta = false
): boolean {
  if (budget.limitErrorBlocked || budget.guardStopped) return false;
  if (estimatedWrites <= 0) return true;
  if (!isMeta && budget.writtenThisRun + estimatedWrites > budget.maxRowsPerRun) {
    budget.guardStopped = true;
    budget.blockedReason = `Per-run write cap stopped sync safely at ${budget.maxRowsPerRun} rows written`;
    return false;
  }
  const ceiling = isMeta ? D1_DAILY_WRITE_GUARD_LIMIT : D1_DAILY_DATA_WRITE_CEILING;
  if (budget.initialWrittenToday + budget.writtenThisRun + estimatedWrites > ceiling) {
    budget.guardStopped = true;
    budget.blockedReason = `Daily write guard stopped sync safely before exceeding ${D1_DAILY_WRITE_GUARD_LIMIT} rows written/day`;
    return false;
  }
  return true;
}

function consumeSyncRequestBudget(budget: WriteBudgetContext, count = 1): boolean {
  if (budget.limitErrorBlocked || budget.guardStopped) return false;
  if (budget.requestsThisRun + count > budget.maxRequestsPerRun) {
    budget.guardStopped = true;
    budget.blockedReason = `Per-run request cap stopped sync safely at ${budget.maxRequestsPerRun} upstream requests`;
    return false;
  }
  budget.requestsThisRun += count;
  return true;
}

async function runBatchChunkedWithBudget(
  db: D1DatabaseLike,
  stmts: D1PreparedStatementLike[],
  estimatedWritesPerStmt: number[],
  budget: WriteBudgetContext,
  options?: { isMeta?: boolean; chunkSize?: number }
): Promise<{
  executedStmts: number;
  rowsWritten: number;
  rowsRead: number;
  stopped: boolean;
  limitError: boolean;
}> {
  const chunkSize = options?.chunkSize ?? D1_STATEMENTS_PER_BATCH;
  let executedStmts = 0;
  let rowsWritten = 0;
  let rowsRead = 0;

  for (let i = 0; i < stmts.length; i += chunkSize) {
    const stmtChunk = stmts.slice(i, i + chunkSize);
    const estChunk = estimatedWritesPerStmt.slice(i, i + chunkSize);
    const estimatedChunkTotal = estChunk.reduce((sum, n) => sum + n, 0);

    if (!canExecuteWriteChunk(budget, estimatedChunkTotal, Boolean(options?.isMeta))) {
      return {
        executedStmts,
        rowsWritten,
        rowsRead,
        stopped: true,
        limitError: budget.limitErrorBlocked,
      };
    }

    try {
      const results = await db.batch(stmtChunk);
      let chunkWritten = 0;
      let chunkRead = 0;
      for (let j = 0; j < stmtChunk.length; j++) {
        const res = Array.isArray(results) ? results[j] : undefined;
        chunkWritten += extractRowsWritten(res, estChunk[j] ?? 1);
        chunkRead += extractRowsRead(res, 0);
      }
      executedStmts += stmtChunk.length;
      rowsWritten += chunkWritten;
      rowsRead += chunkRead;
      budget.writtenThisRun += chunkWritten;
      if (options?.isMeta) {
        budget.metaWrittenThisRun += chunkWritten;
      }
    } catch (err) {
      if (isD1WriteLimitError(err)) {
        const safeMsg = String((err as { message?: unknown })?.message || 'D1 write limit exceeded').slice(0, 200);
        tripD1WriteLimitCircuitBreaker(safeMsg, budget.nowMs);
        budget.limitErrorBlocked = true;
        budget.guardStopped = true;
        budget.blockedReason = safeMsg;
        return {
          executedStmts,
          rowsWritten,
          rowsRead,
          stopped: true,
          limitError: true,
        };
      }
      throw err;
    }
  }

  return { executedStmts, rowsWritten, rowsRead, stopped: false, limitError: false };
}

function buildDeleteChunks(
  db: D1DatabaseLike,
  table: 'products' | 'categories' | 'banners' | 'public_settings',
  ids: string[],
  maxWritesPerRow: number
): { stmts: D1PreparedStatementLike[]; estimates: number[] } {
  const stmts: D1PreparedStatementLike[] = [];
  const estimates: number[] = [];
  const keyCol = table === 'public_settings' ? 'key' : 'id';
  for (let i = 0; i < ids.length; i += D1_DELETE_IN_CHUNK_SIZE) {
    const chunk = ids.slice(i, i + D1_DELETE_IN_CHUNK_SIZE);
    const placeholders = chunk.map((_, idx) => `?${idx + 1}`).join(', ');
    stmts.push(db.prepare(`DELETE FROM ${table} WHERE ${keyCol} IN (${placeholders})`).bind(...chunk));
    estimates.push(chunk.length * maxWritesPerRow);
  }
  return { stmts, estimates };
}

interface ExistingProductRow {
  id: string;
  slug: string | null;
  code_lower: string | null;
  category_id: string | null;
  is_active: number;
  sort_order: number;
  updated_at: string | null;
  payload: string;
}

interface ExistingCategoryRow {
  id: string;
  kind: string;
  slug: string | null;
  main_id: string | null;
  sort_order: number;
  is_active: number;
  updated_at: string | null;
  payload: string;
}

interface ExistingBannerRow {
  id: string;
  order_index: number;
  is_active: number;
  updated_at: string | null;
  payload: string;
}

interface ExistingSettingRow {
  key: string;
  payload: string;
  updated_at: string;
}

function buildMultiInsertProductChunks(
  db: D1DatabaseLike,
  rows: Array<{
    id: string;
    slug: string | null;
    code_lower: string | null;
    category_id: string | null;
    is_active: number;
    sort_order: number;
    updated_at: string;
    payload: string;
  }>,
  isFullMode: boolean
): { stmts: D1PreparedStatementLike[]; estimates: number[]; rowCounts: number[] } {
  const stmts: D1PreparedStatementLike[] = [];
  const estimates: number[] = [];
  const rowCounts: number[] = [];
  for (let i = 0; i < rows.length; i += D1_ROWS_PER_MULTI_INSERT) {
    const chunk = rows.slice(i, i + D1_ROWS_PER_MULTI_INSERT);
    const valueClauses: string[] = [];
    const params: unknown[] = [];
    let p = 1;
    for (const row of chunk) {
      valueClauses.push(`(?${p}, ?${p + 1}, ?${p + 2}, ?${p + 3}, ?${p + 4}, ?${p + 5}, ?${p + 6}, ?${p + 7})`);
      p += 8;
      params.push(
        row.id,
        row.slug,
        row.code_lower,
        row.category_id,
        row.is_active,
        row.sort_order,
        row.updated_at,
        row.payload
      );
    }
    const sql = isFullMode
      ? `INSERT INTO products (id, slug, code_lower, category_id, is_active, sort_order, updated_at, payload)
         VALUES ${valueClauses.join(', ')}
         ON CONFLICT(id) DO UPDATE SET
           slug = excluded.slug,
           code_lower = excluded.code_lower,
           category_id = excluded.category_id,
           is_active = excluded.is_active,
           sort_order = excluded.sort_order,
           updated_at = excluded.updated_at,
           payload = excluded.payload`
      : `INSERT INTO products (id, slug, code_lower, category_id, is_active, sort_order, updated_at, payload)
         VALUES ${valueClauses.join(', ')}`;
    stmts.push(db.prepare(sql).bind(...params));
    estimates.push(chunk.length * D1_MAX_ESTIMATED_WRITES_PER_PRODUCT);
    rowCounts.push(chunk.length);
  }
  return { stmts, estimates, rowCounts };
}

function buildIncrementalProductUpdateStmt(
  db: D1DatabaseLike,
  id: string,
  changes: {
    slug?: string | null;
    code_lower?: string | null;
    category_id?: string | null;
    is_active?: number;
    sort_order?: number;
    updated_at?: string;
    payload?: string;
  }
): { stmt: D1PreparedStatementLike; estimatedWrites: number } | null {
  const setClauses: string[] = [];
  const params: unknown[] = [];
  let p = 1;
  let indexWrites = 0;

  if ('slug' in changes) {
    setClauses.push(`slug = ?${p++}`);
    params.push(changes.slug ?? null);
    indexWrites += 1; // idx_products_lookup_slug_p5
  }
  if ('code_lower' in changes) {
    setClauses.push(`code_lower = ?${p++}`);
    params.push(changes.code_lower ?? null);
    indexWrites += 1; // idx_products_lookup_code_p5
  }
  if ('category_id' in changes) {
    setClauses.push(`category_id = ?${p++}`);
    params.push(changes.category_id ?? null);
  }
  if ('is_active' in changes) {
    setClauses.push(`is_active = ?${p++}`);
    params.push(changes.is_active);
  }
  if ('sort_order' in changes) {
    setClauses.push(`sort_order = ?${p++}`);
    params.push(changes.sort_order);
  }
  if ('is_active' in changes || 'sort_order' in changes) {
    indexWrites += 1; // idx_products_active_sort_id
  }
  if ('updated_at' in changes) {
    setClauses.push(`updated_at = ?${p++}`);
    params.push(changes.updated_at);
  }
  if ('payload' in changes) {
    setClauses.push(`payload = ?${p++}`);
    params.push(changes.payload);
  }
  if (setClauses.length === 0) return null;

  params.push(id);
  return {
    stmt: db.prepare(`UPDATE products SET ${setClauses.join(', ')} WHERE id = ?${p}`).bind(...params),
    estimatedWrites: 1 + indexWrites,
  };
}

function buildMultiInsertCategoryChunks(
  db: D1DatabaseLike,
  rows: Array<{
    id: string;
    kind: 'category' | 'subcategory';
    slug: string | null;
    main_id: string | null;
    sort_order: number;
    is_active: number;
    updated_at: string;
    payload: string;
  }>,
  isFullMode: boolean
): { stmts: D1PreparedStatementLike[]; estimates: number[]; rowCounts: number[] } {
  const stmts: D1PreparedStatementLike[] = [];
  const estimates: number[] = [];
  const rowCounts: number[] = [];
  for (let i = 0; i < rows.length; i += D1_ROWS_PER_MULTI_INSERT) {
    const chunk = rows.slice(i, i + D1_ROWS_PER_MULTI_INSERT);
    const valueClauses: string[] = [];
    const params: unknown[] = [];
    let p = 1;
    for (const row of chunk) {
      valueClauses.push(`(?${p}, ?${p + 1}, ?${p + 2}, ?${p + 3}, ?${p + 4}, ?${p + 5}, ?${p + 6}, ?${p + 7})`);
      p += 8;
      params.push(
        row.id,
        row.kind,
        row.slug,
        row.main_id,
        row.sort_order,
        row.is_active,
        row.updated_at,
        row.payload
      );
    }
    const sql = isFullMode
      ? `INSERT INTO categories (id, kind, slug, main_id, sort_order, is_active, updated_at, payload)
         VALUES ${valueClauses.join(', ')}
         ON CONFLICT(id) DO UPDATE SET
           kind = excluded.kind,
           slug = excluded.slug,
           main_id = excluded.main_id,
           sort_order = excluded.sort_order,
           is_active = excluded.is_active,
           updated_at = excluded.updated_at,
           payload = excluded.payload`
      : `INSERT INTO categories (id, kind, slug, main_id, sort_order, is_active, updated_at, payload)
         VALUES ${valueClauses.join(', ')}`;
    stmts.push(db.prepare(sql).bind(...params));
    estimates.push(chunk.length * D1_MAX_ESTIMATED_WRITES_PER_CATEGORY);
    rowCounts.push(chunk.length);
  }
  return { stmts, estimates, rowCounts };
}

function buildIncrementalCategoryUpdateStmt(
  db: D1DatabaseLike,
  id: string,
  changes: {
    kind?: 'category' | 'subcategory';
    slug?: string | null;
    main_id?: string | null;
    sort_order?: number;
    is_active?: number;
    updated_at?: string;
    payload?: string;
  }
): { stmt: D1PreparedStatementLike; estimatedWrites: number } | null {
  const setClauses: string[] = [];
  const params: unknown[] = [];
  let p = 1;
  let indexWrites = 0;

  if ('kind' in changes) {
    setClauses.push(`kind = ?${p++}`);
    params.push(changes.kind);
  }
  if ('slug' in changes) {
    setClauses.push(`slug = ?${p++}`);
    params.push(changes.slug ?? null);
  }
  if ('main_id' in changes) {
    setClauses.push(`main_id = ?${p++}`);
    params.push(changes.main_id ?? null);
  }
  if ('sort_order' in changes) {
    setClauses.push(`sort_order = ?${p++}`);
    params.push(changes.sort_order);
  }
  if ('kind' in changes || 'sort_order' in changes) {
    indexWrites += 1; // idx_categories_kind_sort
  }
  if ('is_active' in changes) {
    setClauses.push(`is_active = ?${p++}`);
    params.push(changes.is_active);
  }
  if ('updated_at' in changes) {
    setClauses.push(`updated_at = ?${p++}`);
    params.push(changes.updated_at);
  }
  if ('payload' in changes) {
    setClauses.push(`payload = ?${p++}`);
    params.push(changes.payload);
  }
  if (setClauses.length === 0) return null;

  params.push(id);
  return {
    stmt: db.prepare(`UPDATE categories SET ${setClauses.join(', ')} WHERE id = ?${p}`).bind(...params),
    estimatedWrites: 1 + indexWrites,
  };
}

function buildMultiInsertBannerChunks(
  db: D1DatabaseLike,
  rows: Array<{
    id: string;
    order_index: number;
    is_active: number;
    updated_at: string;
    payload: string;
  }>,
  isFullMode: boolean
): { stmts: D1PreparedStatementLike[]; estimates: number[]; rowCounts: number[] } {
  const stmts: D1PreparedStatementLike[] = [];
  const estimates: number[] = [];
  const rowCounts: number[] = [];
  for (let i = 0; i < rows.length; i += D1_ROWS_PER_MULTI_INSERT) {
    const chunk = rows.slice(i, i + D1_ROWS_PER_MULTI_INSERT);
    const valueClauses: string[] = [];
    const params: unknown[] = [];
    let p = 1;
    for (const row of chunk) {
      valueClauses.push(`(?${p}, ?${p + 1}, ?${p + 2}, ?${p + 3}, ?${p + 4})`);
      p += 5;
      params.push(row.id, row.order_index, row.is_active, row.updated_at, row.payload);
    }
    const sql = isFullMode
      ? `INSERT INTO banners (id, order_index, is_active, updated_at, payload)
         VALUES ${valueClauses.join(', ')}
         ON CONFLICT(id) DO UPDATE SET
           order_index = excluded.order_index,
           is_active = excluded.is_active,
           updated_at = excluded.updated_at,
           payload = excluded.payload`
      : `INSERT INTO banners (id, order_index, is_active, updated_at, payload)
         VALUES ${valueClauses.join(', ')}`;
    stmts.push(db.prepare(sql).bind(...params));
    estimates.push(chunk.length * D1_MAX_ESTIMATED_WRITES_PER_BANNER);
    rowCounts.push(chunk.length);
  }
  return { stmts, estimates, rowCounts };
}

async function writeChangedSyncMetaEntries(
  db: D1DatabaseLike,
  existingMeta: Record<string, string>,
  entries: Array<[string, string]>,
  nowIso: string,
  budget: WriteBudgetContext
): Promise<number> {
  const changed = entries.filter(([k, v]) => existingMeta[k] !== v);
  if (changed.length === 0) return 0;

  const stmts = changed.map(([k, v]) =>
    db
      .prepare(
        `INSERT INTO sync_meta (key, value, updated_at)
         VALUES (?1, ?2, ?3)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
      .bind(k, v, nowIso)
  );
  const estimates = changed.map(() => 1);
  const result = await runBatchChunkedWithBudget(db, stmts, estimates, budget, { isMeta: true });
  if (!result.limitError) {
    for (let i = 0; i < result.executedStmts; i++) {
      const [k, v] = changed[i];
      existingMeta[k] = v;
    }
  }
  return result.rowsWritten;
}

async function fetchExistingProductsByIds(
  db: D1DatabaseLike,
  ids: string[]
): Promise<{ map: Map<string, ExistingProductRow>; rowsRead: number }> {
  const map = new Map<string, ExistingProductRow>();
  if (ids.length === 0) return { map, rowsRead: 0 };

  let rowsRead = 0;
  for (let i = 0; i < ids.length; i += D1_DELETE_IN_CHUNK_SIZE) {
    const chunk = ids.slice(i, i + D1_DELETE_IN_CHUNK_SIZE);
    const ph = chunk.map((_, idx) => `?${idx + 1}`).join(', ');
    const res = await db
      .prepare(
        `SELECT id, slug, code_lower, category_id, is_active, sort_order, updated_at, payload FROM products WHERE id IN (${ph})`
      )
      .bind(...chunk)
      .all<ExistingProductRow>();
    const rows = res.results || [];
    rowsRead += extractRowsRead(res, rows.length);
    for (const r of rows) {
      map.set(String(r.id), r);
    }
  }
  return { map, rowsRead };
}

async function fetchExistingCategoriesByIds(
  db: D1DatabaseLike,
  ids: string[]
): Promise<{ map: Map<string, ExistingCategoryRow>; rowsRead: number }> {
  const map = new Map<string, ExistingCategoryRow>();
  if (ids.length === 0) return { map, rowsRead: 0 };

  let rowsRead = 0;
  for (let i = 0; i < ids.length; i += D1_DELETE_IN_CHUNK_SIZE) {
    const chunk = ids.slice(i, i + D1_DELETE_IN_CHUNK_SIZE);
    const ph = chunk.map((_, idx) => `?${idx + 1}`).join(', ');
    const res = await db
      .prepare(
        `SELECT id, kind, slug, main_id, sort_order, is_active, updated_at, payload FROM categories WHERE id IN (${ph})`
      )
      .bind(...chunk)
      .all<ExistingCategoryRow>();
    const rows = res.results || [];
    rowsRead += extractRowsRead(res, rows.length);
    for (const r of rows) {
      map.set(String(r.id), r);
    }
  }
  return { map, rowsRead };
}

async function fetchExistingPublicSettingsByKeys(
  db: D1DatabaseLike,
  keys: string[]
): Promise<{ map: Map<string, ExistingSettingRow>; rowsRead: number }> {
  const map = new Map<string, ExistingSettingRow>();
  if (keys.length === 0) return { map, rowsRead: 0 };

  let rowsRead = 0;
  for (let i = 0; i < keys.length; i += D1_DELETE_IN_CHUNK_SIZE) {
    const chunk = keys.slice(i, i + D1_DELETE_IN_CHUNK_SIZE);
    const ph = chunk.map((_, idx) => `?${idx + 1}`).join(', ');
    const res = await db
      .prepare(`SELECT key, payload, updated_at FROM public_settings WHERE key IN (${ph})`)
      .bind(...chunk)
      .all<ExistingSettingRow>();
    const rows = res.results || [];
    rowsRead += extractRowsRead(res, rows.length);
    for (const r of rows) {
      map.set(String(r.key), r);
    }
  }
  return { map, rowsRead };
}

async function fetchD1BaselineSummary(
  db: D1DatabaseLike,
  table: 'products' | 'categories' | 'banners' | 'public_settings',
  whereClause = ''
): Promise<{ count: number; maxUpdatedAt: string | null; rowsRead: number }> {
  const res = await db
    .prepare(`SELECT COUNT(*) AS cnt, MAX(updated_at) AS max_updated_at FROM ${table} ${whereClause}`)
    .all<{ cnt: number; max_updated_at: string | null }>();
  const row = res.results?.[0];
  return {
    count: Number(row?.cnt || 0),
    maxUpdatedAt: row?.max_updated_at ? String(row.max_updated_at) : null,
    rowsRead: extractRowsRead(res, 1),
  };
}

async function fetchD1TableCount(
  db: D1DatabaseLike,
  table: 'products' | 'categories' | 'banners' | 'public_settings',
  whereClause = ''
): Promise<{ count: number; rowsRead: number }> {
  const res = await db
    .prepare(`SELECT COUNT(*) AS cnt FROM ${table} ${whereClause}`)
    .all<{ cnt: number }>();
  const row = res.results?.[0];
  return {
    count: Number(row?.cnt || 0),
    rowsRead: extractRowsRead(res, 1),
  };
}

export interface SyncCatalogOptions {
  requireServiceRole?: boolean;
  mode?: CatalogSyncMode;
  confirmFullSync?: boolean;
  kvOnly?: boolean;
  scopes?: CatalogSyncScope[];
  nowMs?: number;
  reconcileDeletes?: boolean;
  maxRowsPerRun?: number;
  maxRequestsPerRun?: number;
  ctx?: ExecutionContextLike;
}

/**
 * Supabase -> D1 catalog sync.
 *
 * - Default mode is STRICTLY `incremental`:
 *   - Queries Supabase with `updated_at > last_successful_sync - overlap` so unchanged rows
 *     are NEVER downloaded again (zero full-catalog egress).
 *   - Fetches ONLY matching candidate IDs from D1 and inserts/updates ONLY changed fields/rows.
 *   - Reconciles hard-deletes with lightweight `select=id` queries at most once daily (>= 24h).
 * - `mode: 'full'` is admin-only, manual, and requires `confirmFullSync: true`; even in full mode,
 *   unchanged rows are skipped and never rewritten.
 * - Enforces a daily write guard stopping safely before 90,000 rows written/day.
 * - On any D1 write-limit error, trips an in-memory circuit breaker until next UTC midnight reset.
 */
export async function syncCatalogToD1(
  env: CatalogMediaEnv,
  supabaseConfig: SupabaseRuntimeConfig,
  options?: SyncCatalogOptions
): Promise<CatalogSyncResult> {
  const mode: CatalogSyncMode = options?.mode === 'full' ? 'full' : 'incremental';
  const nowMs = typeof options?.nowMs === 'number' && Number.isFinite(options.nowMs) ? options.nowMs : Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const emptyGuard = buildWriteGuardStatus({}, 0, nowMs);

  const db = env.CATALOG_DB;
  const kvOnlyRequested = options?.kvOnly === true;

  if (mode === 'full' && options?.confirmFullSync !== true) {
    return {
      success: false,
      sync_status: 'error',
      mode,
      counts: { products: 0, categories: 0, subcategories: 0, banners: 0, public_settings: 0 },
      rows_read: 0,
      rows_changed: 0,
      rows_written: 0,
      skipped_unchanged: 0,
      meta_rows_written: 0,
      daily_guard: emptyGuard,
      last_sync_at: null,
      source: kvOnlyRequested ? 'supabase_to_kv' : 'supabase_to_d1',
      error: 'Manual full sync requires explicit confirmation (confirmFullSync: true)',
    };
  }

  if (options?.requireServiceRole && !supabaseConfig.serviceRoleKey) {
    return {
      success: false,
      sync_status: 'error',
      mode,
      counts: { products: 0, categories: 0, subcategories: 0, banners: 0, public_settings: 0 },
      rows_read: 0,
      rows_changed: 0,
      rows_written: 0,
      skipped_unchanged: 0,
      meta_rows_written: 0,
      daily_guard: emptyGuard,
      last_sync_at: null,
      source: kvOnlyRequested ? 'supabase_to_kv' : 'supabase_to_d1',
      error: 'SUPABASE_SERVICE_ROLE_KEY is required for admin catalog sync',
    };
  }

  if (syncInFlight) {
    return {
      success: false,
      sync_status: 'blocked',
      mode,
      counts: { products: 0, categories: 0, subcategories: 0, banners: 0, public_settings: 0 },
      rows_read: 0,
      rows_changed: 0,
      rows_written: 0,
      skipped_unchanged: 0,
      meta_rows_written: 0,
      guard_stopped: true,
      daily_guard: emptyGuard,
      last_sync_at: null,
      source: kvOnlyRequested ? 'supabase_to_kv' : 'supabase_to_d1',
      snapshot_published: false,
      snapshot_version: staleSnapshotInMemory?.version || null,
      error: 'sync_already_in_progress',
    };
  }

  const runDirectKvBootstrap = async (
    reason: string,
    d1QuotaBlocked: boolean
  ): Promise<CatalogSyncResult> => {
    const boot = await publishPublicCatalogSnapshotFromSupabase(env, supabaseConfig, {
      ctx: options?.ctx,
      nowMs,
      maxRequestsPerRun: options?.maxRequestsPerRun,
      preferServiceRole: Boolean(supabaseConfig.serviceRoleKey),
    });
    if (boot.snapshot) {
      return {
        success: d1QuotaBlocked ? true : true,
        sync_status: d1QuotaBlocked ? 'partial' : 'ok',
        mode,
        counts: {
          products: boot.snapshot.products.length,
          categories: boot.snapshot.categories.length,
          subcategories: boot.snapshot.subcategories.length,
          banners: boot.snapshot.banners.length,
          public_settings: Object.keys(boot.snapshot.public_settings || {}).length,
        },
        rows_read: boot.rowsRead,
        rows_changed: boot.kvWrites > 0 ? boot.snapshot.products.length : 0,
        rows_written: 0,
        skipped_unchanged: boot.kvWrites === 0 ? boot.snapshot.products.length : 0,
        meta_rows_written: 0,
        daily_guard: {
          ...emptyGuard,
          blocked: d1QuotaBlocked,
          blocked_reason: d1QuotaBlocked ? reason : null,
        },
        last_sync_at: boot.snapshot.generated_at,
        source: 'supabase_to_kv',
        snapshot_published: boot.published,
        snapshot_version: boot.snapshot.version,
        snapshot_hash: boot.snapshot.hash,
        snapshot_bytes: boot.uncompressedBytes,
        snapshot_compressed_bytes: boot.compressedBytes,
        snapshot_chunk_count: boot.chunkCount,
        snapshot_encoding: boot.encoding,
        kv_writes: boot.kvWrites,
        d1_quota_blocked: d1QuotaBlocked,
        requests_made: boot.requestsMade,
        ...(d1QuotaBlocked ? { error: `KV snapshot published cleanly; D1 mirror deferred: ${reason}` } : {}),
      };
    }
    return {
      success: false,
      sync_status: d1QuotaBlocked ? 'blocked' : 'error',
      mode,
      counts: { products: 0, categories: 0, subcategories: 0, banners: 0, public_settings: 0 },
      rows_read: boot.rowsRead,
      rows_changed: 0,
      rows_written: 0,
      skipped_unchanged: 0,
      meta_rows_written: 0,
      guard_stopped: d1QuotaBlocked || boot.capExceeded,
      daily_guard: emptyGuard,
      last_sync_at: null,
      source: 'supabase_to_kv',
      snapshot_published: false,
      d1_quota_blocked: d1QuotaBlocked,
      requests_made: boot.requestsMade,
      error: boot.error || reason,
    };
  };

  // Explicit KV-only bootstrap (zero D1 reads/writes) — admin-confirmed full seed or empty-store bootstrap
  if (kvOnlyRequested || !db) {
    if (kvOnlyRequested && mode === 'full' && env.CATALOG_SNAPSHOT_KV) {
      const bootTask = runDirectKvBootstrap('KV-only mode requested', false);
      syncInFlight = bootTask.finally(() => {
        syncInFlight = null;
      });
      return syncInFlight;
    }
    if (!db && mode === 'full' && options?.confirmFullSync === true && env.CATALOG_SNAPSHOT_KV) {
      const bootTask = runDirectKvBootstrap('CATALOG_DB not bound; published snapshot directly to KV', false);
      syncInFlight = bootTask.finally(() => {
        syncInFlight = null;
      });
      return syncInFlight;
    }
    return {
      success: false,
      sync_status: 'error',
      mode,
      counts: { products: 0, categories: 0, subcategories: 0, banners: 0, public_settings: 0 },
      rows_read: 0,
      rows_changed: 0,
      rows_written: 0,
      skipped_unchanged: 0,
      meta_rows_written: 0,
      daily_guard: emptyGuard,
      last_sync_at: null,
      source: 'supabase_to_d1',
      error: !db ? 'CATALOG_DB binding is not configured' : 'KV-only bootstrap requires mode=full and confirmFullSync=true',
    };
  }

  // Fast-fail before touching D1 if circuit breaker is already tripped until UTC reset
  if (
    d1WriteLimitBlockedUntilMs > nowMs &&
    d1WriteLimitBlockedDateUtc === getUtcDateKey(nowMs)
  ) {
    if (mode === 'full' && options?.confirmFullSync === true && env.CATALOG_SNAPSHOT_KV) {
      const bootTask = runDirectKvBootstrap(
        emptyGuard.blocked_reason || 'D1 write limit active until UTC reset',
        true
      );
      syncInFlight = bootTask.finally(() => {
        syncInFlight = null;
      });
      return syncInFlight;
    }
    return {
      success: false,
      sync_status: 'blocked',
      mode,
      counts: { products: 0, categories: 0, subcategories: 0, banners: 0, public_settings: 0 },
      rows_read: 0,
      rows_changed: 0,
      rows_written: 0,
      skipped_unchanged: 0,
      meta_rows_written: 0,
      guard_stopped: true,
      daily_guard: emptyGuard,
      last_sync_at: null,
      source: 'supabase_to_d1',
      d1_quota_blocked: true,
      error: emptyGuard.blocked_reason || 'D1 write limit active until UTC reset',
    };
  }

  const allowedScopes = new Set<CatalogSyncScope>(
    Array.isArray(options?.scopes) && options!.scopes.length > 0
      ? options!.scopes
      : ['categories', 'banners', 'settings', 'products']
  );

  const task = (async (): Promise<CatalogSyncResult> => {
    const useServiceRole = Boolean(supabaseConfig.serviceRoleKey);
    let totalRowsRead = 0;

    try {
      await ensureD1Schema(db);
    } catch (err: any) {
      const safeErr = String(err?.message || 'D1 schema init failed').slice(0, 180);
      const isQuotaErr = isD1WriteLimitError(err) || /exceeded.*limit|daily row/i.test(safeErr);
      if (isQuotaErr) {
        tripD1WriteLimitCircuitBreaker(safeErr, nowMs);
        if (mode === 'full' && options?.confirmFullSync === true && env.CATALOG_SNAPSHOT_KV) {
          return runDirectKvBootstrap(safeErr, true);
        }
      }
      return {
        success: false,
        sync_status: isQuotaErr ? 'blocked' : 'error',
        mode,
        counts: { products: 0, categories: 0, subcategories: 0, banners: 0, public_settings: 0 },
        rows_read: 0,
        rows_changed: 0,
        rows_written: 0,
        skipped_unchanged: 0,
        meta_rows_written: 0,
        daily_guard: buildWriteGuardStatus({}, 0, nowMs),
        last_sync_at: null,
        source: 'supabase_to_d1',
        ...(isQuotaErr ? { d1_quota_blocked: true } : {}),
        error: safeErr,
      };
    }

    let existingMeta: Record<string, string> = {};
    try {
      const metaRes = await db
        .prepare(`SELECT key, value FROM sync_meta`)
        .all<{ key: string; value: string }>();
      totalRowsRead += extractRowsRead(metaRes, (metaRes.results || []).length);
      for (const r of metaRes.results || []) {
        if (r?.key) existingMeta[r.key] = String(r.value ?? '');
      }
    } catch {
      existingMeta = {};
    }

    const preGuard = buildWriteGuardStatus(existingMeta, 0, nowMs);
    if (preGuard.blocked) {
      return {
        success: false,
        sync_status: 'blocked',
        mode,
        counts: {
          products: Number(existingMeta.products_count || 0),
          categories: Number(existingMeta.categories_count || 0),
          subcategories: Number(existingMeta.subcategories_count || 0),
          banners: Number(existingMeta.banners_count || 0),
          public_settings: Number(existingMeta.public_settings_count || 0),
        },
        rows_read: totalRowsRead,
        rows_changed: 0,
        rows_written: 0,
        skipped_unchanged: 0,
        meta_rows_written: 0,
        guard_stopped: true,
        daily_guard: preGuard,
        last_sync_at: existingMeta.last_sync_at || null,
        source: 'supabase_to_d1',
        error: preGuard.blocked_reason || 'Daily D1 write guard limit reached',
      };
    }

    const budget: WriteBudgetContext = {
      nowMs,
      dateUtc: preGuard.date_utc,
      resetAtUtc: preGuard.reset_at_utc,
      initialWrittenToday: preGuard.rows_written_today,
      writtenThisRun: 0,
      metaWrittenThisRun: 0,
      maxRowsPerRun:
        typeof options?.maxRowsPerRun === 'number' && Number.isFinite(options.maxRowsPerRun) && options.maxRowsPerRun >= 0
          ? Math.floor(options.maxRowsPerRun)
          : D1_DEFAULT_MAX_ROWS_PER_RUN,
      requestsThisRun: 0,
      maxRequestsPerRun:
        typeof options?.maxRequestsPerRun === 'number' && Number.isFinite(options.maxRequestsPerRun) && options.maxRequestsPerRun >= 0
          ? Math.floor(options.maxRequestsPerRun)
          : D1_DEFAULT_MAX_REQUESTS_PER_RUN,
      guardStopped: false,
      limitErrorBlocked: false,
      blockedReason: null,
    };

    const errors: string[] = [];
    const tableStats = {
      products: createEmptyTableStats(),
      categories: createEmptyTableStats(),
      subcategories: createEmptyTableStats(),
      banners: createEmptyTableStats(),
      public_settings: createEmptyTableStats(),
    };
    const perTable = {
      products: {
        count: Number(existingMeta.products_count || 0),
        last_sync_at: existingMeta.products_last_successful_sync_at || existingMeta.products_last_sync_at || null,
        error: null as string | null,
      },
      categories: {
        count: Number(existingMeta.categories_count || 0),
        last_sync_at: existingMeta.categories_last_successful_sync_at || existingMeta.categories_last_sync_at || null,
        error: null as string | null,
      },
      subcategories: {
        count: Number(existingMeta.subcategories_count || 0),
        last_sync_at: existingMeta.subcategories_last_sync_at || null,
        error: null as string | null,
      },
      banners: {
        count: Number(existingMeta.banners_count || 0),
        last_sync_at: existingMeta.banners_last_successful_sync_at || existingMeta.banners_last_sync_at || null,
        error: null as string | null,
      },
      public_settings: {
        count: Number(existingMeta.public_settings_count || 0),
        last_sync_at: existingMeta.public_settings_last_successful_sync_at || existingMeta.public_settings_last_sync_at || null,
        error: null as string | null,
      },
    };
    const pendingMetaEntries: Array<[string, string]> = [];

    // 1. Sync categories (+ subcategories)
    if (allowedScopes.has('categories') && !budget.guardStopped && !budget.limitErrorBlocked) {
      try {
        let lastCatSyncIso =
          existingMeta.categories_last_successful_sync_at ||
          existingMeta.categories_last_sync_at ||
          existingMeta.last_sync_at ||
          '';

        if (mode === 'incremental' && !lastCatSyncIso) {
          const baseline = await fetchD1BaselineSummary(db, 'categories');
          tableStats.categories.rows_read += baseline.rowsRead;
          totalRowsRead += baseline.rowsRead;
          if (baseline.count > 0 && baseline.maxUpdatedAt) {
            lastCatSyncIso = baseline.maxUpdatedAt;
          }
        }

        if (mode === 'incremental' && !lastCatSyncIso) {
          throw new Error('Categories baseline missing in D1; run confirmed Manual Full Sync first');
        }

        const catCursorIso = mode === 'incremental' ? computeIncrementalCursorIso(lastCatSyncIso) : null;
        if (!consumeSyncRequestBudget(budget)) {
          throw new Error(budget.blockedReason || 'Per-run request cap exceeded');
        }
        const catBundle = await fetchCategoriesFromSupabase(supabaseConfig, useServiceRole, catCursorIso);

        const catStats = tableStats.categories;
        const subStats = tableStats.subcategories;
        catStats.source_count = catBundle.categories.length;
        subStats.source_count = catBundle.subcategories.length;

        const candidateIds: string[] = [];
        for (const cat of catBundle.categories) {
          if (cat?.id) candidateIds.push(String(cat.id));
        }
        for (const sub of catBundle.subcategories) {
          const subId = sub?.sub_id ?? sub?.id;
          if (subId) candidateIds.push(`sub:${String(subId)}`);
        }

        let existingMap: Map<string, ExistingCategoryRow>;
        if (mode === 'full') {
          const existingRes = await db
            .prepare(`SELECT id, kind, slug, main_id, sort_order, is_active, updated_at, payload FROM categories`)
            .all<ExistingCategoryRow>();
          const existingRows = existingRes.results || [];
          const catRowsRead = extractRowsRead(existingRes, existingRows.length);
          catStats.rows_read += catRowsRead;
          totalRowsRead += catRowsRead;
          existingMap = new Map(existingRows.map((r) => [String(r.id), r]));
        } else {
          const loaded = await fetchExistingCategoriesByIds(db, Array.from(new Set(candidateIds)));
          catStats.rows_read += loaded.rowsRead;
          totalRowsRead += loaded.rowsRead;
          existingMap = loaded.map;
        }

        const toInsert: Array<{
          id: string;
          kind: 'category' | 'subcategory';
          slug: string | null;
          main_id: string | null;
          sort_order: number;
          is_active: number;
          updated_at: string;
          payload: string;
        }> = [];
        const updateStmts: D1PreparedStatementLike[] = [];
        const updateEstimates: number[] = [];
        const keepIds = new Set<string>();

        const processCatEntry = (
          id: string,
          kind: 'category' | 'subcategory',
          slug: string | null,
          mainId: string | null,
          sortOrder: number,
          isActive: number,
          sourceUpdatedAt: string,
          obj: Record<string, any>
        ) => {
          keepIds.add(id);
          const stat = kind === 'subcategory' ? subStats : catStats;
          const payload = JSON.stringify(obj);
          const existing = existingMap.get(id);

          if (!existing) {
            toInsert.push({
              id,
              kind,
              slug,
              main_id: mainId,
              sort_order: sortOrder,
              is_active: isActive,
              updated_at: sourceUpdatedAt || nowIso,
              payload,
            });
            stat.inserted += 1;
            return;
          }

          const existingParsed = safeJsonParseObject(existing.payload);
          const existingHash = existingParsed ? computeCanonicalContentHash(existingParsed) : '';
          const nextHash = computeCanonicalContentHash(obj);

          const changes: Parameters<typeof buildIncrementalCategoryUpdateStmt>[2] = {};
          if (existing.kind !== kind) changes.kind = kind;
          if ((existing.slug ?? null) !== slug) changes.slug = slug;
          if ((existing.main_id ?? null) !== mainId) changes.main_id = mainId;
          if (Number(existing.sort_order ?? 0) !== sortOrder) changes.sort_order = sortOrder;
          if (Number(existing.is_active ?? 1) !== isActive) changes.is_active = isActive;
          if (existingHash !== nextHash) changes.payload = payload;

          if (sourceUpdatedAt) {
            const existingTs = normalizeComparableTimestamp(existing.updated_at);
            const nextTs = normalizeComparableTimestamp(sourceUpdatedAt);
            if (existingTs !== nextTs) {
              changes.updated_at = sourceUpdatedAt;
            }
          } else if (Object.keys(changes).length > 0) {
            changes.updated_at = nowIso;
          }

          if (Object.keys(changes).length === 0) {
            stat.skipped_unchanged += 1;
            return;
          }
          const built = buildIncrementalCategoryUpdateStmt(db, id, changes);
          if (built) {
            updateStmts.push(built.stmt);
            updateEstimates.push(built.estimatedWrites);
            stat.updated += 1;
          }
        };

        for (const cat of catBundle.categories) {
          if (!cat?.id) continue;
          processCatEntry(
            String(cat.id),
            'category',
            cat.slug ? String(cat.slug) : null,
            null,
            Number.isFinite(Number(cat.sort_order)) ? Number(cat.sort_order) : 0,
            cat.is_active === false ? 0 : 1,
            String(cat.updated_at || ''),
            cat
          );
        }
        for (const sub of catBundle.subcategories) {
          const subId = sub?.sub_id ?? sub?.id;
          if (!subId) continue;
          processCatEntry(
            `sub:${String(subId)}`,
            'subcategory',
            String(subId),
            sub.main_id ? String(sub.main_id) : null,
            Number.isFinite(Number(sub.sort_order)) ? Number(sub.sort_order) : 0,
            sub.is_active === false ? 0 : 1,
            String(sub.updated_at || ''),
            sub
          );
        }

        const insertChunks = buildMultiInsertCategoryChunks(db, toInsert, false);
        if (insertChunks.stmts.length > 0) {
          const res = await runBatchChunkedWithBudget(db, insertChunks.stmts, insertChunks.estimates, budget);
          catStats.rows_written += res.rowsWritten;
          if (res.stopped) catStats.guard_stopped = true;
        }

        if (updateStmts.length > 0 && !budget.guardStopped && !budget.limitErrorBlocked) {
          const res = await runBatchChunkedWithBudget(db, updateStmts, updateEstimates, budget);
          catStats.rows_written += res.rowsWritten;
          if (res.stopped) catStats.guard_stopped = true;
        }

        // Delete reconciliation: full mode uses fetched IDs; incremental mode reconciles IDs at most once daily (>= 24h)
        const lastCatReconcileMs = Date.parse(existingMeta.categories_last_id_reconcile_at || '');
        const shouldDailyCatReconcile =
          mode === 'incremental' &&
          options?.reconcileDeletes !== false &&
          (!Number.isFinite(lastCatReconcileMs) || nowMs - lastCatReconcileMs >= CATALOG_DELETE_RECONCILE_INTERVAL_MS);

        if (
          mode === 'full' &&
          catBundle.categories.length > 0 &&
          !catBundle.subcategoriesError &&
          !budget.guardStopped &&
          !budget.limitErrorBlocked
        ) {
          const toDeleteIds: string[] = [];
          for (const [id, row] of existingMap.entries()) {
            if (!keepIds.has(id)) {
              toDeleteIds.push(id);
              if (row.kind === 'subcategory') subStats.deleted += 1;
              else catStats.deleted += 1;
            }
          }
          if (toDeleteIds.length > 0) {
            const delChunks = buildDeleteChunks(db, 'categories', toDeleteIds, D1_MAX_ESTIMATED_WRITES_PER_CATEGORY);
            const res = await runBatchChunkedWithBudget(db, delChunks.stmts, delChunks.estimates, budget);
            catStats.rows_written += res.rowsWritten;
            if (res.stopped) catStats.guard_stopped = true;
          }
          pendingMetaEntries.push(['categories_last_id_reconcile_at', nowIso]);
        } else if (shouldDailyCatReconcile && !budget.guardStopped && !budget.limitErrorBlocked) {
          if (!consumeSyncRequestBudget(budget)) {
            throw new Error(budget.blockedReason || 'Per-run request cap exceeded');
          }
          const remoteIds = await fetchCategoryIdsFromSupabase(supabaseConfig, useServiceRole);
          const d1IdsRes = await db
            .prepare(`SELECT id, kind FROM categories`)
            .all<{ id: string; kind: string }>();
          const d1IdRows = d1IdsRes.results || [];
          const idRowsRead = extractRowsRead(d1IdsRes, d1IdRows.length);
          catStats.rows_read += idRowsRead;
          totalRowsRead += idRowsRead;

          const toDeleteIds: string[] = [];
          if (remoteIds.categoryIds.size > 0) {
            for (const row of d1IdRows) {
              const id = String(row.id);
              if (row.kind === 'subcategory') {
                if (remoteIds.subcategoriesOk && !remoteIds.subcategoryIds.has(id)) {
                  toDeleteIds.push(id);
                  subStats.deleted += 1;
                }
              } else if (!remoteIds.categoryIds.has(id)) {
                toDeleteIds.push(id);
                catStats.deleted += 1;
              }
            }
          }
          if (toDeleteIds.length > 0) {
            const delChunks = buildDeleteChunks(db, 'categories', toDeleteIds, D1_MAX_ESTIMATED_WRITES_PER_CATEGORY);
            const res = await runBatchChunkedWithBudget(db, delChunks.stmts, delChunks.estimates, budget);
            catStats.rows_written += res.rowsWritten;
            if (res.stopped) catStats.guard_stopped = true;
          }
          if (!budget.guardStopped && !budget.limitErrorBlocked) {
            pendingMetaEntries.push(['categories_last_id_reconcile_at', nowIso]);
          }
        }

        catStats.rows_changed = catStats.inserted + catStats.updated + catStats.deleted;
        subStats.rows_changed = subStats.inserted + subStats.updated + subStats.deleted;
        const catTableChanged = catStats.rows_changed + subStats.rows_changed > 0;

        let finalCatCount = Number(existingMeta.categories_count || 0);
        let finalSubCount = Number(existingMeta.subcategories_count || 0);
        if (mode === 'full') {
          finalCatCount = catBundle.categories.length;
          finalSubCount = catBundle.subcategoriesError ? finalSubCount : catBundle.subcategories.length;
        } else if (catStats.inserted > 0 || catStats.deleted > 0 || !existingMeta.categories_count) {
          const cnt = await fetchD1TableCount(db, 'categories', `WHERE kind = 'category'`);
          catStats.rows_read += cnt.rowsRead;
          totalRowsRead += cnt.rowsRead;
          finalCatCount = cnt.count;
        }
        if (mode === 'incremental' && (subStats.inserted > 0 || subStats.deleted > 0 || !existingMeta.subcategories_count)) {
          const cnt = await fetchD1TableCount(db, 'categories', `WHERE kind = 'subcategory'`);
          subStats.rows_read += cnt.rowsRead;
          totalRowsRead += cnt.rowsRead;
          finalSubCount = cnt.count;
        }

        const catLastSyncMs = Date.parse(lastCatSyncIso || '');
        const shouldAdvanceCatCursor =
          !budget.guardStopped &&
          !budget.limitErrorBlocked &&
          (mode === 'full' ||
            catTableChanged ||
            !existingMeta.categories_last_successful_sync_at ||
            (candidateIds.length > 0 &&
              (!Number.isFinite(catLastSyncMs) || nowMs - catLastSyncMs >= CATALOG_INCREMENTAL_OVERLAP_MS)));

        perTable.categories = {
          count: finalCatCount,
          last_sync_at: shouldAdvanceCatCursor ? nowIso : lastCatSyncIso || null,
          error: null,
        };
        perTable.subcategories = {
          count: finalSubCount,
          last_sync_at: catBundle.subcategoriesError
            ? existingMeta.subcategories_last_sync_at || null
            : shouldAdvanceCatCursor
              ? nowIso
              : existingMeta.subcategories_last_sync_at || null,
          error: catBundle.subcategoriesError,
        };

        pendingMetaEntries.push(
          ['categories_count', String(finalCatCount)],
          ['categories_error', ''],
          ['subcategories_count', String(finalSubCount)],
          ['subcategories_error', catBundle.subcategoriesError || '']
        );
        if (shouldAdvanceCatCursor) {
          pendingMetaEntries.push(
            ['categories_last_sync_at', nowIso],
            ['categories_last_successful_sync_at', nowIso]
          );
          if (!catBundle.subcategoriesError) {
            pendingMetaEntries.push(['subcategories_last_sync_at', nowIso]);
          }
        }
        if (catBundle.subcategoriesError) {
          errors.push(`subcategories: ${catBundle.subcategoriesError}`);
        }
      } catch (err: any) {
        const safeErr = String(err?.message || 'Categories sync failed').slice(0, 180);
        if (isD1WriteLimitError(err)) {
          tripD1WriteLimitCircuitBreaker(safeErr, nowMs);
          budget.limitErrorBlocked = true;
          budget.guardStopped = true;
          budget.blockedReason = safeErr;
        }
        tableStats.categories.error = safeErr;
        perTable.categories.error = safeErr;
        errors.push(`categories: ${safeErr}`);
        if (!budget.limitErrorBlocked) {
          pendingMetaEntries.push(['categories_error', safeErr]);
        }
      }
    }

    // 2. Sync banners
    if (allowedScopes.has('banners') && !budget.guardStopped && !budget.limitErrorBlocked) {
      try {
        let lastBannerSyncIso =
          existingMeta.banners_last_successful_sync_at ||
          existingMeta.banners_last_sync_at ||
          existingMeta.last_sync_at ||
          '';

        if (mode === 'incremental' && !lastBannerSyncIso) {
          const baseline = await fetchD1BaselineSummary(db, 'banners');
          tableStats.banners.rows_read += baseline.rowsRead;
          totalRowsRead += baseline.rowsRead;
          if (baseline.count > 0 && baseline.maxUpdatedAt) {
            lastBannerSyncIso = baseline.maxUpdatedAt;
          }
        }

        if (mode === 'incremental' && !lastBannerSyncIso) {
          throw new Error('Banners baseline missing in D1; run confirmed Manual Full Sync first');
        }

        const bannerCursorIso = mode === 'incremental' ? computeIncrementalCursorIso(lastBannerSyncIso) : null;
        if (!consumeSyncRequestBudget(budget)) {
          throw new Error(budget.blockedReason || 'Per-run request cap exceeded');
        }
        const { banners, rowExists, unchangedSinceCursor } = await fetchBannersFromSupabase(
          supabaseConfig,
          useServiceRole,
          bannerCursorIso
        );
        const bStats = tableStats.banners;
        bStats.source_count = banners.length;

        if (!unchangedSinceCursor) {
          const existingRes = await db
            .prepare(`SELECT id, order_index, is_active, updated_at, payload FROM banners`)
            .all<ExistingBannerRow>();
          const existingRows = existingRes.results || [];
          bStats.rows_read = extractRowsRead(existingRes, existingRows.length);
          totalRowsRead += bStats.rows_read;

          const existingMap = new Map<string, ExistingBannerRow>();
          for (const r of existingRows) {
            existingMap.set(String(r.id), r);
          }

          const toInsert: Array<{
            id: string;
            order_index: number;
            is_active: number;
            updated_at: string;
            payload: string;
          }> = [];
          const updateStmts: D1PreparedStatementLike[] = [];
          const updateEstimates: number[] = [];
          const keepIds = new Set<string>();

          for (let idx = 0; idx < banners.length; idx++) {
            const b = banners[idx];
            const id = String(b.id || `slide-${idx}`);
            const orderIndex = Number.isFinite(Number(b.order_index)) ? Number(b.order_index) : idx + 1;
            const isActive = b.is_active === false ? 0 : 1;
            const sourceUpdatedAt = String(b.updated_at || '');
            const payload = JSON.stringify(b);
            keepIds.add(id);

            const existing = existingMap.get(id);
            if (!existing) {
              toInsert.push({
                id,
                order_index: orderIndex,
                is_active: isActive,
                updated_at: sourceUpdatedAt || nowIso,
                payload,
              });
              bStats.inserted += 1;
              continue;
            }

            const existingParsed = safeJsonParseObject(existing.payload);
            const existingHash = existingParsed ? computeCanonicalContentHash(existingParsed) : '';
            const nextHash = computeCanonicalContentHash(b);
            const orderChanged = Number(existing.order_index ?? 0) !== orderIndex;
            const activeChanged = Number(existing.is_active ?? 1) !== isActive;
            const payloadChanged = existingHash !== nextHash;
            const tsChanged =
              Boolean(sourceUpdatedAt) &&
              normalizeComparableTimestamp(existing.updated_at) !== normalizeComparableTimestamp(sourceUpdatedAt);

            if (!orderChanged && !activeChanged && !payloadChanged && !tsChanged) {
              bStats.skipped_unchanged += 1;
              continue;
            }

            const setClauses: string[] = [];
            const params: unknown[] = [];
            let p = 1;
            if (orderChanged) {
              setClauses.push(`order_index = ?${p++}`);
              params.push(orderIndex);
            }
            if (activeChanged) {
              setClauses.push(`is_active = ?${p++}`);
              params.push(isActive);
            }
            if (payloadChanged) {
              setClauses.push(`payload = ?${p++}`);
              params.push(payload);
            }
            setClauses.push(`updated_at = ?${p++}`);
            params.push(sourceUpdatedAt || nowIso);
            params.push(id);

            updateStmts.push(
              db.prepare(`UPDATE banners SET ${setClauses.join(', ')} WHERE id = ?${p}`).bind(...params)
            );
            updateEstimates.push(D1_MAX_ESTIMATED_WRITES_PER_BANNER);
            bStats.updated += 1;
          }

          const insertChunks = buildMultiInsertBannerChunks(db, toInsert, false);
          if (insertChunks.stmts.length > 0) {
            const res = await runBatchChunkedWithBudget(db, insertChunks.stmts, insertChunks.estimates, budget);
            bStats.rows_written += res.rowsWritten;
            if (res.stopped) bStats.guard_stopped = true;
          }

          if (updateStmts.length > 0 && !budget.guardStopped && !budget.limitErrorBlocked) {
            const res = await runBatchChunkedWithBudget(db, updateStmts, updateEstimates, budget);
            bStats.rows_written += res.rowsWritten;
            if (res.stopped) bStats.guard_stopped = true;
          }

          if ((banners.length > 0 || rowExists) && !budget.guardStopped && !budget.limitErrorBlocked) {
            const toDeleteIds = Array.from(existingMap.keys()).filter((id) => !keepIds.has(id));
            if (toDeleteIds.length > 0) {
              bStats.deleted += toDeleteIds.length;
              const delChunks = buildDeleteChunks(db, 'banners', toDeleteIds, D1_MAX_ESTIMATED_WRITES_PER_BANNER);
              const res = await runBatchChunkedWithBudget(db, delChunks.stmts, delChunks.estimates, budget);
              bStats.rows_written += res.rowsWritten;
              if (res.stopped) bStats.guard_stopped = true;
            }
          }
        }

        bStats.rows_changed = bStats.inserted + bStats.updated + bStats.deleted;
        const finalBannerCount = unchangedSinceCursor
          ? Number(existingMeta.banners_count || 0)
          : banners.length;
        const bannerLastSyncMs = Date.parse(lastBannerSyncIso || '');
        const shouldAdvanceBannerCursor =
          !budget.guardStopped &&
          !budget.limitErrorBlocked &&
          (mode === 'full' ||
            bStats.rows_changed > 0 ||
            !existingMeta.banners_last_successful_sync_at ||
            (!unchangedSinceCursor &&
              (!Number.isFinite(bannerLastSyncMs) || nowMs - bannerLastSyncMs >= CATALOG_INCREMENTAL_OVERLAP_MS)));

        perTable.banners = {
          count: finalBannerCount,
          last_sync_at: shouldAdvanceBannerCursor ? nowIso : lastBannerSyncIso || null,
          error: null,
        };
        pendingMetaEntries.push(
          ['banners_count', String(finalBannerCount)],
          ['banners_error', '']
        );
        if (shouldAdvanceBannerCursor) {
          pendingMetaEntries.push(
            ['banners_last_sync_at', nowIso],
            ['banners_last_successful_sync_at', nowIso]
          );
        }
      } catch (err: any) {
        const safeErr = String(err?.message || 'Banners sync failed').slice(0, 180);
        if (isD1WriteLimitError(err)) {
          tripD1WriteLimitCircuitBreaker(safeErr, nowMs);
          budget.limitErrorBlocked = true;
          budget.guardStopped = true;
          budget.blockedReason = safeErr;
        }
        tableStats.banners.error = safeErr;
        perTable.banners.error = safeErr;
        errors.push(`banners: ${safeErr}`);
        if (!budget.limitErrorBlocked) {
          pendingMetaEntries.push(['banners_error', safeErr]);
        }
      }
    }

    // 3. Sync public_settings + cache_versions
    if (allowedScopes.has('settings') && !budget.guardStopped && !budget.limitErrorBlocked) {
      try {
        let lastSettingsSyncIso =
          existingMeta.public_settings_last_successful_sync_at ||
          existingMeta.public_settings_last_sync_at ||
          existingMeta.last_sync_at ||
          '';

        if (mode === 'incremental' && !lastSettingsSyncIso) {
          const baseline = await fetchD1BaselineSummary(db, 'public_settings');
          tableStats.public_settings.rows_read += baseline.rowsRead;
          totalRowsRead += baseline.rowsRead;
          if (baseline.count > 0 && baseline.maxUpdatedAt) {
            lastSettingsSyncIso = baseline.maxUpdatedAt;
          }
        }

        if (mode === 'incremental' && !lastSettingsSyncIso) {
          throw new Error('Public settings baseline missing in D1; run confirmed Manual Full Sync first');
        }

        const settingsCursorIso = mode === 'incremental' ? computeIncrementalCursorIso(lastSettingsSyncIso) : null;
        if (!consumeSyncRequestBudget(budget)) {
          throw new Error(budget.blockedReason || 'Per-run request cap exceeded');
        }
        const pubBundle = await fetchPublicSettingsFromSupabase(supabaseConfig, useServiceRole, settingsCursorIso);
        const sStats = tableStats.public_settings;
        const changedSettingKeys = Object.keys(pubBundle.settings);
        sStats.source_count = changedSettingKeys.length + (pubBundle.hasCacheVersionChanges ? 1 : 0);

        if (mode === 'full' || changedSettingKeys.length > 0 || pubBundle.hasCacheVersionChanges) {
          let existingMap: Map<string, ExistingSettingRow>;
          if (mode === 'full') {
            const existingRes = await db
              .prepare(`SELECT key, payload, updated_at FROM public_settings`)
              .all<ExistingSettingRow>();
            const existingRows = existingRes.results || [];
            sStats.rows_read = extractRowsRead(existingRes, existingRows.length);
            totalRowsRead += sStats.rows_read;
            existingMap = new Map(existingRows.map((r) => [String(r.key), r]));
          } else {
            const targetKeys = changedSettingKeys.map((k) => `vs:${k}`);
            if (pubBundle.hasCacheVersionChanges) targetKeys.push('cache_versions');
            const loaded = await fetchExistingPublicSettingsByKeys(db, targetKeys);
            sStats.rows_read = loaded.rowsRead;
            totalRowsRead += loaded.rowsRead;
            existingMap = loaded.map;
          }

          const stmts: D1PreparedStatementLike[] = [];
          const estimates: number[] = [];
          const keepKeys = new Set<string>();
          const entries: Array<[string, Record<string, any>]> = Object.entries(pubBundle.settings).map(
            ([k, v]) => [`vs:${k}`, v]
          );
          if (mode === 'full' || pubBundle.hasCacheVersionChanges) {
            let mergedVersions = pubBundle.versions;
            if (mode === 'incremental') {
              const existingCvParsed = safeJsonParseObject(existingMap.get('cache_versions')?.payload);
              if (existingCvParsed) {
                mergedVersions = { ...(existingCvParsed as Record<string, number>), ...pubBundle.versions };
              }
            }
            entries.push(['cache_versions', mergedVersions]);
          }

          for (const [key, obj] of entries) {
            keepKeys.add(key);
            const payload = JSON.stringify(obj);
            const existing = existingMap.get(key);
            if (!existing) {
              stmts.push(
                db
                  .prepare(
                    `INSERT INTO public_settings (key, payload, updated_at)
                     VALUES (?1, ?2, ?3)
                     ON CONFLICT(key) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`
                  )
                  .bind(key, payload, nowIso)
              );
              estimates.push(D1_MAX_ESTIMATED_WRITES_PER_SETTING);
              sStats.inserted += 1;
              continue;
            }

            const existingParsed = safeJsonParseObject(existing.payload);
            const existingHash = existingParsed ? computeCanonicalContentHash(existingParsed) : '';
            const nextHash = computeCanonicalContentHash(obj);
            if (existingHash === nextHash) {
              sStats.skipped_unchanged += 1;
              continue;
            }

            stmts.push(
              db
                .prepare(`UPDATE public_settings SET payload = ?1, updated_at = ?2 WHERE key = ?3`)
                .bind(payload, nowIso, key)
            );
            estimates.push(D1_MAX_ESTIMATED_WRITES_PER_SETTING);
            sStats.updated += 1;
          }

          if (stmts.length > 0) {
            const res = await runBatchChunkedWithBudget(db, stmts, estimates, budget);
            sStats.rows_written += res.rowsWritten;
            if (res.stopped) sStats.guard_stopped = true;
          }

          if (mode === 'full' && changedSettingKeys.length > 0 && !budget.guardStopped && !budget.limitErrorBlocked) {
            const toDeleteKeys = Array.from(existingMap.keys()).filter(
              (k) => k.startsWith('vs:') && !keepKeys.has(k)
            );
            if (toDeleteKeys.length > 0) {
              sStats.deleted += toDeleteKeys.length;
              const delChunks = buildDeleteChunks(db, 'public_settings', toDeleteKeys, D1_MAX_ESTIMATED_WRITES_PER_SETTING);
              const res = await runBatchChunkedWithBudget(db, delChunks.stmts, delChunks.estimates, budget);
              sStats.rows_written += res.rowsWritten;
              if (res.stopped) sStats.guard_stopped = true;
            }
          }
        }

        sStats.rows_changed = sStats.inserted + sStats.updated + sStats.deleted;
        let finalSettingCount = Number(existingMeta.public_settings_count || 0);
        if (mode === 'full') {
          finalSettingCount = changedSettingKeys.length;
        } else if (sStats.inserted > 0 || sStats.deleted > 0 || !existingMeta.public_settings_count) {
          const cnt = await fetchD1TableCount(db, 'public_settings', `WHERE key LIKE 'vs:%'`);
          sStats.rows_read += cnt.rowsRead;
          totalRowsRead += cnt.rowsRead;
          finalSettingCount = cnt.count;
        }

        const settingsLastSyncMs = Date.parse(lastSettingsSyncIso || '');
        const shouldAdvanceSettingsCursor =
          !budget.guardStopped &&
          !budget.limitErrorBlocked &&
          (mode === 'full' ||
            sStats.rows_changed > 0 ||
            !existingMeta.public_settings_last_successful_sync_at ||
            ((changedSettingKeys.length > 0 || pubBundle.hasCacheVersionChanges) &&
              (!Number.isFinite(settingsLastSyncMs) || nowMs - settingsLastSyncMs >= CATALOG_INCREMENTAL_OVERLAP_MS)));

        perTable.public_settings = {
          count: finalSettingCount,
          last_sync_at: shouldAdvanceSettingsCursor ? nowIso : lastSettingsSyncIso || null,
          error: null,
        };
        pendingMetaEntries.push(
          ['public_settings_count', String(finalSettingCount)],
          ['public_settings_error', '']
        );
        if (shouldAdvanceSettingsCursor) {
          pendingMetaEntries.push(
            ['public_settings_last_sync_at', nowIso],
            ['public_settings_last_successful_sync_at', nowIso]
          );
        }
      } catch (err: any) {
        const safeErr = String(err?.message || 'Public settings sync failed').slice(0, 180);
        if (isD1WriteLimitError(err)) {
          tripD1WriteLimitCircuitBreaker(safeErr, nowMs);
          budget.limitErrorBlocked = true;
          budget.guardStopped = true;
          budget.blockedReason = safeErr;
        }
        tableStats.public_settings.error = safeErr;
        perTable.public_settings.error = safeErr;
        errors.push(`public_settings: ${safeErr}`);
        if (!budget.limitErrorBlocked) {
          pendingMetaEntries.push(['public_settings_error', safeErr]);
        }
      }
    }

    // 4. Sync products (incremental cursor `updated_at > last_successful_sync - overlap`, ID-only D1 lookup, daily ID-only delete reconciliation)
    if (allowedScopes.has('products') && !budget.guardStopped && !budget.limitErrorBlocked) {
      try {
        const pStats = tableStats.products;
        let lastProdSyncIso =
          existingMeta.products_last_successful_sync_at ||
          existingMeta.products_last_sync_at ||
          existingMeta.last_sync_at ||
          '';

        if (mode === 'incremental' && !lastProdSyncIso) {
          const baseline = await fetchD1BaselineSummary(db, 'products');
          pStats.rows_read += baseline.rowsRead;
          totalRowsRead += baseline.rowsRead;
          if (baseline.count > 0 && baseline.maxUpdatedAt) {
            lastProdSyncIso = baseline.maxUpdatedAt;
          }
        }

        if (mode === 'incremental' && !lastProdSyncIso) {
          throw new Error('Products baseline missing in D1; run confirmed Manual Full Sync first');
        }

        const prodCursorIso = mode === 'incremental' ? computeIncrementalCursorIso(lastProdSyncIso) : null;
        if (!consumeSyncRequestBudget(budget)) {
          throw new Error(budget.blockedReason || 'Per-run request cap exceeded');
        }
        if (!useServiceRole || !supabaseConfig.serviceRoleKey) {
          throw new Error('SUPABASE_SERVICE_ROLE_KEY is required to sync products containing reseller_price');
        }
        const { rows: products, truncated } =
          mode === 'full'
            ? await fetchAllProductsFromSupabase(supabaseConfig, true)
            : await fetchChangedProductsFromSupabase(supabaseConfig, true, prodCursorIso!);

        pStats.source_count = products.length;

        const candidateProductIds: string[] = [];
        const seenCandidateIds = new Set<string>();
        for (const r of products) {
          if (r?.id) {
            const id = String(r.id);
            if (!seenCandidateIds.has(id)) {
              seenCandidateIds.add(id);
              candidateProductIds.push(id);
            }
          }
        }

        let existingMap: Map<string, ExistingProductRow>;
        if (mode === 'full') {
          const existingRes = await db
            .prepare(`SELECT id, slug, code_lower, category_id, is_active, sort_order, updated_at, payload FROM products`)
            .all<ExistingProductRow>();
          const existingRows = existingRes.results || [];
          const pRead = extractRowsRead(existingRes, existingRows.length);
          pStats.rows_read += pRead;
          totalRowsRead += pRead;
          existingMap = new Map(existingRows.map((r) => [String(r.id), r]));
        } else {
          const loaded = await fetchExistingProductsByIds(db, candidateProductIds);
          pStats.rows_read += loaded.rowsRead;
          totalRowsRead += loaded.rowsRead;
          existingMap = loaded.map;
        }

        const toInsert: Array<{
          id: string;
          slug: string | null;
          code_lower: string | null;
          category_id: string | null;
          is_active: number;
          sort_order: number;
          updated_at: string;
          payload: string;
        }> = [];
        const updateStmts: D1PreparedStatementLike[] = [];
        const updateEstimates: number[] = [];
        const keepIds = new Set<string>();

        for (const rawRow of products) {
          if (!rawRow?.id) continue;
          const id = String(rawRow.id);
          if (keepIds.has(id)) continue;
          keepIds.add(id);

          const cleanRow = stripInternalCostOnly(rawRow);
          const nextSlug = cleanRow.slug ? String(cleanRow.slug) : null;
          const nextCodeLower = extractNormalizedCodeLower(cleanRow.code);
          const nextCategoryId = cleanRow.category_id ? String(cleanRow.category_id) : null;
          const nextIsActive = cleanRow.is_active === false ? 0 : 1;
          const nextSortOrder = Number.isFinite(Number(cleanRow.sort_order))
            ? Number(cleanRow.sort_order)
            : 0;
          const sourceUpdatedAt = String(cleanRow.updated_at || cleanRow.created_at || '');
          const nextPayload = JSON.stringify(cleanRow);

          const existing = existingMap.get(id);
          if (!existing) {
            toInsert.push({
              id,
              slug: nextSlug,
              code_lower: nextCodeLower,
              category_id: nextCategoryId,
              is_active: nextIsActive,
              sort_order: nextSortOrder,
              updated_at: sourceUpdatedAt || nowIso,
              payload: nextPayload,
            });
            pStats.inserted += 1;
            continue;
          }

          const existingParsed = safeJsonParseObject(existing.payload);
          const existingHash = existingParsed ? computeCanonicalContentHash(existingParsed) : '';
          const nextHash = computeCanonicalContentHash(cleanRow);

          const changes: Parameters<typeof buildIncrementalProductUpdateStmt>[2] = {};
          if ((existing.slug ?? null) !== nextSlug) changes.slug = nextSlug;
          if ((existing.code_lower ?? null) !== nextCodeLower) changes.code_lower = nextCodeLower;
          if ((existing.category_id ?? null) !== nextCategoryId) changes.category_id = nextCategoryId;
          if (Number(existing.is_active ?? 1) !== nextIsActive) changes.is_active = nextIsActive;
          if (Number(existing.sort_order ?? 0) !== nextSortOrder) changes.sort_order = nextSortOrder;

          if (sourceUpdatedAt) {
            const existingTs = normalizeComparableTimestamp(existing.updated_at);
            const nextTs = normalizeComparableTimestamp(sourceUpdatedAt);
            if (existingTs !== nextTs) {
              changes.updated_at = sourceUpdatedAt;
            }
          }
          if (existingHash !== nextHash) {
            changes.payload = nextPayload;
          }

          if (Object.keys(changes).length === 0) {
            pStats.skipped_unchanged += 1;
            continue;
          }

          const built = buildIncrementalProductUpdateStmt(db, id, changes);
          if (built) {
            updateStmts.push(built.stmt);
            updateEstimates.push(built.estimatedWrites);
            pStats.updated += 1;
          }
        }

        const insertChunks = buildMultiInsertProductChunks(db, toInsert, false);
        if (insertChunks.stmts.length > 0) {
          const res = await runBatchChunkedWithBudget(db, insertChunks.stmts, insertChunks.estimates, budget);
          pStats.rows_written += res.rowsWritten;
          if (res.stopped) pStats.guard_stopped = true;
        }

        if (updateStmts.length > 0 && !budget.guardStopped && !budget.limitErrorBlocked) {
          const res = await runBatchChunkedWithBudget(db, updateStmts, updateEstimates, budget);
          pStats.rows_written += res.rowsWritten;
          if (res.stopped) pStats.guard_stopped = true;
        }

        // Delete reconciliation:
        // - Full mode: uses complete Supabase product list
        // - Incremental mode: lightweight ID-only (`select=id`) check at most once every 24 hours
        const lastProdReconcileMs = Date.parse(existingMeta.products_last_id_reconcile_at || '');
        const shouldDailyProdReconcile =
          mode === 'incremental' &&
          options?.reconcileDeletes !== false &&
          (!Number.isFinite(lastProdReconcileMs) || nowMs - lastProdReconcileMs >= CATALOG_DELETE_RECONCILE_INTERVAL_MS);

        if (
          mode === 'full' &&
          products.length > 0 &&
          !truncated &&
          !budget.guardStopped &&
          !budget.limitErrorBlocked
        ) {
          const toDeleteIds = Array.from(existingMap.keys()).filter((id) => !keepIds.has(id));
          if (toDeleteIds.length > 0) {
            pStats.deleted += toDeleteIds.length;
            const delChunks = buildDeleteChunks(db, 'products', toDeleteIds, D1_MAX_ESTIMATED_WRITES_PER_PRODUCT);
            const res = await runBatchChunkedWithBudget(db, delChunks.stmts, delChunks.estimates, budget);
            pStats.rows_written += res.rowsWritten;
            if (res.stopped) pStats.guard_stopped = true;
          }
          if (!budget.guardStopped && !budget.limitErrorBlocked) {
            pendingMetaEntries.push(['products_last_id_reconcile_at', nowIso]);
          }
        } else if (shouldDailyProdReconcile && !budget.guardStopped && !budget.limitErrorBlocked) {
          if (!consumeSyncRequestBudget(budget)) {
            throw new Error(budget.blockedReason || 'Per-run request cap exceeded');
          }
          const remoteIds = await fetchProductIdsFromSupabase(supabaseConfig, useServiceRole);
          if (remoteIds.ids.size > 0 && !remoteIds.truncated) {
            const d1IdsRes = await db.prepare(`SELECT id FROM products`).all<{ id: string }>();
            const d1IdRows = d1IdsRes.results || [];
            const idRead = extractRowsRead(d1IdsRes, d1IdRows.length);
            pStats.rows_read += idRead;
            totalRowsRead += idRead;

            const toDeleteIds = d1IdRows
              .map((r) => String(r.id))
              .filter((id) => !remoteIds.ids.has(id));
            if (toDeleteIds.length > 0) {
              pStats.deleted += toDeleteIds.length;
              const delChunks = buildDeleteChunks(db, 'products', toDeleteIds, D1_MAX_ESTIMATED_WRITES_PER_PRODUCT);
              const res = await runBatchChunkedWithBudget(db, delChunks.stmts, delChunks.estimates, budget);
              pStats.rows_written += res.rowsWritten;
              if (res.stopped) pStats.guard_stopped = true;
            }
          }
          if (!budget.guardStopped && !budget.limitErrorBlocked) {
            pendingMetaEntries.push(['products_last_id_reconcile_at', nowIso]);
          }
        }

        pStats.rows_changed = pStats.inserted + pStats.updated + pStats.deleted;

        let finalProductCount = Number(existingMeta.products_count || 0);
        if (mode === 'full') {
          finalProductCount = products.length;
        } else if (pStats.inserted > 0 || pStats.deleted > 0 || !existingMeta.products_count) {
          const cnt = await fetchD1TableCount(db, 'products');
          pStats.rows_read += cnt.rowsRead;
          totalRowsRead += cnt.rowsRead;
          finalProductCount = cnt.count;
        }

        const shouldRefreshCategoryCounts =
          mode === 'full' ||
          pStats.rows_changed > 0 ||
          !existingMeta.category_counts ||
          !existingMeta.products_active_count;

        let activeProductCount = Number(existingMeta.products_active_count || 0);

        if (shouldRefreshCategoryCounts && !budget.guardStopped && !budget.limitErrorBlocked) {
          try {
            const catCountRes = await db
              .prepare(
                `SELECT category_id, COUNT(*) AS cnt
                 FROM products
                 WHERE is_active = 1 AND (slug IS NULL OR slug != 'freelance_service')
                 GROUP BY category_id`
              )
              .all<{ category_id: string | null; cnt: number }>();
            const readRows = extractRowsRead(catCountRes, (catCountRes.results || []).length);
            pStats.rows_read += readRows;
            totalRowsRead += readRows;

            const categoryCounts = (catCountRes.results || []).map((r) => ({
              category_id: r.category_id,
              product_count: Number(r.cnt || 0),
            }));
            activeProductCount = categoryCounts.reduce((sum, r) => sum + r.product_count, 0);

            pendingMetaEntries.push(
              ['products_active_count', String(activeProductCount)],
              ['category_counts', JSON.stringify(categoryCounts)],
              [
                'catalog_summary',
                JSON.stringify({
                  products_count: finalProductCount,
                  active_products: activeProductCount,
                  category_counts: categoryCounts,
                  updated_at: nowIso,
                }),
              ]
            );
          } catch (err: any) {
            console.warn('[D1] Category counts refresh error:', err?.message || err);
          }
        }

        const prodLastSyncMs = Date.parse(lastProdSyncIso || '');
        const shouldAdvanceProdCursor =
          !budget.guardStopped &&
          !budget.limitErrorBlocked &&
          (mode === 'full' ||
            pStats.rows_changed > 0 ||
            !existingMeta.products_last_successful_sync_at ||
            (products.length > 0 &&
              (!Number.isFinite(prodLastSyncMs) || nowMs - prodLastSyncMs >= CATALOG_INCREMENTAL_OVERLAP_MS)));

        perTable.products = {
          count: finalProductCount,
          last_sync_at: shouldAdvanceProdCursor ? nowIso : lastProdSyncIso || null,
          error: null,
        };
        pendingMetaEntries.push(
          ['products_count', String(finalProductCount)],
          ['products_error', '']
        );
        if (shouldAdvanceProdCursor) {
          pendingMetaEntries.push(
            ['products_last_sync_at', nowIso],
            ['products_last_successful_sync_at', nowIso]
          );
        }
      } catch (err: any) {
        const safeErr = String(err?.message || 'Products sync failed').slice(0, 180);
        if (isD1WriteLimitError(err)) {
          tripD1WriteLimitCircuitBreaker(safeErr, nowMs);
          budget.limitErrorBlocked = true;
          budget.guardStopped = true;
          budget.blockedReason = safeErr;
        }
        tableStats.products.error = safeErr;
        perTable.products.error = safeErr;
        errors.push(`products: ${safeErr}`);
        if (!budget.limitErrorBlocked) {
          pendingMetaEntries.push(['products_error', safeErr]);
        }
      }
    }

    const totalRowsChanged =
      tableStats.products.rows_changed +
      tableStats.categories.rows_changed +
      tableStats.subcategories.rows_changed +
      tableStats.banners.rows_changed +
      tableStats.public_settings.rows_changed;
    const totalSkippedUnchanged =
      tableStats.products.skipped_unchanged +
      tableStats.categories.skipped_unchanged +
      tableStats.subcategories.skipped_unchanged +
      tableStats.banners.skipped_unchanged +
      tableStats.public_settings.skipped_unchanged;

    const allSucceeded = errors.length === 0 && !budget.guardStopped && !budget.limitErrorBlocked;
    const allFailed =
      allowedScopes.has('categories') &&
      Boolean(perTable.categories.error) &&
      allowedScopes.has('banners') &&
      Boolean(perTable.banners.error) &&
      allowedScopes.has('products') &&
      Boolean(perTable.products.error);
    const syncStatus: CatalogSyncResult['sync_status'] = budget.limitErrorBlocked
      ? 'blocked'
      : budget.guardStopped
        ? totalRowsChanged > 0
          ? 'partial'
          : 'blocked'
        : allSucceeded
          ? 'ok'
          : allFailed
            ? 'error'
            : 'partial';
    const combinedError = [...errors, budget.blockedReason || '']
      .filter(Boolean)
      .join(' | ')
      .slice(0, 400);

    // Update sync_meta ONLY when values actually changed or writes occurred (zero-change sync writes 0 meta rows!)
    if (!budget.limitErrorBlocked) {
      pendingMetaEntries.push(['sync_status', syncStatus], ['last_error', combinedError]);
      if (allSucceeded && (totalRowsChanged > 0 || !existingMeta.last_sync_at)) {
        pendingMetaEntries.push(['last_sync_at', nowIso]);
      }
      if (budget.writtenThisRun > 0) {
        const estimatedTotalWrittenAfterMeta =
          budget.initialWrittenToday + budget.writtenThisRun + 2;
        pendingMetaEntries.push(
          ['d1_write_guard_date', budget.dateUtc],
          ['d1_rows_written_today', String(estimatedTotalWrittenAfterMeta)]
        );
      }
      try {
        await writeChangedSyncMetaEntries(db, existingMeta, pendingMetaEntries, nowIso, budget);
      } catch (err) {
        if (isD1WriteLimitError(err)) {
          const safeMsg = String((err as { message?: unknown })?.message || 'D1 write limit exceeded').slice(0, 200);
          tripD1WriteLimitCircuitBreaker(safeMsg, nowMs);
          budget.limitErrorBlocked = true;
          budget.guardStopped = true;
          budget.blockedReason = safeMsg;
        }
      }
    }

    const finalDailyGuard: D1WriteGuardStatus = {
      date_utc: budget.dateUtc,
      rows_written_today: budget.initialWrittenToday + budget.writtenThisRun,
      limit: D1_DAILY_WRITE_GUARD_LIMIT,
      remaining: Math.max(0, D1_DAILY_WRITE_GUARD_LIMIT - (budget.initialWrittenToday + budget.writtenThisRun)),
      blocked:
        budget.limitErrorBlocked ||
        budget.guardStopped ||
        budget.initialWrittenToday + budget.writtenThisRun >= D1_DAILY_DATA_WRITE_CEILING,
      blocked_reason: budget.blockedReason,
      reset_at_utc: budget.resetAtUtc,
    };

    let snapshotPublished = false;
    let publishedSnapshotVersion: string | null = staleSnapshotInMemory?.version || null;
    let publishedSnapshotHash: string | null = staleSnapshotInMemory?.hash || null;
    let snapshotBytes: number | undefined;
    let snapshotCompressedBytes: number | undefined;
    let snapshotChunkCount: number | undefined;
    let snapshotEncoding: 'gzip' | 'identity' | undefined;
    let kvWrites = 0;
    const hasExistingSnapshot = Boolean(
      staleSnapshotInMemory ||
        existingMeta.snapshot_version ||
        (await hasExistingKvCatalogSnapshot(env))
    );

    const d1QuotaTripped =
      budget.guardStopped ||
      /exceeded.*limit|daily row/i.test(String(combinedError || budget.blockedReason || ''));

    // Publish a new public snapshot ONLY when sync succeeded cleanly AND data actually changed (or snapshot is unseeded).
    // If D1 quota blocked an explicit admin-confirmed full seed, publish directly from Supabase to KV so the storefront never stalls.
    if (allSucceeded && (totalRowsChanged > 0 || !hasExistingSnapshot)) {
      try {
        const snapMeta = await publishPublicCatalogSnapshot(env, db, supabaseConfig, options?.ctx, nowMs);
        if (snapMeta?.snapshot) {
          snapshotPublished = snapMeta.published;
          publishedSnapshotVersion = snapMeta.snapshot.version;
          publishedSnapshotHash = snapMeta.snapshot.hash;
          snapshotBytes = snapMeta.uncompressedBytes;
          snapshotCompressedBytes = snapMeta.compressedBytes;
          snapshotChunkCount = snapMeta.chunkCount;
          snapshotEncoding = snapMeta.encoding;
          kvWrites = snapMeta.kvWrites;
        }
      } catch (snapErr) {
        console.warn('Non-blocking public snapshot publish note:', snapErr);
      }
    } else if (
      !allSucceeded &&
      d1QuotaTripped &&
      mode === 'full' &&
      options?.confirmFullSync === true &&
      env.CATALOG_SNAPSHOT_KV
    ) {
      const boot = await runDirectKvBootstrap(
        String(combinedError || budget.blockedReason || 'D1 quota limit reached during full sync'),
        true
      );
      return boot;
    }

    return {
      success: allSucceeded,
      sync_status: syncStatus,
      mode,
      counts: {
        products: perTable.products.count,
        categories: perTable.categories.count,
        subcategories: perTable.subcategories.count,
        banners: perTable.banners.count,
        public_settings: perTable.public_settings.count,
      },
      rows_read: totalRowsRead,
      rows_changed: totalRowsChanged,
      rows_written: budget.writtenThisRun,
      skipped_unchanged: totalSkippedUnchanged,
      meta_rows_written: budget.metaWrittenThisRun,
      ...(budget.guardStopped ? { guard_stopped: true } : {}),
      daily_guard: finalDailyGuard,
      table_stats: tableStats,
      per_table: perTable,
      last_sync_at: existingMeta.last_sync_at || (allSucceeded ? nowIso : null),
      source: 'supabase_to_d1',
      snapshot_published: snapshotPublished,
      snapshot_version: publishedSnapshotVersion,
      snapshot_hash: publishedSnapshotHash,
      ...(snapshotBytes !== undefined ? { snapshot_bytes: snapshotBytes } : {}),
      ...(snapshotCompressedBytes !== undefined ? { snapshot_compressed_bytes: snapshotCompressedBytes } : {}),
      ...(snapshotChunkCount !== undefined ? { snapshot_chunk_count: snapshotChunkCount } : {}),
      ...(snapshotEncoding ? { snapshot_encoding: snapshotEncoding } : {}),
      kv_writes: kvWrites,
      ...(d1QuotaTripped ? { d1_quota_blocked: true } : {}),
      requests_made: budget.requestsThisRun,
      ...(combinedError ? { error: combinedError } : {}),
    };
  })();

  syncInFlight = task.finally(() => {
    syncInFlight = null;
  });
  return syncInFlight;
}

async function getSyncMetaMapSafe(db: D1DatabaseLike): Promise<Record<string, string>> {
  try {
    const rows = await db.prepare(`SELECT key, value FROM sync_meta`).all<{ key: string; value: string }>();
    const map: Record<string, string> = {};
    for (const r of rows.results || []) {
      if (r?.key) map[r.key] = String(r.value ?? '');
    }
    return map;
  } catch {
    return {};
  }
}

// -----------------------------------------------------------------------------
// Cloudflare Edge Cache API & Catalog Snapshot Store Engine (Zero DB Public Reads)
// -----------------------------------------------------------------------------

let staleSnapshotInMemory: CatalogPublicSnapshot | null = null;
let lastGoodSnapshotJson: string | null = null;
let activeSnapshotVersionHint: string | null = null;
let activeSnapshotVersionHintAt = 0;
const SNAPSHOT_VERSION_HINT_TTL_MS = 60_000;

// Optional injected cache hook for instrumented tests (unused in production where caches.default exists)
let testEdgeCacheOverride: {
  match(request: Request | string): Promise<Response | undefined>;
  put(request: Request | string, response: Response): Promise<void>;
  delete?(request: Request | string): Promise<boolean>;
} | null = null;

export function setCatalogSnapshotInMemoryForTest(snapshot: CatalogPublicSnapshot | null): void {
  staleSnapshotInMemory = snapshot;
  lastGoodSnapshotJson = snapshot ? JSON.stringify(snapshot) : null;
  activeSnapshotVersionHint = snapshot?.version || null;
  activeSnapshotVersionHintAt = snapshot?.version ? Date.now() : 0;
}

export function clearCatalogSnapshotInMemoryForTest(): void {
  staleSnapshotInMemory = null;
  lastGoodSnapshotJson = null;
  activeSnapshotVersionHint = null;
  activeSnapshotVersionHintAt = 0;
}

export function resetCatalogSnapshotMemoryHint(): void {
  staleSnapshotInMemory = null;
  lastGoodSnapshotJson = null;
  lastSnapshotManifestMeta = null;
  activeSnapshotVersionHint = null;
  activeSnapshotVersionHintAt = 0;
}

export function setEdgeCacheForTest(
  cache: {
    match(request: Request | string): Promise<Response | undefined>;
    put(request: Request | string, response: Response): Promise<void>;
    delete?(request: Request | string): Promise<boolean>;
  } | null
): void {
  testEdgeCacheOverride = cache;
}

function getCatalogEdgeCache(): {
  match(request: Request | string): Promise<Response | undefined>;
  put(request: Request | string, response: Response): Promise<void>;
  delete?(request: Request | string): Promise<boolean>;
} | null {
  if (testEdgeCacheOverride) return testEdgeCacheOverride;
  return getEdgeCache();
}

let configuredKvChunkBytes = CATALOG_KV_SAFE_CHUNK_BYTES;
let lastSnapshotManifestMeta: CatalogSnapshotManifest | null = null;

/**
 * Test hook to force multi-chunk manifest paths with compact synthetic snapshots.
 */
export function setSnapshotChunkSizeForTest(bytes: number | null): void {
  configuredKvChunkBytes =
    typeof bytes === 'number' && Number.isFinite(bytes) && bytes >= 64
      ? Math.min(Math.floor(bytes), CATALOG_KV_SAFE_CHUNK_BYTES)
      : CATALOG_KV_SAFE_CHUNK_BYTES;
}

async function collectReadableStreamBytes(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value && value.byteLength > 0) {
      parts.push(value);
      total += value.byteLength;
    }
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    merged.set(part, offset);
    offset += part.byteLength;
  }
  return merged;
}

async function compressSnapshotPayload(
  rawBytes: Uint8Array
): Promise<{ bytes: Uint8Array; encoding: 'gzip' | 'identity' }> {
  if (typeof CompressionStream === 'function') {
    try {
      const cs = new CompressionStream('gzip');
      const writer = cs.writable.getWriter();
      const writePromise = writer
        .write(rawBytes as Uint8Array<ArrayBuffer>)
        .then(() => writer.close());
      const readPromise = collectReadableStreamBytes(cs.readable);
      const [, compressed] = await Promise.all([writePromise, readPromise]);
      if (compressed.byteLength > 0) {
        return { bytes: compressed, encoding: 'gzip' };
      }
    } catch {
      // Fallback to identity only if runtime CompressionStream fails
    }
  }
  return { bytes: rawBytes, encoding: 'identity' };
}

async function decompressSnapshotPayload(
  payload: Uint8Array,
  encoding: 'gzip' | 'identity'
): Promise<Uint8Array> {
  if (encoding === 'gzip') {
    if (typeof DecompressionStream !== 'function') {
      throw new Error('DecompressionStream unavailable for gzip snapshot');
    }
    const ds = new DecompressionStream('gzip');
    const writer = ds.writable.getWriter();
    const writePromise = writer
      .write(payload as Uint8Array<ArrayBuffer>)
      .then(() => writer.close());
    const readPromise = collectReadableStreamBytes(ds.readable);
    const [, decompressed] = await Promise.all([writePromise, readPromise]);
    return decompressed;
  }
  return payload;
}

function isValidCatalogManifest(value: unknown): value is CatalogSnapshotManifest {
  if (!value || typeof value !== 'object') return false;
  const m = value as Partial<CatalogSnapshotManifest>;
  return Boolean(
    typeof m.version === 'string' &&
      m.version.length > 0 &&
      typeof m.hash === 'string' &&
      (m.encoding === 'gzip' || m.encoding === 'identity') &&
      typeof m.chunk_count === 'number' &&
      m.chunk_count >= 1 &&
      Array.isArray(m.chunk_keys) &&
      m.chunk_keys.length === m.chunk_count
  );
}

async function kvGetText(kv: KVNamespaceLike, key: string): Promise<string | null> {
  const val = await kv.get(key, 'text');
  if (val === null || val === undefined) return null;
  if (typeof val === 'string') return val;
  if (val instanceof ArrayBuffer) return new TextDecoder().decode(val);
  if (ArrayBuffer.isView(val)) return new TextDecoder().decode(val);
  return String(val);
}

async function kvGetBytes(kv: KVNamespaceLike, key: string): Promise<Uint8Array | null> {
  const val = await kv.get(key, 'arrayBuffer');
  if (val === null || val === undefined) return null;
  if (val instanceof ArrayBuffer) return new Uint8Array(val);
  if (ArrayBuffer.isView(val)) {
    return new Uint8Array(val.buffer.slice(val.byteOffset, val.byteOffset + val.byteLength));
  }
  if (typeof val === 'string') return new TextEncoder().encode(val);
  return null;
}

export async function getKvCatalogSnapshotManifest(
  env: CatalogMediaEnv
): Promise<CatalogSnapshotManifest | null> {
  if (!env.CATALOG_SNAPSHOT_KV) return null;
  try {
    const raw = await kvGetText(env.CATALOG_SNAPSHOT_KV, CATALOG_SNAPSHOT_PRIMARY_MANIFEST_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return isValidCatalogManifest(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export async function hasExistingKvCatalogSnapshot(env: CatalogMediaEnv): Promise<boolean> {
  const manifest = await getKvCatalogSnapshotManifest(env);
  return Boolean(manifest);
}

async function readSnapshotFromKv(
  kv: KVNamespaceLike,
  manifestKey: string
): Promise<{ snapshot: CatalogPublicSnapshot; manifest: CatalogSnapshotManifest; rawText: string } | null> {
  const manifestText = await kvGetText(kv, manifestKey);
  if (!manifestText) return null;
  const manifest = JSON.parse(manifestText);
  if (!isValidCatalogManifest(manifest)) return null;

  const chunkResults = await Promise.all(manifest.chunk_keys.map((ck) => kvGetBytes(kv, ck)));
  if (chunkResults.some((c) => c === null)) {
    throw new Error(`Missing snapshot chunk(s) for manifest ${manifest.version}`);
  }
  const totalBytes = chunkResults.reduce((sum, c) => sum + (c ? c.byteLength : 0), 0);
  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const part of chunkResults) {
    if (part) {
      merged.set(part, offset);
      offset += part.byteLength;
    }
  }

  const decompressed = await decompressSnapshotPayload(merged, manifest.encoding);
  const rawText = new TextDecoder().decode(decompressed);
  const parsed = JSON.parse(rawText);
  if (!isValidCatalogSnapshot(parsed)) return null;
  return { snapshot: parsed, manifest, rawText };
}

function isValidCatalogSnapshot(value: unknown): value is CatalogPublicSnapshot {
  if (!value || typeof value !== 'object') return false;
  const s = value as Partial<CatalogPublicSnapshot>;
  return Boolean(
    typeof s.version === 'string' &&
      s.version.length > 0 &&
      Array.isArray(s.products) &&
      Array.isArray(s.categories) &&
      Array.isArray(s.subcategories) &&
      Array.isArray(s.banners)
  );
}

/**
 * Loads the single public catalog snapshot from Workers KV (gzip-compressed, chunked manifest).
 * - Strictly ZERO D1 queries and ZERO Supabase calls.
 * - Primary read: `CATALOG_SNAPSHOT_PRIMARY_MANIFEST_KEY` + chunk keys.
 * - Fallback read: `CATALOG_SNAPSHOT_LAST_GOOD_MANIFEST_KEY` + chunk keys, stale Cache API key, or in-memory singleton.
 */
export async function loadCatalogSnapshotForPublicRead(
  env: CatalogMediaEnv
): Promise<{ snapshot: CatalogPublicSnapshot | null; source: 'edge-snapshot' | 'stale-cache' | 'none' }> {
  const kv = env.CATALOG_SNAPSHOT_KV;
  const edgeCache = getCatalogEdgeCache();

  // 1. Try primary durable KV snapshot manifest + chunks (per-request, no cross-request shared promise)
  if (kv) {
    try {
      const loaded = await readSnapshotFromKv(kv, CATALOG_SNAPSHOT_PRIMARY_MANIFEST_KEY);
      if (loaded) {
        staleSnapshotInMemory = loaded.snapshot;
        lastGoodSnapshotJson = loaded.rawText;
        lastSnapshotManifestMeta = loaded.manifest;
        activeSnapshotVersionHint = loaded.snapshot.version;
        return { snapshot: loaded.snapshot, source: 'edge-snapshot' as const };
      }
    } catch (kvErr) {
      console.warn('Snapshot KV primary read failed, trying stale fallback:', kvErr);
    }
  }

  // 2. Fallback ONLY to last-good stale cached snapshot (NEVER D1, NEVER Supabase)
  if (kv) {
    try {
      const staleLoaded = await readSnapshotFromKv(kv, CATALOG_SNAPSHOT_LAST_GOOD_MANIFEST_KEY);
      if (staleLoaded) {
        staleSnapshotInMemory = staleLoaded.snapshot;
        lastGoodSnapshotJson = staleLoaded.rawText;
        lastSnapshotManifestMeta = staleLoaded.manifest;
        activeSnapshotVersionHint = staleLoaded.snapshot.version;
        return { snapshot: staleLoaded.snapshot, source: 'stale-cache' as const };
      }
    } catch {
      // continue to stale Cache API / memory
    }
  }

  if (edgeCache) {
    try {
      const staleResp = await edgeCache.match(buildEdgeCacheKey(CATALOG_SNAPSHOT_STALE_CACHE_URL));
      if (staleResp) {
        const staleText = await staleResp.text();
        if (staleText) {
          const parsed = JSON.parse(staleText);
          if (isValidCatalogSnapshot(parsed)) {
            staleSnapshotInMemory = parsed;
            lastGoodSnapshotJson = staleText;
            activeSnapshotVersionHint = parsed.version;
            return { snapshot: parsed, source: 'stale-cache' as const };
          }
        }
      }
    } catch {
      // continue to memory
    }
  }

  if (staleSnapshotInMemory) {
    return { snapshot: staleSnapshotInMemory, source: 'stale-cache' as const };
  }

  if (lastGoodSnapshotJson) {
    try {
      const parsed = JSON.parse(lastGoodSnapshotJson);
      if (isValidCatalogSnapshot(parsed)) {
        staleSnapshotInMemory = parsed;
        return { snapshot: parsed, source: 'stale-cache' as const };
      }
    } catch {
      // ignore corrupt copy
    }
  }

  return { snapshot: null, source: 'none' as const };
}

function buildPublicSnapshotHeaders(
  corsHeaders: Record<string, string>,
  etag: string,
  snapshot: CatalogPublicSnapshot,
  source: 'edge-cache' | 'edge-snapshot' | 'stale-cache'
): Record<string, string> {
  const ageSeconds = Math.max(0, Math.floor((Date.now() - Date.parse(snapshot.generated_at || '')) / 1000) || 0);
  const headers: Record<string, string> = {
    ...corsHeaders,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': CATALOG_EDGE_CACHE_CONTROL,
    ETag: etag,
    'X-Catalog-Source': source,
    'X-Catalog-Version': snapshot.version,
    'X-Catalog-Generated-At': snapshot.generated_at,
  };
  if (source === 'stale-cache') {
    headers.Warning = '110 - "Response is Stale"';
    headers.Age = String(ageSeconds);
  }
  return headers;
}

function makeUnavailable503Response(corsHeaders: Record<string, string>, resource: string): Response {
  return makeJsonResponse(
    {
      success: false,
      source: 'unavailable',
      error: `${resource} snapshot is temporarily unavailable. Please retry shortly.`,
      retry_after: 30,
    },
    503,
    {
      ...corsHeaders,
      'Cache-Control': 'no-store, no-cache',
      'Retry-After': '30',
      'X-Catalog-Source': 'unavailable',
    }
  );
}

function isEtagMatch(clientEtag: string | null, serverEtag: string | null): boolean {
  if (!clientEtag || !serverEtag) return false;
  const normalizedClient = clientEtag.trim();
  if (normalizedClient === '*') return true;
  const parts = normalizedClient.split(',').map((s) => s.trim());
  return parts.some((p) => p === serverEtag || p === `W/${serverEtag}` || `W/${p}` === serverEtag);
}

async function resolveSnapshotVersionHint(env: CatalogMediaEnv): Promise<string | null> {
  const now = Date.now();
  if (activeSnapshotVersionHint && now - activeSnapshotVersionHintAt < SNAPSHOT_VERSION_HINT_TTL_MS) {
    return activeSnapshotVersionHint;
  }
  const edgeCache = getCatalogEdgeCache();
  if (edgeCache) {
    try {
      const resp = await edgeCache.match(buildEdgeCacheKey(CATALOG_SNAPSHOT_META_CACHE_URL));
      if (resp) {
        const meta = (await resp.json().catch(() => null)) as { version?: string } | null;
        if (meta?.version && typeof meta.version === 'string') {
          if (staleSnapshotInMemory && staleSnapshotInMemory.version !== meta.version) {
            staleSnapshotInMemory = null;
            lastGoodSnapshotJson = null;
            lastSnapshotManifestMeta = null;
          }
          activeSnapshotVersionHint = meta.version;
          activeSnapshotVersionHintAt = now;
          return meta.version;
        }
      }
    } catch {
      // ignore
    }
  }
  try {
    const manifest = await getKvCatalogSnapshotManifest(env);
    if (manifest?.version) {
      if (staleSnapshotInMemory && staleSnapshotInMemory.version !== manifest.version) {
        staleSnapshotInMemory = null;
        lastGoodSnapshotJson = null;
        lastSnapshotManifestMeta = null;
      }
      activeSnapshotVersionHint = manifest.version;
      activeSnapshotVersionHintAt = now;
      return manifest.version;
    }
  } catch {
    /* fall through to stale in-memory fallback */
  }
  if (staleSnapshotInMemory?.version) {
    activeSnapshotVersionHint = staleSnapshotInMemory.version;
    activeSnapshotVersionHintAt = now;
    return activeSnapshotVersionHint;
  }
  return null;
}

export async function refreshCatalogSnapshotMetaFromKv(
  env: CatalogMediaEnv,
  ctx?: ExecutionContextLike
): Promise<string | null> {
  const manifest = await getKvCatalogSnapshotManifest(env).catch(() => null);
  const edgeCache = getCatalogEdgeCache();
  if (manifest?.version) {
    activeSnapshotVersionHint = manifest.version;
    activeSnapshotVersionHintAt = Date.now();
    lastSnapshotManifestMeta = manifest;
    if (edgeCache) {
      const metaPut = edgeCache
        .put(
          buildEdgeCacheKey(CATALOG_SNAPSHOT_META_CACHE_URL),
          new Response(
            JSON.stringify({
              version: manifest.version,
              hash: manifest.hash,
              generated_at: manifest.generated_at,
            }),
            {
              status: 200,
              headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'Cache-Control': `public, max-age=${CATALOG_STALE_MAX_AGE_S}, s-maxage=${CATALOG_STALE_MAX_AGE_S}`,
              },
            }
          )
        )
        .catch(() => {});
      if (ctx && typeof ctx.waitUntil === 'function') {
        ctx.waitUntil(metaPut);
      } else {
        await metaPut;
      }
    }
    return manifest.version;
  }
  if (edgeCache && typeof edgeCache.delete === 'function') {
    const delMeta = edgeCache.delete(buildEdgeCacheKey(CATALOG_SNAPSHOT_META_CACHE_URL)).catch(() => false);
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(delMeta);
    } else {
      await delMeta;
    }
  }
  return null;
}

export async function syncCatalogSnapshotRuntimeState(
  snapshot: CatalogPublicSnapshot,
  jsonText: string,
  manifest: CatalogSnapshotManifest,
  ctx?: ExecutionContextLike
): Promise<void> {
  staleSnapshotInMemory = snapshot;
  lastGoodSnapshotJson = jsonText;
  lastSnapshotManifestMeta = manifest;
  activeSnapshotVersionHint = manifest.version || snapshot.version;
  activeSnapshotVersionHintAt = Date.now();

  const edgeCache = getCatalogEdgeCache();
  if (!edgeCache) return;

  const cachePromises: Promise<unknown>[] = [
    edgeCache
      .put(
        buildEdgeCacheKey(CATALOG_SNAPSHOT_STALE_CACHE_URL),
        new Response(jsonText, {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': `public, max-age=${CATALOG_STALE_MAX_AGE_S}, s-maxage=${CATALOG_STALE_MAX_AGE_S}`,
            'X-Catalog-Version': manifest.version || snapshot.version,
          },
        })
      )
      .catch(() => {}),
    edgeCache
      .put(
        buildEdgeCacheKey(CATALOG_SNAPSHOT_META_CACHE_URL),
        new Response(
          JSON.stringify({
            version: manifest.version || snapshot.version,
            hash: manifest.hash || snapshot.hash,
            generated_at: manifest.generated_at || snapshot.generated_at,
          }),
          {
            status: 200,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': `public, max-age=${CATALOG_STALE_MAX_AGE_S}, s-maxage=${CATALOG_STALE_MAX_AGE_S}`,
            },
          }
        )
      )
      .catch(() => {}),
    warmPrimaryEdgeCacheKeys(snapshot, edgeCache).catch(() => {}),
  ];

  const allCache = Promise.all(cachePromises);
  if (ctx && typeof ctx.waitUntil === 'function') {
    ctx.waitUntil(allCache);
  } else {
    await allCache;
  }
}

function buildCanonicalProductsCacheUrl(url: URL, version: string): string {
  const sp = new URLSearchParams();
  const allowedKeys = [
    'limit',
    'cursor',
    'offset',
    'category_id',
    'category_ids',
    'main_category_id',
    'subcategory_id',
    'subcategory_slug',
    'subcategory_aliases',
    'slug_needles',
    'filter',
    'stock',
    'sort',
    'code',
    'post_group_key',
    'active_only',
    'search',
  ];
  for (const k of allowedKeys) {
    const val = url.searchParams.get(k);
    if (val !== null && val !== '') {
      sp.set(k, val);
    }
  }
  // Support camelCase query aliases deterministically in cache key
  const subAlias = url.searchParams.get('subcategoryId');
  if (!sp.has('subcategory_id') && subAlias) sp.set('subcategory_id', subAlias);
  const subSlugAlias = url.searchParams.get('subcategorySlug');
  if (!sp.has('subcategory_slug') && subSlugAlias) sp.set('subcategory_slug', subSlugAlias);
  const mainAlias = url.searchParams.get('mainCategoryId');
  if (!sp.has('main_category_id') && mainAlias) sp.set('main_category_id', mainAlias);

  const qs = sp.toString();
  return `https://cache.bexobd.online/catalog/${encodeURIComponent(version)}/products${qs ? `?${qs}` : ''}`;
}

export interface WriteCatalogSnapshotResult {
  published: boolean;
  kvWrites: number;
  uncompressedBytes: number;
  compressedBytes: number;
  chunkCount: number;
  encoding: 'gzip' | 'identity';
  manifest: CatalogSnapshotManifest;
}

export async function writeCatalogSnapshot(
  env: CatalogMediaEnv,
  snapshot: CatalogPublicSnapshot,
  ctx?: ExecutionContextLike,
  options?: { force?: boolean }
): Promise<WriteCatalogSnapshotResult> {
  const jsonText = JSON.stringify(snapshot);
  const rawBytes = new TextEncoder().encode(jsonText);
  const { bytes: payloadBytes, encoding } = await compressSnapshotPayload(rawBytes);

  const chunkSize = Math.max(64, Math.min(configuredKvChunkBytes, CATALOG_KV_SAFE_CHUNK_BYTES));
  const chunkBuffers: Uint8Array[] = [];
  for (let offset = 0; offset < payloadBytes.byteLength; offset += chunkSize) {
    chunkBuffers.push(payloadBytes.subarray(offset, Math.min(offset + chunkSize, payloadBytes.byteLength)));
  }
  if (chunkBuffers.length === 0) {
    chunkBuffers.push(new Uint8Array(0));
  }

  const primaryChunkKeys = chunkBuffers.map(
    (_, idx) => `${CATALOG_SNAPSHOT_PRIMARY_CHUNK_PREFIX}${snapshot.version}.${idx}`
  );
  const lastGoodChunkKeys = chunkBuffers.map(
    (_, idx) => `${CATALOG_SNAPSHOT_LAST_GOOD_CHUNK_PREFIX}${snapshot.version}.${idx}`
  );

  const primaryManifest: CatalogSnapshotManifest = {
    version: snapshot.version,
    hash: snapshot.hash,
    generated_at: snapshot.generated_at,
    encoding,
    chunk_count: chunkBuffers.length,
    chunk_keys: primaryChunkKeys,
    uncompressed_bytes: rawBytes.byteLength,
    compressed_bytes: payloadBytes.byteLength,
    total_active_products: snapshot.total_active_products,
  };

  const kv = env.CATALOG_SNAPSHOT_KV;
  let kvWrites = 0;
  let skippedUnchangedKv = false;

  if (kv) {
    let prevPrimaryManifest: CatalogSnapshotManifest | null = null;
    try {
      const prevRaw = await kvGetText(kv, CATALOG_SNAPSHOT_PRIMARY_MANIFEST_KEY);
      if (prevRaw) {
        const parsed = JSON.parse(prevRaw);
        if (isValidCatalogManifest(parsed)) {
          prevPrimaryManifest = parsed;
        }
      }
    } catch {
      prevPrimaryManifest = null;
    }

    // KV write quota guard: unchanged hash = 0 KV writes
    if (!options?.force && prevPrimaryManifest && prevPrimaryManifest.hash === snapshot.hash) {
      skippedUnchangedKv = true;
      staleSnapshotInMemory = snapshot;
      lastGoodSnapshotJson = jsonText;
      lastSnapshotManifestMeta = prevPrimaryManifest;
      activeSnapshotVersionHint = prevPrimaryManifest.version;
      activeSnapshotVersionHintAt = Date.now();
      return {
        published: false,
        kvWrites: 0,
        uncompressedBytes: prevPrimaryManifest.uncompressed_bytes,
        compressedBytes: prevPrimaryManifest.compressed_bytes,
        chunkCount: prevPrimaryManifest.chunk_count,
        encoding: prevPrimaryManifest.encoding,
        manifest: prevPrimaryManifest,
      };
    }

    // 1. Write ALL primary chunks FIRST so readers never see a partial snapshot
    for (let i = 0; i < chunkBuffers.length; i++) {
      await kv.put(primaryChunkKeys[i], chunkBuffers[i].slice().buffer);
      kvWrites++;
    }

    // 2. Write primary manifest LAST (atomic cutover)
    await kv.put(CATALOG_SNAPSHOT_PRIMARY_MANIFEST_KEY, JSON.stringify(primaryManifest));
    kvWrites++;

    // 3. Only AFTER primary manifest succeeded, rotate last-good chunks + manifest separately
    try {
      for (let i = 0; i < chunkBuffers.length; i++) {
        await kv.put(lastGoodChunkKeys[i], chunkBuffers[i].slice().buffer);
        kvWrites++;
      }
      const lastGoodManifest: CatalogSnapshotManifest = {
        ...primaryManifest,
        chunk_keys: lastGoodChunkKeys,
      };
      await kv.put(CATALOG_SNAPSHOT_LAST_GOOD_MANIFEST_KEY, JSON.stringify(lastGoodManifest));
      kvWrites++;

      // Best-effort cleanup of superseded primary chunks
      if (typeof kv.delete === 'function' && prevPrimaryManifest && prevPrimaryManifest.version !== snapshot.version) {
        const activeKeys = new Set([...primaryChunkKeys, ...lastGoodChunkKeys]);
        const cleanupTasks = prevPrimaryManifest.chunk_keys
          .filter((oldKey) => !activeKeys.has(oldKey))
          .map((oldKey) => kv.delete!(oldKey).catch(() => {}));
        if (cleanupTasks.length > 0) {
          const cleanupAll = Promise.all(cleanupTasks);
          if (ctx && typeof ctx.waitUntil === 'function') {
            ctx.waitUntil(cleanupAll);
          } else {
            await cleanupAll;
          }
        }
      }
    } catch (lgErr) {
      console.warn('Snapshot KV last-good rotation warning:', lgErr);
    }
  }

  staleSnapshotInMemory = snapshot;
  lastGoodSnapshotJson = jsonText;
  lastSnapshotManifestMeta = primaryManifest;
  activeSnapshotVersionHint = snapshot.version;
  activeSnapshotVersionHintAt = Date.now();

  // Persist durable stale snapshot + version hint inside Cloudflare Cache API (7-day stale-if-error retention)
  const edgeCache = getCatalogEdgeCache();
  const cachePromises: Promise<unknown>[] = [];
  if (edgeCache && !skippedUnchangedKv) {
    cachePromises.push(
      edgeCache
        .put(
          buildEdgeCacheKey(CATALOG_SNAPSHOT_STALE_CACHE_URL),
          new Response(jsonText, {
            status: 200,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': `public, max-age=${CATALOG_STALE_MAX_AGE_S}, s-maxage=${CATALOG_STALE_MAX_AGE_S}`,
              'X-Catalog-Version': snapshot.version,
            },
          })
        )
        .catch(() => {})
    );
    cachePromises.push(
      edgeCache
        .put(
          buildEdgeCacheKey(CATALOG_SNAPSHOT_META_CACHE_URL),
          new Response(
            JSON.stringify({
              version: snapshot.version,
              hash: snapshot.hash,
              generated_at: snapshot.generated_at,
            }),
            {
              status: 200,
              headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'Cache-Control': `public, max-age=${CATALOG_STALE_MAX_AGE_S}, s-maxage=${CATALOG_STALE_MAX_AGE_S}`,
              },
            }
          )
        )
        .catch(() => {})
    );

    // Warm primary edge cache keys for the new version so the first public hit is instant
    cachePromises.push(warmPrimaryEdgeCacheKeys(snapshot, edgeCache).catch(() => {}));
  }

  if (cachePromises.length > 0) {
    const allCache = Promise.all(cachePromises);
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(allCache);
    } else {
      await allCache;
    }
  }

  return {
    published: !skippedUnchangedKv,
    kvWrites,
    uncompressedBytes: rawBytes.byteLength,
    compressedBytes: payloadBytes.byteLength,
    chunkCount: chunkBuffers.length,
    encoding,
    manifest: primaryManifest,
  };
}

interface CatalogCursorPayload {
  v: 1;
  sort: string;
  k: string | number;
  s?: string | number;
  id: string;
}

function encodeBase64UrlUtf8(raw: string): string {
  const bytes = new TextEncoder().encode(raw);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function decodeBase64UrlUtf8(token: string): string | null {
  try {
    const norm = token.replace(/-/g, '+').replace(/_/g, '/');
    const pad = norm + '='.repeat((4 - (norm.length % 4)) % 4);
    const bin = atob(pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

function extractSortKeyTuple(item: Record<string, any>, sortBy: string): { k: string | number; s?: string | number; id: string } {
  const id = String(item.id || '');
  if (sortBy === 'popular') {
    return { k: Number(item.rating || 0), s: Number(item.sort_order || 0), id };
  }
  if (sortBy === 'price_low' || sortBy === 'price_high') {
    return { k: Number(item.regular_price || 0), s: Number(item.sort_order || 0), id };
  }
  if (sortBy === 'code_serial') {
    return { k: String(item.code || ''), id };
  }
  if (sortBy === 'name') {
    return { k: String(item.name || ''), id };
  }
  if (sortBy === 'newest' || sortBy === 'oldest') {
    return { k: parseEpochMs(item.created_at), s: Number(item.sort_order || 0), id };
  }
  return { k: Number(item.sort_order || 0), s: parseEpochMs(item.created_at), id };
}

function encodeCatalogCursor(sortBy: string, item: Record<string, any>): string {
  const tuple = extractSortKeyTuple(item, sortBy);
  const payload: CatalogCursorPayload = { v: 1, sort: sortBy, ...tuple };
  return encodeBase64UrlUtf8(JSON.stringify(payload));
}

function decodeCatalogCursor(raw: string | null, expectedSort: string): CatalogCursorPayload | null {
  if (!raw || raw.length > 512) return null;
  const decoded = decodeBase64UrlUtf8(raw.trim());
  if (!decoded) return null;
  try {
    const parsed = JSON.parse(decoded) as Partial<CatalogCursorPayload>;
    if (
      parsed &&
      parsed.v === 1 &&
      parsed.sort === expectedSort &&
      typeof parsed.id === 'string' &&
      parsed.id.length > 0 &&
      (typeof parsed.k === 'string' || typeof parsed.k === 'number')
    ) {
      return parsed as CatalogCursorPayload;
    }
    return null;
  } catch {
    return null;
  }
}

function compareSortTuples(
  a: { k: string | number; s?: string | number; id: string },
  b: { k: string | number; s?: string | number; id: string },
  sortBy: string
): number {
  if (sortBy === 'popular') {
    return Number(b.k) - Number(a.k) || Number(b.s || 0) - Number(a.s || 0) || a.id.localeCompare(b.id);
  }
  if (sortBy === 'price_low') {
    return Number(a.k) - Number(b.k) || Number(b.s || 0) - Number(a.s || 0) || a.id.localeCompare(b.id);
  }
  if (sortBy === 'price_high') {
    return Number(b.k) - Number(a.k) || Number(b.s || 0) - Number(a.s || 0) || a.id.localeCompare(b.id);
  }
  if (sortBy === 'code_serial' || sortBy === 'name') {
    return String(a.k).localeCompare(String(b.k)) || a.id.localeCompare(b.id);
  }
  if (sortBy === 'newest') {
    return Number(b.k) - Number(a.k) || Number(b.s || 0) - Number(a.s || 0) || a.id.localeCompare(b.id);
  }
  if (sortBy === 'oldest') {
    return Number(a.k) - Number(b.k) || Number(a.s || 0) - Number(b.s || 0) || a.id.localeCompare(b.id);
  }
  // default / most_ordered: sort_order DESC, created_at DESC, id ASC
  return Number(b.k) - Number(a.k) || Number(b.s || 0) - Number(a.s || 0) || a.id.localeCompare(b.id);
}

function findCursorStartIndexBinary(
  sortedItems: Array<Record<string, any>>,
  cursor: CatalogCursorPayload,
  sortBy: string
): number {
  let lo = 0;
  let hi = sortedItems.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const midTuple = extractSortKeyTuple(sortedItems[mid], sortBy);
    if (compareSortTuples(midTuple, cursor, sortBy) <= 0) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

function parseCompositeCategorySlug(rawSlug: unknown): {
  parentPart: string;
  subPart: string;
  isComposite: boolean;
} {
  const slug = String(rawSlug || '').trim().toLowerCase();
  if (!slug) return { parentPart: '', subPart: '', isComposite: false };
  const tripleIdx = slug.indexOf('---');
  const doubleIdx = slug.indexOf('--');
  if (tripleIdx > 0 && (doubleIdx === -1 || tripleIdx <= doubleIdx)) {
    return {
      parentPart: slug.slice(0, tripleIdx),
      subPart: slug.slice(tripleIdx + 3),
      isComposite: true,
    };
  }
  if (doubleIdx > 0) {
    return {
      parentPart: slug.slice(0, doubleIdx),
      subPart: slug.slice(doubleIdx + 2),
      isComposite: true,
    };
  }
  return { parentPart: '', subPart: '', isComposite: false };
}

function getSubcategoryRowId(sub: Record<string, any> | null | undefined): string {
  return String(sub?.sub_id ?? sub?.id ?? '').trim();
}

function getSubcategoryRowParent(sub: Record<string, any> | null | undefined): string {
  const explicit = String(sub?.category_id || sub?.parent_id || sub?.main_id || '').trim().toLowerCase();
  if (explicit) return explicit;
  const fromId = parseCompositeCategorySlug(getSubcategoryRowId(sub));
  if (fromId.isComposite) return fromId.parentPart;
  const fromSlug = parseCompositeCategorySlug(sub?.slug);
  if (fromSlug.isComposite) return fromSlug.parentPart;
  return '';
}

function resolveStrictSubcategoryScope(params: {
  categories: Array<Record<string, any>>;
  subcategories: Array<Record<string, any>>;
  mainCategoryId: string;
  subcategoryId: string;
  subcategorySlug: string;
  subcategoryAliases: string[];
  explicitCategoryIds: string[];
}): {
  matchedSubUuidSet: Set<string>;
  matchedSubUuidLowerSet: Set<string>;
  targetSubValues: string[];
  resolvedSlugNeedles: string[];
  mainAliasesLower: Set<string>;
  resolvedFromMetadata: boolean;
  shouldReturnEmpty: boolean;
} {
  const categories = Array.isArray(params.categories) ? params.categories : [];
  const subsList = Array.isArray(params.subcategories) ? params.subcategories : [];
  const targetSubValues = Array.from(
    new Set(
      [params.subcategoryId, params.subcategorySlug, ...params.subcategoryAliases]
        .map((v) => String(v || '').trim().toLowerCase())
        .filter((v) => Boolean(v) && v !== 'all')
    )
  );
  const mainLower =
    params.mainCategoryId && params.mainCategoryId !== 'all'
      ? params.mainCategoryId.trim().toLowerCase()
      : '';

  const mainAliasesLower = new Set<string>();
  if (mainLower) mainAliasesLower.add(mainLower);
  const parentCatIdsLower = new Set<string>();
  const categoryRowByIdLower = new Map<string, Record<string, any>>();

  for (const c of categories) {
    const cId = String(c?.id || '').trim();
    const cIdLower = cId.toLowerCase();
    const cSlugLower = String(c?.slug || '').trim().toLowerCase();
    if (cIdLower) categoryRowByIdLower.set(cIdLower, c);
    if (mainLower && (cIdLower === mainLower || cSlugLower === mainLower)) {
      if (cIdLower) {
        parentCatIdsLower.add(cIdLower);
        mainAliasesLower.add(cIdLower);
      }
      if (cSlugLower) mainAliasesLower.add(cSlugLower);
    }
  }

  const parentMatchesMain = (parentLower: string, slugOrIdLower?: string): boolean => {
    if (!mainLower) return true;
    if (parentLower && (parentLower === mainLower || parentCatIdsLower.has(parentLower) || mainAliasesLower.has(parentLower))) {
      return true;
    }
    if (slugOrIdLower) {
      const parsed = parseCompositeCategorySlug(slugOrIdLower);
      if (parsed.isComposite && mainAliasesLower.has(parsed.parentPart)) {
        return true;
      }
    }
    return false;
  };

  const tokenMatchesIdOrSlug = (
    rowIdLower: string,
    rowSlugLower: string,
    rowParentLower: string,
    tok: string
  ): boolean => {
    if (rowIdLower && rowIdLower === tok) return true;
    if (rowSlugLower && rowSlugLower === tok) return true;
    if (rowIdLower && (rowIdLower.endsWith(`--${tok}`) || rowIdLower.endsWith(`---${tok}`))) return true;
    if (rowSlugLower && (rowSlugLower.endsWith(`--${tok}`) || rowSlugLower.endsWith(`---${tok}`))) return true;

    const tokParsed = parseCompositeCategorySlug(tok);
    if (tokParsed.isComposite) {
      const rowIdParsed = parseCompositeCategorySlug(rowIdLower);
      const rowSlugParsed = parseCompositeCategorySlug(rowSlugLower);
      const subMatches =
        (rowIdLower && rowIdLower === tokParsed.subPart) ||
        (rowSlugLower && rowSlugLower === tokParsed.subPart) ||
        (rowIdParsed.isComposite && rowIdParsed.subPart === tokParsed.subPart) ||
        (rowSlugParsed.isComposite && rowSlugParsed.subPart === tokParsed.subPart);
      if (subMatches) {
        const effParent = rowParentLower || rowIdParsed.parentPart || rowSlugParsed.parentPart;
        if (!effParent) return false;
        if (effParent === tokParsed.parentPart || parentCatIdsLower.has(effParent) || (mainLower && effParent === mainLower && mainAliasesLower.has(tokParsed.parentPart))) {
          return true;
        }
      }
    }
    return false;
  };

  const matchedSubUuidSet = new Set<string>();
  const matchedSubUuidLowerSet = new Set<string>();
  const resolvedSlugNeedles = new Set<string>();
  const matchedSiblingKeys = new Set<string>();
  const matchedSubPartsByParent = new Set<string>();
  const mainSubIdsLower = new Set<string>();
  const subParentByIdLower = new Map<string, string>();

  const recordMatch = (id: string, slugLower: string, parentLower: string, nameVal: unknown) => {
    if (id) {
      matchedSubUuidSet.add(id);
      matchedSubUuidLowerSet.add(id.toLowerCase());
    }
    if (slugLower) resolvedSlugNeedles.add(slugLower);
    const idLower = id.toLowerCase();
    const idParsed = parseCompositeCategorySlug(idLower);
    const slugParsed = parseCompositeCategorySlug(slugLower);
    if (idParsed.isComposite) {
      matchedSubPartsByParent.add(`${parentLower || idParsed.parentPart}::${idParsed.subPart}`);
      resolvedSlugNeedles.add(idLower);
    } else if (idLower && parentLower) {
      matchedSubPartsByParent.add(`${parentLower}::${idLower}`);
    }
    if (slugParsed.isComposite) {
      matchedSubPartsByParent.add(`${parentLower || slugParsed.parentPart}::${slugParsed.subPart}`);
    } else if (slugLower && parentLower) {
      matchedSubPartsByParent.add(`${parentLower}::${slugLower}`);
    }
    const normName = normalizeCategoryDisplayName(nameVal);
    if (normName && parentLower) {
      matchedSiblingKeys.add(`${parentLower}::${normName}`);
    }
  };

  // 1. Resolve from subcategories rows (production uses sub_id/main_id; legacy uses id/category_id/slug)
  for (const s of subsList) {
    const sId = getSubcategoryRowId(s);
    const sIdLower = sId.toLowerCase();
    const sSlugLower = String(s?.slug || '').trim().toLowerCase();
    const sParentLower = getSubcategoryRowParent(s);
    if (sIdLower && sParentLower) subParentByIdLower.set(sIdLower, sParentLower);
    if (s?.is_main === true) {
      if (sIdLower) mainSubIdsLower.add(sIdLower);
      continue;
    }

    const matchesSubToken = targetSubValues.some((tok) =>
      tokenMatchesIdOrSlug(sIdLower, sSlugLower, sParentLower, tok)
    );
    if (!matchesSubToken) continue;
    if (!parentMatchesMain(sParentLower, sSlugLower || sIdLower)) continue;

    recordMatch(sId, sSlugLower, sParentLower, s?.name);
  }

  // Expand across duplicate sibling subcategory rows sharing exact same parent + normalized name
  if (matchedSiblingKeys.size > 0) {
    for (const s of subsList) {
      if (s?.is_main === true) continue;
      const sId = getSubcategoryRowId(s);
      const sSlugLower = String(s?.slug || '').trim().toLowerCase();
      const sParentLower = getSubcategoryRowParent(s);
      const normName = normalizeCategoryDisplayName(s?.name);
      if (normName && sParentLower && matchedSiblingKeys.has(`${sParentLower}::${normName}`)) {
        recordMatch(sId, sSlugLower, sParentLower, s?.name);
      }
    }
  }

  // 2. Resolve frontend composite subcategory selection to matching categories UUID row(s)
  for (const c of categories) {
    const cId = String(c?.id || '').trim();
    const cIdLower = cId.toLowerCase();
    const cSlugLower = String(c?.slug || '').trim().toLowerCase();
    const parsedCatSlug = parseCompositeCategorySlug(cSlugLower);
    const cParentLower = String(
      c?.category_id || c?.parent_id || c?.main_id || parsedCatSlug.parentPart || ''
    )
      .trim()
      .toLowerCase();
    const isCompositeOrChild = parsedCatSlug.isComposite || Boolean(c?.category_id || c?.parent_id || c?.main_id);

    // Never match parent main category row as a subcategory
    if (mainLower && (cIdLower === mainLower || parentCatIdsLower.has(cIdLower) || cSlugLower === mainLower)) {
      continue;
    }
    if (!isCompositeOrChild && !matchedSubUuidLowerSet.has(cIdLower)) {
      continue;
    }
    if (mainLower && !parentMatchesMain(cParentLower, cSlugLower)) {
      continue;
    }

    const directMatch = targetSubValues.some((tok) =>
      tokenMatchesIdOrSlug(cIdLower, cSlugLower, cParentLower, tok)
    );
    const crossRefMatch =
      (cIdLower && matchedSubUuidLowerSet.has(cIdLower)) ||
      (cSlugLower && resolvedSlugNeedles.has(cSlugLower)) ||
      (parsedCatSlug.isComposite &&
        matchedSubPartsByParent.has(`${cParentLower}::${parsedCatSlug.subPart}`)) ||
      (parsedCatSlug.isComposite &&
        Boolean(normalizeCategoryDisplayName(c?.name)) &&
        matchedSiblingKeys.has(`${cParentLower}::${normalizeCategoryDisplayName(c?.name)}`));

    if (directMatch || crossRefMatch) {
      recordMatch(cId, cSlugLower, cParentLower, c?.name);
    }
  }

  // Expand sibling duplicate composite category rows sharing exact same parent + normalized name
  if (matchedSiblingKeys.size > 0) {
    for (const c of categories) {
      const cId = String(c?.id || '').trim();
      const cIdLower = cId.toLowerCase();
      const cSlugLower = String(c?.slug || '').trim().toLowerCase();
      const parsedCatSlug = parseCompositeCategorySlug(cSlugLower);
      const cParentLower = String(
        c?.category_id || c?.parent_id || c?.main_id || parsedCatSlug.parentPart || ''
      )
        .trim()
        .toLowerCase();
      if (!parsedCatSlug.isComposite && !c?.category_id && !c?.parent_id && !c?.main_id) continue;
      if (mainLower && !parentMatchesMain(cParentLower, cSlugLower)) continue;
      const normName = normalizeCategoryDisplayName(c?.name);
      if (normName && cParentLower && matchedSiblingKeys.has(`${cParentLower}::${normName}`)) {
        if (cId) {
          matchedSubUuidSet.add(cId);
          matchedSubUuidLowerSet.add(cIdLower);
        }
        if (cSlugLower) resolvedSlugNeedles.add(cSlugLower);
      }
    }
  }

  const resolvedFromMetadata = matchedSubUuidSet.size > 0;

  // 3. Keep matching explicit category_ids UUIDs even if composite slug lookup fails,
  // while strictly rejecting parent/main category UUIDs and mismatched-parent subcategories.
  for (const rawCid of params.explicitCategoryIds) {
    const cid = String(rawCid || '').trim();
    const cidLower = cid.toLowerCase();
    if (!cid || cidLower === 'all' || cidLower === 'uncategorized') continue;
    if (mainLower && (cidLower === mainLower || parentCatIdsLower.has(cidLower))) continue;
    if (mainSubIdsLower.has(cidLower)) continue;

    const catRow = categoryRowByIdLower.get(cidLower);
    if (catRow) {
      const cSlugLower = String(catRow?.slug || '').trim().toLowerCase();
      const parsedCatSlug = parseCompositeCategorySlug(cSlugLower);
      const cParentLower = String(
        catRow?.category_id || catRow?.parent_id || catRow?.main_id || parsedCatSlug.parentPart || ''
      )
        .trim()
        .toLowerCase();
      if (!parsedCatSlug.isComposite && !cParentLower) {
        continue; // Main category row — never broaden subcategory scope
      }
      if (mainLower && !parentMatchesMain(cParentLower, cSlugLower)) {
        continue; // Belongs to a different parent — preserve strict boundary
      }
      matchedSubUuidSet.add(cid);
      matchedSubUuidLowerSet.add(cidLower);
      if (cSlugLower) resolvedSlugNeedles.add(cSlugLower);
      continue;
    }

    const subParent = subParentByIdLower.get(cidLower);
    if (subParent && mainLower && !parentMatchesMain(subParent)) {
      continue; // Known subcategory under a different parent
    }

    matchedSubUuidSet.add(cid);
    matchedSubUuidLowerSet.add(cidLower);
  }

  const hasMeta = subsList.length > 0 || categories.length > 0;
  const shouldReturnEmpty = hasMeta && matchedSubUuidSet.size === 0;

  return {
    matchedSubUuidSet,
    matchedSubUuidLowerSet,
    targetSubValues,
    resolvedSlugNeedles: Array.from(resolvedSlugNeedles),
    mainAliasesLower,
    resolvedFromMetadata,
    shouldReturnEmpty,
  };
}

export function filterAndPaginateSnapshotProducts(
  snapshot: CatalogPublicSnapshot,
  url: URL
): {
  items: Array<Record<string, any>>;
  totalCount: number;
  limit: number;
  offset: number;
  nextCursor: string | null;
  hasMore: boolean;
} {
  const limitRaw = Number(url.searchParams.get('limit') || 60);
  const offsetRaw = Number(url.searchParams.get('offset') || 0);
  const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(250, Math.round(limitRaw))) : 60;
  const offset = Number.isFinite(offsetRaw) ? Math.max(0, Math.round(offsetRaw)) : 0;
  const cursorParam = (url.searchParams.get('cursor') || '').trim() || null;
  const categoryId = (url.searchParams.get('category_id') || '').trim();
  const categoryIdsRaw = (url.searchParams.get('category_ids') || '').trim();
  const mainCategoryId = (
    url.searchParams.get('main_category_id') ||
    url.searchParams.get('mainCategoryId') ||
    ''
  ).trim();
  const subcategoryId = (
    url.searchParams.get('subcategory_id') ||
    url.searchParams.get('subcategoryId') ||
    ''
  ).trim();
  const subcategorySlug = (
    url.searchParams.get('subcategory_slug') ||
    url.searchParams.get('subcategorySlug') ||
    ''
  ).trim();
  const subcategoryAliasesRaw = (url.searchParams.get('subcategory_aliases') || '').trim();
  const subcategoryAliases = subcategoryAliasesRaw
    ? subcategoryAliasesRaw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 30)
    : [];
  const slugNeedlesRaw = (url.searchParams.get('slug_needles') || '').trim();
  const filter = (url.searchParams.get('filter') || 'all').trim();
  const stockFilter = (url.searchParams.get('stock') || 'all').trim();
  const sortBy = (url.searchParams.get('sort') || 'default').trim();
  const codeNeedle = (url.searchParams.get('code') || '').trim();
  const postGroupKeyNeedle = (url.searchParams.get('post_group_key') || '').trim();
  const activeOnly = url.searchParams.get('active_only') !== 'false';
  const search = (url.searchParams.get('search') || '').trim().slice(0, 100);

  const catIds = categoryIdsRaw
    ? categoryIdsRaw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 60)
    : categoryId
    ? [categoryId]
    : [];

  const slugNeedles = slugNeedlesRaw
    ? slugNeedlesRaw
        .split(',')
        .map((s) => s.trim().toLowerCase().replace(/[%_]/g, ''))
        .filter(Boolean)
        .slice(0, 10)
    : [];

  let filtered = snapshot.products;
  if (activeOnly) {
    filtered = filtered.filter((p) => p.is_active !== false && p.slug !== 'freelance_service');
  }

  if (codeNeedle) {
    const cn = codeNeedle.toLowerCase();
    filtered = filtered.filter((p) => String(p.code || '').toLowerCase() === cn);
  }

  if (postGroupKeyNeedle) {
    filtered = filtered.filter(
      (p) => String(p.post_group_key ?? p.post_batch_key ?? '').trim() === postGroupKeyNeedle
    );
  }

  if (filter === 'new') {
    filtered = filtered.filter((p) => Boolean(p.is_new));
  } else if (filter === 'boosting') {
    filtered = filtered.filter((p) => Boolean(p.is_boosting || p.is_top_selling));
  } else if (filter === 'top-selling') {
    filtered = filtered.filter(
      (p) => Boolean(p.is_top_selling || p.is_boosting || (p.sort_order && Number(p.sort_order) > 0))
    );
  } else if (filter === 'stockout') {
    filtered = filtered.filter((p) => isProductOutOfStock(p));
  }

  if (stockFilter === 'in_stock') {
    filtered = filtered.filter((p) => !isProductOutOfStock(p));
  } else if (stockFilter === 'out_of_stock') {
    filtered = filtered.filter((p) => isProductOutOfStock(p));
  } else if (stockFilter === 'missing_image') {
    filtered = filtered.filter((p) => !String(p.image_url || '').trim());
  }

  const hasExplicitSubScope = Boolean(
    (subcategoryId && subcategoryId !== 'all') || (subcategorySlug && subcategorySlug !== 'all')
  );
  const isUncategorizedScope =
    mainCategoryId === 'uncategorized' || categoryId === 'uncategorized';

  if (isUncategorizedScope) {
    const knownCatIds = new Set<string>();
    const knownMainIds = new Set<string>();
    const knownSubIds = new Set<string>();
    for (const c of snapshot.categories || []) {
      if (c?.id) {
        knownCatIds.add(String(c.id));
        knownMainIds.add(String(c.id));
      }
      if (c?.slug) knownMainIds.add(String(c.slug));
    }
    for (const s of snapshot.subcategories || []) {
      const sId = getSubcategoryRowId(s);
      if (sId) {
        knownCatIds.add(sId);
        knownSubIds.add(sId);
      }
      if (s?.slug) knownSubIds.add(String(s.slug));
    }
    filtered = filtered.filter((p) => {
      const pCat = p.category_id ? String(p.category_id) : '';
      const pMain = String(p.main_category_id || p.categoryId || '').trim();
      const pSub = String(p.subcategory_id || p.subcategoryId || '').trim();
      if (pCat && knownCatIds.has(pCat)) return false;
      if (pMain && pMain !== 'uncategorized' && knownMainIds.has(pMain)) return false;
      if (pSub && pSub !== 'uncategorized' && knownSubIds.has(pSub)) return false;
      return true;
    });
  } else if (hasExplicitSubScope) {
    // STRICT EXCLUSIVE SUBCATEGORY SCOPE: never OR with or fall back to parent category!
    const scopeRes = resolveStrictSubcategoryScope({
      categories: snapshot.categories || [],
      subcategories: snapshot.subcategories || [],
      mainCategoryId,
      subcategoryId,
      subcategorySlug,
      subcategoryAliases,
      explicitCategoryIds: catIds,
    });

    if (scopeRes.shouldReturnEmpty) {
      filtered = [];
    } else {
      const mainLower =
        mainCategoryId && mainCategoryId !== 'all' ? mainCategoryId.toLowerCase() : '';
      const subNeedlesList = scopeRes.resolvedFromMetadata
        ? scopeRes.resolvedSlugNeedles
        : scopeRes.targetSubValues;
      filtered = filtered.filter((p) => {
        const pCat = p.category_id ? String(p.category_id).trim() : '';
        if (
          pCat &&
          (scopeRes.matchedSubUuidSet.has(pCat) ||
            scopeRes.matchedSubUuidLowerSet.has(pCat.toLowerCase()))
        ) {
          return true;
        }
        const pSubId = String(p.subcategory_id || p.subcategoryId || '').trim().toLowerCase();
        if (
          pSubId &&
          (scopeRes.matchedSubUuidLowerSet.has(pSubId) ||
            (scopeRes.resolvedFromMetadata && scopeRes.targetSubValues.includes(pSubId)))
        ) {
          return true;
        }
        if (
          scopeRes.resolvedFromMetadata &&
          subNeedlesList.some((sn) => {
            if (!slugMatchesSegment(p.slug, sn)) return false;
            if (!mainLower || sn.includes('--')) return true;
            return Array.from(scopeRes.mainAliasesLower).some((ma) => slugMatchesSegment(p.slug, ma));
          })
        ) {
          return true;
        }
        return false;
      });
    }
  } else if (mainCategoryId && mainCategoryId !== 'all') {
    const mainLower = mainCategoryId.toLowerCase();
    const allowedCatIds = new Set<string>(catIds);
    const mainAliasesLower = new Set<string>([mainLower]);
    for (const c of snapshot.categories || []) {
      const cId = String(c?.id || '').trim();
      const cSlugLower = String(c?.slug || '').trim().toLowerCase();
      if (cId.toLowerCase() === mainLower || cSlugLower === mainLower) {
        if (cId) {
          allowedCatIds.add(cId);
          mainAliasesLower.add(cId.toLowerCase());
        }
        if (cSlugLower) mainAliasesLower.add(cSlugLower);
      }
    }
    for (const c of snapshot.categories || []) {
      const cId = String(c?.id || '').trim();
      const parsed = parseCompositeCategorySlug(c?.slug);
      if (cId && parsed.isComposite && mainAliasesLower.has(parsed.parentPart)) {
        allowedCatIds.add(cId);
      }
    }
    for (const s of snapshot.subcategories || []) {
      const sId = getSubcategoryRowId(s);
      const sSlugLower = String(s?.slug || '').trim().toLowerCase();
      const sParent = getSubcategoryRowParent(s);
      if (
        mainAliasesLower.has(sParent) ||
        (sParent && allowedCatIds.has(sParent)) ||
        (sSlugLower && Array.from(mainAliasesLower).some((ma) => sSlugLower.startsWith(`${ma}--`)))
      ) {
        if (sId) allowedCatIds.add(sId);
      }
    }
    const allMainNeedles = Array.from(new Set([...Array.from(mainAliasesLower), ...slugNeedles]));
    filtered = filtered.filter((p) => {
      if (p.category_id && allowedCatIds.has(String(p.category_id))) return true;
      const pMain = String(p.main_category_id || p.categoryId || '').trim().toLowerCase();
      if (pMain && mainAliasesLower.has(pMain)) return true;
      if (allMainNeedles.some((sn) => slugMatchesSegment(p.slug, sn))) return true;
      return false;
    });
  } else if (catIds.length > 0 || slugNeedles.length > 0) {
    const catSet = new Set(catIds);
    filtered = filtered.filter((p) => {
      if (p.category_id && catSet.has(String(p.category_id))) return true;
      if (slugNeedles.length > 0) {
        if (slugNeedles.some((sn) => slugMatchesSegment(p.slug, sn))) return true;
      }
      return false;
    });
  }

  let rankedBySearch = false;
  if (search) {
    const scored: Array<{ item: Record<string, any>; tier: number; score: number }> = [];
    for (const p of filtered) {
      const rank = computeProductSearchRank(p, search);
      if (rank.matched) {
        scored.push({ item: p, tier: rank.tier, score: rank.score });
      }
    }
    if (sortBy === 'default') {
      scored.sort((a, b) => {
        if (a.tier !== b.tier) return a.tier - b.tier;
        if (b.score !== a.score) return b.score - a.score;
        return compareProductSearchTieBreaker(a.item, b.item);
      });
      rankedBySearch = true;
    }
    filtered = scored.map((entry) => entry.item);
  }

  // Always maintain strict deterministic order for binary-search cursor pagination
  if (!rankedBySearch) {
    if (sortBy !== 'default' || activeOnly === false) {
      filtered = [...filtered].sort((a, b) =>
        compareSortTuples(extractSortKeyTuple(a, sortBy), extractSortKeyTuple(b, sortBy), sortBy)
      );
    } else if (filtered.length > 1) {
      // Verify canonical (sort_order DESC, created_at DESC, id ASC) order; only copy & sort if out of order
      let isOrdered = true;
      for (let i = 1; i < filtered.length; i++) {
        if (
          compareSortTuples(
            extractSortKeyTuple(filtered[i - 1], 'default'),
            extractSortKeyTuple(filtered[i], 'default'),
            'default'
          ) > 0
        ) {
          isOrdered = false;
          break;
        }
      }
      if (!isOrdered) {
        filtered = [...filtered].sort((a, b) =>
          compareSortTuples(extractSortKeyTuple(a, 'default'), extractSortKeyTuple(b, 'default'), 'default')
        );
      }
    }
  }

  const totalCount = filtered.length;
  const decodedCursor = rankedBySearch ? null : decodeCatalogCursor(cursorParam, sortBy);
  const startIndex = decodedCursor ? findCursorStartIndexBinary(filtered, decodedCursor, sortBy) : offset;

  // Double-ensure zero sensitive pricing & slim card shape on public list read path
  const pageSlice = filtered.slice(startIndex, startIndex + limit);
  const items = pageSlice.map((item) => toSlimListProduct(item));
  const hasMore = startIndex + items.length < totalCount;
  const nextCursor =
    !rankedBySearch && hasMore && pageSlice.length > 0
      ? encodeCatalogCursor(sortBy, pageSlice[pageSlice.length - 1])
      : null;
  return { items, totalCount, limit, offset: startIndex, nextCursor, hasMore };
}

async function warmPrimaryEdgeCacheKeys(
  snapshot: CatalogPublicSnapshot,
  edgeCache: {
    put(request: Request | string, response: Response): Promise<void>;
  }
): Promise<void> {
  const puts: Promise<unknown>[] = [];

  const catUrl = `https://cache.bexobd.online/catalog/${encodeURIComponent(snapshot.version)}/categories`;
  puts.push(
    edgeCache.put(
      buildEdgeCacheKey(catUrl),
      new Response(
        JSON.stringify({
          success: true,
          source: 'edge-snapshot',
          categories: snapshot.categories,
          subcategories: snapshot.subcategories,
          category_counts: snapshot.category_counts,
          total_active_products: snapshot.total_active_products,
        }),
        {
          status: 200,
          headers: buildPublicSnapshotHeaders({}, `"${snapshot.hash}-categories"`, snapshot, 'edge-snapshot'),
        }
      )
    )
  );

  const bannerUrl = `https://cache.bexobd.online/catalog/${encodeURIComponent(snapshot.version)}/banners`;
  puts.push(
    edgeCache.put(
      buildEdgeCacheKey(bannerUrl),
      new Response(JSON.stringify({ success: true, source: 'edge-snapshot', banners: snapshot.banners }), {
        status: 200,
        headers: buildPublicSnapshotHeaders({}, `"${snapshot.hash}-banners"`, snapshot, 'edge-snapshot'),
      })
    )
  );

  const settingsUrl = `https://cache.bexobd.online/catalog/${encodeURIComponent(snapshot.version)}/public-settings`;
  puts.push(
    edgeCache.put(
      buildEdgeCacheKey(settingsUrl),
      new Response(
        JSON.stringify({
          success: true,
          source: 'edge-snapshot',
          settings: snapshot.public_settings,
          versions: snapshot.versions,
        }),
        {
          status: 200,
          headers: buildPublicSnapshotHeaders({}, `"${snapshot.hash}-settings"`, snapshot, 'edge-snapshot'),
        }
      )
    )
  );

  for (const qs of ['limit=60&offset=0', 'limit=24&offset=0']) {
    const fakeUrl = new URL(`https://cache.bexobd.online/api/catalog/products?${qs}`);
    const { items, totalCount, offset, nextCursor, hasMore } = filterAndPaginateSnapshotProducts(snapshot, fakeUrl);
    const cacheUrl = buildCanonicalProductsCacheUrl(fakeUrl, snapshot.version);
    const etag = `"${snapshot.hash}-${totalCount}-${offset}-${items.length}"`;
    puts.push(
      edgeCache.put(
        buildEdgeCacheKey(cacheUrl),
        new Response(
          JSON.stringify({
            success: true,
            source: 'edge-snapshot',
            count: items.length,
            totalCount,
            hasMore,
            nextCursor,
            products: items,
          }),
          {
            status: 200,
            headers: buildPublicSnapshotHeaders({}, etag, snapshot, 'edge-snapshot'),
          }
        )
      )
    );
  }

  await Promise.allSettled(puts);
}

/**
 * Builds and publishes a completely sanitized PUBLIC catalog snapshot from D1 -> Workers KV.
 * Called ONLY from scheduled cron sync or authenticated admin sync — NEVER on public GETs.
 * Strips ALL sensitive/reseller/cost pricing fields before storing.
 */
export async function publishPublicCatalogSnapshot(
  env: CatalogMediaEnv,
  db: D1DatabaseLike,
  supabaseConfig: SupabaseRuntimeConfig,
  ctx?: ExecutionContextLike,
  nowMs = Date.now()
): Promise<{
  snapshot: CatalogPublicSnapshot;
  published: boolean;
  kvWrites: number;
  uncompressedBytes: number;
  compressedBytes: number;
  chunkCount: number;
  encoding: 'gzip' | 'identity';
} | null> {
  try {
    const [pRows, cRows, bRows, sRows, meta] = await Promise.all([
      db
        .prepare(
          `SELECT payload FROM products WHERE is_active = 1 AND (slug IS NULL OR slug != 'freelance_service') ORDER BY sort_order DESC, id ASC`
        )
        .all<{ payload: string }>(),
      db
        .prepare(`SELECT kind, payload FROM categories WHERE is_active = 1 ORDER BY sort_order ASC`)
        .all<{ kind: string; payload: string }>(),
      db
        .prepare(`SELECT payload FROM banners WHERE is_active = 1 ORDER BY order_index ASC`)
        .all<{ payload: string }>(),
      db
        .prepare(`SELECT key, payload FROM public_settings`)
        .all<{ key: string; payload: string }>(),
      getSyncMetaMapSafe(db),
    ]);

    const products: Record<string, any>[] = [];
    const computedCatCountMap = new Map<string, number>();

    for (const r of pRows.results || []) {
      try {
        const item = JSON.parse(r.payload);
        if (item && item.id) {
          // STRICT public sanitization + slim list projection (omits description & gallery)
          const sanitized = toSlimListProduct(sanitizeProductForCaller(item, false, supabaseConfig));
          products.push(sanitized);
          if (sanitized.category_id) {
            const cid = String(sanitized.category_id);
            computedCatCountMap.set(cid, (computedCatCountMap.get(cid) || 0) + 1);
          }
        }
      } catch {
        // skip corrupt row
      }
    }
    products.sort((a, b) =>
      compareSortTuples(extractSortKeyTuple(a, 'default'), extractSortKeyTuple(b, 'default'), 'default')
    );

    const categories: Record<string, any>[] = [];
    const subcategories: Record<string, any>[] = [];
    for (const r of cRows.results || []) {
      try {
        const item = JSON.parse(r.payload);
        if (r.kind === 'subcategory') {
          subcategories.push(sanitizeCategoryForPublic(item, supabaseConfig));
        } else {
          categories.push(sanitizeCategoryForPublic(item, supabaseConfig));
        }
      } catch {
        // skip corrupt row
      }
    }

    const banners: Record<string, any>[] = [];
    for (const r of bRows.results || []) {
      try {
        const item = JSON.parse(r.payload);
        banners.push(sanitizeBannerForPublic(item, supabaseConfig));
      } catch {
        // skip corrupt row
      }
    }

    const rawSettings: Record<string, Record<string, any>> = {};
    let versions: Record<string, number> = {};
    for (const r of sRows.results || []) {
      try {
        if (r.key === 'cache_versions') {
          versions = JSON.parse(r.payload) as Record<string, number>;
        } else if (r.key.startsWith('vs:')) {
          rawSettings[r.key.slice(3)] = JSON.parse(r.payload);
        }
      } catch {
        // skip corrupt row
      }
    }
    const publicSettings = sanitizePublicSettingsMap(rawSettings, supabaseConfig);

    let categoryCounts: Array<{ category_id: string | null; product_count: number }> = [];
    if (meta.category_counts) {
      try {
        const parsed = JSON.parse(meta.category_counts);
        if (Array.isArray(parsed) && parsed.length > 0) {
          categoryCounts = parsed;
        }
      } catch {
        // fall through to computed
      }
    }
    if (categoryCounts.length === 0 && computedCatCountMap.size > 0) {
      categoryCounts = Array.from(computedCatCountMap.entries()).map(([category_id, product_count]) => ({
        category_id,
        product_count,
      }));
    }

    const totalActiveProducts = products.length;
    const generatedAt = new Date(nowMs).toISOString();
    const hash = computeCanonicalContentHash({
      products,
      categories,
      subcategories,
      banners,
      publicSettings,
      versions,
      totalActiveProducts,
    });
    const version = `v_${nowMs}_${hash.slice(0, 8)}`;

    const snapshot: CatalogPublicSnapshot = {
      version,
      hash,
      generated_at: generatedAt,
      snapshot_format: 'slim-v1',
      total_active_products: totalActiveProducts,
      products,
      categories,
      subcategories,
      category_counts: categoryCounts,
      banners,
      public_settings: publicSettings,
      versions,
    };

    const writeRes = await writeCatalogSnapshot(env, snapshot, ctx);

    try {
      await db
        .prepare(
          `INSERT INTO sync_meta (key, value, updated_at)
           VALUES ('snapshot_version', ?1, ?4), ('snapshot_hash', ?2, ?4), ('snapshot_generated_at', ?3, ?4)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
        )
        .bind(version, hash, generatedAt, generatedAt)
        .run();
    } catch (metaErr) {
      console.warn('Non-blocking snapshot meta save note:', metaErr);
    }

    return {
      snapshot,
      published: writeRes.published,
      kvWrites: writeRes.kvWrites,
      uncompressedBytes: writeRes.uncompressedBytes,
      compressedBytes: writeRes.compressedBytes,
      chunkCount: writeRes.chunkCount,
      encoding: writeRes.encoding,
    };
  } catch (err) {
    console.warn('Failed to build/publish public catalog snapshot:', err);
    return null;
  }
}

/**
 * D1-independent bootstrap: builds the sanitized PUBLIC snapshot directly from Supabase
 * and writes it (gzip + chunked atomic manifest) to Workers KV.
 * Strictly ONLY invoked from authenticated admin confirmed full seed or unbootstrapped cron when D1 is quota-blocked.
 */
export async function publishPublicCatalogSnapshotFromSupabase(
  env: CatalogMediaEnv,
  supabaseConfig: SupabaseRuntimeConfig,
  options?: {
    ctx?: ExecutionContextLike;
    nowMs?: number;
    maxRequestsPerRun?: number;
    preferServiceRole?: boolean;
  }
): Promise<{
  snapshot: CatalogPublicSnapshot | null;
  published: boolean;
  kvWrites: number;
  uncompressedBytes: number;
  compressedBytes: number;
  chunkCount: number;
  encoding: 'gzip' | 'identity';
  rowsRead: number;
  requestsMade: number;
  capExceeded?: boolean;
  error?: string;
}> {
  const nowMs = options?.nowMs ?? Date.now();
  const preferServiceRole = options?.preferServiceRole ?? Boolean(supabaseConfig.serviceRoleKey);
  const maxRequests = Math.max(5, Math.min(options?.maxRequestsPerRun ?? D1_DEFAULT_MAX_REQUESTS_PER_RUN, 100));
  let requestsMade = 0;

  try {
    if (requestsMade + 4 > maxRequests) {
      return {
        snapshot: null,
        published: false,
        kvWrites: 0,
        uncompressedBytes: 0,
        compressedBytes: 0,
        chunkCount: 0,
        encoding: 'gzip',
        rowsRead: 0,
        requestsMade,
        capExceeded: true,
        error: `Per-run request cap (${maxRequests}) too low for KV snapshot bootstrap`,
      };
    }

    const [catData, bannerData, settingsData] = await Promise.all([
      fetchCategoriesFromSupabase(supabaseConfig, preferServiceRole, null),
      fetchBannersFromSupabase(supabaseConfig, preferServiceRole, null),
      fetchPublicSettingsFromSupabase(supabaseConfig, preferServiceRole, null),
    ]);
    requestsMade += 4;

    const prodData = await fetchActivePublicProductsFromSupabase(
      supabaseConfig,
      preferServiceRole,
      Math.max(1, maxRequests - requestsMade)
    );
    requestsMade += prodData.requestsMade;
    if (prodData.truncated) {
      throw new Error(`Public snapshot fetch truncated at request cap (${requestsMade}/${maxRequests}); refusing partial publish`);
    }

    const computedCatCountMap = new Map<string, number>();
    const products: Record<string, any>[] = [];
    for (const row of prodData.rows) {
      if (!row || !row.id) continue;
      if (row.is_active === false) continue;
      if (row.slug === 'freelance_service') continue;
      const sanitized = toSlimListProduct(sanitizeProductForCaller(row, false, supabaseConfig));
      products.push(sanitized);
      if (sanitized.category_id) {
        const cid = String(sanitized.category_id);
        computedCatCountMap.set(cid, (computedCatCountMap.get(cid) || 0) + 1);
      }
    }

    const categories = (catData.categories || [])
      .filter((c) => c && c.is_active !== false)
      .map((c) => sanitizeCategoryForPublic(c, supabaseConfig));
    const subcategories = (catData.subcategories || [])
      .filter((s) => s && s.is_active !== false)
      .map((s) => sanitizeCategoryForPublic(s, supabaseConfig));
    const banners = (bannerData.banners || [])
      .filter((b) => b && b.is_active !== false)
      .map((b) => sanitizeBannerForPublic(b, supabaseConfig));
    const publicSettings = sanitizePublicSettingsMap(settingsData.settings || {}, supabaseConfig);
    const versions = settingsData.versions || {};
    const categoryCounts = Array.from(computedCatCountMap.entries()).map(([category_id, product_count]) => ({
      category_id,
      product_count,
    }));

    const totalActiveProducts = products.length;
    const generatedAt = new Date(nowMs).toISOString();
    const hash = computeCanonicalContentHash({
      products,
      categories,
      subcategories,
      banners,
      publicSettings,
      versions,
      totalActiveProducts,
    });
    const version = `v_${nowMs}_${hash.slice(0, 8)}`;

    const snapshot: CatalogPublicSnapshot = {
      version,
      hash,
      generated_at: generatedAt,
      snapshot_format: 'slim-v1',
      total_active_products: totalActiveProducts,
      products,
      categories,
      subcategories,
      category_counts: categoryCounts,
      banners,
      public_settings: publicSettings,
      versions,
    };

    const writeRes = await writeCatalogSnapshot(env, snapshot, options?.ctx);
    const rowsRead =
      prodData.rows.length +
      (catData.categories?.length || 0) +
      (catData.subcategories?.length || 0) +
      (bannerData.banners?.length || 0) +
      Object.keys(settingsData.settings || {}).length;

    return {
      snapshot,
      published: writeRes.published,
      kvWrites: writeRes.kvWrites,
      uncompressedBytes: writeRes.uncompressedBytes,
      compressedBytes: writeRes.compressedBytes,
      chunkCount: writeRes.chunkCount,
      encoding: writeRes.encoding,
      rowsRead,
      requestsMade,
    };
  } catch (err: any) {
    return {
      snapshot: null,
      published: false,
      kvWrites: 0,
      uncompressedBytes: 0,
      compressedBytes: 0,
      chunkCount: 0,
      encoding: 'gzip',
      rowsRead: 0,
      requestsMade,
      error: String(err?.message || 'Failed to bootstrap public KV snapshot from Supabase').slice(0, 220),
    };
  }
}

// Cron bootstrap/self-heal backoff state (prevents hammering upstream on persistent failures)
let cronConsecutiveFailures = 0;
let cronBackoffUntilMs = 0;

export function resetCronBackoffForTest(): void {
  cronConsecutiveFailures = 0;
  cronBackoffUntilMs = 0;
}

export interface CronStatusRecord {
  ran_at: string;
  action: CronTickResult['action'];
  success: boolean;
  sync_status: CronTickResult['sync_status'];
  auto_sync_enabled: boolean;
  auto_sync_env_raw: string | null;
  kv_writes: number;
  rows_read: number;
  rows_changed: number;
  rows_written: number;
  skipped_unchanged: number;
  snapshot_published: boolean;
  snapshot_version: string | null;
  snapshot_age_ms: number | null;
  backoff_until_ms: number;
  error: string | null;
}

export async function readLastCronStatusFromKv(
  env: CatalogMediaEnv
): Promise<CronStatusRecord | null> {
  if (!env.CATALOG_SNAPSHOT_KV) return null;
  try {
    const raw = await kvGetText(env.CATALOG_SNAPSHOT_KV, CATALOG_LAST_CRON_STATUS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CronStatusRecord>;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.ran_at !== 'string') {
      return null;
    }
    return {
      ran_at: parsed.ran_at,
      action: (parsed.action || 'noop_fresh') as CronTickResult['action'],
      success: Boolean(parsed.success),
      sync_status: (parsed.sync_status || 'ok') as CronTickResult['sync_status'],
      auto_sync_enabled: typeof parsed.auto_sync_enabled === 'boolean' ? parsed.auto_sync_enabled : true,
      auto_sync_env_raw:
        parsed.auto_sync_env_raw === null || parsed.auto_sync_env_raw === undefined
          ? null
          : String(parsed.auto_sync_env_raw),
      kv_writes: Number(parsed.kv_writes) || 0,
      rows_read: Number(parsed.rows_read) || 0,
      rows_changed: Number(parsed.rows_changed) || 0,
      rows_written: Number(parsed.rows_written) || 0,
      skipped_unchanged: Number(parsed.skipped_unchanged) || 0,
      snapshot_published: Boolean(parsed.snapshot_published),
      snapshot_version: parsed.snapshot_version ? String(parsed.snapshot_version) : null,
      snapshot_age_ms:
        typeof parsed.snapshot_age_ms === 'number' && Number.isFinite(parsed.snapshot_age_ms)
          ? parsed.snapshot_age_ms
          : null,
      backoff_until_ms: Number(parsed.backoff_until_ms) || 0,
      error: parsed.error ? String(parsed.error).slice(0, 300) : null,
    };
  } catch {
    return null;
  }
}

async function writeLastCronStatusToKv(
  env: CatalogMediaEnv,
  result: CronTickResult,
  nowMs: number,
  autoSyncEnabled: boolean
): Promise<void> {
  const kv = env.CATALOG_SNAPSHOT_KV;
  if (!kv) return;
  try {
    const shouldSkipDuplicateWrite = async (): Promise<boolean> => {
      if (result.action === 'disabled_by_env') {
        const prev = await readLastCronStatusFromKv(env);
        return prev?.action === 'disabled_by_env';
      }
      if (
        result.action === 'bootstrap_kv' ||
        result.action === 'self_heal_kv' ||
        result.snapshot_published ||
        result.rows_changed > 0 ||
        !result.success ||
        Boolean(result.error)
      ) {
        return false;
      }
      if (result.action === 'noop_fresh') {
        const prev = await readLastCronStatusFromKv(env);
        return Boolean(prev);
      }
      if (result.action === 'incremental_sync' && result.sync_status === 'ok') {
        const prev = await readLastCronStatusFromKv(env);
        return Boolean(prev);
      }
      return false;
    };

    if (await shouldSkipDuplicateWrite()) {
      return;
    }

    const record: CronStatusRecord = {
      ran_at: new Date(nowMs).toISOString(),
      action: result.action,
      success: result.success,
      sync_status: result.sync_status,
      auto_sync_enabled: autoSyncEnabled,
      auto_sync_env_raw:
        env.CATALOG_AUTO_SYNC_ENABLED === undefined ? null : String(env.CATALOG_AUTO_SYNC_ENABLED),
      kv_writes: result.kv_writes,
      rows_read: result.rows_read,
      rows_changed: result.rows_changed,
      rows_written: result.rows_written,
      skipped_unchanged: result.skipped_unchanged,
      snapshot_published: result.snapshot_published,
      snapshot_version: result.snapshot_version,
      snapshot_age_ms: result.snapshot_age_ms,
      backoff_until_ms: result.backoff_until_ms,
      error: result.error ? String(result.error).slice(0, 300) : null,
    };
    await kv.put(CATALOG_LAST_CRON_STATUS_KEY, JSON.stringify(record));
  } catch (err) {
    console.warn('[Catalog Cron] Non-blocking last_cron_status KV write error:', err);
  }
}

export interface CronTickResult {
  action:
    | 'bootstrap_kv'
    | 'incremental_sync'
    | 'self_heal_kv'
    | 'noop_fresh'
    | 'backoff_skip'
    | 'skipped_no_binding'
    | 'disabled_by_env';
  success: boolean;
  sync_status: 'ok' | 'partial' | 'error' | 'blocked' | 'skipped';
  snapshot_published: boolean;
  snapshot_version: string | null;
  kv_writes: number;
  rows_read: number;
  rows_changed: number;
  rows_written: number;
  skipped_unchanged: number;
  snapshot_age_ms: number | null;
  backoff_until_ms: number;
  error?: string;
  message?: string;
}

/**
 * Unified scheduled cron state machine:
 * - Auto-sync is ENABLED BY DEFAULT; only explicit `CATALOG_AUTO_SYNC_ENABLED="false"` or `"0"` disables it.
 * - Empty/missing primary KV manifest -> automatic D1-independent full `kvOnly` seed (no admin login needed).
 * - Existing fresh KV snapshot (<= 24h) -> incremental sync only (0 KV writes when unchanged).
 * - Existing stale KV snapshot (> 24h) where incremental fails/blocked -> automatic `kvOnly` self-heal reseed.
 * - Single-flight locked via `syncCatalogToD1`; exponential backoff on bootstrap/reseed errors.
 * - Persists compact status/error to `CATALOG_LAST_CRON_STATUS_KEY` in KV (read-only in `/api/catalog/cache-status`).
 */
export async function runCatalogScheduledTick(
  env: CatalogMediaEnv,
  supabaseConfig: SupabaseRuntimeConfig,
  options?: {
    ctx?: ExecutionContextLike;
    nowMs?: number;
    maxAgeMs?: number;
    maxRequestsPerRun?: number;
  }
): Promise<CronTickResult> {
  if (!CATALOG_AUTO_SYNC_ENABLED) {
    return {
      action: 'noop_fresh',
      success: true,
      message: 'Catalog auto-sync is disabled; keeping the KV snapshot and edge cache.',
      sync_status: 'skipped',
      snapshot_published: false,
      snapshot_version: null,
      kv_writes: 0,
      rows_read: 0,
      rows_changed: 0,
      rows_written: 0,
      skipped_unchanged: 0,
      snapshot_age_ms: null,
      backoff_until_ms: 0,
    };
  }
  const nowMs = typeof options?.nowMs === 'number' && Number.isFinite(options.nowMs) ? options.nowMs : Date.now();
  const maxAgeMs = options?.maxAgeMs ?? CATALOG_SNAPSHOT_SELF_HEAL_MAX_AGE_MS;
  const autoSyncEnabled = isCatalogAutoSyncEnabled(env);

  const finalize = async (result: CronTickResult): Promise<CronTickResult> => {
    await writeLastCronStatusToKv(env, result, nowMs, autoSyncEnabled);
    return result;
  };

  if (!autoSyncEnabled) {
    return finalize({
      action: 'disabled_by_env',
      success: true,
      sync_status: 'skipped',
      snapshot_published: false,
      snapshot_version: null,
      kv_writes: 0,
      rows_read: 0,
      rows_changed: 0,
      rows_written: 0,
      skipped_unchanged: 0,
      snapshot_age_ms: null,
      backoff_until_ms: cronBackoffUntilMs,
      error: `Disabled by CATALOG_AUTO_SYNC_ENABLED="${String(env.CATALOG_AUTO_SYNC_ENABLED)}"`,
    });
  }

  if (!env.CATALOG_DB && !env.CATALOG_SNAPSHOT_KV) {
    return {
      action: 'skipped_no_binding',
      success: false,
      sync_status: 'skipped',
      snapshot_published: false,
      snapshot_version: null,
      kv_writes: 0,
      rows_read: 0,
      rows_changed: 0,
      rows_written: 0,
      skipped_unchanged: 0,
      snapshot_age_ms: null,
      backoff_until_ms: cronBackoffUntilMs,
      error: 'Neither CATALOG_DB nor CATALOG_SNAPSHOT_KV is bound',
    };
  }

  const recordBootstrapOutcome = (ok: boolean, error?: string) => {
    if (error === 'sync_already_in_progress') return;
    if (ok) {
      cronConsecutiveFailures = 0;
      cronBackoffUntilMs = 0;
    } else {
      cronConsecutiveFailures = Math.min(cronConsecutiveFailures + 1, 6);
      const delayMs = Math.min(60 * 60 * 1000, 10 * 60 * 1000 * Math.pow(2, cronConsecutiveFailures - 1));
      cronBackoffUntilMs = nowMs + delayMs;
    }
  };

  try {
    const manifest = await getKvCatalogSnapshotManifest(env);
    const manifestTs = manifest?.generated_at ? Date.parse(manifest.generated_at) : NaN;
    const snapshotAgeMs = Number.isFinite(manifestTs) ? Math.max(0, nowMs - manifestTs) : null;

    // 1. Empty KV snapshot -> self-seed directly from Supabase to KV (zero D1 dependency)
    if (!manifest && env.CATALOG_SNAPSHOT_KV) {
      if (cronBackoffUntilMs > nowMs) {
        const result: CronTickResult = {
          action: 'backoff_skip',
          success: false,
          sync_status: 'blocked',
          snapshot_published: false,
          snapshot_version: null,
          kv_writes: 0,
          rows_read: 0,
          rows_changed: 0,
          rows_written: 0,
          skipped_unchanged: 0,
          snapshot_age_ms: null,
          backoff_until_ms: cronBackoffUntilMs,
          error: `Bootstrap backoff active until ${new Date(cronBackoffUntilMs).toISOString()}`,
        };
        const prev = await readLastCronStatusFromKv(env);
        if (prev?.action === 'backoff_skip' && prev.backoff_until_ms === cronBackoffUntilMs) {
          return result;
        }
        return finalize(result);
      }

      const boot = await syncCatalogToD1(env, supabaseConfig, {
        mode: 'full',
        confirmFullSync: true,
        kvOnly: true,
        nowMs,
        maxRequestsPerRun: options?.maxRequestsPerRun ?? D1_DEFAULT_MAX_REQUESTS_PER_RUN,
        ctx: options?.ctx,
      });
      recordBootstrapOutcome(Boolean(boot.success && boot.snapshot_published), boot.error);
      return finalize({
        action: 'bootstrap_kv',
        success: boot.success,
        sync_status: boot.sync_status,
        snapshot_published: Boolean(boot.snapshot_published),
        snapshot_version: boot.snapshot_version || null,
        kv_writes: boot.kv_writes || 0,
        rows_read: boot.rows_read,
        rows_changed: boot.rows_changed,
        rows_written: boot.rows_written,
        skipped_unchanged: boot.skipped_unchanged,
        snapshot_age_ms: boot.snapshot_published ? 0 : null,
        backoff_until_ms: cronBackoffUntilMs,
        ...(boot.error ? { error: boot.error } : {}),
      });
    }

    // 2. Valid snapshot exists -> incremental sync only when D1 is bound
    if (env.CATALOG_DB) {
      const inc = await syncCatalogToD1(env, supabaseConfig, {
        mode: 'incremental',
        reconcileDeletes: true,
        nowMs,
        ctx: options?.ctx,
      });

      if (inc.error === 'sync_already_in_progress') {
        return finalize({
          action: 'incremental_sync',
          success: false,
          sync_status: 'blocked',
          snapshot_published: false,
          snapshot_version: manifest?.version || null,
          kv_writes: 0,
          rows_read: 0,
          rows_changed: 0,
          rows_written: 0,
          skipped_unchanged: 0,
          snapshot_age_ms: snapshotAgeMs,
          backoff_until_ms: cronBackoffUntilMs,
          error: inc.error,
        });
      }

      // 3. Self-heal: if snapshot is older than threshold (24h) and incremental couldn't publish, reseed KV directly
      if (
        !inc.success &&
        !inc.snapshot_published &&
        env.CATALOG_SNAPSHOT_KV &&
        snapshotAgeMs !== null &&
        snapshotAgeMs > maxAgeMs
      ) {
        if (cronBackoffUntilMs > nowMs) {
          const result: CronTickResult = {
            action: 'backoff_skip',
            success: false,
            sync_status: 'blocked',
            snapshot_published: false,
            snapshot_version: manifest?.version || null,
            kv_writes: 0,
            rows_read: inc.rows_read,
            rows_changed: 0,
            rows_written: inc.rows_written,
            skipped_unchanged: 0,
            snapshot_age_ms: snapshotAgeMs,
            backoff_until_ms: cronBackoffUntilMs,
            error: `Self-heal backoff active until ${new Date(cronBackoffUntilMs).toISOString()}`,
          };
          const prev = await readLastCronStatusFromKv(env);
          if (prev?.action === 'backoff_skip' && prev.backoff_until_ms === cronBackoffUntilMs) {
            return result;
          }
          return finalize(result);
        }
        const heal = await syncCatalogToD1(env, supabaseConfig, {
          mode: 'full',
          confirmFullSync: true,
          kvOnly: true,
          nowMs,
          maxRequestsPerRun: options?.maxRequestsPerRun ?? D1_DEFAULT_MAX_REQUESTS_PER_RUN,
          ctx: options?.ctx,
        });
        recordBootstrapOutcome(Boolean(heal.success), heal.error);
        if (heal.success && !heal.snapshot_published) {
          // Source hash unchanged: keep 0 KV writes and avoid re-checking for 6 hours
          cronBackoffUntilMs = nowMs + 6 * 60 * 60 * 1000;
        }
        return finalize({
          action: 'self_heal_kv',
          success: heal.success,
          sync_status: heal.sync_status,
          snapshot_published: Boolean(heal.snapshot_published),
          snapshot_version: heal.snapshot_version || manifest?.version || null,
          kv_writes: heal.kv_writes || 0,
          rows_read: heal.rows_read,
          rows_changed: heal.rows_changed,
          rows_written: heal.rows_written,
          skipped_unchanged: heal.skipped_unchanged,
          snapshot_age_ms: heal.snapshot_published ? 0 : snapshotAgeMs,
          backoff_until_ms: cronBackoffUntilMs,
          ...(heal.error ? { error: heal.error } : {}),
        });
      }

      return finalize({
        action: 'incremental_sync',
        success: inc.success,
        sync_status: inc.sync_status,
        snapshot_published: Boolean(inc.snapshot_published),
        snapshot_version: inc.snapshot_version || manifest?.version || null,
        kv_writes: inc.kv_writes || 0,
        rows_read: inc.rows_read,
        rows_changed: inc.rows_changed,
        rows_written: inc.rows_written,
        skipped_unchanged: inc.skipped_unchanged,
        snapshot_age_ms: snapshotAgeMs,
        backoff_until_ms: cronBackoffUntilMs,
        ...(inc.error ? { error: inc.error } : {}),
      });
    }

    // 4. No D1 binding, KV snapshot exists: self-heal if > 24h old, otherwise pure zero-cost no-op
    if (env.CATALOG_SNAPSHOT_KV && snapshotAgeMs !== null && snapshotAgeMs > maxAgeMs) {
      if (cronBackoffUntilMs > nowMs) {
        const result: CronTickResult = {
          action: 'backoff_skip',
          success: false,
          sync_status: 'blocked',
          snapshot_published: false,
          snapshot_version: manifest?.version || null,
          kv_writes: 0,
          rows_read: 0,
          rows_changed: 0,
          rows_written: 0,
          skipped_unchanged: 0,
          snapshot_age_ms: snapshotAgeMs,
          backoff_until_ms: cronBackoffUntilMs,
          error: `Self-heal backoff active until ${new Date(cronBackoffUntilMs).toISOString()}`,
        };
        const prev = await readLastCronStatusFromKv(env);
        if (prev?.action === 'backoff_skip' && prev.backoff_until_ms === cronBackoffUntilMs) {
          return result;
        }
        return finalize(result);
      }
      const heal = await syncCatalogToD1(env, supabaseConfig, {
        mode: 'full',
        confirmFullSync: true,
        kvOnly: true,
        nowMs,
        maxRequestsPerRun: options?.maxRequestsPerRun ?? D1_DEFAULT_MAX_REQUESTS_PER_RUN,
        ctx: options?.ctx,
      });
      recordBootstrapOutcome(Boolean(heal.success), heal.error);
      if (heal.success && !heal.snapshot_published) {
        cronBackoffUntilMs = nowMs + 6 * 60 * 60 * 1000;
      }
      return finalize({
        action: 'self_heal_kv',
        success: heal.success,
        sync_status: heal.sync_status,
        snapshot_published: Boolean(heal.snapshot_published),
        snapshot_version: heal.snapshot_version || manifest?.version || null,
        kv_writes: heal.kv_writes || 0,
        rows_read: heal.rows_read,
        rows_changed: heal.rows_changed,
        rows_written: heal.rows_written,
        skipped_unchanged: heal.skipped_unchanged,
        snapshot_age_ms: heal.snapshot_published ? 0 : snapshotAgeMs,
        backoff_until_ms: cronBackoffUntilMs,
        ...(heal.error ? { error: heal.error } : {}),
      });
    }

    return finalize({
      action: 'noop_fresh',
      success: true,
      sync_status: 'ok',
      snapshot_published: false,
      snapshot_version: manifest?.version || null,
      kv_writes: 0,
      rows_read: 0,
      rows_changed: 0,
      rows_written: 0,
      skipped_unchanged: manifest?.total_active_products || 0,
      snapshot_age_ms: snapshotAgeMs,
      backoff_until_ms: cronBackoffUntilMs,
    });
  } catch (err: any) {
    const errMsg = String(err?.message || err || 'Unexpected scheduled tick error').slice(0, 300);
    recordBootstrapOutcome(false, errMsg);
    return finalize({
      action: 'bootstrap_kv',
      success: false,
      sync_status: 'error',
      snapshot_published: false,
      snapshot_version: null,
      kv_writes: 0,
      rows_read: 0,
      rows_changed: 0,
      rows_written: 0,
      skipped_unchanged: 0,
      snapshot_age_ms: null,
      backoff_until_ms: cronBackoffUntilMs,
      error: errMsg,
    });
  }
}

/**
 * GET /api/catalog/cache-status
 * Strictly read-only inspection endpoint — zero DDL, zero full-table COUNT(*) scans.
 */
export async function handleCatalogCacheStatus(
  env: CatalogMediaEnv,
  corsHeaders: Record<string, string>,
  _supabaseConfig?: SupabaseRuntimeConfig,
  _ctx?: ExecutionContextLike
): Promise<Response> {
  const [{ snapshot, source }, lastCronStatus] = await Promise.all([
    loadCatalogSnapshotForPublicRead(env),
    readLastCronStatusFromKv(env),
  ]);
  const d1Bound = Boolean(env.CATALOG_DB);
  const kvBound = Boolean(env.CATALOG_SNAPSHOT_KV);
  const autoSyncEnabled = isCatalogAutoSyncEnabled(env);
  const manualSyncRaw = String(env.CATALOG_MANUAL_SYNC_ENABLED ?? '').trim().toLowerCase();
  const manualSyncEnabled = manualSyncRaw === 'true' || manualSyncRaw === '1';
  const autoSyncScheduled = autoSyncEnabled && (d1Bound || kvBound);

  const counts = {
    products: snapshot?.products?.length || 0,
    categories: snapshot?.categories?.length || 0,
    subcategories: snapshot?.subcategories?.length || 0,
    banners: snapshot?.banners?.length || 0,
    public_settings: snapshot ? Object.keys(snapshot.public_settings || {}).length : 0,
  };

  return makeJsonResponse(
    {
      ok: Boolean(snapshot),
      d1_bound: d1Bound,
      kv_bound: kvBound,
      snapshot_store: 'workers_kv',
      edge_cache_enabled: true,
      source: source === 'none' ? 'unavailable' : source,
      cache_control: CATALOG_EDGE_CACHE_CONTROL,
      snapshot: {
        version: snapshot?.version || null,
        hash: snapshot?.hash || null,
        generated_at: snapshot?.generated_at || null,
        encoding: lastSnapshotManifestMeta?.encoding || null,
        chunk_count: lastSnapshotManifestMeta?.chunk_count || null,
        uncompressed_bytes: lastSnapshotManifestMeta?.uncompressed_bytes || null,
        compressed_bytes: lastSnapshotManifestMeta?.compressed_bytes || null,
        in_memory_cached: Boolean(staleSnapshotInMemory),
      },
      counts,
      sync_mode: 'manual_incremental',
      manual_sync_enabled: manualSyncEnabled,
      auto_sync_enabled: autoSyncEnabled,
      auto_sync_env_raw:
        env.CATALOG_AUTO_SYNC_ENABLED === undefined ? null : String(env.CATALOG_AUTO_SYNC_ENABLED),
      auto_sync_scheduled: autoSyncScheduled,
      last_sync_at: snapshot?.generated_at || lastCronStatus?.ran_at || null,
      last_cron_status: lastCronStatus,
    },
    200,
    { 'Cache-Control': 'no-store', Pragma: 'no-cache', ...corsHeaders }
  );
}

async function readPublicSettingsFromD1(
  db: D1DatabaseLike,
  supabaseConfig: SupabaseRuntimeConfig
): Promise<{
  settings: Record<string, any>;
  versions: Record<string, number>;
  version: string | null;
  generatedAt: string | null;
} | null> {
  const [sRows, mRows] = await Promise.all([
    db.prepare(`SELECT key, payload FROM public_settings`).all<{ key: string; payload: string }>(),
    db
      .prepare(
        `SELECT key, value FROM sync_meta WHERE key IN ('snapshot_version', 'snapshot_generated_at')`
      )
      .all<{ key: string; value: string }>(),
  ]);

  const rawSettings: Record<string, Record<string, any>> = {};
  let versions: Record<string, number> = {};
  for (const r of sRows.results || []) {
    try {
      if (r.key === 'cache_versions') {
        const parsed = JSON.parse(r.payload);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          versions = parsed as Record<string, number>;
        }
      } else if (r.key.startsWith('vs:')) {
        rawSettings[r.key.slice(3)] = JSON.parse(r.payload);
      }
    } catch {
      // skip corrupt row
    }
  }

  const settings = sanitizePublicSettingsMap(rawSettings, supabaseConfig);
  if (Object.keys(settings).length === 0 && Object.keys(versions).length === 0) {
    return null;
  }

  let version: string | null = null;
  let generatedAt: string | null = null;
  for (const m of mRows.results || []) {
    if (m?.key === 'snapshot_version' && m.value) version = String(m.value);
    if (m?.key === 'snapshot_generated_at' && m.value) generatedAt = String(m.value);
  }

  return { settings, versions, version, generatedAt };
}

async function readCategoriesFromD1(
  db: D1DatabaseLike,
  supabaseConfig: SupabaseRuntimeConfig
): Promise<{
  categories: Array<Record<string, any>>;
  subcategories: Array<Record<string, any>>;
  category_counts: Array<{ category_id: string | null; product_count: number }>;
  total_active_products: number;
  version: string | null;
  generatedAt: string | null;
} | null> {
  const [cRows, mRows] = await Promise.all([
    db
      .prepare(`SELECT kind, payload FROM categories WHERE is_active = 1 ORDER BY sort_order ASC`)
      .all<{ kind: string; payload: string }>(),
    db
      .prepare(
        `SELECT key, value FROM sync_meta WHERE key IN ('category_counts', 'products_active_count', 'products_count', 'snapshot_version', 'snapshot_generated_at')`
      )
      .all<{ key: string; value: string }>(),
  ]);

  const categories: Array<Record<string, any>> = [];
  const subcategories: Array<Record<string, any>> = [];
  for (const r of cRows.results || []) {
    try {
      const item = JSON.parse(r.payload);
      if (r.kind === 'subcategory') {
        subcategories.push(sanitizeCategoryForPublic(item, supabaseConfig));
      } else {
        categories.push(sanitizeCategoryForPublic(item, supabaseConfig));
      }
    } catch {
      // skip corrupt row
    }
  }

  if (categories.length === 0 && subcategories.length === 0) {
    return null;
  }

  const meta: Record<string, string> = {};
  for (const m of mRows.results || []) {
    if (m?.key) meta[m.key] = String(m.value ?? '');
  }

  let categoryCounts: Array<{ category_id: string | null; product_count: number }> = [];
  if (meta.category_counts) {
    try {
      const parsed = JSON.parse(meta.category_counts);
      if (Array.isArray(parsed)) {
        categoryCounts = parsed;
      }
    } catch {
      categoryCounts = [];
    }
  }

  if (categoryCounts.length === 0) {
    try {
      const countRows = await db
        .prepare(`SELECT category_id, COUNT(*) AS product_count FROM products WHERE is_active=1 GROUP BY category_id`)
        .all<{ category_id: string | null; product_count: number | string }>();
      categoryCounts = (countRows.results || []).map((row) => ({
        category_id: row?.category_id ?? null,
        product_count: Number(row?.product_count) || 0,
      }));
    } catch (countErr) {
      console.warn('D1 fallback category counts query failed:', countErr);
      categoryCounts = [];
    }
  }

  const hasActiveCountMeta =
    meta.products_active_count !== undefined &&
    meta.products_active_count !== null &&
    String(meta.products_active_count).trim() !== '';
  const activeCountMeta = hasActiveCountMeta ? Number(meta.products_active_count) : NaN;
  const sumCounts = categoryCounts.reduce((sum, r) => sum + (Number(r?.product_count) || 0), 0);
  const totalActiveProducts =
    Number.isFinite(activeCountMeta) && activeCountMeta >= 0
      ? activeCountMeta
      : sumCounts > 0
        ? sumCounts
        : Number(meta.products_count) || 0;

  return {
    categories,
    subcategories,
    category_counts: categoryCounts,
    total_active_products: totalActiveProducts,
    version: meta.snapshot_version || null,
    generatedAt: meta.snapshot_generated_at || null,
  };
}

/**
 * GET /api/catalog/public-settings
 * Reads directly from D1 (no full 25 MB snapshot parse) with edge caching; falls back to snapshot only if D1 is empty/unbound/errored.
 */
export async function handleCatalogPublicSettings(
  env: CatalogMediaEnv,
  supabaseConfig: SupabaseRuntimeConfig,
  corsHeaders: Record<string, string>,
  ctx?: ExecutionContextLike,
  request?: Request
): Promise<Response> {
  const edgeCache = getCatalogEdgeCache();
  const reqUrl = request ? new URL(request.url) : null;
  const bypassInternalCache = Boolean(
    reqUrl && (reqUrl.searchParams.has('refresh') || reqUrl.searchParams.get('cache') === 'no')
  );
  const clientEtag = bypassInternalCache ? null : request?.headers.get('if-none-match') || null;
  const versionHint = await resolveSnapshotVersionHint(env);

  const hasValidPublicSettingsPayload = (payload: unknown): boolean => {
    if (!payload || typeof payload !== 'object') return false;
    const settings = (payload as { settings?: unknown }).settings;
    if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return false;
    const settingsMap = settings as Record<string, any>;
    if (Object.keys(settingsMap).length === 0) return false;
    const popup = settingsMap.site_entry_popup;
    return Boolean(
      popup &&
        typeof popup === 'object' &&
        typeof popup.premium_group_url === 'string' &&
        popup.premium_group_url.trim().length > 0
    );
  };

  if (edgeCache && versionHint && !bypassInternalCache) {
    try {
      const cacheKey = buildEdgeCacheKey(
        `https://cache.bexobd.online/catalog/${encodeURIComponent(versionHint)}/public-settings-v2`
      );
      const cached = await edgeCache.match(cacheKey);
      if (cached) {
        const cachedPayload = await cached.clone().json().catch(() => null);
        if (hasValidPublicSettingsPayload(cachedPayload)) {
          const cachedEtag = cached.headers.get('etag');
          if (isEtagMatch(clientEtag, cachedEtag)) {
            return new Response(null, {
              status: 304,
              headers: {
                ...corsHeaders,
                ETag: cachedEtag || '',
                'Cache-Control': CATALOG_EDGE_CACHE_CONTROL,
                'X-Catalog-Source': 'edge-cache',
                'X-Catalog-Version': versionHint,
              },
            });
          }
          const headers = new Headers(cached.headers);
          Object.entries(corsHeaders).forEach(([k, v]) => headers.set(k, v));
          headers.set('X-Catalog-Source', 'edge-cache');
          return new Response(cached.body, { status: cached.status, headers });
        }
      }
    } catch {
      // fall through to D1 / snapshot read
    }
  }

  if (env.CATALOG_DB) {
    try {
      const d1Data = await readPublicSettingsFromD1(env.CATALOG_DB, supabaseConfig);
      if (d1Data) {
        const etagHash = computeCanonicalContentHash({
          settings: d1Data.settings,
          versions: d1Data.versions,
        });
        const etag = `"${etagHash}-settings"`;
        const version = d1Data.version || etagHash.slice(0, 12);
        const headers: Record<string, string> = {
          ...corsHeaders,
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': CATALOG_EDGE_CACHE_CONTROL,
          ETag: etag,
          'X-Catalog-Source': 'd1',
          'X-Catalog-Version': version,
          ...(d1Data.generatedAt ? { 'X-Catalog-Generated-At': d1Data.generatedAt } : {}),
        };
        if (isEtagMatch(clientEtag, etag)) {
          return new Response(null, { status: 304, headers });
        }
        const response = new Response(
          JSON.stringify({
            success: true,
            source: 'd1',
            settings: d1Data.settings,
            versions: d1Data.versions,
          }),
          { status: 200, headers }
        );
        if (edgeCache && hasValidPublicSettingsPayload({ settings: d1Data.settings })) {
          const cacheKey = buildEdgeCacheKey(
            `https://cache.bexobd.online/catalog/${encodeURIComponent(version)}/public-settings-v2`
          );
          const putPromise = edgeCache.put(cacheKey, response.clone()).catch(() => {});
          if (ctx && typeof ctx.waitUntil === 'function') {
            ctx.waitUntil(putPromise);
          }
        }
        return response;
      }
    } catch (d1Err) {
      console.warn('D1 public-settings read failed, falling back to snapshot:', d1Err);
    }
  }

  const { snapshot, source } = await loadCatalogSnapshotForPublicRead(env);
  if (!snapshot || source === 'none') {
    return makeUnavailable503Response(corsHeaders, 'Public settings');
  }

  const etag = `"${snapshot.hash}-settings"`;
  const headers = buildPublicSnapshotHeaders(corsHeaders, etag, snapshot, source);
  if (isEtagMatch(clientEtag, etag)) {
    return new Response(null, { status: 304, headers });
  }

  const response = new Response(
    JSON.stringify({
      success: true,
      source,
      settings: snapshot.public_settings,
      versions: snapshot.versions,
    }),
    { status: 200, headers }
  );

  if (
    edgeCache &&
    source === 'edge-snapshot' &&
    hasValidPublicSettingsPayload({ settings: snapshot.public_settings })
  ) {
    const cacheKey = buildEdgeCacheKey(
      `https://cache.bexobd.online/catalog/${encodeURIComponent(snapshot.version)}/public-settings-v2`
    );
    const putPromise = edgeCache.put(cacheKey, response.clone()).catch(() => {});
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(putPromise);
    }
  }

  return response;
}

/**
 * GET /api/catalog/products
 * Edge-Cached JSON snapshot with stale-while-revalidate + stale-if-error semantics.
 * ZERO per-request D1 queries and ZERO per-request Supabase calls on hit, miss, stale, or error.
 * Public responses NEVER contain reseller_price or cost_price.
 */
export async function handleCatalogProductsList(
  request: Request,
  url: URL,
  env: CatalogMediaEnv,
  _supabaseConfig: SupabaseRuntimeConfig,
  corsHeaders: Record<string, string>,
  ctx?: ExecutionContextLike
): Promise<Response> {
  const edgeCache = getCatalogEdgeCache();
  const clientEtag = request.headers.get('if-none-match');
  const versionHint = await resolveSnapshotVersionHint(env);

  if (edgeCache && versionHint) {
    try {
      const cacheKey = buildEdgeCacheKey(buildCanonicalProductsCacheUrl(url, versionHint));
      const cached = await edgeCache.match(cacheKey);
      if (cached) {
        const cachedEtag = cached.headers.get('etag');
        if (isEtagMatch(clientEtag, cachedEtag)) {
          return new Response(null, {
            status: 304,
            headers: {
              ...corsHeaders,
              ETag: cachedEtag || '',
              'Cache-Control': CATALOG_EDGE_CACHE_CONTROL,
              'X-Catalog-Source': 'edge-cache',
              'X-Catalog-Version': versionHint,
            },
          });
        }
        const respHeaders = new Headers(cached.headers);
        Object.entries(corsHeaders).forEach(([k, v]) => respHeaders.set(k, v));
        respHeaders.set('X-Catalog-Source', 'edge-cache');
        return new Response(cached.body, {
          status: cached.status,
          headers: respHeaders,
        });
      }
    } catch {
      // fall through to single snapshot read
    }
  }

  const { snapshot, source } = await loadCatalogSnapshotForPublicRead(env);
  if (!snapshot || source === 'none') {
    return makeUnavailable503Response(corsHeaders, 'Catalog');
  }

  const { items, totalCount, offset, nextCursor, hasMore } = filterAndPaginateSnapshotProducts(snapshot, url);
  const etag = `"${snapshot.hash}-${totalCount}-${offset}-${items.length}"`;
  const headers = buildPublicSnapshotHeaders(corsHeaders, etag, snapshot, source);

  if (isEtagMatch(clientEtag, etag)) {
    return new Response(null, { status: 304, headers });
  }

  const response = new Response(
    JSON.stringify({
      success: true,
      source,
      count: items.length,
      totalCount,
      hasMore,
      nextCursor,
      products: items,
    }),
    { status: 200, headers }
  );

  if (edgeCache && source === 'edge-snapshot') {
    const cacheKey = buildEdgeCacheKey(buildCanonicalProductsCacheUrl(url, snapshot.version));
    const putPromise = edgeCache.put(cacheKey, response.clone()).catch(() => {});
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(putPromise);
    }
  }

  return response;
}

function buildCanonicalPostsCacheUrl(url: URL, version: string): string {
  const sp = new URLSearchParams();
  const allowedKeys = [
    'limit',
    'page',
    'offset',
    'cursor',
    'main_category_id',
    'subcategory_id',
    'subcategory_slug',
    'category_id',
    'filter',
    'search',
    'active_only',
  ];
  for (const k of allowedKeys) {
    const val = url.searchParams.get(k);
    if (val !== null && val !== '') {
      sp.set(k, val);
    }
  }
  const subAlias = url.searchParams.get('subcategoryId');
  if (!sp.has('subcategory_id') && subAlias) sp.set('subcategory_id', subAlias);
  const subSlugAlias = url.searchParams.get('subcategorySlug');
  if (!sp.has('subcategory_slug') && subSlugAlias) sp.set('subcategory_slug', subSlugAlias);
  const mainAlias = url.searchParams.get('mainCategoryId');
  if (!sp.has('main_category_id') && mainAlias) sp.set('main_category_id', mainAlias);
  const qs = sp.toString();
  return `https://cache.bexobd.online/catalog/${encodeURIComponent(version)}/posts${qs ? `?${qs}` : ''}`;
}

function slugMatchesPostSegment(rawSlug: unknown, rawNeedle: string): boolean {
  const slug = String(rawSlug || '').trim().toLowerCase();
  const needle = rawNeedle.trim().toLowerCase();
  if (!slug || !needle) return false;
  if (slug === needle) return true;
  if (slug.startsWith(`${needle}--`)) return true;
  if (slug.includes(`--${needle}--`)) return true;
  if (slug.endsWith(`--${needle}`)) return true;
  if (slug.includes(`__cat__${needle}--`)) return true;
  if (slug.endsWith(`__cat__${needle}`)) return true;
  return false;
}

/**
 * Filters full D1 product payloads (WITH `gallery` & `description`), groups them
 * deterministically into logical posts, and paginates AFTER grouping so no group
 * is ever split across pages or duplicated.
 */
export function filterAndGroupCatalogPosts(
  rawProducts: Array<Record<string, any>>,
  categories: Array<Record<string, any>>,
  subcategories: Array<Record<string, any>>,
  url: URL,
  supabaseConfig: SupabaseRuntimeConfig
): {
  posts: GroupedPostRecord<Record<string, any>>[];
  totalCount: number;
  limit: number;
  offset: number;
  page: number;
  nextCursor: string | null;
  hasMore: boolean;
} {
  const sp = url.searchParams;
  const limit = Math.max(1, Math.min(60, parseInt(sp.get('limit') || '20', 10) || 20));
  const rawPage = parseInt(sp.get('page') || '', 10);
  const rawOffset = parseInt(sp.get('offset') || '', 10);
  const offset =
    Number.isFinite(rawOffset) && rawOffset >= 0
      ? rawOffset
      : Number.isFinite(rawPage) && rawPage >= 1
        ? (rawPage - 1) * limit
        : 0;
  const cursor = sp.get('cursor');

  const filter = (sp.get('filter') || 'new').trim().toLowerCase();
  const activeOnly = sp.get('active_only') !== 'false';
  const mainCategoryId = (sp.get('main_category_id') || sp.get('mainCategoryId') || '').trim();
  const subcategoryId = (sp.get('subcategory_id') || sp.get('subcategoryId') || '').trim();
  const subcategorySlug = (sp.get('subcategory_slug') || sp.get('subcategorySlug') || '').trim();
  const categoryId = (sp.get('category_id') || '').trim();
  const search = (sp.get('search') || '').trim().toLowerCase();

  let filtered = rawProducts.filter((p) => {
    if (!p || !p.id) return false;
    if (p.slug === 'freelance_service') return false;
    if (activeOnly && p.is_active === false) return false;
    return true;
  });

  if (filter === 'new') {
    const newPostGroupKeys = new Set<string>();
    for (const p of filtered) {
      if (p.is_new === true || p.is_new_post === true) {
        const gKey = String(p.post_group_key ?? p.post_batch_key ?? '').trim();
        if (gKey) newPostGroupKeys.add(gKey);
      }
    }
    filtered = filtered.filter((p) => {
      if (p.is_new === true || p.is_new_post === true) return true;
      const gKey = String(p.post_group_key ?? p.post_batch_key ?? '').trim();
      return Boolean(gKey && newPostGroupKeys.has(gKey));
    });
  } else if (filter === 'boosting') {
    filtered = filtered.filter((p) => p.is_boosting === true);
  } else if (filter === 'top_selling' || filter === 'top-selling') {
    filtered = filtered.filter((p) => p.is_top_selling === true);
  }

  const hasExplicitSubScope = Boolean(
    (subcategoryId && subcategoryId !== 'all') || (subcategorySlug && subcategorySlug !== 'all')
  );

  const targetSubAliases = (sp.get('subcategory_aliases') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const explicitCatIds = (sp.get('category_ids') || '')
    ? (sp.get('category_ids') || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 60)
    : categoryId && categoryId !== 'all'
    ? [categoryId]
    : [];

  if (hasExplicitSubScope) {
    // STRICT EXCLUSIVE SUBCATEGORY SCOPE: never OR with or fall back to parent category!
    const scopeRes = resolveStrictSubcategoryScope({
      categories: categories || [],
      subcategories: subcategories || [],
      mainCategoryId,
      subcategoryId,
      subcategorySlug,
      subcategoryAliases: targetSubAliases,
      explicitCategoryIds: explicitCatIds,
    });

    if (scopeRes.shouldReturnEmpty) {
      filtered = [];
    } else {
      const mainLower =
        mainCategoryId && mainCategoryId !== 'all' ? mainCategoryId.toLowerCase() : '';
      const subNeedlesList = scopeRes.resolvedFromMetadata
        ? scopeRes.resolvedSlugNeedles
        : scopeRes.targetSubValues;
      filtered = filtered.filter((p) => {
        const pCat = p.category_id ? String(p.category_id).trim() : '';
        if (
          pCat &&
          (scopeRes.matchedSubUuidSet.has(pCat) ||
            scopeRes.matchedSubUuidLowerSet.has(pCat.toLowerCase()))
        ) {
          return true;
        }
        const pSubId = String(p.subcategory_id || p.subcategoryId || '').trim().toLowerCase();
        if (
          pSubId &&
          (scopeRes.matchedSubUuidLowerSet.has(pSubId) ||
            (scopeRes.resolvedFromMetadata && scopeRes.targetSubValues.includes(pSubId)))
        ) {
          return true;
        }
        if (
          scopeRes.resolvedFromMetadata &&
          subNeedlesList.some((sn) => {
            if (!slugMatchesPostSegment(p.slug, sn)) return false;
            if (!mainLower || sn.includes('--')) return true;
            return Array.from(scopeRes.mainAliasesLower).some((ma) =>
              slugMatchesPostSegment(p.slug, ma)
            );
          })
        ) {
          return true;
        }
        return false;
      });
    }
  } else if (mainCategoryId && mainCategoryId !== 'all') {
    const mainLower = mainCategoryId.toLowerCase();
    const allowedCatIds = new Set<string>(explicitCatIds);
    const mainAliasesLower = new Set<string>([mainLower]);
    for (const c of categories || []) {
      const cId = String(c?.id || '').trim();
      const cSlugLower = String(c?.slug || '').trim().toLowerCase();
      if (cId.toLowerCase() === mainLower || cSlugLower === mainLower) {
        if (cId) {
          allowedCatIds.add(cId);
          mainAliasesLower.add(cId.toLowerCase());
        }
        if (cSlugLower) mainAliasesLower.add(cSlugLower);
      }
    }
    for (const c of categories || []) {
      const cId = String(c?.id || '').trim();
      const parsed = parseCompositeCategorySlug(c?.slug);
      if (cId && parsed.isComposite && mainAliasesLower.has(parsed.parentPart)) {
        allowedCatIds.add(cId);
      }
    }
    for (const s of subcategories || []) {
      const sId = getSubcategoryRowId(s);
      const sSlugLower = String(s?.slug || '').trim().toLowerCase();
      const sParent = getSubcategoryRowParent(s);
      if (
        mainAliasesLower.has(sParent) ||
        (sParent && allowedCatIds.has(sParent)) ||
        (sSlugLower && Array.from(mainAliasesLower).some((ma) => sSlugLower.startsWith(`${ma}--`)))
      ) {
        if (sId) allowedCatIds.add(sId);
      }
    }
    filtered = filtered.filter((p) => {
      if (p.category_id && allowedCatIds.has(String(p.category_id))) return true;
      const pMain = String(p.main_category_id || p.categoryId || '').trim().toLowerCase();
      if (pMain && mainAliasesLower.has(pMain)) return true;
      if (Array.from(mainAliasesLower).some((ma) => slugMatchesPostSegment(p.slug, ma))) return true;
      return false;
    });
  } else if (categoryId && categoryId !== 'all') {
    filtered = filtered.filter((p) => String(p.category_id || '') === categoryId);
  }

  if (search) {
    const scored: Array<{ item: Record<string, any>; tier: number; score: number }> = [];
    for (const p of filtered) {
      const rank = computeProductSearchRank(p, search);
      if (rank.matched) {
        scored.push({ item: p, tier: rank.tier, score: rank.score });
      }
    }
    scored.sort((a, b) => {
      if (a.tier !== b.tier) return a.tier - b.tier;
      if (b.score !== a.score) return b.score - a.score;
      return compareProductSearchTieBreaker(a.item, b.item);
    });
    filtered = scored.map((entry) => entry.item);
  } else {
    // Deterministic newest-first ordering for post feed
    filtered = [...filtered].sort((a, b) => {
      const tA = parseEpochMs(a.created_at);
      const tB = parseEpochMs(b.created_at);
      if (tB !== tA) return tB - tA;
      const sA = Number(a.sort_order) || 0;
      const sB = Number(b.sort_order) || 0;
      if (sB !== sA) return sB - sA;
      return String(a.id || '').localeCompare(String(b.id || ''));
    });
  }

  // Strict public sanitization keeping full original `gallery` & `description`
  const sanitized = filtered.map((row) =>
    stripResellerPricingForGuest(sanitizeProductForCaller(row, false, supabaseConfig))
  );

  // Group BEFORE paginating so groups are never split or duplicated across pages
  const grouped = groupProductsIntoPosts(sanitized);
  return paginateGroupedPosts(grouped, { limit, offset, cursor });
}

/**
 * GET /api/catalog/posts
 * Dedicated public grouped-posts endpoint backed by D1 `products` table so
 * `gallery` and `description` are NEVER stripped (unlike the slim-v1 list snapshot).
 * Edge-cached by canonical query URL + snapshot version hint.
 */
export async function handleCatalogPostsList(
  request: Request,
  url: URL,
  env: CatalogMediaEnv,
  supabaseConfig: SupabaseRuntimeConfig,
  corsHeaders: Record<string, string>,
  ctx?: ExecutionContextLike
): Promise<Response> {
  const edgeCache = getCatalogEdgeCache();
  const forceRefresh = url.searchParams.get('refresh') === '1';
  const versionHint = (await resolveSnapshotVersionHint(env)) || 'v1';

  if (edgeCache && !forceRefresh) {
    try {
      const cacheKey = buildEdgeCacheKey(buildCanonicalPostsCacheUrl(url, versionHint));
      const cached = await edgeCache.match(cacheKey);
      if (cached) {
        const respHeaders = new Headers(cached.headers);
        Object.entries(corsHeaders).forEach(([k, v]) => respHeaders.set(k, v));
        respHeaders.set('X-Catalog-Source', 'edge-cache-posts');
        return new Response(cached.body, {
          status: cached.status,
          headers: respHeaders,
        });
      }
    } catch {
      // fall through to D1 read
    }
  }

  const db = env.CATALOG_DB;
  if (!db) {
    return makeUnavailable503Response(corsHeaders, 'Posts');
  }

  try {
    const [pRows, cRows] = await Promise.all([
      db
        .prepare(
          `SELECT payload FROM products WHERE is_active = 1 AND (slug IS NULL OR slug != 'freelance_service') ORDER BY sort_order DESC, id ASC`
        )
        .all<{ payload: string }>(),
      db
        .prepare(`SELECT kind, payload FROM categories WHERE is_active = 1 ORDER BY sort_order ASC`)
        .all<{ kind: string; payload: string }>(),
    ]);

    const rawProducts: Record<string, any>[] = [];
    for (const r of pRows.results || []) {
      const parsed = safeJsonParseObject(r.payload);
      if (parsed && parsed.id) {
        rawProducts.push(parsed);
      }
    }

    const categories: Record<string, any>[] = [];
    const subcategories: Record<string, any>[] = [];
    for (const r of cRows.results || []) {
      const parsed = safeJsonParseObject(r.payload);
      if (!parsed) continue;
      if (r.kind === 'subcategory') {
        subcategories.push(sanitizeCategoryForPublic(parsed, supabaseConfig));
      } else {
        categories.push(sanitizeCategoryForPublic(parsed, supabaseConfig));
      }
    }

    const result = filterAndGroupCatalogPosts(
      rawProducts,
      categories,
      subcategories,
      url,
      supabaseConfig
    );

    const response = new Response(
      JSON.stringify({
        success: true,
        source: 'd1-posts',
        count: result.posts.length,
        totalCount: result.totalCount,
        page: result.page,
        limit: result.limit,
        offset: result.offset,
        nextCursor: result.nextCursor,
        hasMore: result.hasMore,
        posts: result.posts,
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=30, s-maxage=120, stale-while-revalidate=300',
          'X-Catalog-Source': 'd1-posts',
          'X-Catalog-Version': versionHint,
          ...corsHeaders,
        },
      }
    );

    if (edgeCache && !forceRefresh) {
      const cacheKey = buildEdgeCacheKey(buildCanonicalPostsCacheUrl(url, versionHint));
      const putPromise = edgeCache.put(cacheKey, response.clone()).catch(() => {});
      if (ctx && typeof ctx.waitUntil === 'function') {
        ctx.waitUntil(putPromise);
      }
    }

    return response;
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        error: String(err?.message || 'Failed to load catalog posts').slice(0, 200),
      }),
      {
        status: 500,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          ...corsHeaders,
        },
      }
    );
  }
}

export type ProductLookupOutcome =
  | { status: 'found'; product: Record<string, any> }
  | { status: 'ambiguous' }
  | { status: 'not_found' };

/**
 * Targeted O(log N) D1 lookup that distinguishes `not_found` from `ambiguous` 8-hex prefix collisions.
 * Never returns an arbitrary first row when multiple active products share an 8-hex UUID prefix.
 */
export async function lookupProductDetailOutcomeFromD1(
  db: D1DatabaseLike,
  rawKey: string,
  supabaseConfig: SupabaseRuntimeConfig
): Promise<ProductLookupOutcome> {
  const key = rawKey.trim();
  if (!key) return { status: 'not_found' };
  const keyLower = key.toLowerCase();
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key);
  const shortMatch = !isUuid ? key.match(/(?:^|-)([0-9a-f]{8})$/i) : null;
  const shortPrefix = shortMatch ? shortMatch[1].toLowerCase() : null;

  const parseActivePayload = (row: { payload?: string } | null | undefined): Record<string, any> | null => {
    if (!row?.payload) return null;
    const parsed = safeJsonParseObject(row.payload);
    if (!parsed || parsed.is_active === false || parsed.slug === 'freelance_service') return null;
    return stripResellerPricingForGuest(sanitizeProductForCaller(parsed, false, supabaseConfig));
  };

  // 1. Exact UUID primary key seek (1 row read)
  if (isUuid) {
    const row = await db
      .prepare(`SELECT payload FROM products WHERE id = ?1 AND is_active = 1 LIMIT 1`)
      .bind(keyLower)
      .first<{ payload: string }>();
    const parsed = parseActivePayload(row);
    return parsed ? { status: 'found', product: parsed } : { status: 'not_found' };
  }

  // 2. Exact 8-hex prefix PK range seek — refuse arbitrary first row on collision
  if (shortPrefix) {
    const minId = `${shortPrefix}-0000-0000-0000-000000000000`;
    const maxId = `${shortPrefix}-ffff-ffff-ffff-ffffffffffff`;
    const rangeRes = await db
      .prepare(
        `SELECT id, slug, payload FROM products WHERE id >= ?1 AND id <= ?2 AND is_active = 1 LIMIT 5`
      )
      .bind(minId, maxId)
      .all<{ id: string; slug: string | null; payload: string }>();
    const candidates = rangeRes.results || [];
    if (candidates.length === 1) {
      const parsed = parseActivePayload(candidates[0]);
      if (parsed) return { status: 'found', product: parsed };
    } else if (candidates.length > 1) {
      const exactSlugMatches = candidates.filter((c) => c.slug && c.slug === key);
      if (exactSlugMatches.length === 1) {
        const parsed = parseActivePayload(exactSlugMatches[0]);
        if (parsed) return { status: 'found', product: parsed };
      }
      return { status: 'ambiguous' };
    }
  }

  // 3. Indexed slug lookup (idx_products_lookup_slug_p5)
  const slugRow = await db
    .prepare(
      `SELECT payload FROM products WHERE slug = ?1 AND is_active = 1 AND (slug IS NULL OR slug != 'freelance_service') LIMIT 1`
    )
    .bind(key)
    .first<{ payload: string }>();
  const slugParsed = parseActivePayload(slugRow);
  if (slugParsed) return { status: 'found', product: slugParsed };

  // 3b. Indexed fallback for legacy `__cat__` or `main--sub--stem` slug formats (no full scan)
  const legacyCandidates: string[] = [];
  if (key.includes('__cat__')) {
    const baseStem = key.split('__cat__')[0]?.trim();
    if (baseStem && baseStem !== key) legacyCandidates.push(baseStem);
  }
  if (key.includes('--')) {
    const parts = key.split('--').map((p) => p.trim()).filter(Boolean);
    const tail = parts[parts.length - 1];
    if (tail && tail !== key && !legacyCandidates.includes(tail)) {
      legacyCandidates.push(tail);
    }
  }
  for (const candidate of legacyCandidates) {
    const altSlugRow = await db
      .prepare(
        `SELECT payload FROM products WHERE slug = ?1 AND is_active = 1 AND (slug IS NULL OR slug != 'freelance_service') LIMIT 1`
      )
      .bind(candidate)
      .first<{ payload: string }>();
    const altParsed = parseActivePayload(altSlugRow);
    if (altParsed) return { status: 'found', product: altParsed };
  }

  // 4. Indexed case-insensitive SKU/code lookup (idx_products_lookup_code_p5)
  try {
    const codeRow = await db
      .prepare(
        `SELECT payload FROM products WHERE code_lower = ?1 AND is_active = 1 AND (slug IS NULL OR slug != 'freelance_service') LIMIT 1`
      )
      .bind(keyLower)
      .first<{ payload: string }>();
    const codeParsed = parseActivePayload(codeRow);
    if (codeParsed) return { status: 'found', product: codeParsed };
  } catch {
    // Graceful skip if code_lower column is awaiting migration
  }

  // 5. Fallback for renamed slugs: extract trailing SKU segment (e.g. `old-name-7333`) and check indexed `code_lower`,
  //    or match `previous_slugs` JSON array on matching candidates.
  const trailingToken = keyLower.match(/-([a-z0-9]{2,24})$/)?.[1];
  if (trailingToken) {
    try {
      const altCodeRow = await db
        .prepare(
          `SELECT payload FROM products WHERE code_lower = ?1 AND is_active = 1 AND (slug IS NULL OR slug != 'freelance_service') LIMIT 1`
        )
        .bind(trailingToken)
        .first<{ payload: string }>();
      const altParsed = parseActivePayload(altCodeRow);
      if (altParsed) {
        const prevSlugs = Array.isArray(altParsed.previous_slugs) ? altParsed.previous_slugs : [];
        if (prevSlugs.includes(key) || prevSlugs.includes(keyLower) || String(altParsed.code || '').toLowerCase() === trailingToken) {
          return { status: 'found', product: altParsed };
        }
      }
    } catch {
      // ignore if code_lower absent
    }
  }

  return { status: 'not_found' };
}

/**
 * Targeted O(log N) D1 lookup for single product detail & media routes.
 * Uses Primary Key (`id`), PK prefix range (`id >= ... AND id <= ...`), or indexed `slug` / `code_lower`.
 * Never loads or scans the full snapshot array, runs full-table SQL scans, or resolves prefix collisions arbitrarily.
 */
export async function lookupProductDetailFromD1(
  db: D1DatabaseLike,
  rawKey: string,
  supabaseConfig: SupabaseRuntimeConfig
): Promise<Record<string, any> | null> {
  const outcome = await lookupProductDetailOutcomeFromD1(db, rawKey, supabaseConfig);
  return outcome.status === 'found' ? outcome.product : null;
}

function escapeSqlLikePattern(raw: string): string {
  return raw.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

function parseWorkerBatchGallery(rawGallery: unknown): string[] {
  if (!rawGallery) return [];
  const out: string[] = [];
  const pushClean = (val: unknown) => {
    if (typeof val !== 'string') return;
    const trimmed = val.trim();
    if (trimmed && !out.includes(trimmed)) out.push(trimmed);
  };
  if (Array.isArray(rawGallery)) {
    for (const item of rawGallery) {
      if (typeof item === 'string') pushClean(item);
      else if (item && typeof item === 'object' && 'url' in item) {
        pushClean((item as { url?: unknown }).url);
      }
    }
    return out;
  }
  if (typeof rawGallery === 'string') {
    const trimmed = rawGallery.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            pushClean(typeof item === 'string' ? item : (item as { url?: unknown })?.url);
          }
          return out;
        }
      } catch {
        // Fall through to delimiter parsing
      }
    }
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      const inner = trimmed.slice(1, -1).trim();
      if (!inner) return [];
      const tokens = inner.match(/"(?:[^"\\]|\\.)*"|[^,]+/g) || [];
      for (const token of tokens) {
        const unquoted = token
          .trim()
          .replace(/^"|"$/g, '')
          .replace(/\\"/g, '"')
          .replace(/\\\\/g, '\\');
        pushClean(unquoted);
      }
      return out;
    }
    if (/[\r\n]/.test(trimmed) || /,\s*(?:https?:\/\/|\/|data:|blob:)/i.test(trimmed)) {
      for (const part of trimmed.split(/[\r\n]+|,(?=\s*(?:https?:\/\/|\/|data:|blob:))/i)) {
        pushClean(part);
      }
      return out;
    }
    pushClean(trimmed);
  }
  return out;
}

function normalizeWorkerBatchCode(rawCode: unknown): string {
  if (typeof rawCode !== 'string' && typeof rawCode !== 'number') return '';
  const bnToEn = String(rawCode).replace(/[০-৯]/g, (ch) => String(ch.charCodeAt(0) - 0x09e6));
  return bnToEn
    .replace(/^(?:sku\s*:\s*|#)+/i, '')
    .trim()
    .toLowerCase();
}

/**
 * Unwraps `/api/media/*`, `/cdn/images/*`, and `wsrv.nl` wrappers into a canonical
 * comparison key so raw D1 URLs and rewritten public URLs match accurately.
 */
function normalizeWorkerBatchImageKey(
  rawUrl: unknown,
  supabaseConfig?: SupabaseRuntimeConfig
): string {
  if (typeof rawUrl !== 'string') return '';
  let current = unwrapLegacyProxyMediaUrl(rawUrl).trim();
  if (!current) return '';
  if (current.startsWith('//')) current = `https:${current}`;

  // Canonicalize Supabase storage or /api/media/product/sb/:bucket/:objectPath into `bucket/objectPath`
  const proxySbMatch = current.match(
    /^(?:https?:\/\/(?:www\.)?bexobd\.online)?\/(?:cdn\/images|api\/media\/(?:banner|category|product\/sb))\/([^/?#]+)\/([^?#]+)/i
  );
  if (proxySbMatch) {
    const bucket = proxySbMatch[1].trim().toLowerCase();
    const obj = proxySbMatch[2].trim().replace('_thumb.webp', '.webp').toLowerCase();
    return `${bucket}/${obj}`;
  }

  const sbParts = parseSupabaseStoragePartsFromUrl(current, supabaseConfig);
  if (sbParts) {
    const obj = sbParts.objectPath.trim().replace('_thumb.webp', '.webp').toLowerCase();
    return `${sbParts.bucket.trim().toLowerCase()}/${obj}`;
  }

  let out = current;
  if (out.includes('_thumb.webp')) {
    out = out.replace('_thumb.webp', '.webp');
  }
  if ((out.includes('bexobd.com') || out.includes('shopbasebd.com')) && out.includes('/products/') && out.includes('_S_')) {
    out = out.replace('_S_', '_L_').replace(/\.(jpg|png)$/i, '.jpeg');
  }
  try {
    const parsed = new URL(out, 'https://bexobd.online');
    const basePath = parsed.pathname.replace('/render/image/public/', '/object/public/');
    const idParam = parsed.searchParams.get('id');
    const hostPart = /^https?:\/\//i.test(out) ? parsed.hostname.toLowerCase() : '';
    return `${hostPart}${basePath}${idParam ? `?id=${idParam}` : ''}`.toLowerCase();
  } catch {
    return out.split('?')[0].toLowerCase();
  }
}

/**
 * Extracts raw, un-rewritten substring needles safe for SQL `LIKE` against raw D1
 * `products.payload.gallery` JSON (never searches for `/api/media/product/...`).
 */
function extractWorkerRawMediaNeedles(
  rawUrl: unknown,
  supabaseConfig?: SupabaseRuntimeConfig
): string[] {
  if (typeof rawUrl !== 'string') return [];
  let current = unwrapLegacyProxyMediaUrl(rawUrl).trim();
  if (!current || current.startsWith('data:') || current.startsWith('blob:')) return [];
  if (current.startsWith('//')) current = `https:${current}`;

  const needles: string[] = [];
  const pushNeedle = (val: string) => {
    const clean = val.trim();
    if (clean.length >= 10 && !needles.includes(clean)) {
      needles.push(clean);
    }
  };

  // 1. Supabase storage / proxy path -> `bucket/objectPath`
  const proxySbMatch = current.match(
    /^(?:https?:\/\/(?:www\.)?bexobd\.online)?\/(?:cdn\/images|api\/media\/(?:banner|category|product\/sb))\/([^/?#]+)\/([^?#]+)/i
  );
  if (proxySbMatch) {
    const bucket = proxySbMatch[1].trim();
    const obj = proxySbMatch[2].trim();
    if (bucket && obj && !obj.includes('..')) {
      pushNeedle(`${bucket}/${obj}`);
      const baseName = obj.split('/').pop() || '';
      if (baseName.length >= 14 && !/^(?:image|photo|product|cover)\.[a-z0-9]+$/i.test(baseName)) {
        pushNeedle(baseName);
      }
      return needles;
    }
  }

  const sbParts = parseSupabaseStoragePartsFromUrl(current, supabaseConfig);
  if (sbParts) {
    pushNeedle(`${sbParts.bucket}/${sbParts.objectPath}`);
    const baseName = sbParts.objectPath.split('/').pop() || '';
    if (baseName.length >= 14 && !/^(?:image|photo|product|cover)\.[a-z0-9]+$/i.test(baseName)) {
      pushNeedle(baseName);
    }
    return needles;
  }

  // 2. External CDN or relative asset URL -> pathname (scheme-agnostic) + unique filename
  try {
    const parsed = new URL(current, 'https://bexobd.online');
    const pathPart = parsed.pathname.replace(/^\/+/, '');
    if (pathPart && !pathPart.startsWith('api/media/')) {
      if (pathPart.length >= 12) {
        pushNeedle(pathPart);
      }
      const baseName = pathPart.split('/').pop() || '';
      if (baseName.length >= 14 && !/^(?:image|photo|product|cover)\.[a-z0-9]+$/i.test(baseName)) {
        pushNeedle(baseName);
      }
    }
  } catch {
    if (!current.startsWith('/api/media/') && current.length >= 12) {
      pushNeedle(current.split('?')[0]);
    }
  }

  return needles;
}

function normalizeWorkerGalleryKey(
  rawGallery: unknown,
  supabaseConfig?: SupabaseRuntimeConfig
): string {
  const unique = Array.from(
    new Set(
      parseWorkerBatchGallery(rawGallery)
        .map((g) => normalizeWorkerBatchImageKey(g, supabaseConfig))
        .filter(Boolean)
    )
  );
  if (unique.length <= 1) return '';
  return unique.sort().join('|');
}

function isSameWorkerBatch(
  base: Record<string, any>,
  candidate: Record<string, any>,
  supabaseConfig?: SupabaseRuntimeConfig
): boolean {
  if (!candidate?.id || String(candidate.id) === String(base.id)) return false;

  const baseGroupKey = String(base.post_group_key ?? base.post_batch_key ?? '').trim();
  const candGroupKey = String(candidate.post_group_key ?? candidate.post_batch_key ?? '').trim();
  if (baseGroupKey && candGroupKey && baseGroupKey === candGroupKey) return true;

  const baseCode = normalizeWorkerBatchCode(base.code);
  const candCode = normalizeWorkerBatchCode(candidate.code);
  if (baseCode && candCode && baseCode === candCode) return true;

  const baseGalleryKey = normalizeWorkerGalleryKey(base.gallery, supabaseConfig);
  const candGalleryKey = normalizeWorkerGalleryKey(candidate.gallery, supabaseConfig);
  if (baseGalleryKey && candGalleryKey && baseGalleryKey === candGalleryKey) return true;

  const baseImg = normalizeWorkerBatchImageKey(base.image_url, supabaseConfig);
  const candImg = normalizeWorkerBatchImageKey(candidate.image_url, supabaseConfig);
  const baseGallerySet = new Set(
    parseWorkerBatchGallery(base.gallery)
      .map((g) => normalizeWorkerBatchImageKey(g, supabaseConfig))
      .filter(Boolean)
  );
  const candGallerySet = new Set(
    parseWorkerBatchGallery(candidate.gallery)
      .map((g) => normalizeWorkerBatchImageKey(g, supabaseConfig))
      .filter(Boolean)
  );
  if (
    baseGallerySet.size > 1 &&
    candGallerySet.size > 1 &&
    baseImg &&
    candImg &&
    baseGallerySet.has(candImg) &&
    candGallerySet.has(baseImg)
  ) {
    return true;
  }

  return false;
}

/**
 * Looks up public sibling SKU rows in the exact same uploaded batch from D1
 * (matching `post_group_key`, exact `code`, exact shared multi-photo `gallery`,
 * or bidirectional gallery membership). Uses unwrapped raw media path needles so
 * rewritten `/api/media/product/...` URLs always match raw D1 `payload.gallery`.
 * NEVER includes `reseller_price` or `cost_price`.
 */
async function lookupBatchSiblingsFromD1(
  db: D1DatabaseLike,
  baseProduct: Record<string, any>,
  supabaseConfig: SupabaseRuntimeConfig
): Promise<Array<Record<string, any>>> {
  const baseId = String(baseProduct?.id || '').trim();
  if (!baseId) return [];

  const postGroupKey = String(baseProduct.post_group_key ?? baseProduct.post_batch_key ?? '').trim();
  const codeLower = normalizeWorkerBatchCode(baseProduct.code);
  const categoryId = baseProduct.category_id ? String(baseProduct.category_id).trim() : '';
  const nameTrimmed = String(baseProduct.name || '').trim();
  const baseImg = String(baseProduct.image_url || '').trim();
  const baseGalleryList = parseWorkerBatchGallery(baseProduct.gallery);

  const seenIds = new Set<string>([baseId]);
  const siblings: Array<Record<string, any>> = [];

  const ingestRows = (rows: Array<{ payload: string }> | undefined) => {
    for (const r of rows || []) {
      const parsed = safeJsonParseObject(r?.payload);
      if (!parsed || !parsed.id || parsed.is_active === false || parsed.slug === 'freelance_service') continue;
      const candId = String(parsed.id);
      if (seenIds.has(candId)) continue;
      const sanitized = stripResellerPricingForGuest(sanitizeProductForCaller(parsed, false, supabaseConfig));
      if (!isSameWorkerBatch(baseProduct, sanitized, supabaseConfig)) continue;
      seenIds.add(candId);
      siblings.push({
        id: sanitized.id,
        name: sanitized.name,
        slug: sanitized.slug,
        code: sanitized.code,
        image_url: sanitized.image_url,
        regular_price: sanitized.regular_price,
        category_id: sanitized.category_id,
        gallery: sanitized.gallery,
        ...(sanitized.post_group_key ? { post_group_key: sanitized.post_group_key } : {}),
        created_at: sanitized.created_at,
        sort_order: sanitized.sort_order,
      });
    }
  };

  if (postGroupKey) {
    try {
      const res = await db
        .prepare(
          `SELECT payload FROM products WHERE is_active = 1 AND (slug IS NULL OR slug != 'freelance_service') AND (json_extract(payload, '$.post_group_key') = ?1 OR json_extract(payload, '$.post_batch_key') = ?1) LIMIT 60`
        )
        .bind(postGroupKey)
        .all<{ payload: string }>();
      ingestRows(res.results);
    } catch {
      // ignore optional JSON lookup error
    }
  }

  if (codeLower) {
    try {
      const res = await db
        .prepare(
          `SELECT payload FROM products WHERE is_active = 1 AND (slug IS NULL OR slug != 'freelance_service') AND code_lower = ?1 LIMIT 24`
        )
        .bind(codeLower)
        .all<{ payload: string }>();
      ingestRows(res.results);
    } catch {
      // ignore if code_lower absent
    }
  }

  if (baseGalleryList.length > 1) {
    // Collect distinct raw, scheme-agnostic needles so rewritten `/api/media/product/...` URLs match raw D1 JSON
    const needleSources = [baseImg, ...baseGalleryList].filter(Boolean);
    const searchNeedles: string[] = [];
    for (const src of needleSources) {
      const extracted = extractWorkerRawMediaNeedles(src, supabaseConfig);
      for (const n of extracted) {
        if (!searchNeedles.includes(n)) searchNeedles.push(n);
      }
      if (searchNeedles.length >= 3) break;
    }

    for (const needle of searchNeedles) {
      if (siblings.length >= Math.max(0, baseGalleryList.length - 1)) break;
      const escapedNeedle = `%${escapeSqlLikePattern(needle)}%`;
      if (categoryId) {
        try {
          const res = await db
            .prepare(
              `SELECT payload FROM products WHERE is_active = 1 AND (slug IS NULL OR slug != 'freelance_service') AND category_id = ?1 AND json_extract(payload, '$.gallery') LIKE ?2 ESCAPE '\\' LIMIT 60`
            )
            .bind(categoryId, escapedNeedle)
            .all<{ payload: string }>();
          ingestRows(res.results);
        } catch {
          // fall through to category-agnostic lookup
        }
      }
      if (siblings.length === 0) {
        try {
          const res = await db
            .prepare(
              `SELECT payload FROM products WHERE is_active = 1 AND (slug IS NULL OR slug != 'freelance_service') AND json_extract(payload, '$.gallery') LIKE ?1 ESCAPE '\\' LIMIT 60`
            )
            .bind(escapedNeedle)
            .all<{ payload: string }>();
          ingestRows(res.results);
        } catch {
          // ignore optional JSON lookup error
        }
      }
      if (siblings.length > 0) break;
    }

    if (siblings.length === 0 && nameTrimmed) {
      try {
        const res = categoryId
          ? await db
              .prepare(
                `SELECT payload FROM products WHERE is_active = 1 AND (slug IS NULL OR slug != 'freelance_service') AND category_id = ?1 AND trim(json_extract(payload, '$.name')) = ?2 ORDER BY sort_order DESC, updated_at DESC LIMIT 120`
              )
              .bind(categoryId, nameTrimmed)
              .all<{ payload: string }>()
          : await db
              .prepare(
                `SELECT payload FROM products WHERE is_active = 1 AND (slug IS NULL OR slug != 'freelance_service') AND trim(json_extract(payload, '$.name')) = ?1 ORDER BY sort_order DESC, updated_at DESC LIMIT 120`
              )
              .bind(nameTrimmed)
              .all<{ payload: string }>();
        ingestRows(res.results);
      } catch {
        // ignore optional JSON lookup error
      }
      if (siblings.length === 0 && categoryId) {
        try {
          const res = await db
            .prepare(
              `SELECT payload FROM products WHERE is_active = 1 AND (slug IS NULL OR slug != 'freelance_service') AND trim(json_extract(payload, '$.name')) = ?1 ORDER BY sort_order DESC, updated_at DESC LIMIT 120`
            )
            .bind(nameTrimmed)
            .all<{ payload: string }>();
          ingestRows(res.results);
        } catch {
          // ignore optional JSON lookup error
        }
      }
    }
  }

  return siblings;
}

/**
 * GET /api/catalog/products/:slugOrId
 * On-demand single-product detail lookup backed by Cloudflare Edge Cache + D1 PK/indexed read.
 * Never loads or linear-scans the slim KV list snapshot when D1 is bound.
 * Public responses NEVER contain reseller_price or cost_price.
 */
export async function handleCatalogProductDetail(
  slugOrId: string,
  request: Request,
  env: CatalogMediaEnv,
  supabaseConfig: SupabaseRuntimeConfig,
  corsHeaders: Record<string, string>,
  ctx?: ExecutionContextLike
): Promise<Response> {
  let key = '';
  try {
    key = decodeURIComponent(slugOrId || '').trim().slice(0, 160);
  } catch {
    return makeJsonResponse({ success: false, error: 'Invalid product identifier' }, 400, corsHeaders);
  }
  if (!key) {
    return makeJsonResponse({ success: false, error: 'Product identifier required' }, 400, corsHeaders);
  }

  const edgeCache = getCatalogEdgeCache();
  const clientEtag = request.headers.get('if-none-match');
  const versionHint = (await resolveSnapshotVersionHint(env)) || 'd1-v1';

  if (edgeCache) {
    try {
      const cacheKey = buildEdgeCacheKey(
        `https://cache.bexobd.online/catalog/${encodeURIComponent(versionHint)}/products/${encodeURIComponent(key)}`
      );
      const cached = await edgeCache.match(cacheKey);
      if (cached) {
        const cachedEtag = cached.headers.get('etag');
        if (isEtagMatch(clientEtag, cachedEtag)) {
          return new Response(null, {
            status: 304,
            headers: {
              ...corsHeaders,
              ETag: cachedEtag || '',
              'Cache-Control': CATALOG_EDGE_CACHE_CONTROL,
              'X-Catalog-Source': 'edge-cache',
              'X-Catalog-Version': versionHint,
            },
          });
        }
        const respHeaders = new Headers(cached.headers);
        Object.entries(corsHeaders).forEach(([k, v]) => respHeaders.set(k, v));
        respHeaders.set('X-Catalog-Source', 'edge-cache');
        return new Response(cached.body, { status: cached.status, headers: respHeaders });
      }
    } catch {
      // fall through
    }
  }

  let publicProduct: Record<string, any> | null = null;
  let ambiguousPrefix = false;
  let source: 'd1' | 'edge-snapshot' | 'stale-cache' = 'd1';
  let snapshotVersion = versionHint;
  let snapshotHash = versionHint;

  if (env.CATALOG_DB) {
    try {
      const outcome = await lookupProductDetailOutcomeFromD1(env.CATALOG_DB, key, supabaseConfig);
      source = 'd1';
      if (outcome.status === 'ambiguous') {
        ambiguousPrefix = true;
      } else if (outcome.status === 'found') {
        publicProduct = outcome.product;
      }
    } catch (d1Err) {
      console.warn('D1 product detail lookup failed:', d1Err);
      return makeUnavailable503Response(corsHeaders, 'Product detail');
    }
  } else {
    // Degraded KV-only fallback strictly when D1 binding is absent
    const kvRes = await loadCatalogSnapshotForPublicRead(env);
    if (!kvRes.snapshot || kvRes.source === 'none') {
      return makeUnavailable503Response(corsHeaders, 'Product detail');
    }
    source = kvRes.source;
    snapshotVersion = kvRes.snapshot.version;
    snapshotHash = kvRes.snapshot.hash;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key);
    const shortMatch = !isUuid ? key.match(/(?:^|-)([0-9a-f]{8})$/i) : null;
    const shortPrefix = shortMatch ? shortMatch[1].toLowerCase() : null;
    const keyLower = key.toLowerCase();
    const prefixMatches: Record<string, any>[] = [];
    for (const p of kvRes.snapshot.products) {
      if (p.id === key || p.slug === key || String(p.code || '').toLowerCase() === keyLower) {
        publicProduct = stripResellerPricingForGuest(p);
        break;
      }
      if (shortPrefix && typeof p.id === 'string' && p.id.toLowerCase().startsWith(shortPrefix)) {
        prefixMatches.push(p);
      }
    }
    if (!publicProduct && prefixMatches.length === 1) {
      publicProduct = stripResellerPricingForGuest(prefixMatches[0]);
    } else if (!publicProduct && prefixMatches.length > 1) {
      ambiguousPrefix = true;
    }
  }

  if (ambiguousPrefix) {
    return makeJsonResponse(
      {
        success: false,
        source,
        error: 'Ambiguous product identifier; use full UUID or exact slug.',
        ambiguous: true,
      },
      409,
      {
        ...corsHeaders,
        'Cache-Control': 'no-store',
        'X-Catalog-Source': source,
        'X-Catalog-Version': snapshotVersion,
      }
    );
  }

  if (!publicProduct) {
    return makeJsonResponse(
      { success: false, source, error: 'Product not found', notFound: true },
      404,
      {
        ...corsHeaders,
        'Cache-Control': CATALOG_EDGE_CACHE_CONTROL,
        'X-Catalog-Source': source,
        'X-Catalog-Version': snapshotVersion,
      }
    );
  }

  let batchSiblings: Array<Record<string, any>> = [];
  if (env.CATALOG_DB && source === 'd1') {
    batchSiblings = await lookupBatchSiblingsFromD1(env.CATALOG_DB, publicProduct, supabaseConfig);
  }

  const siblingsSig = batchSiblings
    .map((s) => `${String(s.id || '')}:${String(s.code || '')}`)
    .sort()
    .join(',');
  const detailHash = computeCanonicalContentHash({
    id: publicProduct.id,
    u: publicProduct.updated_at || '',
    p: publicProduct.regular_price || 0,
    s: siblingsSig,
  });
  const etag = `"${snapshotHash}-${publicProduct.id}-${detailHash.slice(0, 8)}"`;
  const hasPendingGroupSiblings =
    Boolean(String(publicProduct.post_group_key ?? publicProduct.post_batch_key ?? '').trim()) &&
    batchSiblings.length === 0;
  const cacheControl = hasPendingGroupSiblings
    ? 'public, max-age=15, s-maxage=30, stale-while-revalidate=60'
    : CATALOG_EDGE_CACHE_CONTROL;

  const headers: Record<string, string> = {
    ...corsHeaders,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': cacheControl,
    ETag: etag,
    'X-Catalog-Source': source,
    'X-Catalog-Version': snapshotVersion,
  };

  if (isEtagMatch(clientEtag, etag)) {
    return new Response(null, { status: 304, headers });
  }

  const response = new Response(
    JSON.stringify({
      success: true,
      source,
      product: publicProduct,
      ...(batchSiblings.length > 0 ? { batch_siblings: batchSiblings } : {}),
    }),
    {
      status: 200,
      headers,
    }
  );

  if (edgeCache) {
    const cacheKey = buildEdgeCacheKey(
      `https://cache.bexobd.online/catalog/${encodeURIComponent(snapshotVersion)}/products/${encodeURIComponent(key)}`
    );
    const putPromise = edgeCache.put(cacheKey, response.clone()).catch(() => {});
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(putPromise);
    }
  }

  return response;
}

/**
 * GET /api/catalog/categories
 * Reads directly from D1 (no full 25 MB snapshot parse) with edge caching; falls back to snapshot only if D1 is empty/unbound/errored.
 */
export async function handleCatalogCategories(
  env: CatalogMediaEnv,
  supabaseConfig: SupabaseRuntimeConfig,
  corsHeaders: Record<string, string>,
  ctx?: ExecutionContextLike,
  request?: Request
): Promise<Response> {
  const edgeCache = getCatalogEdgeCache();
  const clientEtag = request?.headers.get('if-none-match') || null;
  const versionHint = await resolveSnapshotVersionHint(env);

  if (edgeCache && versionHint) {
    try {
      const cacheKey = buildEdgeCacheKey(
        `https://cache.bexobd.online/catalog/${encodeURIComponent(versionHint)}/categories-v2`
      );
      const cached = await edgeCache.match(cacheKey);
      if (cached) {
        const cachedPayload = (await cached.clone().json().catch(() => null)) as {
          categories?: unknown;
          category_counts?: unknown;
        } | null;
        const hasValidCachedCategories =
          Boolean(cachedPayload) &&
          Array.isArray(cachedPayload?.categories) &&
          cachedPayload.categories.length > 0 &&
          Array.isArray(cachedPayload?.category_counts) &&
          cachedPayload.category_counts.length > 0;
        if (hasValidCachedCategories) {
          const cachedEtag = cached.headers.get('etag');
          if (isEtagMatch(clientEtag, cachedEtag)) {
            return new Response(null, {
              status: 304,
              headers: {
                ...corsHeaders,
                ETag: cachedEtag || '',
                'Cache-Control': CATALOG_EDGE_CACHE_CONTROL,
                'X-Catalog-Source': 'edge-cache',
                'X-Catalog-Version': versionHint,
              },
            });
          }
          const headers = new Headers(cached.headers);
          Object.entries(corsHeaders).forEach(([k, v]) => headers.set(k, v));
          headers.set('X-Catalog-Source', 'edge-cache');
          return new Response(cached.body, { status: cached.status, headers });
        }
      }
    } catch {
      // fall through
    }
  }

  if (env.CATALOG_DB) {
    try {
      const d1Data = await readCategoriesFromD1(env.CATALOG_DB, supabaseConfig);
      if (d1Data) {
        const etagHash = computeCanonicalContentHash({
          categories: d1Data.categories,
          subcategories: d1Data.subcategories,
          category_counts: d1Data.category_counts,
          totalActiveProducts: d1Data.total_active_products,
        });
        const etag = `"${etagHash}-categories"`;
        const version = d1Data.version || etagHash.slice(0, 12);
        const headers: Record<string, string> = {
          ...corsHeaders,
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': CATALOG_EDGE_CACHE_CONTROL,
          ETag: etag,
          'X-Catalog-Source': 'd1',
          'X-Catalog-Version': version,
          ...(d1Data.generatedAt ? { 'X-Catalog-Generated-At': d1Data.generatedAt } : {}),
        };
        if (isEtagMatch(clientEtag, etag)) {
          return new Response(null, { status: 304, headers });
        }
        const response = new Response(
          JSON.stringify({
            success: true,
            source: 'd1',
            categories: d1Data.categories,
            subcategories: d1Data.subcategories,
            category_counts: d1Data.category_counts,
            total_active_products: d1Data.total_active_products,
          }),
          { status: 200, headers }
        );
        if (
          edgeCache &&
          d1Data.categories.length > 0 &&
          d1Data.category_counts.length > 0
        ) {
          const cacheKey = buildEdgeCacheKey(
            `https://cache.bexobd.online/catalog/${encodeURIComponent(version)}/categories-v2`
          );
          const putPromise = edgeCache.put(cacheKey, response.clone()).catch(() => {});
          if (ctx && typeof ctx.waitUntil === 'function') {
            ctx.waitUntil(putPromise);
          }
        }
        return response;
      }
    } catch (d1Err) {
      console.warn('D1 categories read failed, falling back to snapshot:', d1Err);
    }
  }

  const { snapshot, source } = await loadCatalogSnapshotForPublicRead(env);
  if (!snapshot || source === 'none') {
    return makeUnavailable503Response(corsHeaders, 'Categories');
  }

  const etag = `"${snapshot.hash}-categories"`;
  const headers = buildPublicSnapshotHeaders(corsHeaders, etag, snapshot, source);
  if (isEtagMatch(clientEtag, etag)) {
    return new Response(null, { status: 304, headers });
  }

  const response = new Response(
    JSON.stringify({
      success: true,
      source,
      categories: snapshot.categories,
      subcategories: snapshot.subcategories,
      category_counts: snapshot.category_counts,
      total_active_products: snapshot.total_active_products,
    }),
    { status: 200, headers }
  );

  if (
    edgeCache &&
    source === 'edge-snapshot' &&
    snapshot.categories.length > 0 &&
    snapshot.category_counts.length > 0
  ) {
    const cacheKey = buildEdgeCacheKey(
      `https://cache.bexobd.online/catalog/${encodeURIComponent(snapshot.version)}/categories-v2`
    );
    const putPromise = edgeCache.put(cacheKey, response.clone()).catch(() => {});
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(putPromise);
    }
  }

  return response;
}

/**
 * GET /api/catalog/banners
 * Edge-Cached JSON snapshot.
 * ZERO per-request D1 queries and ZERO per-request Supabase calls on hit, miss, stale, or error.
 */
export async function handleCatalogBanners(
  env: CatalogMediaEnv,
  _supabaseConfig: SupabaseRuntimeConfig,
  corsHeaders: Record<string, string>,
  ctx?: ExecutionContextLike,
  request?: Request
): Promise<Response> {
  const edgeCache = getCatalogEdgeCache();
  const reqUrl = request ? new URL(request.url) : null;
  const bypassInternalCache = Boolean(
    reqUrl && (reqUrl.searchParams.has('refresh') || reqUrl.searchParams.get('cache') === 'no')
  );
  const clientEtag = bypassInternalCache ? null : request?.headers.get('if-none-match') || null;
  const versionHint = await resolveSnapshotVersionHint(env);

  if (edgeCache && versionHint && !bypassInternalCache) {
    try {
      const cacheKey = buildEdgeCacheKey(
        `https://cache.bexobd.online/catalog/${encodeURIComponent(versionHint)}/banners`
      );
      const cached = await edgeCache.match(cacheKey);
      if (cached) {
        const cachedEtag = cached.headers.get('etag');
        if (isEtagMatch(clientEtag, cachedEtag)) {
          return new Response(null, {
            status: 304,
            headers: {
              ...corsHeaders,
              ETag: cachedEtag || '',
              'Cache-Control': CATALOG_EDGE_CACHE_CONTROL,
              'X-Catalog-Source': 'edge-cache',
              'X-Catalog-Version': versionHint,
            },
          });
        }
        const headers = new Headers(cached.headers);
        Object.entries(corsHeaders).forEach(([k, v]) => headers.set(k, v));
        headers.set('X-Catalog-Source', 'edge-cache');
        return new Response(cached.body, { status: cached.status, headers });
      }
    } catch {
      // fall through
    }
  }

  const { snapshot, source } = await loadCatalogSnapshotForPublicRead(env);
  if (!snapshot || source === 'none') {
    return makeUnavailable503Response(corsHeaders, 'Banners');
  }

  const etag = `"${snapshot.hash}-banners"`;
  const headers = buildPublicSnapshotHeaders(corsHeaders, etag, snapshot, source);
  if (isEtagMatch(clientEtag, etag)) {
    return new Response(null, { status: 304, headers });
  }

  const response = new Response(JSON.stringify({ success: true, source, banners: snapshot.banners }), {
    status: 200,
    headers,
  });

  if (edgeCache && source === 'edge-snapshot') {
    const cacheKey = buildEdgeCacheKey(
      `https://cache.bexobd.online/catalog/${encodeURIComponent(snapshot.version)}/banners`
    );
    const putPromise = edgeCache.put(cacheKey, response.clone()).catch(() => {});
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(putPromise);
    }
  }

  return response;
}

/**
 * POST /api/catalog/reseller-prices
 * PRIVATE authenticated-only endpoint (Cache-Control: private, no-store).
 * Verifies Bearer JWT strictly against Supabase Auth server-side.
 * Never cached, never included in public snapshots, never blocks public rendering.
 */
export async function handleCatalogResellerPrices(
  request: Request,
  env: CatalogMediaEnv,
  supabaseConfig: SupabaseRuntimeConfig,
  corsHeaders: Record<string, string>
): Promise<Response> {
  const privateHeaders = {
    ...corsHeaders,
    Vary: 'Authorization, Origin',
    'Cache-Control': 'private, no-store, no-cache',
  };

  const accountState = await checkAuthenticatedActiveAccount(request, supabaseConfig);
  if (accountState === 'unauthenticated') {
    return makeJsonResponse(
      { success: false, error: 'Authentication required for reseller prices' },
      401,
      privateHeaders
    );
  }
  if (accountState !== 'active') {
    return makeJsonResponse(
      { success: false, error: 'Active account required for reseller prices' },
      403,
      privateHeaders
    );
  }

  let body: { ids?: unknown } = {};
  try {
    body = (await request.json()) as { ids?: unknown };
  } catch {
    return makeJsonResponse({ success: false, error: 'Invalid JSON body' }, 400, privateHeaders);
  }

  const rawIds = Array.isArray(body?.ids) ? body.ids : [];
  const ids = Array.from(
    new Set(
      rawIds
        .map((id) => String(id || '').trim())
        .filter((id) => id.length > 0 && id.length <= 120)
    )
  ).slice(0, 250);

  if (ids.length === 0) {
    return makeJsonResponse({ success: true, prices: {} }, 200, privateHeaders);
  }

  const prices: Record<string, number> = {};
  if (env.CATALOG_DB) {
    try {
      for (let i = 0; i < ids.length; i += D1_DELETE_IN_CHUNK_SIZE) {
        const chunk = ids.slice(i, i + D1_DELETE_IN_CHUNK_SIZE);
        const ph = chunk.map((_, idx) => `?${idx + 1}`).join(', ');
        const rows = await env.CATALOG_DB.prepare(
          `SELECT id, json_extract(payload, '$.reseller_price') AS reseller_price FROM products WHERE id IN (${ph})`
        )
          .bind(...chunk)
          .all<{ id: string; reseller_price: number | string | null }>();
        for (const r of rows.results || []) {
          const val = Number(r.reseller_price);
          if (r.id && Number.isFinite(val) && val > 0) {
            prices[String(r.id)] = val;
          }
        }
      }
    } catch {
      return makeJsonResponse(
        { success: false, error: 'Reseller prices temporarily unavailable' },
        503,
        privateHeaders
      );
    }
  }

  return makeJsonResponse({ success: true, prices }, 200, privateHeaders);
}

// -----------------------------------------------------------------------------
// SSRF-Safe Media Validation & Cloudflare Edge Cache Proxy Helpers
// -----------------------------------------------------------------------------

function isPrivateOrReservedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!lower) return true;
  if (
    lower === 'localhost' ||
    lower === 'localhost.localdomain' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }

  // Block raw IPv6 loopback / unique-local / link-local / IPv4-mapped addresses
  if (
    lower.includes(':') &&
    (lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe80') ||
      lower.startsWith('::ffff:'))
  ) {
    return true;
  }

  // Block IPv4 loopback, RFC1918, link-local, CGNAT
  const ipv4Match = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [, aStr, bStr] = ipv4Match;
    const a = Number(aStr);
    const b = Number(bStr);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return true; // Disallow any raw IPv4 literal on media proxy
  }

  return false;
}

function getConfiguredSupabaseHostname(supabaseConfig: SupabaseRuntimeConfig): string {
  try {
    return new URL(supabaseConfig.url).hostname.toLowerCase();
  } catch {
    return 'tblehqhuofxfaqxdfivh.supabase.co';
  }
}

function isAllowedSupabasePublicObjectUrl(
  parsed: URL,
  supabaseConfig: SupabaseRuntimeConfig
): boolean {
  const configuredHost = getConfiguredSupabaseHostname(supabaseConfig);
  if (parsed.hostname.toLowerCase() !== configuredHost) return false;
  const match = parsed.pathname.match(SUPABASE_OBJECT_PATH_REGEX);
  if (!match) return false;
  const bucket = decodeURIComponent(match[1]).trim();
  const objectPath = decodeURIComponent(match[2]).trim().replace(/^\/+|\/+$/g, '');
  if (!ALLOWED_PUBLIC_IMAGE_BUCKETS.has(bucket)) return false;
  if (
    !objectPath ||
    objectPath.includes('..') ||
    objectPath.includes('\\') ||
    objectPath.includes('//') ||
    objectPath.includes('\0') ||
    !SAFE_OBJECT_PATH_REGEX.test(objectPath)
  ) {
    return false;
  }
  return true;
}

function validateAllowedMediaUrl(
  rawUrl: string,
  _kind: 'banner' | 'category' | 'product',
  supabaseConfig: SupabaseRuntimeConfig
): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.username || parsed.password) return null;
    if (parsed.port && parsed.port !== '80' && parsed.port !== '443') return null;

    const host = parsed.hostname.toLowerCase();
    if (isPrivateOrReservedHostname(host)) return null;

    // Own Supabase Storage URL: strict bucket allowlist
    if (host.endsWith('.supabase.co')) {
      return isAllowedSupabasePublicObjectUrl(parsed, supabaseConfig) ? parsed : null;
    }

    const commonAllowed =
      host === 'bexobd.online' ||
      host === 'www.bexobd.online' ||
      host === 'bexobd.com' ||
      host.endsWith('.bexobd.com') ||
      host === 'images.unsplash.com' ||
      host === 'unsplash.com' ||
      host === 'lh3.googleusercontent.com' ||
      host === 'dl.dropboxusercontent.com' ||
      host === 'dropbox.com' ||
      host === 'www.dropbox.com' ||
      host === 'merrono.com' ||
      host.endsWith('.merrono.com') ||
      host === 'shopbasebd.com' ||
      host.endsWith('.shopbasebd.com');

    return commonAllowed ? parsed : null;
  } catch {
    return null;
  }
}

function buildProductImageCandidates(sourceUrl: string): string[] {
  const candidates: string[] = [sourceUrl];
  if ((sourceUrl.includes('bexobd.com') || sourceUrl.includes('shopbasebd.com')) && sourceUrl.includes('/products/')) {
    if (sourceUrl.includes('_L_')) {
      candidates.push(sourceUrl.replace(/\.jpeg$/i, '.jpg'));
      candidates.push(sourceUrl.replace('_L_', '_S_').replace(/\.jpeg$/i, '.jpg'));
    } else if (sourceUrl.includes('_S_')) {
      candidates.push(sourceUrl.replace('_S_', '_L_').replace(/\.(jpg|png)$/i, '.jpeg'));
    }
  }
  return Array.from(new Set(candidates));
}

async function fetchSafeValidatedImageBytes(
  sourceUrl: string,
  kind: 'banner' | 'category' | 'product',
  supabaseConfig: SupabaseRuntimeConfig
): Promise<{ ok: true; bytes: ArrayBuffer; contentType: string } | { ok: false; status: number; message: string }> {
  let currentUrl = sourceUrl;

  for (let hop = 0; hop < 3; hop++) {
    const validated = validateAllowedMediaUrl(currentUrl, kind, supabaseConfig);
    if (!validated) {
      return { ok: false, status: 400, message: 'Disallowed or invalid media URL' };
    }

    let resp: Response;
    try {
      resp = await fetch(validated.toString(), {
        method: 'GET',
        redirect: 'manual',
        headers: {
          Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
          'User-Agent': 'Mozilla/5.0 (compatible; BexoBDMediaCache/1.0)',
        },
      });
    } catch {
      return { ok: false, status: 502, message: 'Media origin unreachable' };
    }

    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get('location') || '';
      if (!location) {
        return { ok: false, status: 502, message: 'Broken media redirect' };
      }
      currentUrl = new URL(location, validated.toString()).toString();
      continue;
    }

    if (!resp.ok) {
      return { ok: false, status: resp.status === 404 ? 404 : 502, message: `Origin HTTP ${resp.status}` };
    }

    const contentType = (resp.headers.get('content-type') || '').toLowerCase().split(';')[0].trim();
    if (!contentType.startsWith('image/')) {
      return { ok: false, status: 415, message: 'Origin response is not an image' };
    }

    const contentLength = Number(resp.headers.get('content-length') || 0);
    if (contentLength > MAX_MEDIA_IMAGE_BYTES) {
      return { ok: false, status: 413, message: 'Image exceeds size limit' };
    }

    const bytes = await resp.arrayBuffer();
    if (bytes.byteLength === 0) {
      return { ok: false, status: 502, message: 'Empty image payload' };
    }
    if (bytes.byteLength > MAX_MEDIA_IMAGE_BYTES) {
      return { ok: false, status: 413, message: 'Image exceeds size limit' };
    }

    return { ok: true, bytes, contentType };
  }

  return { ok: false, status: 502, message: 'Too many redirects' };
}

function buildEdgeMediaResponse(
  bytes: ArrayBuffer,
  contentType: string,
  cacheStatus: 'HIT' | 'MISS',
  mediaKind: 'banner' | 'category' | 'product' | 'cdn',
  sourceTag: string
): Response {
  const headers: Record<string, string> = {
    'Content-Type': contentType,
    'Cache-Control': EDGE_IMAGE_CACHE_CONTROL,
    'X-Content-Type-Options': 'nosniff',
    'X-Image-Cache': cacheStatus,
    'X-Media-Kind': mediaKind,
    'X-Image-Source': sourceTag,
    'Access-Control-Allow-Origin': '*',
  };
  if (contentType.includes('svg')) {
    headers['Content-Security-Policy'] = 'sandbox';
  }
  return new Response(bytes, { status: 200, headers });
}

async function serveFromEdgeCacheOrFetch(
  request: Request,
  url: URL,
  candidates: string[],
  kind: 'banner' | 'category' | 'product' | 'cdn',
  supabaseConfig: SupabaseRuntimeConfig,
  ctx?: ExecutionContextLike,
  sourceTag = 'cf-edge-cache'
): Promise<Response> {
  const edgeCache = getEdgeCache();
  const cacheKey = buildEdgeCacheKey(url);

  if (edgeCache) {
    try {
      const cached = await edgeCache.match(cacheKey);
      if (cached) {
        const headers = new Headers(cached.headers);
        headers.set('X-Image-Cache', 'HIT');
        headers.set('X-Media-Kind', kind);
        return new Response(request.method === 'HEAD' ? null : cached.body, {
          status: cached.status,
          headers,
        });
      }
    } catch {
      // Cache read failure falls through cleanly
    }
  }

  const effectiveKind: 'banner' | 'category' | 'product' =
    kind === 'banner' ? 'banner' : kind === 'category' ? 'category' : 'product';
  let lastError: { status: number; message: string } = { status: 404, message: 'Image not found' };

  for (const candidateUrl of candidates) {
    const fetched = await fetchSafeValidatedImageBytes(candidateUrl, effectiveKind, supabaseConfig);
    if (fetched.ok) {
      const response = buildEdgeMediaResponse(
        fetched.bytes,
        fetched.contentType,
        'MISS',
        kind,
        sourceTag
      );

      if (edgeCache) {
        const cacheCopy = response.clone();
        const putPromise = edgeCache.put(cacheKey, cacheCopy).catch(() => {});
        if (ctx?.waitUntil) ctx.waitUntil(putPromise);
        else await putPromise;
      }

      if (request.method === 'HEAD') {
        return new Response(null, { status: 200, headers: response.headers });
      }
      return response;
    } else if ('status' in fetched) {
      lastError = { status: fetched.status, message: fetched.message };
    }
  }

  return new Response(lastError.message, {
    status: lastError.status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

function resolveOpaqueBucketMediaSource(
  pathname: string,
  prefix: string,
  supabaseConfig: SupabaseRuntimeConfig
): { ok: true; sourceUrl: string } | { ok: false; status: number; message: string } {
  if (!pathname.startsWith(prefix)) {
    return { ok: false, status: 400, message: 'Invalid media path' };
  }
  const rawRest = pathname.slice(prefix.length);
  const lowerRaw = rawRest.toLowerCase();
  if (
    !rawRest ||
    rawRest.length > 500 ||
    rawRest.includes('..') ||
    rawRest.includes('\\') ||
    rawRest.includes('//') ||
    rawRest.includes('\0') ||
    lowerRaw.includes('%2e') ||
    lowerRaw.includes('%2f') ||
    lowerRaw.includes('%5c')
  ) {
    return { ok: false, status: 400, message: 'Bad image path' };
  }
  let decodedRest = '';
  try {
    decodedRest = decodeURIComponent(rawRest);
  } catch {
    return { ok: false, status: 400, message: 'Invalid encoding' };
  }
  if (
    decodedRest.includes('..') ||
    decodedRest.includes('\\') ||
    decodedRest.includes('//') ||
    decodedRest.includes('\0') ||
    decodedRest.startsWith('/')
  ) {
    return { ok: false, status: 400, message: 'Bad image path' };
  }
  const slashIdx = decodedRest.indexOf('/');
  if (slashIdx <= 0) {
    return { ok: false, status: 400, message: 'Missing bucket or object path' };
  }
  const bucket = decodedRest.slice(0, slashIdx).trim();
  const objectPath = decodedRest.slice(slashIdx + 1).trim();
  if (!ALLOWED_PUBLIC_IMAGE_BUCKETS.has(bucket) || !objectPath || !SAFE_OBJECT_PATH_REGEX.test(objectPath)) {
    return { ok: false, status: 403, message: 'Invalid bucket or object path' };
  }
  const encodedPath = objectPath
    .split('/')
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  return {
    ok: true,
    sourceUrl: `${supabaseConfig.url.replace(/\/+$/, '')}/storage/v1/object/public/${bucket}/${encodedPath}`,
  };
}

/**
 * GET /api/media/banner?url=... OR /api/media/banner/:bucket/:objectPath...
 * Proxies & caches Supabase Storage and allowlisted banner images in Cloudflare Cache API.
 */
export async function handleBannerMediaRequest(
  request: Request,
  url: URL,
  supabaseConfig: SupabaseRuntimeConfig,
  ctx?: ExecutionContextLike
): Promise<Response> {
  const queryUrl = (url.searchParams.get('url') || '').trim();
  let targetSource = '';

  if (queryUrl) {
    targetSource = queryUrl;
  } else {
    const resolved = resolveOpaqueBucketMediaSource(url.pathname, '/api/media/banner/', supabaseConfig);
    if (resolved.ok === false) {
      return new Response(resolved.message, { status: resolved.status });
    }
    targetSource = resolved.sourceUrl;
  }


  if (!targetSource) {
    return new Response('Missing banner media url', { status: 400 });
  }

  return serveFromEdgeCacheOrFetch(
    request,
    url,
    [targetSource, targetSource.includes('/site-assets/banners/') ? targetSource.replace('/site-assets/banners/', '/site-assets/sliders/') : ''].filter(Boolean), // banners/ alias: actual objects are under sliders/
    'banner',
    supabaseConfig,
    ctx,
    'supabase-banner-cf-cache'
  );
}

/**
 * GET /api/media/category?url=... OR /api/media/category/:bucket/:objectPath...
 * Proxies & caches Supabase Storage category/subcategory/logo images in Cloudflare Cache API.
 */
export async function handleCategoryMediaRequest(
  request: Request,
  url: URL,
  supabaseConfig: SupabaseRuntimeConfig,
  ctx?: ExecutionContextLike
): Promise<Response> {
  const queryUrl = (url.searchParams.get('url') || '').trim();
  let targetSource = '';

  if (queryUrl) {
    targetSource = queryUrl;
  } else {
    const resolved = resolveOpaqueBucketMediaSource(url.pathname, '/api/media/category/', supabaseConfig);
    if (resolved.ok === false) {
      return new Response(resolved.message, { status: resolved.status });
    }
    targetSource = resolved.sourceUrl;
  }

  if (!targetSource) {
    return new Response('Missing category media url', { status: 400 });
  }

  return serveFromEdgeCacheOrFetch(
    request,
    url,
    [targetSource],
    'category',
    supabaseConfig,
    ctx,
    'supabase-category-cf-cache'
  );
}

/**
 * GET /api/media/video/:bucket/:objectPath...
 * Proxies public Supabase Storage product videos through Cloudflare without exposing supabase.co.
 */
export async function handleVideoMediaRequest(
  request: Request,
  url: URL,
  supabaseConfig: SupabaseRuntimeConfig
): Promise<Response> {
  const resolved = resolveOpaqueBucketMediaSource(url.pathname, '/api/media/video/', supabaseConfig);
  if (resolved.ok === false) {
    return new Response(resolved.message, { status: resolved.status });
  }

  const upstreamHeaders = new Headers();
  const rangeHeader = request.headers.get('range');
  if (rangeHeader) {
    upstreamHeaders.set('Range', rangeHeader);
  }

  try {
    const upstream = await fetch(resolved.sourceUrl, {
      method: request.method === 'HEAD' ? 'HEAD' : 'GET',
      headers: upstreamHeaders,
      redirect: 'manual',
    });
    if (!upstream.ok && upstream.status !== 206) {
      return new Response('Video unavailable', { status: upstream.status === 404 ? 404 : 502 });
    }
    const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
    if (contentType && !contentType.startsWith('video/')) {
      return new Response('Origin response is not a video', { status: 415 });
    }

    const outHeaders = new Headers();
    outHeaders.set('Content-Type', contentType || 'video/mp4');
    outHeaders.set('Cache-Control', 'public, max-age=86400, s-maxage=604800');
    outHeaders.set('X-Content-Type-Options', 'nosniff');
    outHeaders.set('X-Media-Kind', 'video');
    outHeaders.set('Access-Control-Allow-Origin', '*');
    for (const h of ['content-length', 'content-range', 'accept-ranges']) {
      const val = upstream.headers.get(h);
      if (val) outHeaders.set(h, val);
    }

    return new Response(request.method === 'HEAD' ? null : upstream.body, {
      status: upstream.status,
      headers: outHeaders,
    });
  } catch {
    return new Response('Video origin unreachable', { status: 502 });
  }
}

function extractOrderedProductImages(product: Record<string, any>): string[] {
  let galleryList: string[] = [];
  if (Array.isArray(product.gallery)) {
    galleryList = product.gallery.filter((u): u is string => typeof u === 'string' && u.trim().length > 0);
  } else if (typeof product.gallery === 'string' && product.gallery.trim()) {
    try {
      const parsed = JSON.parse(product.gallery);
      if (Array.isArray(parsed)) {
        galleryList = parsed.filter((u): u is string => typeof u === 'string' && u.trim().length > 0);
      }
    } catch {
      galleryList = [product.gallery.trim()];
    }
  }
  const all = [product.image_url, ...galleryList]
    .map((u) => (typeof u === 'string' ? u.trim() : ''))
    .filter(Boolean);
  return Array.from(new Set(all));
}

/**
 * GET /api/media/product?url=...
 * GET /api/image-proxy?url=...
 * GET /api/media/product/:id/og.jpg
 * GET /api/media/product/:id/:idx.webp
 * Proxies & caches Merrono/ShopbaseBD/Supabase product images in Cloudflare Cache API.
 */
export async function handleProductMediaRequest(
  request: Request,
  url: URL,
  env: CatalogMediaEnv,
  supabaseConfig: SupabaseRuntimeConfig,
  ctx?: ExecutionContextLike
): Promise<Response> {
  // 1. Direct URL query mode (?url=...) — used by Merrono, ShopbaseBD, Supabase Storage product cards
  const queryUrl = (url.searchParams.get('url') || '').trim();
  if (queryUrl) {
    const candidates = buildProductImageCandidates(queryUrl);
    return serveFromEdgeCacheOrFetch(
      request,
      url,
      candidates,
      'product',
      supabaseConfig,
      ctx,
      'merrono-product-cf-cache'
    );
  }

  // 2. Supabase Storage path mode: /api/media/product/sb/:bucket/:objectPath... (zero supabase.co in public DOM)
  const sbPrefix = '/api/media/product/sb/';
  if (url.pathname.startsWith(sbPrefix)) {
    const resolved = resolveOpaqueBucketMediaSource(url.pathname, sbPrefix, supabaseConfig);
    if (resolved.ok === false) {
      return new Response(resolved.message, { status: resolved.status });
    }
    return serveFromEdgeCacheOrFetch(
      request,
      url,
      [resolved.sourceUrl],
      'product',
      supabaseConfig,
      ctx,
      'supabase-product-cf-cache'
    );
  }

  // 3. Path parameter mode: /api/media/product/:id/og.jpg or /api/media/product/:id/:idx.webp
  const prefix = '/api/media/product/';
  if (!url.pathname.startsWith(prefix)) {
    return new Response('Missing product media url or path', { status: 400 });
  }

  const parts = url.pathname.slice(prefix.length).split('/').filter(Boolean);
  if (parts.length !== 2) {
    return new Response('Invalid product media path', { status: 400 });
  }

  const [rawId, filePart] = parts;
  const edgeCache = getEdgeCache();
  const cacheKey = buildEdgeCacheKey(url);

  if (edgeCache) {
    try {
      const cached = await edgeCache.match(cacheKey);
      if (cached) {
        const headers = new Headers(cached.headers);
        headers.set('X-Image-Cache', 'HIT');
        headers.set('X-Media-Kind', 'product');
        return new Response(request.method === 'HEAD' ? null : cached.body, {
          status: cached.status,
          headers,
        });
      }
    } catch {
      // Cache read failure falls through
    }
  }

  const rawKey = decodeURIComponent(rawId || '').trim();
  const rawKeyLower = rawKey.toLowerCase();
  let product: Record<string, any> | null = null;
  let hasStoreBackend = false;

  let ambiguousPrefix = false;
  if (env.CATALOG_DB) {
    hasStoreBackend = true;
    try {
      const outcome = await lookupProductDetailOutcomeFromD1(env.CATALOG_DB, rawKey, supabaseConfig);
      if (outcome.status === 'ambiguous') {
        ambiguousPrefix = true;
      } else if (outcome.status === 'found') {
        product = outcome.product;
      }
    } catch {
      product = null;
    }
  } else {
    const { snapshot } = await loadCatalogSnapshotForPublicRead(env);
    hasStoreBackend = Boolean(snapshot);
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawKey);
    const shortPrefix = !isUuid && /^[0-9a-f]{8}$/i.test(rawKey) ? rawKeyLower : null;

    const exact =
      snapshot?.products.find(
        (p) =>
          p.id === rawKey ||
          p.slug === rawKey ||
          String(p.code || '').toLowerCase() === rawKeyLower
      ) || null;
    if (exact) {
      product = exact;
    } else if (shortPrefix && snapshot) {
      const prefixMatches = snapshot.products.filter(
        (p) => typeof p.id === 'string' && p.id.toLowerCase().startsWith(shortPrefix)
      );
      if (prefixMatches.length === 1) product = prefixMatches[0];
      else if (prefixMatches.length > 1) ambiguousPrefix = true;
    }
  }

  if (ambiguousPrefix) {
    return new Response('Ambiguous product identifier', {
      status: 409,
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  if (!product) {
    return new Response('Product not found', {
      status: hasStoreBackend ? 404 : 503,
      headers: { 'Cache-Control': 'no-store', ...(hasStoreBackend ? {} : { 'Retry-After': '30' }) },
    });
  }

  const images = extractOrderedProductImages(product);
  let selectedUrl = '';

  if (filePart === 'og.jpg') {
    selectedUrl = images[0] || '';
  } else {
    const idxMatch = filePart.match(/^(\d+)(?:\.(?:webp|jpe?g|png))?$/i);
    if (!idxMatch) {
      return new Response('Invalid product media asset name', { status: 400 });
    }
    const idx = Math.max(0, Math.min(30, parseInt(idxMatch[1], 10) || 0));
    selectedUrl = images[idx] || images[0] || '';
  }

  if (!selectedUrl) {
    if (env.ASSETS) {
      return env.ASSETS.fetch(new URL('/og.png', url.origin));
    }
    return new Response('Product image unavailable', { status: 404 });
  }

  // Handle local static assets (never /api/media/... proxy paths)
  if (selectedUrl.startsWith('/') && !selectedUrl.startsWith('//') && !selectedUrl.startsWith('/api/media/') && env.ASSETS) {
    return env.ASSETS.fetch(new URL(selectedUrl, url.origin));
  }

  if (selectedUrl.startsWith('/api/media/product/sb/')) {
    const resolved = resolveOpaqueBucketMediaSource(selectedUrl, '/api/media/product/sb/', supabaseConfig);
    if (resolved.ok === false) {
      return new Response(resolved.message, { status: resolved.status });
    }
    selectedUrl = resolved.sourceUrl;
  } else {
    selectedUrl = unwrapLegacyProxyMediaUrl(selectedUrl) || selectedUrl;
  }

  const candidates = buildProductImageCandidates(selectedUrl);
  const res = await serveFromEdgeCacheOrFetch(
    request,
    url,
    candidates,
    'product',
    supabaseConfig,
    ctx,
    'd1-product-cf-cache'
  );

  if (!res.ok && filePart === 'og.jpg' && env.ASSETS) {
    return env.ASSETS.fetch(new URL('/og.png', url.origin));
  }

  return res;
}

/**
 * Legacy `/cdn/images/:bucket/:objectPath...` handler backed by Cloudflare Cache API.
 */
export async function handleImageCdnRequest(
  url: URL,
  _env: CatalogMediaEnv,
  supabaseConfig: SupabaseRuntimeConfig,
  ctx?: ExecutionContextLike
): Promise<Response> {
  const prefix = '/cdn/images/';
  if (!url.pathname.startsWith(prefix)) {
    return new Response('Not found', { status: 404 });
  }

  const rawRest = url.pathname.slice(prefix.length);
  const lowerRaw = rawRest.toLowerCase();
  if (
    !rawRest ||
    rawRest.length > 500 ||
    rawRest.includes('..') ||
    rawRest.includes('\\') ||
    rawRest.includes('//') ||
    rawRest.includes('\0') ||
    lowerRaw.includes('%2e') ||
    lowerRaw.includes('%2f') ||
    lowerRaw.includes('%5c')
  ) {
    return new Response('Bad image path', { status: 400 });
  }

  let decodedRest: string;
  try {
    decodedRest = decodeURIComponent(rawRest);
  } catch {
    return new Response('Invalid encoding', { status: 400 });
  }

  if (
    decodedRest.includes('..') ||
    decodedRest.includes('\\') ||
    decodedRest.includes('\0') ||
    decodedRest.startsWith('/')
  ) {
    return new Response('Bad image path', { status: 400 });
  }

  const slashIdx = decodedRest.indexOf('/');
  if (slashIdx <= 0) {
    return new Response('Missing bucket or object path', { status: 400 });
  }

  const bucket = decodedRest.slice(0, slashIdx).trim();
  const objectPath = decodedRest.slice(slashIdx + 1).trim();

  if (!ALLOWED_PUBLIC_IMAGE_BUCKETS.has(bucket)) {
    return new Response('Bucket not permitted on public CDN', { status: 403 });
  }
  if (!objectPath || !SAFE_OBJECT_PATH_REGEX.test(objectPath) || !ALLOWED_IMAGE_EXT_REGEX.test(objectPath)) {
    return new Response('Invalid image object path', { status: 400 });
  }

  const originUrl = `${supabaseConfig.url.replace(/\/+$/, '')}/storage/v1/object/public/${bucket}/${objectPath}`;
  return serveFromEdgeCacheOrFetch(
    new Request(url.toString(), { method: 'GET' }),
    url,
    [originUrl],
    'cdn',
    supabaseConfig,
    ctx,
    'cf-edge-cache'
  );
}

// -----------------------------------------------------------------------------
// Worker D1 Sitemap.xml & Robots.txt Handlers
// -----------------------------------------------------------------------------

function resolvePublicSitemapOrigin(url: URL): string {
  const host = url.hostname.toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0') {
    return url.origin.replace(/\/+$/, '');
  }
  return normalizeSiteOrigin(CANONICAL_HOST);
}

export async function handleWorkerRobotsTxt(request: Request, url: URL): Promise<Response> {
  const origin = resolvePublicSitemapOrigin(url);
  const body = `# BexoBD Dropshipping robots.txt
# Canonical host: ${origin}
# Search engines and AI answer crawlers (GPTBot, OAI-SearchBot, ClaudeBot, PerplexityBot, Google-Extended)
# are permitted on all public pages under User-agent: *.

User-agent: *
Allow: /
Allow: /api/media/
Disallow: /api/
Disallow: /admin
Disallow: /admin/
Disallow: /dashboard
Disallow: /dashboard/
Disallow: /login
Disallow: /register
Disallow: /complete-profile
Disallow: /auth/
Disallow: /forgot-password
Disallow: /reset-password
Disallow: /cart
Disallow: /orders
Disallow: /my-orders
Disallow: /withdraw
Disallow: /withdrawals
Disallow: /cashout
Disallow: /cash-out
Disallow: /cashput
Disallow: /payout
Disallow: /add-balance
Disallow: /addbalance
Disallow: /recharge
Disallow: /settings
Disallow: /profile
Disallow: /profile/
Disallow: /passive-income
Disallow: /passive-income/
Disallow: /ad-account
Disallow: /balance-statement
Disallow: /sales-profit
Disallow: /sales
Disallow: /support
Disallow: /support/
Disallow: /support-center
Disallow: /tickets
Disallow: /subscriptions
Disallow: /sales-guideline
Disallow: /ecommerce-website
Disallow: /ecommerce-website/
Disallow: /verify-invoice
Disallow: /customize-print
Disallow: /vendor-zone

Sitemap: ${origin}/sitemap.xml
`;

  return new Response(request.method === 'HEAD' ? null : body, {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, s-maxage=3600',
    },
  });
}

export async function handleWorkerSitemapXml(
  request: Request,
  url: URL,
  env: CatalogMediaEnv,
  _supabaseConfig: SupabaseRuntimeConfig,
  ctx?: ExecutionContextLike
): Promise<Response> {
  const edgeCache = getCatalogEdgeCache();
  const cacheKey = buildEdgeCacheKey(url);

  if (edgeCache) {
    try {
      const cached = await edgeCache.match(cacheKey);
      if (cached) {
        const headers = new Headers(cached.headers);
        headers.set('X-Sitemap-Cache', 'HIT');
        return new Response(request.method === 'HEAD' ? null : cached.body, {
          status: cached.status,
          headers,
        });
      }
    } catch {
      // fall through
    }
  }

  const origin = resolvePublicSitemapOrigin(url);
  let products: SitemapProductInput[] = [];
  let source: string = 'unavailable';

  const { snapshot, source: snapSource } = await loadCatalogSnapshotForPublicRead(env);
  if (snapshot && Array.isArray(snapshot.products) && snapshot.products.length > 0) {
    products = snapshot.products.slice(0, 49900).map((p) => ({
      id: String(p.id || ''),
      slug: p.slug ? String(p.slug) : null,
      name: p.name ? String(p.name) : null,
      image_url: p.image_url ? String(p.image_url) : null,
      updated_at: p.updated_at ? String(p.updated_at) : null,
    }));
    source = snapSource;
  }

  if (products.length === 0) {
    if (env.ASSETS) {
      try {
        const assetResp = await env.ASSETS.fetch(new URL('/sitemap.xml', url.origin));
        if (assetResp.ok) {
          const text = await assetResp.text();
          if (text.includes('<urlset') && !text.includes('supabase.co')) {
            const headers = new Headers(assetResp.headers);
            headers.set('Content-Type', 'application/xml; charset=utf-8');
            headers.set('Cache-Control', 'public, max-age=300, s-maxage=300');
            headers.set('X-Sitemap-Source', 'assets');
            return new Response(request.method === 'HEAD' ? null : text, { status: 200, headers });
          }
        }
      } catch {
        // fall through to generated XML
      }
    }
    source = 'empty-fallback';
  }

  const xml = buildSitemapXml({
    origin,
    routes: PUBLIC_INDEXABLE_ROUTES,
    products,
    includeProductImages: true,
  });

  const resp = new Response(request.method === 'HEAD' ? null : xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=900, s-maxage=900, stale-while-revalidate=300',
      'X-Sitemap-Cache': 'MISS',
      'X-Sitemap-Source': source,
    },
  });

  if (edgeCache && products.length > 0) {
    const cacheCopy = resp.clone();
    const putPromise = edgeCache.put(cacheKey, cacheCopy).catch(() => {});
    if (ctx?.waitUntil) ctx.waitUntil(putPromise);
    else await putPromise;
  }

  return resp;
}

const SYNCABLE_PUBLIC_SETTING_KEYS = new Set([
  'site_entry_popup',
  'site_announcement_ticker',
]);

/**
 * Syncs ONE single public setting row (`site_entry_popup` or `site_announcement_ticker`)
 * directly from Supabase -> D1 `public_settings`, bumps `cache_versions.video_settings` in D1,
 * and purges the internal public-settings Edge Cache entry so admin ON/OFF toggles apply instantly.
 */
export async function syncSinglePublicSettingToD1(
  env: CatalogMediaEnv,
  supabaseConfig: SupabaseRuntimeConfig,
  key: string,
  ctx?: ExecutionContextLike
): Promise<{
  success: boolean;
  key: string;
  d1_updated: boolean;
  edge_purged: boolean;
  updated_at?: string;
  error?: string;
}> {
  if (!SYNCABLE_PUBLIC_SETTING_KEYS.has(key)) {
    return { success: false, key, d1_updated: false, edge_purged: false, error: 'Unsupported setting key' };
  }

  let d1Updated = false;
  let updatedAt: string | undefined;

  try {
    const preferServiceRole = Boolean(supabaseConfig.serviceRoleKey);
    const headers = getSupabaseReadHeaders(supabaseConfig, preferServiceRole);
    const resp = await fetch(
      `${supabaseConfig.url}/rest/v1/video_settings?select=id,youtube_url,premium_group_url,premium_price,updated_at&id=eq.${encodeURIComponent(key)}&limit=1`,
      { headers }
    );

    if (!resp.ok) {
      return {
        success: false,
        key,
        d1_updated: false,
        edge_purged: false,
        error: `Supabase fetch failed (HTTP ${resp.status})`,
      };
    }

    const rows = (await resp.json().catch(() => null)) as Array<Record<string, any>> | null;
    const row = Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
    updatedAt = typeof row?.updated_at === 'string' && row.updated_at ? row.updated_at : new Date().toISOString();

    if (env.CATALOG_DB) {
      await ensureD1Schema(env.CATALOG_DB);
      if (row) {
        const sanitizedRow = {
          id: String(row.id || key),
          youtube_url: typeof row.youtube_url === 'string' ? row.youtube_url : '',
          premium_group_url: typeof row.premium_group_url === 'string' ? row.premium_group_url : '',
          premium_price: Number(row.premium_price) || 0,
          updated_at: updatedAt,
        };
        await env.CATALOG_DB
          .prepare(
            `INSERT INTO public_settings (key, payload, updated_at)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(key) DO UPDATE SET
               payload = excluded.payload,
               updated_at = excluded.updated_at`
          )
          .bind(`vs:${key}`, JSON.stringify(sanitizedRow), updatedAt)
          .run();
      } else {
        await env.CATALOG_DB
          .prepare(`DELETE FROM public_settings WHERE key = ?1`)
          .bind(`vs:${key}`)
          .run();
      }

      // Sync cache_versions.video_settings inside D1 public_settings if present
      const verRow = await env.CATALOG_DB
        .prepare(`SELECT payload FROM public_settings WHERE key = 'cache_versions' LIMIT 1`)
        .first<{ payload: string }>();
      let versionsMap: Record<string, number> = {};
      if (verRow?.payload) {
        try {
          const parsed = JSON.parse(verRow.payload);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            versionsMap = parsed as Record<string, number>;
          }
        } catch {
          versionsMap = {};
        }
      }
      versionsMap.video_settings = (Number(versionsMap.video_settings) || 0) + 1;
      await env.CATALOG_DB
        .prepare(
          `INSERT INTO public_settings (key, payload, updated_at)
           VALUES ('cache_versions', ?1, ?2)
           ON CONFLICT(key) DO UPDATE SET
             payload = excluded.payload,
             updated_at = excluded.updated_at`
        )
        .bind(JSON.stringify(versionsMap), new Date().toISOString())
        .run();

      d1Updated = true;
    }
  } catch (err: any) {
    return {
      success: false,
      key,
      d1_updated: d1Updated,
      edge_purged: false,
      error: err?.message || 'Failed syncing setting to D1',
    };
  }

  let edgePurged = false;
  const edgeCache = getCatalogEdgeCache();
  if (edgeCache && typeof (edgeCache as { delete?: (req: Request) => Promise<boolean> }).delete === 'function') {
    const versionHint = await resolveSnapshotVersionHint(env);
    const cacheKeys = new Set<string>();
    if (versionHint) {
      cacheKeys.add(`https://cache.bexobd.online/catalog/${encodeURIComponent(versionHint)}/public-settings-v2`);
    }
    if (env.CATALOG_DB) {
      try {
        const metaRow = await env.CATALOG_DB
          .prepare(`SELECT value FROM sync_meta WHERE key = 'snapshot_version' LIMIT 1`)
          .first<{ value: string }>();
        if (metaRow?.value) {
          cacheKeys.add(
            `https://cache.bexobd.online/catalog/${encodeURIComponent(String(metaRow.value))}/public-settings-v2`
          );
        }
      } catch {
        // ignore D1 meta read failure
      }
    }
    cacheKeys.add('https://cache.bexobd.online/catalog/v1/public-settings-v2');
    cacheKeys.add('https://cache.bexobd.online/catalog/d1-v1/public-settings-v2');

    const purgeOps = [...cacheKeys].map(async (urlStr) => {
      try {
        const deleted = await (edgeCache as { delete: (req: Request) => Promise<boolean> }).delete(
          buildEdgeCacheKey(urlStr)
        );
        if (deleted) edgePurged = true;
      } catch {
        // ignore cache delete errors
      }
    });
    const all = Promise.all(purgeOps);
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(all);
    } else {
      await all;
    }
  }

  return {
    success: true,
    key,
    d1_updated: d1Updated,
    edge_purged: edgePurged,
    updated_at: updatedAt,
  };
}

