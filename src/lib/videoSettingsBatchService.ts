import { supabase, isSupabaseConfigured } from './supabase';
import { dedupeInFlight } from './queryClient';
import { fetchCloudflarePublicSettings } from './cloudflareCatalogClient';
import {
  getVersionedCachedDataset,
  getLocalVersionedEntry,
  setLocalVersionedEntry,
  bumpRemoteCacheVersion,
  getRemoteCacheVersions,
} from './versionedCache';

export interface BatchedVideoSettingRow {
  id: string;
  youtube_url: string;
  premium_group_url: string;
  premium_price: number;
  updated_at: string;
}

const STATIC_VIDEO_SETTING_IDS = [
  'site_social_settings',
  'homepage_about_video',
  'telegram_support',
  'whatsapp_support',
  'site_entry_popup',
  'site_announcement_ticker',
  'add_account_options',
  'global_payment_settings',
  'passive_income_settings',
  'ecommerce_website_packages',
  'ecommerce_website_config',
  'category_groups_config',
  'course',
];

type VideoSettingsBatchMap = Record<string, BatchedVideoSettingRow>;

const LEARNING_VIDEOS_STORAGE_KEY = 'bexo_learning_videos_vcache_v1';

interface StoredLearningVideosEntry {
  version: number;
  savedAt: number;
  data: BatchedVideoSettingRow[];
}

let memoryLearningVideos: StoredLearningVideosEntry | null = null;

function readStoredLearningVideos(): StoredLearningVideosEntry | null {
  if (memoryLearningVideos) return memoryLearningVideos;
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(LEARNING_VIDEOS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredLearningVideosEntry;
    if (parsed && Array.isArray(parsed.data)) {
      memoryLearningVideos = parsed;
      return parsed;
    }
  } catch {
    // ignore storage parse error
  }
  return null;
}

function writeStoredLearningVideos(data: BatchedVideoSettingRow[], version?: number): void {
  const existing = readStoredLearningVideos();
  const entry: StoredLearningVideosEntry = {
    version: typeof version === 'number' && version > 0 ? version : existing?.version ?? 1,
    savedAt: Date.now(),
    data,
  };
  memoryLearningVideos = entry;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(LEARNING_VIDEOS_STORAGE_KEY, JSON.stringify(entry));
    }
  } catch {
    // ignore quota error
  }
}

export function invalidateLearningVideoBatchCache(): void {
  memoryLearningVideos = null;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(LEARNING_VIDEOS_STORAGE_KEY);
    }
  } catch {
    // ignore storage error
  }
}

/**
 * Fetches static public config rows from `video_settings` in ONE batched query,
 * excluding `lv_%` learning videos so Dashboard / Landing / Popup never pull course catalogs.
 */
export async function getBatchedVideoSettingsMap(
  forceRefresh = false
): Promise<VideoSettingsBatchMap> {
  if (!isSupabaseConfigured()) {
    return getLocalVersionedEntry<VideoSettingsBatchMap>('video_settings')?.data || {};
  }

  return getVersionedCachedDataset<VideoSettingsBatchMap>(
    'video_settings',
    async () => {
      // Primary: Cloudflare D1 public-settings (zero Supabase egress)
      const cfPayload = await fetchCloudflarePublicSettings(forceRefresh);
      if (cfPayload?.settings && typeof cfPayload.settings === 'object') {
        const map: VideoSettingsBatchMap = {};
        for (const id of STATIC_VIDEO_SETTING_IDS) {
          const row = cfPayload.settings[id];
          if (row && typeof row === 'object') {
            map[id] = {
              id,
              youtube_url: row.youtube_url || '',
              premium_group_url: row.premium_group_url || '',
              premium_price: Number(row.premium_price) || 0,
              updated_at: row.updated_at || '',
            };
          }
        }
        if (Object.keys(map).length > 0) {
          return map;
        }
      }

      // Public read path: never fall back to direct Supabase video_settings reads.
      return getLocalVersionedEntry<VideoSettingsBatchMap>('video_settings')?.data || {};
    },
    {
      forceRefresh,
      validate: (d) => Boolean(d && typeof d === 'object' && Object.keys(d).length > 0),
    }
  );
}

export async function getBatchedVideoSettingRow(
  id: string,
  forceRefresh = false
): Promise<BatchedVideoSettingRow | null> {
  const map = await getBatchedVideoSettingsMap(forceRefresh);
  return map[id] || null;
}

/**
 * Fetches ONLY `lv_%` learning video rows in their own dedicated cache,
 * synced against `cache_versions.video_settings`.
 */
export async function getBatchedLearningVideoRows(
  forceRefresh = false
): Promise<BatchedVideoSettingRow[]> {
  const localEntry = readStoredLearningVideos();

  if (!isSupabaseConfigured()) {
    return localEntry?.data || [];
  }

  return dedupeInFlight(
    `learning_videos_rows_${forceRefresh ? 'force' : 'normal'}`,
    async () => {
      const remoteVersions = await getRemoteCacheVersions(false);
      const remoteVersion = remoteVersions?.video_settings;

      if (!forceRefresh && localEntry) {
        if (remoteVersion !== undefined && localEntry.version === remoteVersion) {
          return localEntry.data;
        }
        if (remoteVersion === undefined && Date.now() - localEntry.savedAt < 60 * 60 * 1000) {
          return localEntry.data;
        }
      }

      const { data, error } = await supabase
        .from('video_settings')
        .select('id, youtube_url, premium_group_url, premium_price, updated_at')
        .like('id', 'lv_%')
        .order('updated_at', { ascending: false });

      if (error) {
        console.warn('[videoSettingsBatch] Learning videos fetch failed:', error.message);
        return localEntry?.data || [];
      }

      const rows: BatchedVideoSettingRow[] = (data || [])
        .filter((row: any) => Boolean(row?.id))
        .map((row: any) => ({
          id: row.id,
          youtube_url: row.youtube_url || '',
          premium_group_url: row.premium_group_url || '',
          premium_price: Number(row.premium_price) || 0,
          updated_at: row.updated_at || '',
        }))
        .sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));

      writeStoredLearningVideos(rows, remoteVersion ?? localEntry?.version ?? 1);
      return rows;
    }
  );
}

/**
 * Updates a row inside the appropriate cache immediately and bumps `cache_versions.video_settings`.
 */
export async function upsertVideoSettingInBatchCache(
  row: BatchedVideoSettingRow
): Promise<void> {
  if (row.id.startsWith('lv_')) {
    const existingList = readStoredLearningVideos()?.data || [];
    const nextList = [row, ...existingList.filter((item) => item.id !== row.id)].sort((a, b) =>
      (b.updated_at || '').localeCompare(a.updated_at || '')
    );
    writeStoredLearningVideos(nextList);
    await bumpRemoteCacheVersion('video_settings');
    return;
  }

  const existing = getLocalVersionedEntry<VideoSettingsBatchMap>('video_settings')?.data || {};
  const nextMap: VideoSettingsBatchMap = {
    ...existing,
    [row.id]: row,
  };
  setLocalVersionedEntry('video_settings', nextMap);
  await bumpRemoteCacheVersion('video_settings');
}

export async function removeVideoSettingFromBatchCache(id: string): Promise<void> {
  if (id.startsWith('lv_')) {
    const existingList = readStoredLearningVideos()?.data || [];
    const nextList = existingList.filter((item) => item.id !== id);
    writeStoredLearningVideos(nextList);
    await bumpRemoteCacheVersion('video_settings');
    return;
  }

  const existing = getLocalVersionedEntry<VideoSettingsBatchMap>('video_settings')?.data || {};
  if (id in existing) {
    const nextMap: VideoSettingsBatchMap = { ...existing };
    delete nextMap[id];
    setLocalVersionedEntry('video_settings', nextMap);
  }
  await bumpRemoteCacheVersion('video_settings');
}
