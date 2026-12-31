import { supabase, isSupabaseConfigured } from './supabase';
import { clearCloudflarePublicSettingsMemo } from './cloudflareCatalogClient';
import {
  getRemoteCacheVersions,
  invalidateVersionedCache,
  type CacheVersionKey,
  type CacheVersionsMap,
} from './versionedCache';

export type SyncEntityType =
  | 'categories'
  | 'subcategories'
  | 'products'
  | 'force_sync'
  | 'banners'
  | 'delivery'
  | 'video_settings';

export type SyncActionType =
  | 'create'
  | 'update'
  | 'delete'
  | 'bulk_move'
  | 'bulk_update'
  | 'bulk_delete'
  | 'force_sync'
  | 'client_sync'
  | 'trigger_bump';

export type SyncLogStatus = 'success' | 'partial' | 'failed';

export interface SyncLogEntry {
  id: string;
  entity_type: SyncEntityType | string;
  action: SyncActionType | string;
  status: SyncLogStatus;
  target_name: string;
  details: string;
  cache_version?: number | null;
  actor_email?: string | null;
  source?: string;
  created_at: string;
}

export interface CacheVersionRow {
  key: CacheVersionKey | string;
  version: number;
  updated_at?: string;
}

const LOCAL_SYNC_LOGS_KEY = 'bexo_admin_sync_logs_v1';
const MAX_LOCAL_SYNC_LOGS = 50;
const ALL_SYNC_KEYS: CacheVersionKey[] = [
  'products',
  'categories',
  'banners',
  'delivery',
  'video_settings',
];

function isMissingSyncLogsTableError(err: any): boolean {
  const code = String(err?.code || '');
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('relation "public.sync_logs" does not exist') ||
    msg.includes("could not find the table 'public.sync_logs'")
  );
}

function readLocalSyncLogs(): SyncLogEntry[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(LOCAL_SYNC_LOGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalSyncLog(entry: SyncLogEntry): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const prev = readLocalSyncLogs().filter((item) => item?.id !== entry.id);
    const next = [entry, ...prev].slice(0, MAX_LOCAL_SYNC_LOGS);
    window.localStorage.setItem(LOCAL_SYNC_LOGS_KEY, JSON.stringify(next));
    window.dispatchEvent(new Event('bexo_sync_logs_updated'));
  } catch {
    // ignore storage errors
  }
}

export interface RecordSyncLogInput {
  entity_type: SyncEntityType | string;
  action: SyncActionType | string;
  status: SyncLogStatus;
  target_name?: string;
  details?: string;
  cache_version?: number | null;
  actor_email?: string | null;
  source?: string;
}

const SYNC_LOG_FLUSH_DELAY_MS = 3000;
const SYNC_LOG_MAX_BATCH = 10;
let pendingRemoteSyncLogs: Array<{
  entity_type: string;
  action: string;
  status: SyncLogStatus;
  target_name: string;
  details: string;
  cache_version: number | null;
  actor_email: string | null;
  source: string;
}> = [];
let syncLogFlushTimer: ReturnType<typeof setTimeout> | null = null;
let cachedActorEmail: string | null | undefined = undefined;

async function flushPendingSyncLogs(): Promise<void> {
  if (syncLogFlushTimer) {
    clearTimeout(syncLogFlushTimer);
    syncLogFlushTimer = null;
  }
  if (!isSupabaseConfigured() || pendingRemoteSyncLogs.length === 0) return;

  const batch = pendingRemoteSyncLogs.splice(0, pendingRemoteSyncLogs.length);
  try {
    if (cachedActorEmail === undefined) {
      const { data: sessionRes } = await supabase.auth.getSession().catch(() => ({ data: null }));
      cachedActorEmail = sessionRes?.session?.user?.email || null;
    }

    const rowsToInsert = batch.map((row) => ({
      ...row,
      actor_email: row.actor_email || cachedActorEmail || null,
    }));

    const { error } = await supabase.from('sync_logs').insert(rowsToInsert);
    if (error && !isMissingSyncLogsTableError(error)) {
      console.warn('Sync log batch insert notice:', error.message);
    }
  } catch {
    // Non-blocking audit logger
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const flushOnLeave = () => {
    if (document.visibilityState === 'hidden') {
      void flushPendingSyncLogs();
    }
  };
  document.addEventListener('visibilitychange', flushOnLeave);
  window.addEventListener('pagehide', () => {
    void flushPendingSyncLogs();
  });
}

/**
 * Records a sync event into local ring-buffer immediately and batches inserts into `public.sync_logs`
 * when Supabase is configured. Never throws so business mutations are never blocked.
 */
export async function recordSyncLog(input: RecordSyncLogInput): Promise<void> {
  const nowIso = new Date().toISOString();
  const localEntry: SyncLogEntry = {
    id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    entity_type: input.entity_type,
    action: input.action,
    status: input.status,
    target_name: (input.target_name || '').trim() || 'Catalog Item',
    details: (input.details || '').trim(),
    cache_version: input.cache_version ?? null,
    actor_email: input.actor_email || null,
    source: input.source || 'admin',
    created_at: nowIso,
  };

  writeLocalSyncLog(localEntry);

  if (!isSupabaseConfigured()) return;

  pendingRemoteSyncLogs.push({
    entity_type: localEntry.entity_type,
    action: localEntry.action,
    status: localEntry.status,
    target_name: localEntry.target_name,
    details: localEntry.details,
    cache_version: localEntry.cache_version,
    actor_email: input.actor_email || null,
    source: localEntry.source || 'admin',
  });

  if (pendingRemoteSyncLogs.length >= SYNC_LOG_MAX_BATCH) {
    void flushPendingSyncLogs();
  } else if (!syncLogFlushTimer) {
    syncLogFlushTimer = setTimeout(() => {
      void flushPendingSyncLogs();
    }, SYNC_LOG_FLUSH_DELAY_MS);
  }
}

export interface FetchSyncLogsResult {
  logs: SyncLogEntry[];
  cacheVersions: CacheVersionRow[];
  requiresMigration: boolean;
  error?: string;
}

/**
 * Fetches the last N (default 50) synchronization events along with current `cache_versions`.
 */
export async function fetchSyncLogs(limit = 50): Promise<FetchSyncLogsResult> {
  const safeLimit = Math.min(50, Math.max(1, limit));
  const localLogs = readLocalSyncLogs().slice(0, safeLimit);

  if (!isSupabaseConfigured()) {
    return {
      logs: localLogs,
      cacheVersions: [],
      requiresMigration: false,
      error: 'Supabase কনফিগার করা নেই',
    };
  }

  let cacheVersions: CacheVersionRow[] = [];
  let requiresMigration = false;
  let errorMsg: string | undefined;

  try {
    const [versionsRes, logsRes] = await Promise.all([
      supabase
        .from('cache_versions')
        .select('key, version, updated_at')
        .order('key', { ascending: true }),
      supabase
        .from('sync_logs')
        .select('id, entity_type, action, status, target_name, details, cache_version, actor_email, source, created_at')
        .order('created_at', { ascending: false })
        .limit(safeLimit),
    ]);

    if (!versionsRes.error && Array.isArray(versionsRes.data)) {
      cacheVersions = versionsRes.data.map((r: any) => ({
        key: String(r.key),
        version: Number(r.version) || 1,
        updated_at: r.updated_at,
      }));
    }

    if (logsRes.error) {
      if (isMissingSyncLogsTableError(logsRes.error)) {
        requiresMigration = true;
      } else {
        errorMsg = logsRes.error.message;
      }
      return {
        logs: localLogs,
        cacheVersions,
        requiresMigration,
        error: errorMsg,
      };
    }

    const remoteLogs: SyncLogEntry[] = (logsRes.data || []).map((row: any) => ({
      id: String(row.id),
      entity_type: String(row.entity_type || 'products'),
      action: String(row.action || 'update'),
      status: row.status === 'failed' ? 'failed' : row.status === 'partial' ? 'partial' : 'success',
      target_name: String(row.target_name || ''),
      details: String(row.details || ''),
      cache_version: row.cache_version != null ? Number(row.cache_version) : null,
      actor_email: row.actor_email || null,
      source: row.source || 'admin',
      created_at: row.created_at || new Date().toISOString(),
    }));

    const seenKeys = new Set(
      remoteLogs.map((l) => `${l.entity_type}|${l.action}|${l.target_name}|${l.created_at.slice(0, 16)}`)
    );
    const merged = [...remoteLogs];
    for (const localItem of localLogs) {
      const key = `${localItem.entity_type}|${localItem.action}|${localItem.target_name}|${String(localItem.created_at).slice(0, 16)}`;
      if (!seenKeys.has(key) && localItem.id.startsWith('local-')) {
        merged.push(localItem);
      }
    }

    merged.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    return {
      logs: merged.slice(0, safeLimit),
      cacheVersions,
      requiresMigration: false,
    };
  } catch (err: any) {
    return {
      logs: localLogs,
      cacheVersions,
      requiresMigration,
      error: err?.message || 'সিঙ্ক লগ লোড করা যায়নি',
    };
  }
}

export interface ForceSyncResult {
  success: boolean;
  newVersions: CacheVersionsMap;
  error?: string;
}

/**
 * Triggers a global cache invalidation event across all user devices by bumping
 * `cache_versions` in Supabase (via RPC or direct upsert), clearing server API cache,
 * and refreshing local caches. Never queries nonexistent `app_config`.
 */
export async function triggerForceSync(actorEmail?: string): Promise<ForceSyncResult> {
  const [{ clearProductQueryCaches }, { loadCategoriesFromSupabase }] = await Promise.all([
    import('./productsService'),
    import('./catalogHierarchyService'),
  ]);

  if (!isSupabaseConfigured()) {
    ALL_SYNC_KEYS.forEach((key) => invalidateVersionedCache(key));
    clearProductQueryCaches();
    await loadCategoriesFromSupabase(true);
    await recordSyncLog({
      entity_type: 'force_sync',
      action: 'force_sync',
      status: 'failed',
      target_name: 'All User Devices',
      details: 'Supabase কনফিগার না থাকায় শুধু লোকাল ব্রাউজার ক্যাশ রিফ্রেশ করা হয়েছে',
      actor_email: actorEmail || null,
      source: 'admin_force_sync',
    });
    return {
      success: false,
      newVersions: {},
      error: 'Supabase কনফিগার করা নেই।',
    };
  }

  try {
    let newVersions: CacheVersionsMap = {};
    let rpcHandledLog = false;

    const { data: rpcData, error: rpcError } = await supabase.rpc('force_sync_cache_versions', {
      p_keys: ALL_SYNC_KEYS,
      p_actor_email: actorEmail || null,
    });

    if (!rpcError && Array.isArray(rpcData)) {
      rpcHandledLog = true;
      for (const row of rpcData) {
        if (row?.key) {
          newVersions[row.key as CacheVersionKey] = Number(row.version) || 2;
        }
      }
    } else {
      const currentMap = (await getRemoteCacheVersions(true)) || {};
      const nowIso = new Date().toISOString();
      const upsertRows = ALL_SYNC_KEYS.map((key) => {
        const nextVer = (Number(currentMap[key] || 1) || 1) + 1;
        newVersions[key] = nextVer;
        return {
          key,
          version: nextVer,
          updated_at: nowIso,
        };
      });

      const { error: upsertErr } = await supabase
        .from('cache_versions')
        .upsert(upsertRows, { onConflict: 'key' });

      if (upsertErr) {
        throw new Error(upsertErr.message || 'রিমোট cache_versions আপডেট করা যায়নি');
      }
    }

    let edgeInvalidateWarning = '';
    try {
      const { data: sessionRes } = await supabase.auth.getSession();
      const token = sessionRes?.session?.access_token;
      if (token) {
        const invResp = await fetch('/api/admin/invalidate-catalog-cache', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
        });
        if (!invResp.ok) {
          edgeInvalidateWarning = ` (Edge cache invalidate HTTP ${invResp.status})`;
        }
      }
    } catch {
      edgeInvalidateWarning = ' (Edge cache invalidate endpoint অনুপস্থিত বা সংযোগ বিচ্ছিন্ন)';
    }

    clearCloudflarePublicSettingsMemo();
    clearProductQueryCaches();
    ALL_SYNC_KEYS.forEach((key) => invalidateVersionedCache(key));
    await getRemoteCacheVersions(true);
    await loadCategoriesFromSupabase(true);

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('bexo_catalog_hierarchy_updated'));
      window.dispatchEvent(new Event('bexo_products_updated'));
    }

    const maxVer = Math.max(
      ...Object.values(newVersions).map((v) => Number(v) || 0),
      1
    );

    if (!rpcHandledLog) {
      await recordSyncLog({
        entity_type: 'force_sync',
        action: 'force_sync',
        status: 'success',
        target_name: 'All User Devices & Storefront',
        details: `সকল ইউজার ডিভাইসের ক্যাশ ইনভ্যালিডেট করা হয়েছে (Products v${newVersions.products || '-'}, Categories v${newVersions.categories || '-'})${edgeInvalidateWarning}`,
        cache_version: maxVer,
        actor_email: actorEmail || null,
        source: 'admin_force_sync',
      });
    } else {
      writeLocalSyncLog({
        id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        entity_type: 'force_sync',
        action: 'force_sync',
        status: 'success',
        target_name: 'All User Devices & Storefront',
        details: `সকল ইউজার ডিভাইসের ক্যাশ ইনভ্যালিডেট করা হয়েছে (Products v${newVersions.products || '-'}, Categories v${newVersions.categories || '-'})`,
        cache_version: maxVer,
        actor_email: actorEmail || null,
        source: 'admin_force_sync',
        created_at: new Date().toISOString(),
      });
    }

    return { success: true, newVersions };
  } catch (err: any) {
    const errMsg = err?.message || 'Force Sync ব্যর্থ হয়েছে';
    await recordSyncLog({
      entity_type: 'force_sync',
      action: 'force_sync',
      status: 'failed',
      target_name: 'All User Devices & Storefront',
      details: errMsg,
      actor_email: actorEmail || null,
      source: 'admin_force_sync',
    });
    return {
      success: false,
      newVersions: {},
      error: errMsg,
    };
  }
}

export interface GlobalAppConfigSyncResult {
  success: boolean;
  cacheVersion?: number;
  updatedAt?: string;
  requiresMigration?: boolean;
  error?: string;
}

/**
 * Triggers global cross-device cache invalidation directly via `cache_versions`
 * (without querying nonexistent `app_config` table).
 */
export async function invalidateGlobalAppConfigCache(
  actorEmail?: string | null
): Promise<GlobalAppConfigSyncResult> {
  const res = await triggerForceSync(actorEmail || undefined);
  const versions = Object.values(res.newVersions || {})
    .map((v) => Number(v))
    .filter((v) => Number.isFinite(v) && v > 0);
  const maxVersion = versions.length > 0 ? Math.max(...versions) : undefined;
  const nowIso = new Date().toISOString();

  if (typeof window !== 'undefined' && maxVersion) {
    try {
      window.localStorage.setItem('bexo_cache_versions_aggregate_v1', String(maxVersion));
    } catch {}
  }

  return {
    success: res.success,
    cacheVersion: maxVersion,
    updatedAt: nowIso,
    error: res.error,
  };
}

export interface ManualSyncCheckpointInfo {
  updated_at?: string | null;
  deleted_at?: string | null;
  id: string | null;
  has_more: boolean;
}

export interface ManualCatalogSyncStatus {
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
  checkpoint: ManualSyncCheckpointInfo;
  tombstone_checkpoint: ManualSyncCheckpointInfo;
  daily_guard: {
    date_utc?: string;
    rows_written_today: number;
    limit: number;
    remaining: number;
    blocked: boolean;
    blocked_reason: string | null;
    reset_at_utc: string;
  };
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
  fetch_error?: string | null;
}

export interface D1CatalogSyncResponse {
  success: boolean;
  sync_status?: 'ok' | 'partial' | 'error' | 'blocked';
  mode?: 'incremental';
  has_more?: boolean;
  rows_read?: number;
  rows_changed?: number;
  rows_written?: number;
  attempted_count?: number;
  attempted_ids?: string[];
  changed_product_ids?: string[];
  failed_ids?: string[];
  d1_product_rows_written?: number;
  d1_other_rows_written?: number;
  d1_meta_rows_written?: number;
  cache_version?: number | null;
  cache_versions?: Record<string, number>;
  inserted?: number;
  updated?: number;
  deleted?: number;
  skipped_unchanged?: number;
  requests_made?: number;
  snapshot_published?: boolean;
  snapshot_version?: string | null;
  code?: string;
  daily_guard?: {
    rows_written_today: number;
    limit: number;
    remaining: number;
    blocked: boolean;
    blocked_reason: string | null;
    reset_at_utc: string;
  };
  error?: string;
}

/**
 * Fetches current manual incremental catalog sync status (admin-only GET).
 */
export async function fetchManualSyncStatus(): Promise<ManualCatalogSyncStatus | null> {
  if (!isSupabaseConfigured()) return null;
  try {
    const { data: sessionRes } = await supabase.auth.getSession();
    const token = sessionRes?.session?.access_token;
    if (!token) return null;

    const resp = await fetch('/api/admin/catalog/sync', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    if (!resp.ok) {
      const errJson = (await resp.json().catch(() => null)) as { error?: string } | null;
      return {
        manual_sync_enabled: false,
        auto_sync_enabled: false,
        last_sync_at: null,
        last_sync_status: 'error',
        last_error: errJson?.error || `HTTP ${resp.status}`,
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
        daily_guard: {
          rows_written_today: 0,
          limit: 90000,
          remaining: 90000,
          blocked: false,
          blocked_reason: null,
          reset_at_utc: '',
        },
        lock: { active: false, expires_at_ms: null },
        counts: {
          products: 0,
          active_products: 0,
          categories: 0,
          subcategories: 0,
          banners: 0,
          public_settings: 0,
        },
        fetch_error: errJson?.error || `HTTP ${resp.status}`,
      };
    }
    return (await resp.json()) as ManualCatalogSyncStatus;
  } catch (err: any) {
    return null;
  }
}

/**
 * Triggers manual, resumable, incremental Cloudflare D1 + KV catalog sync (admin-only).
 * Full sync is removed in Phase 3; server enforces CATALOG_MANUAL_SYNC_ENABLED.
 */
export async function triggerD1CatalogSync(options: {
  scopes?: Array<'tombstones' | 'products' | 'categories' | 'banners' | 'settings'>;
  actorEmail?: string;
  source?: string;
} = {}): Promise<D1CatalogSyncResponse> {
  if (!isSupabaseConfigured()) {
    return { success: false, mode: 'incremental', error: 'Supabase কনফিগার করা নেই।' };
  }

  try {
    const { data: sessionRes } = await supabase.auth.getSession();
    const token = sessionRes?.session?.access_token;
    if (!token) {
      return { success: false, mode: 'incremental', error: 'Admin session পাওয়া যায়নি।' };
    }

    const resp = await fetch('/api/admin/catalog/sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        mode: 'incremental',
        ...(options.scopes && options.scopes.length > 0 ? { scopes: options.scopes } : {}),
      }),
    });

    const json = (await resp.json().catch(() => null)) as D1CatalogSyncResponse | null;
    if (!json) {
      const errResp: D1CatalogSyncResponse = {
        success: false,
        sync_status: 'error',
        mode: 'incremental',
        error: `D1 sync failed (HTTP ${resp.status})`,
      };
      await recordSyncLog({
        entity_type: 'products',
        action: 'client_sync',
        status: 'failed',
        target_name: 'Manual Incremental Sync',
        details: errResp.error || `HTTP ${resp.status}`,
        actor_email: options.actorEmail || null,
        source: options.source || 'admin_manual_incremental_d1_sync',
      });
      return errResp;
    }

    const logStatus: SyncLogStatus =
      resp.ok && json.success
        ? 'success'
        : resp.ok && json.sync_status === 'partial'
          ? 'partial'
          : 'failed';
    const failedCount = Array.isArray(json.failed_ids) ? json.failed_ids.length : 0;
    const prodWritten = json.d1_product_rows_written ?? json.rows_written ?? 0;
    const metaWritten = json.d1_meta_rows_written ?? 0;
    await recordSyncLog({
      entity_type: 'products',
      action: 'client_sync',
      status: logStatus,
      target_name: logStatus === 'partial' ? 'Manual Incremental Sync (Partial)' : 'Manual Incremental Sync',
      details:
        logStatus !== 'failed'
          ? `status=${json.sync_status || 'ok'}, attempted=${json.attempted_count ?? 0}, changed=${json.rows_changed ?? 0} (+${json.inserted ?? 0}/~${json.updated ?? 0}/-${json.deleted ?? 0}), d1_product=${prodWritten}, d1_meta=${metaWritten}, failed=${failedCount}, skipped=${json.skipped_unchanged ?? 0}, has_more=${Boolean(json.has_more)}, kv_published=${Boolean(json.snapshot_published)}`
          : json.error || `Sync status: ${json.sync_status || 'error'} (HTTP ${resp.status})`,
      cache_version: json.cache_version ?? null,
      actor_email: options.actorEmail || null,
      source: options.source || 'admin_manual_incremental_d1_sync',
    });

    if (resp.ok && (json.success || json.sync_status === 'partial')) {
      clearCloudflarePublicSettingsMemo();
      invalidateVersionedCache('categories');
      invalidateVersionedCache('products');
      invalidateVersionedCache('banners');
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('bexo_catalog_hierarchy_updated'));
        window.dispatchEvent(new Event('bexo_products_updated'));
      }
    }

    return resp.ok ? json : { ...json, success: false };
  } catch (err: any) {
    return {
      success: false,
      mode: 'incremental',
      error: err?.message || 'D1 sync অনুরোধ ব্যর্থ হয়েছে',
    };
  }
}
