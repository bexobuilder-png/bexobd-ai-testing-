import { QueryClient } from '@tanstack/react-query';
import { supabase, isSupabaseConfigured } from './supabase';
import { fetchCloudflarePublicSettings, fetchCloudflareCatalogCategories } from './cloudflareCatalogClient';
import { slugMatchesSegment } from './productScopeFilter';

export const ADMIN_STATIC_STALE_TIME_MS = 5 * 60 * 1000; // 5 minutes for categories, subcategories, cache_versions, counts
export const ADMIN_PRODUCTS_STALE_TIME_MS = 60 * 1000; // 60 seconds for product lists
export const ADMIN_PRODUCTS_INVALIDATION_DEBOUNCE_MS = 30 * 1000; // 30 seconds debounce after product save
export const WALLET_HISTORY_STALE_TIME_MS = 60 * 1000; // 60 seconds minimum cache for wallet page 1
export const GLOBAL_QUERY_STALE_TIME_MS = 5 * 60 * 1000; // 5 minutes default
export const GLOBAL_QUERY_CACHE_TIME_MS = 60 * 60 * 1000; // 1 hour cache retention

/**
 * Centralized React Query keys so route transitions and sibling components
 * share exact cache entries and deduplicate concurrent requests.
 */
export const QUERY_KEYS = {
  authSession: ['auth', 'session'] as const,
  authProfile: (userId: string) => ['auth', 'profile', userId] as const,
  sellerProfile: ['seller_profile_data'] as const,
  homeSliders: ['dashboard', 'home_sliders'] as const,
  siteAnnouncement: ['dashboard', 'site_announcement'] as const,
  siteSocialSettings: ['dashboard', 'site_social_settings'] as const,
  walletBalance: (userId: string) => ['dashboard', 'wallet_balance', userId] as const,
  walletTransactionsFirstPage: (userId: string, includePassive: boolean) =>
    ['dashboard', 'wallet_transactions_page1', userId, includePassive ? 'all' : 'main'] as const,
  addBalanceFirstPage: (userId: string) =>
    ['dashboard', 'add_balance_page1', userId] as const,
  withdrawalsFirstPage: (userId: string) =>
    ['dashboard', 'withdrawals_page1', userId] as const,
  favoriteIds: (userId: string) => ['dashboard', 'favorite_ids', userId] as const,
  userNotifications: (userId: string) => ['dashboard', 'notifications', userId] as const,
  userSupportTickets: (userId: string) => ['dashboard', 'support_tickets', userId] as const,
  categories: ['catalog', 'categories'] as const,
  subcategories: ['catalog', 'subcategories'] as const,
  cacheVersions: ['system', 'cache_versions'] as const,
  adminCategoryCounts: (includeInactive: boolean) =>
    ['admin', 'category_counts', includeInactive ? 'all' : 'active'] as const,
  adminProductsList: (filters: Record<string, unknown>) =>
    ['admin', 'products', filters] as const,
  adminNotifications: ['admin', 'notifications', 'initial'] as const,
  adminUnreadCounts: ['admin', 'notifications', 'unread_counts'] as const,
  adminOverviewStats: ['admin', 'overview_stats'] as const,
} as const;

/**
 * Shared QueryClient for BexoBD application.
 * Enforces refetchOnWindowFocus: false, refetchOnReconnect: false,
 * 5-minute default staleTime, and request deduplication.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: GLOBAL_QUERY_STALE_TIME_MS,
      gcTime: GLOBAL_QUERY_CACHE_TIME_MS,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      refetchOnMount: false,
      retry: 1,
    },
  },
});

// In-flight promise map for non-React contexts (services, static helpers)
const inFlightRequests = new Map<string, Promise<any>>();

export function dedupeInFlight<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  const existing = inFlightRequests.get(key);
  if (existing) {
    return existing as Promise<T>;
  }

  const promise = fetcher().finally(() => {
    inFlightRequests.delete(key);
  });

  inFlightRequests.set(key, promise);
  return promise;
}

/**
 * Universal single setting fetcher from 'video_settings'.
 * Explicitly requests specific columns and uses .eq('id', key).maybeSingle().
 */
export async function fetchSingleVideoSetting(
  key: string,
  columns = 'id, youtube_url, premium_group_url, updated_at'
): Promise<any | null> {
  if (!isSupabaseConfigured()) return null;

  const queryKey = `video_setting_${key}_${columns}`;
  return dedupeInFlight(queryKey, async () => {
    try {
      const cfPayload = await fetchCloudflarePublicSettings(false);
      if (cfPayload?.settings && key in cfPayload.settings) {
        return cfPayload.settings[key];
      }
      return null;
    } catch (err) {
      console.warn(`[queryClient] Exception fetching cached setting ${key}:`, err);
      return null;
    }
  });
}

/**
 * Universal Category List Fetcher:
 * MUST SELECT ONLY id, name, slug, sort_order, is_active.
 */
export async function fetchCategoryListMinimal(): Promise<Array<{
  id: string;
  name: string;
  slug: string;
  sort_order: number;
  is_active: boolean;
}>> {
  if (!isSupabaseConfigured()) return [];

  const STORAGE_KEY = 'bexo_categories_minimal_cache_v1';
  const TTL_MS = 15 * 60 * 1000;

  return queryClient.fetchQuery({
    queryKey: ['catalog', 'categories_minimal'],
    staleTime: ADMIN_STATIC_STALE_TIME_MS,
    queryFn: async () => {
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          const raw = window.localStorage.getItem(STORAGE_KEY);
          if (raw) {
            const parsed = JSON.parse(raw) as { savedAt?: number; data?: any[] };
            if (
              Array.isArray(parsed?.data) &&
              parsed.data.length > 0 &&
              typeof parsed.savedAt === 'number' &&
              Date.now() - parsed.savedAt < TTL_MS
            ) {
              return parsed.data;
            }
          }
        }
      } catch {
        // ignore storage errors
      }

      const cfCats = await fetchCloudflareCatalogCategories(false);
      if (cfCats && Array.isArray(cfCats.categories) && cfCats.categories.length > 0) {
        const cfRows = cfCats.categories.map((c: any) => ({
          id: String(c.id || ''),
          name: String(c.name || ''),
          slug: String(c.slug || ''),
          sort_order: Number(c.sort_order ?? 0),
          is_active: c.is_active !== false,
        }));
        try {
          if (cfRows.length > 0 && typeof window !== 'undefined' && window.localStorage) {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ savedAt: Date.now(), data: cfRows }));
          }
        } catch {}
        return cfRows;
      }

      return [];
    },
  });
}

let adminProductsInvalidationTimer: ReturnType<typeof setTimeout> | null = null;

export function cancelScheduledAdminProductsInvalidation(): void {
  if (adminProductsInvalidationTimer) {
    clearTimeout(adminProductsInvalidationTimer);
    adminProductsInvalidationTimer = null;
  }
}

/**
 * Invalidates admin product list & category counts after a 30-second debounce,
 * preventing full-catalog refetches after single or rapid product saves.
 */
export function scheduleAdminProductsInvalidation(
  delayMs = ADMIN_PRODUCTS_INVALIDATION_DEBOUNCE_MS
): void {
  cancelScheduledAdminProductsInvalidation();
  adminProductsInvalidationTimer = setTimeout(() => {
    adminProductsInvalidationTimer = null;
    void queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'category_counts'] });
  }, Math.max(0, delayMs));
}

function doesProductMatchAdminFilters(
  product: Record<string, any>,
  filters: Record<string, any> | undefined
): boolean {
  if (!filters || typeof filters !== 'object') return true;

  const statusFilter = String(filters.statusFilter || 'all');
  if (statusFilter === 'active' && !product.is_active) return false;
  if (statusFilter === 'inactive' && product.is_active) return false;

  const subFilter = filters.subcategoryId ? String(filters.subcategoryId).toLowerCase() : '';
  const mainFilter = filters.mainCategoryId ? String(filters.mainCategoryId).toLowerCase() : '';

  if (subFilter) {
    const pSub = String(product.subcategory_id || product.subcategoryId || '').toLowerCase();
    if (pSub !== subFilter && !slugMatchesSegment(product.slug, subFilter)) return false;
  } else if (mainFilter && mainFilter !== 'all' && mainFilter !== 'uncategorized') {
    const pMain = String(product.main_category_id || product.categoryId || '').toLowerCase();
    if (pMain !== mainFilter && !slugMatchesSegment(product.slug, mainFilter)) return false;
  }

  const stockFilter = String(filters.stockFilter || 'all');
  if (stockFilter === 'in_stock') {
    const qty = Number(product.stock_quantity ?? product.stock_count ?? 0);
    if (product.stock_status === 'out_of_stock' || qty <= 0) return false;
  } else if (stockFilter === 'out_of_stock') {
    const qty = Number(product.stock_quantity ?? product.stock_count ?? 0);
    if (product.stock_status !== 'out_of_stock' && qty > 0) return false;
  } else if (stockFilter === 'missing_image') {
    if (String(product.image_url || '').trim().length > 0) return false;
  }

  const search = String(filters.search || '').trim().toLowerCase();
  if (search) {
    const name = String(product.name || '').toLowerCase();
    const code = String(product.code || '').toLowerCase();
    const subName = String(product.subcategory_name || '').toLowerCase();
    if (!name.includes(search) && !code.includes(search) && !subName.includes(search)) return false;
  }

  return true;
}

/**
 * Updates TanStack Query cache in-place for a single saved product without refetching
 * the full product list. Updates category counts optimistically on create when cached.
 */
export function upsertAdminProductInQueryCache<T extends { id: string; [key: string]: any }>(
  savedProduct: T,
  mode: 'create' | 'update' = 'update'
): void {
  if (!savedProduct?.id) return;

  const matchingQueries = queryClient.getQueryCache().findAll({
    queryKey: ['admin', 'products'],
  });

  for (const query of matchingQueries) {
    const queryKey = query.queryKey as readonly unknown[];
    const filters = (queryKey[2] && typeof queryKey[2] === 'object'
      ? (queryKey[2] as Record<string, any>)
      : undefined);

    queryClient.setQueryData<any>(queryKey, (old: any) => {
      if (!old || !Array.isArray(old.products)) return old;

      const matches = doesProductMatchAdminFilters(savedProduct, filters);
      const existsIdx = old.products.findIndex((p: any) => p?.id === savedProduct.id);

      if (existsIdx !== -1) {
        if (!matches) {
          return {
            ...old,
            products: old.products.filter((p: any) => p?.id !== savedProduct.id),
            totalCount: Math.max(0, Number(old.totalCount || 0) - 1),
          };
        }

        const nextProducts = old.products.map((p: any) =>
          p?.id === savedProduct.id ? { ...p, ...savedProduct } : p
        );
        return {
          ...old,
          products: nextProducts,
        };
      }

      if (matches && Number(filters?.page ?? 1) === 1) {
        return {
          ...old,
          products: [savedProduct, ...old.products],
          totalCount: Number(old.totalCount || 0) + 1,
        };
      }

      return old;
    });
  }

  if (mode === 'create') {
    const countQueries = queryClient.getQueryCache().findAll({
      queryKey: ['admin', 'category_counts'],
    });
    for (const cq of countQueries) {
      const ck = cq.queryKey as readonly unknown[];
      const scope = ck[2];
      if (scope === 'active' && !savedProduct.is_active) continue;

      queryClient.setQueryData<any>(ck, (oldCounts: any) => {
        if (!oldCounts || typeof oldCounts !== 'object') return oldCounts;
        const nextMainCounts = { ...(oldCounts.mainCounts || {}) };
        const nextSubCounts = { ...(oldCounts.subCounts || {}) };
        if (savedProduct.main_category_id) {
          nextMainCounts[savedProduct.main_category_id] =
            Number(nextMainCounts[savedProduct.main_category_id] || 0) + 1;
        }
        if (savedProduct.subcategory_id) {
          nextSubCounts[savedProduct.subcategory_id] =
            Number(nextSubCounts[savedProduct.subcategory_id] || 0) + 1;
        }
        return {
          ...oldCounts,
          mainCounts: nextMainCounts,
          subCounts: nextSubCounts,
          totalCount: Number(oldCounts.totalCount || 0) + 1,
        };
      });
    }
  }
}
