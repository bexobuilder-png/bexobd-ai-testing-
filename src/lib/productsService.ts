import { supabase, isSupabaseConfigured } from './supabase';
import {
  checkpointImportJobBatch,
  createPersistedImportJob,
  fetchResumableImportJobRows,
  finalizeImportJobSummary,
} from './importJobService';
import { parseProductRouteParam, uuidPrefixRange } from './productSlug';
import {
  extractConfirmedDeletedIdsFromRpc,
  syncChangedProductIds,
  type ProductEventSyncOutcome,
} from './productEventSyncClient';
import { CatalogProduct, DEFAULT_MAIN_CATEGORIES } from '../data/categoryCatalog';
import {
  getAllMergedCategories,
  loadCategoriesFromSupabase,
  resolveCategoryFromCache,
  findMatchingCategoryUuids,
  registerCategoryUuidMapping,
  toSafeAsciiSlugPart,
  getCachedCategoriesSync,
  getUuidCategoryMap,
  setCategoryProductCountsCache,
  getCategoryProductCountsCache,
  type CategoryProductCounts,
} from './catalogHierarchyService';
import {
  buildCanonicalProductFilter,
  slugMatchesSegment,
  type ProductStockFilter,
} from './productScopeFilter';
import {
  getHdProductImageUrl,
  getThumbnailProductImageUrl,
  normalizeProductSourceImageUrl,
} from './imageOptimizer';
import {
  fetchCloudflareCatalogCategories,
  fetchCloudflareCatalogProductDetail,
  fetchCloudflareCatalogProducts,
  hydrateProductsWithResellerPricesIfSignedIn,
  overlayCachedResellerPrices,
} from './cloudflareCatalogClient';
import {
  getLastProductsMutationAt,
  getRemoteCacheVersions,
  getVersionedCachedDataset,
  invalidateVersionedCache,
  refreshCacheVersionAfterMutation,
  setRealtimeSyncPaused,
} from './versionedCache';
import {
  dedupeInFlight,
  queryClient,
  QUERY_KEYS,
  ADMIN_STATIC_STALE_TIME_MS,
  upsertAdminProductInQueryCache,
  scheduleAdminProductsInvalidation,
} from './queryClient';
import { recordSyncLog } from './syncLogService';
import { getCachedSiteSocialSettings } from './siteSettingsService';
import {
  damerauLevenshteinDistance,
  expandQueryTermsForDb,
  filterAndRankProducts,
  normalizeSearchTextPreservingSpaces,
  scoreProductMatch,
  searchCategoriesSmart,
  toAsciiDigits,
  tokenizeSearchText,
} from './smartSearch';
import type { BulkImportMode, ParsedImportRow } from './bulkImportParser';

function isMissingRpcError(error: any): boolean {
  const code = String(error?.code || '').toUpperCase();
  const msg = String(error?.message || '').toLowerCase();
  return (
    code === '42883' ||
    code === 'PGRST202' ||
    msg.includes('could not find the function') ||
    (msg.includes('function') && msg.includes('does not exist'))
  );
}

function resolveStockQuantityValue(raw: unknown, fallback = 100): number {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.trunc(num));
}

// Strict column projections (cost_price and reseller_price are NEVER selected directly from public.products)
export const ADMIN_PRODUCT_LIST_COLUMNS =
  'id, name, code, image_url, regular_price, stock_status, category_id, slug, sizes, is_active, sort_order, created_at';

export const PRODUCT_LIST_COLUMNS =
  'id, name, slug, code, category_id, image_url, regular_price, stock_status, is_new, is_boosting, is_top_selling, is_verified, unit, rating, sort_order, stock_quantity, sizes, colors, is_active, post_group_key, created_at';

export const PRODUCT_FEED_COLUMNS =
  `${PRODUCT_LIST_COLUMNS}, gallery, description`;

export const PRODUCT_DETAIL_COLUMNS =
  `${PRODUCT_FEED_COLUMNS}, updated_at`;

export const ADMIN_PRODUCT_DETAIL_COLUMNS =
  `${PRODUCT_DETAIL_COLUMNS}`;

let activeAdminDetailColumns = ADMIN_PRODUCT_DETAIL_COLUMNS.split(',').map((c) => c.trim()).filter(Boolean);

function extractMissingProductColumn(errorMessage?: string): string | null {
  const msg = String(errorMessage || '');
  const match =
    msg.match(/'([^']+)' column/) ||
    msg.match(/column\s+(?:[a-zA-Z0-9_]+\.)?"?([a-zA-Z0-9_]+)"?\s+does not exist/i) ||
    msg.match(/Could not find the '([^']+)' column/i);
  return match?.[1] ? match[1].trim() : null;
}

export const DEFAULT_PRODUCTS_PAGE_SIZE = 50;
export const BULK_UPSERT_BATCH_SIZE = 200;

let missingCountsRpcWarned = false;

function syncProductVisualHashesInBackground(
  items: Array<{
    productId: string;
    imageUrl: string;
    name?: string;
    code?: string;
    categoryName?: string;
  }>
): void {
  if (typeof window === 'undefined' || !isSupabaseConfigured()) return;
  const validItems = items.filter(
    (item) =>
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(item.productId || '')) &&
      /^https?:\/\//i.test(String(item.imageUrl || '').trim())
  );
  if (validItems.length === 0) return;

  void (async () => {
    try {
      const { data } = await supabase.auth.getSession();
      const token = data?.session?.access_token;
      if (!token) return;
      for (let i = 0; i < validItems.length; i += 50) {
        const chunk = validItems.slice(i, i + 50);
        await fetch('/api/admin/products/sync-visual-hash', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ items: chunk }),
          keepalive: true,
        }).catch(() => {});
      }
    } catch {
      // Visual hash sync is strictly non-blocking
    }
  })();
}

/**
 * Checks whether a Postgres error is a UNIQUE constraint violation (code 23505).
 */
function isUniqueViolationError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = `${error.message || ''} ${error.details || ''} ${error.hint || ''}`;
  return code === '23505' || /duplicate key value violates unique constraint/i.test(msg);
}

/**
 * Generates a collision-safe suffixed slug when Postgres returns 23505 on products.slug.
 */
function buildSuffixedSlug(currentSlug: string, attempt: number): string {
  const rand = Math.random().toString(36).slice(2, 7);
  const clean = (currentSlug || 'prd').replace(/-r\d+-[a-z0-9]{4,6}$/i, '');
  const suffix = `-r${attempt + 1}-${rand}`;
  const catMarkerIdx = clean.indexOf('__cat__');
  if (catMarkerIdx > 0) {
    return `${clean.slice(0, catMarkerIdx)}${suffix}${clean.slice(catMarkerIdx)}`;
  }
  return `${clean}${suffix}`;
}

/**
 * Unified canonical product slug builder used consistently across single create,
 * bulk/split create, and fallback generation when a product explicitly lacks a slug.
 */
export function buildCanonicalProductSlug(input: {
  name?: string | null;
  code?: string | null;
  mainCategoryId?: string | null;
  subcategoryId?: string | null;
  explicitSlug?: string | null;
  uniqueSuffix?: string;
}): string {
  const explicit = (input.explicitSlug || '').trim();
  if (explicit) return explicit;

  const sanitizePart = (raw?: string | null, fallback = ''): string => {
    const cleaned = String(raw || '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^\x00-\x7F]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return cleaned || fallback;
  };

  const nameStem = sanitizePart(input.name, 'prd').slice(0, 50).replace(/-+$/g, '') || 'prd';
  const codeStem = sanitizePart(input.code, '').slice(0, 24);
  const mainPart = sanitizePart(input.mainCategoryId, '');
  const subPart = sanitizePart(input.subcategoryId, '');
  const suffix = input.uniqueSuffix || String(Math.floor(1000 + Math.random() * 9000));
  const tail = codeStem ? `${nameStem}-${codeStem}` : `${nameStem}-${suffix}`;

  if (mainPart && subPart) return `${mainPart}--${subPart}--${tail}`;
  if (mainPart) return `${mainPart}--${tail}`;
  return tail;
}

/**
 * Escapes PostgREST filter syntax characters inside `.or(...)` values so
 * search/slug terms cannot break the query expression.
 */
export function escapePostgrestFilterTerm(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/[,()*]/g, '')
    .replace(/%/g, '\\%')
    .replace(/_/g, '\\_');
}

/**
 * Builds anchored PostgREST slug filter expressions so short category/subcategory
 * slugs like `men` never accidentally match `women`.
 */
export function buildAnchoredSlugOrFilters(rawNeedle: string): string[] {
  const clean = String(rawNeedle || '').trim().toLowerCase().replace(/[^a-z0-9-_]/g, '');
  if (!clean) return [];
  const escaped = escapePostgrestFilterTerm(clean);
  return [
    `slug.eq.${clean}`,
    `slug.ilike.${escaped}--%`,
    `slug.ilike.%--${escaped}--%`,
    `slug.ilike.%--${escaped}`,
    `slug.ilike.%__cat__${escaped}--%`,
    `slug.ilike.%__cat__${escaped}`,
  ];
}

/**
 * Strict segment-boundary check verifying whether a product slug belongs to
 * a given category/subcategory slug (`men` matches `men--tshirt`, never `women--dress`).
 */
export function slugMatchesCategoryNeedle(rawSlug: string | null | undefined, rawNeedle: string): boolean {
  const slug = String(rawSlug || '').trim().toLowerCase();
  const needle = String(rawNeedle || '').trim().toLowerCase();
  if (!slug || !needle) return false;
  if (slug === needle) return true;
  if (slug.startsWith(`${needle}--`)) return true;
  if (slug.endsWith(`--${needle}`)) return true;
  if (slug.includes(`--${needle}--`)) return true;
  if (slug.includes(`__cat__${needle}--`)) return true;
  if (slug.endsWith(`__cat__${needle}`)) return true;
  return false;
}

/**
 * Classifies which unique constraint caused a Postgres 23505 violation.
 * Ensures duplicate SKU/code errors are never treated as slug collisions.
 */
function classifyUniqueViolationField(error: any): 'code' | 'slug' | 'other' {
  const haystack = `${error?.message || ''} ${error?.details || ''} ${error?.hint || ''}`.toLowerCase();
  if (
    haystack.includes('products_code_key') ||
    haystack.includes('products_code_idx') ||
    haystack.includes('key (code)') ||
    /\bunique\b.*\bcode\b/i.test(haystack) ||
    /\bcode_key\b/i.test(haystack)
  ) {
    return 'code';
  }
  if (
    haystack.includes('products_slug_key') ||
    haystack.includes('products_slug_idx') ||
    haystack.includes('key (slug)') ||
    /\bunique\b.*\bslug\b/i.test(haystack) ||
    /\bslug_key\b/i.test(haystack)
  ) {
    return 'slug';
  }
  return 'other';
}

function isRlsOrPermissionError(error: any): boolean {
  const code = String(error?.code || '');
  const msg = `${error?.message || ''} ${error?.details || ''} ${error?.hint || ''}`.toLowerCase();
  return (
    code === '42501' ||
    msg.includes('row-level security') ||
    msg.includes('permission denied') ||
    msg.includes('not authorized')
  );
}

function isNetworkOrTimeoutError(error: any): boolean {
  const msg = `${error?.message || ''} ${error?.details || ''}`.toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('aborted') ||
    msg.includes('econnreset')
  );
}

function formatProductDbErrorBn(error: any, skuCode?: string): string {
  const rawMsg = String(error?.message || '').trim();
  if (isUniqueViolationError(error)) {
    const field = classifyUniqueViolationField(error);
    if (field === 'code') {
      return skuCode
        ? `প্রোডাক্ট কোড/SKU "${skuCode}" ইতোমধ্যে ডাটাবেজে ব্যবহৃত হয়েছে। অনুগ্রহ করে ভিন্ন কোড দিন।`
        : 'এই প্রোডাক্ট কোড/SKU ইতোমধ্যে ডাটাবেজে ব্যবহৃত হয়েছে। অনুগ্রহ করে ভিন্ন কোড দিন।';
    }
    if (field === 'slug') {
      return 'একই URL Slug ইতোমধ্যে ডাটাবেজে রয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন বা প্রোডাক্টের নাম সামান্য পরিবর্তন করুন।';
    }
    return `ডাটাবেজে ডুপ্লিকেট তথ্য পাওয়া গেছে (${rawMsg || 'unique constraint'})। অনুগ্রহ করে প্রোডাক্ট কোড ও তথ্য যাচাই করুন।`;
  }
  if (isRlsOrPermissionError(error)) {
    return `আপনার এই প্রোডাক্ট বা ক্যাটাগরি সংরক্ষণের অনুমতি নেই (RLS/Permission error: ${rawMsg})। অ্যাডমিনের সাথে যোগাযোগ করুন।`;
  }
  const missingCol = extractMissingProductColumn(rawMsg);
  if (missingCol || String(error?.code || '') === '42703' || String(error?.code || '') === 'PGRST204') {
    return `ডাটাবেজ স্কিমা অসামঞ্জস্য (${missingCol ? `কলাম '${missingCol}' পাওয়া যায়নি` : rawMsg})। অনুগ্রহ করে অ্যাডমিনকে জানান।`;
  }
  if (isNetworkOrTimeoutError(error)) {
    return 'নেটওয়ার্ক বা সার্ভার টাইমআউট হয়েছে। পুনরায় সেভ করার আগে প্রোডাক্ট তালিকায় এটি ইতোমধ্যে যুক্ত হয়েছে কিনা যাচাই করুন।';
  }
  return rawMsg || 'ডাটাবেজে প্রোডাক্ট সংরক্ষণ করা যায়নি।';
}

export interface AdminProductItem {
  id: string;
  name: string;
  slug: string;
  code: string;
  category_id?: string | null;
  main_category_id: string;      // e.g. 'mens-wear'
  main_category_name: string;    // e.g. 'ছেলেদের পোশাক'
  subcategory_id: string;        // e.g. 'polo-shirt'
  subcategory_name: string;      // e.g. 'পলো শার্ট'
  category_name: string;         // 'ছেলেদের পোশাক' or 'ছেলেদের পোশাক › পলো শার্ট'
  sub_category?: string;         // 'পলো শার্ট'
  description: string;
  reseller_price: number;        // Wholesale / reseller buy price
  regular_price: number;         // Retail / customer selling price
  cost_price?: number;           // Internal cost / factory price if any (admin edit only)
  stock_quantity: number;        // Quantity in stock
  stock_status: 'in_stock' | 'low_stock' | 'out_of_stock';
  image_url: string;
  gallery: string[];
  sizes: string[];
  colors: string[];
  is_active: boolean;
  is_new?: boolean;
  is_new_post?: boolean;
  is_boosting?: boolean;
  is_saas?: boolean;
  is_verified?: boolean;
  is_admin_uploaded?: boolean;
  unit?: string;
  rating?: number;
  is_top_selling?: boolean;
  sales_count?: number;
  sort_order?: number;
  delivery_inside?: number;
  delivery_outside?: number;
  categoryId?: string;
  subcategoryId?: string;
  subcategoryName?: string;
  stock_count?: number;
  post_group_key?: string | null;
  created_at: string;
  updated_at: string;
  categories?: {
    id: string;
    name: string;
    slug: string;
    description?: string | null;
  } | null;
}

export interface ProductFormData {
  name: string;
  slug?: string;
  code?: string;
  main_category_id: string;      // e.g. 'mens-wear'
  main_category_name: string;    // e.g. 'ছেলেদের পোশাক'
  subcategory_id: string;        // e.g. 'polo-shirt'
  subcategory_name: string;      // e.g. 'পলো শার্ট'
  category_name?: string;        // Backward compatible alias
  category_id?: string | null;   // Resolved UUID in categories table
  description: string;
  reseller_price: number;
  regular_price: number;
  cost_price?: number;
  stock_quantity: number;
  stock_status: 'in_stock' | 'low_stock' | 'out_of_stock';
  image_url: string;
  gallery?: string[];
  sizes?: string[];
  colors?: string[];
  is_active: boolean;
  is_new?: boolean;
  is_new_post?: boolean;
  is_boosting?: boolean;
  is_top_selling?: boolean;
  sales_count?: number;
  is_verified?: boolean;
  unit?: string;
  rating?: number;
  sort_order?: number;
  is_placement_top?: boolean;
  display_placement?: 'top' | 'bottom' | 'keep' | 'custom';
  split_gallery_as_serial_products?: boolean;
  serial_codes?: string[];
  post_group_key?: string | null;
}

export interface CategoryItem {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  is_active?: boolean;
}

// Fast two-tier cache (in-memory + localStorage) for instant category/list loading
const PRODUCTS_CACHE_KEY = 'bexo_products_fast_cache_v8';
const PRODUCT_COUNT_CACHE_KEY = 'bexo_products_total_count_v2';
const CATEGORY_COUNTS_VERSIONED_KEY = 'bexo_category_counts_v2';
const CATEGORY_COUNTS_ADMIN_VERSIONED_KEY = 'bexo_admin_category_counts_v2';

function hasMissingPrice(items: Array<{ reseller_price?: number }>): boolean {
  return items.some((p) => !(Number(p?.reseller_price) > 0));
}

function loadInitialProductsCache(): AdminProductItem[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    localStorage.removeItem('bexo_products_fast_cache_v4');
    localStorage.removeItem('bexo_products_fast_cache_v5');
    localStorage.removeItem('bexo_products_fast_cache_v6');
    localStorage.removeItem('bexo_products_fast_cache_v7');
    const raw = localStorage.getItem(PRODUCTS_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const items = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.items) ? parsed.items : [];
      // A list saved without prices (guest visit or failed price call) must not be reused.
      if (items.length > 0 && !hasMissingPrice(items)) {
        return resolveDuplicateBatchSerialSkus(
          items.slice(0, DEFAULT_PRODUCTS_PAGE_SIZE).map((p: AdminProductItem) => ({
            ...p,
            image_url: getHdProductImageUrl(p.image_url),
            gallery: Array.isArray(p.gallery)
              ? p.gallery.map((g) => getHdProductImageUrl(g)).filter(Boolean)
              : []
          }))
        );
      }
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

let memoryProductsCache: AdminProductItem[] = loadInitialProductsCache();
const pageMemoryCache = new Map<string, { products: AdminProductItem[]; totalCount: number; hasMore: boolean; nextCursor?: string | null; savedAt: number; version?: number }>();
const productDetailMemoryCache = new Map<string, { product: AdminProductItem | null; savedAt: number; version?: number }>();
const productBatchSiblingsCache = new Map<string, { siblings: Array<{ id: string; name: string; image_url: string; code?: string; reseller_price: number; created_at?: string; sort_order?: number }>; savedAt: number; version?: number }>();
const productCardPhotosCache = new Map<string, { photos: ProductCardPhotoItem[]; savedAt: number; version?: number }>();
let searchableIndexCache: { products: AdminProductItem[]; savedAt: number; version?: number } | null = null;
let pendingPublicFetchPromise: Promise<{ products: AdminProductItem[]; error?: string }> | null = null;

if (typeof window !== 'undefined') {
  window.addEventListener('bexo_versioned_cache_invalidated', (ev: Event) => {
    const key = (ev as CustomEvent)?.detail?.key;
    if (key === 'products' || key === 'categories') {
      try {
        localStorage.removeItem(CATEGORY_COUNTS_VERSIONED_KEY);
        localStorage.removeItem(CATEGORY_COUNTS_ADMIN_VERSIONED_KEY);
      } catch {}
    }
    if (key === 'products') {
      pageMemoryCache.clear();
      productDetailMemoryCache.clear();
      productBatchSiblingsCache.clear();
      productCardPhotosCache.clear();
      searchableIndexCache = null;
      memoryProductsCache = [];
      try {
        localStorage.removeItem(PRODUCTS_CACHE_KEY);
        localStorage.removeItem(PRODUCT_COUNT_CACHE_KEY);
      } catch {}
    }
  });
}

export function clearProductQueryCaches(options?: {
  skipQueryInvalidation?: boolean;
  skipEventDispatch?: boolean;
}) {
  pageMemoryCache.clear();
  productDetailMemoryCache.clear();
  productBatchSiblingsCache.clear();
  productCardPhotosCache.clear();
  searchableIndexCache = null;
  memoryProductsCache = [];
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(PRODUCTS_CACHE_KEY);
      localStorage.removeItem(PRODUCT_COUNT_CACHE_KEY);
      localStorage.removeItem(CATEGORY_COUNTS_VERSIONED_KEY);
      localStorage.removeItem(CATEGORY_COUNTS_ADMIN_VERSIONED_KEY);
    }
  } catch {}
  invalidateVersionedCache('products', options);
}

// After sign-in, drop anything cached while prices were hidden.
if (typeof window !== 'undefined' && isSupabaseConfigured()) {
  supabase.auth.onAuthStateChange((event, session) => {
    if (event !== 'SIGNED_IN' || !session) return;
    const stale =
      Array.from(pageMemoryCache.values()).some((e) => hasMissingPrice(e.products)) ||
      Array.from(productDetailMemoryCache.values()).some((e) => e.product && hasMissingPrice([e.product])) ||
      hasMissingPrice(memoryProductsCache);
    // Deferred: Supabase calls inside this callback can deadlock the auth lock.
    if (stale) setTimeout(() => clearProductQueryCaches(), 0);
  });
}

export function canonicalProductImageKey(rawUrl?: string | null): string {
  const canonical = normalizeProductSourceImageUrl(rawUrl || '');
  if (!canonical) return '';
  const clean = canonical.trim();
  try {
    const u = new URL(clean, 'https://bexobd.online');
    if (
      (u.pathname.includes('/api/image-proxy') ||
        u.pathname.includes('/api/media/') ||
        u.hostname.includes('wsrv.nl')) &&
      u.searchParams.get('url')
    ) {
      return canonicalProductImageKey(u.searchParams.get('url'));
    }
    const basePath = u.pathname.replace('/render/image/public/', '/object/public/');
    const idParam = u.searchParams.get('id');
    const originPart = clean.startsWith('http://') || clean.startsWith('https://') ? u.origin : '';
    return `${originPart}${basePath}${idParam ? `?id=${idParam}` : ''}`.toLowerCase();
  } catch {}
  return clean.split('?')[0].toLowerCase();
}

export function getExactProductDedupKey(item: {
  name?: string | null;
  reseller_price?: number | string | null;
  image_url?: string | null;
  colors?: string[] | null;
}): string {
  const normName = String(item.name || '').trim().replace(/\s+/g, ' ').toLowerCase();
  const price = Math.round(Number(item.reseller_price || 0));
  const imgKey = canonicalProductImageKey(item.image_url);
  const colorsKey = Array.isArray(item.colors)
    ? [...item.colors].map((c) => String(c || '').trim().toLowerCase()).filter((c) => c && c !== 'default').sort().join(',')
    : '';
  return `${normName}|${price}|${imgKey}|${colorsKey}`;
}

/**
 * Removes ONLY exact duplicate clone listings (same title + same primary photo + same price + same color tags).
 * Preserves ALL color/photo variants as separate listings.
 */
export function deduplicateExactProductListings<
  T extends {
    id?: string | null;
    name?: string | null;
    reseller_price?: number | string | null;
    image_url?: string | null;
    colors?: string[] | null;
  }
>(items: T[]): T[] {
  if (!Array.isArray(items) || items.length <= 1) return items;
  const seen = new Set<string>();
  const result: T[] = [];
  for (const item of items) {
    const normName = String(item.name || '').trim();
    const imgKey = canonicalProductImageKey(item.image_url);
    if (!normName || !imgKey) {
      result.push(item);
      continue;
    }
    const key = getExactProductDedupKey(item);
    if (!seen.has(key)) {
      seen.add(key);
      result.push(item);
    }
  }
  return result;
}

export function getCachedProducts(): AdminProductItem[] {
  return memoryProductsCache;
}

export function setCachedProducts(products: AdminProductItem[]) {
  if (!Array.isArray(products)) return;
  const resolved = resolveDuplicateBatchSerialSkus(products);
  const sorted = [...resolved].sort((a, b) => {
    const orderDiff = (b.sort_order ?? 0) - (a.sort_order ?? 0);
    if (orderDiff !== 0) return orderDiff;
    return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
  });
  const lightweight = sorted.slice(0, DEFAULT_PRODUCTS_PAGE_SIZE).map((p) => {
    const { cost_price: _omitCost, ...safeItem } = p;
    return {
      ...safeItem,
      image_url: safeItem.image_url && safeItem.image_url.length > 20000 ? '' : safeItem.image_url,
      gallery: Array.isArray(safeItem.gallery)
        ? safeItem.gallery.filter((g) => typeof g === 'string' && g.length <= 20000)
        : []
    };
  });
  if (lightweight.length > 0 && hasMissingPrice(lightweight)) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(PRODUCTS_CACHE_KEY);
      }
    } catch {
      // ignore storage errors
    }
    return;
  }
  memoryProductsCache = sorted;
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(PRODUCTS_CACHE_KEY, JSON.stringify(lightweight));
  } catch {
    // ignore quota errors; memoryProductsCache still holds data
  }
}

const BENGALI_DIGITS_MAP: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9'
};

export function normalizeProductCodeDigits(raw?: string | null): string {
  return String(raw || '')
    .trim()
    .replace(/^#/, '')
    .replace(/[০-৯]/g, d => BENGALI_DIGITS_MAP[d] || d);
}

const serialCodeCollator = new Intl.Collator('en', {
  numeric: true,
  sensitivity: 'base'
});

/**
 * Natural serial-by-serial comparator for product codes (e.g. 1, 2, 10 or PRD-101, PRD-102).
 * Coded products always appear before uncoded products in ascending serial order.
 */
export function compareProductCodesSerial(aCode?: string | null, bCode?: string | null): number {
  const cleanA = normalizeProductCodeDigits(aCode);
  const cleanB = normalizeProductCodeDigits(bCode);

  if (!cleanA && !cleanB) return 0;
  if (!cleanA) return 1;
  if (!cleanB) return -1;

  const matchA = cleanA.match(/^(.*?)(\d+)$/);
  const matchB = cleanB.match(/^(.*?)(\d+)$/);

  if (matchA && matchB) {
    const prefixA = matchA[1].trim().toUpperCase();
    const prefixB = matchB[1].trim().toUpperCase();
    if (prefixA === prefixB) {
      const numA = Number(matchA[2]);
      const numB = Number(matchB[2]);
      if (numA !== numB) return numA - numB;
    }
  }

  return serialCodeCollator.compare(cleanA, cleanB);
}

function getBatchImageComparisonKey(url?: string | null): string {
  const hd = getHdProductImageUrl(url);
  if (!hd) return '';
  return canonicalProductImageKey(hd) || hd.trim().toLowerCase();
}

/**
 * Computes a normalized batch key for products sharing the exact same multi-photo gallery.
 */
export function getGalleryBatchKey(gallery?: string[] | null): string {
  if (!Array.isArray(gallery) || gallery.length <= 1) return '';
  const unique = Array.from(
    new Set(gallery.map((img) => getBatchImageComparisonKey(img)).filter(Boolean))
  );
  if (unique.length <= 1) return '';
  return unique.sort().join('|');
}

/**
 * Increments a product code by +1 sequentially (e.g. "150311" -> "150312", "PRD-1001" -> "PRD-1002"),
 * skipping any already-used codes in `usedUpper`.
 */
function allocateNextSequentialCode(
  seedCode: string,
  usedUpper: Set<string>,
  preserveSeedIfUnused = false
): string {
  const cleanSeed = normalizeProductCodeDigits(seedCode);
  if (preserveSeedIfUnused && cleanSeed && !usedUpper.has(cleanSeed.toUpperCase())) {
    usedUpper.add(cleanSeed.toUpperCase());
    return cleanSeed;
  }

  const match = cleanSeed.match(/^(.*?)(\d+)$/);
  if (match) {
    const prefix = match[1];
    let numVal = Number(match[2]) + (preserveSeedIfUnused ? 0 : 1);
    const padWidth = Math.max(match[2].length, String(numVal).length);
    let candidate = `${prefix}${String(numVal).padStart(padWidth, '0')}`;
    while (usedUpper.has(candidate.toUpperCase())) {
      numVal += 1;
      candidate = `${prefix}${String(numVal).padStart(padWidth, '0')}`;
    }
    usedUpper.add(candidate.toUpperCase());
    return candidate;
  }

  const base = cleanSeed || 'PRD';
  let suffixNum = 2;
  let candidate = `${base}-${suffixNum}`;
  while (usedUpper.has(candidate.toUpperCase())) {
    suffixNum += 1;
    candidate = `${base}-${suffixNum}`;
  }
  usedUpper.add(candidate.toUpperCase());
  return candidate;
}

/**
 * Deterministically resolves duplicate batch SKU codes (e.g. 5 variant rows sharing "150311")
 * into unique +1 sequential serial SKUs ("150311", "150312", "150313", "150314", "150315")
 * while keeping every single unique SKU untouched.
 */
export function resolveDuplicateBatchSerialSkus<
  T extends { id: string; code?: string | null; created_at?: string | null; sort_order?: number | null }
>(items: T[]): T[] {
  if (!Array.isArray(items) || items.length === 0) return items;

  const groupsByUpper = new Map<string, T[]>();
  const usedUpper = new Set<string>();

  for (const item of items) {
    const clean = normalizeProductCodeDigits(item.code);
    const upper = clean.toUpperCase();
    if (!upper) continue;
    usedUpper.add(upper);
    const list = groupsByUpper.get(upper);
    if (list) {
      list.push(item);
    } else {
      groupsByUpper.set(upper, [item]);
    }
  }

  const resolvedById = new Map<string, string>();

  for (const [, group] of groupsByUpper.entries()) {
    if (group.length <= 1) continue;

    const sortedGroup = [...group].sort((a, b) => {
      const timeDiff = new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime();
      if (timeDiff !== 0) return timeDiff;
      const sortDiff = (b.sort_order ?? 0) - (a.sort_order ?? 0);
      if (sortDiff !== 0) return sortDiff;
      return String(a.id).localeCompare(String(b.id));
    });

    // First image keeps the base serial code (e.g. 150311), subsequent images increment +1 (150312, 150313...)
    const firstCode = normalizeProductCodeDigits(sortedGroup[0].code);
    resolvedById.set(sortedGroup[0].id, firstCode);

    let prevCode = firstCode;
    for (let i = 1; i < sortedGroup.length; i++) {
      const nextCode = allocateNextSequentialCode(prevCode, usedUpper, false);
      resolvedById.set(sortedGroup[i].id, nextCode);
      prevCode = nextCode;
    }
  }

  if (resolvedById.size === 0) return items;

  return items.map(item =>
    resolvedById.has(item.id)
      ? { ...item, code: resolvedById.get(item.id)! }
      : item
  );
}

/**
 * Generates an array of strictly unique, consecutive +1 serial-by-serial SKU codes
 * (e.g. starting at 150311 -> 150311, 150312, 150313, 150314, 150315).
 */
export function generateSerialProductCodeBatch(
  count: number,
  options: {
    startCode?: string;
    extraCodes?: string[];
  } = {}
): string[] {
  const safeCount = Math.max(0, Math.floor(count));
  if (safeCount === 0) return [];

  const allCodes = [
    ...getCachedProducts().map(p => p.code || ''),
    ...(options.extraCodes || [])
  ]
    .map(c => normalizeProductCodeDigits(c))
    .filter(Boolean);

  const usedUpper = new Set(allCodes.map(c => c.toUpperCase()));
  const rawStart = normalizeProductCodeDigits(options.startCode);

  let seedCode = 'PRD-1001';
  if (rawStart) {
    seedCode = rawStart;
  } else {
    const prefixCounts = new Map<string, { count: number; maxNum: number; maxPad: number }>();

    for (const code of allCodes) {
      const match = code.match(/^(.*?)(\d+)$/);
      if (!match) continue;
      const prefix = match[1].toUpperCase();
      const digits = match[2];
      const numVal = Number(digits);
      if (!Number.isFinite(numVal)) continue;

      const current = prefixCounts.get(prefix) || { count: 0, maxNum: 0, maxPad: 0 };
      current.count += 1;
      if (numVal > current.maxNum) current.maxNum = numVal;
      if (digits.length > current.maxPad) current.maxPad = digits.length;
      prefixCounts.set(prefix, current);
    }

    if (prefixCounts.size > 0) {
      let chosenPrefix = 'PRD-';
      let chosenStats = { count: -1, maxNum: 1000, maxPad: 4 };
      for (const [prefix, stats] of prefixCounts.entries()) {
        if (
          stats.count > chosenStats.count ||
          (stats.count === chosenStats.count && stats.maxNum > chosenStats.maxNum)
        ) {
          chosenPrefix = prefix;
          chosenStats = stats;
        }
      }
      const nextNum = chosenStats.maxNum + 1;
      const padWidth = Math.max(chosenStats.maxPad, String(nextNum).length);
      seedCode = `${chosenPrefix}${String(nextNum).padStart(padWidth, '0')}`;
    }
  }

  const batch: string[] = [];
  let currentSeed = seedCode;
  for (let i = 0; i < safeCount; i++) {
    const allocated = allocateNextSequentialCode(currentSeed, usedUpper, i === 0);
    batch.push(allocated);
    currentSeed = allocated;
  }

  return batch;
}

/**
 * Computes the next sequential serial-by-serial product code from existing codes.
 */
export function generateNextSerialProductCode(extraCodes: string[] = []): string {
  return generateSerialProductCodeBatch(1, { extraCodes })[0] || 'PRD-1001';
}

/**
 * Fetches all live product codes from Supabase (merged with cache) and returns +1 serial codes.
 */
export async function fetchNextSerialProductCodeBatch(
  count: number,
  preferredStartCode?: string
): Promise<string[]> {
  const safeCount = Math.max(1, Math.floor(count || 1));
  if (isSupabaseConfigured()) {
    try {
      const { data: rpcCodes, error: rpcErr } = await supabase.rpc('allocate_product_sku_batch', {
        p_count: safeCount,
        p_preferred_start: preferredStartCode?.trim() || null,
      });
      if (!rpcErr && Array.isArray(rpcCodes) && rpcCodes.length > 0) {
        return rpcCodes.map((c: any) => String(c));
      }
      if (rpcErr && !isMissingRpcError(rpcErr)) {
        console.warn('allocate_product_sku_batch RPC error:', rpcErr.message);
      }
    } catch {
      // Fallback below only if Phase 2 RPC is not yet deployed
    }
  }

  const dbCodes: string[] = [];
  if (isSupabaseConfigured()) {
    try {
      const { data } = await supabase
        .from('products')
        .select('code')
        .not('code', 'is', null)
        .order('created_at', { ascending: false })
        .limit(300);
      if (Array.isArray(data)) {
        data.forEach((row: any) => {
          if (row?.code) dbCodes.push(String(row.code));
        });
      }
    } catch {
      // fallback to cached products
    }
  }
  return generateSerialProductCodeBatch(safeCount, {
    startCode: preferredStartCode,
    extraCodes: dbCodes
  });
}

/**
 * Fetches all live product codes from Supabase (merged with cache) and returns the next serial code.
 */
export async function fetchNextSerialProductCode(): Promise<string> {
  const batch = await fetchNextSerialProductCodeBatch(1);
  return batch[0] || 'PRD-1001';
}

/**
 * Universal Category Resolver:
 * Deterministically resolves Main Category and Subcategory IDs and Bengali names
 * from database category records, slugs, or fallback strings.
 */
export function resolveCategoryHierarchy(params: {
  categoryId?: string | null;
  categoryRecord?: { id?: string; name?: string; slug?: string; description?: string | null } | null;
  mainId?: string;
  mainName?: string;
  subId?: string;
  subName?: string;
  legacyCategoryName?: string;
  productSlug?: string;
}): {
  main_category_id: string;
  main_category_name: string;
  subcategory_id: string;
  subcategory_name: string;
} {
  const { categoryId, categoryRecord, mainId, mainName, subId, subName, legacyCategoryName, productSlug } = params;
  const allCategories = getAllMergedCategories([]);

  // 0. Instant match from cached categories UUID map (replaces embedded categories(*) SQL join)
  const cachedResolved = resolveCategoryFromCache(categoryId, legacyCategoryName, productSlug);
  if (cachedResolved && cachedResolved.mainId) {
    return {
      main_category_id: cachedResolved.mainId,
      main_category_name: cachedResolved.mainName,
      subcategory_id: cachedResolved.subId || 'general',
      subcategory_name: cachedResolved.subName || cachedResolved.mainName
    };
  }

  // 1. Direct categoryRecord if provided locally
  if (categoryRecord) {
    let desc: any = {};
    try {
      desc = typeof categoryRecord.description === 'string'
        ? JSON.parse(categoryRecord.description || '{}')
        : (categoryRecord.description || {});
    } catch {
      desc = {};
    }

    // 1a. If description contains structured JSON with main_id and sub_id
    if (desc.main_id) {
      const matchedMain = allCategories.find(c => c.id === desc.main_id);
      if (matchedMain) {
        const matchedSub = matchedMain.subcategories.find(s => 
          s.id === desc.sub_id || 
          s.slug === desc.sub_id || 
          s.id === categoryRecord.slug ||
          s.slug === categoryRecord.slug ||
          s.name === desc.sub_name || 
          s.name === categoryRecord.name
        );
        if (matchedSub) {
          return {
            main_category_id: matchedMain.id,
            main_category_name: matchedMain.nameBn,
            subcategory_id: matchedSub.id,
            subcategory_name: matchedSub.name
          };
        }
      }
    }

    // 1b. Direct match by slug or name in any main category's subcategories
    for (const main of allCategories) {
      const matchedSub = main.subcategories.find(s => 
        s.id === categoryRecord.slug || 
        s.slug === categoryRecord.slug || 
        s.id === categoryRecord.id ||
        s.name === categoryRecord.name
      );
      if (matchedSub) {
        return {
          main_category_id: main.id,
          main_category_name: main.nameBn,
          subcategory_id: matchedSub.id,
          subcategory_name: matchedSub.name
        };
      }
    }

    // 1c. If categoryRecord.slug starts with main.id
    for (const main of allCategories) {
      if (categoryRecord.slug && categoryRecord.slug.startsWith(main.id)) {
        const matchedSub = main.subcategories.find(s => 
          categoryRecord.slug?.includes(s.id) || 
          categoryRecord.slug?.includes(s.slug) || 
          s.name === categoryRecord.name
        );
        if (matchedSub) {
          return {
            main_category_id: main.id,
            main_category_name: main.nameBn,
            subcategory_id: matchedSub.id,
            subcategory_name: matchedSub.name
          };
        }
      }
    }
  }

  // 2. Explicit mainId and subId provided — NEVER silently fall back to DEFAULT_MAIN_CATEGORIES[0]
  if (mainId) {
    const matchedMain = allCategories.find(c => c.id === mainId || c.nameBn === mainId || c.name === mainId);
    if (matchedMain) {
      if (subId) {
        const matchedSub = matchedMain.subcategories.find(
          s => s.id === subId || s.slug === subId || s.name === subName || s.name === subId
        );
        return {
          main_category_id: matchedMain.id,
          main_category_name: matchedMain.nameBn,
          subcategory_id: matchedSub ? matchedSub.id : subId,
          subcategory_name: matchedSub ? matchedSub.name : (subName || subId)
        };
      }
      const firstSub = matchedMain.subcategories[0];
      return {
        main_category_id: matchedMain.id,
        main_category_name: matchedMain.nameBn,
        subcategory_id: firstSub ? firstSub.id : 'general',
        subcategory_name: firstSub ? firstSub.name : 'সাধারণ'
      };
    }

    // Stale cache does not yet contain this explicitly selected main category: preserve it verbatim
    return {
      main_category_id: mainId,
      main_category_name: mainName || mainId,
      subcategory_id: subId || 'general',
      subcategory_name: subName || (subId ? subId : 'সাধারণ')
    };
  }

  // 3. Match from productSlug
  if (productSlug) {
    for (const main of allCategories) {
      if (productSlug.includes(main.id)) {
        const matchedSub = main.subcategories.find(s => 
          productSlug.includes(s.id) || 
          productSlug.includes(s.slug) || 
          (categoryRecord?.name && s.name === categoryRecord.name)
        );
        if (matchedSub) {
          return {
            main_category_id: main.id,
            main_category_name: main.nameBn,
            subcategory_id: matchedSub.id,
            subcategory_name: matchedSub.name
          };
        }
      }
    }
  }

  // 4. Check legacyCategoryName fallback
  if (legacyCategoryName) {
    for (const main of allCategories) {
      const matchedSub = main.subcategories.find(s => s.name === legacyCategoryName || legacyCategoryName.includes(s.name));
      if (matchedSub) {
        return {
          main_category_id: main.id,
          main_category_name: main.nameBn,
          subcategory_id: matchedSub.id,
          subcategory_name: matchedSub.name
        };
      }
      if (main.nameBn === legacyCategoryName || legacyCategoryName.includes(main.nameBn)) {
        return {
          main_category_id: main.id,
          main_category_name: main.nameBn,
          subcategory_id: main.subcategories[0]?.id || 'general',
          subcategory_name: main.subcategories[0]?.name || 'সাধারণ'
        };
      }
    }
  }

  // 5. Never silently misclassify an existing DB product into DEFAULT_MAIN_CATEGORIES[0]
  // when its categoryId/productSlug wasn't found in a stale cache.
  if (categoryId || productSlug || categoryRecord) {
    return {
      main_category_id: 'uncategorized',
      main_category_name: 'অশ্রেণীভুক্ত',
      subcategory_id: 'uncategorized',
      subcategory_name: 'অশ্রেণীভুক্ত'
    };
  }

  // Default fallback only when no category hint was supplied at all
  const defaultMain = allCategories[0] || DEFAULT_MAIN_CATEGORIES[0];
  const defaultSub = defaultMain?.subcategories?.[0] || DEFAULT_MAIN_CATEGORIES[0]?.subcategories?.[0];

  return {
    main_category_id: defaultMain?.id || 'zz-1788871822316',
    main_category_name: defaultMain?.nameBn || 'ছেলেদের পোশাক',
    subcategory_id: defaultSub?.id || 'zz-1788871822316---1790764656191',
    subcategory_name: defaultSub?.name || 'বেসিক টিশার্ট'
  };
}

/**
 * Fetch all categories from Supabase
 */
export async function fetchCategories(): Promise<CategoryItem[]> {
  try {
    if (!isSupabaseConfigured()) return [];
    
    const { data, error } = await supabase
      .from('categories')
      .select('id, name, slug, sort_order, is_active')
      .order('sort_order', { ascending: true });

    if (error) {
      console.warn('Error fetching categories from Supabase:', error.message);
      return [];
    }

    return (data || []) as CategoryItem[];
  } catch (err) {
    console.error('Failed to fetch categories:', err);
    return [];
  }
}

/**
 * Helper to find or create a category in Supabase to obtain its valid UUID.
 * Maps composite slug `${mainId}--${subId}` (or existing subId if already prefixed) and JSON metadata in description.
 */
export async function findOrCreateCategoryWithError(
  mainId: string,
  subId: string,
  mainName: string,
  subName: string
): Promise<{ id: string | null; error?: string }> {
  if (!isSupabaseConfigured()) {
    return { id: null, error: 'ডাটাবেজ সংযোগ কনফিগার করা নেই।' };
  }

  const cleanMain = (mainId || '').trim();
  const cleanSub = (subId || 'general').trim();
  if (!cleanMain || cleanMain === 'uncategorized') {
    return { id: null, error: 'সঠিক মেইন ক্যাটাগরি নির্বাচন করুন।' };
  }

  const safeMain = toSafeAsciiSlugPart(cleanMain, 'cat');
  const safeSub = toSafeAsciiSlugPart(cleanSub, 'sub');
  const compositeSlug = (
    cleanSub.startsWith(`${cleanMain}--`) || cleanSub.startsWith(`${cleanMain}---`)
      ? cleanSub
      : `${safeMain}--${safeSub}`
  ).substring(0, 160);

  const metadataDesc = JSON.stringify({
    main_id: cleanMain,
    main_name: mainName || cleanMain,
    sub_id: cleanSub,
    sub_name: subName || mainName || 'সাধারণ'
  });

  const slugCandidates = Array.from(new Set([cleanSub, compositeSlug].filter(Boolean)));
  const orFilter = slugCandidates.map((s) => `slug.eq."${s.replace(/"/g, '')}"`).join(',');

  try {
    // 1. Try to find existing category strictly by slug candidates (never global name.eq which collides across main categories)
    const { data: existing, error: selectErr } = await supabase
      .from('categories')
      .select('id, name, slug')
      .or(orFilter)
      .limit(1);

    if (selectErr) {
      return {
        id: null,
        error: isRlsOrPermissionError(selectErr)
          ? `ক্যাটাগরি যাচাইয়ের অনুমতি নেই (RLS: ${selectErr.message})।`
          : `ক্যাটাগরি খুঁজে পেতে সমস্যা হয়েছে (${selectErr.message})।`
      };
    }

    if (existing && existing.length > 0 && existing[0].id) {
      registerCategoryUuidMapping({
        id: existing[0].id,
        name: subName || existing[0].name,
        slug: existing[0].slug || compositeSlug,
        mainId: cleanMain,
        mainName,
        subId: cleanSub,
        subName: subName || existing[0].name,
      });
      return { id: existing[0].id };
    }

    // 2. Try inserting new category with admin/sub-admin context
    const { data: inserted, error: insertErr } = await supabase
      .from('categories')
      .insert([{
        name: subName || mainName || cleanSub,
        slug: compositeSlug,
        description: metadataDesc,
        is_active: true,
        sort_order: 1
      }])
      .select('id, slug')
      .single();

    if (!insertErr && inserted?.id) {
      registerCategoryUuidMapping({
        id: inserted.id,
        name: subName || mainName || cleanSub,
        slug: inserted.slug || compositeSlug,
        mainId: cleanMain,
        mainName,
        subId: cleanSub,
        subName: subName || mainName || cleanSub,
      });
      await refreshCacheVersionAfterMutation('categories');
      return { id: inserted.id };
    }

    // If concurrent creation triggered unique slug error, re-select once before failing
    if (insertErr && isUniqueViolationError(insertErr)) {
      const { data: retryExisting } = await supabase
        .from('categories')
        .select('id, name, slug')
        .or(orFilter)
        .limit(1);
      if (retryExisting && retryExisting.length > 0 && retryExisting[0].id) {
        registerCategoryUuidMapping({
          id: retryExisting[0].id,
          name: subName || retryExisting[0].name,
          slug: retryExisting[0].slug || compositeSlug,
          mainId: cleanMain,
          mainName,
          subId: cleanSub,
          subName: subName || retryExisting[0].name,
        });
        return { id: retryExisting[0].id };
      }
    }

    if (insertErr) {
      return {
        id: null,
        error: isRlsOrPermissionError(insertErr)
          ? `নতুন ক্যাটাগরি সংরক্ষণের অনুমতি নেই (RLS/Permission: ${insertErr.message})। সাব-অ্যাডমিন পারমিশন চেক করুন।`
          : `নির্বাচিত ক্যাটাগরি ডাটাবেজে তৈরি করা যায়নি (${insertErr.message})।`
      };
    }
  } catch (e: any) {
    console.warn('findOrCreateCategoryWithError exception:', e);
    return {
      id: null,
      error: `ক্যাটাগরি নির্ধারণ করতে সমস্যা হয়েছে (${e?.message || 'অজানা ত্রুটি'})।`
    };
  }

  // Do not assign a random/arbitrary category on failure to prevent category mismatch
  return { id: null, error: 'নির্বাচিত ক্যাটাগরিটি ডাটাবেজে নির্ধারণ করা যায়নি। অনুগ্রহ করে ক্যাটাগরি রিফ্রেশ করে আবার চেষ্টা করুন।' };
}

export async function findOrCreateCategory(
  mainId: string,
  subId: string,
  mainName: string,
  subName: string
): Promise<string | null> {
  const res = await findOrCreateCategoryWithError(mainId, subId, mainName, subName);
  return res.id;
}

/**
 * Fetch all products for Global Admin (includes active and inactive)
 */

function parseRawGalleryList(rawGallery: unknown): string[] {
  if (!rawGallery) return [];
  const out: string[] = [];
  const add = (val: unknown) => {
    if (typeof val !== 'string') return;
    const trimmed = val.trim();
    if (trimmed && !out.includes(trimmed)) out.push(trimmed);
  };
  if (Array.isArray(rawGallery)) {
    for (const item of rawGallery) {
      add(typeof item === 'string' ? item : (item as { url?: unknown })?.url);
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
            add(typeof item === 'string' ? item : (item as { url?: unknown })?.url);
          }
          return out;
        }
      } catch {
        // fall through
      }
    }
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      const inner = trimmed.slice(1, -1).trim();
      const tokens = inner.match(/"(?:[^"\\]|\\.)*"|[^,]+/g) || [];
      for (const token of tokens) {
        add(token.trim().replace(/^"|"$/g, '').replace(/\\"/g, '"').replace(/\\\\/g, '\\'));
      }
      return out;
    }
    if (/[\r\n]/.test(trimmed) || /,\s*(?:https?:\/\/|\/|data:|blob:)/i.test(trimmed)) {
      for (const part of trimmed.split(/[\r\n]+|,(?=\s*(?:https?:\/\/|\/|data:|blob:))/i)) {
        add(part);
      }
      return out;
    }
    add(trimmed);
  }
  return out;
}

export function rowToAdminProduct(
  row: any,
  options: { useHdImages?: boolean } = {}
): AdminProductItem {
  const cachedCat = resolveCategoryFromCache(row.category_id, row.category_name, row.slug);
  const catInfo = resolveCategoryHierarchy({
    categoryId: row.category_id,
    categoryRecord: row.categories,
    legacyCategoryName: row.category_name,
    productSlug: row.slug
  });

  // Always preserve full-resolution image/gallery URLs on data objects;
  // small UI tables/avatars can opt into thumbnails strictly at render time.
  const formatImg = options.useHdImages === false
    ? (u: string) => getThumbnailProductImageUrl(u, 400)
    : (u: string) => getHdProductImageUrl(u);

  const displayImageUrl = formatImg(row.image_url);
  const rawGalleryList = parseRawGalleryList(row.gallery);
  const displayGallery: string[] = [];
  if (displayImageUrl) displayGallery.push(displayImageUrl);
  for (const img of rawGalleryList) {
    const formatted = formatImg(img);
    if (formatted && !displayGallery.includes(formatted)) {
      displayGallery.push(formatted);
    }
  }

  const item: AdminProductItem = {
    id: row.id,
    name: row.name,
    slug: row.slug,
    code: row.code ? String(row.code).trim() : '',
    category_id: row.category_id,
    main_category_id: catInfo.main_category_id,
    main_category_name: catInfo.main_category_name,
    subcategory_id: catInfo.subcategory_id,
    subcategory_name: catInfo.subcategory_name,
    category_name: catInfo.main_category_name,
    sub_category: catInfo.subcategory_name,
    categoryId: catInfo.main_category_id,
    subcategoryId: catInfo.subcategory_id,
    subcategoryName: catInfo.subcategory_name,
    stock_count: row.stock_quantity ?? 100,
    delivery_inside: row.delivery_inside ?? getCachedSiteSocialSettings().delivery_dhaka,
    delivery_outside: row.delivery_outside ?? getCachedSiteSocialSettings().delivery_outside,
    description: row.description || '',
    reseller_price: Number(row.reseller_price || 0),
    regular_price: Number(row.regular_price || 0),
    stock_quantity: row.stock_quantity ?? 0,
    stock_status: row.stock_status || 'in_stock',
    image_url: displayImageUrl,
    gallery: displayGallery,
    sizes: Array.isArray(row.sizes)
      ? row.sizes.map((s: any) => String(s).trim()).filter(Boolean)
      : typeof row.sizes === 'string' && row.sizes.trim()
      ? row.sizes.replace(/^\{|\}$/g, '').split(',').map((s: string) => s.replace(/^"|"$/g, '').trim()).filter(Boolean)
      : [],
    colors: (Array.isArray(row.colors)
      ? row.colors.map((c: any) => String(c).trim())
      : typeof row.colors === 'string' && row.colors.trim()
      ? row.colors.replace(/^\{|\}$/g, '').split(',').map((c: string) => c.replace(/^"|"$/g, '').trim())
      : []
    ).filter((c: string) => Boolean(c) && c.toLowerCase() !== 'default'),
    is_active: row.is_active ?? true,
    is_new: row.is_new,
    is_boosting: row.is_boosting,
    is_saas: row.is_saas,
    is_verified: row.is_verified,
    is_admin_uploaded: true,
    unit: row.unit,
    rating: row.rating != null ? Number(row.rating) : undefined,
    is_top_selling: row.is_top_selling,
    sales_count: row.sales_count !== undefined && row.sales_count !== null ? Number(row.sales_count) : 0,
    sort_order: row.sort_order !== undefined && row.sort_order !== null ? Number(row.sort_order) : 0,
    ...(row.post_group_key !== undefined && row.post_group_key !== null && String(row.post_group_key).trim() !== ''
      ? { post_group_key: String(row.post_group_key).trim() }
      : {}),
    created_at: row.created_at,
    updated_at: row.updated_at || row.created_at,
    categories: row.categories || (cachedCat ? { id: cachedCat.id, name: cachedCat.name, slug: cachedCat.slug } : null)
  };

  if (row.cost_price !== undefined) {
    item.cost_price = Number(row.cost_price || 0);
  }

  return item;
}

export interface FetchProductsPageOptions {
  page?: number;
  pageSize?: number;
  cursor?: string | null;
  filter?: 'all' | 'new' | 'boosting' | 'top-selling' | 'stockout';
  mainCategoryId?: string | null;
  subcategoryId?: string | null;
  subcategorySlug?: string | null;
  subcategoryName?: string | null;
  search?: string;
  sortBy?: 'default' | 'code_serial' | 'newest' | 'oldest' | 'name' | 'popular' | 'most_ordered' | 'price_low' | 'price_high' | 'profit';
  statusFilter?: 'all' | 'active' | 'inactive';
  stockFilter?: ProductStockFilter;
  isActiveOnly?: boolean;
  includeFeedFields?: boolean;
  forceRefresh?: boolean;
  signal?: AbortSignal;
}

export function getCachedActiveProductCount(): number {
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(PRODUCT_COUNT_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed.count === 'number' && parsed.count > 0) {
          return parsed.count;
        }
      }
    } catch {}
  }
  const cached = getCachedProducts();
  return cached.length > 0 ? cached.length : 0;
}

export async function fetchActiveProductCount(forceRefresh = false): Promise<number> {
  if (!isSupabaseConfigured()) return deduplicateExactProductListings(memoryProductsCache).length;
  return dedupeInFlight(
    forceRefresh ? 'active_product_count_force' : 'active_product_count',
    async () => {
      try {
        const counts = await fetchCategoryProductCounts({ includeInactive: false, forceRefresh });
        if (counts && typeof counts.totalCount === 'number' && counts.totalCount > 0) {
          return counts.totalCount;
        }

        const versions = await getRemoteCacheVersions(forceRefresh);
        const remoteVer = versions?.products;

        if (!forceRefresh && typeof localStorage !== 'undefined') {
          try {
            const raw = localStorage.getItem(PRODUCT_COUNT_CACHE_KEY);
            if (raw) {
              const parsed = JSON.parse(raw);
              const ageOk = parsed?.savedAt && Date.now() - Number(parsed.savedAt) < 5 * 60 * 1000;
              if (
                parsed &&
                typeof parsed.count === 'number' &&
                ageOk &&
                (remoteVer === undefined || parsed.version === remoteVer)
              ) {
                return parsed.count;
              }
            }
          } catch {}
        }

        // Public storefront read path: never fall back to direct Supabase product counts.
        return deduplicateExactProductListings(memoryProductsCache).length;
      } catch {
        return deduplicateExactProductListings(memoryProductsCache).length;
      }
    }
  );
}

/**
 * Fetches accurate per-main-category and per-subcategory product counts via the
 * server-side `get_category_product_counts` Postgres RPC (SECURITY INVOKER, RLS respected).
 * Never downloads product rows over the network.
 */
export async function fetchCategoryProductCounts(options?: {
  includeInactive?: boolean;
  forceRefresh?: boolean;
  preferLiveCategories?: boolean;
}): Promise<CategoryProductCounts> {
  const includeInactive = Boolean(options?.includeInactive);
  const forceRefresh = Boolean(options?.forceRefresh);
  const preferLiveCategories = Boolean(options?.preferLiveCategories ?? includeInactive);
  const storageKey = includeInactive
    ? CATEGORY_COUNTS_ADMIN_VERSIONED_KEY
    : CATEGORY_COUNTS_VERSIONED_KEY;

  if (!isSupabaseConfigured()) {
    const empty: CategoryProductCounts = { mainCounts: {}, subCounts: {}, totalCount: 0, updatedAt: Date.now() };
    return getCategoryProductCountsCache() || empty;
  }

  return dedupeInFlight(
    `category_product_counts_${includeInactive ? 'admin' : 'public'}_${forceRefresh ? 'force' : 'normal'}`,
    async () => {
      try {
        const versions = await getRemoteCacheVersions(false);
        const compositeVersion = `${versions?.products ?? 1}_${versions?.categories ?? 1}`;

        const hasUsableCounts = (c: CategoryProductCounts | null | undefined): c is CategoryProductCounts =>
          Boolean(
            c &&
              (Number(c.totalCount || 0) > 0 ||
                Object.keys(c.subCounts || {}).length > 0 ||
                Object.keys(c.mainCounts || {}).length > 0)
          );

        if (!forceRefresh) {
          const rqCached = queryClient.getQueryData<CategoryProductCounts>(
            QUERY_KEYS.adminCategoryCounts(includeInactive)
          );
          if (
            rqCached &&
            Date.now() - rqCached.updatedAt < ADMIN_STATIC_STALE_TIME_MS &&
            (includeInactive || hasUsableCounts(rqCached))
          ) {
            return rqCached;
          }
        }

        if (!forceRefresh && typeof localStorage !== 'undefined') {
          try {
            const raw = localStorage.getItem(storageKey);
            if (raw) {
              const parsed = JSON.parse(raw);
              const ageOk = parsed?.counts?.updatedAt && Date.now() - Number(parsed.counts.updatedAt) < ADMIN_STATIC_STALE_TIME_MS;
              const versionMatch = versions
                ? parsed.version === compositeVersion && ageOk
                : ageOk;
              if (parsed?.counts && versionMatch && (includeInactive || hasUsableCounts(parsed.counts))) {
                if (!includeInactive) {
                  setCategoryProductCountsCache(parsed.counts);
                }
                queryClient.setQueryData(QUERY_KEYS.adminCategoryCounts(includeInactive), parsed.counts);
                return parsed.counts as CategoryProductCounts;
              }
            }
          } catch {}
        }

        await loadCategoriesFromSupabase(false, { preferLiveSupabase: preferLiveCategories });

        let rows: Array<{ category_id: string | null; product_count?: number | string; count?: number | string }> | null = null;
        if (!includeInactive && !preferLiveCategories) {
          const cfCat = await fetchCloudflareCatalogCategories(forceRefresh);
          if (cfCat && Array.isArray(cfCat.category_counts)) {
            rows = cfCat.category_counts;
          } else {
            // Public storefront read path: serve cached counts only, never hit Supabase RPC.
            const existing = getCategoryProductCountsCache();
            return (
              existing || {
                mainCounts: {},
                subCounts: {},
                totalCount: 0,
                updatedAt: Date.now(),
              }
            );
          }
        }

        if (!rows) {
          let { data: rpcData, error: rpcError } = await supabase.rpc(
            'get_category_product_counts',
            { p_include_inactive: includeInactive }
          );

          // If the DB function was created with zero arguments, retry with no-arg rpc call
          if (rpcError && (rpcError.code === 'PGRST202' || rpcError.code === '42883')) {
            const fallbackRpc = await supabase.rpc('get_category_product_counts');
            rpcData = fallbackRpc.data;
            rpcError = fallbackRpc.error;
          }

          if (rpcError) {
            const msg = String(rpcError.message || '');
            const isMissingRpc =
              rpcError.code === 'PGRST202' ||
              rpcError.code === '42883' ||
              /get_category_product_counts/i.test(msg);
            if (isMissingRpc && !missingCountsRpcWarned) {
              missingCountsRpcWarned = true;
              console.warn(
                '[fetchCategoryProductCounts] Postgres RPC `get_category_product_counts` not found — run supabase/admin-egress-optimization.sql in Supabase SQL Editor. Using cached counts without downloading all products.'
              );
            }
            throw rpcError;
          }

          rows = Array.isArray(rpcData)
            ? (rpcData as Array<{ category_id: string | null; product_count?: number | string; count?: number | string }>)
            : [];
        }

        const hasUnmappedCategory = rows.some(
          (r) => r.category_id && !resolveCategoryFromCache(r.category_id, null, null)
        );
        if (hasUnmappedCategory) {
          await loadCategoriesFromSupabase(true, { preferLiveSupabase: preferLiveCategories });
        }

        const mainCounts: Record<string, number> = {};
        const subCounts: Record<string, number> = {};
        let totalCount = 0;

        for (const row of rows) {
          const cnt = Math.max(0, Number(row.product_count ?? row.count) || 0);
          if (cnt === 0) continue;
          totalCount += cnt;

          if (!row.category_id) continue;
          const cachedMatch = resolveCategoryFromCache(row.category_id, null, null);
          if (cachedMatch?.subId) {
            subCounts[cachedMatch.subId] = (subCounts[cachedMatch.subId] || 0) + cnt;
          }
          if (cachedMatch?.mainId) {
            mainCounts[cachedMatch.mainId] = (mainCounts[cachedMatch.mainId] || 0) + cnt;
          }
        }

        const result: CategoryProductCounts = {
          mainCounts,
          subCounts,
          totalCount,
          updatedAt: Date.now(),
        };

        const shouldPersistPublicCounts = includeInactive || hasUsableCounts(result);
        if (shouldPersistPublicCounts) {
          queryClient.setQueryData(QUERY_KEYS.adminCategoryCounts(includeInactive), result);

          try {
            if (typeof localStorage !== 'undefined') {
              localStorage.setItem(
                storageKey,
                JSON.stringify({ version: compositeVersion, counts: result })
              );
            }
          } catch {}

          if (!includeInactive) {
            setCategoryProductCountsCache(result);
          }

          return result;
        }

        const existing = getCategoryProductCountsCache();
        return hasUsableCounts(existing) ? existing : result;
      } catch (err) {
        console.warn('Category product counts fetch note:', err);
        const existing = getCategoryProductCountsCache();
        return (
          existing || {
            mainCounts: {},
            subCounts: {},
            totalCount: 0,
            updatedAt: Date.now(),
          }
        );
      }
    }
  );
}

interface SupabaseProductCursorPayload {
  s: string;
  id: string;
  so?: number;
  ca?: string;
  rt?: number | null;
  rp?: number;
  cd?: string | null;
  nm?: string;
}

function toBase64UrlUtf8(raw: string): string {
  const bytes = new TextEncoder().encode(raw);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64UrlUtf8(token: string): string | null {
  try {
    const pad = token.length % 4 === 0 ? '' : '='.repeat(4 - (token.length % 4));
    const bin = atob(token.replace(/-/g, '+').replace(/_/g, '/') + pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

function encodeSupabaseProductCursor(row: Record<string, any>, sortBy: string): string | null {
  const id = String(row?.id || '').trim();
  if (!id) return null;
  const payload: SupabaseProductCursorPayload = { s: sortBy || 'default', id };
  if (sortBy === 'popular') {
    payload.rt = row.rating != null && Number.isFinite(Number(row.rating)) ? Number(row.rating) : null;
  } else if (sortBy === 'price_low' || sortBy === 'price_high') {
    payload.rp = Number(row.regular_price ?? 0);
  } else if (sortBy === 'code_serial') {
    payload.cd = row.code != null && String(row.code).trim() !== '' ? String(row.code) : null;
  } else if (sortBy === 'name') {
    payload.nm = String(row.name || '');
  } else if (sortBy === 'newest' || sortBy === 'oldest') {
    payload.ca = String(row.created_at || '');
  } else {
    payload.so = Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : 0;
    payload.ca = String(row.created_at || '');
  }
  return toBase64UrlUtf8(JSON.stringify(payload));
}

function decodeSupabaseProductCursor(rawCursor: string | null | undefined, expectedSort: string): SupabaseProductCursorPayload | null {
  if (!rawCursor || typeof rawCursor !== 'string') return null;
  const jsonStr = fromBase64UrlUtf8(rawCursor.trim());
  if (!jsonStr) return null;
  try {
    const parsed = JSON.parse(jsonStr) as SupabaseProductCursorPayload;
    if (!parsed || !parsed.id || String(parsed.s || 'default') !== (expectedSort || 'default')) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function pgOrQuote(val: string): string {
  return `"${String(val).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function buildSupabaseKeysetOrFilter(c: SupabaseProductCursorPayload, sortBy: string): string | null {
  const idVal = pgOrQuote(c.id);
  if (sortBy === 'popular') {
    if (c.rt === null || c.rt === undefined) {
      return `and(rating.is.null,id.gt.${idVal})`;
    }
    return `rating.lt.${c.rt},and(rating.eq.${c.rt},id.gt.${idVal}),rating.is.null`;
  }
  if (sortBy === 'price_low') {
    if (c.rp === undefined) return null;
    return `regular_price.gt.${c.rp},and(regular_price.eq.${c.rp},id.gt.${idVal})`;
  }
  if (sortBy === 'price_high') {
    if (c.rp === undefined) return null;
    return `regular_price.lt.${c.rp},and(regular_price.eq.${c.rp},id.gt.${idVal})`;
  }
  if (sortBy === 'code_serial') {
    if (c.cd === null || c.cd === undefined) {
      return `and(code.is.null,id.gt.${idVal})`;
    }
    const cdVal = pgOrQuote(c.cd);
    return `code.gt.${cdVal},and(code.eq.${cdVal},id.gt.${idVal}),code.is.null`;
  }
  if (sortBy === 'name') {
    if (c.nm === undefined) return null;
    const nmVal = pgOrQuote(c.nm);
    return `name.gt.${nmVal},and(name.eq.${nmVal},id.gt.${idVal})`;
  }
  if (sortBy === 'newest') {
    if (!c.ca) return null;
    const caVal = pgOrQuote(c.ca);
    return `created_at.lt.${caVal},and(created_at.eq.${caVal},id.gt.${idVal})`;
  }
  if (sortBy === 'oldest') {
    if (!c.ca) return null;
    const caVal = pgOrQuote(c.ca);
    return `created_at.gt.${caVal},and(created_at.eq.${caVal},id.gt.${idVal})`;
  }
  if (c.so === undefined || !c.ca) return null;
  const caVal = pgOrQuote(c.ca);
  return `sort_order.lt.${c.so},and(sort_order.eq.${c.so},created_at.lt.${caVal}),and(sort_order.eq.${c.so},created_at.eq.${caVal},id.gt.${idVal})`;
}

/**
 * Paginated products loader (50 per page by default; keyset cursor when available) with slim
 * column projection and zero embedded category joins. Uses cached category UUID/slug matching.
 */
export async function fetchProductsPage(
  options: FetchProductsPageOptions = {}
): Promise<{ products: AdminProductItem[]; totalCount: number; hasMore: boolean; nextCursor?: string | null; error?: string }> {
  const {
    page = 1,
    pageSize = DEFAULT_PRODUCTS_PAGE_SIZE,
    cursor = null,
    filter = 'all',
    mainCategoryId,
    subcategoryId,
    subcategorySlug,
    search = '',
    sortBy = 'default',
    statusFilter = 'all',
    stockFilter = 'all',
    isActiveOnly = true,
    includeFeedFields = false,
    signal,
  } = options;

  const safePage = Math.max(1, page);
  const maxPageLimit = includeFeedFields
    ? DEFAULT_PRODUCTS_PAGE_SIZE * 2
    : DEFAULT_PRODUCTS_PAGE_SIZE * 10;
  const safeSize = Math.min(maxPageLimit, Math.max(1, pageSize));
  const cleanSearch = search.trim();

  // Public storefront search uses searchProductsSmart when query >= 1 char;
  // Admin list searches ONLY name, code & matching subcategory directly in Postgres.
  if (isActiveOnly && cleanSearch) {
    const smartRes = await searchProductsSmart({
      query: cleanSearch,
      page: safePage,
      pageSize: safeSize,
      filter,
      mainCategoryId,
      subcategoryId,
      subcategorySlug,
      sortBy,
      statusFilter,
      stockFilter,
      isActiveOnly,
      signal,
    });
    return {
      products: smartRes.products,
      totalCount: smartRes.totalCount,
      hasMore: smartRes.hasMore,
      error: smartRes.error,
    };
  }

  if (!isSupabaseConfigured()) {
    const cached = getCachedProducts();
    const canonicalOffline = buildCanonicalProductFilter({
      mainCategoryId,
      subcategoryId,
      subcategorySlug,
      search: cleanSearch,
      statusFilter,
      stockFilter,
      hierarchy: getCachedCategoriesSync(),
      uuidMap: getUuidCategoryMap(),
    });
    if (canonicalOffline.unresolvedSubcategory) {
      return {
        products: [],
        totalCount: 0,
        hasMore: false,
        error: canonicalOffline.unresolvedReason || 'নির্বাচিত সাব-ক্যাটাগরি খুঁজে পাওয়া যায়নি।',
      };
    }
    const filteredCached = cached.filter((p) => canonicalOffline.matchesRow(p));
    const start = (safePage - 1) * safeSize;
    const slice = filteredCached.slice(start, start + safeSize);
    return {
      products: slice,
      totalCount: filteredCached.length,
      hasMore: start + safeSize < filteredCached.length,
    };
  }

  const effectiveAdminSearch = !isActiveOnly && cleanSearch.length >= 1 ? cleanSearch : '';

  const cacheKey = JSON.stringify({
    page: cursor ? `cur:${cursor}` : safePage,
    pageSize: safeSize,
    filter,
    mainCategoryId: mainCategoryId || '',
    subcategoryId: subcategoryId || '',
    subcategorySlug: subcategorySlug || '',
    search: effectiveAdminSearch.toLowerCase(),
    sortBy,
    statusFilter,
    stockFilter,
    isActiveOnly,
    includeFeedFields,
  });

  return dedupeInFlight(`products_page_${cacheKey}${options.forceRefresh ? '_force' : ''}`, async () => {
    try {
      const versions = await getRemoteCacheVersions(Boolean(options.forceRefresh));
      const currentProductsVer = versions?.products;
      const lastMutationAt = getLastProductsMutationAt();
      const memHit = pageMemoryCache.get(cacheKey);
      if (
        !options.forceRefresh &&
        memHit &&
        memHit.savedAt > lastMutationAt &&
        Date.now() - memHit.savedAt < (isActiveOnly ? 5 * 60 * 1000 : 60 * 1000) &&
        (currentProductsVer === undefined || memHit.version === currentProductsVer)
      ) {
        let productsOut = memHit.products;
        if (isActiveOnly && statusFilter !== 'inactive') {
          productsOut = overlayCachedResellerPrices(productsOut);
          const unpriced = productsOut.filter((p) => !(Number(p?.reseller_price) > 0));
          if (unpriced.length > 0) {
            const hydratedMissing = await hydrateProductsWithResellerPricesIfSignedIn(unpriced);
            const priceById = new Map<string, number>();
            for (const item of hydratedMissing) {
              const pVal = Number(item?.reseller_price);
              if (item?.id && Number.isFinite(pVal) && pVal > 0) {
                priceById.set(String(item.id), pVal);
              }
            }
            if (priceById.size > 0) {
              productsOut = productsOut.map((p) => {
                const updated = priceById.get(String(p?.id || ''));
                return updated && !(Number(p?.reseller_price) > 0)
                  ? { ...p, reseller_price: updated }
                  : p;
              });
            }
          }
          if (productsOut !== memHit.products) {
            pageMemoryCache.set(cacheKey, {
              ...memHit,
              products: productsOut,
            });
          }
        }
        return {
          products: productsOut,
          totalCount: memHit.totalCount,
          hasMore: memHit.hasMore,
          nextCursor: memHit.nextCursor ?? null,
        };
      }

      // Ensure categories UUID map is ready without redundant queries
      await loadCategoriesFromSupabase();

      let canonicalFilter = buildCanonicalProductFilter({
        mainCategoryId,
        subcategoryId,
        subcategorySlug,
        search: effectiveAdminSearch,
        statusFilter,
        stockFilter,
        uuidMap: getUuidCategoryMap(),
        hierarchy: getCachedCategoriesSync(),
        hierarchyLoaded: true,
      });

      if (canonicalFilter.scope.mode !== 'all' && canonicalFilter.scope.mode !== 'uncategorized' && canonicalFilter.categoryUuids.length === 0) {
        await loadCategoriesFromSupabase(true);
        canonicalFilter = buildCanonicalProductFilter({
          mainCategoryId,
          subcategoryId,
          subcategorySlug,
          search: effectiveAdminSearch,
          statusFilter,
          stockFilter,
          uuidMap: getUuidCategoryMap(),
          hierarchy: getCachedCategoriesSync(),
          hierarchyLoaded: true,
        });
      }

      if (canonicalFilter.unresolvedSubcategory) {
        return {
          products: [],
          totalCount: 0,
          hasMore: false,
          nextCursor: null,
          error: canonicalFilter.unresolvedReason || 'নির্বাচিত সাব-ক্যাটাগরি খুঁজে পাওয়া যায়নি।',
        };
      }

      const resolvedCategoryUuids = canonicalFilter.categoryUuids;
      const resolvedSlugNeedles = canonicalFilter.slugNeedles;
      const q = escapePostgrestFilterTerm(effectiveAdminSearch);

      if (isActiveOnly && statusFilter !== 'inactive') {
        const cfProducts = await fetchCloudflareCatalogProducts(
          {
            limit: safeSize,
            ...(cursor ? { cursor } : { offset: (safePage - 1) * safeSize }),
            filter,
            stock: stockFilter !== 'all' ? stockFilter : undefined,
            sort: sortBy,
            ...(canonicalFilter.scope.mode === 'sub'
              ? {
                  subcategory_id: canonicalFilter.scope.subcategoryId || undefined,
                  subcategory_slug: subcategorySlug || canonicalFilter.slugNeedles[0] || undefined,
                  category_ids: resolvedCategoryUuids.length > 0 ? resolvedCategoryUuids : undefined,
                  slug_needles: resolvedSlugNeedles.length > 0 ? resolvedSlugNeedles : undefined,
                }
              : canonicalFilter.scope.mode === 'uncategorized'
              ? {
                  main_category_id: 'uncategorized',
                }
              : canonicalFilter.scope.mode === 'main'
              ? {
                  main_category_id: canonicalFilter.scope.mainCategoryId || undefined,
                  category_ids: resolvedCategoryUuids.length > 0 ? resolvedCategoryUuids : undefined,
                  slug_needles: resolvedSlugNeedles.length > 0 ? resolvedSlugNeedles : undefined,
                }
              : {}),
            active_only: true,
          },
          signal
        );
        if (cfProducts) {
          const rawRows = await hydrateProductsWithResellerPricesIfSignedIn(
            cfProducts.products.filter((row: any) => row && row.slug !== 'freelance_service')
          );
          const hasUnmappedCategory = rawRows.some(
            (row: any) => row?.category_id && !resolveCategoryFromCache(row.category_id, null, row.slug)
          );
          if (hasUnmappedCategory) {
            await loadCategoriesFromSupabase(true);
          }
          const mappedRawList: AdminProductItem[] = rawRows.map((row: any) =>
            rowToAdminProduct(row, { useHdImages: false })
          );
          const mapped: AdminProductItem[] = resolveDuplicateBatchSerialSkus(
            mappedRawList
          ) as AdminProductItem[];
          const from = (safePage - 1) * safeSize;
          const totalCount =
            typeof cfProducts.totalCount === 'number' ? cfProducts.totalCount : from + rawRows.length;
          const hasMore = cfProducts.hasMore ?? from + rawRows.length < totalCount;
          const nextCursor = cfProducts.nextCursor ?? null;

          if (mapped.length > 0 && !hasMissingPrice(mapped)) {
            pageMemoryCache.set(cacheKey, {
              products: mapped,
              totalCount,
              hasMore,
              nextCursor,
              savedAt: Date.now(),
              version: currentProductsVer,
            });
            if (safePage === 1 && !cursor && filter === 'all' && !mainCategoryId && !subcategoryId && !q && isActiveOnly) {
              setCachedProducts(mapped);
            }
          }
          return { products: mapped, totalCount, hasMore, nextCursor };
        }
        // Public storefront read path: NEVER fall back to direct Supabase reads.
        return {
          products: [],
          totalCount: 0,
          hasMore: false,
          nextCursor: null,
          error: 'Catalog temporarily unavailable. Please retry.',
        };
      }

      const cols = !isActiveOnly
        ? ADMIN_PRODUCT_LIST_COLUMNS
        : includeFeedFields
        ? PRODUCT_FEED_COLUMNS
        : PRODUCT_LIST_COLUMNS;

      const decodedCursor = decodeSupabaseProductCursor(cursor, sortBy);
      const keysetExpr = decodedCursor ? buildSupabaseKeysetOrFilter(decodedCursor, sortBy) : null;
      const useKeyset = Boolean(keysetExpr);
      const includeExactCount = !useKeyset && safePage === 1;

      let query: any = (supabase.from('products') as any).select(
        cols,
        includeExactCount ? { count: 'exact' } : undefined
      );

      if (isActiveOnly || statusFilter === 'active') {
        query = query.eq('is_active', true);
      } else if (statusFilter === 'inactive') {
        query = query.eq('is_active', false);
      }
      if (isActiveOnly) {
        query = query.neq('slug', 'freelance_service');
      }

      if (filter === 'new') {
        query = query.eq('is_new', true);
      } else if (filter === 'boosting') {
        query = query.or('is_boosting.eq.true,is_top_selling.eq.true');
      } else if (filter === 'top-selling') {
        query = query.or('is_top_selling.eq.true,sort_order.gt.0');
      } else if (filter === 'stockout') {
        query = query.or('stock_status.eq.out_of_stock,stock_quantity.lte.0');
      }

      if (stockFilter === 'in_stock') {
        query = query.or('stock_status.is.null,stock_status.neq.out_of_stock').gt('stock_quantity', 0);
      } else if (stockFilter === 'out_of_stock') {
        query = query.or('stock_status.eq.out_of_stock,stock_quantity.lte.0');
      } else if (stockFilter === 'missing_image') {
        query = query.or('image_url.is.null,image_url.eq.');
      }

      if (canonicalFilter.uncategorizedOnly) {
        const knownUuids = Object.keys(getUuidCategoryMap()).filter((id) =>
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
        );
        if (knownUuids.length > 0 && knownUuids.length <= 200) {
          query = query.or(`category_id.is.null,category_id.not.in.(${knownUuids.join(',')})`);
        } else {
          query = query.is('category_id', null);
        }
      } else if (canonicalFilter.supabaseOrFilters.length > 0) {
        query = query.or(canonicalFilter.supabaseOrFilters.join(','));
      }

      // Admin search: name, code & matching subcategory UUIDs (identical to Select All)
      if (q) {
        const searchParts = [`name.ilike.%${q}%`, `code.ilike.%${q}%`];
        if (canonicalFilter.searchMatchingSubUuids.length > 0) {
          searchParts.push(
            `category_id.in.(${canonicalFilter.searchMatchingSubUuids.slice(0, 100).join(',')})`
          );
        }
        query = query.or(searchParts.join(','));
      }

      if (sortBy === 'popular') {
        query = query
          .order('rating', { ascending: false, nullsFirst: false })
          .order('id', { ascending: true });
      } else if (sortBy === 'most_ordered') {
        query = query
          .order('sort_order', { ascending: false })
          .order('created_at', { ascending: false })
          .order('id', { ascending: true });
      } else if (sortBy === 'price_low') {
        query = query
          .order('regular_price', { ascending: true })
          .order('id', { ascending: true });
      } else if (sortBy === 'price_high') {
        query = query
          .order('regular_price', { ascending: false })
          .order('id', { ascending: true });
      } else if (sortBy === 'code_serial') {
        query = query
          .order('code', { ascending: true, nullsFirst: false })
          .order('id', { ascending: true });
      } else if (sortBy === 'name') {
        query = query
          .order('name', { ascending: true })
          .order('id', { ascending: true });
      } else if (sortBy === 'newest') {
        query = query
          .order('created_at', { ascending: false })
          .order('id', { ascending: true });
      } else if (sortBy === 'oldest') {
        query = query
          .order('created_at', { ascending: true })
          .order('id', { ascending: true });
      } else {
        query = query
          .order('sort_order', { ascending: false })
          .order('created_at', { ascending: false })
          .order('id', { ascending: true });
      }

      const from = (safePage - 1) * safeSize;
      if (useKeyset && keysetExpr) {
        query = query.or(keysetExpr).limit(safeSize + 1);
      } else {
        query = query.range(from, from + safeSize);
      }

      if (signal) {
        query = query.abortSignal(signal);
      }

      const { data, error, count } = await query;

      if (error) throw error;

      const dbRowsAll = Array.isArray(data) ? data : [];
      const dbHasMore = dbRowsAll.length > safeSize;
      const pageSliceRows = dbHasMore ? dbRowsAll.slice(0, safeSize) : dbRowsAll;
      const lastRawRow = pageSliceRows.length > 0 ? pageSliceRows[pageSliceRows.length - 1] : null;
      const nextCursor = dbHasMore && lastRawRow ? encodeSupabaseProductCursor(lastRawRow, sortBy) : null;

      const rawRows = pageSliceRows.filter((row: any) => !isActiveOnly || row.slug !== 'freelance_service');
      const hasUnmappedCategory = rawRows.some(
        (row: any) => row?.category_id && !resolveCategoryFromCache(row.category_id, null, row.slug)
      );
      if (hasUnmappedCategory) {
        await loadCategoriesFromSupabase(true);
      }

      const mappedRawList: AdminProductItem[] = rawRows.map((row: any) =>
        rowToAdminProduct(row, { useHdImages: false })
      );
      const rawMapped: AdminProductItem[] = resolveDuplicateBatchSerialSkus(
        mappedRawList
      ) as AdminProductItem[];
      const hydratedList = (await hydrateProductsWithResellerPricesIfSignedIn(rawMapped)) as AdminProductItem[];
      const mapped: AdminProductItem[] =
        sortBy === 'price_low'
          ? [...hydratedList].sort(
              (a, b) =>
                (Number(a.reseller_price) || Number(a.regular_price) || 0) -
                (Number(b.reseller_price) || Number(b.regular_price) || 0)
            )
          : sortBy === 'price_high'
          ? [...hydratedList].sort(
              (a, b) =>
                (Number(b.reseller_price) || Number(b.regular_price) || 0) -
                (Number(a.reseller_price) || Number(a.regular_price) || 0)
            )
          : hydratedList;

      const totalCount = typeof count === 'number' ? count : (useKeyset ? 0 : from + rawRows.length);
      const hasMore = dbHasMore || (typeof count === 'number' && from + rawRows.length < count);

      pageMemoryCache.set(cacheKey, {
        products: mapped,
        totalCount,
        hasMore,
        nextCursor,
        savedAt: Date.now(),
        version: currentProductsVer,
      });

      if (safePage === 1 && !cursor && filter === 'all' && !mainCategoryId && !subcategoryId && !q && isActiveOnly) {
        setCachedProducts(mapped);
      }

      return { products: mapped, totalCount, hasMore, nextCursor };
    } catch (err: any) {
      if (err?.name === 'AbortError' || signal?.aborted) {
        throw err;
      }
      console.error('Exception fetching products page:', err);
      return {
        products: safePage === 1 ? getCachedProducts().slice(0, safeSize) : [],
        totalCount: getCachedProducts().length,
        hasMore: false,
        error: err.message || 'Failed to fetch products'
      };
    }
  });
}

/**
 * Fetch a single public product in HD with detail columns (no cost_price),
 * deduplicated in-flight and cached in memory by remote products version.
 */
export async function fetchPublicProductByIdOrSlug(
  idOrSlug: string,
  options?: { forceRefresh?: boolean }
): Promise<{ product: AdminProductItem | null; error?: string }> {
  const cleanKey = (idOrSlug || '').trim();
  if (!cleanKey) return { product: null };

  const parsedParam = parseProductRouteParam(cleanKey);
  const shortPrefix = parsedParam.shortId;

  if (!isSupabaseConfigured()) {
    const hit = getCachedProducts().find(
      (p) =>
        p.id === cleanKey ||
        (parsedParam.fullUuid && p.id.toLowerCase() === parsedParam.fullUuid) ||
        (shortPrefix && p.id.toLowerCase().startsWith(`${shortPrefix}-`)) ||
        p.slug === cleanKey ||
        normalizeProductCodeDigits(p.code) === normalizeProductCodeDigits(cleanKey)
    );
    return { product: hit || null };
  }

  const forceRefresh = Boolean(options?.forceRefresh);
  return dedupeInFlight(`public_product_detail_${cleanKey}${forceRefresh ? '_force' : ''}`, async () => {
    try {
      const versions = await getRemoteCacheVersions(forceRefresh);
      const currentProductsVer = versions?.products;
      const lastMutationAt = getLastProductsMutationAt();
      const memHit = productDetailMemoryCache.get(cleanKey);
      if (
        !forceRefresh &&
        memHit &&
        memHit.savedAt > lastMutationAt &&
        Date.now() - memHit.savedAt < 5 * 60 * 1000 &&
        (currentProductsVer === undefined || memHit.version === currentProductsVer)
      ) {
        let detailOut = memHit.product;
        if (!(Number(detailOut?.reseller_price) > 0)) {
          detailOut = overlayCachedResellerPrices([detailOut])[0] || detailOut;
          if (!(Number(detailOut?.reseller_price) > 0)) {
            const [hydratedDetail] = await hydrateProductsWithResellerPricesIfSignedIn([detailOut]);
            const hydratedPrice = Number(hydratedDetail?.reseller_price);
            if (Number.isFinite(hydratedPrice) && hydratedPrice > 0) {
              detailOut = { ...detailOut, reseller_price: hydratedPrice };
              productDetailMemoryCache.set(cleanKey, {
                ...memHit,
                product: detailOut,
              });
            }
          }
        }
        return { product: detailOut };
      }

      await loadCategoriesFromSupabase();

      let cfDetail = await fetchCloudflareCatalogProductDetail(cleanKey);
      if (cfDetail) {
        if (cfDetail.notFound || !cfDetail.product) {
      const shortSuffix = cleanKey.match(/-([0-9a-f]{8})$/i)?.[1];
      const retry = shortSuffix ? await fetchCloudflareCatalogProductDetail(shortSuffix) : null;
      if (!retry || retry.notFound || !retry.product) return { product: null };
      cfDetail = retry;
    }
        const [hydratedRow] = await hydrateProductsWithResellerPricesIfSignedIn([cfDetail.product]);
        const cfRow = hydratedRow || cfDetail.product;
        if (cfRow.category_id && !resolveCategoryFromCache(cfRow.category_id, null, cfRow.slug)) {
          await loadCategoriesFromSupabase(true);
        }
        const cfMapped = rowToAdminProduct(cfRow, { useHdImages: true });
        if (Array.isArray(cfDetail.batch_siblings) && cfDetail.batch_siblings.length > 0) {
          (cfMapped as any).batch_siblings = cfDetail.batch_siblings;
        }
        if (Number(cfMapped?.reseller_price) > 0) {
          productDetailMemoryCache.set(cleanKey, {
            product: cfMapped,
            savedAt: Date.now(),
            version: currentProductsVer,
          });
          if (cfMapped.id && cfMapped.id !== cleanKey) {
            productDetailMemoryCache.set(cfMapped.id, {
              product: cfMapped,
              savedAt: Date.now(),
              version: currentProductsVer,
            });
          }
        }
        return { product: cfMapped };
      }

      // Public storefront read path: NEVER fall back to direct Supabase reads.
      return { product: null, error: 'Product temporarily unavailable. Please retry.' };
    } catch (err: any) {
      return { product: null, error: err?.message || 'Failed to load product' };
    }
  });
}

export interface ProductBatchSiblingItem {
  id: string;
  name: string;
  slug?: string;
  image_url: string;
  code?: string;
  reseller_price: number;
  regular_price?: number;
  category_id?: string | null;
  gallery?: string[];
  post_group_key?: string | null;
  created_at?: string;
  sort_order?: number;
}

function getNormalizedPostGroupKey(item: { post_group_key?: string | null; post_batch_key?: string | null }): string {
  const raw = item?.post_group_key ?? item?.post_batch_key;
  if (typeof raw !== 'string') return '';
  return raw.trim();
}

/**
 * Determines whether two product rows belong strictly to the same uploaded product batch:
 * 1. Same product ID
 * 2. Exact matching non-empty `post_group_key` (or `post_batch_key`)
 * 3. Exact matching non-empty SKU code
 * 4. Exact shared multi-photo gallery uploaded together in the same batch (or bidirectional gallery membership)
 */
export function areProductsSameBatch(
  base: {
    id: string;
    name?: string;
    image_url?: string;
    code?: string;
    reseller_price?: number;
    regular_price?: number;
    category_id?: string | null;
    gallery?: string[];
    post_group_key?: string | null;
    post_batch_key?: string | null;
    created_at?: string;
  },
  candidate: {
    id: string;
    name?: string;
    image_url?: string;
    code?: string;
    reseller_price?: number;
    regular_price?: number;
    category_id?: string | null;
    gallery?: string[];
    post_group_key?: string | null;
    post_batch_key?: string | null;
    created_at?: string;
  }
): boolean {
  if (!candidate?.id) return false;
  if (candidate.id === base.id) return true;

  const baseGroupKey = getNormalizedPostGroupKey(base);
  const candGroupKey = getNormalizedPostGroupKey(candidate);
  if (baseGroupKey && candGroupKey && baseGroupKey === candGroupKey) {
    return true;
  }

  const baseCode = normalizeProductCodeDigits(base.code).toUpperCase();
  const candCode = normalizeProductCodeDigits(candidate.code).toUpperCase();
  if (baseCode && candCode && baseCode === candCode) {
    return true;
  }

  const baseGalleryKey = getGalleryBatchKey(base.gallery);
  const candGalleryKey = getGalleryBatchKey(candidate.gallery);
  if (baseGalleryKey && candGalleryKey && baseGalleryKey === candGalleryKey) {
    return true;
  }

  const baseHdImage = getBatchImageComparisonKey(base.image_url);
  const candHdImage = getBatchImageComparisonKey(candidate.image_url);
  const baseGallerySet = new Set(
    (Array.isArray(base.gallery) ? base.gallery : [])
      .map((g) => getBatchImageComparisonKey(g))
      .filter(Boolean)
  );
  const candGallerySet = new Set(
    (Array.isArray(candidate.gallery) ? candidate.gallery : [])
      .map((g) => getBatchImageComparisonKey(g))
      .filter(Boolean)
  );
  if (
    baseGallerySet.size > 1 &&
    candGallerySet.size > 1 &&
    candHdImage &&
    baseHdImage &&
    baseGallerySet.has(candHdImage) &&
    candGallerySet.has(baseHdImage)
  ) {
    return true;
  }

  return false;
}

/**
 * Fetch sibling variants strictly from the exact same multi-photo upload batch, post_group_key, or matching SKU
 * with slim columns, deduplicated in-flight and cached in memory by remote products version.
 */
export async function fetchProductBatchSiblings(product: {
  id: string;
  name?: string;
  slug?: string;
  image_url?: string;
  code?: string;
  reseller_price?: number;
  regular_price?: number;
  category_id?: string | null;
  gallery?: string[];
  post_group_key?: string | null;
  post_batch_key?: string | null;
  batch_siblings?: Array<Record<string, any>>;
  created_at?: string;
  sort_order?: number;
}): Promise<ProductBatchSiblingItem[]> {
  const selfItem: ProductBatchSiblingItem = {
    id: product.id,
    name: product.name || '',
    slug: product.slug,
    image_url: getHdProductImageUrl(product.image_url),
    code: product.code,
    reseller_price: Number(product.reseller_price || 0),
    regular_price: product.regular_price != null ? Number(product.regular_price) : undefined,
    category_id: product.category_id,
    gallery: product.gallery,
    post_group_key: getNormalizedPostGroupKey(product) || null,
    created_at: product.created_at,
    sort_order: product.sort_order,
  };

  if (!isSupabaseConfigured()) {
    return [selfItem];
  }

  const currentCode = product.code?.trim() || '';
  const currentGroupKey = getNormalizedPostGroupKey(product);
  const dbGalleryKey = getGalleryBatchKey(product.gallery);
  const productNameTrimmed = product.name?.trim() || '';
  const embeddedSiblings = Array.isArray(product.batch_siblings) ? product.batch_siblings : [];
  const batchCacheKey = `${product.id}::${currentGroupKey}::${currentCode}::${dbGalleryKey}::${productNameTrimmed}::${embeddedSiblings.length}`;

  return dedupeInFlight(`product_batch_siblings_${batchCacheKey}`, async () => {
    try {
      const versions = await getRemoteCacheVersions(false);
      const currentProductsVer = versions?.products;
      const memHit = productBatchSiblingsCache.get(batchCacheKey);
      if (
        memHit &&
        Date.now() - memHit.savedAt < 5 * 60 * 1000 &&
        (currentProductsVer === undefined || memHit.version === currentProductsVer)
      ) {
        return memHit.siblings;
      }

      const batchById = new Map<string, ProductBatchSiblingItem>();
      batchById.set(product.id, selfItem);

      const toSibling = (item: any): ProductBatchSiblingItem => ({
        id: item.id,
        name: item.name,
        slug: item.slug,
        image_url: getHdProductImageUrl(item.image_url),
        code: item.code,
        reseller_price: Number(item.reseller_price || 0),
        regular_price: item.regular_price != null ? Number(item.regular_price) : undefined,
        category_id: item.category_id,
        gallery: item.gallery,
        post_group_key: getNormalizedPostGroupKey(item) || null,
        created_at: item.created_at,
        sort_order: item.sort_order,
      });

      const [cfGroupRes, cfSkuRes, cfDetailRes] = await Promise.all([
        currentGroupKey
          ? fetchCloudflareCatalogProducts({ post_group_key: currentGroupKey, limit: 60, active_only: true })
          : Promise.resolve(null),
        currentCode
          ? fetchCloudflareCatalogProducts({ code: currentCode, limit: 24, active_only: true })
          : Promise.resolve(null),
        embeddedSiblings.length === 0 && (Boolean(dbGalleryKey) || Boolean(currentGroupKey) || Boolean(currentCode))
          ? fetchCloudflareCatalogProductDetail(product.slug || product.id)
          : Promise.resolve(null),
      ]);

      const detailSiblings =
        embeddedSiblings.length > 0
          ? embeddedSiblings
          : Array.isArray(cfDetailRes?.batch_siblings)
          ? cfDetailRes.batch_siblings
          : [];

      const mergedRaw: any[] = [];
      if (detailSiblings.length > 0) mergedRaw.push(...detailSiblings);
      if (Array.isArray(cfGroupRes?.products)) mergedRaw.push(...cfGroupRes.products);
      if (Array.isArray(cfSkuRes?.products)) mergedRaw.push(...cfSkuRes.products);

      if (mergedRaw.length > 0) {
        const hydratedRows = await hydrateProductsWithResellerPricesIfSignedIn(mergedRaw);

        hydratedRows.forEach((item: any) => {
          if (!item?.id || batchById.has(item.id)) return;
          const fromSku =
            Array.isArray(cfSkuRes?.products) && cfSkuRes.products.some((s: any) => s?.id === item.id);
          const fromGroup =
            Array.isArray(cfGroupRes?.products) && cfGroupRes.products.some((s: any) => s?.id === item.id);
          if (fromSku || fromGroup || areProductsSameBatch(product, item)) {
            batchById.set(item.id, toSibling(item));
          }
        });
      }

      if (batchById.size > 1 || cfGroupRes || cfSkuRes || cfDetailRes || embeddedSiblings.length > 0) {
        const batchList = resolveDuplicateBatchSerialSkus(Array.from(batchById.values())).sort((a, b) =>
          compareProductCodesSerial(a.code, b.code)
        );
        productBatchSiblingsCache.set(batchCacheKey, {
          siblings: batchList,
          savedAt: Date.now(),
          version: currentProductsVer,
        });
        return batchList;
      }

      // Public storefront read path: never fall back to direct Supabase batch queries.
      return [selfItem];
    } catch {
      return [selfItem];
    }
  });
}

export interface ProductCardPhotoItem {
  url: string;
  thumbUrl: string;
  code?: string;
  productId: string;
  name?: string;
  slug?: string;
}

function buildSeedCardPhotos(product: {
  id: string;
  name?: string;
  slug?: string;
  image_url?: string;
  gallery?: string[];
  code?: string;
}): ProductCardPhotoItem[] {
  const result: ProductCardPhotoItem[] = [];
  const seen = new Set<string>();

  const pushUrl = (
    rawUrl?: string | null,
    meta?: { code?: string; productId?: string; name?: string; slug?: string }
  ) => {
    const hd = getHdProductImageUrl(rawUrl);
    if (!hd || seen.has(hd)) return;
    seen.add(hd);
    result.push({
      url: hd,
      thumbUrl: getThumbnailProductImageUrl(hd, 500),
      code: meta?.code ?? product.code,
      productId: meta?.productId || product.id,
      name: meta?.name || product.name,
      slug: meta?.slug || product.slug,
    });
  };

  pushUrl(product.image_url);
  if (Array.isArray(product.gallery)) {
    for (const g of product.gallery) {
      pushUrl(g);
    }
  }
  return result;
}

export function getCachedProductCardPhotos(productId: string): ProductCardPhotoItem[] | null {
  if (!productId) return null;
  const hit = productCardPhotosCache.get(productId);
  if (!hit) return null;
  if (Date.now() - hit.savedAt > 5 * 60 * 1000) return null;
  return hit.photos;
}

export interface CardPhotoProductInput {
  id: string;
  name?: string;
  slug?: string;
  image_url?: string;
  gallery?: string[];
  code?: string;
  reseller_price?: number;
  regular_price?: number;
  category_id?: string | null;
  created_at?: string;
}

const CARD_PHOTO_BATCH_SIZE = 50;
const CARD_PHOTO_BATCH_WINDOW_MS = 50;

interface PendingCardPhotoEntry {
  product: CardPhotoProductInput;
  seed: ProductCardPhotoItem[];
  resolvers: Array<(photos: ProductCardPhotoItem[]) => void>;
}

const pendingCardPhotoBatch = new Map<string, PendingCardPhotoEntry>();
let cardPhotoBatchTimer: ReturnType<typeof setTimeout> | null = null;

async function executeCardPhotoBatch(entries: PendingCardPhotoEntry[]): Promise<void> {
  if (entries.length === 0) return;

  try {
    const versions = await getRemoteCacheVersions(false);
    const currentProductsVer = versions?.products;

    const unresolved: PendingCardPhotoEntry[] = [];
    for (const entry of entries) {
      const memHit = productCardPhotosCache.get(entry.product.id);
      if (
        memHit &&
        Date.now() - memHit.savedAt < 5 * 60 * 1000 &&
        (currentProductsVer === undefined || memHit.version === currentProductsVer)
      ) {
        entry.resolvers.forEach((resolve) => resolve(memHit.photos));
      } else {
        unresolved.push(entry);
      }
    }

    if (unresolved.length === 0) return;

    const rowById = new Map<string, any>();
    const missingGalleryEntries: PendingCardPhotoEntry[] = [];
    for (const entry of unresolved) {
      const p = entry.product;
      if (Array.isArray(p.gallery) && p.gallery.length > 0) {
        rowById.set(p.id, p);
      } else {
        missingGalleryEntries.push(entry);
      }
    }

    // Resolve any entries missing gallery strictly via edge-cached public product detail (never Supabase)
    if (missingGalleryEntries.length > 0) {
      for (let i = 0; i < missingGalleryEntries.length; i += 8) {
        const chunk = missingGalleryEntries.slice(i, i + 8);
        const cfResults = await Promise.all(
          chunk.map((entry) => fetchCloudflareCatalogProductDetail(entry.product.id).catch(() => null))
        );
        for (let j = 0; j < chunk.length; j++) {
          const cfRes = cfResults[j];
          if (cfRes?.product) {
            rowById.set(chunk[j].product.id, cfRes.product);
          }
        }
      }
    }

    interface ParsedCardCandidate {
      entry: PendingCardPhotoEntry;
      selfMeta: { code?: string; productId: string; name?: string; slug?: string };
      selfPrimaryHd: string;
      extraCandidates: Array<{ hd: string; rawVariants: string[] }>;
    }

    const parsedList: ParsedCardCandidate[] = [];
    const allLookupUrls = new Set<string>();

    for (const entry of unresolved) {
      const { product, seed } = entry;
      const selfRow = rowById.get(product.id);
      if (!selfRow) {
        productCardPhotosCache.set(product.id, {
          photos: seed,
          savedAt: Date.now(),
          version: currentProductsVer,
        });
        entry.resolvers.forEach((resolve) => resolve(seed));
        continue;
      }

      const selfMeta = {
        code: product.code || selfRow.code,
        productId: product.id,
        name: product.name || selfRow.name,
        slug: product.slug || selfRow.slug,
      };

      const selfPrimaryRaw = selfRow.image_url || product.image_url;
      const selfPrimaryHd = getHdProductImageUrl(selfPrimaryRaw);
      const rawGallery: string[] = Array.isArray(selfRow.gallery)
        ? selfRow.gallery
        : Array.isArray(product.gallery)
        ? product.gallery
        : [];

      const extraCandidates: Array<{ hd: string; rawVariants: string[] }> = [];
      const seenCandidateHd = new Set<string>();
      if (selfPrimaryHd) seenCandidateHd.add(selfPrimaryHd);

      for (const rawItem of rawGallery) {
        const trimmed = typeof rawItem === 'string' ? rawItem.trim() : '';
        if (!trimmed) continue;
        const hd = getHdProductImageUrl(trimmed);
        if (!hd || seenCandidateHd.has(hd)) continue;
        seenCandidateHd.add(hd);
        const variants = trimmed !== hd ? [trimmed, hd] : [hd];
        extraCandidates.push({ hd, rawVariants: variants });
        variants.forEach((v) => allLookupUrls.add(v));
      }

      parsedList.push({
        entry,
        selfMeta,
        selfPrimaryHd,
        extraCandidates,
      });
    }

    // Populate primary image ownership from already-fetched page items & caches (zero public Supabase egress)
    const urlOwnersMap = new Map<string, Set<string>>();
    const registerPrimaryOwner = (rawImg: string | undefined | null, ownerId: string | undefined | null) => {
      const hd = getHdProductImageUrl(rawImg);
      if (!hd || !ownerId) return;
      let owners = urlOwnersMap.get(hd);
      if (!owners) {
        owners = new Set<string>();
        urlOwnersMap.set(hd, owners);
      }
      owners.add(ownerId);
    };
    for (const entry of unresolved) {
      registerPrimaryOwner(entry.product.image_url, entry.product.id);
    }
    for (const r of rowById.values()) {
      registerPrimaryOwner(r?.image_url, r?.id);
    }
    for (const cached of getCachedProducts()) {
      registerPrimaryOwner(cached?.image_url, cached?.id);
    }
    for (const mem of pageMemoryCache.values()) {
      for (const p of mem.products || []) {
        registerPrimaryOwner(p?.image_url, p?.id);
      }
    }

    for (const item of parsedList) {
      const { entry, selfMeta, selfPrimaryHd, extraCandidates } = item;
      const ownPhotos: ProductCardPhotoItem[] = [];
      const pushedHd = new Set<string>();

      const pushOwnPhoto = (hdUrl: string) => {
        if (!hdUrl || pushedHd.has(hdUrl)) return;
        pushedHd.add(hdUrl);
        ownPhotos.push({
          url: hdUrl,
          thumbUrl: getThumbnailProductImageUrl(hdUrl, 500),
          code: selfMeta.code,
          productId: selfMeta.productId,
          name: selfMeta.name,
          slug: selfMeta.slug,
        });
      };

      if (selfPrimaryHd) {
        pushOwnPhoto(selfPrimaryHd);
      }
      for (const candidate of extraCandidates) {
        const owners = urlOwnersMap.get(candidate.hd);
        const belongsToOtherProduct = owners
          ? Array.from(owners).some((ownerId) => ownerId !== entry.product.id)
          : false;
        if (!belongsToOtherProduct) {
          pushOwnPhoto(candidate.hd);
        }
      }

      const finalPhotos = ownPhotos.length > 0 ? ownPhotos : entry.seed;
      productCardPhotosCache.set(entry.product.id, {
        photos: finalPhotos,
        savedAt: Date.now(),
        version: currentProductsVer,
      });
      entry.resolvers.forEach((resolve) => resolve(finalPhotos));
    }
  } catch {
    for (const entry of entries) {
      entry.resolvers.forEach((resolve) => resolve(entry.seed));
    }
  }
}

function flushCardPhotoBatch(): void {
  if (cardPhotoBatchTimer) {
    clearTimeout(cardPhotoBatchTimer);
    cardPhotoBatchTimer = null;
  }
  if (pendingCardPhotoBatch.size === 0) return;

  const allKeys = Array.from(pendingCardPhotoBatch.keys());
  const chunkKeys = allKeys.slice(0, CARD_PHOTO_BATCH_SIZE);
  const chunkEntries: PendingCardPhotoEntry[] = [];
  for (const key of chunkKeys) {
    const entry = pendingCardPhotoBatch.get(key);
    if (entry) {
      chunkEntries.push(entry);
      pendingCardPhotoBatch.delete(key);
    }
  }

  if (pendingCardPhotoBatch.size > 0) {
    cardPhotoBatchTimer = setTimeout(flushCardPhotoBatch, 0);
  }

  void executeCardPhotoBatch(chunkEntries);
}

/**
 * Prefetches card photos for a page/list of products in minimal batched queries (1-2 total per 50 items).
 */
export async function prefetchProductCardPhotos(products: CardPhotoProductInput[]): Promise<void> {
  if (!Array.isArray(products) || products.length === 0) return;

  const now = Date.now();
  const uncached: CardPhotoProductInput[] = [];
  const seenIds = new Set<string>();

  for (const p of products) {
    if (!p?.id || seenIds.has(p.id)) continue;
    seenIds.add(p.id);
    const cached = productCardPhotosCache.get(p.id);
    if (cached && now - cached.savedAt < 5 * 60 * 1000) continue;
    uncached.push(p);
  }

  if (uncached.length === 0) return;

  await Promise.all(uncached.map((p) => fetchProductCardPhotos(p)));
}

/**
 * Lazily fetches ONLY this single product's own photos (`product.image_url` and its own unique
 * `product.gallery` entries, excluding any URL that is the primary `image_url` of another active
 * product row) using an automatic micro-batcher (up to 50 products per 1-2 queries), cached &
 * deduplicated. Never mixes photos across products.
 */
export async function fetchProductCardPhotos(
  product: CardPhotoProductInput
): Promise<ProductCardPhotoItem[]> {
  const seed = buildSeedCardPhotos({ ...product, gallery: [] });
  if (!product?.id || !isSupabaseConfigured()) {
    return buildSeedCardPhotos(product);
  }

  const cachedSync = productCardPhotosCache.get(product.id);
  if (cachedSync && Date.now() - cachedSync.savedAt < 5 * 60 * 1000) {
    return cachedSync.photos;
  }

  return dedupeInFlight(`product_card_photos_${product.id}`, () => {
    return new Promise<ProductCardPhotoItem[]>((resolve) => {
      const existing = pendingCardPhotoBatch.get(product.id);
      if (existing) {
        existing.resolvers.push(resolve);
      } else {
        pendingCardPhotoBatch.set(product.id, {
          product,
          seed,
          resolvers: [resolve],
        });
      }

      if (pendingCardPhotoBatch.size >= CARD_PHOTO_BATCH_SIZE) {
        flushCardPhotoBatch();
      } else if (!cardPhotoBatchTimer) {
        cardPhotoBatchTimer = setTimeout(flushCardPhotoBatch, CARD_PHOTO_BATCH_WINDOW_MS);
      }
    });
  });
}

/**
 * Fetch a single product for Admin editing (includes cost_price, description, gallery).
 */
export async function fetchAdminProductById(
  productId: string
): Promise<{ product: AdminProductItem | null; error?: string }> {
  try {
    if (!isSupabaseConfigured()) {
      const hit = getCachedProducts().find((p) => p.id === productId);
      return { product: hit || null };
    }
    await loadCategoriesFromSupabase();

    let data: any = null;
    let lastError: any = null;

    // Preferred path: admin-only SECURITY DEFINER RPC returning cost_price and reseller_price
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (uuidRegex.test(String(productId || '').trim())) {
      const rpcRes = await supabase.rpc('get_admin_product_detail_secure', {
        p_product_id: String(productId).trim(),
      });
      if (!rpcRes.error && rpcRes.data) {
        data = rpcRes.data;
      } else if (rpcRes.error) {
        lastError = rpcRes.error;
      }
    }

    // Safe fallback (never selects cost_price or reseller_price directly from public.products)
    if (!data) {
      for (let attempt = 0; attempt < 8; attempt++) {
        const selectCols = activeAdminDetailColumns.join(', ');
        const res = await supabase
          .from('products')
          .select(selectCols)
          .eq('id', productId)
          .maybeSingle();

        if (!res.error) {
          data = res.data;
          lastError = null;
          break;
        }

        lastError = res.error;
        const missingCol = extractMissingProductColumn(res.error.message);
        if (
          missingCol &&
          activeAdminDetailColumns.includes(missingCol) &&
          !['id', 'name', 'regular_price'].includes(missingCol)
        ) {
          activeAdminDetailColumns = activeAdminDetailColumns.filter((c) => c !== missingCol);
          continue;
        }
        break;
      }
    }

    if (lastError || !data) {
      return { product: null, error: lastError?.message || 'প্রোডাক্টের বিস্তারিত তথ্য পাওয়া যায়নি।' };
    }
    if (data.category_id && !resolveCategoryFromCache(data.category_id, null, data.slug)) {
      await loadCategoriesFromSupabase(true);
    }
    return { product: rowToAdminProduct(data, { useHdImages: true }) };
  } catch (err: any) {
    return { product: null, error: err?.message || 'Failed to fetch admin product details' };
  }
}

export async function fetchAdminProducts(
  options: {
    page?: number;
    pageSize?: number;
    cursor?: string | null;
    search?: string;
    mainCategoryId?: string | null;
    subcategoryId?: string | null;
    subcategorySlug?: string | null;
    statusFilter?: 'all' | 'active' | 'inactive';
    stockFilter?: ProductStockFilter;
    sortBy?: FetchProductsPageOptions['sortBy'];
    signal?: AbortSignal;
  } = {}
): Promise<{ products: AdminProductItem[]; totalCount: number; hasMore: boolean; nextCursor?: string | null; error?: string }> {
  return fetchProductsPage({
    page: options.page ?? 1,
    pageSize: options.pageSize ?? DEFAULT_PRODUCTS_PAGE_SIZE,
    cursor: options.cursor ?? null,
    search: options.search || '',
    mainCategoryId: options.mainCategoryId || null,
    subcategoryId: options.subcategoryId || null,
    subcategorySlug: options.subcategorySlug || null,
    statusFilter: options.statusFilter || 'all',
    stockFilter: options.stockFilter || 'all',
    sortBy: options.sortBy || 'default',
    isActiveOnly: false,
    includeFeedFields: false,
    signal: options.signal,
  });
}

/**
 * Fetch first page of active products cached by cache_versions.products (24 items max).
 * Never fetches all 297+ products at once.
 */
export async function fetchPublicProducts(
  forceRefresh = false
): Promise<{ products: AdminProductItem[]; error?: string }> {
  if (!isSupabaseConfigured()) {
    return { products: getCachedProducts().slice(0, DEFAULT_PRODUCTS_PAGE_SIZE), error: 'Supabase is not configured' };
  }

  if (!forceRefresh && pendingPublicFetchPromise) {
    return pendingPublicFetchPromise;
  }

  pendingPublicFetchPromise = (async () => {
    try {
      const products = await getVersionedCachedDataset<AdminProductItem[]>(
        'products',
        async () => {
          const res = await fetchProductsPage({
            page: 1,
            pageSize: DEFAULT_PRODUCTS_PAGE_SIZE,
            isActiveOnly: true,
            includeFeedFields: false,
            forceRefresh,
          });
          return res.products;
        },
        {
          forceRefresh,
          validate: (arr) =>
            Array.isArray(arr) && arr.length > 0 && 'colors' in arr[0] && !hasMissingPrice(arr),
        }
      );

      setCachedProducts(products);
      return { products };
    } catch (err: any) {
      console.error('Exception fetching public products:', err);
      return { products: getCachedProducts(), error: err.message || 'Failed to fetch public products' };
    } finally {
      pendingPublicFetchPromise = null;
    }
  })();

  return pendingPublicFetchPromise;
}

/**
 * Create a new Product in Supabase with Main Category + Subcategory relationship
 */
export async function createProduct(formData: ProductFormData): Promise<{ product?: AdminProductItem; d1Sync?: ProductEventSyncOutcome; error?: string }> {
  try {
    let catInfo = resolveCategoryHierarchy({
      mainId: formData.main_category_id,
      mainName: formData.main_category_name,
      subId: formData.subcategory_id,
      subName: formData.subcategory_name
    });

    const generatedCode = formData.code?.trim() || (await fetchNextSerialProductCode());

    if (formData.code?.trim() && isSupabaseConfigured()) {
      const escapedCode = formData.code.trim().replace(/[\\%_]/g, '\\$&');
      const { data: dupRows, error: dupErr } = await supabase
        .from('products')
        .select('id, name, code')
        .ilike('code', escapedCode)
        .limit(1);
      if (dupErr) {
        return { error: `প্রোডাক্ট কোড যাচাই করা যায়নি: ${dupErr.message}` };
      }
      if (Array.isArray(dupRows) && dupRows.length > 0) {
        return {
          error: `সতর্কতা: কোড "${formData.code.trim()}" ইতোমধ্যে "${dupRows[0]?.name || 'অন্য একটি'}" প্রোডাক্টে ব্যবহৃত হয়েছে!`,
        };
      }
    }

    // Resolve category UUID from Supabase categories table; refresh once if stale cache missed it
    let categoryUuid: string | null = formData.category_id || null;
    if (!categoryUuid && isSupabaseConfigured()) {
      if (!formData.main_category_id) {
        return { error: 'অনুগ্রহ করে একটি মেইন ক্যাটাগরি নির্বাচন করুন।' };
      }

      let catRes = await findOrCreateCategoryWithError(
        catInfo.main_category_id,
        catInfo.subcategory_id,
        catInfo.main_category_name,
        catInfo.subcategory_name
      );

      if (!catRes.id) {
        await loadCategoriesFromSupabase(true).catch(() => {});
        catInfo = resolveCategoryHierarchy({
          mainId: formData.main_category_id,
          mainName: formData.main_category_name,
          subId: formData.subcategory_id,
          subName: formData.subcategory_name
        });
        catRes = await findOrCreateCategoryWithError(
          catInfo.main_category_id,
          catInfo.subcategory_id,
          catInfo.main_category_name,
          catInfo.subcategory_name
        );
      }

      if (!catRes.id) {
        return {
          error: catRes.error || 'নির্বাচিত ক্যাটাগরিটি ডাটাবেজে নির্ধারণ করা যায়নি। ভুল ক্যাটাগরিতে প্রোডাক্ট সেভ বন্ধ করা হয়েছে।'
        };
      }
      categoryUuid = catRes.id;
    }

    const slug = buildCanonicalProductSlug({
      name: formData.name,
      code: formData.code,
      mainCategoryId: catInfo.main_category_id,
      subcategoryId: catInfo.subcategory_id,
      explicitSlug: formData.slug,
    });

    // Calculate sort_order based on placement preference ('top' vs 'bottom' vs 'custom')
    let targetSortOrder = 0;
    if (
      (formData.display_placement === 'custom' && formData.sort_order !== undefined) ||
      (formData.sort_order !== undefined && formData.display_placement === undefined && formData.is_placement_top === undefined)
    ) {
      targetSortOrder = Number(formData.sort_order);
    } else {
      const isPlaceAtBottom = formData.display_placement === 'bottom' || formData.is_placement_top === false;
      const direction = isPlaceAtBottom ? 'bottom' : 'top';
      let allocated = false;
      if (isSupabaseConfigured()) {
        try {
          const { data: rpcOrders, error: rpcErr } = await supabase.rpc('allocate_product_sort_order_batch', {
            p_count: 1,
            p_direction: direction,
            p_step: 10,
          });
          if (!rpcErr && Array.isArray(rpcOrders) && rpcOrders.length > 0 && Number.isFinite(Number(rpcOrders[0]))) {
            targetSortOrder = Number(rpcOrders[0]);
            allocated = true;
          } else if (rpcErr && !isMissingRpcError(rpcErr)) {
            console.warn('allocate_product_sort_order_batch RPC error:', rpcErr.message);
          }
        } catch {
          // fallback below if RPC not yet deployed
        }
      }
      if (!allocated) {
        if (!isPlaceAtBottom) {
          try {
            const { data: maxRows } = await supabase
              .from('products')
              .select('sort_order')
              .order('sort_order', { ascending: false })
              .limit(1);
            const currentMax = maxRows && maxRows.length > 0 && maxRows[0].sort_order != null ? Number(maxRows[0].sort_order) : 0;
            targetSortOrder = Math.max(0, currentMax) + 10;
          } catch {
            targetSortOrder = 10;
          }
        } else {
          try {
            const { data: minRows } = await supabase
              .from('products')
              .select('sort_order')
              .order('sort_order', { ascending: true })
              .limit(1);
            const currentMin = minRows && minRows.length > 0 && minRows[0].sort_order != null ? Number(minRows[0].sort_order) : 0;
            targetSortOrder = Math.min(0, currentMin) - 10;
          } catch {
            targetSortOrder = -10;
          }
        }
      }
    }

    const sanitizedSizes = (formData.sizes || []).map((s) => String(s).trim()).filter(Boolean);
    const sanitizedColors = (formData.colors || [])
      .map((c) => String(c).trim())
      .filter((c) => Boolean(c) && c.toLowerCase() !== 'default');

    // Only include columns that strictly exist in the Postgres products table schema
    const isNewPostValue = formData.is_new_post !== undefined ? Boolean(formData.is_new_post) : (formData.is_new ?? false);
    const dbPayload: Record<string, any> = {
      name: formData.name.trim(),
      slug: slug,
      description: formData.description.trim(),
      category_id: categoryUuid || null,
      reseller_price: Number(formData.reseller_price || 0),
      regular_price: Number(formData.regular_price || 0),
      stock_status: formData.stock_status || 'in_stock',
      image_url: normalizeProductSourceImageUrl(formData.image_url),
      gallery: Array.from(
        new Set(
          (formData.gallery && formData.gallery.length > 0
            ? formData.gallery.map(normalizeProductSourceImageUrl)
            : [normalizeProductSourceImageUrl(formData.image_url)]
          ).filter(Boolean)
        )
      ),
      is_active: formData.is_active !== undefined ? Boolean(formData.is_active) : true,
      is_new: Boolean(formData.is_new || isNewPostValue),
      is_boosting: formData.is_boosting !== undefined ? Boolean(formData.is_boosting) : false,
      is_saas: false,
      is_verified: Boolean(formData.is_verified),
      unit: formData.unit || 'Piece',
      rating: formData.rating != null ? Number(formData.rating) : 5,
      cost_price: Number(formData.cost_price || 0),
      stock_quantity: resolveStockQuantityValue(formData.stock_quantity, 100),
      sizes: sanitizedSizes,
      colors: sanitizedColors,
      code: generatedCode,
      is_top_selling: formData.is_top_selling !== undefined ? Boolean(formData.is_top_selling) : false,
      sort_order: targetSortOrder,
      ...(formData.post_group_key !== undefined
        ? { post_group_key: formData.post_group_key ? String(formData.post_group_key).trim() : null }
        : {}),
    };

    if (!isSupabaseConfigured()) {
      // Offline fallback
      const offlineCover = formData.image_url.trim();
      const offlineGallery =
        formData.gallery && formData.gallery.length > 0
          ? formData.gallery.map((u) => String(u || '').trim()).filter(Boolean)
          : offlineCover
          ? [offlineCover]
          : [];
      const newItem: AdminProductItem = {
        id: 'local-' + Date.now(),
        name: formData.name.trim(),
        slug: slug,
        code: generatedCode,
        main_category_id: catInfo.main_category_id,
        main_category_name: catInfo.main_category_name,
        subcategory_id: catInfo.subcategory_id,
        subcategory_name: catInfo.subcategory_name,
        category_name: catInfo.main_category_name,
        sub_category: catInfo.subcategory_name,
        category_id: null,
        description: formData.description.trim(),
        reseller_price: Number(formData.reseller_price),
        regular_price: Number(formData.regular_price),
        cost_price: Number(formData.cost_price || Math.round(Number(formData.reseller_price) * 0.85)),
        stock_quantity: resolveStockQuantityValue(formData.stock_quantity, 100),
        stock_status: formData.stock_status,
        image_url: offlineCover || offlineGallery[0] || '',
        gallery: offlineGallery,
        sizes: sanitizedSizes,
        colors: sanitizedColors,
        is_active: Boolean(formData.is_active),
        is_new_post: isNewPostValue,
        is_verified: Boolean(formData.is_verified),
        unit: formData.unit || 'Piece',
        rating: formData.rating != null ? Number(formData.rating) : 5,
        sort_order: targetSortOrder,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };
      const existing = getCachedProducts();
      setCachedProducts([newItem, ...existing.filter(p => p.id !== newItem.id)]);
      return { product: newItem };
    }

    let insertResult = await supabase
      .from('products')
      .insert([dbPayload])
      .select(activeAdminDetailColumns.join(', '))
      .single();

    // Retry ONLY on confirmed slug unique collision (never code unique),
    // or strip invalid schema columns explicitly reported as missing before insert succeeded.
    let slugRetryCount = 0;
    for (let attempt = 0; attempt < 8 && insertResult.error; attempt++) {
      if (isUniqueViolationError(insertResult.error)) {
        const uniqueField = classifyUniqueViolationField(insertResult.error);
        if (uniqueField !== 'slug' || slugRetryCount >= 5) {
          break;
        }
        dbPayload.slug = buildSuffixedSlug(dbPayload.slug, slugRetryCount);
        slugRetryCount++;
        insertResult = await supabase
          .from('products')
          .insert([dbPayload])
          .select(activeAdminDetailColumns.join(', '))
          .single();
        continue;
      }

      const missingCol = extractMissingProductColumn(insertResult.error.message);
      let retried = false;
      if (missingCol && dbPayload[missingCol] !== undefined) {
        console.warn(`Removing invalid column '${missingCol}' and retrying product insert...`);
        delete dbPayload[missingCol];
        retried = true;
      }
      if (
        missingCol &&
        activeAdminDetailColumns.includes(missingCol) &&
        !['id', 'name', 'regular_price'].includes(missingCol)
      ) {
        activeAdminDetailColumns = activeAdminDetailColumns.filter((c) => c !== missingCol);
        retried = true;
      }
      if (retried) {
        insertResult = await supabase
          .from('products')
          .insert([dbPayload])
          .select(activeAdminDetailColumns.join(', '))
          .single();
      } else {
        break;
      }
    }

    // NEVER blindly re-insert after an unknown/projection/network error (would create duplicate rows).
    // If outcome is uncertain, check once whether the row with this exact slug was already persisted.
    if (
      insertResult.error &&
      !isUniqueViolationError(insertResult.error) &&
      !isRlsOrPermissionError(insertResult.error) &&
      !extractMissingProductColumn(insertResult.error.message)
    ) {
      try {
        const { data: existingBySlug } = await supabase
          .from('products')
          .select('id, name, slug, code, category_id, image_url, regular_price, stock_status, is_active, created_at')
          .eq('slug', dbPayload.slug)
          .limit(1);
        if (existingBySlug && existingBySlug.length > 0 && existingBySlug[0]?.id) {
          insertResult = { data: existingBySlug[0], error: null } as any;
        }
      } catch {
        // Keep original classified error below
      }
    }

    const data = insertResult.data as any;
    const error = insertResult.error;

    if (error || !data?.id) {
      const friendlyError = formatProductDbErrorBn(error, generatedCode);
      console.error('Failed to insert product into Supabase:', error?.message || friendlyError);
      void recordSyncLog({
        entity_type: 'products',
        action: 'create',
        status: 'failed',
        target_name: formData.name || 'New Product',
        details: friendlyError,
      });
      return { error: friendlyError };
    }

    const newProduct: AdminProductItem = {
      id: data.id,
      name: data.name,
      slug: data.slug,
      code: data.code || generatedCode,
      category_id: data.category_id,
      main_category_id: catInfo.main_category_id,
      main_category_name: catInfo.main_category_name,
      subcategory_id: catInfo.subcategory_id,
      subcategory_name: catInfo.subcategory_name,
      category_name: catInfo.main_category_name,
      sub_category: catInfo.subcategory_name,
      description: data.description || '',
      reseller_price: Number(data.reseller_price ?? formData.reseller_price ?? 0),
      regular_price: Number(data.regular_price || 0),
      cost_price:
        data.cost_price !== undefined && data.cost_price !== null
          ? Number(data.cost_price)
          : formData.cost_price !== undefined
          ? Number(formData.cost_price)
          : undefined,
      stock_quantity:
        data.stock_quantity !== undefined && data.stock_quantity !== null
          ? Number(data.stock_quantity)
          : Number(formData.stock_quantity ?? 100),
      stock_status: data.stock_status || 'in_stock',
      image_url: data.image_url,
      gallery: Array.isArray(data.gallery) && data.gallery.length > 0 ? data.gallery : [data.image_url],
      sizes: Array.isArray(data.sizes) ? data.sizes : sanitizedSizes,
      colors: Array.isArray(data.colors)
        ? data.colors.map((c: any) => String(c).trim()).filter((c: string) => Boolean(c) && c.toLowerCase() !== 'default')
        : sanitizedColors,
      is_active: data.is_active,
      is_new_post: (data as any).is_new_post !== undefined ? Boolean((data as any).is_new_post) : isNewPostValue,
      is_verified: data.is_verified,
      unit: data.unit,
      rating: data.rating != null ? Number(data.rating) : (formData.rating != null ? Number(formData.rating) : undefined),
      sort_order: data.sort_order !== undefined && data.sort_order !== null ? Number(data.sort_order) : targetSortOrder,
      created_at: data.created_at || new Date().toISOString(),
      updated_at: data.updated_at || new Date().toISOString(),
      categories: null
    };

    // Clear stale detail/page caches first, then patch fast list & query cache immediately
    const current = getCachedProducts();
    clearProductQueryCaches({ skipQueryInvalidation: true, skipEventDispatch: true });
    setCachedProducts([newProduct, ...current.filter(p => p.id !== newProduct.id)]);
    upsertAdminProductInQueryCache(
      { ...newProduct, image_url: getHdProductImageUrl(newProduct.image_url) },
      'create'
    );
    await refreshCacheVersionAfterMutation('products', {
      skipQueryInvalidation: true,
      skipEventDispatch: false,
    });
    scheduleAdminProductsInvalidation();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('bexo_products_updated'));
    }
    syncProductVisualHashesInBackground([
      {
        productId: newProduct.id,
        imageUrl: newProduct.image_url,
        name: newProduct.name,
        code: newProduct.code,
        categoryName: catInfo.subcategory_name || catInfo.main_category_name,
      },
    ]);
    const d1Sync = await syncChangedProductIds('upsert', [newProduct.id]);
    void recordSyncLog({
      entity_type: 'products',
      action: 'create',
      status: !d1Sync.ok && !d1Sync.disabled ? 'partial' : 'success',
      target_name: newProduct.name,
      details: `ক্যাটাগরি: ${catInfo.main_category_name} › ${catInfo.subcategory_name}${
        !d1Sync.ok && !d1Sync.disabled ? ` | D1 sync pending (${d1Sync.failedIds.length} failed)` : ''
      }`,
    });

    return { product: newProduct, d1Sync };
  } catch (err: any) {
    console.error('Exception creating product:', err);
    void recordSyncLog({
      entity_type: 'products',
      action: 'create',
      status: 'failed',
      target_name: formData.name || 'New Product',
      details: err.message || 'An unexpected error occurred while creating product.',
    });
    return { error: err.message || 'An unexpected error occurred while creating product.' };
  }
}

export interface AtomicImportRowResult {
  row_number: number;
  code: string;
  status: 'inserted' | 'updated' | 'skipped' | 'error';
  message: string;
}

export interface BulkImportBatchFailure {
  batchIndex: number;
  rows: Record<string, any>[];
  error: string;
}

export interface BulkUpsertBatchProgress {
  completedBatches: number;
  totalBatches: number;
  processedRows: number;
  totalRows: number;
  insertedCount: number;
  updatedCount?: number;
  skippedDuplicates: number;
  errorCount?: number;
  failedBatchCount: number;
}

export interface BulkUpsertBatchResult {
  products: AdminProductItem[];
  insertedCount: number;
  updatedCount?: number;
  skippedDuplicates: number;
  errorCount?: number;
  rowResults?: AtomicImportRowResult[];
  failedBatches: BulkImportBatchFailure[];
  jobId?: string | null;
  jobWarning?: string;
  d1Sync?: ProductEventSyncOutcome;
  error?: string;
}

async function executeSingleProductBatchUpsert(
  batchRows: Record<string, any>[],
  ignoreDuplicates = true
): Promise<{ rows: any[]; error?: string }> {
  const workingRows = batchRows.map((r) => ({ ...r }));
  let result = await supabase
    .from('products')
    .upsert(workingRows, {
      onConflict: 'slug',
      ignoreDuplicates,
    })
    .select(ADMIN_PRODUCT_LIST_COLUMNS);

  for (let attempt = 0; attempt < 8 && result.error; attempt++) {
    const msg = result.error.message || '';
    const match =
      msg.match(/'([^']+)' column/) ||
      msg.match(/column\s+(?:products\.)?([a-zA-Z0-9_]+)\s+does not exist/i);
    if (match && match[1] && workingRows[0]?.[match[1]] !== undefined) {
      workingRows.forEach((p) => {
        delete p[match[1]];
      });
      result = await supabase
        .from('products')
        .upsert(workingRows, {
          onConflict: 'slug',
          ignoreDuplicates,
        })
        .select(ADMIN_PRODUCT_LIST_COLUMNS);
    } else {
      break;
    }
  }

  if (result.error) {
    return { rows: [], error: result.error.message || 'Batch upsert failed' };
  }

  return { rows: Array.isArray(result.data) ? result.data : [] };
}

/**
 * Fast bulk product upsert in batches of 200 rows with `onConflict: 'slug'`.
 * Pauses realtime listeners & auto-refetching while running, and bumps `cache_versions` ONCE after completion.
 */
export async function upsertProductsInBatches(
  productsList: Array<ProductFormData & { slug?: string }>,
  options: {
    batchSize?: number;
    ignoreDuplicates?: boolean;
    onProgress?: (progress: BulkUpsertBatchProgress) => void;
  } = {}
): Promise<BulkUpsertBatchResult> {
  if (!productsList || productsList.length === 0) {
    return { products: [], insertedCount: 0, skippedDuplicates: 0, failedBatches: [] };
  }
  if (!isSupabaseConfigured()) {
    return {
      products: [],
      insertedCount: 0,
      skippedDuplicates: 0,
      failedBatches: [],
      error: 'Supabase is not configured',
    };
  }

  const batchSize = Math.max(1, Math.min(BULK_UPSERT_BATCH_SIZE, options.batchSize ?? BULK_UPSERT_BATCH_SIZE));
  const ignoreDuplicates = options.ignoreDuplicates ?? true;

  setRealtimeSyncPaused(true);

  try {
    await loadCategoriesFromSupabase();

    // Calculate baseSortOrder once (1 query instead of per-row)
    const firstBulkPlacement = productsList[0]?.display_placement;
    const isCustomBulk = firstBulkPlacement === 'custom' && productsList[0]?.sort_order !== undefined;
    const isPlaceAtTop = firstBulkPlacement !== 'bottom' && productsList[0]?.is_placement_top !== false;
    let baseSortOrder = 0;

    let atomicSortOrders: number[] | null = null;
    if (isCustomBulk) {
      baseSortOrder = Number(productsList[0].sort_order);
    } else {
      const direction = isPlaceAtTop ? 'top' : 'bottom';
      try {
        const { data: rpcOrders, error: rpcErr } = await supabase.rpc('allocate_product_sort_order_batch', {
          p_count: productsList.length,
          p_direction: direction,
          p_step: 10,
        });
        if (!rpcErr && Array.isArray(rpcOrders) && rpcOrders.length === productsList.length) {
          atomicSortOrders = rpcOrders.map((n: any) => Number(n));
        } else if (rpcErr && !isMissingRpcError(rpcErr)) {
          console.warn('allocate_product_sort_order_batch RPC error:', rpcErr.message);
        }
      } catch {
        // Fallback below only if Phase 2 RPC not yet deployed
      }

      if (!atomicSortOrders) {
        if (isPlaceAtTop) {
          try {
            const { data: maxRows } = await supabase
              .from('products')
              .select('sort_order')
              .order('sort_order', { ascending: false })
              .limit(1);
            const currentMax = maxRows && maxRows.length > 0 && maxRows[0].sort_order != null ? Number(maxRows[0].sort_order) : 0;
            baseSortOrder = Math.max(0, currentMax) + 10;
          } catch {
            baseSortOrder = 10;
          }
        } else {
          try {
            const { data: minRows } = await supabase
              .from('products')
              .select('sort_order')
              .order('sort_order', { ascending: true })
              .limit(1);
            const currentMin = minRows && minRows.length > 0 && minRows[0].sort_order != null ? Number(minRows[0].sort_order) : 0;
            baseSortOrder = Math.min(0, currentMin) - 10;
          } catch {
            baseSortOrder = -10;
          }
        }
      }
    }

    // Sequential SKU allocation once for all items (reuse caller-provided preview batch when unique)
    const explicitCodesList = productsList.map((p) => normalizeProductCodeDigits(p.code)).filter(Boolean);
    const allExplicitUnique =
      explicitCodesList.length === productsList.length &&
      new Set(explicitCodesList.map((c) => c.toUpperCase())).size === productsList.length;

    const preferredStartCode = productsList.find((p) => p.code?.trim())?.code?.trim();
    const serialBatchCodes = allExplicitUnique
      ? explicitCodesList
      : await fetchNextSerialProductCodeBatch(productsList.length, preferredStartCode);
    const assignedBatchSet = new Set<string>();

    // Pre-resolve category UUIDs once per unique (mainId, subId) pair (prevents N*findOrCreateCategory)
    const resolvedCategoryUuidMap = new Map<string, string | null>();
    const payloads: Record<string, any>[] = [];

    for (let i = 0; i < productsList.length; i++) {
      const formData = productsList[i];
      const catInfo = resolveCategoryHierarchy({
        mainId: formData.main_category_id,
        mainName: formData.main_category_name,
        subId: formData.subcategory_id,
        subName: formData.subcategory_name,
      });

      const cleanName = (formData.name || 'Product').trim();
      const explicitCode = normalizeProductCodeDigits(formData.code);
      let generatedCode = serialBatchCodes[i];
      if (allExplicitUnique && explicitCode && !assignedBatchSet.has(explicitCode.toUpperCase())) {
        generatedCode = explicitCode;
      }
      assignedBatchSet.add(generatedCode.toUpperCase());

      const slug = buildCanonicalProductSlug({
        name: cleanName,
        code: generatedCode,
        mainCategoryId: catInfo.main_category_id,
        subcategoryId: catInfo.subcategory_id,
        explicitSlug: formData.slug,
        uniqueSuffix: `${i + 1}`,
      });

      let categoryUuid: string | null = formData.category_id || null;
      if (!categoryUuid) {
        if (!formData.main_category_id) {
          return {
            products: [],
            insertedCount: 0,
            skippedDuplicates: 0,
            failedBatches: [],
            error: 'সকল প্রোডাক্টের জন্য সঠিক মেইন ক্যাটাগরি নির্বাচন করুন।',
          };
        }
        const pairKey = `${catInfo.main_category_id}::${catInfo.subcategory_id}`;
        if (resolvedCategoryUuidMap.has(pairKey)) {
          categoryUuid = resolvedCategoryUuidMap.get(pairKey) ?? null;
        } else {
          let catRes = await findOrCreateCategoryWithError(
            catInfo.main_category_id,
            catInfo.subcategory_id,
            catInfo.main_category_name,
            catInfo.subcategory_name
          );
          if (!catRes.id) {
            await loadCategoriesFromSupabase(true).catch(() => {});
            const refreshedCatInfo = resolveCategoryHierarchy({
              mainId: formData.main_category_id,
              mainName: formData.main_category_name,
              subId: formData.subcategory_id,
              subName: formData.subcategory_name,
            });
            catRes = await findOrCreateCategoryWithError(
              refreshedCatInfo.main_category_id,
              refreshedCatInfo.subcategory_id,
              refreshedCatInfo.main_category_name,
              refreshedCatInfo.subcategory_name
            );
          }
          if (!catRes.id) {
            return {
              products: [],
              insertedCount: 0,
              skippedDuplicates: 0,
              failedBatches: [],
              error: catRes.error || 'নির্বাচিত ক্যাটাগরিটি ডাটাবেজে নির্ধারণ করা যায়নি। ভুল ক্যাটাগরিতে প্রোডাক্ট সেভ বন্ধ করা হয়েছে।',
            };
          }
          categoryUuid = catRes.id;
          resolvedCategoryUuidMap.set(pairKey, categoryUuid);
        }
      }

      const isNewPostValue =
        formData.is_new_post !== undefined
          ? Boolean(formData.is_new_post)
          : i === 0
          ? Boolean(formData.is_new ?? true)
          : false;
      const imageUrl = normalizeProductSourceImageUrl(String(formData.image_url || '').trim()) || String(formData.image_url || '').trim();
      const rawNormalizedGallery =
        formData.gallery && formData.gallery.length > 0
          ? formData.gallery
              .map((u) => normalizeProductSourceImageUrl(String(u || '').trim()) || String(u || '').trim())
              .filter(Boolean)
          : imageUrl
          ? [imageUrl]
          : [];
      const hdGallery = Array.from(
        new Set(
          imageUrl && !rawNormalizedGallery.includes(imageUrl)
            ? [imageUrl, ...rawNormalizedGallery]
            : rawNormalizedGallery
        )
      );

      const itemSortOrder = atomicSortOrders
        ? atomicSortOrders[i]
        : isCustomBulk
        ? baseSortOrder - i
        : isPlaceAtTop
        ? baseSortOrder + (productsList.length - 1 - i)
        : baseSortOrder - i;

      payloads.push({
        name: cleanName,
        slug,
        description: formData.description?.trim() || '',
        category_id: categoryUuid || null,
        reseller_price: Number(formData.reseller_price ?? 0),
        regular_price: Number(formData.regular_price ?? 0),
        cost_price: Number(formData.cost_price ?? 0),
        stock_status: formData.stock_status || 'in_stock',
        stock_quantity: resolveStockQuantityValue(formData.stock_quantity, 100),
        image_url: imageUrl,
        gallery: hdGallery,
        sizes: (formData.sizes || []).map((s) => String(s).trim()).filter(Boolean),
        colors: (formData.colors || [])
          .map((c) => String(c).trim())
          .filter((c) => Boolean(c) && c.toLowerCase() !== 'default'),
        is_active: formData.is_active !== undefined ? Boolean(formData.is_active) : true,
        is_new: isNewPostValue,
        is_boosting: formData.is_boosting !== undefined ? Boolean(formData.is_boosting) : false,
        is_saas: false,
        is_verified: Boolean(formData.is_verified),
        unit: formData.unit || 'Piece',
        rating: formData.rating != null ? Number(formData.rating) : 5,
        code: generatedCode,
        is_top_selling: formData.is_top_selling !== undefined ? Boolean(formData.is_top_selling) : false,
        sort_order: itemSortOrder,
        ...(formData.post_group_key !== undefined
          ? { post_group_key: formData.post_group_key ? String(formData.post_group_key).trim() : null }
          : {}),
      });
    }

    // Deduplicate slugs within the batch payload itself so Postgres ON CONFLICT does not throw 21000
    const seenSlugsInImport = new Set<string>();
    const uniquePayloads: Record<string, any>[] = [];
    let preSkippedDuplicates = 0;
    for (const payload of payloads) {
      if (seenSlugsInImport.has(payload.slug)) {
        preSkippedDuplicates += 1;
        continue;
      }
      seenSlugsInImport.add(payload.slug);
      uniquePayloads.push(payload);
    }

    const batches: Record<string, any>[][] = [];
    for (let i = 0; i < uniquePayloads.length; i += batchSize) {
      batches.push(uniquePayloads.slice(i, i + batchSize));
    }

    const insertedProducts: AdminProductItem[] = [];
    const failedBatches: BulkImportBatchFailure[] = [];
    let skippedDuplicates = preSkippedDuplicates;
    let processedRows = preSkippedDuplicates;

    for (let batchIndex = 0; batchIndex < batches.length; batchIndex++) {
      const batchRows = batches[batchIndex];
      const { rows, error } = await executeSingleProductBatchUpsert(batchRows, ignoreDuplicates);

      if (error) {
        failedBatches.push({ batchIndex, rows: batchRows, error });
      } else {
        const mapped = rows.map((row: any) => rowToAdminProduct(row));
        insertedProducts.push(...mapped);
        if (ignoreDuplicates) {
          skippedDuplicates += Math.max(0, batchRows.length - mapped.length);
        }
      }

      processedRows += batchRows.length;
      options.onProgress?.({
        completedBatches: batchIndex + 1,
        totalBatches: batches.length,
        processedRows,
        totalRows: productsList.length,
        insertedCount: insertedProducts.length,
        skippedDuplicates,
        failedBatchCount: failedBatches.length,
      });
    }

    let d1Sync: ProductEventSyncOutcome | undefined;
    if (insertedProducts.length > 0) {
      const createdIds = new Set(insertedProducts.map((p) => p.id));
      const currentCached = getCachedProducts().filter((p) => !createdIds.has(p.id));
      setCachedProducts([...insertedProducts.slice(0, DEFAULT_PRODUCTS_PAGE_SIZE), ...currentCached].slice(0, DEFAULT_PRODUCTS_PAGE_SIZE));
      insertedProducts.slice(0, 24).forEach((prod) => {
        upsertAdminProductInQueryCache(
          { ...prod, image_url: getHdProductImageUrl(prod.image_url) },
          'create'
        );
      });
      clearProductQueryCaches({ skipQueryInvalidation: true, skipEventDispatch: true });
      // Bump cache_versions ONCE after all batches finish, and debounce list invalidation by 30s
      await refreshCacheVersionAfterMutation('products', {
        skipQueryInvalidation: true,
        skipEventDispatch: true,
      });
      scheduleAdminProductsInvalidation();
      d1Sync = await syncChangedProductIds(
        'upsert',
        insertedProducts.map((p) => p.id)
      );
      const syncPartial = failedBatches.length > 0 || (!d1Sync.ok && !d1Sync.disabled);
      void recordSyncLog({
        entity_type: 'products',
        action: 'create',
        status: syncPartial ? 'partial' : 'success',
        target_name: `${insertedProducts.length} টি বাল্ক প্রোডাক্ট`,
        details: `ব্যাচ আপলোড সম্পন্ন (${batches.length} ব্যাচ, ডুপ্লিকেট স্কিপ: ${skippedDuplicates})${
          !d1Sync.ok && !d1Sync.disabled ? ` | D1 sync pending (${d1Sync.failedIds.length} failed)` : ''
        }`,
      });
    }

    return {
      products: insertedProducts,
      insertedCount: insertedProducts.length,
      skippedDuplicates,
      failedBatches,
      d1Sync,
      error: failedBatches.length > 0 ? failedBatches[0].error : undefined,
    };
  } catch (err: any) {
    console.error('upsertProductsInBatches exception:', err);
    return {
      products: [],
      insertedCount: 0,
      skippedDuplicates: 0,
      failedBatches: [],
      error: err?.message || 'Failed to bulk import products',
    };
  } finally {
    setRealtimeSyncPaused(false);
  }
}

/**
 * Retry only failed 200-row batches from a previous bulk import, bumping cache_versions ONCE at the end.
 */
export async function retryBulkProductBatches(
  failedBatches: BulkImportBatchFailure[],
  options: {
    ignoreDuplicates?: boolean;
    onProgress?: (progress: BulkUpsertBatchProgress) => void;
  } = {}
): Promise<BulkUpsertBatchResult> {
  if (!failedBatches || failedBatches.length === 0) {
    return { products: [], insertedCount: 0, skippedDuplicates: 0, failedBatches: [] };
  }

  const ignoreDuplicates = options.ignoreDuplicates ?? true;
  const totalRows = failedBatches.reduce((sum, b) => sum + b.rows.length, 0);

  setRealtimeSyncPaused(true);
  try {
    const insertedProducts: AdminProductItem[] = [];
    const stillFailed: BulkImportBatchFailure[] = [];
    let skippedDuplicates = 0;
    let processedRows = 0;

    for (let i = 0; i < failedBatches.length; i++) {
      const batch = failedBatches[i];
      const { rows, error } = await executeSingleProductBatchUpsert(batch.rows, ignoreDuplicates);

      if (error) {
        stillFailed.push({ ...batch, error });
      } else {
        const mapped = rows.map((row: any) => rowToAdminProduct(row));
        insertedProducts.push(...mapped);
        if (ignoreDuplicates) {
          skippedDuplicates += Math.max(0, batch.rows.length - mapped.length);
        }
      }

      processedRows += batch.rows.length;
      options.onProgress?.({
        completedBatches: i + 1,
        totalBatches: failedBatches.length,
        processedRows,
        totalRows,
        insertedCount: insertedProducts.length,
        skippedDuplicates,
        failedBatchCount: stillFailed.length,
      });
    }

    let d1Sync: ProductEventSyncOutcome | undefined;
    if (insertedProducts.length > 0) {
      insertedProducts.slice(0, 24).forEach((prod) => {
        upsertAdminProductInQueryCache(
          { ...prod, image_url: getHdProductImageUrl(prod.image_url) },
          'create'
        );
      });
      clearProductQueryCaches({ skipQueryInvalidation: true, skipEventDispatch: true });
      await refreshCacheVersionAfterMutation('products', {
        skipQueryInvalidation: true,
        skipEventDispatch: true,
      });
      scheduleAdminProductsInvalidation();
      d1Sync = await syncChangedProductIds(
        'upsert',
        insertedProducts.map((p) => p.id)
      );
      syncProductVisualHashesInBackground(
        insertedProducts.map((prod) => ({
          productId: prod.id,
          imageUrl: prod.image_url,
          name: prod.name,
          code: prod.code,
          categoryName: prod.subcategory_name || prod.main_category_name || prod.category_name,
        }))
      );
    }

    return {
      products: insertedProducts,
      insertedCount: insertedProducts.length,
      skippedDuplicates,
      failedBatches: stillFailed,
      d1Sync,
      error: stillFailed.length > 0 ? stillFailed[0].error : undefined,
    };
  } finally {
    setRealtimeSyncPaused(false);
  }
}

/**
 * Phase 2 Atomic CSV/JSON Bulk Import via `public.bulk_import_products_atomic`.
 * - Requires stable SKU/code (never random slugs).
 * - Default mode `'skip'`; optional `'update'` changes ONLY columns present in the file.
 * - Preserves stock_quantity=0, strict booleans, and exact source image URLs verbatim.
 * - Allocates sort_order atomically inside PostgreSQL.
 */
export async function importParsedProductsAtomically(
  parsedRows: ParsedImportRow[],
  options: {
    mode?: BulkImportMode;
    batchSize?: number;
    displayPlacement?: 'top' | 'bottom';
    defaultMainCategoryId?: string;
    defaultMainCategoryName?: string;
    defaultSubcategoryId?: string;
    defaultSubcategoryName?: string;
    fileName?: string | null;
    onJobCreated?: (jobId: string) => void;
    onProgress?: (progress: BulkUpsertBatchProgress) => void;
  } = {}
): Promise<BulkUpsertBatchResult> {
  if (!parsedRows || parsedRows.length === 0) {
    return {
      products: [],
      insertedCount: 0,
      updatedCount: 0,
      skippedDuplicates: 0,
      errorCount: 0,
      rowResults: [],
      failedBatches: [],
    };
  }
  if (!isSupabaseConfigured()) {
    return {
      products: [],
      insertedCount: 0,
      updatedCount: 0,
      skippedDuplicates: 0,
      errorCount: 0,
      rowResults: [],
      failedBatches: [],
      error: 'Supabase is not configured',
    };
  }

  const mode: BulkImportMode = options.mode === 'update' ? 'update' : 'skip';
  const batchSize = Math.max(1, Math.min(BULK_UPSERT_BATCH_SIZE, options.batchSize ?? BULK_UPSERT_BATCH_SIZE));
  const displayPlacement = options.displayPlacement === 'bottom' ? 'bottom' : 'top';

  setRealtimeSyncPaused(true);

  try {
    await loadCategoriesFromSupabase();

    // Resolve default category UUID once (used ONLY for INSERT, never overwrites UPDATE rows)
    let defaultCategoryUuid: string | null = null;
    if (options.defaultMainCategoryId || options.defaultSubcategoryId) {
      const defCatInfo = resolveCategoryHierarchy({
        mainId: options.defaultMainCategoryId,
        mainName: options.defaultMainCategoryName,
        subId: options.defaultSubcategoryId,
        subName: options.defaultSubcategoryName,
      });
      defaultCategoryUuid = await findOrCreateCategory(
        defCatInfo.main_category_id,
        defCatInfo.subcategory_id,
        defCatInfo.main_category_name,
        defCatInfo.subcategory_name
      );
    }

    const resolvedCategoryUuidMap = new Map<string, string | null>();
    const payloads: Record<string, any>[] = [];

    for (const row of parsedRows) {
      if (row.status !== 'valid') continue;

      const presentSet = new Set(row.presentColumns);
      const hasExplicitCategoryCols =
        presentSet.has('category_id') ||
        presentSet.has('main_category_id') ||
        presentSet.has('subcategory_id') ||
        presentSet.has('main_category_name') ||
        presentSet.has('subcategory_name');

      const rpcPayload: Record<string, any> = {
        row_number: row.rowNumber,
        code: row.code,
        display_placement: displayPlacement,
      };

      const serverPresent: string[] = [];

      const copyIfPresent = (col: string, value: unknown) => {
        if (value === undefined) return;
        rpcPayload[col] = value;
        serverPresent.push(col);
      };

      if (presentSet.has('name')) copyIfPresent('name', row.data.name);
      if (presentSet.has('slug')) copyIfPresent('slug', row.data.slug);
      if (presentSet.has('description')) copyIfPresent('description', row.data.description);
      if (presentSet.has('reseller_price')) copyIfPresent('reseller_price', row.data.reseller_price);
      if (presentSet.has('regular_price')) copyIfPresent('regular_price', row.data.regular_price);
      if (presentSet.has('cost_price')) copyIfPresent('cost_price', row.data.cost_price);
      if (presentSet.has('stock_quantity')) copyIfPresent('stock_quantity', row.data.stock_quantity);
      if (presentSet.has('stock_status')) copyIfPresent('stock_status', row.data.stock_status);
      // Save source image URLs EXACTLY as supplied (verbatim)
      if (presentSet.has('image_url')) copyIfPresent('image_url', row.data.image_url);
      if (presentSet.has('gallery')) copyIfPresent('gallery', row.data.gallery);
      if (presentSet.has('sizes')) copyIfPresent('sizes', row.data.sizes);
      if (presentSet.has('colors')) copyIfPresent('colors', row.data.colors);
      if (presentSet.has('is_active')) copyIfPresent('is_active', row.data.is_active);
      if (presentSet.has('is_new')) copyIfPresent('is_new', row.data.is_new);
      if (presentSet.has('is_boosting')) copyIfPresent('is_boosting', row.data.is_boosting);
      if (presentSet.has('is_top_selling')) copyIfPresent('is_top_selling', row.data.is_top_selling);
      if (presentSet.has('is_verified')) copyIfPresent('is_verified', row.data.is_verified);
      if (presentSet.has('unit')) copyIfPresent('unit', row.data.unit);
      if (presentSet.has('rating')) copyIfPresent('rating', row.data.rating);
      if (presentSet.has('sort_order')) copyIfPresent('sort_order', row.data.sort_order);

      if (hasExplicitCategoryCols) {
        if (presentSet.has('category_id') && row.data.category_id) {
          copyIfPresent('category_id', row.data.category_id);
        } else {
          const catInfo = resolveCategoryHierarchy({
            mainId: row.data.main_category_id || options.defaultMainCategoryId,
            mainName: row.data.main_category_name || options.defaultMainCategoryName,
            subId: row.data.subcategory_id || options.defaultSubcategoryId,
            subName: row.data.subcategory_name || options.defaultSubcategoryName,
          });
          const pairKey = `${catInfo.main_category_id}::${catInfo.subcategory_id}`;
          let resolvedUuid: string | null = null;
          if (resolvedCategoryUuidMap.has(pairKey)) {
            resolvedUuid = resolvedCategoryUuidMap.get(pairKey) ?? null;
          } else {
            resolvedUuid = await findOrCreateCategory(
              catInfo.main_category_id,
              catInfo.subcategory_id,
              catInfo.main_category_name,
              catInfo.subcategory_name
            );
            resolvedCategoryUuidMap.set(pairKey, resolvedUuid);
          }
          if (resolvedUuid) copyIfPresent('category_id', resolvedUuid);
        }
      } else if (defaultCategoryUuid) {
        // Used strictly by SQL INSERT path when product is new; never overwrites UPDATE rows
        rpcPayload.default_category_id = defaultCategoryUuid;
      }

      rpcPayload.present_columns = serverPresent;
      payloads.push(rpcPayload);
    }

    const batches: Record<string, any>[][] = [];
    for (let i = 0; i < payloads.length; i += batchSize) {
      batches.push(payloads.slice(i, i + batchSize));
    }

    // Persist import job + pending rows before executing RPC batches (Phase 4 durability)
    let jobId: string | null = null;
    let jobWarning: string | undefined;
    const jobRes = await createPersistedImportJob({
      mode,
      batchSize,
      payloads,
      fileName: options.fileName,
      defaultMainCategoryId: options.defaultMainCategoryId,
      defaultSubcategoryId: options.defaultSubcategoryId,
    });
    if (jobRes.job?.id) {
      jobId = jobRes.job.id;
      options.onJobCreated?.(jobId);
    } else if (jobRes.error) {
      jobWarning = jobRes.tableMissing
        ? 'Phase 4 SQL migration (product_import_jobs) apply করা হয়নি; জব ডাটাবেজে সংরক্ষিত হয়নি।'
        : `ইমপোর্ট জব সংরক্ষণে সতর্কতা: ${jobRes.error}`;
    }

    const savedProducts: AdminProductItem[] = [];
    const failedBatches: BulkImportBatchFailure[] = [];
    const rowResults: AtomicImportRowResult[] = [];
    let insertedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    let errorCount = 0;
    let processedRows = 0;

    for (let batchIndex = 0; batchIndex < batches.length; batchIndex++) {
      const batchRows = batches[batchIndex];
      const { data: rpcData, error: rpcError } = await supabase.rpc('bulk_import_products_atomic', {
        p_rows: batchRows,
        p_mode: mode,
      });

      if (rpcError) {
        const message = isMissingRpcError(rpcError)
          ? 'Phase 2 SQL migration (bulk_import_products_atomic) এখনো Supabase-এ apply করা হয়নি।'
          : rpcError.message || 'Atomic bulk import RPC failed';
        failedBatches.push({ batchIndex, rows: batchRows, error: message });
        if (jobId) {
          await checkpointImportJobBatch({
            jobId,
            batchRows,
            rowResults: [],
            batchError: message,
          });
        }
        if (isMissingRpcError(rpcError)) {
          // Stop immediately rather than spamming failing batches
          processedRows += batchRows.length;
          options.onProgress?.({
            completedBatches: batchIndex + 1,
            totalBatches: batches.length,
            processedRows,
            totalRows: payloads.length,
            insertedCount,
            updatedCount,
            skippedDuplicates: skippedCount,
            errorCount,
            failedBatchCount: failedBatches.length,
          });
          break;
        }
      } else if (rpcData) {
        const batchResults: AtomicImportRowResult[] = Array.isArray(rpcData.results) ? rpcData.results : [];
        insertedCount += Number(rpcData.inserted_count || 0);
        updatedCount += Number(rpcData.updated_count || 0);
        skippedCount += Number(rpcData.skipped_count || 0);
        errorCount += Number(rpcData.error_count || 0);
        if (batchResults.length > 0) {
          rowResults.push(...batchResults);
        }
        if (Array.isArray(rpcData.products)) {
          savedProducts.push(...rpcData.products.map((r: any) => rowToAdminProduct(r)));
        }
        if (jobId) {
          await checkpointImportJobBatch({
            jobId,
            batchRows,
            rowResults: batchResults,
            batchError: null,
          });
        }
      }

      processedRows += batchRows.length;
      options.onProgress?.({
        completedBatches: batchIndex + 1,
        totalBatches: batches.length,
        processedRows,
        totalRows: payloads.length,
        insertedCount,
        updatedCount,
        skippedDuplicates: skippedCount,
        errorCount,
        failedBatchCount: failedBatches.length,
      });
    }

    if (jobId) {
      await finalizeImportJobSummary(jobId, payloads.length);
    }

    let d1Sync: ProductEventSyncOutcome | undefined;
    if (insertedCount > 0 || updatedCount > 0) {
      clearProductQueryCaches({ skipQueryInvalidation: true, skipEventDispatch: true });
      await refreshCacheVersionAfterMutation('products', {
        skipQueryInvalidation: true,
        skipEventDispatch: true,
      });
      scheduleAdminProductsInvalidation();
      const changedIds = savedProducts.map((p) => p.id).filter(Boolean);
      d1Sync = await syncChangedProductIds('upsert', changedIds);
      const syncPartial =
        failedBatches.length > 0 || errorCount > 0 || (!d1Sync.ok && !d1Sync.disabled);
      void recordSyncLog({
        entity_type: 'products',
        action: mode === 'update' ? 'update' : 'create',
        status: syncPartial ? 'partial' : 'success',
        target_name: `${insertedCount + updatedCount} টি প্রোডাক্ট (SKU ইমপোর্ট)`,
        details: `Job: ${jobId || 'ephemeral'} | Mode: ${mode} | Inserted: ${insertedCount} | Updated: ${updatedCount} | Skipped: ${skippedCount} | Errors: ${errorCount}${
          !d1Sync.ok && !d1Sync.disabled ? ` | D1 sync pending (${d1Sync.failedIds.length} failed)` : ''
        }`,
      });
    }

    return {
      products: savedProducts,
      insertedCount,
      updatedCount,
      skippedDuplicates: skippedCount,
      errorCount,
      rowResults,
      failedBatches,
      jobId,
      jobWarning,
      d1Sync,
      error: failedBatches.length > 0 ? failedBatches[0].error : undefined,
    };
  } catch (err: any) {
    console.error('importParsedProductsAtomically exception:', err);
    return {
      products: [],
      insertedCount: 0,
      updatedCount: 0,
      skippedDuplicates: 0,
      errorCount: 0,
      rowResults: [],
      failedBatches: [],
      error: err?.message || 'Atomic bulk import failed',
    };
  } finally {
    setRealtimeSyncPaused(false);
  }
}

export async function retryAtomicImportBatches(
  failedBatches: BulkImportBatchFailure[],
  options: {
    mode?: BulkImportMode;
    jobId?: string | null;
    totalJobRows?: number;
    onProgress?: (progress: BulkUpsertBatchProgress) => void;
  } = {}
): Promise<BulkUpsertBatchResult> {
  if (!failedBatches || failedBatches.length === 0) {
    return {
      products: [],
      insertedCount: 0,
      updatedCount: 0,
      skippedDuplicates: 0,
      errorCount: 0,
      rowResults: [],
      failedBatches: [],
      jobId: options.jobId || null,
    };
  }

  const mode: BulkImportMode = options.mode === 'update' ? 'update' : 'skip';
  const totalRows = failedBatches.reduce((sum, b) => sum + b.rows.length, 0);

  setRealtimeSyncPaused(true);
  try {
    const savedProducts: AdminProductItem[] = [];
    const stillFailed: BulkImportBatchFailure[] = [];
    const rowResults: AtomicImportRowResult[] = [];
    let insertedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    let errorCount = 0;
    let processedRows = 0;

    for (let i = 0; i < failedBatches.length; i++) {
      const batch = failedBatches[i];
      const { data: rpcData, error: rpcError } = await supabase.rpc('bulk_import_products_atomic', {
        p_rows: batch.rows,
        p_mode: mode,
      });

      if (rpcError) {
        const errMsg = rpcError.message || 'Retry failed';
        stillFailed.push({ ...batch, error: errMsg });
        if (options.jobId) {
          await checkpointImportJobBatch({
            jobId: options.jobId,
            batchRows: batch.rows,
            rowResults: [],
            batchError: errMsg,
          });
        }
      } else if (rpcData) {
        const batchResults: AtomicImportRowResult[] = Array.isArray(rpcData.results) ? rpcData.results : [];
        insertedCount += Number(rpcData.inserted_count || 0);
        updatedCount += Number(rpcData.updated_count || 0);
        skippedCount += Number(rpcData.skipped_count || 0);
        errorCount += Number(rpcData.error_count || 0);
        if (batchResults.length > 0) rowResults.push(...batchResults);
        if (Array.isArray(rpcData.products)) {
          savedProducts.push(...rpcData.products.map((r: any) => rowToAdminProduct(r)));
        }
        if (options.jobId) {
          await checkpointImportJobBatch({
            jobId: options.jobId,
            batchRows: batch.rows,
            rowResults: batchResults,
            batchError: null,
          });
        }
      }

      processedRows += batch.rows.length;
      options.onProgress?.({
        completedBatches: i + 1,
        totalBatches: failedBatches.length,
        processedRows,
        totalRows,
        insertedCount,
        updatedCount,
        skippedDuplicates: skippedCount,
        errorCount,
        failedBatchCount: stillFailed.length,
      });
    }

    if (options.jobId) {
      await finalizeImportJobSummary(options.jobId, options.totalJobRows || totalRows);
    }

    let d1Sync: ProductEventSyncOutcome | undefined;
    if (insertedCount > 0 || updatedCount > 0) {
      clearProductQueryCaches({ skipQueryInvalidation: true, skipEventDispatch: true });
      await refreshCacheVersionAfterMutation('products', {
        skipQueryInvalidation: true,
        skipEventDispatch: true,
      });
      scheduleAdminProductsInvalidation();
      const changedIds = savedProducts.map((p) => p.id).filter(Boolean);
      d1Sync = await syncChangedProductIds('upsert', changedIds);
    }

    return {
      products: savedProducts,
      insertedCount,
      updatedCount,
      skippedDuplicates: skippedCount,
      errorCount,
      rowResults,
      failedBatches: stillFailed,
      jobId: options.jobId || null,
      d1Sync,
      error: stillFailed.length > 0 ? stillFailed[0].error : undefined,
    };
  } finally {
    setRealtimeSyncPaused(false);
  }
}

/**
 * Resumes a previously saved import job on explicit admin click.
 * Only pending and failed rows are re-submitted; SKU-keyed RPC keeps retries safe/idempotent.
 */
export async function resumePersistedImportJob(
  jobId: string,
  options: {
    mode: BulkImportMode;
    batchSize?: number;
    totalJobRows?: number;
    onProgress?: (progress: BulkUpsertBatchProgress) => void;
  }
): Promise<BulkUpsertBatchResult> {
  const { rows, error } = await fetchResumableImportJobRows(jobId);
  if (error) {
    return {
      products: [],
      insertedCount: 0,
      updatedCount: 0,
      skippedDuplicates: 0,
      errorCount: 0,
      rowResults: [],
      failedBatches: [],
      jobId,
      error,
    };
  }
  if (rows.length === 0) {
    await finalizeImportJobSummary(jobId, options.totalJobRows || 0);
    return {
      products: [],
      insertedCount: 0,
      updatedCount: 0,
      skippedDuplicates: 0,
      errorCount: 0,
      rowResults: [],
      failedBatches: [],
      jobId,
    };
  }

  const safeBatchSize = Math.max(1, Math.min(BULK_UPSERT_BATCH_SIZE, options.batchSize ?? BULK_UPSERT_BATCH_SIZE));
  const pendingBatches: BulkImportBatchFailure[] = [];
  for (let i = 0; i < rows.length; i += safeBatchSize) {
    const chunk = rows.slice(i, i + safeBatchSize);
    pendingBatches.push({
      batchIndex: chunk[0]?.batch_index ?? Math.floor(i / safeBatchSize),
      rows: chunk.map((r) => ({ ...r.raw_payload, row_number: r.row_number, code: r.code })),
      error: '',
    });
  }

  return retryAtomicImportBatches(pendingBatches, {
    mode: options.mode,
    jobId,
    totalJobRows: options.totalJobRows || rows.length,
    onProgress: options.onProgress,
  });
}

/**
 * Generates a unique, deterministic-safe grouping key for a multi-photo split SKU upload batch.
 */
export function buildPostGroupKeyForBatch(seedCode?: string | null, nonce?: string): string {
  const cleanCode = String(seedCode || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '')
    .slice(0, 24);
  const stamp = nonce
    ? String(nonce).replace(/[^a-z0-9_-]+/gi, '').slice(0, 24)
    : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  return cleanCode ? `batch_${cleanCode}_${stamp}` : `batch_${stamp}`;
}

/**
 * Builds linked serial-SKU product payloads for a multi-photo upload so EVERY row
 * preserves the full uploaded `gallery[]` AND shares one explicit `post_group_key`.
 * Only the first row carries `is_new_post: true` (when requested), while all sibling
 * rows stay linked in both Product Details and Post Feed without duplicating posts.
 */
export function buildSerialSplitProductPayloads(
  baseForm: Omit<ProductFormData, 'split_gallery_as_serial_products' | 'serial_codes'>,
  galleryList: string[],
  allocatedCodes: string[],
  options: { postGroupKey?: string } = {}
): ProductFormData[] {
  const normalizedGallery = Array.from(
    new Set(
      galleryList
        .map((u) => normalizeProductSourceImageUrl(String(u || '').trim()) || String(u || '').trim())
        .filter(Boolean)
    )
  );
  if (normalizedGallery.length === 0) return [];
  const existingGroupKey =
    typeof baseForm.post_group_key === 'string' && baseForm.post_group_key.trim()
      ? baseForm.post_group_key.trim()
      : '';
  const sharedGroupKey =
    options.postGroupKey?.trim() ||
    existingGroupKey ||
    (normalizedGallery.length > 1
      ? buildPostGroupKeyForBatch(allocatedCodes[0] || baseForm.code)
      : '');
  const wantsNewPost = Boolean(baseForm.is_new_post ?? true);

  return normalizedGallery.map((imgUrl, idx) => ({
    ...baseForm,
    code: allocatedCodes[idx] || (idx === 0 ? baseForm.code : ''),
    image_url: imgUrl,
    gallery: [...normalizedGallery],
    ...(sharedGroupKey ? { post_group_key: sharedGroupKey } : {}),
    is_new_post: idx === 0 ? wantsNewPost : false,
  }));
}

/**
 * Create Multiple Products in Supabase simultaneously (Bulk Multi-Variant Split)
 * Uses 200-row batched upserts with paused realtime and single cache_versions bump.
 */
export async function createBulkProducts(
  productsList: ProductFormData[]
): Promise<{
  products: AdminProductItem[];
  requestedCount?: number;
  insertedCount?: number;
  failedCount?: number;
  skippedDuplicates?: number;
  d1Sync?: ProductEventSyncOutcome;
  error?: string;
}> {
  const res = await upsertProductsInBatches(productsList, { ignoreDuplicates: true });
  const failedRowCount = res.failedBatches.reduce((sum, b) => sum + b.rows.length, 0);
  return {
    products: res.products,
    requestedCount: productsList.length,
    insertedCount: res.insertedCount,
    failedCount: failedRowCount,
    skippedDuplicates: res.skippedDuplicates,
    d1Sync: res.d1Sync,
    error: res.error,
  };
}

/**
 * Update an existing Product in Supabase
 */
export async function updateProduct(
  productId: string, 
  formData: Partial<ProductFormData>
): Promise<{ product?: AdminProductItem; d1Sync?: ProductEventSyncOutcome; error?: string }> {
  try {
    const dbUpdatePayload: Record<string, any> = {
      updated_at: new Date().toISOString()
    };

    if (formData.name !== undefined) dbUpdatePayload.name = formData.name.trim();
    if (formData.description !== undefined) dbUpdatePayload.description = formData.description.trim();
    if (formData.reseller_price !== undefined) dbUpdatePayload.reseller_price = Number(formData.reseller_price);
    if (formData.regular_price !== undefined) dbUpdatePayload.regular_price = Number(formData.regular_price);
    if (formData.stock_status !== undefined) dbUpdatePayload.stock_status = formData.stock_status;
    if (formData.image_url !== undefined) dbUpdatePayload.image_url = normalizeProductSourceImageUrl(formData.image_url);
    if (formData.gallery !== undefined) {
      dbUpdatePayload.gallery = Array.from(
        new Set(formData.gallery.map(normalizeProductSourceImageUrl).filter(Boolean))
      );
    }
    if (formData.is_active !== undefined) dbUpdatePayload.is_active = Boolean(formData.is_active);
    if (formData.is_verified !== undefined) dbUpdatePayload.is_verified = Boolean(formData.is_verified);
    if (formData.unit !== undefined) dbUpdatePayload.unit = formData.unit;
    if (formData.rating !== undefined) dbUpdatePayload.rating = formData.rating != null ? Number(formData.rating) : null;
    if (formData.cost_price !== undefined) dbUpdatePayload.cost_price = Number(formData.cost_price);
    if (formData.stock_quantity !== undefined) dbUpdatePayload.stock_quantity = Number(formData.stock_quantity);
    if (formData.sizes !== undefined) {
      dbUpdatePayload.sizes = formData.sizes.map((s) => String(s).trim()).filter(Boolean);
    }
    if (formData.colors !== undefined) {
      dbUpdatePayload.colors = formData.colors
        .map((c) => String(c).trim())
        .filter((c) => Boolean(c) && c.toLowerCase() !== 'default');
    }
    if (formData.code !== undefined) dbUpdatePayload.code = formData.code.trim();
    if (formData.is_boosting !== undefined) dbUpdatePayload.is_boosting = Boolean(formData.is_boosting);
    if (formData.is_top_selling !== undefined) dbUpdatePayload.is_top_selling = Boolean(formData.is_top_selling);
    if (formData.is_new_post !== undefined || formData.is_new !== undefined) {
      dbUpdatePayload.is_new = Boolean(formData.is_new_post || formData.is_new);
    }
    if (formData.post_group_key !== undefined) {
      dbUpdatePayload.post_group_key = formData.post_group_key
        ? String(formData.post_group_key).trim()
        : null;
    }

    // Handle sort_order and placement changes (explicit display_placement takes precedence over stale sort_order)
    const isValidUuidForSort = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(productId);
    if (formData.display_placement === 'keep') {
      // Keep existing sort_order in Supabase unchanged
    } else if (formData.display_placement === 'custom' && formData.sort_order !== undefined) {
      dbUpdatePayload.sort_order = Number(formData.sort_order);
    } else if (
      formData.display_placement === 'bottom' ||
      (formData.display_placement === undefined && formData.is_placement_top === false)
    ) {
      try {
        let minQuery = supabase
          .from('products')
          .select('sort_order')
          .order('sort_order', { ascending: true })
          .limit(1);
        if (isValidUuidForSort) {
          minQuery = minQuery.neq('id', productId);
        }
        const { data: minRows } = await minQuery;
        const currentMin = minRows && minRows.length > 0 && minRows[0].sort_order != null ? Number(minRows[0].sort_order) : 0;
        dbUpdatePayload.sort_order = Math.min(0, currentMin) - 10;
      } catch {
        dbUpdatePayload.sort_order = -10;
      }
    } else if (
      formData.display_placement === 'top' ||
      (formData.display_placement === undefined && formData.is_placement_top === true)
    ) {
      try {
        let maxQuery = supabase
          .from('products')
          .select('sort_order')
          .order('sort_order', { ascending: false })
          .limit(1);
        if (isValidUuidForSort) {
          maxQuery = maxQuery.neq('id', productId);
        }
        const { data: maxRows } = await maxQuery;
        const currentMax = maxRows && maxRows.length > 0 && maxRows[0].sort_order != null ? Number(maxRows[0].sort_order) : 0;
        dbUpdatePayload.sort_order = Math.max(0, currentMax) + 10;
      } catch {
        dbUpdatePayload.sort_order = 10;
      }
    } else if (formData.sort_order !== undefined) {
      dbUpdatePayload.sort_order = Number(formData.sort_order);
    }

    let resolvedCategoryUuid: string | null = formData.category_id || null;
    let catInfo = resolveCategoryHierarchy({
      mainId: formData.main_category_id,
      mainName: formData.main_category_name,
      subId: formData.subcategory_id,
      subName: formData.subcategory_name,
      legacyCategoryName: formData.category_name
    });

    if (formData.main_category_id && (formData.subcategory_id || catInfo.subcategory_id)) {
      resolvedCategoryUuid = await findOrCreateCategory(
        catInfo.main_category_id,
        catInfo.subcategory_id,
        catInfo.main_category_name,
        catInfo.subcategory_name
      );
      if (resolvedCategoryUuid) {
        dbUpdatePayload.category_id = resolvedCategoryUuid;
      }

      // Preserve existing product slug on normal edits so public URLs never break.
      // Only update slug if explicitly supplied; record previous slug when changed.
      if (formData.slug !== undefined) {
        const nextSlug = buildCanonicalProductSlug({
          name: formData.name || 'prd',
          code: formData.code,
          mainCategoryId: catInfo.main_category_id,
          subcategoryId: catInfo.subcategory_id,
          explicitSlug: formData.slug,
        });
        dbUpdatePayload.slug = nextSlug;
        if (isSupabaseConfigured()) {
          try {
            const { data: prevRow } = await supabase
              .from('products')
              .select('slug, previous_slugs')
              .eq('id', productId)
              .maybeSingle();
            const oldSlug = prevRow?.slug ? String(prevRow.slug).trim() : '';
            if (oldSlug && oldSlug !== nextSlug) {
              const prevList = Array.isArray((prevRow as any)?.previous_slugs)
                ? ((prevRow as any).previous_slugs as string[]).map((s) => String(s || '').trim()).filter(Boolean)
                : [];
              dbUpdatePayload.previous_slugs = Array.from(new Set([oldSlug, ...prevList])).slice(0, 20);
            }
          } catch {
            // Optional column; ignored automatically by extractMissingProductColumn if absent
          }
        }
      }
    }

    if (!isSupabaseConfigured()) {
      const cached = getCachedProducts();
      const idx = cached.findIndex(p => p.id === productId || p.slug === productId);
      if (idx > -1) {
        cached[idx] = { 
          ...cached[idx], 
          ...formData,
          main_category_id: catInfo.main_category_id,
          main_category_name: catInfo.main_category_name,
          subcategory_id: catInfo.subcategory_id,
          subcategory_name: catInfo.subcategory_name,
          category_name: catInfo.main_category_name,
          sub_category: catInfo.subcategory_name,
          sort_order: dbUpdatePayload.sort_order ?? cached[idx].sort_order ?? 0,
          updated_at: new Date().toISOString() 
        } as AdminProductItem;
        return { product: cached[idx] };
      }
      return { error: 'Product not found in cache' };
    }

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(productId);
    const runUpdate = async () => {
      let updateQuery = supabase.from('products').update(dbUpdatePayload);
      if (isUuid) {
        updateQuery = updateQuery.eq('id', productId);
      } else {
        updateQuery = updateQuery.or(`id.eq.${productId},slug.eq.${productId}`);
      }
      return updateQuery
        .select(activeAdminDetailColumns.join(', '))
        .single();
    };

    let updateResult = await runUpdate();
    let slugRetryCount = 0;
    for (let attempt = 0; attempt < 8 && updateResult.error; attempt++) {
      if (isUniqueViolationError(updateResult.error) && dbUpdatePayload.slug && slugRetryCount < 5) {
        dbUpdatePayload.slug = buildSuffixedSlug(dbUpdatePayload.slug, slugRetryCount);
        slugRetryCount++;
        updateResult = await runUpdate();
        continue;
      }

      const missingCol = extractMissingProductColumn(updateResult.error.message);
      let retried = false;
      if (missingCol && dbUpdatePayload[missingCol] !== undefined) {
        console.warn(`Removing invalid column '${missingCol}' and retrying product update...`);
        delete dbUpdatePayload[missingCol];
        retried = true;
      }
      if (
        missingCol &&
        activeAdminDetailColumns.includes(missingCol) &&
        !['id', 'name', 'regular_price'].includes(missingCol)
      ) {
        activeAdminDetailColumns = activeAdminDetailColumns.filter((c) => c !== missingCol);
        retried = true;
      }
      if (retried) {
        updateResult = await runUpdate();
      } else {
        break;
      }
    }

    // Safe minimal projection fallback if any unexpected schema column projection failed during update
    if (updateResult.error && !isUniqueViolationError(updateResult.error)) {
      console.warn('Full column projection failed during update, retrying with safe core columns:', updateResult.error.message);
      let fallbackQuery = supabase.from('products').update(dbUpdatePayload);
      if (isUuid) {
        fallbackQuery = fallbackQuery.eq('id', productId);
      } else {
        fallbackQuery = fallbackQuery.or(`id.eq.${productId},slug.eq.${productId}`);
      }
      const fallbackResult = await fallbackQuery
        .select('id, name, slug, code, category_id, image_url, regular_price, stock_status, is_active, updated_at')
        .single();
      if (!fallbackResult.error && fallbackResult.data) {
        updateResult = fallbackResult as any;
      }
    }

    const data = updateResult.data as any;
    const error = updateResult.error;

    if (error) {
      console.error('Failed to update product in Supabase:', error.message);
      void recordSyncLog({
        entity_type: 'products',
        action: 'update',
        status: 'failed',
        target_name: formData.name || productId,
        details: error.message || 'প্রোডাক্ট আপডেট করতে সমস্যা হয়েছে।',
      });
      return { error: error.message || 'প্রোডাক্ট আপডেট করতে সমস্যা হয়েছে।' };
    }

    const finalCatInfo = formData.main_category_id
      ? catInfo
      : resolveCategoryHierarchy({
          categoryId: data.category_id,
          productSlug: data.slug,
        });

    const resolvedSizes = Array.isArray(data.sizes)
      ? data.sizes.map((s: any) => String(s).trim()).filter(Boolean)
      : (formData.sizes || []);

    const resolvedColors = Array.isArray(data.colors)
      ? data.colors.map((c: any) => String(c).trim()).filter((c: string) => Boolean(c) && c.toLowerCase() !== 'default')
      : (formData.colors || []).map((c) => String(c).trim()).filter((c) => Boolean(c) && c.toLowerCase() !== 'default');

    const updated: AdminProductItem = {
      id: data.id,
      name: data.name,
      slug: data.slug,
      code: (data.code && String(data.code).trim()) || formData.code?.trim() || '',
      category_id: data.category_id,
      main_category_id: finalCatInfo.main_category_id,
      main_category_name: finalCatInfo.main_category_name,
      subcategory_id: finalCatInfo.subcategory_id,
      subcategory_name: finalCatInfo.subcategory_name,
      category_name: finalCatInfo.main_category_name,
      sub_category: finalCatInfo.subcategory_name,
      description: data.description !== undefined && data.description !== null ? data.description : (formData.description || ''),
      reseller_price: Number(data.reseller_price ?? formData.reseller_price ?? 0),
      regular_price: Number(data.regular_price || 0),
      cost_price:
        data.cost_price !== undefined && data.cost_price !== null
          ? Number(data.cost_price)
          : formData.cost_price !== undefined
          ? Number(formData.cost_price)
          : undefined,
      stock_quantity:
        data.stock_quantity !== undefined && data.stock_quantity !== null
          ? Number(data.stock_quantity)
          : formData.stock_quantity !== undefined
          ? Number(formData.stock_quantity)
          : (data.stock_status === 'out_of_stock' ? 0 : 100),
      stock_status: data.stock_status || 'in_stock',
      image_url: data.image_url,
      gallery: Array.isArray(data.gallery) && data.gallery.length > 0 ? data.gallery : [data.image_url],
      sizes: resolvedSizes,
      colors: resolvedColors,
      is_active: data.is_active,
      is_new: data.is_new,
      is_new_post: (data as any).is_new_post !== undefined ? Boolean((data as any).is_new_post) : (formData.is_new_post !== undefined ? Boolean(formData.is_new_post) : (data.is_new ?? false)),
      is_verified: data.is_verified,
      is_boosting: data.is_boosting !== undefined ? Boolean(data.is_boosting) : formData.is_boosting,
      is_top_selling: data.is_top_selling !== undefined ? Boolean(data.is_top_selling) : formData.is_top_selling,
      sales_count: data.sales_count !== undefined && data.sales_count !== null ? Number(data.sales_count) : undefined,
      unit: data.unit !== undefined ? data.unit : formData.unit,
      rating: data.rating != null ? Number(data.rating) : (formData.rating != null ? Number(formData.rating) : undefined),
      sort_order: data.sort_order !== undefined && data.sort_order !== null ? Number(data.sort_order) : (dbUpdatePayload.sort_order ?? 0),
      created_at: data.created_at,
      updated_at: data.updated_at || new Date().toISOString(),
      categories: null
    };

    // Clear stale detail/page caches first, then patch fast cache & TanStack Query cache immediately
    const current = getCachedProducts();
    clearProductQueryCaches({ skipQueryInvalidation: true, skipEventDispatch: true });
    setCachedProducts(current.map(p => (p.id === productId || p.id === data.id) ? updated : p));
    upsertAdminProductInQueryCache(
      { ...updated, image_url: getHdProductImageUrl(updated.image_url) },
      'update'
    );
    await refreshCacheVersionAfterMutation('products', {
      skipQueryInvalidation: true,
      skipEventDispatch: false,
    });
    scheduleAdminProductsInvalidation();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('bexo_products_updated'));
    }
    if (
      formData.image_url !== undefined ||
      formData.name !== undefined ||
      formData.code !== undefined ||
      formData.main_category_id !== undefined ||
      formData.subcategory_id !== undefined
    ) {
      syncProductVisualHashesInBackground([
        {
          productId: updated.id,
          imageUrl: updated.image_url,
          name: updated.name,
          code: updated.code,
          categoryName: finalCatInfo.subcategory_name || finalCatInfo.main_category_name,
        },
      ]);
    }
    const d1Sync = await syncChangedProductIds('upsert', [updated.id]);
    void recordSyncLog({
      entity_type: 'products',
      action: 'update',
      status: !d1Sync.ok && !d1Sync.disabled ? 'partial' : 'success',
      target_name: updated.name,
      details: `ক্যাটাগরি: ${finalCatInfo.main_category_name} › ${finalCatInfo.subcategory_name}${
        !d1Sync.ok && !d1Sync.disabled ? ` | D1 sync pending (${d1Sync.failedIds.length} failed)` : ''
      }`,
    });

    return { product: updated, d1Sync };
  } catch (err: any) {
    console.error('Exception updating product:', err);
    void recordSyncLog({
      entity_type: 'products',
      action: 'update',
      status: 'failed',
      target_name: formData.name || productId,
      details: err.message || 'An unexpected error occurred while updating product.',
    });
    return { error: err.message || 'An unexpected error occurred while updating product.' };
  }
}

/**
 * Quick Helper to Move Product to Top or Bottom of Catalog
 */
export async function updateProductPlacement(
  productId: string,
  placement: 'top' | 'bottom'
): Promise<{ success: boolean; d1Sync?: ProductEventSyncOutcome; error?: string }> {
  return updateProduct(productId, {
    display_placement: placement,
    is_placement_top: placement === 'top'
  }).then(res => {
    if (res.error) return { success: false, error: res.error };
    return { success: true, d1Sync: res.d1Sync };
  });
}

/**
 * Delete a product from Supabase
 */
export async function deleteProduct(productId: string): Promise<{ success: boolean; d1Sync?: ProductEventSyncOutcome; error?: string }> {
  try {
    if (!isSupabaseConfigured()) {
      const cached = getCachedProducts();
      setCachedProducts(cached.filter(p => p.id !== productId));
      return { success: true };
    }

    const { data: rpcRes, error } = await supabase.rpc('delete_products_with_tombstone', {
      p_product_ids: [productId],
      p_reason: 'admin_single_delete',
    });

    if (error) {
      const errMsg = error.message || 'ডাটাবেজ থেকে প্রোডাক্ট ডিলিট করা যায়নি।';
      console.error('Error deleting product via tombstone RPC:', errMsg);
      void recordSyncLog({
        entity_type: 'products',
        action: 'delete',
        status: 'failed',
        target_name: productId,
        details: errMsg,
      });
      return { success: false, error: errMsg };
    }

    const confirmed = extractConfirmedDeletedIdsFromRpc(rpcRes, [productId]);
    if (!confirmed.ok) {
      const errMsg = confirmed.error || 'ডাটাবেজ থেকে প্রোডাক্ট ডিলিট হয়নি (0 rows deleted)।';
      console.error('Delete RPC returned 0 confirmed deletes for product:', productId);
      void recordSyncLog({
        entity_type: 'products',
        action: 'delete',
        status: 'failed',
        target_name: productId,
        details: errMsg,
      });
      return { success: false, error: errMsg };
    }

    // Remove from local cache after Supabase confirms deletion of the actual ID
    const deletedSet = new Set(confirmed.deletedIds.map((id) => id.toLowerCase()));
    const cached = getCachedProducts();
    setCachedProducts(cached.filter(p => !deletedSet.has(p.id.toLowerCase())));
    clearProductQueryCaches();
    await refreshCacheVersionAfterMutation('products');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('bexo_products_updated'));
    }
    const d1Sync = await syncChangedProductIds('delete', confirmed.deletedIds);
    void recordSyncLog({
      entity_type: 'products',
      action: 'delete',
      status: !d1Sync.ok && !d1Sync.disabled ? 'partial' : 'success',
      target_name: productId,
      details: `প্রোডাক্ট ডাটাবেজ থেকে মুছে ফেলা হয়েছে${
        !d1Sync.ok && !d1Sync.disabled ? ` | D1 sync pending (${d1Sync.failedIds.length} failed)` : ' ও সিঙ্ক সম্পন্ন'
      }`,
    });

    return { success: true, d1Sync };
  } catch (err: any) {
    console.error('Exception deleting product:', err);
    void recordSyncLog({
      entity_type: 'products',
      action: 'delete',
      status: 'failed',
      target_name: productId,
      details: err.message || 'Failed to delete product.',
    });
    return { success: false, error: err.message || 'Failed to delete product.' };
  }
}

/**
 * Toggle active status of product
 */
export async function toggleProductStatus(productId: string, currentStatus: boolean): Promise<{ success: boolean; d1Sync?: ProductEventSyncOutcome; error?: string }> {
  return updateProduct(productId, { is_active: !currentStatus }).then(res => {
    if (res.error) return { success: false, error: res.error };
    return { success: true, d1Sync: res.d1Sync };
  });
}

/**
 * Toggle New Post (is_new_post) status of product
 */
export async function toggleProductNewPost(productId: string, currentStatus: boolean): Promise<{ success: boolean; d1Sync?: ProductEventSyncOutcome; error?: string }> {
  return updateProduct(productId, { is_new_post: !currentStatus }).then(res => {
    if (res.error) return { success: false, error: res.error };
    return { success: true, d1Sync: res.d1Sync };
  });
}

/**
 * Toggle Boosting (is_boosting) status of product - sends to / removes from boosting products in Supabase
 */
export async function toggleProductBoosting(productId: string, currentStatus: boolean): Promise<{ success: boolean; d1Sync?: ProductEventSyncOutcome; error?: string }> {
  return updateProduct(productId, { is_boosting: !currentStatus }).then(res => {
    if (res.error) return { success: false, error: res.error };
    return { success: true, d1Sync: res.d1Sync };
  });
}

/**
 * Toggle Top Selling (is_top_selling) status of product in Supabase
 */
export async function toggleProductTopSelling(productId: string, currentStatus: boolean): Promise<{ success: boolean; d1Sync?: ProductEventSyncOutcome; error?: string }> {
  return updateProduct(productId, { is_top_selling: !currentStatus }).then(res => {
    if (res.error) return { success: false, error: res.error };
    return { success: true, d1Sync: res.d1Sync };
  });
}

/**
 * Bulk update boosting status for multiple products in Supabase
 */
export async function bulkUpdateProductBoosting(productIds: string[], isBoosting: boolean): Promise<{ success: boolean; updatedCount?: number; d1Sync?: ProductEventSyncOutcome; error?: string }> {
  try {
    if (!isSupabaseConfigured() || productIds.length === 0) {
      return { success: true, updatedCount: 0 };
    }
    const cleanIds = Array.from(new Set(productIds.map((id) => String(id || '').trim()).filter(Boolean)));
    if (cleanIds.length === 0) return { success: true, updatedCount: 0 };
    const { data, error } = await supabase
      .from('products')
      .update({ is_boosting: isBoosting, updated_at: new Date().toISOString() })
      .in('id', cleanIds)
      .select('id');
    if (error) throw error;
    const updatedIds = Array.isArray(data) ? data.map((r: any) => String(r.id)).filter(Boolean) : [];
    let d1Sync: ProductEventSyncOutcome | undefined;
    if (updatedIds.length > 0) {
      clearProductQueryCaches();
      await refreshCacheVersionAfterMutation('products');
      d1Sync = await syncChangedProductIds('upsert', updatedIds);
    }
    return { success: true, updatedCount: updatedIds.length, d1Sync };
  } catch (err: any) {
    console.error('Exception bulk updating boosting:', err);
    return { success: false, error: err.message || 'Failed to update boosting status' };
  }
}

/**
 * Fetch Boosting & Top Selling products for storefront (paginated 50/page, slim feed columns)
 */
export async function fetchBoostingProducts(
  page = 1,
  pageSize = DEFAULT_PRODUCTS_PAGE_SIZE,
  cursor: string | null = null
): Promise<{ products: AdminProductItem[]; totalCount: number; hasMore: boolean; nextCursor?: string | null; error?: string }> {
  try {
    if (!isSupabaseConfigured()) {
      return { products: [], totalCount: 0, hasMore: false, nextCursor: null, error: 'Supabase is not configured' };
    }
    await loadCategoriesFromSupabase();
    const safePage = Math.max(1, page);
    const safeSize = Math.min(DEFAULT_PRODUCTS_PAGE_SIZE * 10, Math.max(1, pageSize));
    const from = (safePage - 1) * safeSize;

    const cfBoosting = await fetchCloudflareCatalogProducts({
      limit: safeSize,
      ...(cursor ? { cursor } : { offset: from }),
      filter: 'boosting',
      active_only: true,
    });
    if (cfBoosting) {
      const hydrated = await hydrateProductsWithResellerPricesIfSignedIn(cfBoosting.products);
      const products = hydrated.map((row: any) => rowToAdminProduct(row, { useHdImages: false }));
      const totalCount = typeof cfBoosting.totalCount === 'number' ? cfBoosting.totalCount : from + products.length;
      return {
        products,
        totalCount,
        hasMore: cfBoosting.hasMore ?? from + products.length < totalCount,
        nextCursor: cfBoosting.nextCursor ?? null,
      };
    }

    // Public storefront read path: NEVER fall back to direct Supabase reads.
    return {
      products: [],
      totalCount: 0,
      hasMore: false,
      nextCursor: null,
      error: 'Catalog temporarily unavailable. Please retry.',
    };
  } catch (err: any) {
    console.error('Exception fetching boosting products:', err);
    return { products: [], totalCount: 0, hasMore: false, nextCursor: null, error: err.message || 'Failed to fetch boosting products' };
  }
}

/**
 * Upload product image to Supabase Storage bucket 'products' preserving original dimensions and quality.
 */
export async function uploadProductImage(file: File): Promise<{ url?: string; error?: string }> {
  try {
    if (!isSupabaseConfigured()) {
      return { error: 'Supabase স্টোরেজ কনফিগার করা নেই।' };
    }

    const { compressImageToBlob } = await import('./imageOptimizer');
    let uploadBody: File | Blob = file;
    let fileExt = (file.name.split('.').pop() || 'jpg').toLowerCase();
    let contentType = file.type || 'image/jpeg';

    const isStandardWebImage =
      file.type === 'image/jpeg' || file.type === 'image/png' || file.type === 'image/webp';

    if (false) { // HD exact uploaded image: same format, no compression, no conversion
      try {
        const compressedBlob = await compressImageToBlob(file, 2400, 2400, 0.9, 1200 * 1024);
        if (compressedBlob && compressedBlob.size > 0) {
          uploadBody = compressedBlob;
          fileExt = compressedBlob.type.includes('webp') ? 'webp' : 'jpg';
          contentType = compressedBlob.type || 'image/webp';
        }
      } catch {
        // Fallback to raw file if canvas compression is unavailable
      }
    }

    const stamp = `${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;
    const filePath = `product-${stamp}.${fileExt}`;

    const { error: uploadError } = await supabase.storage
      .from('products')
      .upload(filePath, uploadBody, {
        cacheControl: '31536000',
        contentType,
        upsert: true
      });

    if (uploadError) {
      console.error('Supabase storage upload error:', uploadError.message);
      return { error: uploadError.message || 'ছবি আপলোড করতে ব্যর্থ হয়েছে।' };
    }

    const { data } = supabase.storage
      .from('products')
      .getPublicUrl(filePath);

    return { url: data.publicUrl };
  } catch (err: any) {
    console.error('Exception uploading image:', err);
    return { error: err.message || 'ছবি আপলোড করতে সমস্যা হয়েছে।' };
  }
}

export interface SearchProductsOptions {
  type: 'name' | 'sku' | 'image';
  query: string;
}

/**
 * Returns the cached active product index without running full-catalog 1000-row table scans.
 */
export async function getSearchableProductsIndex(_forceRefresh = false): Promise<AdminProductItem[]> {
  return searchableIndexCache?.products || getCachedProducts();
}

function applyProductFiltersAndSort(
  items: AdminProductItem[],
  options: {
    filter?: FetchProductsPageOptions['filter'];
    mainCategoryId?: string | null;
    subcategoryId?: string | null;
    subcategorySlug?: string | null;
    sortBy?: FetchProductsPageOptions['sortBy'];
    preserveRelevanceOrder?: boolean;
  }
): AdminProductItem[] {
  const {
    filter = 'all',
    mainCategoryId,
    subcategoryId,
    subcategorySlug,
    sortBy = 'default',
    preserveRelevanceOrder = false,
  } = options;

  let filtered = items.filter((p) => {
    if (filter === 'new' && p.is_new === false && p.is_new_post === false) return false;
    if (filter === 'boosting' && !p.is_boosting && !p.is_top_selling) return false;
    if (filter === 'top-selling' && !p.is_top_selling && !p.is_boosting && !(Number(p.sales_count || 0) > 0)) return false;
    if (
      filter === 'stockout' &&
      p.stock_status !== 'out_of_stock' &&
      Number(p.stock_quantity ?? p.stock_count ?? 100) > 0
    ) {
      return false;
    }

    if (subcategoryId || subcategorySlug) {
      const subTargets = [subcategoryId, subcategorySlug]
        .map((v) => String(v || '').trim().toLowerCase())
        .filter(Boolean);
      const pSubId = String(p.subcategory_id || p.subcategoryId || '').trim().toLowerCase();
      const exactMatch = Boolean(pSubId && subTargets.includes(pSubId));
      const slugMatch = subTargets.some((t) => slugMatchesSegment(p.slug, t));
      if (!exactMatch && !slugMatch) return false;
    } else if (mainCategoryId && mainCategoryId !== 'all') {
      const targetMain = mainCategoryId.trim().toLowerCase();
      if (targetMain === 'uncategorized') {
        const pMain = String(p.main_category_id || p.categoryId || '').trim();
        if (pMain && pMain !== 'uncategorized') return false;
      } else {
        const pMainId = String(p.main_category_id || p.categoryId || '').trim().toLowerCase();
        if (pMainId !== targetMain && !slugMatchesSegment(p.slug, targetMain)) return false;
      }
    }

    return true;
  });

  if (sortBy === 'default' && preserveRelevanceOrder) {
    return filtered;
  }

  return [...filtered].sort((a, b) => {
    if (sortBy === 'popular') return (b.rating || 0) - (a.rating || 0);
    if (sortBy === 'most_ordered') return (Number(b.sales_count) || 0) - (Number(a.sales_count) || 0);
    if (sortBy === 'price_low') return a.reseller_price - b.reseller_price;
    if (sortBy === 'price_high') return b.reseller_price - a.reseller_price;
    if (sortBy === 'profit') return (b.regular_price - b.reseller_price) - (a.regular_price - a.reseller_price);
    if (sortBy === 'code_serial') return compareProductCodesSerial(a.code, b.code);
    if (sortBy === 'name') return (a.name || '').localeCompare(b.name || '');
    if (sortBy === 'newest') {
      return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
    }
    const orderDiff = (Number(b.sort_order) || 0) - (Number(a.sort_order) || 0);
    if (orderDiff !== 0) return orderDiff;
    return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
  });
}

export interface SmartProductSearchResult {
  products: AdminProductItem[];
  totalCount: number;
  hasMore: boolean;
  isSimilarFallback: boolean;
  error?: string;
}

/**
 * Smart keyword, description, category-aware, and typo-tolerant product search.
 * Uses fast Supabase query first, then falls back to the cached active product index
 * with fuzzy / similar-word scoring whenever direct hits are sparse or misspelled.
 */
export async function searchProductsSmart(options: {
  query: string;
  page?: number;
  pageSize?: number;
  filter?: FetchProductsPageOptions['filter'];
  mainCategoryId?: string | null;
  subcategoryId?: string | null;
  subcategorySlug?: string | null;
  sortBy?: FetchProductsPageOptions['sortBy'];
  statusFilter?: 'all' | 'active' | 'inactive';
  stockFilter?: ProductStockFilter;
  isActiveOnly?: boolean;
  signal?: AbortSignal;
}): Promise<SmartProductSearchResult> {
  const {
    query,
    page = 1,
    pageSize = DEFAULT_PRODUCTS_PAGE_SIZE,
    filter = 'all',
    mainCategoryId,
    subcategoryId,
    subcategorySlug,
    sortBy = 'default',
    statusFilter = 'all',
    stockFilter = 'all',
    isActiveOnly = true,
    signal,
  } = options;

  const cleanQuery = (query || '').trim();
  const safePage = Math.max(1, page);
  const safeSize = Math.min(DEFAULT_PRODUCTS_PAGE_SIZE * 10, Math.max(1, pageSize));
  const from = (safePage - 1) * safeSize;

  if (!cleanQuery) {
    return { products: [], totalCount: 0, hasMore: false, isSimilarFallback: false };
  }

  if (!isSupabaseConfigured()) {
    const pool = applyProductFiltersAndSort(getCachedProducts(), {
      filter,
      mainCategoryId,
      subcategoryId,
      subcategorySlug,
      sortBy,
      preserveRelevanceOrder: true,
    });
    const ranked = filterAndRankProducts(pool, cleanQuery, {
      preserveOrderIfSorted: sortBy !== 'default',
    });
    const finalItems =
      sortBy !== 'default'
        ? applyProductFiltersAndSort(ranked.products, { sortBy })
        : ranked.products;
    const slice = finalItems.slice(from, from + safeSize);
    return {
      products: slice,
      totalCount: finalItems.length,
      hasMore: from + slice.length < finalItems.length,
      isSimilarFallback: ranked.isSimilarFallback,
    };
  }

  try {
    await loadCategoriesFromSupabase();

    const sanitizeFilterText = (val: string) =>
      toAsciiDigits(String(val || '').trim())
        .replace(/[,%()]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    const safeCleanPhrase = sanitizeFilterText(cleanQuery);
    const spacedNormPhrase = normalizeSearchTextPreservingSpaces(safeCleanPhrase);
    const directTokens = Array.from(
      new Set([
        ...(spacedNormPhrase ? spacedNormPhrase.split(/\s+/) : []),
        ...tokenizeSearchText(safeCleanPhrase),
      ])
    ).filter((t) => t.length >= 2);

    const canonicalSearchFilter = buildCanonicalProductFilter({
      mainCategoryId,
      subcategoryId,
      subcategorySlug,
      statusFilter,
      stockFilter,
      uuidMap: getUuidCategoryMap(),
      hierarchy: getCachedCategoriesSync(),
      hierarchyLoaded: true,
    });
    if (canonicalSearchFilter.unresolvedSubcategory) {
      return {
        products: [],
        totalCount: 0,
        hasMore: false,
        isSimilarFallback: false,
        error: canonicalSearchFilter.unresolvedReason || 'নির্বাচিত সাব-ক্যাটাগরি খুঁজে পাওয়া যায়নি।',
      };
    }

    const resolvedCategoryUuids = canonicalSearchFilter.categoryUuids;
    const resolvedSlugNeedles = canonicalSearchFilter.slugNeedles;

    const rawRowMap = new Map<string, any>();

    if (isActiveOnly && statusFilter !== 'inactive') {
      const cfSearch = await fetchCloudflareCatalogProducts(
        {
          limit: 240,
          offset: 0,
          filter,
          stock: stockFilter !== 'all' ? stockFilter : undefined,
          ...(canonicalSearchFilter.scope.mode === 'sub'
            ? {
                subcategory_id: canonicalSearchFilter.scope.subcategoryId || undefined,
                subcategory_slug: subcategorySlug || canonicalSearchFilter.slugNeedles[0] || undefined,
                category_ids: resolvedCategoryUuids.length > 0 ? resolvedCategoryUuids : undefined,
                slug_needles: resolvedSlugNeedles.length > 0 ? resolvedSlugNeedles : undefined,
              }
            : canonicalSearchFilter.scope.mode === 'uncategorized'
            ? { main_category_id: 'uncategorized' }
            : canonicalSearchFilter.scope.mode === 'main'
            ? {
                main_category_id: canonicalSearchFilter.scope.mainCategoryId || undefined,
                category_ids: resolvedCategoryUuids.length > 0 ? resolvedCategoryUuids : undefined,
                slug_needles: resolvedSlugNeedles.length > 0 ? resolvedSlugNeedles : undefined,
              }
            : {}),
          search: safeCleanPhrase || cleanQuery,
          active_only: true,
        },
        signal
      );
      if (cfSearch) {
        const hydratedSearchRows = await hydrateProductsWithResellerPricesIfSignedIn(cfSearch.products);
        for (const row of hydratedSearchRows) {
          if (row && row.slug !== 'freelance_service' && !rawRowMap.has(row.id)) {
            rawRowMap.set(row.id, row);
          }
        }
        const resolved = resolveDuplicateBatchSerialSkus(
          Array.from(rawRowMap.values()).map((row: any) => rowToAdminProduct(row, { useHdImages: false }))
        );
        const cfCandidates = deduplicateExactProductListings(resolved);
        let cfRanked = filterAndRankProducts(cfCandidates, cleanQuery);

        const fullIndex = await getSearchableProductsIndex(false);
        const scopedIndex = applyProductFiltersAndSort(fullIndex, {
          filter,
          mainCategoryId,
          subcategoryId,
          subcategorySlug,
          sortBy,
          preserveRelevanceOrder: true,
        });
        if (scopedIndex.length > 0) {
          const mergedById = new Map<string, AdminProductItem>();
          for (const item of cfCandidates) mergedById.set(item.id, item);
          for (const item of scopedIndex) {
            if (!mergedById.has(item.id)) mergedById.set(item.id, item);
          }
          const rankedMerged = filterAndRankProducts(Array.from(mergedById.values()), cleanQuery);
          if (rankedMerged.products.length > cfRanked.products.length) {
            cfRanked = rankedMerged;
          }
        }

        const effectiveList = cfRanked.products.length > 0 ? cfRanked.products : cfCandidates;
        const finalSorted =
          sortBy !== 'default'
            ? applyProductFiltersAndSort(effectiveList, { sortBy })
            : effectiveList;
        const slice = finalSorted.slice(from, from + safeSize);
        return {
          products: slice,
          totalCount: finalSorted.length,
          hasMore: from + slice.length < finalSorted.length,
          isSimilarFallback: cfRanked.products.length > 0 ? cfRanked.isSimilarFallback : false,
        };
      }
      // Public storefront read path: NEVER fall back to direct Supabase search.
      return {
        products: [],
        totalCount: 0,
        hasMore: false,
        isSimilarFallback: false,
        error: 'Catalog temporarily unavailable. Please retry.',
      };
    }

    const applyCommonScope = (q: any) => {
      let scoped = q;
      if (isActiveOnly || statusFilter === 'active') {
        scoped = scoped.eq('is_active', true);
      } else if (statusFilter === 'inactive') {
        scoped = scoped.eq('is_active', false);
      }
      if (isActiveOnly) {
        scoped = scoped.neq('slug', 'freelance_service');
      }

      if (filter === 'new') {
        scoped = scoped.eq('is_new', true);
      } else if (filter === 'boosting') {
        scoped = scoped.or('is_boosting.eq.true,is_top_selling.eq.true');
      } else if (filter === 'top-selling') {
        scoped = scoped.or('is_top_selling.eq.true,is_boosting.eq.true,sort_order.gt.0');
      } else if (filter === 'stockout') {
        scoped = scoped.or('stock_status.eq.out_of_stock,stock_quantity.lte.0');
      }

      if (resolvedCategoryUuids.length > 0 || resolvedSlugNeedles.length > 0) {
        const catOr: string[] = [];
        if (resolvedCategoryUuids.length > 0) catOr.push(`category_id.in.(${resolvedCategoryUuids.join(',')})`);
        for (const needle of resolvedSlugNeedles) {
          catOr.push(`slug.ilike.%${needle}%`);
        }
        if (catOr.length > 0) scoped = scoped.or(catOr.join(','));
      }
      return scoped;
    };

    const cols = isActiveOnly ? PRODUCT_LIST_COLUMNS : ADMIN_PRODUCT_LIST_COLUMNS;

    // Phase A1: Focused Phrase + Code match (ensures exact phrases are never crowded out by broad synonyms)
    const phraseTerms = Array.from(new Set([safeCleanPhrase, spacedNormPhrase].filter((t) => t.length >= 2)));
    const phraseOrClauses: string[] = [];
    for (const pt of phraseTerms) {
      phraseOrClauses.push(`name.ilike.%${pt}%`);
      phraseOrClauses.push(`code.ilike.%${pt}%`);
    }

    const queryPromises: Promise<any>[] = [];
    if (phraseOrClauses.length > 0) {
      let pq: any = applyCommonScope((supabase.from('products') as any).select(cols))
        .or(phraseOrClauses.join(','))
        .order('sort_order', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(120);
      if (signal) pq = pq.abortSignal(signal);
      queryPromises.push(pq);
    }

    // Phase A2: Multi-token AND match on top longest tokens when user enters multiple words
    const multiWordAndTokens = (spacedNormPhrase ? spacedNormPhrase.split(/\s+/) : [])
      .filter((t) => t.length >= 2)
      .sort((a, b) => b.length - a.length)
      .slice(0, 3);
    if (multiWordAndTokens.length >= 2) {
      let aq: any = applyCommonScope((supabase.from('products') as any).select(cols));
      for (const tok of multiWordAndTokens) {
        aq = aq.ilike('name', `%${tok}%`);
      }
      aq = aq
        .order('sort_order', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(120);
      if (signal) aq = aq.abortSignal(signal);
      queryPromises.push(aq);
    }

    // Phase B: Expanded bilingual & category OR query (without noisy 3-char prefixes)
    const expandedTerms = expandQueryTermsForDb(cleanQuery, 16, { includeShortPrefixes: false });
    const broadOrClauses: string[] = [];
    for (const term of expandedTerms) {
      broadOrClauses.push(`name.ilike.%${term}%`);
      broadOrClauses.push(`code.ilike.%${term}%`);
      if (isActiveOnly) {
        broadOrClauses.push(`slug.ilike.%${term}%`);
      }
    }

    if (isActiveOnly && !subcategoryId && !subcategorySlug && !mainCategoryId) {
      const catMatch = searchCategoriesSmart(getAllMergedCategories([]), cleanQuery);
      const catUuids = new Set<string>();
      for (const subId of catMatch.matchedSubcategoryIds.slice(0, 8)) {
        findMatchingCategoryUuids(undefined, subId).forEach((u) => catUuids.add(u));
      }
      for (const catId of catMatch.matchedCategoryIds.slice(0, 3)) {
        findMatchingCategoryUuids(catId).forEach((u) => catUuids.add(u));
      }
      if (catUuids.size > 0) {
        broadOrClauses.push(`category_id.in.(${Array.from(catUuids).slice(0, 20).join(',')})`);
      }
    }

    if (broadOrClauses.length > 0) {
      let bq: any = applyCommonScope((supabase.from('products') as any).select(cols))
        .or(broadOrClauses.join(','))
        .order('sort_order', { ascending: false })
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
        .limit(240);
      if (signal) bq = bq.abortSignal(signal);
      queryPromises.push(bq);
    }

    if (queryPromises.length > 0) {
      const results = await Promise.all(queryPromises);
      for (const res of results) {
        if (res?.error && res.error?.name === 'AbortError') throw res.error;
        if (!res?.error && Array.isArray(res?.data)) {
          for (const row of res.data) {
            if (isActiveOnly && row.slug === 'freelance_service') continue;
            if (!rawRowMap.has(row.id)) {
              rawRowMap.set(row.id, row);
            }
          }
        }
      }
    }

    // Phase C: Short-prefix typo fallback only when Phase A+B produced fewer hits than needed or no direct hit
    const buildCandidates = () => {
      const resolved = resolveDuplicateBatchSerialSkus(
        Array.from(rawRowMap.values()).map((row: any) => rowToAdminProduct(row, { useHdImages: false }))
      );
      return isActiveOnly ? deduplicateExactProductListings(resolved) : resolved;
    };

    let dbCandidates = buildCandidates();
    let rankedDb = filterAndRankProducts(dbCandidates, cleanQuery);

    const looksPureNumeric = /^\d+$/.test(safeCleanPhrase.replace(/\s+/g, ''));
    if (
      !looksPureNumeric &&
      directTokens.some((t) => t.length >= 5) &&
      (rankedDb.products.length < Math.min(8, safeSize) || rankedDb.isSimilarFallback)
    ) {
      const prefixTerms = expandQueryTermsForDb(cleanQuery, 10, { includeShortPrefixes: true });
      const prefixOrClauses = prefixTerms.map((term) => `name.ilike.%${term}%`);
      if (prefixOrClauses.length > 0) {
        let fq: any = applyCommonScope((supabase.from('products') as any).select(cols))
          .or(prefixOrClauses.join(','))
          .order('sort_order', { ascending: false })
          .limit(120);
        if (signal) fq = fq.abortSignal(signal);
        const { data: fallbackData, error: fallbackError } = await fq;
        if (fallbackError && (fallbackError as any)?.name === 'AbortError') throw fallbackError;
        if (!fallbackError && Array.isArray(fallbackData)) {
          let added = false;
          for (const row of fallbackData) {
            if (isActiveOnly && row.slug === 'freelance_service') continue;
            if (!rawRowMap.has(row.id)) {
              rawRowMap.set(row.id, row);
              added = true;
            }
          }
          if (added) {
            dbCandidates = buildCandidates();
            rankedDb = filterAndRankProducts(dbCandidates, cleanQuery);
          }
        }
      }
    }

    // 2. Also merge any warm cached active catalog index hits if DB hits are sparse or similar-only
    if (
      isActiveOnly &&
      statusFilter !== 'inactive' &&
      (rankedDb.products.length < safeSize || rankedDb.isSimilarFallback || searchableIndexCache !== null)
    ) {
      const fullIndex = await getSearchableProductsIndex(false);
      const scopedIndex = applyProductFiltersAndSort(fullIndex, {
        filter,
        mainCategoryId,
        subcategoryId,
        subcategorySlug,
        sortBy,
        preserveRelevanceOrder: true,
      });

      if (scopedIndex.length > 0) {
        const mergedById = new Map<string, AdminProductItem>();
        for (const item of dbCandidates) mergedById.set(item.id, item);
        for (const item of scopedIndex) {
          if (!mergedById.has(item.id)) mergedById.set(item.id, item);
        }
        const rankedMerged = filterAndRankProducts(Array.from(mergedById.values()), cleanQuery);
        if (rankedMerged.products.length > rankedDb.products.length) {
          const sortedFull =
            sortBy !== 'default'
              ? applyProductFiltersAndSort(rankedMerged.products, { sortBy })
              : rankedMerged.products;

          const slice = sortedFull.slice(from, from + safeSize);
          const hydratedSlice = (await hydrateProductsWithResellerPricesIfSignedIn(slice)) as AdminProductItem[];
          return {
            products: hydratedSlice,
            totalCount: sortedFull.length,
            hasMore: from + slice.length < sortedFull.length,
            isSimilarFallback: rankedMerged.isSimilarFallback,
          };
        }
      }
    }

    // Use ranked DB candidates (fall back to unranked dbCandidates if score filter was tight on a matched category)
    const effectiveList = rankedDb.products.length > 0 ? rankedDb.products : dbCandidates;
    const finalSorted =
      sortBy !== 'default'
        ? applyProductFiltersAndSort(effectiveList, { sortBy })
        : effectiveList;

    const slice = finalSorted.slice(from, from + safeSize);
    const hydratedSlice = (await hydrateProductsWithResellerPricesIfSignedIn(slice)) as AdminProductItem[];
    return {
      products: hydratedSlice,
      totalCount: finalSorted.length,
      hasMore: from + slice.length < finalSorted.length,
      isSimilarFallback: rankedDb.products.length > 0 ? rankedDb.isSimilarFallback : false,
    };
  } catch (err: any) {
    console.error('Exception in searchProductsSmart:', err);
    return {
      products: [],
      totalCount: 0,
      hasMore: false,
      isSimilarFallback: false,
      error: err?.message || 'Failed to search products',
    };
  }
}

function normalizeSkuNeedle(rawQuery: string): string {
  return normalizeProductCodeDigits(rawQuery)
    .replace(/^bexo[-_\s]*/i, '')
    .replace(/\s+/g, '')
    .toUpperCase();
}

/**
 * Search active products directly from Supabase database by Name, SKU/Code, or Image/Visual
 */
export async function searchProductsInDatabase(
  options: SearchProductsOptions & { page?: number; pageSize?: number }
): Promise<{
  products: AdminProductItem[];
  totalCount?: number;
  hasMore?: boolean;
  isSimilarFallback?: boolean;
  error?: string;
}> {
  try {
    if (!isSupabaseConfigured()) {
      return { products: [], error: 'Supabase is not configured' };
    }

    await loadCategoriesFromSupabase();

    const { type, query, page = 1, pageSize = DEFAULT_PRODUCTS_PAGE_SIZE } = options;
    const cleanQuery = (query || '').trim();
    if (!cleanQuery) return { products: [] };

    const safePage = Math.max(1, page);
    const safeSize = Math.min(DEFAULT_PRODUCTS_PAGE_SIZE, Math.max(1, pageSize));
    const from = (safePage - 1) * safeSize;
    const to = from + safeSize - 1;

    if (type === 'sku') {
      const needle = normalizeSkuNeedle(cleanQuery).replace(/[,%()]/g, '');
      const cleanRaw = toAsciiDigits(cleanQuery).replace(/^#/, '').replace(/[,%()]/g, '').trim();
      if (!needle && !cleanRaw) return { products: [] };

      const codeOrFilters = Array.from(
        new Set(
          [
            needle ? `code.ilike.${needle}` : '',
            cleanRaw ? `code.ilike.${cleanRaw}` : '',
            needle ? `code.ilike.${needle}%` : '',
            needle ? `code.ilike.%${needle}%` : '',
            cleanRaw ? `code.ilike.%${cleanRaw}%` : '',
          ].filter(Boolean)
        )
      );

      const rowMap = new Map<string, any>();
      const digitStemMatch = needle.match(/^([A-Z]*\d{3,})/);
      const stemLen = needle.length >= 6 ? 4 : Math.max(3, needle.length - 1);
      const skuStem = digitStemMatch ? needle.slice(0, Math.min(stemLen, digitStemMatch[1].length)) : '';

      const cfSkuPrimary = await fetchCloudflareCatalogProducts({
        code: needle || cleanRaw,
        limit: 200,
        active_only: true,
      });

      if (cfSkuPrimary) {
        const hydratedSku = await hydrateProductsWithResellerPricesIfSignedIn(cfSkuPrimary.products);
        for (const row of hydratedSku) {
          if (row && row.slug !== 'freelance_service' && !rowMap.has(row.id)) {
            rowMap.set(row.id, row);
          }
        }
        const hasExactCf = Array.from(rowMap.values()).some(
          (r) => normalizeSkuNeedle(r.code || '') === needle
        );
        if (!hasExactCf && skuStem.length >= 3) {
          const cfStem = await fetchCloudflareCatalogProducts({
            search: skuStem,
            limit: 240,
            active_only: true,
          });
          const hydratedStem = await hydrateProductsWithResellerPricesIfSignedIn(cfStem?.products || []);
          for (const row of hydratedStem) {
            if (row && row.slug !== 'freelance_service' && !rowMap.has(row.id)) {
              rowMap.set(row.id, row);
            }
          }
        }
      } else {
        // Public storefront read path: NEVER fall back to direct Supabase SKU search.
        return {
          products: [],
          totalCount: 0,
          hasMore: false,
          isSimilarFallback: false,
          error: 'Catalog temporarily unavailable. Please retry.',
        };
      }

      const allMapped = resolveDuplicateBatchSerialSkus(
        Array.from(rowMap.values()).map((row: any) => rowToAdminProduct(row, { useHdImages: false }))
      );

      const directSkuMatches = allMapped.filter((p) => {
        const pCode = normalizeSkuNeedle(p.code);
        if (!pCode || !needle) return false;
        return pCode === needle || pCode.startsWith(needle) || pCode.includes(needle);
      });

      if (directSkuMatches.length > 0) {
        const sortedSku = [...directSkuMatches].sort((a, b) => {
          const aCode = normalizeSkuNeedle(a.code);
          const bCode = normalizeSkuNeedle(b.code);
          const aRank = aCode === needle ? 3 : aCode.startsWith(needle) ? 2 : 1;
          const bRank = bCode === needle ? 3 : bCode.startsWith(needle) ? 2 : 1;
          if (bRank !== aRank) return bRank - aRank;
          return compareProductCodesSerial(a.code, b.code);
        });
        const slice = sortedSku.slice(from, from + safeSize);
        return {
          products: slice,
          totalCount: sortedSku.length,
          hasMore: from + slice.length < sortedSku.length,
          isSimilarFallback: false,
        };
      }

      // Check close SKU neighbors (1-2 digit/character typo, e.g. 145856S -> 145855S-2)
      const closeSkuMatches = allMapped
        .map((p) => {
          const pCode = normalizeSkuNeedle(p.code);
          if (!pCode || !needle) return { item: p, score: 0 };
          const baseP = pCode.replace(/-\d+$/, '');
          const baseN = needle.replace(/-\d+$/, '');
          const distFull = damerauLevenshteinDistance(needle, pCode);
          const distBase = damerauLevenshteinDistance(baseN, baseP);
          const minDist = Math.min(distFull, distBase);
          const minLen = Math.min(needle.length, baseP.length);
          if (minLen >= 4 && minDist <= 2) {
            return { item: p, score: 100 - minDist * 20 };
          }
          if (skuStem.length >= 4 && pCode.startsWith(skuStem)) {
            return { item: p, score: 45 };
          }
          return { item: p, score: 0 };
        })
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score || compareProductCodesSerial(a.item.code, b.item.code))
        .map((x) => x.item);

      if (closeSkuMatches.length > 0) {
        const slice = closeSkuMatches.slice(from, from + safeSize);
        return {
          products: slice,
          totalCount: closeSkuMatches.length,
          hasMore: from + slice.length < closeSkuMatches.length,
          isSimilarFallback: true,
        };
      }

      // If query is not a numeric/alphanumeric SKU code (e.g. a product keyword pasted in SKU box), run smart search
      const isCodeLike = /\d/.test(needle) && needle.length <= 16 && !/\s/.test(cleanRaw);
      if (!isCodeLike) {
        const fallback = await searchProductsSmart({
          query: cleanQuery,
          page: safePage,
          pageSize: safeSize,
        });
        return {
          products: fallback.products,
          totalCount: fallback.totalCount,
          hasMore: fallback.hasMore,
          isSimilarFallback: fallback.isSimilarFallback || fallback.products.length > 0,
        };
      }

      return { products: [], totalCount: 0, hasMore: false, isSimilarFallback: false };
    }

    const smartResult = await searchProductsSmart({
      query: cleanQuery,
      page: safePage,
      pageSize: safeSize,
    });

    // Ensure scoreProductMatch is referenced cleanly for relevance consistency
    if (smartResult.products.length > 0 && type === 'name') {
      const sortedByScore = [...smartResult.products].sort(
        (a, b) => scoreProductMatch(b, cleanQuery).score - scoreProductMatch(a, cleanQuery).score
      );
      return {
        products: sortedByScore,
        totalCount: smartResult.totalCount,
        hasMore: smartResult.hasMore,
        isSimilarFallback: smartResult.isSimilarFallback,
        error: smartResult.error,
      };
    }

    return smartResult;
  } catch (err: any) {
    console.error('Exception searching products in database:', err);
    return { products: [], error: err.message || 'Failed to search products in database' };
  }
}

/**
 * Fetch Top Selling Products directly from Supabase database sorted by sales/order count (50 per page)
 */
export async function fetchTopSellingProducts(
  page = 1,
  pageSize = DEFAULT_PRODUCTS_PAGE_SIZE,
  cursor: string | null = null
): Promise<{ products: AdminProductItem[]; totalCount: number; hasMore: boolean; nextCursor?: string | null; error?: string }> {
  try {
    if (!isSupabaseConfigured()) {
      return { products: [], totalCount: 0, hasMore: false, nextCursor: null, error: 'Supabase is not configured' };
    }

    await loadCategoriesFromSupabase();
    const safePage = Math.max(1, page);
    const safeSize = Math.min(DEFAULT_PRODUCTS_PAGE_SIZE * 10, Math.max(1, pageSize));
    const from = (safePage - 1) * safeSize;

    const cfTopSelling = await fetchCloudflareCatalogProducts({
      limit: safeSize,
      ...(cursor ? { cursor } : { offset: from }),
      filter: 'top-selling',
      active_only: true,
    });
    if (cfTopSelling) {
      const hydratedTop = await hydrateProductsWithResellerPricesIfSignedIn(cfTopSelling.products);
      const productsWithOrderCounts = hydratedTop
        .map((row: any) => rowToAdminProduct(row, { useHdImages: false }))
        .map((prod) => ({
          ...prod,
          sales_count: Number(prod.sales_count) || 0,
        }));
      const totalCount =
        typeof cfTopSelling.totalCount === 'number'
          ? cfTopSelling.totalCount
          : from + productsWithOrderCounts.length;
      return {
        products: productsWithOrderCounts,
        totalCount,
        hasMore: cfTopSelling.hasMore ?? from + productsWithOrderCounts.length < totalCount,
        nextCursor: cfTopSelling.nextCursor ?? null,
      };
    }

    // Public storefront read path: NEVER fall back to direct Supabase reads.
    return {
      products: [],
      totalCount: 0,
      hasMore: false,
      nextCursor: null,
      error: 'Catalog temporarily unavailable. Please retry.',
    };
  } catch (err: any) {
    console.error('Exception fetching top selling products:', err);
    return { products: [], totalCount: 0, hasMore: false, nextCursor: null, error: err.message || 'Failed to fetch top selling products' };
  }
}

/**
 * Automatically syncs any locally cached products to Supabase if they haven't been inserted into the database yet
 */
export async function syncPendingLocalProductsToSupabase(): Promise<number> {
  if (!isSupabaseConfigured()) return 0;
  let syncedCount = 0;
  try {
    const cached = getCachedProducts();
    const localOnly = cached.filter(p => p.id && (p.id.startsWith('prd-') || p.id.startsWith('local-')));
    if (localOnly.length === 0) return 0;

    for (const p of localOnly) {
      try {
        const dbPayload: Record<string, any> = {
          name: p.name.trim(),
          slug: p.slug,
          description: p.description || '',
          category_id: p.category_id || null,
          reseller_price: Number(p.reseller_price || 0),
          regular_price: Number(p.regular_price || 0),
          stock_status: p.stock_status || 'in_stock',
          image_url: p.image_url,
          gallery: p.gallery || [p.image_url],
          is_active: p.is_active !== undefined ? Boolean(p.is_active) : true,
          is_new: Boolean(p.is_new || p.is_new_post),
          is_boosting: Boolean(p.is_boosting),
          is_saas: false,
          is_verified: Boolean(p.is_verified),
          unit: p.unit || 'Piece',
          rating: p.rating != null ? Number(p.rating) : null,
          cost_price: Number(p.cost_price || 0),
          stock_quantity: Number(p.stock_quantity || 100),
          sizes: Array.isArray(p.sizes) ? p.sizes.map(s => String(s).trim()).filter(Boolean) : [],
          colors: Array.isArray(p.colors)
            ? p.colors.map(c => String(c).trim()).filter(c => Boolean(c) && c.toLowerCase() !== 'default')
            : [],
          code: p.code,
          is_top_selling: Boolean(p.is_top_selling),
          sort_order: p.sort_order ?? 0
        };

        let insertRes = await supabase
          .from('products')
          .insert([dbPayload])
          .select('id')
          .maybeSingle();

        for (let attempt = 0; attempt < 5 && isUniqueViolationError(insertRes.error); attempt++) {
          dbPayload.slug = buildSuffixedSlug(String(dbPayload.slug || 'prd'), attempt);
          insertRes = await supabase
            .from('products')
            .insert([dbPayload])
            .select('id')
            .maybeSingle();
        }

        if (!insertRes.error && insertRes.data) {
          p.id = insertRes.data.id;
          syncedCount++;
        }
      } catch (e) {
        // continue with other products
      }
    }
    if (syncedCount > 0) {
      setCachedProducts([...cached]);
      window.dispatchEvent(new Event('bexo_products_updated'));
    }
  } catch (e) {
    console.warn('syncPendingLocalProducts notice:', e);
  }
  return syncedCount;
}
