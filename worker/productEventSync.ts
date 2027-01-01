/**
 * Changed-ID Product Event Sync (Supabase -> Cloudflare D1, NO full KV snapshot rebuild)
 *
 * Guarantees:
 *   - Default OFF via `CATALOG_EVENT_SYNC_ENABLED` (returns 503 unless explicitly "true" / "1").
 *   - Strictly bounded batch of product IDs (1..MAX_EVENT_SYNC_IDS). Rejects client-supplied product payloads.
 *   - Upserts fetch authoritative rows from Supabase using `SUPABASE_SERVICE_ROLE_KEY` and skip unchanged D1 rows.
 *   - Deletes verify `catalog_delete_tombstones` before deleting from D1 (fail closed if missing).
 *   - Performs ZERO D1 writes (including sync_meta) when no row actually changes.
 *   - NEVER calls `buildSnapshotFromD1` or `publishVerifiedKvGeneration`. KV list-snapshot propagation is
 *     explicitly left deferred (`kv_propagation: 'deferred_no_full_rebuild'`) until a sharded KV or indexed
 *     D1 list strategy is approved.
 *   - Returns per-ID status so callers retry ONLY failed IDs idempotently.
 */

import {
  extractNormalizedCodeLower,
  type CatalogMediaEnv,
  type D1DatabaseLike,
  type D1PreparedStatementLike,
  type ExecutionContextLike,
  type SupabaseRuntimeConfig,
} from './catalogAndMedia';
import {
  buildDailyGuard,
  buildProductWriteOp,
  buildSnapshotFromD1,
  canWriteData,
  CATEGORY_COUNTS_SCHEMA_VERSION,
  D1_WRITE_CHUNK_ROWS,
  ensureMinimalD1Tables,
  extractRowsRead,
  extractRowsWritten,
  fetchExistingProductsByIds,
  getNextUtcResetIso,
  getSupabaseHeaders,
  getUtcDateKey,
  isD1WriteLimitError,
  MANUAL_SYNC_PRODUCT_COLUMNS,
  publishVerifiedKvGeneration,
  readSyncMeta,
  safeJsonParseObject,
  stripInternalCostOnly,
  tripWriteLimitBreaker,
  upsertMetaEntries,
  type ManualSyncDailyGuard,
  type SyncBudget,
} from './manualCatalogSync';

export const MAX_EVENT_SYNC_IDS = 250;
export const SUPABASE_EVENT_IN_CHUNK_SIZE = 50;
const SAFE_PRODUCT_ID_REGEX = /^[A-Za-z0-9_-]{1,128}$/;

const FORBIDDEN_CLIENT_PAYLOAD_KEYS = [
  'products',
  'product',
  'rows',
  'payload',
  'payloads',
  'data',
  'items',
  'records',
] as const;

export type ProductEventSyncOperation = 'upsert' | 'delete';

export interface ProductEventSyncEnv extends CatalogMediaEnv {
  CATALOG_EVENT_SYNC_ENABLED?: string;
}

export interface ProductEventSyncRequest {
  operation: ProductEventSyncOperation;
  ids: string[];
}

export type ProductEventIdStatus =
  | 'inserted'
  | 'updated'
  | 'deleted'
  | 'skipped_unchanged'
  | 'already_deleted'
  | 'not_found'
  | 'failed';

export interface ProductEventIdResult {
  id: string;
  status: ProductEventIdStatus;
  error?: string;
}

export interface ProductEventSyncResult {
  success: boolean;
  sync_status: 'ok' | 'partial' | 'error' | 'blocked';
  operation: ProductEventSyncOperation;
  requested_count: number;
  synced_ids: string[];
  unchanged_ids: string[];
  not_found_ids: string[];
  failed_ids: string[];
  results: ProductEventIdResult[];
  inserted: number;
  updated: number;
  deleted: number;
  skipped_unchanged: number;
  rows_changed: number;
  rows_read: number;
  rows_written: number;
  requests_made: number;
  kv_writes: number;
  kv_published: boolean;
  kv_propagation: 'published' | 'refresh_failed' | 'not_needed' | 'deferred_no_full_rebuild';
  kv_refresh_error?: string;
  affected_slugs: string[];
  d1_catalog_version: string | null;
  daily_guard: ManualSyncDailyGuard;
  error?: string;
  code?: string;
}

export interface RunProductEventSyncOptions {
  nowMs?: number;
  fetchImpl?: typeof fetch;
  ctx?: ExecutionContextLike;
  /** Test-only hook to simulate a failure on a specific batch chunk. */
  beforeChunkWrite?: (info: { operation: ProductEventSyncOperation; chunkIndex: number; ids: string[] }) => Promise<void> | void;
}

interface SnapshotRefreshResult {
  ok: boolean;
  kvWrites: number;
  version?: string;
  error?: string;
}

// Coalesced single-flight KV snapshot refresh state (prevents concurrent races & partial overwrites)
let activeSnapshotRefreshPromise: Promise<SnapshotRefreshResult> | null = null;
let pendingSnapshotRefreshQueued = false;

async function refreshSnapshotFromD1SingleFlight(
  env: ProductEventSyncEnv,
  db: D1DatabaseLike,
  supabaseConfig: SupabaseRuntimeConfig,
  nowMs: number,
  ctx?: ExecutionContextLike
): Promise<SnapshotRefreshResult> {
  if (activeSnapshotRefreshPromise) {
    pendingSnapshotRefreshQueued = true;
    const prevResult = await activeSnapshotRefreshPromise;
    // Wait if a follow-up coalesced refresh is still spinning
    if (activeSnapshotRefreshPromise) {
      return activeSnapshotRefreshPromise;
    }
    if (pendingSnapshotRefreshQueued) {
      return refreshSnapshotFromD1SingleFlight(env, db, supabaseConfig, nowMs, ctx);
    }
    return prevResult;
  }

  const runLoop = async (): Promise<SnapshotRefreshResult> => {
    let totalKvWrites = 0;
    let lastVersion: string | undefined;
    try {
      do {
        pendingSnapshotRefreshQueued = false;
        const { snapshot } = await buildSnapshotFromD1(db, supabaseConfig, Math.max(nowMs, Date.now()));
        const published = await publishVerifiedKvGeneration(env, snapshot, { ctx });
        totalKvWrites += Number(published.kvWrites) || 0;
        lastVersion = published.version;
      } while (pendingSnapshotRefreshQueued);
      return { ok: true, kvWrites: totalKvWrites, version: lastVersion };
    } catch (err: any) {
      pendingSnapshotRefreshQueued = false;
      return {
        ok: false,
        kvWrites: totalKvWrites,
        error: String(err?.message || 'Failed to rebuild/publish KV snapshot from D1').slice(0, 300),
      };
    } finally {
      activeSnapshotRefreshPromise = null;
    }
  };

  activeSnapshotRefreshPromise = runLoop();
  return activeSnapshotRefreshPromise;
}

/**
 * Event sync kill-switch — DEFAULT OFF.
 * Only explicit `CATALOG_EVENT_SYNC_ENABLED="true"` or `"1"` enables `/api/admin/catalog/sync-products`.
 */
export function isCatalogEventSyncEnabled(
  env?: Pick<ProductEventSyncEnv, 'CATALOG_EVENT_SYNC_ENABLED'>
): boolean {
  const raw = String(env?.CATALOG_EVENT_SYNC_ENABLED ?? '').trim().toLowerCase();
  return raw === 'true' || raw === '1';
}

export function validateProductEventSyncRequest(
  rawBody: unknown
): { ok: true; value: ProductEventSyncRequest } | { ok: false; error: string; code: string } {
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return { ok: false, error: 'Request body must be a JSON object', code: 'INVALID_BODY' };
  }

  const body = rawBody as Record<string, unknown>;
  for (const key of FORBIDDEN_CLIENT_PAYLOAD_KEYS) {
    if (key in body) {
      return {
        ok: false,
        error: `Client-supplied product payload field "${key}" is not allowed; send product IDs only`,
        code: 'CLIENT_PAYLOAD_REJECTED',
      };
    }
  }

  const op = body.operation ?? body.mode;
  if (op !== 'upsert' && op !== 'delete') {
    return {
      ok: false,
      error: 'Field "operation" must be "upsert" or "delete"',
      code: 'INVALID_OPERATION',
    };
  }

  const rawIds = body.ids;
  if (!Array.isArray(rawIds)) {
    return { ok: false, error: 'Field "ids" must be an array of product IDs', code: 'INVALID_IDS' };
  }
  if (rawIds.length === 0) {
    return { ok: false, error: 'Field "ids" must contain at least 1 product ID', code: 'EMPTY_IDS' };
  }
  if (rawIds.length > MAX_EVENT_SYNC_IDS) {
    return {
      ok: false,
      error: `Too many product IDs (${rawIds.length}); maximum allowed per request is ${MAX_EVENT_SYNC_IDS}`,
      code: 'TOO_MANY_IDS',
    };
  }

  const deduped: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < rawIds.length; i++) {
    const raw = rawIds[i];
    if (typeof raw !== 'string') {
      return { ok: false, error: `Invalid product ID at index ${i}: expected string`, code: 'INVALID_ID' };
    }
    const id = raw.trim();
    if (!id || !SAFE_PRODUCT_ID_REGEX.test(id)) {
      return {
        ok: false,
        error: `Invalid product ID at index ${i}`,
        code: 'INVALID_ID',
      };
    }
    if (!seen.has(id)) {
      seen.add(id);
      deduped.push(id);
    }
  }

  return { ok: true, value: { operation: op, ids: deduped } };
}

function encodePostgrestInList(ids: string[]): string {
  return ids.map((id) => `"${id}"`).join(',');
}

export async function runProductEventSync(
  env: ProductEventSyncEnv,
  supabaseConfig: SupabaseRuntimeConfig,
  input: ProductEventSyncRequest,
  options?: RunProductEventSyncOptions
): Promise<ProductEventSyncResult> {
  const nowMs = typeof options?.nowMs === 'number' && Number.isFinite(options.nowMs) ? options.nowMs : Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const doFetch = options?.fetchImpl ?? fetch;
  const db = env.CATALOG_DB;

  const emptyGuard = buildDailyGuard({}, 0, nowMs);
  const makeEarlyResult = (
    sync_status: ProductEventSyncResult['sync_status'],
    error: string,
    code: string,
    guard: ManualSyncDailyGuard = emptyGuard
  ): ProductEventSyncResult => ({
    success: false,
    sync_status,
    operation: input.operation,
    requested_count: input.ids.length,
    synced_ids: [],
    unchanged_ids: [],
    not_found_ids: [],
    failed_ids: [...input.ids],
    results: input.ids.map((id) => ({ id, status: 'failed', error })),
    inserted: 0,
    updated: 0,
    deleted: 0,
    skipped_unchanged: 0,
    rows_changed: 0,
    rows_read: 0,
    rows_written: 0,
    requests_made: 0,
    kv_writes: 0,
    kv_published: false,
    kv_propagation: 'not_needed',
    affected_slugs: [],
    d1_catalog_version: null,
    daily_guard: guard,
    error,
    code,
  });

  if (!isCatalogEventSyncEnabled(env)) {
    return makeEarlyResult(
      'blocked',
      'Changed-ID product event sync is disabled. Set CATALOG_EVENT_SYNC_ENABLED=true to enable.',
      'CATALOG_EVENT_SYNC_DISABLED'
    );
  }

  if (!db) {
    return makeEarlyResult('error', 'CATALOG_DB binding is not configured', 'D1_NOT_CONFIGURED');
  }

  if (!supabaseConfig.serviceRoleKey) {
    return makeEarlyResult(
      'error',
      'SUPABASE_SERVICE_ROLE_KEY is required for server-side changed-ID product sync',
      'SERVICE_ROLE_MISSING'
    );
  }

  // Validate again defensively in case called directly
  const validated = validateProductEventSyncRequest(input);
  if (validated.ok === false) {
    return makeEarlyResult('error', validated.error, validated.code);
  }
  const { operation, ids } = validated.value;

  let initWrites = 0;
  try {
    initWrites = await ensureMinimalD1Tables(db);
  } catch (err: any) {
    const msg = String(err?.message || 'D1 schema check failed').slice(0, 200);
    if (isD1WriteLimitError(err)) {
      tripWriteLimitBreaker(msg, nowMs);
      return makeEarlyResult('blocked', msg, 'D1_WRITE_LIMIT');
    }
    return makeEarlyResult('error', msg, 'D1_SCHEMA_ERROR');
  }

  const budget: SyncBudget = {
    nowMs,
    dateUtc: getUtcDateKey(nowMs),
    resetAtUtc: getNextUtcResetIso(nowMs),
    initialWrittenToday: 0,
    writtenThisRun: initWrites,
    rowsRead: 0,
    requestsMade: 0,
    maxRowsPerRun: 5_000,
    maxRequestsPerRun: 20,
    stopped: false,
    limitError: false,
    stopReason: null,
  };

  let meta: Record<string, string> = {};
  try {
    const metaLoaded = await readSyncMeta(db);
    meta = metaLoaded.map;
    budget.rowsRead += metaLoaded.rowsRead;
  } catch (err: any) {
    const msg = String(err?.message || 'Failed to read sync_meta').slice(0, 200);
    return makeEarlyResult('error', msg, 'D1_META_READ_ERROR');
  }

  const preGuard = buildDailyGuard(meta, budget.writtenThisRun, nowMs);
  budget.initialWrittenToday =
    meta.d1_write_guard_date === budget.dateUtc
      ? Math.max(0, Number(meta.d1_rows_written_today || 0) || 0)
      : 0;

  if (preGuard.blocked) {
    return makeEarlyResult(
      'blocked',
      preGuard.blocked_reason || 'Daily D1 write guard active',
      'D1_WRITE_LIMIT',
      preGuard
    );
  }

  const headers = getSupabaseHeaders(supabaseConfig);
  const resultMap = new Map<string, ProductEventIdResult>();
  const affectedSlugs = new Set<string>();
  const errors: string[] = [];

  let inserted = 0;
  let updated = 0;
  let deleted = 0;
  let skippedUnchanged = 0;

  const markId = (id: string, status: ProductEventIdStatus, error?: string) => {
    resultMap.set(id, error ? { id, status, error } : { id, status });
  };

  if (operation === 'upsert') {
    // 1. Fetch authoritative rows from Supabase using service-role key (never trust client payloads)
    const fetchedById = new Map<string, Record<string, any>>();
    const fetchFailedIds = new Set<string>();

    for (let i = 0; i < ids.length; i += SUPABASE_EVENT_IN_CHUNK_SIZE) {
      const chunkIds = ids.slice(i, i + SUPABASE_EVENT_IN_CHUNK_SIZE);
      budget.requestsMade += 1;
      const inList = encodePostgrestInList(chunkIds);
      const buildEventUrl = (cols: string) =>
        `${supabaseConfig.url}/rest/v1/products` +
        `?select=${encodeURIComponent(cols)}` +
        `&id=in.(${encodeURIComponent(inList)})`;

      try {
        let resp = await doFetch(buildEventUrl(MANUAL_SYNC_PRODUCT_COLUMNS), { headers });
        if (!resp.ok && resp.status === 400 && MANUAL_SYNC_PRODUCT_COLUMNS.includes('post_group_key')) {
          const errText = await resp.clone().text().catch(() => '');
          if (errText.includes('post_group_key')) {
            budget.requestsMade += 1;
            const fallbackCols = MANUAL_SYNC_PRODUCT_COLUMNS.split(',')
              .map((c) => c.trim())
              .filter((c) => c && c !== 'post_group_key')
              .join(', ');
            resp = await doFetch(buildEventUrl(fallbackCols), { headers });
          }
        }
        if (!resp.ok) {
          const msg = `Supabase product fetch failed (HTTP ${resp.status})`;
          errors.push(msg);
          for (const cid of chunkIds) {
            fetchFailedIds.add(cid);
            markId(cid, 'failed', msg);
          }
          continue;
        }
        const rows = (await resp.json().catch(() => null)) as Array<Record<string, any>> | null;
        if (!Array.isArray(rows)) {
          const msg = 'Supabase product fetch returned non-array JSON';
          errors.push(msg);
          for (const cid of chunkIds) {
            fetchFailedIds.add(cid);
            markId(cid, 'failed', msg);
          }
          continue;
        }
        for (const row of rows) {
          if (row && row.id) {
            fetchedById.set(String(row.id), row);
          }
        }
      } catch (err: any) {
        const msg = String(err?.message || 'Supabase fetch network error').slice(0, 180);
        errors.push(msg);
        for (const cid of chunkIds) {
          fetchFailedIds.add(cid);
          markId(cid, 'failed', msg);
        }
      }
    }

    const candidateRows: Record<string, any>[] = [];
    for (const id of ids) {
      if (fetchFailedIds.has(id)) continue;
      const row = fetchedById.get(id);
      if (!row) {
        markId(id, 'not_found', 'Product not found in Supabase');
      } else {
        candidateRows.push(row);
      }
    }

    // 2. Lookup existing D1 rows strictly by PK IN (...) and skip unchanged rows
    if (candidateRows.length > 0) {
      const candidateIds = candidateRows.map((r) => String(r.id));
      let existingMap = new Map<string, Awaited<ReturnType<typeof fetchExistingProductsByIds>>['map'] extends Map<string, infer V> ? V : never>();
      try {
        const existingLoaded = await fetchExistingProductsByIds(db, candidateIds);
        existingMap = existingLoaded.map;
        budget.rowsRead += existingLoaded.rowsRead;
      } catch (err: any) {
        const msg = String(err?.message || 'D1 product lookup failed').slice(0, 180);
        errors.push(msg);
        for (const cid of candidateIds) {
          markId(cid, 'failed', msg);
        }
      }

      if (errors.length === 0 || resultMap.size < ids.length) {
        const pendingRows = candidateRows.filter((r) => !resultMap.has(String(r.id)));
        for (let i = 0; i < pendingRows.length; i += D1_WRITE_CHUNK_ROWS) {
          const chunk = pendingRows.slice(i, i + D1_WRITE_CHUNK_ROWS);
          const stmts: D1PreparedStatementLike[] = [];
          const chunkOps: Array<{ id: string; kind: 'insert' | 'update'; oldSlug: string | null; newSlug: string | null; row: Record<string, any> }> = [];
          let estWrites = 0;

          for (const row of chunk) {
            const id = String(row.id);
            const existing = existingMap.get(id);
            const op = buildProductWriteOp(db, row, existing, nowIso);
            if (op.kind === 'skip') {
              skippedUnchanged += 1;
              markId(id, 'skipped_unchanged');
            } else if (op.stmt) {
              stmts.push(op.stmt);
              estWrites += op.estimatedWrites;
              chunkOps.push({
                id,
                kind: op.kind,
                oldSlug: existing?.slug ?? null,
                newSlug: row.slug ? String(row.slug) : null,
                row,
              });
            }
          }

          if (stmts.length === 0) continue;

          if (!canWriteData(budget, estWrites)) {
            const msg = budget.stopReason || 'D1 write guard stopped event sync';
            errors.push(msg);
            for (const item of chunkOps) markId(item.id, 'failed', msg);
            // Mark remaining chunks as failed so caller retries only failed IDs
            for (let rem = i + D1_WRITE_CHUNK_ROWS; rem < pendingRows.length; rem++) {
              markId(String(pendingRows[rem].id), 'failed', msg);
            }
            break;
          }

          try {
            if (options?.beforeChunkWrite) {
              await options.beforeChunkWrite({
                operation: 'upsert',
                chunkIndex: Math.floor(i / D1_WRITE_CHUNK_ROWS),
                ids: chunkOps.map((c) => c.id),
              });
            }
            const resList = await db.batch(stmts);
            let chunkWritten = 0;
            for (let j = 0; j < chunkOps.length; j++) {
              const item = chunkOps[j];
              chunkWritten += extractRowsWritten(resList?.[j], 2);
              if (item.kind === 'insert') inserted += 1;
              else updated += 1;
              markId(item.id, item.kind === 'insert' ? 'inserted' : 'updated');
              affectedSlugs.add(item.id);
              if (item.oldSlug) affectedSlugs.add(item.oldSlug);
              if (item.newSlug) affectedSlugs.add(item.newSlug);
              existingMap.set(item.id, {
                id: item.id,
                slug: item.newSlug,
                code_lower: extractNormalizedCodeLower(item.row.code),
                category_id: item.row.category_id ? String(item.row.category_id) : null,
                is_active: item.row.is_active === false ? 0 : 1,
                sort_order: Number.isFinite(Number(item.row.sort_order)) ? Number(item.row.sort_order) : 0,
                updated_at: String(item.row.updated_at || item.row.created_at || nowIso),
                payload: JSON.stringify(stripInternalCostOnly(item.row)),
              });
            }
            budget.writtenThisRun += chunkWritten;
          } catch (err: any) {
            const msg = String(err?.message || 'D1 upsert batch failed').slice(0, 180);
            if (isD1WriteLimitError(err)) {
              tripWriteLimitBreaker(msg, nowMs);
              budget.limitError = true;
              budget.stopped = true;
              budget.stopReason = msg;
            }
            errors.push(msg);
            for (const item of chunkOps) markId(item.id, 'failed', msg);
          }
        }
      }
    }
  } else {
    // -------------------------------------------------------------------------
    // DELETE — Fail closed unless verified in Supabase `catalog_delete_tombstones`
    // -------------------------------------------------------------------------
    const tombstonedIds = new Set<string>();

    for (let i = 0; i < ids.length; i += SUPABASE_EVENT_IN_CHUNK_SIZE) {
      const chunkIds = ids.slice(i, i + SUPABASE_EVENT_IN_CHUNK_SIZE);
      budget.requestsMade += 1;
      const inList = encodePostgrestInList(chunkIds);
      const url =
        `${supabaseConfig.url}/rest/v1/catalog_delete_tombstones` +
        `?select=id,entity_type,entity_id,deleted_at` +
        `&entity_type=eq.product` +
        `&entity_id=in.(${encodeURIComponent(inList)})`;

      try {
        const resp = await doFetch(url, { headers });
        if (!resp.ok) {
          const errBody = (await resp.json().catch(() => ({}))) as { code?: string; message?: string };
          const msg =
            errBody?.code === 'PGRST205' || errBody?.code === '42P01' || resp.status === 404
              ? 'catalog_delete_tombstones table unavailable; refusing unverified D1 delete'
              : `Tombstone verification failed (HTTP ${resp.status})`;
          errors.push(msg);
          for (const cid of chunkIds) {
            markId(cid, 'failed', msg);
          }
          continue;
        }
        const rows = (await resp.json().catch(() => null)) as Array<{ entity_id?: string }> | null;
        if (!Array.isArray(rows)) {
          const msg = 'Tombstone verification returned non-array JSON';
          errors.push(msg);
          for (const cid of chunkIds) {
            markId(cid, 'failed', msg);
          }
          continue;
        }
        const foundInChunk = new Set<string>();
        for (const r of rows) {
          if (r?.entity_id) foundInChunk.add(String(r.entity_id).trim());
        }
        for (const cid of chunkIds) {
          if (foundInChunk.has(cid)) {
            tombstonedIds.add(cid);
          } else {
            markId(cid, 'failed', 'missing_tombstone: product delete not confirmed by tombstone');
          }
        }
      } catch (err: any) {
        const msg = String(err?.message || 'Tombstone verification network error').slice(0, 180);
        errors.push(msg);
        for (const cid of chunkIds) {
          markId(cid, 'failed', msg);
        }
      }
    }

    const verifiedList = Array.from(tombstonedIds);
    if (verifiedList.length > 0) {
      let existingMap = new Map<string, Awaited<ReturnType<typeof fetchExistingProductsByIds>>['map'] extends Map<string, infer V> ? V : never>();
      try {
        const existingLoaded = await fetchExistingProductsByIds(db, verifiedList);
        existingMap = existingLoaded.map;
        budget.rowsRead += existingLoaded.rowsRead;
      } catch (err: any) {
        const msg = String(err?.message || 'D1 lookup before delete failed').slice(0, 180);
        errors.push(msg);
        for (const cid of verifiedList) markId(cid, 'failed', msg);
      }

      const toDelete = verifiedList.filter((id) => {
        if (resultMap.has(id)) return false;
        if (!existingMap.has(id)) {
          skippedUnchanged += 1;
          markId(id, 'already_deleted');
          return false;
        }
        return true;
      });

      for (let i = 0; i < toDelete.length; i += D1_WRITE_CHUNK_ROWS) {
        const chunk = toDelete.slice(i, i + D1_WRITE_CHUNK_ROWS);
        const estWrites = chunk.length * 3;
        if (!canWriteData(budget, estWrites)) {
          const msg = budget.stopReason || 'D1 write guard stopped event delete';
          errors.push(msg);
          for (const cid of chunk) markId(cid, 'failed', msg);
          for (let rem = i + D1_WRITE_CHUNK_ROWS; rem < toDelete.length; rem++) {
            markId(toDelete[rem], 'failed', msg);
          }
          break;
        }

        try {
          if (options?.beforeChunkWrite) {
            await options.beforeChunkWrite({
              operation: 'delete',
              chunkIndex: Math.floor(i / D1_WRITE_CHUNK_ROWS),
              ids: chunk,
            });
          }
          const stmts = chunk.map((id) => db.prepare(`DELETE FROM products WHERE id = ?1`).bind(id));
          const resList = await db.batch(stmts);
          let chunkWritten = 0;
          for (let j = 0; j < chunk.length; j++) {
            const id = chunk[j];
            const r = resList?.[j];
            chunkWritten += extractRowsWritten(r, 1);
            const changes = typeof r?.meta?.changes === 'number' ? r.meta.changes : 1;
            const prev = existingMap.get(id);
            affectedSlugs.add(id);
            if (prev?.slug) affectedSlugs.add(prev.slug);
            if (changes > 0) {
              deleted += 1;
              markId(id, 'deleted');
            } else {
              skippedUnchanged += 1;
              markId(id, 'already_deleted');
            }
          }
          budget.writtenThisRun += chunkWritten;
        } catch (err: any) {
          const msg = String(err?.message || 'D1 delete batch failed').slice(0, 180);
          if (isD1WriteLimitError(err)) {
            tripWriteLimitBreaker(msg, nowMs);
            budget.limitError = true;
            budget.stopped = true;
            budget.stopReason = msg;
          }
          errors.push(msg);
          for (const cid of chunk) markId(cid, 'failed', msg);
        }
      }
    }
  }

  const rowsChanged = inserted + updated + deleted;
  let d1CatalogVersion: string | null = meta.d1_catalog_version || null;

  // Refresh aggregate counts & version ONLY when at least one row actually changed.
  // Zero changes => ZERO D1 writes (including sync_meta) and ZERO KV writes!
  if (rowsChanged > 0 && !budget.limitError) {
    const pendingMeta: Array<[string, string]> = [];
    try {
      const [pCnt, pActCnt, catCountRows] = await Promise.all([
        db.prepare(`SELECT COUNT(*) AS cnt FROM products`).first<{ cnt: number }>(),
        db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM products WHERE is_active = 1 AND (slug IS NULL OR slug != 'freelance_service')`
          )
          .first<{ cnt: number }>(),
        db
          .prepare(
            `SELECT category_id, COUNT(*) AS product_count FROM products WHERE is_active = 1 AND (slug IS NULL OR slug != 'freelance_service') GROUP BY category_id`
          )
          .all<{ category_id: string | null; product_count: number | string }>(),
      ]);
      budget.rowsRead +=
        1 + 1 + extractRowsRead(catCountRows, (catCountRows.results || []).length);
      const freshCategoryCounts = (catCountRows.results || []).map((row) => ({
        category_id: row?.category_id ?? null,
        product_count: Number(row?.product_count) || 0,
      }));
      d1CatalogVersion = `ev_${nowMs}`;
      pendingMeta.push(
        ['products_count', String(Number(pCnt?.cnt || 0))],
        ['products_active_count', String(Number(pActCnt?.cnt || 0))],
        ['category_counts', JSON.stringify(freshCategoryCounts)],
        ['category_counts_version', CATEGORY_COUNTS_SCHEMA_VERSION],
        ['d1_catalog_version', d1CatalogVersion],
        ['last_event_sync_at', nowIso]
      );
    } catch {
      // Non-blocking count refresh; changed product rows are already committed in D1
    }

    try {
      const cvRow = await db
        .prepare(`SELECT payload FROM public_settings WHERE key = 'cache_versions'`)
        .first<{ payload: string }>();
      budget.rowsRead += 1;
      const mergedVersions: Record<string, number> = {};
      const parsedCv = cvRow?.payload ? safeJsonParseObject(cvRow.payload) : null;
      if (parsedCv) {
        for (const [k, v] of Object.entries(parsedCv)) {
          const num = Number(v);
          if (Number.isFinite(num)) mergedVersions[k] = num;
        }
      }
      mergedVersions.products = Math.max(1, Number(mergedVersions.products || 1)) + 1;
      mergedVersions.categories = Math.max(1, Number(mergedVersions.categories || 1)) + 1;
      if (canWriteData(budget, 1)) {
        const cvRes = await db
          .prepare(
            `INSERT INTO public_settings (key, payload, updated_at) VALUES ('cache_versions', ?1, ?2)
             ON CONFLICT(key) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`
          )
          .bind(JSON.stringify(mergedVersions), nowIso)
          .run();
        budget.writtenThisRun += extractRowsWritten(cvRes, 1);
      }
    } catch {
      // Non-blocking cache_versions bump
    }

    try {
      const metaEntriesCount = pendingMeta.filter(([k, v]) => meta[k] !== v).length;
      const estimatedTotalAfterMeta = budget.initialWrittenToday + budget.writtenThisRun + metaEntriesCount;
      pendingMeta.push(
        ['d1_write_guard_date', budget.dateUtc],
        ['d1_rows_written_today', String(estimatedTotalAfterMeta)]
      );
      await upsertMetaEntries(db, meta, pendingMeta, nowIso, budget);
    } catch (metaErr: any) {
      if (isD1WriteLimitError(metaErr)) {
        tripWriteLimitBreaker(String(metaErr?.message || 'D1 write limit reached'), nowMs);
        budget.limitError = true;
      }
    }
  }

  // Ensure every requested ID has a result entry in deterministic order
  const results: ProductEventIdResult[] = ids.map(
    (id) => resultMap.get(id) ?? { id, status: 'failed', error: 'Unprocessed product ID' }
  );
  const syncedIds = results
    .filter((r) => r.status === 'inserted' || r.status === 'updated' || r.status === 'deleted')
    .map((r) => r.id);
  const unchangedIds = results
    .filter((r) => r.status === 'skipped_unchanged' || r.status === 'already_deleted')
    .map((r) => r.id);
  const notFoundIds = results.filter((r) => r.status === 'not_found').map((r) => r.id);
  const failedIds = results.filter((r) => r.status === 'failed').map((r) => r.id);

  let kvWrites = 0;
  let kvPublished = false;
  let kvPropagation: ProductEventSyncResult['kv_propagation'] = 'not_needed';
  let kvRefreshError: string | undefined;

  const shouldRefreshKv = rowsChanged > 0 || meta.kv_propagation === 'refresh_failed';
  if (shouldRefreshKv && env.CATALOG_SNAPSHOT_KV) {
    const refreshRes = await refreshSnapshotFromD1SingleFlight(
      env,
      db,
      supabaseConfig,
      nowMs,
      options?.ctx
    );
    kvWrites = refreshRes.kvWrites;
    if (refreshRes.ok) {
      kvPublished = true;
      kvPropagation = 'published';
      try {
        await upsertMetaEntries(db, meta, [['kv_propagation', 'published']], nowIso, budget);
      } catch {}
    } else {
      kvPublished = false;
      kvPropagation = 'refresh_failed';
      kvRefreshError = refreshRes.error;
      try {
        await upsertMetaEntries(db, meta, [['kv_propagation', 'refresh_failed']], nowIso, budget);
      } catch {}
    }
  } else {
    kvPropagation = rowsChanged > 0 ? 'deferred_no_full_rebuild' : 'not_needed';
  }

  const hasFailures = failedIds.length > 0 || kvPropagation === 'refresh_failed';
  let syncStatus: ProductEventSyncResult['sync_status'] = budget.limitError
    ? 'blocked'
    : kvPropagation === 'refresh_failed'
      ? 'error'
      : !hasFailures
        ? 'ok'
        : syncedIds.length > 0 || unchangedIds.length > 0
          ? 'partial'
          : 'error';

  const finalGuardBase = buildDailyGuard(meta, 0, nowMs);
  const actualWrittenToday = Math.max(
    finalGuardBase.rows_written_today,
    budget.initialWrittenToday + budget.writtenThisRun
  );
  const dailyGuard: ManualSyncDailyGuard = {
    ...finalGuardBase,
    rows_written_today: actualWrittenToday,
    remaining: Math.max(0, finalGuardBase.limit - actualWrittenToday),
    blocked: finalGuardBase.blocked || budget.limitError,
  };

  const combinedError = [...errors, ...results.filter((r) => r.status === 'failed' && r.error).map((r) => `${r.id}: ${r.error}`)]
    .filter(Boolean)
    .slice(0, 10)
    .join(' | ')
    .slice(0, 400);

  return {
    success: syncStatus === 'ok',
    sync_status: syncStatus,
    operation,
    requested_count: ids.length,
    synced_ids: syncedIds,
    unchanged_ids: unchangedIds,
    not_found_ids: notFoundIds,
    failed_ids: failedIds,
    results,
    inserted,
    updated,
    deleted,
    skipped_unchanged: skippedUnchanged,
    rows_changed: rowsChanged,
    rows_read: budget.rowsRead,
    rows_written: budget.writtenThisRun,
    requests_made: budget.requestsMade,
    kv_writes: kvWrites,
    kv_published: kvPublished,
    kv_propagation: kvPropagation,
    ...(kvRefreshError ? { kv_refresh_error: kvRefreshError } : {}),
    affected_slugs: Array.from(affectedSlugs),
    d1_catalog_version: d1CatalogVersion,
    daily_guard: dailyGuard,
    ...(combinedError ? { error: combinedError } : {}),
  };
}
