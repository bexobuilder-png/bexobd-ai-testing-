import { supabase, isSupabaseConfigured } from './supabase';

export type ProductEventSyncOperation = 'upsert' | 'delete';

export interface ProductEventSyncOutcome {
  ok: boolean;
  disabled: boolean;
  operation: ProductEventSyncOperation;
  requestedIds: string[];
  syncedIds: string[];
  unchangedIds: string[];
  notFoundIds: string[];
  failedIds: string[];
  rowsRead: number;
  rowsWritten: number;
  kvWrites: number;
  kvPropagation: 'published' | 'refresh_failed' | 'not_needed' | 'deferred_no_full_rebuild' | 'not_run';
  requestsMade: number;
  error?: string;
  code?: string;
}

export const MAX_EVENT_SYNC_CHUNK_SIZE = 250;

/**
 * Verifies the actual deleted IDs returned by the `delete_products_with_tombstone` RPC.
 * Never treats `success: true` alone as proof that rows were deleted.
 */
export function extractConfirmedDeletedIdsFromRpc(
  rpcRes: unknown,
  requestedIds: string[]
): { deletedIds: string[]; deletedCount: number; ok: boolean; error?: string } {
  const requestedSet = new Set(requestedIds.map((id) => String(id).trim().toLowerCase()).filter(Boolean));
  if (!rpcRes || typeof rpcRes !== 'object') {
    return {
      deletedIds: [],
      deletedCount: 0,
      ok: false,
      error: 'Delete RPC returned an empty or invalid response.',
    };
  }
  const obj = rpcRes as {
    success?: unknown;
    error?: unknown;
    deleted_count?: unknown;
    deleted_ids?: unknown;
  };
  if (obj.success === false) {
    return {
      deletedIds: [],
      deletedCount: 0,
      ok: false,
      error: typeof obj.error === 'string' && obj.error.trim() ? obj.error : 'Delete RPC reported failure.',
    };
  }

  const rawDeletedIds = Array.isArray(obj.deleted_ids)
    ? obj.deleted_ids.map((id) => String(id ?? '').trim()).filter(Boolean)
    : [];
  const confirmed = rawDeletedIds.filter((id) => requestedSet.has(id.toLowerCase()));
  const rawCount =
    typeof obj.deleted_count === 'number' && Number.isFinite(obj.deleted_count)
      ? obj.deleted_count
      : confirmed.length;

  if (rawCount <= 0 || confirmed.length === 0) {
    return {
      deletedIds: [],
      deletedCount: 0,
      ok: false,
      error: 'কোনো প্রোডাক্ট ডিলিট হয়নি (Supabase deleted 0 rows)।',
    };
  }

  return {
    deletedIds: confirmed,
    deletedCount: Math.max(confirmed.length, rawCount),
    ok: true,
  };
}

function dedupeIds(ids: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of ids) {
    const id = String(raw ?? '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

export interface SyncChangedProductsOptions {
  fetchImpl?: typeof fetch;
  accessToken?: string;
}

/**
 * Sends ONLY the successfully changed product IDs to `POST /api/admin/catalog/sync-products`.
 * - Zero requests when `productIds` is empty (no-op / skipped-only batches).
 * - Batches up to 250 IDs per request (so a 100-product bulk action = 1 request).
 * - Uses the caller's Supabase access JWT only (never a service-role key).
 * - Never throws: preserves the already-confirmed Supabase save and reports failed IDs for manual retry.
 *   Note: Client-side retry state is session-only and is NOT durable across tab close.
 */
export async function syncChangedProductIds(
  operation: ProductEventSyncOperation,
  productIds: string[],
  options?: SyncChangedProductsOptions
): Promise<ProductEventSyncOutcome> {
  const uniqueIds = dedupeIds(productIds);
  if (uniqueIds.length === 0) {
    return {
      ok: true,
      disabled: false,
      operation,
      requestedIds: [],
      syncedIds: [],
      unchangedIds: [],
      notFoundIds: [],
      failedIds: [],
      rowsRead: 0,
      rowsWritten: 0,
      kvWrites: 0,
      kvPropagation: 'not_run',
      requestsMade: 0,
    };
  }

  const doFetch = options?.fetchImpl ?? fetch;
  let token = options?.accessToken;

  if (!token) {
    if (!isSupabaseConfigured()) {
      return {
        ok: false,
        disabled: true,
        operation,
        requestedIds: uniqueIds,
        syncedIds: [],
        unchangedIds: [],
        notFoundIds: [],
        failedIds: [],
        rowsRead: 0,
        rowsWritten: 0,
        kvWrites: 0,
        kvPropagation: 'not_run',
        requestsMade: 0,
        code: 'SUPABASE_NOT_CONFIGURED',
      };
    }
    try {
      const { data: sessionRes } = await supabase.auth.getSession();
      token = sessionRes?.session?.access_token;
    } catch {
      token = undefined;
    }
  }

  if (!token) {
    return {
      ok: false,
      disabled: false,
      operation,
      requestedIds: uniqueIds,
      syncedIds: [],
      unchangedIds: [],
      notFoundIds: [],
      failedIds: [...uniqueIds],
      rowsRead: 0,
      rowsWritten: 0,
      kvWrites: 0,
      kvPropagation: 'not_run',
      requestsMade: 0,
      error: 'Authentication token missing for D1 sync.',
      code: 'AUTH_MISSING',
    };
  }

  const syncedIds: string[] = [];
  const unchangedIds: string[] = [];
  const notFoundIds: string[] = [];
  const failedIds: string[] = [];
  const errors: string[] = [];
  let rowsRead = 0;
  let rowsWritten = 0;
  let kvWrites = 0;
  let requestsMade = 0;
  let disabled = false;
  let hasResponseError = false;
  let lastCode: string | undefined;
  let kvPropagation: ProductEventSyncOutcome['kvPropagation'] = 'not_run';

  for (let i = 0; i < uniqueIds.length; i += MAX_EVENT_SYNC_CHUNK_SIZE) {
    const chunk = uniqueIds.slice(i, i + MAX_EVENT_SYNC_CHUNK_SIZE);
    requestsMade += 1;

    try {
      const resp = await doFetch('/api/admin/catalog/sync-products', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          operation,
          ids: chunk,
        }),
      });

      const json = (await resp.json().catch(() => null)) as Record<string, any> | null;

      if (json?.code === 'CATALOG_EVENT_SYNC_DISABLED') {
        disabled = true;
        lastCode = 'CATALOG_EVENT_SYNC_DISABLED';
        kvPropagation = 'deferred_no_full_rebuild';
        // Kill-switch is intentionally off — do not spam retry warnings for the remaining chunks
        break;
      }

      if (!json || typeof json !== 'object') {
        hasResponseError = true;
        failedIds.push(...chunk);
        errors.push(`D1 sync failed (HTTP ${resp.status})`);
        continue;
      }

      const rawKvProp = json.kv_propagation;
      if (
        rawKvProp === 'published' ||
        rawKvProp === 'refresh_failed' ||
        rawKvProp === 'not_needed' ||
        rawKvProp === 'deferred_no_full_rebuild'
      ) {
        if (kvPropagation !== 'refresh_failed') {
          kvPropagation = rawKvProp;
        }
      } else if (kvPropagation === 'not_run') {
        kvPropagation = 'deferred_no_full_rebuild';
      }

      rowsRead += Number(json.rows_read) || 0;
      rowsWritten += Number(json.rows_written) || 0;
      kvWrites += Number(json.kv_writes) || 0;
      if (typeof json.code === 'string') lastCode = json.code;

      if (Array.isArray(json.synced_ids)) syncedIds.push(...json.synced_ids.map(String));
      if (Array.isArray(json.unchanged_ids)) unchangedIds.push(...json.unchanged_ids.map(String));
      if (Array.isArray(json.not_found_ids)) notFoundIds.push(...json.not_found_ids.map(String));

      const chunkFailedIds = Array.isArray(json.failed_ids)
        ? json.failed_ids.map((id) => String(id ?? '').trim()).filter(Boolean)
        : [];
      const syncStatusStr = typeof json.sync_status === 'string' ? json.sync_status : '';
      const chunkFailedByStatus =
        !resp.ok ||
        json.success !== true ||
        syncStatusStr === 'blocked' ||
        syncStatusStr === 'error' ||
        syncStatusStr === 'partial' ||
        rawKvProp === 'refresh_failed';

      if (chunkFailedIds.length > 0) {
        failedIds.push(...chunkFailedIds);
      } else if (chunkFailedByStatus) {
        failedIds.push(...chunk);
      }

      if (chunkFailedByStatus) {
        hasResponseError = true;
      }

      if (typeof json.error === 'string' && json.error.trim()) {
        errors.push(json.error.trim());
      } else if (chunkFailedByStatus) {
        errors.push(
          rawKvProp === 'refresh_failed'
            ? 'Public snapshot refresh failed after D1 sync.'
            : `D1 sync failed (HTTP ${resp.status}, status: ${syncStatusStr || 'error'})`
        );
      }
    } catch (err: any) {
      hasResponseError = true;
      failedIds.push(...chunk);
      errors.push(err?.message || 'Network error while contacting D1 sync endpoint');
    }
  }

  const dedupedFailed = dedupeIds(failedIds);
  const ok = !disabled && !hasResponseError && dedupedFailed.length === 0;

  return {
    ok,
    disabled,
    operation,
    requestedIds: uniqueIds,
    syncedIds: dedupeIds(syncedIds),
    unchangedIds: dedupeIds(unchangedIds),
    notFoundIds: dedupeIds(notFoundIds),
    failedIds: dedupedFailed,
    rowsRead,
    rowsWritten,
    kvWrites,
    kvPropagation,
    requestsMade,
    ...(errors.length > 0 ? { error: errors.join(' | ').slice(0, 320) } : {}),
    ...(lastCode ? { code: lastCode } : {}),
  };
}

/**
 * Retries ONLY the product IDs that failed during a previous `syncChangedProductIds` call.
 */
export async function retryFailedProductSync(
  previous: ProductEventSyncOutcome,
  options?: SyncChangedProductsOptions
): Promise<ProductEventSyncOutcome> {
  if (!previous || previous.failedIds.length === 0) {
    return {
      ok: true,
      disabled: previous?.disabled ?? false,
      operation: previous?.operation ?? 'upsert',
      requestedIds: [],
      syncedIds: [],
      unchangedIds: [],
      notFoundIds: [],
      failedIds: [],
      rowsRead: 0,
      rowsWritten: 0,
      kvWrites: 0,
      kvPropagation: previous?.kvPropagation ?? 'not_run',
      requestsMade: 0,
    };
  }
  return syncChangedProductIds(previous.operation, previous.failedIds, options);
}
