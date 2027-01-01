/**
 * Phase 3 — Safe Manual, Resumable, Incremental Catalog Sync & Verified KV Generations
 *
 * Guarantees:
 *   - Default OFF via `CATALOG_MANUAL_SYNC_ENABLED` (returns 503 unless explicitly "true" / "1").
 *   - Manual incremental ONLY (no full sync, no cron, no automatic triggers).
 *   - Keyset pagination on (updated_at, id) for products and (deleted_at, id) for tombstones.
 *     Saves raw Postgres timestamps (preserving microsecond precision) in D1 `sync_meta`.
 *     Never advances checkpoint past unprocessed or failed rows. Zero silent 20k limit.
 *   - Single-sync distributed lease lock in D1 `sync_locks` across all Worker isolates.
 *   - Tracks real `meta.rows_written` (including lock & meta writes) against D1 daily limit
 *     and enforces per-run request cap for Cloudflare Workers subrequest safety.
 *   - Delete propagation via `catalog_delete_tombstones` (no DB triggers); removes rows
 *     from D1 and publishes a new KV generation that excludes them.
 *   - Publishes a KV generation ONLY when complete, verified (chunk byte lengths + SHA-256),
 *     and strictly free of `reseller_price`, `cost_price`, and other internal pricing fields.
 *   - Retains current + 1 previous KV generation; deletes older/orphaned chunks.
 */

import {
  CATALOG_KV_SAFE_CHUNK_BYTES,
  CATALOG_SNAPSHOT_LAST_GOOD_MANIFEST_KEY,
  CATALOG_SNAPSHOT_PRIMARY_MANIFEST_KEY,
  computeCanonicalContentHash,
  extractNormalizedCodeLower,
  sanitizeBannerForPublic,
  sanitizeCategoryForPublic,
  sanitizeProductForCaller,
  sanitizePublicSettingsMap,
  syncCatalogSnapshotRuntimeState,
  toSlimListProduct,
  type CatalogMediaEnv,
  type CatalogPublicSnapshot,
  type CatalogSnapshotManifest,
  type D1DatabaseLike,
  type D1PreparedStatementLike,
  type D1ResultLike,
  type ExecutionContextLike,
  type KVNamespaceLike,
  type SupabaseRuntimeConfig,
} from './catalogAndMedia';

export const CATEGORY_COUNTS_SCHEMA_VERSION = 'p3_v2';
export const CURSOR_OVERLAP_RECHECK_MS = 60_000; // 60s overlap lookback on fresh runs to catch same-timestamp lower-ID updates

function subtractCursorOverlapIso(cursorTs: string | null | undefined, overlapMs = CURSOR_OVERLAP_RECHECK_MS): string | null {
  if (!cursorTs || typeof cursorTs !== 'string') return null;
  const trimmed = cursorTs.trim();
  if (!trimmed) return null;
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return trimmed;
  return new Date(Math.max(0, ms - Math.max(0, overlapMs))).toISOString();
}

function pickMaxIsoTimestamp(current: string | null | undefined, candidates: Array<string | null | undefined>): string | null {
  let best: string | null = current && typeof current === 'string' && current.trim() ? current.trim() : null;
  let bestMs = best ? Date.parse(best) : NaN;
  for (const raw of candidates) {
    if (!raw || typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const ms = Date.parse(trimmed);
    if (!Number.isFinite(ms)) continue;
    if (!best || !Number.isFinite(bestMs) || ms > bestMs || (ms === bestMs && trimmed > best)) {
      best = trimmed;
      bestMs = ms;
    }
  }
  return best;
}

export const CATALOG_SYNC_LOCK_NAME = 'catalog_manual_sync';
export const CATALOG_SYNC_LOCK_LEASE_MS = 120_000; // 2-minute distributed lease
export const D1_DAILY_WRITE_GUARD_LIMIT = 90_000; // Safe ceiling under D1 free tier 100k/day
export const D1_META_RESERVE_WRITES = 45; // Reserve for checkpoint, guard counter, lock renew/release
export const D1_DAILY_DATA_WRITE_CEILING = D1_DAILY_WRITE_GUARD_LIMIT - D1_META_RESERVE_WRITES;
export const DEFAULT_MAX_ROWS_WRITTEN_PER_RUN = 10_000;
export const DEFAULT_MAX_REQUESTS_PER_RUN = 25; // Safe margin inside Worker 50-subrequest free limit
export const DEFAULT_PRODUCT_PAGE_SIZE = 500;
export const DEFAULT_TOMBSTONE_PAGE_SIZE = 500;
export const D1_LOOKUP_CHUNK_SIZE = 50;
export const D1_DELETE_CHUNK_SIZE = 50;
export const D1_WRITE_CHUNK_ROWS = 10; // Small ordered chunks for exact checkpoint recovery
export const KV_GENERATION_CHUNK_PREFIX = 'catalog/gen/';
export const MANUAL_SYNC_STATUS_KV_KEY = 'catalog/manual_sync_status.json';

// Only storefront columns — NEVER includes internal `cost_price`.
// `reseller_price` stays in D1 strictly for authenticated `/api/catalog/reseller-prices`
// and is stripped + asserted absent from every public KV snapshot.
export const MANUAL_SYNC_PRODUCT_COLUMNS =
  'id, name, slug, code, category_id, image_url, reseller_price, regular_price, stock_status, is_new, is_boosting, is_top_selling, is_verified, unit, rating, sort_order, stock_quantity, sizes, colors, is_active, gallery, description, post_group_key, created_at, updated_at';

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

const FORBIDDEN_PUBLIC_PRICE_FIELDS = [
  'reseller_price',
  'cost_price',
  'wholesale_price',
  'purchase_price',
  'buying_price',
  'supplier_price',
  'admin_price',
] as const;

export interface ManualSyncEnv extends CatalogMediaEnv {
  CATALOG_MANUAL_SYNC_ENABLED?: string;
}

export type ManualSyncScope = 'products' | 'categories' | 'banners' | 'settings' | 'tombstones';

export interface ManualSyncCheckpoint {
  updated_at: string | null;
  id: string | null;
  has_more: boolean;
}

export interface ManualTombstoneCheckpoint {
  deleted_at: string | null;
  id: string | null;
  has_more: boolean;
}

export interface ManualSyncDailyGuard {
  date_utc: string;
  rows_written_today: number;
  limit: number;
  remaining: number;
  blocked: boolean;
  blocked_reason: string | null;
  reset_at_utc: string;
}

export interface ManualSyncScopeStats {
  fetched: number;
  inserted: number;
  updated: number;
  deleted: number;
  skipped_unchanged: number;
  rows_changed: number;
  rows_written: number;
  error: string | null;
}

export interface ManualCatalogSyncResult {
  success: boolean;
  sync_status: 'ok' | 'partial' | 'error' | 'blocked';
  mode: 'incremental' | 'backfill_missing';
  has_more: boolean;
  rows_read: number;
  rows_changed: number;
  rows_written: number;
  attempted_count: number;
  attempted_ids: string[];
  changed_product_ids: string[];
  failed_ids: string[];
  d1_product_rows_written: number;
  d1_other_rows_written: number;
  d1_meta_rows_written: number;
  cache_version: number | null;
  cache_versions?: Record<string, number>;
  inserted: number;
  updated: number;
  deleted: number;
  skipped_unchanged: number;
  requests_made: number;
  checkpoint: ManualSyncCheckpoint;
  tombstone_checkpoint: ManualTombstoneCheckpoint;
  daily_guard: ManualSyncDailyGuard;
  snapshot_published: boolean;
  snapshot_version: string | null;
  snapshot_hash: string | null;
  kv_writes: number;
  kv_deleted_keys: number;
  scopes: Record<ManualSyncScope, ManualSyncScopeStats>;
  last_sync_at: string | null;
  warnings: string[];
  error?: string;
  code?: string;
}

export interface ManualSyncStatusResponse {
  manual_sync_enabled: boolean;
  auto_sync_enabled: boolean;
  last_sync_at: string | null;
  last_sync_status: 'ok' | 'partial' | 'error' | 'blocked' | 'idle';
  last_error: string | null;
  last_run: {
    rows_read: number;
    rows_changed: number;
    inserted: number;
    updated: number;
    deleted: number;
    rows_written: number;
    attempted_count?: number;
    d1_product_rows_written?: number;
    d1_other_rows_written?: number;
    d1_meta_rows_written?: number;
    failed_count?: number;
    cache_version?: number | null;
    skipped_unchanged: number;
    requests_made: number;
    snapshot_published: boolean;
    snapshot_version: string | null;
  };
  checkpoint: ManualSyncCheckpoint;
  tombstone_checkpoint: ManualTombstoneCheckpoint;
  daily_guard: ManualSyncDailyGuard;
  lock: {
    active: boolean;
    expires_at_ms: number | null;
  };
  counts: {
    products: number;
    active_products: number;
    categories: number;
    subcategories: number;
    banners: number;
    public_settings: number;
  };
}

export interface VerifiedSnapshotManifest extends CatalogSnapshotManifest {
  payload_sha256: string;
  chunk_lengths: number[];
}

export interface RunManualSyncOptions {
  scopes?: ManualSyncScope[];
  /** Explicit repair/backfill mode: insert only products missing from D1, skip existing rows. */
  missingOnly?: boolean;
  /** Disable overlap recheck (not recommended except when testing strict cursor behavior). */
  cursorOverlapMs?: number;
  productPageSize?: number;
  tombstonePageSize?: number;
  maxRowsPerRun?: number;
  maxRequestsPerRun?: number;
  lockLeaseMs?: number;
  nowMs?: number;
  ctx?: ExecutionContextLike;
  fetchImpl?: typeof fetch;
  ownerId?: string;
  /** Test-only hook to simulate a failure after N chunks or during KV write. */
  testHooks?: {
    beforeChunkWrite?: (info: { scope: string; chunkIndex: number }) => Promise<void> | void;
    beforeKvChunkVerify?: (info: { version: string; key: string }) => Promise<void> | void;
    chunkSizeBytes?: number;
  };
}

/**
 * Manual sync kill-switch — DEFAULT OFF.
 * Only explicit `CATALOG_MANUAL_SYNC_ENABLED="true"` or `"1"` enables `/api/admin/catalog/sync`.
 */
export function isCatalogManualSyncEnabled(
  env?: Pick<ManualSyncEnv, 'CATALOG_MANUAL_SYNC_ENABLED'>
): boolean {
  const raw = String(env?.CATALOG_MANUAL_SYNC_ENABLED ?? '').trim().toLowerCase();
  return raw === 'true' || raw === '1';
}

export function getUtcDateKey(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export function getNextUtcResetIso(nowMs: number): string {
  const d = new Date(nowMs);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0)).toISOString();
}

export function extractRowsWritten(res: D1ResultLike<any> | null | undefined, fallback: number): number {
  const val = res?.meta?.rows_written;
  if (typeof val === 'number' && Number.isFinite(val) && val >= 0) return val;
  return Math.max(0, fallback);
}

export function extractRowsRead(res: D1ResultLike<any> | null | undefined, fallback: number): number {
  const val = res?.meta?.rows_read;
  if (typeof val === 'number' && Number.isFinite(val) && val >= 0) return val;
  return Math.max(0, fallback);
}

export function isD1WriteLimitError(err: unknown): boolean {
  const msg = String((err as { message?: unknown })?.message ?? err ?? '').toLowerCase();
  if (!msg) return false;
  return (
    msg.includes('rows written') ||
    msg.includes('row write') ||
    msg.includes('write limit') ||
    msg.includes('daily limit') ||
    msg.includes('too many writes') ||
    msg.includes('exceeded quota') ||
    ((msg.includes('d1_error') || msg.includes('d1') || msg.includes('cloudflare')) &&
      (msg.includes('exceeded') || msg.includes('quota') || msg.includes('limit') || msg.includes('free tier')))
  );
}

function createEmptyScopeStats(): ManualSyncScopeStats {
  return {
    fetched: 0,
    inserted: 0,
    updated: 0,
    deleted: 0,
    skipped_unchanged: 0,
    rows_changed: 0,
    rows_written: 0,
    error: null,
  };
}

function quotePostgrestValue(raw: string): string {
  const cleaned = String(raw).replace(/[\r\n\0]/g, '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `"${cleaned}"`;
}

function buildKeysetOrFilter(
  tsCol: string,
  idCol: string,
  cursorTs: string | null,
  cursorId: string | null
): string {
  if (!cursorTs) return '';
  const qTs = encodeURIComponent(quotePostgrestValue(cursorTs));
  if (cursorId) {
    const qId = encodeURIComponent(quotePostgrestValue(cursorId));
    return `&or=(${tsCol}.gt.${qTs},and(${tsCol}.eq.${qTs},${idCol}.gt.${qId}))`;
  }
  return `&${tsCol}=gt.${encodeURIComponent(cursorTs)}`;
}

export function safeJsonParseObject(raw: unknown): Record<string, any> | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, any>) : null;
  } catch {
    return null;
  }
}

function normalizeComparableTimestamp(raw: unknown): string {
  const str = typeof raw === 'string' ? raw.trim() : '';
  if (!str) return '';
  const ms = Date.parse(str);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : str;
}

function compareKeysetOrder(aTs: string, aId: string, bTs: string, bId: string): number {
  const aMs = Date.parse(aTs);
  const bMs = Date.parse(bTs);
  if (Number.isFinite(aMs) && Number.isFinite(bMs) && aMs !== bMs) {
    return aMs - bMs;
  }
  const tsCmp = aTs.localeCompare(bTs);
  if (tsCmp !== 0) return tsCmp;
  return aId.localeCompare(bId);
}

export function stripInternalCostOnly(row: Record<string, any>): Record<string, any> {
  if (!row || typeof row !== 'object' || !('cost_price' in row)) return row;
  const copy = { ...row };
  delete copy.cost_price;
  return copy;
}

export function getSupabaseHeaders(supabaseConfig: SupabaseRuntimeConfig): Record<string, string> {
  return {
    apikey: supabaseConfig.serviceRoleKey,
    Authorization: `Bearer ${supabaseConfig.serviceRoleKey}`,
  };
}

function generateOwnerId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return `w_${Date.now()}_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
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
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

async function compressPayload(
  rawBytes: Uint8Array
): Promise<{ bytes: Uint8Array; encoding: 'gzip' | 'identity' }> {
  if (typeof CompressionStream === 'function') {
    try {
      const cs = new CompressionStream('gzip');
      const writer = cs.writable.getWriter();
      const [, compressed] = await Promise.all([
        writer.write(rawBytes as Uint8Array<ArrayBuffer>).then(() => writer.close()),
        collectReadableStreamBytes(cs.readable),
      ]);
      if (compressed.byteLength > 0) {
        return { bytes: compressed, encoding: 'gzip' };
      }
    } catch {
      // Fallback to identity only when runtime CompressionStream fails
    }
  }
  return { bytes: rawBytes, encoding: 'identity' };
}

async function kvGetText(kv: KVNamespaceLike, key: string): Promise<string | null> {
  const val = await kv.get(key, 'text');
  if (val === null || val === undefined) return null;
  if (typeof val === 'string') return val;
  if (val instanceof ArrayBuffer || ArrayBuffer.isView(val)) return new TextDecoder().decode(val);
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

/**
 * Ensures `sync_locks`, `sync_meta`, `products`, `categories`, `banners`, `public_settings`
 * and ONLY the verified-used indexes exist. Never creates dropped unused indexes.
 */
export async function ensureMinimalD1Tables(db: D1DatabaseLike): Promise<number> {
  let rowsWritten = 0;
  const existingRes = await db
    .prepare(`SELECT name, type FROM sqlite_master WHERE type IN ('table', 'index')`)
    .all<{ name: string; type: string }>();
  const existingTables = new Set<string>();
  const existingIndexes = new Set<string>();
  for (const r of existingRes.results || []) {
    if (r.type === 'table') existingTables.add(r.name);
    if (r.type === 'index') existingIndexes.add(r.name);
  }

  const tables: Array<[string, string]> = [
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

  for (const [name, ddl] of tables) {
    if (!existingTables.has(name)) {
      const res = await db.prepare(ddl).run();
      rowsWritten += extractRowsWritten(res, 1);
    }
  }

  // Ensure Phase 5 `code_lower` column exists when upgrading pre-Phase-5 D1 tables
  try {
    const colInfo = await db.prepare(`PRAGMA table_info(products)`).all<{ name: string }>();
    const colNames = new Set((colInfo.results || []).map((c) => String(c.name || '').toLowerCase()));
    if (colNames.size > 0 && !colNames.has('code_lower')) {
      const res = await db.prepare(`ALTER TABLE products ADD COLUMN code_lower TEXT`).run();
      rowsWritten += extractRowsWritten(res, 1);
    }
  } catch {
    // Non-fatal if PRAGMA is unavailable
  }

  // Only verified-used indexes (Phase 3 list index + Phase 5 selective detail lookup indexes)
  const indexes: Array<[string, string]> = [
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

  for (const [name, ddl] of indexes) {
    if (!existingIndexes.has(name)) {
      const res = await db.prepare(ddl).run();
      rowsWritten += extractRowsWritten(res, 1);
    }
  }

  return rowsWritten;
}

// -----------------------------------------------------------------------------
// Distributed D1 Lease Lock (single sync across ALL Worker instances)
// -----------------------------------------------------------------------------

interface LockAcquireResult {
  acquired: boolean;
  rowsWritten: number;
  activeExpiresAtMs: number | null;
}

async function acquireDistributedSyncLock(
  db: D1DatabaseLike,
  ownerId: string,
  nowMs: number,
  leaseMs: number
): Promise<LockAcquireResult> {
  const nowIso = new Date(nowMs).toISOString();
  const expiresAtMs = nowMs + leaseMs;
  const upsertRes = await db
    .prepare(
      `INSERT INTO sync_locks (lock_name, owner_id, acquired_at, heartbeat_at, expires_at_ms)
       VALUES (?1, ?2, ?3, ?3, ?4)
       ON CONFLICT(lock_name) DO UPDATE SET
         owner_id = excluded.owner_id,
         acquired_at = excluded.acquired_at,
         heartbeat_at = excluded.heartbeat_at,
         expires_at_ms = excluded.expires_at_ms
       WHERE sync_locks.expires_at_ms <= ?5`
    )
    .bind(CATALOG_SYNC_LOCK_NAME, ownerId, nowIso, expiresAtMs, nowMs)
    .run();

  const rowsWritten = extractRowsWritten(upsertRes, 1);

  const row = await db
    .prepare(`SELECT owner_id, expires_at_ms FROM sync_locks WHERE lock_name = ?1`)
    .bind(CATALOG_SYNC_LOCK_NAME)
    .first<{ owner_id: string; expires_at_ms: number }>();

  if (row && String(row.owner_id) === ownerId) {
    return { acquired: true, rowsWritten, activeExpiresAtMs: Number(row.expires_at_ms) || expiresAtMs };
  }

  return {
    acquired: false,
    rowsWritten: typeof upsertRes?.meta?.rows_written === 'number' ? upsertRes.meta.rows_written : 0,
    activeExpiresAtMs: row ? Number(row.expires_at_ms) || null : null,
  };
}

async function renewDistributedSyncLock(
  db: D1DatabaseLike,
  ownerId: string,
  nowMs: number,
  leaseMs: number
): Promise<{ renewed: boolean; rowsWritten: number }> {
  const res = await db
    .prepare(
      `UPDATE sync_locks SET heartbeat_at = ?1, expires_at_ms = ?2 WHERE lock_name = ?3 AND owner_id = ?4`
    )
    .bind(new Date(nowMs).toISOString(), nowMs + leaseMs, CATALOG_SYNC_LOCK_NAME, ownerId)
    .run();
  const rowsWritten = extractRowsWritten(res, 1);
  const changed = typeof res?.meta?.changes === 'number' ? res.meta.changes > 0 : true;
  if (!changed) {
    return { renewed: false, rowsWritten };
  }
  return { renewed: true, rowsWritten };
}

async function releaseDistributedSyncLock(
  db: D1DatabaseLike,
  ownerId: string
): Promise<number> {
  try {
    const res = await db
      .prepare(`DELETE FROM sync_locks WHERE lock_name = ?1 AND owner_id = ?2`)
      .bind(CATALOG_SYNC_LOCK_NAME, ownerId)
      .run();
    return extractRowsWritten(res, 0);
  } catch {
    return 0;
  }
}

// -----------------------------------------------------------------------------
// Daily Write Guard & Meta Helpers (strictly uses meta.rows_written)
// -----------------------------------------------------------------------------

export interface SyncBudget {
  nowMs: number;
  dateUtc: string;
  resetAtUtc: string;
  initialWrittenToday: number;
  writtenThisRun: number;
  rowsRead: number;
  requestsMade: number;
  maxRowsPerRun: number;
  maxRequestsPerRun: number;
  stopped: boolean;
  limitError: boolean;
  stopReason: string | null;
}

// Fast isolate-local circuit breaker backed by durable `sync_meta` keys across isolates
let memLimitBlockedDateUtc = '';
let memLimitBlockedUntilMs = 0;
let memLimitBlockedReason = '';

export function tripWriteLimitBreaker(reason: string, nowMs: number): void {
  memLimitBlockedDateUtc = getUtcDateKey(nowMs);
  memLimitBlockedUntilMs = Date.parse(getNextUtcResetIso(nowMs));
  memLimitBlockedReason = reason.slice(0, 220);
}

export function resetManualSyncCircuitBreakerForTest(): void {
  memLimitBlockedDateUtc = '';
  memLimitBlockedUntilMs = 0;
  memLimitBlockedReason = '';
}

export function buildDailyGuard(
  meta: Record<string, string>,
  extraWritten: number,
  nowMs: number
): ManualSyncDailyGuard {
  const dateUtc = getUtcDateKey(nowMs);
  const resetAtUtc = getNextUtcResetIso(nowMs);
  const storedDate = meta.d1_write_guard_date || '';
  const storedWritten =
    storedDate === dateUtc ? Math.max(0, Number(meta.d1_rows_written_today || 0) || 0) : 0;
  const rowsWrittenToday = storedWritten + Math.max(0, extraWritten);
  const remaining = Math.max(0, D1_DAILY_WRITE_GUARD_LIMIT - rowsWrittenToday);

  const memBlocked = memLimitBlockedDateUtc === dateUtc && memLimitBlockedUntilMs > nowMs;
  const metaBlocked = meta.d1_write_limit_blocked_date === dateUtc;
  const capReached = rowsWrittenToday >= D1_DAILY_DATA_WRITE_CEILING;

  let blocked = false;
  let blockedReason: string | null = null;
  if (memBlocked) {
    blocked = true;
    blockedReason = memLimitBlockedReason || 'D1 write limit active until UTC midnight reset';
  } else if (metaBlocked) {
    blocked = true;
    blockedReason = meta.d1_write_limit_error || 'D1 write limit active until UTC midnight reset';
  } else if (capReached) {
    blocked = true;
    blockedReason = `Daily D1 write guard reached (${rowsWrittenToday}/${D1_DAILY_WRITE_GUARD_LIMIT} rows written)`;
  }

  return {
    date_utc: dateUtc,
    rows_written_today: rowsWrittenToday,
    limit: D1_DAILY_WRITE_GUARD_LIMIT,
    remaining,
    blocked,
    blocked_reason: blockedReason,
    reset_at_utc: metaBlocked && meta.d1_write_limit_reset_at ? meta.d1_write_limit_reset_at : resetAtUtc,
  };
}

export function canWriteData(budget: SyncBudget, estimatedWrites: number): boolean {
  if (budget.limitError || budget.stopped) return false;
  if (estimatedWrites <= 0) return true;
  if (budget.writtenThisRun + estimatedWrites > budget.maxRowsPerRun) {
    budget.stopped = true;
    budget.stopReason = `Per-run write cap reached (${budget.writtenThisRun}/${budget.maxRowsPerRun} rows written); resume to continue`;
    return false;
  }
  if (budget.initialWrittenToday + budget.writtenThisRun + estimatedWrites > D1_DAILY_DATA_WRITE_CEILING) {
    budget.stopped = true;
    budget.stopReason = `Daily D1 write guard stopped sync safely before ${D1_DAILY_WRITE_GUARD_LIMIT} rows written/day; resume after reset`;
    return false;
  }
  return true;
}

function consumeRequest(budget: SyncBudget): boolean {
  if (budget.limitError || budget.stopped) return false;
  if (budget.requestsMade + 1 > budget.maxRequestsPerRun) {
    budget.stopped = true;
    budget.stopReason = `Per-run Worker request cap reached (${budget.maxRequestsPerRun}); resume to continue`;
    return false;
  }
  budget.requestsMade += 1;
  return true;
}

export async function readSyncMeta(db: D1DatabaseLike): Promise<{ map: Record<string, string>; rowsRead: number }> {
  const res = await db.prepare(`SELECT key, value FROM sync_meta`).all<{ key: string; value: string }>();
  const map: Record<string, string> = {};
  for (const r of res.results || []) {
    if (r?.key) map[String(r.key)] = String(r.value ?? '');
  }
  return { map, rowsRead: extractRowsRead(res, (res.results || []).length) };
}

export async function upsertMetaEntries(
  db: D1DatabaseLike,
  existingMeta: Record<string, string>,
  entries: Array<[string, string]>,
  nowIso: string,
  budget: SyncBudget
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
  const results = await db.batch(stmts);
  let written = 0;
  for (let i = 0; i < changed.length; i++) {
    written += extractRowsWritten(results?.[i], 1);
    existingMeta[changed[i][0]] = changed[i][1];
  }
  budget.writtenThisRun += written;
  return written;
}

// -----------------------------------------------------------------------------
// Strict Public Snapshot Validation & Verified KV Generation Publishing
// -----------------------------------------------------------------------------

/**
 * Fails closed if ANY product in a public snapshot contains reseller_price,
 * cost_price, or any other internal pricing field.
 */
export function assertNoSensitivePricesInSnapshot(snapshot: CatalogPublicSnapshot): void {
  for (let i = 0; i < snapshot.products.length; i++) {
    const p = snapshot.products[i];
    if (!p || typeof p !== 'object') continue;
    for (const field of FORBIDDEN_PUBLIC_PRICE_FIELDS) {
      if (field in p) {
        throw new Error(
          `Refusing to publish public snapshot: forbidden field "${field}" detected on product index ${i} (${String(p.id || 'unknown')})`
        );
      }
    }
  }
}

export interface PublishVerifiedKvResult {
  published: boolean;
  version: string;
  hash: string;
  kvWrites: number;
  kvDeletedKeys: number;
  chunkCount: number;
  uncompressedBytes: number;
  compressedBytes: number;
  encoding: 'gzip' | 'identity';
  manifest: VerifiedSnapshotManifest;
}

function isValidManifestShape(value: unknown): value is CatalogSnapshotManifest {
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

/**
 * Publishes a complete, verified KV generation:
 *   1. Asserts zero reseller_price/cost_price fields exist anywhere in the snapshot.
 *   2. Uploads all chunks under generation-scoped keys (`catalog/gen/<version>/chunk.<i>`).
 *   3. Verifies every chunk exists, has exact byte length, and re-assembled SHA-256 matches.
 *      If verification fails, deletes newly written chunks and leaves current + previous intact.
 *   4. Rotates previous primary manifest -> `LAST_GOOD` (zero duplicate chunk uploads).
 *   5. Atomically swaps `PRIMARY` manifest -> new verified generation.
 *   6. Deletes chunks belonging to generations older than current + 1 previous.
 */
export async function publishVerifiedKvGeneration(
  env: CatalogMediaEnv,
  snapshot: CatalogPublicSnapshot,
  options?: {
    ctx?: ExecutionContextLike;
    force?: boolean;
    chunkSizeBytes?: number;
    beforeVerifyChunk?: (info: { version: string; key: string }) => Promise<void> | void;
  }
): Promise<PublishVerifiedKvResult> {
  assertNoSensitivePricesInSnapshot(snapshot);

  const jsonText = JSON.stringify(snapshot);
  const rawBytes = new TextEncoder().encode(jsonText);
  const { bytes: payloadBytes, encoding } = await compressPayload(rawBytes);
  const payloadSha256 = await sha256Hex(payloadBytes);

  const chunkSize = Math.max(
    64,
    Math.min(options?.chunkSizeBytes ?? CATALOG_KV_SAFE_CHUNK_BYTES, CATALOG_KV_SAFE_CHUNK_BYTES)
  );
  const chunkBuffers: Uint8Array[] = [];
  for (let offset = 0; offset < payloadBytes.byteLength; offset += chunkSize) {
    chunkBuffers.push(payloadBytes.subarray(offset, Math.min(offset + chunkSize, payloadBytes.byteLength)));
  }
  if (chunkBuffers.length === 0) {
    chunkBuffers.push(new Uint8Array(0));
  }

  const chunkKeys = chunkBuffers.map((_, i) => `${KV_GENERATION_CHUNK_PREFIX}${snapshot.version}/chunk.${i}`);
  const chunkLengths = chunkBuffers.map((b) => b.byteLength);

  const nextManifest: VerifiedSnapshotManifest = {
    version: snapshot.version,
    hash: snapshot.hash,
    generated_at: snapshot.generated_at,
    encoding,
    chunk_count: chunkBuffers.length,
    chunk_keys: chunkKeys,
    uncompressed_bytes: rawBytes.byteLength,
    compressed_bytes: payloadBytes.byteLength,
    total_active_products: snapshot.total_active_products,
    payload_sha256: payloadSha256,
    chunk_lengths: chunkLengths,
  };

  const kv = env.CATALOG_SNAPSHOT_KV;
  if (!kv) {
    return {
      published: false,
      version: snapshot.version,
      hash: snapshot.hash,
      kvWrites: 0,
      kvDeletedKeys: 0,
      chunkCount: chunkBuffers.length,
      uncompressedBytes: rawBytes.byteLength,
      compressedBytes: payloadBytes.byteLength,
      encoding,
      manifest: nextManifest,
    };
  }

  let oldPrimary: CatalogSnapshotManifest | null = null;
  let oldPrevious: CatalogSnapshotManifest | null = null;
  try {
    const rawPrimary = await kvGetText(kv, CATALOG_SNAPSHOT_PRIMARY_MANIFEST_KEY);
    if (rawPrimary) {
      const parsed = JSON.parse(rawPrimary);
      if (isValidManifestShape(parsed)) oldPrimary = parsed;
    }
  } catch {
    oldPrimary = null;
  }
  try {
    const rawPrev = await kvGetText(kv, CATALOG_SNAPSHOT_LAST_GOOD_MANIFEST_KEY);
    if (rawPrev) {
      const parsed = JSON.parse(rawPrev);
      if (isValidManifestShape(parsed)) oldPrevious = parsed;
    }
  } catch {
    oldPrevious = null;
  }

  // Zero KV writes if exact same snapshot hash is already active and not forced
  if (!options?.force && oldPrimary && oldPrimary.hash === snapshot.hash) {
    await syncCatalogSnapshotRuntimeState(snapshot, jsonText, oldPrimary, options?.ctx).catch(() => {});
    return {
      published: false,
      version: oldPrimary.version,
      hash: oldPrimary.hash,
      kvWrites: 0,
      kvDeletedKeys: 0,
      chunkCount: oldPrimary.chunk_count,
      uncompressedBytes: oldPrimary.uncompressed_bytes,
      compressedBytes: oldPrimary.compressed_bytes,
      encoding: oldPrimary.encoding,
      manifest: nextManifest,
    };
  }

  let kvWrites = 0;
  let kvDeletedKeys = 0;
  const uploadedKeys: string[] = [];

  try {
    // 1. Write all generation chunks
    for (let i = 0; i < chunkBuffers.length; i++) {
      const key = chunkKeys[i];
      await kv.put(key, chunkBuffers[i].slice().buffer);
      uploadedKeys.push(key);
      kvWrites += 1;
    }

    // 2. Verify EVERY chunk before manifest cutover
    let totalVerifiedBytes = 0;
    const verifiedParts: Uint8Array[] = [];
    for (let i = 0; i < chunkKeys.length; i++) {
      const key = chunkKeys[i];
      if (options?.beforeVerifyChunk) {
        await options.beforeVerifyChunk({ version: snapshot.version, key });
      }
      const readBack = await kvGetBytes(kv, key);
      if (!readBack) {
        throw new Error(`KV generation verification failed: missing chunk ${key}`);
      }
      if (readBack.byteLength !== chunkLengths[i]) {
        throw new Error(
          `KV generation verification failed: chunk ${key} byte length ${readBack.byteLength} != ${chunkLengths[i]}`
        );
      }
      verifiedParts.push(readBack);
      totalVerifiedBytes += readBack.byteLength;
    }

    if (totalVerifiedBytes !== payloadBytes.byteLength) {
      throw new Error(
        `KV generation verification failed: total bytes ${totalVerifiedBytes} != ${payloadBytes.byteLength}`
      );
    }

    const combined = new Uint8Array(totalVerifiedBytes);
    let offset = 0;
    for (const part of verifiedParts) {
      combined.set(part, offset);
      offset += part.byteLength;
    }
    const verifiedSha = await sha256Hex(combined);
    if (verifiedSha !== payloadSha256) {
      throw new Error(
        `KV generation verification failed: SHA-256 mismatch (${verifiedSha} != ${payloadSha256})`
      );
    }
  } catch (verifyErr) {
    // Cleanup orphaned chunks from the failed generation; leave PRIMARY & LAST_GOOD untouched
    if (typeof kv.delete === 'function') {
      await Promise.allSettled(uploadedKeys.map((k) => kv.delete!(k)));
    }
    throw verifyErr;
  }

  // 3. Rotate actual OLD primary manifest -> LAST_GOOD (keeps current + 1 previous, no duplicate chunk uploads)
  const retainedPrevious =
    oldPrimary && oldPrimary.version !== nextManifest.version ? oldPrimary : oldPrevious;
  if (oldPrimary && oldPrimary.version !== nextManifest.version) {
    await kv.put(CATALOG_SNAPSHOT_LAST_GOOD_MANIFEST_KEY, JSON.stringify(oldPrimary));
    kvWrites += 1;
  }

  // 4. Atomic cutover: write new PRIMARY manifest ONLY after full verification
  await kv.put(CATALOG_SNAPSHOT_PRIMARY_MANIFEST_KEY, JSON.stringify(nextManifest));
  kvWrites += 1;

  // Update isolate memory hint + durable Cache API stale snapshot/meta immediately
  await syncCatalogSnapshotRuntimeState(snapshot, jsonText, nextManifest, options?.ctx).catch(() => {});

  // 5. Cleanup older chunks beyond current + 1 previous
  if (typeof kv.delete === 'function') {
    const activeKeys = new Set<string>([
      ...nextManifest.chunk_keys,
      ...(retainedPrevious ? retainedPrevious.chunk_keys : []),
    ]);

    const candidateDeletes = new Set<string>();
    if (oldPrevious) {
      for (const key of oldPrevious.chunk_keys) {
        if (!activeKeys.has(key)) candidateDeletes.add(key);
      }
    }

    if (typeof kv.list === 'function') {
      const prefixes = [
        KV_GENERATION_CHUNK_PREFIX,
        'catalog/public_snapshot_v1.chunk.',
        'catalog/public_snapshot_last_good.chunk.',
      ];
      for (const prefix of prefixes) {
        try {
          let cursor: string | undefined;
          for (let page = 0; page < 10; page++) {
            const listed = await kv.list({ prefix, cursor, limit: 1000 });
            for (const entry of listed.keys || []) {
              if (entry?.name && !activeKeys.has(entry.name)) {
                candidateDeletes.add(entry.name);
              }
            }
            if (listed.list_complete || !listed.cursor) break;
            cursor = listed.cursor;
          }
        } catch {
          // Best-effort orphan sweep
        }
      }
    }

    const delList = Array.from(candidateDeletes);
    if (delList.length > 0) {
      const cleanup = Promise.allSettled(
        delList.map(async (k) => {
          await kv.delete!(k);
          kvDeletedKeys += 1;
        })
      );
      if (options?.ctx && typeof options.ctx.waitUntil === 'function') {
        options.ctx.waitUntil(cleanup);
      } else {
        await cleanup;
      }
    }
  }

  return {
    published: true,
    version: nextManifest.version,
    hash: nextManifest.hash,
    kvWrites,
    kvDeletedKeys,
    chunkCount: nextManifest.chunk_count,
    uncompressedBytes: nextManifest.uncompressed_bytes,
    compressedBytes: nextManifest.compressed_bytes,
    encoding: nextManifest.encoding,
    manifest: nextManifest,
  };
}

export async function buildSnapshotFromD1(
  db: D1DatabaseLike,
  supabaseConfig: SupabaseRuntimeConfig,
  nowMs: number
): Promise<{ snapshot: CatalogPublicSnapshot; rowsRead: number }> {
  const [pRes, cRes, bRes, sRes] = await Promise.all([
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
    db.prepare(`SELECT key, payload FROM public_settings`).all<{ key: string; payload: string }>(),
  ]);

  const rowsRead =
    extractRowsRead(pRes, (pRes.results || []).length) +
    extractRowsRead(cRes, (cRes.results || []).length) +
    extractRowsRead(bRes, (bRes.results || []).length) +
    extractRowsRead(sRes, (sRes.results || []).length);

  const products: Record<string, any>[] = [];
  const catCountMap = new Map<string, number>();
  for (const r of pRes.results || []) {
    const parsed = safeJsonParseObject(r.payload);
    if (!parsed || !parsed.id) continue;
    const clean = sanitizeProductForCaller(parsed, false, supabaseConfig);
    products.push(toSlimListProduct(clean));
    if (clean.category_id) {
      const cid = String(clean.category_id);
      catCountMap.set(cid, (catCountMap.get(cid) || 0) + 1);
    }
  }

  const categories: Record<string, any>[] = [];
  const subcategories: Record<string, any>[] = [];
  for (const r of cRes.results || []) {
    const parsed = safeJsonParseObject(r.payload);
    if (!parsed) continue;
    if (r.kind === 'subcategory') subcategories.push(sanitizeCategoryForPublic(parsed, supabaseConfig));
    else categories.push(sanitizeCategoryForPublic(parsed, supabaseConfig));
  }

  const banners: Record<string, any>[] = [];
  for (const r of bRes.results || []) {
    const parsed = safeJsonParseObject(r.payload);
    if (!parsed) continue;
    banners.push(sanitizeBannerForPublic(parsed, supabaseConfig));
  }

  const rawSettings: Record<string, Record<string, any>> = {};
  let versions: Record<string, number> = {};
  for (const r of sRes.results || []) {
    const parsed = safeJsonParseObject(r.payload);
    if (!parsed) continue;
    if (r.key === 'cache_versions') versions = parsed as Record<string, number>;
    else if (r.key.startsWith('vs:')) rawSettings[r.key.slice(3)] = parsed;
  }
  const publicSettings = sanitizePublicSettingsMap(rawSettings, supabaseConfig);
  const categoryCounts = Array.from(catCountMap.entries()).map(([category_id, product_count]) => ({
    category_id,
    product_count,
  }));

  const hash = computeCanonicalContentHash({
    products,
    categories,
    subcategories,
    banners,
    publicSettings,
    versions,
    totalActiveProducts: products.length,
  });
  const version = `v_${nowMs}_${hash.slice(0, 8)}`;

  const snapshot: CatalogPublicSnapshot = {
    version,
    hash,
    generated_at: new Date(nowMs).toISOString(),
    snapshot_format: 'slim-v1',
    total_active_products: products.length,
    products,
    categories,
    subcategories,
    category_counts: categoryCounts,
    banners,
    public_settings: publicSettings,
    versions,
  };

  assertNoSensitivePricesInSnapshot(snapshot);
  return { snapshot, rowsRead };
}

// -----------------------------------------------------------------------------
// Existing D1 row lookups (primary key IN lookups only)
// -----------------------------------------------------------------------------

export interface ExistingProductRow {
  id: string;
  slug: string | null;
  code_lower: string | null;
  category_id: string | null;
  is_active: number;
  sort_order: number;
  updated_at: string | null;
  payload: string;
}

export async function fetchExistingProductsByIds(
  db: D1DatabaseLike,
  ids: string[]
): Promise<{ map: Map<string, ExistingProductRow>; rowsRead: number }> {
  const map = new Map<string, ExistingProductRow>();
  let rowsRead = 0;
  for (let i = 0; i < ids.length; i += D1_LOOKUP_CHUNK_SIZE) {
    const chunk = ids.slice(i, i + D1_LOOKUP_CHUNK_SIZE);
    const ph = chunk.map((_, idx) => `?${idx + 1}`).join(', ');
    const res = await db
      .prepare(
        `SELECT id, slug, code_lower, category_id, is_active, sort_order, updated_at, payload FROM products WHERE id IN (${ph})`
      )
      .bind(...chunk)
      .all<ExistingProductRow>();
    rowsRead += extractRowsRead(res, (res.results || []).length);
    for (const r of res.results || []) {
      map.set(String(r.id), r);
    }
  }
  return { map, rowsRead };
}

export function buildProductWriteOp(
  db: D1DatabaseLike,
  row: Record<string, any>,
  existing: ExistingProductRow | undefined,
  fallbackIso: string
): {
  kind: 'insert' | 'update' | 'skip';
  stmt?: D1PreparedStatementLike;
  estimatedWrites: number;
} {
  const cleanRow = stripInternalCostOnly(row);
  const id = String(cleanRow.id);
  const slug = cleanRow.slug ? String(cleanRow.slug) : null;
  const codeLower = extractNormalizedCodeLower(cleanRow.code);
  const categoryId = cleanRow.category_id ? String(cleanRow.category_id) : null;
  const isActive = cleanRow.is_active === false ? 0 : 1;
  const sortOrder = Number.isFinite(Number(cleanRow.sort_order)) ? Number(cleanRow.sort_order) : 0;
  const updatedAt = String(cleanRow.updated_at || cleanRow.created_at || fallbackIso);
  const payload = JSON.stringify(cleanRow);

  if (!existing) {
    return {
      kind: 'insert',
      stmt: db
        .prepare(
          `INSERT INTO products (id, slug, code_lower, category_id, is_active, sort_order, updated_at, payload)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`
        )
        .bind(id, slug, codeLower, categoryId, isActive, sortOrder, updatedAt, payload),
      // 1 table row + 1 PK autoindex + 1 idx_products_active_sort_id + optional partial slug/code indexes
      estimatedWrites: 3 + (slug ? 1 : 0) + (codeLower ? 1 : 0),
    };
  }

  const prevObj = safeJsonParseObject(existing.payload);
  const prevHash = prevObj ? computeCanonicalContentHash(prevObj) : '';
  const nextHash = computeCanonicalContentHash(cleanRow);

  const setClauses: string[] = [];
  const params: unknown[] = [];
  let p = 1;
  let indexWrites = 0;
  let sortIdxTouched = false;

  if ((existing.slug ?? null) !== slug) {
    setClauses.push(`slug = ?${p++}`);
    params.push(slug);
    indexWrites += 1;
  }
  if ((existing.code_lower ?? null) !== codeLower) {
    setClauses.push(`code_lower = ?${p++}`);
    params.push(codeLower);
    indexWrites += 1;
  }
  if ((existing.category_id ?? null) !== categoryId) {
    setClauses.push(`category_id = ?${p++}`);
    params.push(categoryId);
  }
  if (Number(existing.is_active ?? 1) !== isActive) {
    setClauses.push(`is_active = ?${p++}`);
    params.push(isActive);
    sortIdxTouched = true;
  }
  if (Number(existing.sort_order ?? 0) !== sortOrder) {
    setClauses.push(`sort_order = ?${p++}`);
    params.push(sortOrder);
    sortIdxTouched = true;
  }
  if (sortIdxTouched) indexWrites += 1;
  if (normalizeComparableTimestamp(existing.updated_at) !== normalizeComparableTimestamp(updatedAt)) {
    setClauses.push(`updated_at = ?${p++}`);
    params.push(updatedAt);
  }
  if (prevHash !== nextHash) {
    setClauses.push(`payload = ?${p++}`);
    params.push(payload);
  }

  if (setClauses.length === 0) {
    return { kind: 'skip', estimatedWrites: 0 };
  }

  params.push(id);
  return {
    kind: 'update',
    stmt: db.prepare(`UPDATE products SET ${setClauses.join(', ')} WHERE id = ?${p}`).bind(...params),
    estimatedWrites: 1 + indexWrites,
  };
}

// -----------------------------------------------------------------------------
// Main Entrypoint: Manual Resumable Incremental Sync
// -----------------------------------------------------------------------------

export async function runManualIncrementalCatalogSync(
  env: ManualSyncEnv,
  supabaseConfig: SupabaseRuntimeConfig,
  options?: RunManualSyncOptions
): Promise<ManualCatalogSyncResult> {
  const nowMs = typeof options?.nowMs === 'number' && Number.isFinite(options.nowMs) ? options.nowMs : Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const doFetch = options?.fetchImpl ?? fetch;
  const db = env.CATALOG_DB;

  const emptyScopes: Record<ManualSyncScope, ManualSyncScopeStats> = {
    tombstones: createEmptyScopeStats(),
    categories: createEmptyScopeStats(),
    banners: createEmptyScopeStats(),
    settings: createEmptyScopeStats(),
    products: createEmptyScopeStats(),
  };

  const makeEmptyResult = (
    sync_status: ManualCatalogSyncResult['sync_status'],
    error: string,
    code?: string,
    dailyGuard?: ManualSyncDailyGuard,
    checkpoint?: ManualSyncCheckpoint,
    tombstoneCheckpoint?: ManualTombstoneCheckpoint
  ): ManualCatalogSyncResult => ({
    success: false,
    sync_status,
    mode: options?.missingOnly ? 'backfill_missing' : 'incremental',
    has_more: Boolean(checkpoint?.has_more || tombstoneCheckpoint?.has_more),
    rows_read: 0,
    rows_changed: 0,
    rows_written: 0,
    attempted_count: 0,
    attempted_ids: [],
    changed_product_ids: [],
    failed_ids: [],
    d1_product_rows_written: 0,
    d1_other_rows_written: 0,
    d1_meta_rows_written: 0,
    cache_version: null,
    inserted: 0,
    updated: 0,
    deleted: 0,
    skipped_unchanged: 0,
    requests_made: 0,
    checkpoint: checkpoint ?? { updated_at: null, id: null, has_more: false },
    tombstone_checkpoint: tombstoneCheckpoint ?? { deleted_at: null, id: null, has_more: false },
    daily_guard: dailyGuard ?? buildDailyGuard({}, 0, nowMs),
    snapshot_published: false,
    snapshot_version: null,
    snapshot_hash: null,
    kv_writes: 0,
    kv_deleted_keys: 0,
    scopes: emptyScopes,
    last_sync_at: null,
    warnings: [],
    error,
    ...(code ? { code } : {}),
  });

  if (!isCatalogManualSyncEnabled(env)) {
    return makeEmptyResult(
      'blocked',
      'Manual catalog sync is switched off. Set CATALOG_MANUAL_SYNC_ENABLED=true to enable.',
      'CATALOG_MANUAL_SYNC_DISABLED'
    );
  }

  if (!db) {
    return makeEmptyResult('error', 'CATALOG_DB binding is not configured', 'D1_NOT_CONFIGURED');
  }

  if (!supabaseConfig.serviceRoleKey) {
    return makeEmptyResult(
      'error',
      'SUPABASE_SERVICE_ROLE_KEY is required for admin incremental catalog sync',
      'SERVICE_ROLE_MISSING'
    );
  }

  const ownerId = options?.ownerId || generateOwnerId();
  const leaseMs = Math.max(5_000, options?.lockLeaseMs ?? CATALOG_SYNC_LOCK_LEASE_MS);

  // Fast fail before touching D1 if in-memory breaker is already active for today
  if (memLimitBlockedDateUtc === getUtcDateKey(nowMs) && memLimitBlockedUntilMs > nowMs) {
    return makeEmptyResult(
      'blocked',
      memLimitBlockedReason || 'D1 daily write limit reached; retry after UTC midnight reset',
      'D1_WRITE_LIMIT',
      buildDailyGuard({}, 0, nowMs)
    );
  }

  // Ensure minimal schema + sync_locks exist before acquiring lock
  let initWrites = 0;
  try {
    initWrites = await ensureMinimalD1Tables(db);
  } catch (err: any) {
    const msg = String(err?.message || 'D1 schema check failed').slice(0, 200);
    if (isD1WriteLimitError(err)) {
      tripWriteLimitBreaker(msg, nowMs);
      return makeEmptyResult('blocked', msg, 'D1_WRITE_LIMIT');
    }
    return makeEmptyResult('error', msg, 'D1_SCHEMA_ERROR');
  }

  // Acquire distributed cross-isolate lock in D1
  let lockRes: LockAcquireResult;
  try {
    lockRes = await acquireDistributedSyncLock(db, ownerId, nowMs, leaseMs);
  } catch (err: any) {
    const msg = String(err?.message || 'Failed to acquire sync lock').slice(0, 200);
    if (isD1WriteLimitError(err)) {
      tripWriteLimitBreaker(msg, nowMs);
      return makeEmptyResult('blocked', msg, 'D1_WRITE_LIMIT');
    }
    return makeEmptyResult('error', msg, 'SYNC_LOCK_ERROR');
  }

  if (!lockRes.acquired) {
    return makeEmptyResult(
      'blocked',
      'sync_already_in_progress',
      'SYNC_ALREADY_IN_PROGRESS'
    );
  }

  const budget: SyncBudget = {
    nowMs,
    dateUtc: getUtcDateKey(nowMs),
    resetAtUtc: getNextUtcResetIso(nowMs),
    initialWrittenToday: 0,
    writtenThisRun: initWrites + lockRes.rowsWritten,
    rowsRead: 0,
    requestsMade: 0,
    maxRowsPerRun:
      typeof options?.maxRowsPerRun === 'number' && Number.isFinite(options.maxRowsPerRun) && options.maxRowsPerRun >= 0
        ? Math.floor(options.maxRowsPerRun)
        : DEFAULT_MAX_ROWS_WRITTEN_PER_RUN,
    maxRequestsPerRun:
      typeof options?.maxRequestsPerRun === 'number' && Number.isFinite(options.maxRequestsPerRun) && options.maxRequestsPerRun >= 1
        ? Math.floor(options.maxRequestsPerRun)
        : DEFAULT_MAX_REQUESTS_PER_RUN,
    stopped: false,
    limitError: false,
    stopReason: null,
  };

  const productPageSize = Math.max(
    1,
    Math.min(options?.productPageSize ?? DEFAULT_PRODUCT_PAGE_SIZE, 1000)
  );
  const tombstonePageSize = Math.max(
    1,
    Math.min(options?.tombstonePageSize ?? DEFAULT_TOMBSTONE_PAGE_SIZE, 1000)
  );

  const requestedScopes = new Set<ManualSyncScope>(
    Array.isArray(options?.scopes) && options!.scopes.length > 0
      ? options!.scopes
      : ['tombstones', 'categories', 'banners', 'settings', 'products']
  );

  const warnings: string[] = [];
  const errors: string[] = [];
  let meta: Record<string, string> = {};
  let prodCheckpoint: ManualSyncCheckpoint = { updated_at: null, id: null, has_more: false };
  let tombCheckpoint: ManualTombstoneCheckpoint = { deleted_at: null, id: null, has_more: false };
  let attemptedProductCount = 0;
  const attemptedProductIdsSet = new Set<string>();
  const changedProductIdsSet = new Set<string>();
  const failedIdsSet = new Set<string>();
  let d1ProductRowsWritten = 0;
  let d1OtherRowsWritten = 0;
  let d1MetaRowsWritten = initWrites + lockRes.rowsWritten;
  const recordBoundedId = (set: Set<string>, id: string) => {
    if (id && !set.has(id) && set.size < 500) {
      set.add(id);
    }
  };

  try {
    const metaLoaded = await readSyncMeta(db);
    meta = metaLoaded.map;
    budget.rowsRead += metaLoaded.rowsRead;

    const preGuard = buildDailyGuard(meta, budget.writtenThisRun, nowMs);
    budget.initialWrittenToday =
      meta.d1_write_guard_date === budget.dateUtc
        ? Math.max(0, Number(meta.d1_rows_written_today || 0) || 0)
        : 0;

    prodCheckpoint = {
      updated_at: meta.products_cursor_updated_at || null,
      id: meta.products_cursor_id || null,
      has_more: meta.products_cursor_has_more === 'true',
    };
    tombCheckpoint = {
      deleted_at: meta.tombstones_cursor_deleted_at || null,
      id: meta.tombstones_cursor_id || null,
      has_more: meta.tombstones_cursor_has_more === 'true',
    };

    if (preGuard.blocked) {
      return makeEmptyResult(
        'blocked',
        preGuard.blocked_reason || 'Daily D1 write guard active',
        'D1_WRITE_LIMIT',
        preGuard,
        prodCheckpoint,
        tombCheckpoint
      );
    }

    const headers = getSupabaseHeaders(supabaseConfig);
    const pendingMeta: Array<[string, string]> = [];

    const handleWriteError = (err: unknown, fallbackMsg: string): string => {
      const msg = String((err as { message?: unknown })?.message || fallbackMsg).slice(0, 200);
      if (isD1WriteLimitError(err)) {
        tripWriteLimitBreaker(msg, nowMs);
        budget.limitError = true;
        budget.stopped = true;
        budget.stopReason = msg;
      }
      return msg;
    };

    const overlapMs =
      typeof options?.cursorOverlapMs === 'number' && Number.isFinite(options.cursorOverlapMs)
        ? Math.max(0, options.cursorOverlapMs)
        : CURSOR_OVERLAP_RECHECK_MS;

    // -------------------------------------------------------------------------
    // 1. Tombstones (keyset on deleted_at, id) — removes deleted rows from D1
    // -------------------------------------------------------------------------
    if (requestedScopes.has('tombstones') && !budget.stopped && !budget.limitError) {
      const tStats = emptyScopes.tombstones;
      try {
        // On a fresh run from a completed cursor, recheck a safe overlap window
        // so late deletes sharing a timestamp with a lower ID are never skipped.
        const prevTombTs = tombCheckpoint.deleted_at;
        const prevTombId = tombCheckpoint.id;
        let useTombOverlapOnFirstPage = Boolean(!tombCheckpoint.has_more && prevTombTs && overlapMs > 0);
        while (!budget.stopped && !budget.limitError) {
          if (!consumeRequest(budget)) {
            tombCheckpoint.has_more = true;
            break;
          }
          const orFilter = useTombOverlapOnFirstPage
            ? `&deleted_at=gte.${encodeURIComponent(subtractCursorOverlapIso(prevTombTs, overlapMs) || prevTombTs!)}`
            : buildKeysetOrFilter(
                'deleted_at',
                'id',
                tombCheckpoint.deleted_at,
                tombCheckpoint.id
              );
          useTombOverlapOnFirstPage = false;
          const url =
            `${supabaseConfig.url}/rest/v1/catalog_delete_tombstones` +
            `?select=id,entity_type,entity_id,deleted_at` +
            `${orFilter}` +
            `&order=deleted_at.asc,id.asc` +
            `&limit=${tombstonePageSize}`;
          const resp = await doFetch(url, { headers });
          if (!resp.ok) {
            const errBody = (await resp.json().catch(() => ({}))) as { code?: string; message?: string };
            if (errBody?.code === 'PGRST205' || errBody?.code === '42P01' || resp.status === 404) {
              warnings.push(
                'catalog_delete_tombstones table not installed yet; apply Phase 3 Supabase migration to enable delete propagation'
              );
              tombCheckpoint.has_more = false;
              break;
            }
            throw new Error(`Tombstones fetch failed (HTTP ${resp.status})`);
          }
          const rows = (await resp.json().catch(() => null)) as Array<{
            id: string | number;
            entity_type: string;
            entity_id: string;
            deleted_at: string;
          }> | null;
          if (!Array.isArray(rows)) {
            throw new Error('Tombstones response was not an array');
          }
          if (rows.length === 0) {
            tombCheckpoint.has_more = false;
            break;
          }

          tStats.fetched += rows.length;
          const sorted = [...rows].sort((a, b) =>
            compareKeysetOrder(String(a.deleted_at), String(a.id), String(b.deleted_at), String(b.id))
          );

          // Process in ordered chunks so checkpoint NEVER passes an undeleted tombstone
          for (let i = 0; i < sorted.length; i += D1_DELETE_CHUNK_SIZE) {
            const chunk = sorted.slice(i, i + D1_DELETE_CHUNK_SIZE);
            const estWrites = chunk.length * 3;
            if (!canWriteData(budget, estWrites)) {
              tombCheckpoint.has_more = true;
              break;
            }
            if (options?.testHooks?.beforeChunkWrite) {
              await options.testHooks.beforeChunkWrite({ scope: 'tombstones', chunkIndex: i / D1_DELETE_CHUNK_SIZE });
            }
            const stmts: D1PreparedStatementLike[] = [];
            const stmtMeta: Array<{ isProduct: boolean; entityId: string }> = [];
            for (const item of chunk) {
              const entityId = String(item.entity_id || '').trim();
              if (!entityId) continue;
              if (item.entity_type === 'product') {
                attemptedProductCount += 1;
                recordBoundedId(attemptedProductIdsSet, entityId);
                stmts.push(db.prepare(`DELETE FROM products WHERE id = ?1`).bind(entityId));
                stmtMeta.push({ isProduct: true, entityId });
              } else if (item.entity_type === 'category' || item.entity_type === 'subcategory') {
                stmts.push(db.prepare(`DELETE FROM categories WHERE id = ?1`).bind(entityId));
                stmtMeta.push({ isProduct: false, entityId });
              } else if (item.entity_type === 'banner') {
                stmts.push(db.prepare(`DELETE FROM banners WHERE id = ?1`).bind(entityId));
                stmtMeta.push({ isProduct: false, entityId });
              }
            }

            if (stmts.length > 0) {
              try {
                const results = await db.batch(stmts);
                let chunkWritten = 0;
                let chunkDeleted = 0;
                for (let j = 0; j < stmts.length; j++) {
                  const rowWritten = extractRowsWritten(results?.[j], 1);
                  chunkWritten += rowWritten;
                  const metaInfo = stmtMeta[j];
                  if (metaInfo?.isProduct) {
                    d1ProductRowsWritten += rowWritten;
                  } else {
                    d1OtherRowsWritten += rowWritten;
                  }
                  const rowDeleted =
                    typeof results?.[j]?.meta?.changes === 'number'
                      ? results[j].meta!.changes!
                      : 1;
                  chunkDeleted += rowDeleted;
                  if (metaInfo?.isProduct && rowDeleted > 0) {
                    recordBoundedId(changedProductIdsSet, metaInfo.entityId);
                  }
                }
                budget.writtenThisRun += chunkWritten;
                tStats.rows_written += chunkWritten;
                tStats.deleted += chunkDeleted;
              } catch (batchErr) {
                for (const metaInfo of stmtMeta) {
                  if (metaInfo?.entityId) recordBoundedId(failedIdsSet, metaInfo.entityId);
                }
                throw batchErr;
              }
            }

            // Advance tombstone checkpoint strictly after D1 DELETE batch succeeded
            // without moving backwards across overlap lookbacks
            const lastItem = chunk[chunk.length - 1];
            const lastTs = String(lastItem.deleted_at);
            const lastId = String(lastItem.id);
            if (
              !tombCheckpoint.deleted_at ||
              !tombCheckpoint.id ||
              compareKeysetOrder(lastTs, lastId, tombCheckpoint.deleted_at, tombCheckpoint.id) >= 0
            ) {
              tombCheckpoint.deleted_at = lastTs;
              tombCheckpoint.id = lastId;
            } else if (!prevTombId) {
              tombCheckpoint.deleted_at = lastTs;
              tombCheckpoint.id = lastId;
            }
          }

          if (budget.stopped || budget.limitError) break;
          if (rows.length < tombstonePageSize) {
            tombCheckpoint.has_more = false;
            break;
          }
          tombCheckpoint.has_more = true;
        }
        tStats.rows_changed = tStats.deleted;
      } catch (err: any) {
        const msg = handleWriteError(err, 'Tombstones sync failed');
        tStats.error = msg;
        errors.push(`tombstones: ${msg}`);
        tombCheckpoint.has_more = true;
      }
    }

    // -------------------------------------------------------------------------
    // 2. Categories & Subcategories (incremental by updated_at)
    // -------------------------------------------------------------------------
    if (requestedScopes.has('categories') && !budget.stopped && !budget.limitError) {
      const cStats = emptyScopes.categories;
      try {
        const sinceCat = meta.categories_cursor_ts || meta.categories_last_successful_sync_at || null;
        const sinceSub = meta.subcategories_cursor_ts || meta.categories_last_successful_sync_at || null;
        const catFilterSince = overlapMs > 0 ? subtractCursorOverlapIso(sinceCat, overlapMs) : sinceCat;
        const subFilterSince = overlapMs > 0 ? subtractCursorOverlapIso(sinceSub, overlapMs) : sinceSub;
        const catFilter = catFilterSince ? `&updated_at=gte.${encodeURIComponent(catFilterSince)}` : '';
        const subFilter = subFilterSince ? `&updated_at=gte.${encodeURIComponent(subFilterSince)}` : '';
        if (!consumeRequest(budget)) throw new Error(budget.stopReason || 'Request cap reached');
        let catResp = await doFetch(
          `${supabaseConfig.url}/rest/v1/categories?select=${encodeURIComponent(CATEGORY_COLUMNS)}${catFilter}&order=updated_at.asc,id.asc`,
          { headers }
        );
        if (!catResp.ok && catResp.status === 400) {
          if (!consumeRequest(budget)) throw new Error(budget.stopReason || 'Request cap reached');
          catResp = await doFetch(
            `${supabaseConfig.url}/rest/v1/categories?select=${encodeURIComponent(CATEGORY_COLUMNS_FALLBACK)}${catFilter}`,
            { headers }
          );
        }
        if (!catResp.ok) throw new Error(`Categories fetch failed (HTTP ${catResp.status})`);
        const cats = (await catResp.json().catch(() => null)) as Array<Record<string, any>> | null;
        if (!Array.isArray(cats)) throw new Error('Categories response was not an array');

        let subs: Array<Record<string, any>> = [];
        let subsOk = false;
        if (consumeRequest(budget)) {
          let subResp = await doFetch(
            `${supabaseConfig.url}/rest/v1/subcategories?select=${encodeURIComponent(SUBCATEGORY_COLUMNS)}${subFilter}&order=updated_at.asc,sub_id.asc`,
            { headers }
          );
          if (!subResp.ok && subResp.status === 400 && consumeRequest(budget)) {
            subResp = await doFetch(
              `${supabaseConfig.url}/rest/v1/subcategories?select=${encodeURIComponent(SUBCATEGORY_COLUMNS_FALLBACK)}${subFilter}`,
              { headers }
            );
          }
          if (subResp.ok) {
            const parsedSubs = await subResp.json().catch(() => null);
            if (Array.isArray(parsedSubs)) {
              subs = parsedSubs;
              subsOk = true;
            } else {
              const msg = 'Subcategories response was not an array';
              warnings.push(msg);
              errors.push(`subcategories: ${msg}`);
            }
          } else if (subResp.status === 404) {
            subsOk = true;
          } else {
            const msg = `Subcategories fetch returned HTTP ${subResp.status}`;
            warnings.push(msg);
            errors.push(`subcategories: ${msg}`);
          }
        } else {
          errors.push(`subcategories: ${budget.stopReason || 'Request cap reached'}`);
        }

        const combined = [
          ...cats.filter((c) => c?.id).map((c) => ({
            id: String(c.id),
            kind: 'category' as const,
            slug: c.slug ? String(c.slug) : null,
            main_id: null as string | null,
            sort_order: Number.isFinite(Number(c.sort_order)) ? Number(c.sort_order) : 0,
            is_active: c.is_active === false ? 0 : 1,
            updated_at: String(c.updated_at || nowIso),
            raw: c,
          })),
          ...subs.filter((s) => s?.sub_id ?? s?.id).map((s) => {
            const subId = String(s.sub_id ?? s.id);
            return {
              id: `sub:${subId}`,
              kind: 'subcategory' as const,
              slug: subId,
              main_id: s.main_id ? String(s.main_id) : null,
              sort_order: Number.isFinite(Number(s.sort_order)) ? Number(s.sort_order) : 0,
              is_active: s.is_active === false ? 0 : 1,
              updated_at: String(s.updated_at || nowIso),
              raw: s,
            };
          }),
        ];
        cStats.fetched = combined.length;

        if (combined.length > 0) {
          const ids = combined.map((r) => r.id);
          const existingMap = new Map<string, { payload: string; sort_order: number; is_active: number }>();
          for (let i = 0; i < ids.length; i += D1_LOOKUP_CHUNK_SIZE) {
            const chunk = ids.slice(i, i + D1_LOOKUP_CHUNK_SIZE);
            const ph = chunk.map((_, idx) => `?${idx + 1}`).join(', ');
            const res = await db
              .prepare(`SELECT id, payload, sort_order, is_active FROM categories WHERE id IN (${ph})`)
              .bind(...chunk)
              .all<{ id: string; payload: string; sort_order: number; is_active: number }>();
            budget.rowsRead += extractRowsRead(res, (res.results || []).length);
            for (const row of res.results || []) {
              existingMap.set(String(row.id), row);
            }
          }

          const stmts: D1PreparedStatementLike[] = [];
          let estWrites = 0;
          for (const item of combined) {
            const payload = JSON.stringify(item.raw);
            const prev = existingMap.get(item.id);
            if (!prev) {
              stmts.push(
                db
                  .prepare(
                    `INSERT INTO categories (id, kind, slug, main_id, sort_order, is_active, updated_at, payload)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
                     ON CONFLICT(id) DO UPDATE SET
                       kind = excluded.kind, slug = excluded.slug, main_id = excluded.main_id,
                       sort_order = excluded.sort_order, is_active = excluded.is_active,
                       updated_at = excluded.updated_at, payload = excluded.payload`
                  )
                  .bind(item.id, item.kind, item.slug, item.main_id, item.sort_order, item.is_active, item.updated_at, payload)
              );
              cStats.inserted += 1;
              estWrites += 3;
            } else {
              const prevObj = safeJsonParseObject(prev.payload);
              const changed =
                !prevObj ||
                computeCanonicalContentHash(prevObj) !== computeCanonicalContentHash(item.raw) ||
                Number(prev.sort_order) !== item.sort_order ||
                Number(prev.is_active) !== item.is_active;
              if (!changed) {
                cStats.skipped_unchanged += 1;
                continue;
              }
              stmts.push(
                db
                  .prepare(
                    `UPDATE categories SET kind=?1, slug=?2, main_id=?3, sort_order=?4, is_active=?5, updated_at=?6, payload=?7 WHERE id=?8`
                  )
                  .bind(item.kind, item.slug, item.main_id, item.sort_order, item.is_active, item.updated_at, payload, item.id)
              );
              cStats.updated += 1;
              estWrites += 3;
            }
          }

          if (stmts.length > 0 && canWriteData(budget, estWrites)) {
            const results = await db.batch(stmts);
            let w = 0;
            for (let i = 0; i < stmts.length; i++) w += extractRowsWritten(results?.[i], 2);
            budget.writtenThisRun += w;
            d1OtherRowsWritten += w;
            cStats.rows_written += w;
          }
        }
        cStats.rows_changed = cStats.inserted + cStats.updated + cStats.deleted;
        if (!budget.stopped && !budget.limitError) {
          const nextCatCursor = pickMaxIsoTimestamp(
            sinceCat,
            cats.map((c) => (typeof c?.updated_at === 'string' ? c.updated_at : null))
          );
          if (nextCatCursor && nextCatCursor !== sinceCat) {
            pendingMeta.push(['categories_cursor_ts', nextCatCursor]);
          }
          if (subsOk) {
            const nextSubCursor = pickMaxIsoTimestamp(
              sinceSub,
              subs.map((s) => (typeof s?.updated_at === 'string' ? s.updated_at : null))
            );
            if (nextSubCursor && nextSubCursor !== sinceSub) {
              pendingMeta.push(['subcategories_cursor_ts', nextSubCursor]);
            }
          }
        }
      } catch (err: any) {
        const msg = handleWriteError(err, 'Categories sync failed');
        cStats.error = msg;
        errors.push(`categories: ${msg}`);
      }
    }

    // -------------------------------------------------------------------------
    // 3. Banners (single video_settings row: home_slider_data)
    // -------------------------------------------------------------------------
    if (requestedScopes.has('banners') && !budget.stopped && !budget.limitError) {
      const bStats = emptyScopes.banners;
      try {
        const sinceBanner = meta.banners_last_successful_sync_at || null;
        const bannerFilterSince = overlapMs > 0 ? subtractCursorOverlapIso(sinceBanner, overlapMs) : sinceBanner;
        const filter = bannerFilterSince ? `&updated_at=gte.${encodeURIComponent(bannerFilterSince)}` : '';
        if (!consumeRequest(budget)) throw new Error(budget.stopReason || 'Request cap reached');
        const resp = await doFetch(
          `${supabaseConfig.url}/rest/v1/video_settings?select=id,premium_group_url,updated_at&id=eq.home_slider_data${filter}&limit=1`,
          { headers }
        );
        if (!resp.ok) throw new Error(`Banners fetch failed (HTTP ${resp.status})`);
        const rows = (await resp.json().catch(() => null)) as Array<{
          premium_group_url?: unknown;
          updated_at?: string;
        }> | null;
        if (!Array.isArray(rows)) throw new Error('Banners response was not an array');

        if (rows.length > 0) {
          let parsed: unknown = rows[0].premium_group_url;
          if (typeof parsed === 'string' && parsed.trim()) parsed = JSON.parse(parsed);
          const list = Array.isArray(parsed)
            ? parsed
            : parsed && typeof parsed === 'object'
              ? ((parsed as Record<string, unknown>).sliders ||
                  (parsed as Record<string, unknown>).banners ||
                  (parsed as Record<string, unknown>).items ||
                  [])
              : [];
          const arr = Array.isArray(list) ? list.filter((x) => x && typeof x === 'object') : [];
          bStats.fetched = arr.length;

          const existingRes = await db
            .prepare(`SELECT id, order_index, is_active, payload FROM banners`)
            .all<{ id: string; order_index: number; is_active: number; payload: string }>();
          budget.rowsRead += extractRowsRead(existingRes, (existingRes.results || []).length);
          const existingMap = new Map<string, { order_index: number; is_active: number; payload: string }>();
          for (const r of existingRes.results || []) existingMap.set(String(r.id), r);

          const stmts: D1PreparedStatementLike[] = [];
          const keepIds = new Set<string>();
          for (let i = 0; i < arr.length; i++) {
            const b = arr[i] as Record<string, any>;
            const id = String(b.id || `slide-${i}`);
            keepIds.add(id);
            const orderIndex = Number.isFinite(Number(b.order_index)) ? Number(b.order_index) : i + 1;
            const isActive = b.is_active === false ? 0 : 1;
            const updatedAt = String(b.updated_at || rows[0].updated_at || nowIso);
            const payload = JSON.stringify({ ...b, id, order_index: orderIndex, is_active: isActive !== 0 });
            const prev = existingMap.get(id);
            if (!prev) {
              stmts.push(
                db
                  .prepare(
                    `INSERT INTO banners (id, order_index, is_active, updated_at, payload) VALUES (?1, ?2, ?3, ?4, ?5)`
                  )
                  .bind(id, orderIndex, isActive, updatedAt, payload)
              );
              bStats.inserted += 1;
            } else {
              const prevHash = computeCanonicalContentHash(safeJsonParseObject(prev.payload) || {});
              const nextHash = computeCanonicalContentHash(safeJsonParseObject(payload) || {});
              if (
                prevHash === nextHash &&
                Number(prev.order_index) === orderIndex &&
                Number(prev.is_active) === isActive
              ) {
                bStats.skipped_unchanged += 1;
                continue;
              }
              stmts.push(
                db
                  .prepare(`UPDATE banners SET order_index=?1, is_active=?2, updated_at=?3, payload=?4 WHERE id=?5`)
                  .bind(orderIndex, isActive, updatedAt, payload, id)
              );
              bStats.updated += 1;
            }
          }
          for (const oldId of existingMap.keys()) {
            if (!keepIds.has(oldId)) {
              stmts.push(db.prepare(`DELETE FROM banners WHERE id = ?1`).bind(oldId));
              bStats.deleted += 1;
            }
          }
          if (stmts.length > 0 && canWriteData(budget, stmts.length)) {
            const results = await db.batch(stmts);
            let w = 0;
            for (let i = 0; i < stmts.length; i++) w += extractRowsWritten(results?.[i], 1);
            budget.writtenThisRun += w;
            d1OtherRowsWritten += w;
            bStats.rows_written += w;
          }
          const bannerRowUpdatedAt = typeof rows[0]?.updated_at === 'string' ? rows[0].updated_at : null;
          bStats.rows_changed = bStats.inserted + bStats.updated + bStats.deleted;
          if (!budget.stopped && !budget.limitError && bannerRowUpdatedAt) {
            const nextBannerCursor = pickMaxIsoTimestamp(sinceBanner, [bannerRowUpdatedAt]);
            if (nextBannerCursor && nextBannerCursor !== sinceBanner) {
              pendingMeta.push(['banners_last_successful_sync_at', nextBannerCursor]);
            }
          }
        } else {
          bStats.rows_changed = 0;
        }
      } catch (err: any) {
        const msg = handleWriteError(err, 'Banners sync failed');
        bStats.error = msg;
        errors.push(`banners: ${msg}`);
      }
    }

    // -------------------------------------------------------------------------
    // 4. Public Settings + cache_versions
    // -------------------------------------------------------------------------
    if (requestedScopes.has('settings') && !budget.stopped && !budget.limitError) {
      const sStats = emptyScopes.settings;
      try {
        const sinceSettingsVs = meta.public_settings_vs_cursor_ts || meta.public_settings_last_successful_sync_at || null;
        const sinceSettingsCv = meta.public_settings_cv_cursor_ts || meta.public_settings_last_successful_sync_at || null;
        const vsFilterSince = overlapMs > 0 ? subtractCursorOverlapIso(sinceSettingsVs, overlapMs) : sinceSettingsVs;
        const cvFilterSince = overlapMs > 0 ? subtractCursorOverlapIso(sinceSettingsCv, overlapMs) : sinceSettingsCv;
        const vsFilter = vsFilterSince ? `&updated_at=gte.${encodeURIComponent(vsFilterSince)}` : '';
        const cvFilter = cvFilterSince ? `&updated_at=gte.${encodeURIComponent(cvFilterSince)}` : '';
        const inIds = PUBLIC_VIDEO_SETTING_IDS.map((id) => `"${id}"`).join(',');

        if (!consumeRequest(budget)) throw new Error(budget.stopReason || 'Request cap reached');
        const vsResp = await doFetch(
          `${supabaseConfig.url}/rest/v1/video_settings?select=id,youtube_url,premium_group_url,premium_price,updated_at&id=in.(${encodeURIComponent(inIds)})${vsFilter}`,
          { headers }
        );
        if (!vsResp.ok) throw new Error(`Public settings fetch failed (HTTP ${vsResp.status})`);
        const vsRows = (await vsResp.json().catch(() => null)) as Array<Record<string, any>> | null;
        if (!Array.isArray(vsRows)) throw new Error('Public settings response was not an array');

        let cvRows: Array<{ key?: string; version?: number; updated_at?: string }> = [];
        let cvOk = false;
        if (consumeRequest(budget)) {
          const cvResp = await doFetch(
            `${supabaseConfig.url}/rest/v1/cache_versions?select=key,version,updated_at${cvFilter}`,
            { headers }
          );
          if (cvResp.ok) {
            const parsed = await cvResp.json().catch(() => null);
            if (Array.isArray(parsed)) {
              cvRows = parsed;
              cvOk = true;
            } else {
              const msg = 'cache_versions response was not an array';
              warnings.push(msg);
              errors.push(`settings_cache_versions: ${msg}`);
            }
          } else if (cvResp.status === 404) {
            cvOk = true;
          } else {
            const msg = `cache_versions fetch returned HTTP ${cvResp.status}`;
            warnings.push(msg);
            errors.push(`settings_cache_versions: ${msg}`);
          }
        } else {
          errors.push(`settings_cache_versions: ${budget.stopReason || 'Request cap reached'}`);
        }

        const entries: Array<[string, Record<string, any>]> = [];
        for (const r of vsRows) {
          if (!r?.id) continue;
          entries.push([
            `vs:${String(r.id)}`,
            {
              id: String(r.id),
              youtube_url: r.youtube_url || '',
              premium_group_url: r.premium_group_url || '',
              premium_price: Number(r.premium_price) || 0,
              updated_at: r.updated_at || '',
            },
          ]);
        }
        sStats.fetched = entries.length + (cvRows.length > 0 ? 1 : 0);

        if (entries.length > 0 || cvRows.length > 0) {
          const targetKeys = entries.map(([k]) => k);
          if (cvRows.length > 0) targetKeys.push('cache_versions');
          const ph = targetKeys.map((_, idx) => `?${idx + 1}`).join(', ');
          const exRes = await db
            .prepare(`SELECT key, payload FROM public_settings WHERE key IN (${ph})`)
            .bind(...targetKeys)
            .all<{ key: string; payload: string }>();
          budget.rowsRead += extractRowsRead(exRes, (exRes.results || []).length);
          const existingMap = new Map<string, string>();
          for (const r of exRes.results || []) existingMap.set(String(r.key), String(r.payload));

          if (cvRows.length > 0) {
            const merged = safeJsonParseObject(existingMap.get('cache_versions')) || {};
            for (const vr of cvRows) {
              if (vr?.key) merged[String(vr.key)] = Number(vr.version) || 0;
            }
            entries.push(['cache_versions', merged]);
          }

          const stmts: D1PreparedStatementLike[] = [];
          for (const [k, obj] of entries) {
            const payload = JSON.stringify(obj);
            const prevPayload = existingMap.get(k);
            if (!prevPayload) {
              stmts.push(
                db
                  .prepare(
                    `INSERT INTO public_settings (key, payload, updated_at) VALUES (?1, ?2, ?3)
                     ON CONFLICT(key) DO UPDATE SET payload=excluded.payload, updated_at=excluded.updated_at`
                  )
                  .bind(k, payload, nowIso)
              );
              sStats.inserted += 1;
            } else {
              const prevHash = computeCanonicalContentHash(safeJsonParseObject(prevPayload) || {});
              const nextHash = computeCanonicalContentHash(obj);
              if (prevHash === nextHash) {
                sStats.skipped_unchanged += 1;
                continue;
              }
              stmts.push(
                db
                  .prepare(`UPDATE public_settings SET payload=?1, updated_at=?2 WHERE key=?3`)
                  .bind(payload, nowIso, k)
              );
              sStats.updated += 1;
            }
          }
          if (stmts.length > 0 && canWriteData(budget, stmts.length)) {
            const results = await db.batch(stmts);
            let w = 0;
            for (let i = 0; i < stmts.length; i++) w += extractRowsWritten(results?.[i], 1);
            budget.writtenThisRun += w;
            d1OtherRowsWritten += w;
            sStats.rows_written += w;
          }
        }
        sStats.rows_changed = sStats.inserted + sStats.updated;
        if (!budget.stopped && !budget.limitError) {
          const nextVsCursor = pickMaxIsoTimestamp(
            sinceSettingsVs,
            vsRows.map((r) => (typeof r?.updated_at === 'string' ? r.updated_at : null))
          );
          if (nextVsCursor && nextVsCursor !== sinceSettingsVs) {
            pendingMeta.push(['public_settings_vs_cursor_ts', nextVsCursor]);
          }
          if (cvOk) {
            const nextCvCursor = pickMaxIsoTimestamp(
              sinceSettingsCv,
              cvRows.map((r) => (typeof r?.updated_at === 'string' ? r.updated_at : null))
            );
            if (nextCvCursor && nextCvCursor !== sinceSettingsCv) {
              pendingMeta.push(['public_settings_cv_cursor_ts', nextCvCursor]);
            }
          }
        }
      } catch (err: any) {
        const msg = handleWriteError(err, 'Public settings sync failed');
        sStats.error = msg;
        errors.push(`settings: ${msg}`);
      }
    }

    // -------------------------------------------------------------------------
    // 5. Products — STRICT Keyset Pagination on (updated_at, id), NO 20k limit
    // -------------------------------------------------------------------------
    if (requestedScopes.has('products') && !budget.stopped && !budget.limitError) {
      const pStats = emptyScopes.products;
      try {
        // One-time bootstrap of checkpoint from legacy products_last_successful_sync_at if present
        if (!options?.missingOnly && !prodCheckpoint.updated_at && meta.products_last_successful_sync_at) {
          prodCheckpoint.updated_at = meta.products_last_successful_sync_at;
          prodCheckpoint.id = null;
        }

        // In explicit missingOnly backfill mode, start from the beginning without mutating the incremental cursor
        const runProdCursor: ManualSyncCheckpoint = options?.missingOnly
          ? { updated_at: null, id: null, has_more: false }
          : { ...prodCheckpoint };

        // On a fresh incremental run from a completed cursor, recheck a safe overlap window
        // so late updates sharing a timestamp with a lower ID are never permanently missed.
        let useProdOverlapOnFirstPage = Boolean(
          !options?.missingOnly && !prodCheckpoint.has_more && prodCheckpoint.updated_at && overlapMs > 0
        );
        const origProdTs = prodCheckpoint.updated_at;
        const origProdId = prodCheckpoint.id;

        let pagesThisRun = 0;
        while (!budget.stopped && !budget.limitError) {
          if (!consumeRequest(budget)) {
            if (!options?.missingOnly) prodCheckpoint.has_more = true;
            else runProdCursor.has_more = true;
            break;
          }

          // Renew distributed lock lease periodically between pages
          if (pagesThisRun > 0 && pagesThisRun % 3 === 0) {
            const renew = await renewDistributedSyncLock(db, ownerId, Date.now(), leaseMs);
            budget.writtenThisRun += renew.rowsWritten;
            d1MetaRowsWritten += renew.rowsWritten;
            if (!renew.renewed) {
              throw new Error('Distributed sync lock lease was lost; aborting safely to prevent concurrent writes');
            }
          }

          const orFilter = useProdOverlapOnFirstPage
            ? `&updated_at=gte.${encodeURIComponent(subtractCursorOverlapIso(origProdTs, overlapMs) || origProdTs!)}`
            : buildKeysetOrFilter(
                'updated_at',
                'id',
                runProdCursor.updated_at,
                runProdCursor.id
              );
          useProdOverlapOnFirstPage = false;
          const buildProdUrl = (cols: string) =>
            `${supabaseConfig.url}/rest/v1/products` +
            `?select=${encodeURIComponent(cols)}` +
            `${orFilter}` +
            `&order=updated_at.asc,id.asc` +
            `&limit=${productPageSize}`;

          let resp = await doFetch(buildProdUrl(MANUAL_SYNC_PRODUCT_COLUMNS), { headers });
          if (!resp.ok && resp.status === 400 && MANUAL_SYNC_PRODUCT_COLUMNS.includes('post_group_key')) {
            const errText = await resp.clone().text().catch(() => '');
            if (errText.includes('post_group_key')) {
              const fallbackCols = MANUAL_SYNC_PRODUCT_COLUMNS.split(',')
                .map((c) => c.trim())
                .filter((c) => c && c !== 'post_group_key')
                .join(', ');
              resp = await doFetch(buildProdUrl(fallbackCols), { headers });
            }
          }
          if (!resp.ok) {
            throw new Error(`Supabase products keyset fetch failed (HTTP ${resp.status})`);
          }
          const batch = (await resp.json().catch(() => null)) as Array<Record<string, any>> | null;
          if (!Array.isArray(batch)) {
            throw new Error('Supabase products response was not an array');
          }
          if (batch.length === 0) {
            prodCheckpoint.has_more = false;
            break;
          }

          pagesThisRun += 1;
          pStats.fetched += batch.length;

          // Ensure deterministic (updated_at, id) ascending order before chunked writes
          const validRows = batch.filter((r) => r && r.id);
          validRows.sort((a, b) =>
            compareKeysetOrder(
              String(a.updated_at || a.created_at || ''),
              String(a.id),
              String(b.updated_at || b.created_at || ''),
              String(b.id)
            )
          );

          // Load existing D1 rows for this page by PK IN (...)
          const pageIds = Array.from(new Set(validRows.map((r) => String(r.id))));
          const existingLoaded = await fetchExistingProductsByIds(db, pageIds);
          budget.rowsRead += existingLoaded.rowsRead;

          // Process strictly in ordered chunks so checkpoint NEVER passes an unprocessed or failed row
          let pageCompleted = true;
          for (let i = 0; i < validRows.length; i += D1_WRITE_CHUNK_ROWS) {
            const chunk = validRows.slice(i, i + D1_WRITE_CHUNK_ROWS);
            const stmts: D1PreparedStatementLike[] = [];
            const chunkWriteIds: string[] = [];
            let estWrites = 0;
            let chunkInserted = 0;
            let chunkUpdated = 0;
            let chunkSkipped = 0;

            for (const row of chunk) {
              const id = String(row.id);
              attemptedProductCount += 1;
              recordBoundedId(attemptedProductIdsSet, id);
              const existing = existingLoaded.map.get(id);
              // Explicit missing-only backfill never overwrites existing D1 rows
              if (options?.missingOnly && existing) {
                chunkSkipped += 1;
                continue;
              }
              const op = buildProductWriteOp(db, row, existing, nowIso);
              if (op.kind === 'skip') {
                chunkSkipped += 1;
              } else if (op.stmt) {
                stmts.push(op.stmt);
                chunkWriteIds.push(id);
                estWrites += op.estimatedWrites;
                if (op.kind === 'insert') chunkInserted += 1;
                else chunkUpdated += 1;
                // Update local map in case a duplicate ID somehow appears later in same batch
                existingLoaded.map.set(id, {
                  id,
                  slug: row.slug ? String(row.slug) : null,
                  code_lower: extractNormalizedCodeLower(row.code),
                  category_id: row.category_id ? String(row.category_id) : null,
                  is_active: row.is_active === false ? 0 : 1,
                  sort_order: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : 0,
                  updated_at: String(row.updated_at || row.created_at || nowIso),
                  payload: JSON.stringify(stripInternalCostOnly(row)),
                });
              }
            }

            if (stmts.length > 0) {
              if (!canWriteData(budget, estWrites)) {
                pageCompleted = false;
                runProdCursor.has_more = true;
                if (!options?.missingOnly) prodCheckpoint.has_more = true;
                break;
              }
              if (options?.testHooks?.beforeChunkWrite) {
                await options.testHooks.beforeChunkWrite({
                  scope: 'products',
                  chunkIndex: pagesThisRun * 1000 + Math.floor(i / D1_WRITE_CHUNK_ROWS),
                });
              }
              try {
                const results = await db.batch(stmts);
                let chunkWritten = 0;
                for (let j = 0; j < stmts.length; j++) {
                  chunkWritten += extractRowsWritten(results?.[j], 2);
                }
                budget.writtenThisRun += chunkWritten;
                d1ProductRowsWritten += chunkWritten;
                pStats.rows_written += chunkWritten;
                for (const cid of chunkWriteIds) {
                  recordBoundedId(changedProductIdsSet, cid);
                }
              } catch (batchErr) {
                for (const cid of chunkWriteIds) {
                  recordBoundedId(failedIdsSet, cid);
                }
                throw batchErr;
              }
            }

            pStats.inserted += chunkInserted;
            pStats.updated += chunkUpdated;
            pStats.skipped_unchanged += chunkSkipped;

            // Advance checkpoint ONLY after this ordered chunk committed cleanly
            const lastRow = chunk[chunk.length - 1];
            const lastTs = String(lastRow.updated_at || lastRow.created_at || '');
            const lastId = String(lastRow.id);
            if (lastTs) {
              runProdCursor.updated_at = lastTs;
              runProdCursor.id = lastId;
              if (!options?.missingOnly) {
                if (
                  !origProdTs ||
                  !origProdId ||
                  compareKeysetOrder(lastTs, lastId, prodCheckpoint.updated_at || origProdTs, prodCheckpoint.id || origProdId) >= 0
                ) {
                  prodCheckpoint.updated_at = lastTs;
                  prodCheckpoint.id = lastId;
                }
              }
            }
          }

          if (!pageCompleted || budget.stopped || budget.limitError) {
            runProdCursor.has_more = true;
            if (!options?.missingOnly) prodCheckpoint.has_more = true;
            break;
          }

          if (batch.length < productPageSize) {
            runProdCursor.has_more = false;
            if (!options?.missingOnly) prodCheckpoint.has_more = false;
            break;
          }

          // Full page received: more rows may exist
          runProdCursor.has_more = true;
          if (!options?.missingOnly) prodCheckpoint.has_more = true;
        }

        pStats.rows_changed = pStats.inserted + pStats.updated + pStats.deleted;
        if (!options?.missingOnly && !budget.stopped && !budget.limitError && !prodCheckpoint.has_more) {
          pendingMeta.push(['products_last_successful_sync_at', nowIso]);
        }
      } catch (err: any) {
        const msg = handleWriteError(err, 'Products sync failed');
        pStats.error = msg;
        errors.push(`products: ${msg}`);
        if (!options?.missingOnly) prodCheckpoint.has_more = true;
      }
    }

    const totalInserted =
      emptyScopes.tombstones.inserted +
      emptyScopes.categories.inserted +
      emptyScopes.banners.inserted +
      emptyScopes.settings.inserted +
      emptyScopes.products.inserted;
    const totalUpdated =
      emptyScopes.tombstones.updated +
      emptyScopes.categories.updated +
      emptyScopes.banners.updated +
      emptyScopes.settings.updated +
      emptyScopes.products.updated;
    const totalDeleted =
      emptyScopes.tombstones.deleted +
      emptyScopes.categories.deleted +
      emptyScopes.banners.deleted +
      emptyScopes.settings.deleted +
      emptyScopes.products.deleted;
    const totalSkipped =
      emptyScopes.categories.skipped_unchanged +
      emptyScopes.banners.skipped_unchanged +
      emptyScopes.settings.skipped_unchanged +
      emptyScopes.products.skipped_unchanged;
    const totalChanged = totalInserted + totalUpdated + totalDeleted;

    const hasMore = Boolean(prodCheckpoint.has_more || tombCheckpoint.has_more);
    const hasErrors = errors.length > 0;
    const allOk = !hasErrors && !budget.stopped && !budget.limitError && !hasMore;

    let snapshotPublished = false;
    let snapshotVersion: string | null = meta.snapshot_version || null;
    let snapshotHash: string | null = meta.snapshot_hash || null;
    let kvWrites = 0;
    let kvDeletedKeys = 0;

    const needsCategoryCountsRepair =
      !meta.category_counts || meta.category_counts_version !== CATEGORY_COUNTS_SCHEMA_VERSION;
    const catChanged = emptyScopes.categories.rows_changed > 0;
    const prodChanged =
      emptyScopes.products.rows_changed > 0 || emptyScopes.tombstones.rows_changed > 0;
    const bannerChanged = emptyScopes.banners.rows_changed > 0;

    // Refresh cached D1 counts (including per-category counts!) BEFORE snapshot publish
    // so /api/catalog/categories never serves stale 0 counts that hide new categories/subcategories.
    if (allOk && (totalChanged > 0 || !meta.products_count || needsCategoryCountsRepair)) {
      try {
        const [pCnt, pActCnt, cCnt, subCnt, bCnt, catCountRows] = await Promise.all([
          db.prepare(`SELECT COUNT(*) AS cnt FROM products`).first<{ cnt: number }>(),
          db
            .prepare(
              `SELECT COUNT(*) AS cnt FROM products WHERE is_active = 1 AND (slug IS NULL OR slug != 'freelance_service')`
            )
            .first<{ cnt: number }>(),
          db.prepare(`SELECT COUNT(*) AS cnt FROM categories WHERE kind = 'category'`).first<{ cnt: number }>(),
          db.prepare(`SELECT COUNT(*) AS cnt FROM categories WHERE kind = 'subcategory'`).first<{ cnt: number }>(),
          db.prepare(`SELECT COUNT(*) AS cnt FROM banners`).first<{ cnt: number }>(),
          db
            .prepare(
              `SELECT category_id, COUNT(*) AS product_count FROM products WHERE is_active = 1 AND (slug IS NULL OR slug != 'freelance_service') GROUP BY category_id`
            )
            .all<{ category_id: string | null; product_count: number | string }>(),
        ]);
        const freshCategoryCounts = (catCountRows.results || []).map((row) => ({
          category_id: row?.category_id ?? null,
          product_count: Number(row?.product_count) || 0,
        }));
        pendingMeta.push(
          ['products_count', String(Number(pCnt?.cnt || 0))],
          ['products_active_count', String(Number(pActCnt?.cnt || 0))],
          ['categories_count', String(Number(cCnt?.cnt || 0))],
          ['subcategories_count', String(Number(subCnt?.cnt || 0))],
          ['banners_count', String(Number(bCnt?.cnt || 0))],
          ['category_counts', JSON.stringify(freshCategoryCounts)],
          ['category_counts_version', CATEGORY_COUNTS_SCHEMA_VERSION]
        );
      } catch {
        // Non-blocking count refresh
      }
    }

    let kvPublishFailed = false;
    // Publish verified KV generation BEFORE bumping cache_versions so clients never cache-bust into failed/stale state
    if (allOk && env.CATALOG_SNAPSHOT_KV) {
      const needsPublish = totalChanged > 0 || !meta.snapshot_version || needsCategoryCountsRepair;
      if (needsPublish) {
        try {
          const built = await buildSnapshotFromD1(db, supabaseConfig, nowMs);
          budget.rowsRead += built.rowsRead;
          const pub = await publishVerifiedKvGeneration(env, built.snapshot, {
            ctx: options?.ctx,
            chunkSizeBytes: options?.testHooks?.chunkSizeBytes,
            beforeVerifyChunk: options?.testHooks?.beforeKvChunkVerify,
          });
          snapshotPublished = pub.published;
          snapshotVersion = pub.version;
          snapshotHash = pub.hash;
          kvWrites = pub.kvWrites;
          kvDeletedKeys = pub.kvDeletedKeys;
          if (pub.published) {
            pendingMeta.push(
              ['snapshot_version', pub.version],
              ['snapshot_hash', pub.hash],
              ['snapshot_generated_at', built.snapshot.generated_at]
            );
          }
        } catch (kvErr: any) {
          kvPublishFailed = true;
          const msg = String(kvErr?.message || 'KV snapshot publish failed').slice(0, 220);
          errors.push(`kv_snapshot: ${msg}`);
        }
      }
    }

    // Bump D1 cache_versions ONCE after sync + verified KV publish succeed
    let finalCacheVersions: Record<string, number> | undefined;
    let finalCacheVersion: number | null = null;
    try {
      const cvRow = await db
        .prepare(`SELECT payload FROM public_settings WHERE key = 'cache_versions'`)
        .first<{ payload: string }>();
      const mergedVersions: Record<string, number> = {};
      const parsedCv = cvRow?.payload ? safeJsonParseObject(cvRow.payload) : null;
      if (parsedCv) {
        for (const [k, v] of Object.entries(parsedCv)) {
          const num = Number(v);
          if (Number.isFinite(num)) mergedVersions[k] = num;
        }
      }
      if (allOk && !kvPublishFailed && (catChanged || prodChanged || bannerChanged || needsCategoryCountsRepair)) {
        const bumpKey = (k: string) => {
          mergedVersions[k] = Math.max(1, Number(mergedVersions[k] || 1)) + 1;
        };
        if (catChanged || prodChanged || needsCategoryCountsRepair) bumpKey('categories');
        if (prodChanged) bumpKey('products');
        if (bannerChanged) bumpKey('banners');
        if (canWriteData(budget, 1)) {
          const cvRes = await db
            .prepare(
              `INSERT INTO public_settings (key, payload, updated_at) VALUES ('cache_versions', ?1, ?2)
               ON CONFLICT(key) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`
            )
            .bind(JSON.stringify(mergedVersions), nowIso)
            .run();
          const cvWritten = extractRowsWritten(cvRes, 1);
          budget.writtenThisRun += cvWritten;
          d1MetaRowsWritten += cvWritten;
        }
      }
      if (Object.keys(mergedVersions).length > 0) {
        finalCacheVersions = mergedVersions;
        const prodVer = Number(mergedVersions.products || 0);
        const maxVer = Math.max(...Object.values(mergedVersions).map((v) => Number(v) || 0), 0);
        finalCacheVersion = prodVer > 0 ? prodVer : maxVer > 0 ? maxVer : null;
      }
    } catch (cvErr: any) {
      errors.push(`cache_versions: ${String(cvErr?.message || 'Cache version update failed').slice(0, 160)}`);
    }

    // Reserve write accounting for meta upsert + lock release
    let metaWriteFailed = false;
    let metaWriteErrorMsg = '';
    const releaseWritesEstimate = 1;
    const preMetaEntriesCount = pendingMeta.filter(([k, v]) => meta[k] !== v).length + 12;
    const preEstimatedMetaTotal = d1MetaRowsWritten + preMetaEntriesCount + releaseWritesEstimate;
    const preStatus: ManualCatalogSyncResult['sync_status'] = budget.limitError
      ? 'blocked'
      : !kvPublishFailed && errors.length === 0 && !budget.stopped && !hasMore
        ? 'ok'
        : !kvPublishFailed && errors.length === 0 && totalChanged > 0 && (hasMore || budget.stopped)
          ? 'partial'
          : !kvPublishFailed && errors.length === 0 && (hasMore || budget.stopped)
            ? 'partial'
            : 'error';
    const preErrors = [...errors, budget.stopReason || ''].filter(Boolean);
    const preCombinedError = preErrors.join(' | ').slice(0, 400);

    pendingMeta.push(
      ['products_cursor_updated_at', prodCheckpoint.updated_at || ''],
      ['products_cursor_id', prodCheckpoint.id || ''],
      ['products_cursor_has_more', prodCheckpoint.has_more ? 'true' : 'false'],
      ['tombstones_cursor_deleted_at', tombCheckpoint.deleted_at || ''],
      ['tombstones_cursor_id', tombCheckpoint.id || ''],
      ['tombstones_cursor_has_more', tombCheckpoint.has_more ? 'true' : 'false'],
      ['sync_status', preStatus],
      ['last_error', preCombinedError],
      ['last_sync_at', nowIso],
      [
        'last_sync_summary',
        JSON.stringify({
          at: nowIso,
          status: preStatus,
          rows_read: budget.rowsRead,
          rows_changed: totalChanged,
          inserted: totalInserted,
          updated: totalUpdated,
          deleted: totalDeleted,
          rows_written: budget.writtenThisRun,
          attempted_count: attemptedProductCount,
          d1_product_rows_written: d1ProductRowsWritten,
          d1_other_rows_written: d1OtherRowsWritten,
          d1_meta_rows_written: preEstimatedMetaTotal,
          failed_count: failedIdsSet.size,
          cache_version: finalCacheVersion,
          skipped_unchanged: totalSkipped,
          requests_made: budget.requestsMade,
          snapshot_published: snapshotPublished,
          snapshot_version: snapshotVersion,
        }),
      ]
    );

    if (budget.limitError) {
      pendingMeta.push(
        ['d1_write_limit_blocked_date', budget.dateUtc],
        ['d1_write_limit_reset_at', budget.resetAtUtc],
        ['d1_write_limit_error', preCombinedError || 'D1 write limit reached']
      );
    }

    const beforeMetaWritten = budget.writtenThisRun;
    try {
      const metaEntriesCount = pendingMeta.filter(([k, v]) => meta[k] !== v).length;
      const estimatedTotalAfterMeta =
        budget.initialWrittenToday + budget.writtenThisRun + metaEntriesCount + releaseWritesEstimate;
      pendingMeta.push(
        ['d1_write_guard_date', budget.dateUtc],
        ['d1_rows_written_today', String(estimatedTotalAfterMeta)]
      );
      await upsertMetaEntries(db, meta, pendingMeta, nowIso, budget);
    } catch (metaErr: any) {
      metaWriteFailed = true;
      metaWriteErrorMsg = String(metaErr?.message || 'sync_meta write failed').slice(0, 200);
      errors.push(`sync_meta: ${metaWriteErrorMsg}`);
      if (isD1WriteLimitError(metaErr)) {
        tripWriteLimitBreaker(metaWriteErrorMsg, nowMs);
        budget.limitError = true;
      }
    }
    d1MetaRowsWritten += Math.max(0, budget.writtenThisRun - beforeMetaWritten);

    const finalErrors = [...errors, budget.stopReason || ''].filter(Boolean);
    const combinedError = finalErrors.join(' | ').slice(0, 400);
    const finalStatus: ManualCatalogSyncResult['sync_status'] = budget.limitError
      ? 'blocked'
      : kvPublishFailed || metaWriteFailed
        ? 'error'
        : errors.length === 0 && !budget.stopped && !hasMore
          ? 'ok'
          : 'partial';

    const dailyGuard = buildDailyGuard(meta, 0, nowMs);
    // Reflect exact writtenThisRun if meta update succeeded
    const actualWrittenToday = Math.max(
      dailyGuard.rows_written_today,
      budget.initialWrittenToday + budget.writtenThisRun
    );
    const finalDailyGuard: ManualSyncDailyGuard = {
      ...dailyGuard,
      rows_written_today: actualWrittenToday,
      remaining: Math.max(0, D1_DAILY_WRITE_GUARD_LIMIT - actualWrittenToday),
      blocked: dailyGuard.blocked || budget.limitError,
    };

    return {
      success: finalStatus === 'ok',
      sync_status: finalStatus,
      mode: options?.missingOnly ? 'backfill_missing' : 'incremental',
      has_more: hasMore,
      rows_read: budget.rowsRead,
      rows_changed: totalChanged,
      rows_written: budget.writtenThisRun,
      attempted_count: attemptedProductCount,
      attempted_ids: Array.from(attemptedProductIdsSet),
      changed_product_ids: Array.from(changedProductIdsSet),
      failed_ids: Array.from(failedIdsSet),
      d1_product_rows_written: d1ProductRowsWritten,
      d1_other_rows_written: d1OtherRowsWritten,
      d1_meta_rows_written: d1MetaRowsWritten,
      cache_version: finalCacheVersion,
      ...(finalCacheVersions ? { cache_versions: finalCacheVersions } : {}),
      inserted: totalInserted,
      updated: totalUpdated,
      deleted: totalDeleted,
      skipped_unchanged: totalSkipped,
      requests_made: budget.requestsMade,
      checkpoint: prodCheckpoint,
      tombstone_checkpoint: tombCheckpoint,
      daily_guard: finalDailyGuard,
      snapshot_published: snapshotPublished,
      snapshot_version: snapshotVersion,
      snapshot_hash: snapshotHash,
      kv_writes: kvWrites,
      kv_deleted_keys: kvDeletedKeys,
      scopes: emptyScopes,
      last_sync_at: nowIso,
      warnings,
      ...(combinedError ? { error: combinedError } : {}),
    };
  } finally {
    await releaseDistributedSyncLock(db, ownerId);
  }
}

/**
 * Strictly read-only admin status reader for `/api/admin/catalog/sync` (GET).
 * Zero Supabase calls, zero D1 writes.
 */
export async function getManualCatalogSyncStatus(
  env: ManualSyncEnv,
  nowMs = Date.now()
): Promise<ManualSyncStatusResponse> {
  const autoSyncEnabled =
    String(env?.CATALOG_AUTO_SYNC_ENABLED ?? 'false').trim().toLowerCase() === 'true' ||
    String(env?.CATALOG_AUTO_SYNC_ENABLED ?? 'false').trim() === '1';
  const manualSyncEnabled = isCatalogManualSyncEnabled(env);

  const empty: ManualSyncStatusResponse = {
    manual_sync_enabled: manualSyncEnabled,
    auto_sync_enabled: autoSyncEnabled,
    last_sync_at: null,
    last_sync_status: 'idle',
    last_error: null,
    last_run: {
      rows_read: 0,
      rows_changed: 0,
      inserted: 0,
      updated: 0,
      deleted: 0,
      rows_written: 0,
      skipped_unchanged: 0,
      requests_made: 0,
      snapshot_published: false,
      snapshot_version: null,
    },
    checkpoint: { updated_at: null, id: null, has_more: false },
    tombstone_checkpoint: { deleted_at: null, id: null, has_more: false },
    daily_guard: buildDailyGuard({}, 0, nowMs),
    lock: { active: false, expires_at_ms: null },
    counts: {
      products: 0,
      active_products: 0,
      categories: 0,
      subcategories: 0,
      banners: 0,
      public_settings: 0,
    },
  };

  if (!env.CATALOG_DB) return empty;

  try {
    const { map: meta } = await readSyncMeta(env.CATALOG_DB);
    let lockActive = false;
    let lockExpiresAtMs: number | null = null;
    try {
      const lockRow = await env.CATALOG_DB.prepare(
        `SELECT expires_at_ms FROM sync_locks WHERE lock_name = ?1`
      )
        .bind(CATALOG_SYNC_LOCK_NAME)
        .first<{ expires_at_ms: number }>();
      if (lockRow && Number(lockRow.expires_at_ms) > nowMs) {
        lockActive = true;
        lockExpiresAtMs = Number(lockRow.expires_at_ms);
      }
    } catch {
      // sync_locks table may not exist yet prior to migration
    }

    const summary = safeJsonParseObject(meta.last_sync_summary) || {};
    const statusRaw = String(meta.sync_status || 'idle');
    const lastSyncStatus: ManualSyncStatusResponse['last_sync_status'] =
      statusRaw === 'ok' || statusRaw === 'partial' || statusRaw === 'error' || statusRaw === 'blocked'
        ? statusRaw
        : 'idle';

    return {
      manual_sync_enabled: manualSyncEnabled,
      auto_sync_enabled: autoSyncEnabled,
      last_sync_at: meta.last_sync_at || null,
      last_sync_status: lastSyncStatus,
      last_error: meta.last_error || null,
      last_run: {
        rows_read: Number(summary.rows_read) || 0,
        rows_changed: Number(summary.rows_changed) || 0,
        inserted: Number(summary.inserted) || 0,
        updated: Number(summary.updated) || 0,
        deleted: Number(summary.deleted) || 0,
        rows_written: Number(summary.rows_written) || 0,
        attempted_count: Number(summary.attempted_count) || 0,
        d1_product_rows_written: Number(summary.d1_product_rows_written) || 0,
        d1_other_rows_written: Number(summary.d1_other_rows_written) || 0,
        d1_meta_rows_written: Number(summary.d1_meta_rows_written) || 0,
        failed_count: Number(summary.failed_count) || 0,
        cache_version: summary.cache_version != null ? Number(summary.cache_version) : null,
        skipped_unchanged: Number(summary.skipped_unchanged) || 0,
        requests_made: Number(summary.requests_made) || 0,
        snapshot_published: Boolean(summary.snapshot_published),
        snapshot_version: summary.snapshot_version ? String(summary.snapshot_version) : meta.snapshot_version || null,
      },
      checkpoint: {
        updated_at: meta.products_cursor_updated_at || null,
        id: meta.products_cursor_id || null,
        has_more: meta.products_cursor_has_more === 'true',
      },
      tombstone_checkpoint: {
        deleted_at: meta.tombstones_cursor_deleted_at || null,
        id: meta.tombstones_cursor_id || null,
        has_more: meta.tombstones_cursor_has_more === 'true',
      },
      daily_guard: buildDailyGuard(meta, 0, nowMs),
      lock: { active: lockActive, expires_at_ms: lockExpiresAtMs },
      counts: {
        products: Number(meta.products_count) || 0,
        active_products: Number(meta.products_active_count) || 0,
        categories: Number(meta.categories_count) || 0,
        subcategories: Number(meta.subcategories_count) || 0,
        banners: Number(meta.banners_count) || 0,
        public_settings: Number(meta.public_settings_count) || 0,
      },
    };
  } catch {
    return empty;
  }
}
