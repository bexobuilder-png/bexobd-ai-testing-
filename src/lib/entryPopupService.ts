import { supabase, isSupabaseConfigured } from './supabase';
import { dedupeInFlight } from './queryClient';
import {
  getBatchedVideoSettingRow,
  upsertVideoSettingInBatchCache,
} from './videoSettingsBatchService';
import { fetchCloudflarePublicSettings, clearCloudflarePublicSettingsMemo } from './cloudflareCatalogClient';
import { unwrapMediaProxyUrl } from './imageOptimizer';
import { sanitizeHref } from './urlSafety';

export type EntryPopupDisplayMode = 'image' | 'text' | 'both';
export type EntryPopupFrequency = 'once_per_session' | 'once_per_day' | 'every_visit';

export interface EntryPopupConfig {
  is_active: boolean;
  display_mode: EntryPopupDisplayMode;
  image_url: string;
  link_url: string;
  badge_text: string;
  title: string;
  subtitle: string;
  description: string;
  highlight_title: string;
  highlight_text: string;
  button_text: string;
  footer_text: string;
  frequency: EntryPopupFrequency; emergency?: boolean;
  updated_at: string;
}

export const DEFAULT_ENTRY_POPUP_CONFIG: EntryPopupConfig = {
  is_active: false,
  emergency: false,
  display_mode: 'both',
  image_url: '/media-generation-square-marketing-maintenance-p-0-28af1589-f5a9-4a3e-bd1d-be23670d04a7.webp',
  link_url: '',
  badge_text: 'জরুরি বিজ্ঞপ্তি',
  title: 'ওয়েবসাইটে কারিগরি কাজ চলছে',
  subtitle: 'কিছু ফিচার সাময়িকভাবে ঠিকমতো কাজ নাও করতে পারে',
  description: 'আমাদের ওয়েবসাইটে বর্তমানে উন্নয়ন ও প্রযুক্তিগত কাজ চলছে। এই সময়ে কিছু ফিচার ঠিকমতো কাজ নাও করতে পারে।',
  highlight_title: 'অসুবিধার জন্য আন্তরিকভাবে দুঃখিত',
  highlight_text: 'আপডেট চলাকালীন লগইন ও অথেনটিকেশনসহ কিছু ফিচার সাময়িকভাবে কাজ নাও করতে পারে। আমরা দ্রুত সব সেবা স্বাভাবিক করতে কাজ করছি। আপনার ধৈর্যের জন্য ধন্যবাদ।',
  button_text: 'বুঝেছি',
  footer_text: 'BexoBD টিম',
  frequency: 'once_per_session',
  updated_at: ''
};

export const ENTRY_POPUP_DB_KEY = 'site_entry_popup';
const CACHE_KEY = 'bexo_entry_popup_cache_v2';
let memoryPopupCache: EntryPopupConfig | null = null;

function sanitizePopupConfig(raw: any): EntryPopupConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_ENTRY_POPUP_CONFIG };
  }

  const mode: EntryPopupDisplayMode =
    raw.display_mode === 'image' || raw.display_mode === 'text' || raw.display_mode === 'both'
      ? raw.display_mode
      : 'image';

  const freq: EntryPopupFrequency =
    raw.frequency === 'once_per_session' || raw.frequency === 'once_per_day' || raw.frequency === 'every_visit'
      ? raw.frequency
      : 'once_per_session';

  return {
    is_active: Boolean(raw.is_active),
    display_mode: mode,
    image_url: typeof raw.image_url === 'string' ? raw.image_url.trim() : '',
    link_url:
      typeof raw.link_url === 'string' && raw.link_url.trim()
        ? sanitizeHref(raw.link_url.trim(), '')
        : '',
    badge_text: typeof raw.badge_text === 'string' ? raw.badge_text : '',
    title: typeof raw.title === 'string' ? raw.title : '',
    subtitle: typeof raw.subtitle === 'string' ? raw.subtitle : '',
    description: typeof raw.description === 'string' ? raw.description : '',
    highlight_title: typeof raw.highlight_title === 'string' ? raw.highlight_title : '',
    highlight_text: typeof raw.highlight_text === 'string' ? raw.highlight_text : '',
    button_text: typeof raw.button_text === 'string' ? raw.button_text : '',
    footer_text: typeof raw.footer_text === 'string' ? raw.footer_text : '',
    frequency: freq, emergency: Boolean(raw.emergency),
    updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : ''
  };
}

export function hasPopupRenderableContent(config: EntryPopupConfig): boolean {
  if (!config || !config.is_active) return false;

  const hasImage = Boolean(config.image_url && config.image_url.trim().length > 0);
  const hasText = Boolean(
    config.title.trim() ||
    config.subtitle.trim() ||
    config.description.trim() ||
    config.highlight_title.trim() ||
    config.highlight_text.trim()
  );

  if (config.display_mode === 'image') {
    return hasImage;
  }
  if (config.display_mode === 'text') {
    return hasText;
  }
  return hasImage || hasText;
}

export function getCachedEntryPopupConfig(): EntryPopupConfig | null {
  if (memoryPopupCache !== null) {
    return memoryPopupCache;
  }
  if (typeof window !== 'undefined') {
    try {
      const stored = localStorage.getItem(CACHE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        const sanitized = sanitizePopupConfig(parsed);
        memoryPopupCache = sanitized;
        return sanitized;
      }
    } catch (e) {
      console.warn('Failed reading entry popup cache:', e);
    }
  }
  return null;
}

function setCachedEntryPopupConfig(config: EntryPopupConfig) {
  memoryPopupCache = config;
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(config));
    } catch (e) {
      console.warn('Failed writing entry popup cache:', e);
    }
  }
}

export function notifyEntryPopupUpdate() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bexo_entry_popup_updated'));
  }
}

export async function getEntryPopupConfig(forceRefresh = false): Promise<EntryPopupConfig> {
  const shouldForce = forceRefresh === true;
  if (!shouldForce && memoryPopupCache !== null) {
    return memoryPopupCache;
  }

  const dedupeKey = shouldForce ? `${ENTRY_POPUP_DB_KEY}_force` : ENTRY_POPUP_DB_KEY;
  return dedupeInFlight(dedupeKey, async () => {
    const tryParsePopupRow = (row: any): EntryPopupConfig | null => {
      if (!row || typeof row.premium_group_url !== 'string' || !row.premium_group_url.trim()) {
        return null;
      }
      try {
        const parsed = JSON.parse(row.premium_group_url);
        return sanitizePopupConfig({
          ...parsed,
          updated_at: parsed.updated_at || row.updated_at || '',
        });
      } catch (parseErr) {
        console.warn('Failed parsing entry popup JSON:', parseErr);
        return null;
      }
    };

    try {
      // 1. Primary: D1-backed /api/catalog/public-settings via batched cache
      let data: any = await getBatchedVideoSettingRow(ENTRY_POPUP_DB_KEY, shouldForce);
      let parsedFromD1 = tryParsePopupRow(data);

      // 2. If batched cache was stale/missing site_entry_popup, check /api/catalog/public-settings directly (avoid duplicate fetch when forceRefresh already hit CF)
      if (!parsedFromD1 && !shouldForce) {
        const cfPayload = await fetchCloudflarePublicSettings(false);
        const directD1Row = cfPayload?.settings?.[ENTRY_POPUP_DB_KEY] || null;
        if (directD1Row) {
          data = directD1Row;
          parsedFromD1 = tryParsePopupRow(directD1Row);
        }
      }

      if (parsedFromD1) {
        const cached = getCachedEntryPopupConfig();
        const cachedTime = cached?.updated_at ? Date.parse(cached.updated_at) : 0;
        const d1Time = parsedFromD1.updated_at ? Date.parse(parsedFromD1.updated_at) : 0;
        if (
          cached &&
          Number.isFinite(cachedTime) &&
          cachedTime > 0 &&
          (!Number.isFinite(d1Time) || cachedTime > d1Time)
        ) {
          return cached;
        }
        setCachedEntryPopupConfig(parsedFromD1);
        return parsedFromD1;
      }

      // 3. Fallback: direct Supabase video_settings read ONLY when D1 response is missing/empty
      if (isSupabaseConfigured()) {
        const { data: supaRow, error: supaError } = await supabase
          .from('video_settings')
          .select('id, youtube_url, premium_group_url, premium_price, updated_at')
          .eq('id', ENTRY_POPUP_DB_KEY)
          .maybeSingle();

        if (!supaError) {
          const parsedFromSupa = tryParsePopupRow(supaRow);
          if (parsedFromSupa) {
            setCachedEntryPopupConfig(parsedFromSupa);
            return parsedFromSupa;
          }
          if (supaRow === null) {
            const emptyConfig = { ...DEFAULT_ENTRY_POPUP_CONFIG };
            setCachedEntryPopupConfig(emptyConfig);
            return emptyConfig;
          }
        }
      }
    } catch (err) {
      console.error('Error fetching entry popup config:', err);
    }

    return getCachedEntryPopupConfig() || { ...DEFAULT_ENTRY_POPUP_CONFIG };
  });
}

/**
 * Best-effort instant single-row sync to Cloudflare D1 + Edge Cache after an admin save.
 * Never throws so local dev or temporary edge issues never interrupt saving to Supabase.
 */
export async function syncPublicSettingToEdge(
  key: 'site_entry_popup' | 'site_announcement_ticker'
): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    clearCloudflarePublicSettingsMemo();
    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData?.session?.access_token;
    if (!accessToken) return;

    await fetch('/api/admin/catalog/sync-setting', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ key }),
    });
    clearCloudflarePublicSettingsMemo();
  } catch {
    // Best-effort only: Supabase already holds the authoritative state
  }
}

/**
 * Authoritative read for the Admin panel: reads directly from Supabase FIRST
 * so turning the popup OFF/ON never gets flipped back by a stale D1/Edge cache.
 */
export async function getEntryPopupConfigForAdmin(): Promise<EntryPopupConfig> {
  const tryParsePopupRow = (row: any): EntryPopupConfig | null => {
    if (!row || typeof row.premium_group_url !== 'string' || !row.premium_group_url.trim()) {
      return null;
    }
    try {
      const parsed = JSON.parse(row.premium_group_url);
      return sanitizePopupConfig({
        ...parsed,
        updated_at: parsed.updated_at || row.updated_at || '',
      });
    } catch (parseErr) {
      console.warn('Failed parsing entry popup JSON:', parseErr);
      return null;
    }
  };

  if (isSupabaseConfigured()) {
    try {
      const { data: supaRow, error: supaError } = await supabase
        .from('video_settings')
        .select('id, youtube_url, premium_group_url, premium_price, updated_at')
        .eq('id', ENTRY_POPUP_DB_KEY)
        .maybeSingle();

      if (!supaError) {
        const parsedFromSupa = tryParsePopupRow(supaRow);
        if (parsedFromSupa) {
          setCachedEntryPopupConfig(parsedFromSupa);
          return parsedFromSupa;
        }
        if (supaRow === null) {
          const emptyConfig: EntryPopupConfig = {
            ...DEFAULT_ENTRY_POPUP_CONFIG,
            is_active: false,
            emergency: false,
            image_url: '',
            link_url: '',
            badge_text: '',
            title: '',
            subtitle: '',
            description: '',
            highlight_title: '',
            highlight_text: '',
            button_text: '',
            footer_text: '',
          };
          setCachedEntryPopupConfig(emptyConfig);
          return emptyConfig;
        }
      }
    } catch (err) {
      console.error('Admin Supabase entry popup read failed:', err);
    }
  }

  return getEntryPopupConfig(true);
}

export async function saveEntryPopupConfig(
  newConfig: Partial<EntryPopupConfig>,
  baseConfig?: EntryPopupConfig
): Promise<EntryPopupConfig> {
  const current = baseConfig ?? (await getEntryPopupConfigForAdmin());
  const updated = sanitizePopupConfig({
    ...current,
    ...newConfig,
    updated_at: new Date().toISOString()
  });

  const normalizedImageUrl = updated.image_url
    ? unwrapMediaProxyUrl(updated.image_url) || updated.image_url
    : '';
  const persistedConfig: EntryPopupConfig = {
    ...updated,
    image_url: normalizedImageUrl,
  };

  const payload = JSON.stringify(persistedConfig);
  const { error } = await supabase
    .from('video_settings')
    .upsert({
      id: ENTRY_POPUP_DB_KEY,
      youtube_url: persistedConfig.is_active ? 'active' : 'inactive',
      premium_group_url: payload,
      premium_price: persistedConfig.is_active ? 1 : 0,
      updated_at: persistedConfig.updated_at
    });

  if (error) {
    console.error('Failed saving entry popup config:', error);
    throw error;
  }

  setCachedEntryPopupConfig(persistedConfig);

  await upsertVideoSettingInBatchCache({
    id: ENTRY_POPUP_DB_KEY,
    youtube_url: persistedConfig.is_active ? 'active' : 'inactive',
    premium_group_url: payload,
    premium_price: persistedConfig.is_active ? 1 : 0,
    updated_at: persistedConfig.updated_at,
  });

  await syncPublicSettingToEdge(ENTRY_POPUP_DB_KEY);

  notifyEntryPopupUpdate();
  return persistedConfig;
}
