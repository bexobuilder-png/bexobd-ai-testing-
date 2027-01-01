import { supabase } from './supabase';
import { dedupeInFlight, queryClient, QUERY_KEYS } from './queryClient';
import {
  getBatchedVideoSettingRow,
  upsertVideoSettingInBatchCache,
} from './videoSettingsBatchService';
import { syncPublicSettingToEdge } from './entryPopupService';

export interface AnnouncementConfig {
  text: string;
  speed_seconds: number; // e.g. 38s for smooth, comfortable reading
  is_active: boolean;
  badge_text: string;
  bg_gradient?: string;
  updated_at?: string;
}

export const DEFAULT_ANNOUNCEMENT_CONFIG: AnnouncementConfig = {
  text: 'বেক্সো বিডিতে আপনাকে স্বাগতম। আপনার ড্রপশিপিং এবং রিসেলিং যাত্রা শুরু করুন বেক্সো বিডির সাথে। দেশ সেরা পাইকারি মূল্যে পণ্য সংগ্রহ করে আজই শুরু করুন আপনার ব্যবসা।',
  speed_seconds: 38,
  is_active: true,
  badge_text: 'ঘোষণা',
  bg_gradient: 'from-amber-600 via-orange-500 to-amber-600',
  updated_at: new Date().toISOString()
};

const DB_KEY = 'site_announcement_ticker';
const CACHE_KEY = 'bexo_announcement_ticker_cache_v2';
let memoryAnnouncementCache: AnnouncementConfig | null = null;

export function getCachedAnnouncement(): AnnouncementConfig {
  if (memoryAnnouncementCache !== null) {
    return memoryAnnouncementCache;
  }
  if (typeof window !== 'undefined') {
    try {
      const stored = localStorage.getItem(CACHE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed && typeof parsed.text === 'string' && parsed.text.trim()) {
          memoryAnnouncementCache = parsed;
          return parsed;
        }
      }
    } catch (e) {
      console.warn('Failed reading announcement cache:', e);
    }
  }
  return DEFAULT_ANNOUNCEMENT_CONFIG;
}

function setCachedAnnouncement(config: AnnouncementConfig) {
  memoryAnnouncementCache = config;
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(config));
    } catch (e) {
      console.warn('Failed writing announcement cache:', e);
    }
  }
}

function notifyAnnouncementUpdate(updated?: AnnouncementConfig) {
  if (updated) {
    queryClient.setQueryData(QUERY_KEYS.siteAnnouncement, updated);
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bexo_announcement_updated'));
  }
  void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.siteAnnouncement });
}

/**
 * Fetch announcement configuration from batched versioned cache
 */
export async function getSiteAnnouncement(forceRefresh = false): Promise<AnnouncementConfig> {
  const shouldForce = forceRefresh === true;
  if (!shouldForce && memoryAnnouncementCache !== null) {
    return memoryAnnouncementCache;
  }

  const dedupeKey = shouldForce ? 'site_announcement_ticker_force' : 'site_announcement_ticker';
  return dedupeInFlight(dedupeKey, async () => {
    try {
      const data = await getBatchedVideoSettingRow(DB_KEY, shouldForce);

      if (data && data.premium_group_url) {
        try {
          const parsed = JSON.parse(data.premium_group_url);
          if (parsed && typeof parsed.text === 'string') {
            const config: AnnouncementConfig = {
              text: parsed.text.trim() || DEFAULT_ANNOUNCEMENT_CONFIG.text,
              speed_seconds: Math.max(10, Math.min(120, Number(parsed.speed_seconds) || 38)),
              is_active: parsed.is_active ?? true,
              badge_text: parsed.badge_text || DEFAULT_ANNOUNCEMENT_CONFIG.badge_text,
              bg_gradient: parsed.bg_gradient || DEFAULT_ANNOUNCEMENT_CONFIG.bg_gradient,
              updated_at: data.updated_at || new Date().toISOString()
            };
            setCachedAnnouncement(config);
            return config;
          }
        } catch (parseErr) {
          console.warn('Failed parsing announcement DB JSON:', parseErr);
        }
      }

      if (data === null) {
        setCachedAnnouncement(DEFAULT_ANNOUNCEMENT_CONFIG);
        return DEFAULT_ANNOUNCEMENT_CONFIG;
      }
    } catch (err) {
      console.error('Error fetching site announcement from DB:', err);
    }

    return getCachedAnnouncement();
  });
}

/**
 * Save site announcement settings to database and notify subscribers
 */
export async function saveSiteAnnouncement(newConfig: Partial<AnnouncementConfig>): Promise<AnnouncementConfig> {
  const current = await getSiteAnnouncement();
  const updated: AnnouncementConfig = {
    ...current,
    ...newConfig,
    speed_seconds: Math.max(10, Math.min(120, Number(newConfig.speed_seconds ?? current.speed_seconds) || 38)),
    updated_at: new Date().toISOString()
  };

  const payload = JSON.stringify(updated);
  const { error } = await supabase
    .from('video_settings')
    .upsert({
      id: DB_KEY,
      youtube_url: 'site_announcement',
      premium_group_url: payload,
      premium_price: updated.speed_seconds,
      updated_at: updated.updated_at
    });

  if (error) {
    console.error('Failed to save announcement to Supabase:', error);
    throw error;
  }

  setCachedAnnouncement(updated);

  await upsertVideoSettingInBatchCache({
    id: DB_KEY,
    youtube_url: 'site_announcement',
    premium_group_url: payload,
    premium_price: updated.speed_seconds,
    updated_at: updated.updated_at || new Date().toISOString(),
  });

  await syncPublicSettingToEdge(DB_KEY);

  notifyAnnouncementUpdate(updated);
  return updated;
}
