import { supabase, isSupabaseConfigured } from './supabase';
import { queryClient, dedupeInFlight, QUERY_KEYS } from './queryClient';
import { fetchCloudflareCatalogBanners } from './cloudflareCatalogClient';
import { getBannerMediaUrl, unwrapMediaProxyUrl } from './imageOptimizer';
import { sanitizeHref } from './urlSafety';
import {
  getVersionedCachedDataset,
  getLocalVersionedEntry,
  setLocalVersionedEntry,
  bumpRemoteCacheVersion,
} from './versionedCache';

export interface SliderItem {
  id: string;
  title: string;
  subtitle?: string;
  badge?: string;
  image_url: string;
  link_url?: string;
  order_index: number;
  is_active: boolean;
  created_at?: string;
}

export function normalizeSliderImageUrl(url: string | undefined | null, index = 0): string {
  if (!url || typeof url !== 'string') {
    return index % 2 === 0 ? '/assets/aistudio/slider_1.webp' : '/assets/aistudio/slider_2.webp';
  }
  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith('data:image')) {
    return index % 2 === 0 ? '/assets/aistudio/slider_1.webp' : '/assets/aistudio/slider_2.webp';
  }
  if (trimmed.includes('site-assets/')) {
    if (trimmed.includes('1793639368328') || trimmed.includes('/slider_1.')) {
      return '/assets/aistudio/slider_1.webp';
    }
    if (trimmed.includes('1790967282179') || trimmed.includes('/slider_2.')) {
      return '/assets/aistudio/slider_2.webp';
    }
  }
  if (trimmed.startsWith('/api/media/banner/') && !trimmed.toLowerCase().includes('supabase.co')) {
    return trimmed;
  }
  return getBannerMediaUrl(trimmed, 1200);
}

export const DEFAULT_PROMO_SLIDERS: SliderItem[] = [
  {
    id: 'slide-1793639368328',
    title: '',
    subtitle: '',
    badge: 'BEXO BD',
    image_url: '/assets/aistudio/slider_1.webp',
    link_url: '/dashboard/products',
    order_index: 1,
    is_active: true,
    created_at: '2026-11-02T17:09:28.328Z'
  },
  {
    id: 'slide-1790967282179',
    title: '',
    subtitle: '',
    badge: 'BEXO BD',
    image_url: '/assets/aistudio/slider_2.webp',
    link_url: '/dashboard/products',
    order_index: 2,
    is_active: true,
    created_at: '2026-10-02T18:54:42.179Z'
  }
];

const SLIDER_DB_ID = 'home_slider_data';
const SLIDER_CACHE_KEY = 'bexo_cached_sliders_v3';
let memorySlidersCache: SliderItem[] | null = null;

function sanitizeSliderList(parsed: any[]): SliderItem[] {
  return parsed
    .map((s: any, idx: number) => {
      const img = normalizeSliderImageUrl(s.image_url, idx);
      const title =
        (s.title || '').includes('বেক্সিমকো') || (s.title || '').includes('বেক্সিমডি')
          ? ''
          : s.title || '';
      return {
        id: s.id || `slide-${idx}`,
        title,
        subtitle: s.subtitle || '',
        badge: s.badge || 'BEXO BD',
        image_url: img,
        link_url:
          typeof s.link_url === 'string' && s.link_url.trim()
            ? sanitizeHref(s.link_url.trim(), '')
            : '',
        order_index: Number.isFinite(Number(s.order_index)) ? Number(s.order_index) : idx + 1,
        is_active: s.is_active ?? true,
        created_at: s.created_at || new Date().toISOString(),
      };
    })
    .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));
}

// Synchronous fast-read for instant 0ms initial render
export function getCachedSliders(): SliderItem[] {
  if (memorySlidersCache !== null) {
    return memorySlidersCache;
  }
  const versioned = getLocalVersionedEntry<SliderItem[]>('banners');
  if (versioned && Array.isArray(versioned.data)) {
    const sanitized = sanitizeSliderList(versioned.data);
    memorySlidersCache = sanitized;
    return sanitized;
  }
  if (typeof window !== 'undefined') {
    try {
      const stored = localStorage.getItem(SLIDER_CACHE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          const sanitized = sanitizeSliderList(parsed);
          memorySlidersCache = sanitized;
          return sanitized;
        }
      }
    } catch (e) {
      console.warn('Failed reading slider cache:', e);
    }
  }
  memorySlidersCache = DEFAULT_PROMO_SLIDERS;
  return DEFAULT_PROMO_SLIDERS;
}

// Update cache in memory & localStorage
function setCachedSliders(sliders: SliderItem[]) {
  const sanitized = sanitizeSliderList(sliders);
  memorySlidersCache = sanitized;
  setLocalVersionedEntry('banners', sanitized);

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(SLIDER_CACHE_KEY, JSON.stringify(sanitized));
    } catch (e) {
      console.warn('Failed writing slider cache:', e);
    }
  }
}

// Helper to broadcast slider updates across tabs & React Query
function notifySliderUpdate(sliders?: SliderItem[]) {
  if (sliders) {
    queryClient.setQueryData(QUERY_KEYS.homeSliders, sliders);
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bexo_sliders_updated'));
  }
  void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.homeSliders });
}

/**
 * Fetch sliders ONLY when cache_versions.banners differs from localStorage cache.
 */
export async function getSliders(forceRefresh = false): Promise<SliderItem[]> {
  if (!isSupabaseConfigured()) {
    return getCachedSliders();
  }

  const shouldForce = forceRefresh === true;
  const dedupeKey = shouldForce ? 'fetch_home_sliders_force' : 'fetch_home_sliders';
  return dedupeInFlight(dedupeKey, async () => {
    try {
      const sliders = await getVersionedCachedDataset<SliderItem[]>(
        'banners',
        async () => {
          // Edge-cached public banner snapshot only (zero direct Supabase reads on storefront)
          const cfBanners = await fetchCloudflareCatalogBanners(shouldForce);
          if (cfBanners && Array.isArray(cfBanners.banners)) {
            return sanitizeSliderList(cfBanners.banners);
          }

          return memorySlidersCache !== null
            ? memorySlidersCache
            : DEFAULT_PROMO_SLIDERS;
        },
        {
          forceRefresh,
          validate: (arr) => Array.isArray(arr),
        }
      );

      const sanitized = sanitizeSliderList(sliders);
      memorySlidersCache = sanitized;
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(SLIDER_CACHE_KEY, JSON.stringify(sanitized));
        } catch {}
      }
      return sanitized;
    } catch (err) {
      console.error('Error fetching sliders from database:', err);
      return getCachedSliders();
    }
  });
}

/**
 * Save all sliders list to Supabase and instantly update local cache + bump cache version
 */
export async function saveAllSliders(sliders: SliderItem[]): Promise<boolean> {
  try {
    const sanitizedForDb = sliders
      .map((s, idx) => {
        let img = unwrapMediaProxyUrl(s.image_url || '');
        if (img.startsWith('data:image')) {
          img = idx % 2 === 0 ? '/assets/aistudio/slider_1.webp' : '/assets/aistudio/slider_2.webp';
        }
        return {
          ...s,
          image_url: img,
          link_url:
            typeof s.link_url === 'string' && s.link_url.trim()
              ? sanitizeHref(s.link_url.trim(), '')
              : '',
          order_index: Number.isFinite(Number(s.order_index)) ? Number(s.order_index) : idx + 1,
        };
      })
      .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));

    const sanitizedDisplay = sanitizeSliderList(sanitizedForDb);

    const payload = JSON.stringify(sanitizedForDb);
    const { error } = await supabase
      .from('video_settings')
      .upsert({
        id: SLIDER_DB_ID,
        youtube_url: 'home_sliders',
        premium_group_url: payload,
        premium_price: sanitizedDisplay.length,
        updated_at: new Date().toISOString()
      });

    if (error) {
      console.error('Failed to save sliders to Supabase:', error);
      throw error;
    }

    setCachedSliders(sanitizedDisplay);
    await bumpRemoteCacheVersion('banners');
    notifySliderUpdate(sanitizedDisplay);
    return true;
  } catch (err) {
    console.error('Error saving sliders:', err);
    throw err;
  }
}

export async function addSlider(slider: Omit<SliderItem, 'id' | 'created_at'>): Promise<SliderItem> {
  const currentSliders = await getSliders();
  const newSlider: SliderItem = {
    ...slider,
    id: 'slide-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
    order_index: slider.order_index ?? (currentSliders.length + 1),
    created_at: new Date().toISOString()
  };

  const updated = [...currentSliders, newSlider];
  await saveAllSliders(updated);
  return newSlider;
}

export async function updateSlider(id: string, updates: Partial<SliderItem>): Promise<SliderItem[]> {
  const currentSliders = await getSliders();
  const updated = currentSliders.map(s => s.id === id ? { ...s, ...updates } : s);
  await saveAllSliders(updated);
  return updated;
}

export async function deleteSlider(id: string): Promise<SliderItem[]> {
  const currentSliders = await getSliders();
  const updated = currentSliders.filter(s => s.id !== id);
  await saveAllSliders(updated);
  return updated;
}
