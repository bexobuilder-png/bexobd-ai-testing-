import { supabase, isSupabaseConfigured } from './supabase';
import {
  ADMIN_STATIC_STALE_TIME_MS,
  dedupeInFlight,
  queryClient,
  QUERY_KEYS,
} from './queryClient';
import {
  clearCloudflarePublicSettingsMemo,
  fetchCloudflarePublicSettings,
} from './cloudflareCatalogClient';

export type CacheVersionKey =
  | 'products'
  | 'categories'
  | 'banners'
  | 'delivery'
  | 'video_settings';

export type CacheVersionsMap = Partial<Record<CacheVersionKey, number>>;

interface StoredVersionedEntry<T> {
  version: number;
  savedAt: number;
  data: T;
}

const DATA_STORAGE_PREFIX = 'bexo_vcache_data_v2_';
const VERSIONS_MAP_STORAGE_KEY = 'bexo_cache_versions_map_v1';
const PRODUCTS_MUTATION_TS_KEY = 'bexo_products_mutation_ts_v1';
const ALL_VERSION_KEYS: CacheVersionKey[] = [
  'products',
  'categories',
  'banners',
  'delivery',
  'video_settings',
];

function loadStoredRemoteVersions(): { map: CacheVersionsMap | null; fetchedAt: number } {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { map: null, fetchedAt: 0 };
    }
    const raw = window.localStorage.getItem(VERSIONS_MAP_STORAGE_KEY);
    if (!raw) return { map: null, fetchedAt: 0 };
    const parsed = JSON.parse(raw) as { map?: CacheVersionsMap; fetchedAt?: number };
    if (parsed && parsed.map && typeof parsed.map === 'object' && typeof parsed.fetchedAt === 'number') {
      return { map: parsed.map, fetchedAt: parsed.fetchedAt };
    }
  } catch {
    // ignore storage errors
  }
  return { map: null, fetchedAt: 0 };
}

function saveStoredRemoteVersions(map: CacheVersionsMap | null, fetchedAt: number): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (!map) {
      window.localStorage.removeItem(VERSIONS_MAP_STORAGE_KEY);
    } else {
      window.localStorage.setItem(VERSIONS_MAP_STORAGE_KEY, JSON.stringify({ map, fetchedAt }));
    }
  } catch {
    // ignore storage errors
  }
}

const initialStoredVersions = loadStoredRemoteVersions();
let sessionRemoteVersions: CacheVersionsMap | null = initialStoredVersions.map;
let sessionVersionsFetchedAt = initialStoredVersions.fetchedAt;
let lastProductsMutationAt = 0;
let realtimeSyncPaused = false;
const memoryDataCache = new Map<string, StoredVersionedEntry<any>>();
const syncPauseListeners = new Set<(paused: boolean) => void>();

export function getLastProductsMutationAt(): number {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = Number(window.localStorage.getItem(PRODUCTS_MUTATION_TS_KEY) || 0);
      if (Number.isFinite(raw) && raw > lastProductsMutationAt) {
        lastProductsMutationAt = raw;
      }
    }
  } catch {
    // ignore storage errors
  }
  return lastProductsMutationAt;
}

function recordProductsMutationPulse(broadcast = true): void {
  const now = Date.now();
  lastProductsMutationAt = now;
  sessionVersionsFetchedAt = 0;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(PRODUCTS_MUTATION_TS_KEY, String(now));
    }
  } catch {
    // ignore storage errors
  }
  if (broadcast && typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    try {
      const ch = new BroadcastChannel('bexo_cache_sync_v1');
      ch.postMessage({ type: 'products_mutated', ts: now });
      ch.close();
    } catch {
      // ignore BroadcastChannel errors
    }
  }
}

if (typeof window !== 'undefined') {
  const handleExternalProductMutation = (ts?: number) => {
    const stamp = typeof ts === 'number' && Number.isFinite(ts) ? ts : Date.now();
    if (stamp > lastProductsMutationAt) {
      lastProductsMutationAt = stamp;
    }
    sessionRemoteVersions = null;
    sessionVersionsFetchedAt = 0;
    memoryDataCache.delete('products');
    try {
      window.localStorage?.removeItem(`${DATA_STORAGE_PREFIX}products`);
    } catch {
      // ignore
    }
    queryClient.removeQueries({ queryKey: QUERY_KEYS.cacheVersions });
    window.dispatchEvent(new CustomEvent('bexo_versioned_cache_invalidated', { detail: { key: 'products' } }));
    window.dispatchEvent(new Event('bexo_products_updated'));
  };

  window.addEventListener('storage', (e: StorageEvent) => {
    if (e.key === PRODUCTS_MUTATION_TS_KEY && e.newValue) {
      const parsed = Number(e.newValue);
      handleExternalProductMutation(Number.isFinite(parsed) ? parsed : Date.now());
    }
  });

  if ('BroadcastChannel' in window) {
    try {
      const syncChannel = new BroadcastChannel('bexo_cache_sync_v1');
      syncChannel.onmessage = (ev: MessageEvent) => {
        if (ev?.data?.type === 'products_mutated') {
          handleExternalProductMutation(ev.data.ts);
        }
      };
    } catch {
      // ignore
    }
  }
}

export function isRealtimeSyncPaused(): boolean {
  return realtimeSyncPaused;
}

export function setRealtimeSyncPaused(paused: boolean): void {
  realtimeSyncPaused = Boolean(paused);
  syncPauseListeners.forEach((cb) => {
    try {
      cb(realtimeSyncPaused);
    } catch {
      // ignore listener errors
    }
  });
}

export function subscribeRealtimeSyncPaused(listener: (paused: boolean) => void): () => void {
  syncPauseListeners.add(listener);
  return () => {
    syncPauseListeners.delete(listener);
  };
}

function safeGetLocalStorage(key: string): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetLocalStorage(key: string, value: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

function safeRemoveLocalStorage(key: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.removeItem(key);
  } catch {
    // Ignore errors
  }
}

// Persist cache_versions in localStorage and enforce a 15-minute cooldown between remote checks
// (realtime UPDATE events, BroadcastChannel, and local mutations still invalidate immediately).
export const SESSION_VERSIONS_TTL_MS = 15 * 60 * 1000;
export const DEFAULT_VERSIONED_DATA_TTL_MS = 60 * 60 * 1000;

export function getAggregateCacheVersion(map: CacheVersionsMap | null): number | null {
  if (!map) return null;
  const values = Object.values(map)
    .map((v) => Number(v))
    .filter((v) => Number.isFinite(v) && v > 0);
  if (values.length === 0) return null;
  return Math.max(...values);
}

/**
 * Fetches `cache_versions` at most once every 15 minutes (persisted in localStorage).
 * Never fetches while bulk import pause is active unless forceRefresh is explicitly passed.
 */
export async function getRemoteCacheVersions(forceRefresh = false): Promise<CacheVersionsMap | null> {
  if (!isSupabaseConfigured()) return null;

  const age = Date.now() - sessionVersionsFetchedAt;
  if (!forceRefresh && sessionRemoteVersions !== null && age < SESSION_VERSIONS_TTL_MS) {
    return sessionRemoteVersions;
  }

  // Respect React Query 5-minute staleTime on normal reads when already hydrated and NOT invalidated
  if (!forceRefresh) {
    const rqCached = queryClient.getQueryData<CacheVersionsMap>(QUERY_KEYS.cacheVersions);
    const rqState = queryClient.getQueryState(QUERY_KEYS.cacheVersions);
    if (
      rqCached &&
      rqState &&
      !rqState.isInvalidated &&
      rqState.dataUpdatedAt &&
      Date.now() - rqState.dataUpdatedAt < ADMIN_STATIC_STALE_TIME_MS
    ) {
      sessionRemoteVersions = rqCached;
      sessionVersionsFetchedAt = rqState.dataUpdatedAt;
      return rqCached;
    }
  }

  return dedupeInFlight(forceRefresh ? 'cache_versions_force' : 'cache_versions_once', async () => {
    try {
      // Primary: Cloudflare D1 public-settings (zero Supabase REST egress on public visits)
      const cfPayload = await fetchCloudflarePublicSettings(forceRefresh);
      if (cfPayload && cfPayload.versions && Object.keys(cfPayload.versions).length > 0) {
        const map: CacheVersionsMap = {};
        for (const k of ALL_VERSION_KEYS) {
          const v = Number(cfPayload.versions[k]);
          if (Number.isFinite(v)) {
            map[k] = v;
          }
        }
        if (Object.keys(map).length > 0) {
          sessionRemoteVersions = map;
          sessionVersionsFetchedAt = Date.now();
          saveStoredRemoteVersions(map, sessionVersionsFetchedAt);
          queryClient.setQueryData(QUERY_KEYS.cacheVersions, map);
          return map;
        }
      }

      return sessionRemoteVersions;
    } catch {
      return sessionRemoteVersions;
    }
  });
}

/**
 * Reads a locally stored versioned cache entry (synchronous, safe against storage errors).
 */
export function getLocalVersionedEntry<T>(key: CacheVersionKey): StoredVersionedEntry<T> | null {
  const mem = memoryDataCache.get(key);
  if (mem) return mem as StoredVersionedEntry<T>;

  const raw = safeGetLocalStorage(`${DATA_STORAGE_PREFIX}${key}`);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as StoredVersionedEntry<T>;
    if (parsed && typeof parsed === 'object' && 'data' in parsed) {
      memoryDataCache.set(key, parsed);
      return parsed;
    }
  } catch {
    safeRemoveLocalStorage(`${DATA_STORAGE_PREFIX}${key}`);
  }
  return null;
}

/**
 * Writes data + version into memory and localStorage.
 */
export function setLocalVersionedEntry<T>(
  key: CacheVersionKey,
  data: T,
  version?: number
): void {
  const resolvedVersion =
    typeof version === 'number' && version > 0
      ? version
      : sessionRemoteVersions?.[key] ?? getLocalVersionedEntry(key)?.version ?? 1;

  const entry: StoredVersionedEntry<T> = {
    version: resolvedVersion,
    savedAt: Date.now(),
    data,
  };

  memoryDataCache.set(key, entry);
  safeSetLocalStorage(`${DATA_STORAGE_PREFIX}${key}`, JSON.stringify(entry));
}

/**
 * Version-checked cache loader:
 * Checks `cache_versions` at most once per 15 minutes (persisted in localStorage),
 * and only runs `fetcher` when remote version actually differs from local version.
 */
export async function getVersionedCachedDataset<T>(
  key: CacheVersionKey,
  fetcher: () => Promise<T>,
  options?: {
    forceRefresh?: boolean;
    validate?: (data: T) => boolean;
    fallbackMaxAgeMs?: number;
    maxTrustedAgeMs?: number;
  }
): Promise<T> {
  const forceRefresh = Boolean(options?.forceRefresh);
  const validate = options?.validate ?? ((d: T) => d !== null && d !== undefined);
  const fallbackMaxAgeMs = options?.fallbackMaxAgeMs ?? DEFAULT_VERSIONED_DATA_TTL_MS;
  const maxTrustedAgeMs = options?.maxTrustedAgeMs ?? DEFAULT_VERSIONED_DATA_TTL_MS;

  const localEntry = getLocalVersionedEntry<T>(key);
  const hasValidLocal = Boolean(localEntry && validate(localEntry.data));
  const localWithinTrustedAge = Boolean(
    localEntry && Number.isFinite(localEntry.savedAt) && Date.now() - localEntry.savedAt < maxTrustedAgeMs
  );

  const versionsFresh =
    sessionRemoteVersions !== null && Date.now() - sessionVersionsFetchedAt < SESSION_VERSIONS_TTL_MS;
  if (!forceRefresh && hasValidLocal && localWithinTrustedAge && versionsFresh) {
    const knownRemote = sessionRemoteVersions![key];
    if (knownRemote === undefined || localEntry!.version === knownRemote) {
      return localEntry!.data;
    }
  }

  return dedupeInFlight(`vcache_load_${key}_${forceRefresh ? 'force' : 'normal'}`, async () => {
    const remoteMap = await getRemoteCacheVersions(forceRefresh);
    const remoteVersion = remoteMap?.[key];

    if (!forceRefresh && hasValidLocal) {
      if (remoteVersion !== undefined && localEntry!.version === remoteVersion) {
        return localEntry!.data;
      }
      if (remoteVersion === undefined && Date.now() - localEntry!.savedAt < fallbackMaxAgeMs) {
        return localEntry!.data;
      }
    }

    try {
      const freshData = await fetcher();
      const targetVersion = remoteVersion ?? (hasValidLocal ? localEntry!.version : 1);
      if (validate(freshData)) {
        setLocalVersionedEntry(key, freshData, targetVersion);
      }
      return freshData;
    } catch (err) {
      if (hasValidLocal) {
        return localEntry!.data;
      }
      throw err;
    }
  });
}

/**
 * Refreshes local cached version once after a mutation (or bulk import completion).
 * Falls back to single upsert if DB statement trigger is not installed.
 */
export async function refreshCacheVersionAfterMutation(
  key: CacheVersionKey,
  options?: { skipQueryInvalidation?: boolean; skipEventDispatch?: boolean }
): Promise<void> {
  const prevVersion = Number(sessionRemoteVersions?.[key] ?? getLocalVersionedEntry(key)?.version ?? 0);
  memoryDataCache.delete(key);
  safeRemoveLocalStorage(`${DATA_STORAGE_PREFIX}${key}`);

  if (key === 'categories') {
    safeRemoveLocalStorage('bexo_categories_minimal_cache_v1');
  }

  if (key === 'products') {
    recordProductsMutationPulse(true);
    sessionRemoteVersions = null;
    sessionVersionsFetchedAt = 0;
    saveStoredRemoteVersions(null, 0);
    queryClient.removeQueries({ queryKey: QUERY_KEYS.cacheVersions });
  }

  if (!options?.skipQueryInvalidation) {
    if (key === 'categories') {
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.categories });
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.subcategories });
    } else if (key === 'products') {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'category_counts'] });
    }
  }

  if (typeof window !== 'undefined' && !realtimeSyncPaused && !options?.skipEventDispatch) {
    window.dispatchEvent(new CustomEvent('bexo_versioned_cache_invalidated', { detail: { key } }));
  }

  clearCloudflarePublicSettingsMemo();

  if (!isSupabaseConfigured()) return;

  try {
    const updatedMap = await getRemoteCacheVersions(true);
    const afterVersion = Number(updatedMap?.[key] ?? 0);

    if (afterVersion <= prevVersion) {
      const nextVer = Math.max(prevVersion, afterVersion, 1) + 1;
      const { error } = await supabase
        .from('cache_versions')
        .upsert({ key, version: nextVer, updated_at: new Date().toISOString() }, { onConflict: 'key' });
      if (!error) {
        if (!sessionRemoteVersions) sessionRemoteVersions = {};
        sessionRemoteVersions[key] = nextVer;
        sessionVersionsFetchedAt = Date.now();
        saveStoredRemoteVersions(sessionRemoteVersions, sessionVersionsFetchedAt);
        queryClient.setQueryData(QUERY_KEYS.cacheVersions, { ...sessionRemoteVersions });
      }
    }
    // Phase 3: Automatic client-triggered sync removed to stop uncontrolled Supabase egress.
  } catch {
    // Ignore transient network or permission errors
  }
}

export async function bumpRemoteCacheVersion(key: CacheVersionKey): Promise<void> {
  if (key === 'products' || key === 'categories') {
    await refreshCacheVersionAfterMutation(key);
    return;
  }

  clearCloudflarePublicSettingsMemo();

  const currentRemote = sessionRemoteVersions?.[key];
  const currentLocal = getLocalVersionedEntry(key)?.version;
  const nextVersion = Math.max(Number(currentRemote || 0), Number(currentLocal || 0), 1) + 1;

  if (!sessionRemoteVersions) sessionRemoteVersions = {};
  sessionRemoteVersions[key] = nextVersion;
  saveStoredRemoteVersions(sessionRemoteVersions, sessionVersionsFetchedAt || Date.now());
  queryClient.setQueryData(QUERY_KEYS.cacheVersions, { ...sessionRemoteVersions });

  const existing = getLocalVersionedEntry(key);
  if (existing) {
    setLocalVersionedEntry(key, existing.data, nextVersion);
  }

  if (!isSupabaseConfigured()) return;

  try {
    await supabase
      .from('cache_versions')
      .upsert({ key, version: nextVersion }, { onConflict: 'key' });
    // Phase 3: Automatic client-triggered sync removed to stop uncontrolled Supabase egress.
  } catch {
    // Ignore if user lacks permission
  }
}

function invalidateMatchingReactQueries(key: CacheVersionKey): void {
  if (key === 'banners') {
    void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.homeSliders });
  } else if (key === 'video_settings') {
    void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.siteAnnouncement });
    void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.siteSocialSettings });
  } else if (key === 'categories') {
    safeRemoveLocalStorage('bexo_categories_minimal_cache_v1');
    void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.categories });
    void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.subcategories });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'category_counts'] });
  } else if (key === 'products') {
    void queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'category_counts'] });
  }
}

export function invalidateVersionedCache(
  key: CacheVersionKey,
  options?: { skipQueryInvalidation?: boolean; skipEventDispatch?: boolean }
): void {
  memoryDataCache.delete(key);
  safeRemoveLocalStorage(`${DATA_STORAGE_PREFIX}${key}`);
  if (key === 'categories') {
    safeRemoveLocalStorage('bexo_categories_minimal_cache_v1');
  }
  if (key === 'products' && !realtimeSyncPaused) {
    recordProductsMutationPulse(false);
    sessionVersionsFetchedAt = 0;
    void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.cacheVersions });
  }
  if (!options?.skipQueryInvalidation) {
    invalidateMatchingReactQueries(key);
  }
  if (typeof window !== 'undefined' && !realtimeSyncPaused && !options?.skipEventDispatch) {
    window.dispatchEvent(new CustomEvent('bexo_versioned_cache_invalidated', { detail: { key } }));
  }
}

/**
 * Called by realtime listener if `cache_versions` receives an UPDATE event.
 * Returns true ONLY if the remote version strictly increased.
 */
export function applyRealtimeCacheVersionUpdate(key: string, newVersion: number): boolean {
  const typedKey = key as CacheVersionKey;
  if (!ALL_VERSION_KEYS.includes(typedKey)) return false;

  const currentKnown = Math.max(
    Number(sessionRemoteVersions?.[typedKey] || 0),
    Number(getLocalVersionedEntry(typedKey)?.version || 0)
  );

  if (newVersion > currentKnown) {
    const now = Date.now();
    if (!sessionRemoteVersions) sessionRemoteVersions = {};
    sessionRemoteVersions[typedKey] = newVersion;
    sessionVersionsFetchedAt = now;
    saveStoredRemoteVersions(sessionRemoteVersions, now);
    queryClient.setQueryData(QUERY_KEYS.cacheVersions, { ...sessionRemoteVersions });
    memoryDataCache.delete(typedKey);
    safeRemoveLocalStorage(`${DATA_STORAGE_PREFIX}${typedKey}`);
    if (typedKey === 'categories') {
      safeRemoveLocalStorage('bexo_categories_minimal_cache_v1');
    }
    invalidateMatchingReactQueries(typedKey);
    return true;
  }
  return false;
}
