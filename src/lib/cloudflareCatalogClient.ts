import { supabase, isSupabaseConfigured } from './supabase';

export interface CloudflarePublicSettingsPayload {
  settings: Record<string, any>;
  versions: Record<string, number>;
  source?: string;
}

export interface CloudflareCategoriesPayload {
  categories: Array<Record<string, any>>;
  subcategories: Array<Record<string, any>>;
  category_counts?: Array<{ category_id: string | null; product_count: number }>;
  total_active_products?: number;
  source?: string;
}

export interface CloudflareBannersPayload {
  banners: Array<Record<string, any>>;
  source?: string;
}

export interface CloudflareProductsListPayload {
  count: number;
  totalCount: number;
  hasMore: boolean;
  nextCursor?: string | null;
  products: Array<Record<string, any>>;
  source?: string;
}

export interface CloudflarePostsListPayload {
  count: number;
  totalCount: number;
  page: number;
  limit: number;
  offset: number;
  hasMore: boolean;
  nextCursor?: string | null;
  posts: Array<Record<string, any>>;
  source?: string;
}

export interface CloudflareProductDetailPayload {
  product: Record<string, any> | null;
  batch_siblings?: Array<Record<string, any>>;
  notFound?: boolean;
  source?: string;
}

const PUBLIC_SETTINGS_MEMORY_TTL_MS = 30 * 1000;
let memoryPublicSettings: { data: CloudflarePublicSettingsPayload; fetchedAt: number } | null = null;
let inflightPublicSettings: Promise<CloudflarePublicSettingsPayload | null> | null = null;
let inflightCategories: Promise<CloudflareCategoriesPayload | null> | null = null;
let inflightBanners: Promise<CloudflareBannersPayload | null> | null = null;

export function clearCloudflarePublicSettingsMemo(): void {
  memoryPublicSettings = null;
}

/**
 * Reads the Supabase JWT token and userId ONLY from the client session storage without
 * generating anonymous Supabase network egress.
 */
async function getOptionalSessionInfo(): Promise<{ token: string | null; userId: string | null }> {
  if (!isSupabaseConfigured()) return { token: null, userId: null };
  try {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token || null;
    const userId = data?.session?.user?.id || null;
    return { token, userId };
  } catch {
    return { token: null, userId: null };
  }
}

async function getOptionalSessionToken(): Promise<string | null> {
  const { token } = await getOptionalSessionInfo();
  return token;
}

/**
 * Avoids cross-origin 308/301 redirects from apex `bexobd.online` to `www.bexobd.online`,
 * which break CORS preflight on authenticated POST requests and strip `Authorization`.
 */
function resolveCatalogApiUrl(path: string): string {
  if (typeof window !== 'undefined' && !/^https?:\/\//i.test(path)) {
    const host = window.location.hostname.toLowerCase();
    if (host === 'bexobd.online') {
      return `https://www.bexobd.online${path.startsWith('/') ? path : `/${path}`}`;
    }
  }
  return path;
}

async function fetchJsonWithTimeout(
  url: string,
  options: { timeoutMs?: number; bearerToken?: string | null; signal?: AbortSignal } = {}
): Promise<{ status: number; ok: boolean; json: any }> {
  const timeoutMs = options.timeoutMs ?? 6000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const onExternalAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) {
      clearTimeout(timer);
      throw new DOMException('Aborted', 'AbortError');
    }
    options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (options.bearerToken) {
      headers.Authorization = `Bearer ${options.bearerToken}`;
    }

    const res = await fetch(resolveCatalogApiUrl(url), {
      method: 'GET',
      headers,
      signal: controller.signal,
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('application/json')) {
      return { status: res.status, ok: false, json: null };
    }
    const json = await res.json().catch(() => null);
    return { status: res.status, ok: res.ok, json };
  } finally {
    clearTimeout(timer);
    if (options.signal) {
      options.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

/**
 * Fetches `/api/catalog/public-settings` (D1-backed) with in-flight deduplication and 30s memo.
 */
export async function fetchCloudflarePublicSettings(
  forceRefresh = false
): Promise<CloudflarePublicSettingsPayload | null> {
  if (typeof window === 'undefined') return null;

  if (
    !forceRefresh &&
    memoryPublicSettings &&
    Date.now() - memoryPublicSettings.fetchedAt < PUBLIC_SETTINGS_MEMORY_TTL_MS
  ) {
    return memoryPublicSettings.data;
  }

  if (!forceRefresh && inflightPublicSettings) {
    return inflightPublicSettings;
  }

  const run = (async (): Promise<CloudflarePublicSettingsPayload | null> => {
    try {
      const url = forceRefresh
        ? '/api/catalog/public-settings?refresh=1'
        : '/api/catalog/public-settings';
      const res = await fetchJsonWithTimeout(url, { timeoutMs: 5000 });
      if (!res.ok || !res.json?.success || typeof res.json.settings !== 'object') {
        return null;
      }
      const payload: CloudflarePublicSettingsPayload = {
        settings: res.json.settings || {},
        versions: res.json.versions || {},
        source: res.json.source,
      };
      memoryPublicSettings = { data: payload, fetchedAt: Date.now() };
      return payload;
    } catch {
      return null;
    } finally {
      inflightPublicSettings = null;
    }
  })();

  if (!forceRefresh) {
    inflightPublicSettings = run;
  }
  return run;
}

/**
 * Fetches `/api/catalog/categories` (D1-backed categories, subcategories, and active category counts).
 */
export async function fetchCloudflareCatalogCategories(
  forceRefresh = false
): Promise<CloudflareCategoriesPayload | null> {
  if (typeof window === 'undefined') return null;
  if (!forceRefresh && inflightCategories) return inflightCategories;

  const run = (async (): Promise<CloudflareCategoriesPayload | null> => {
    try {
      const url = forceRefresh
        ? '/api/catalog/categories?refresh=1'
        : '/api/catalog/categories';
      const res = await fetchJsonWithTimeout(url, { timeoutMs: 6000 });
      if (!res.ok || !res.json?.success || !Array.isArray(res.json.categories)) {
        return null;
      }
      return {
        categories: res.json.categories,
        subcategories: Array.isArray(res.json.subcategories) ? res.json.subcategories : [],
        category_counts: Array.isArray(res.json.category_counts) ? res.json.category_counts : undefined,
        total_active_products:
          typeof res.json.total_active_products === 'number' ? res.json.total_active_products : undefined,
        source: res.json.source,
      };
    } catch {
      return null;
    } finally {
      inflightCategories = null;
    }
  })();

  if (!forceRefresh) {
    inflightCategories = run;
  }
  return run;
}

/**
 * Fetches `/api/catalog/banners` (D1-backed slider banners).
 */
export async function fetchCloudflareCatalogBanners(
  forceRefresh = false
): Promise<CloudflareBannersPayload | null> {
  if (typeof window === 'undefined') return null;
  if (!forceRefresh && inflightBanners) return inflightBanners;

  const run = (async (): Promise<CloudflareBannersPayload | null> => {
    try {
      const res = await fetchJsonWithTimeout('/api/catalog/banners', { timeoutMs: 5000 });
      if (!res.ok || !res.json?.success || !Array.isArray(res.json.banners)) {
        return null;
      }
      return {
        banners: res.json.banners,
        source: res.json.source,
      };
    } catch {
      return null;
    } finally {
      inflightBanners = null;
    }
  })();

  if (!forceRefresh) {
    inflightBanners = run;
  }
  return run;
}

/**
 * Fetches `/api/catalog/products` (D1-backed paginated product list).
 */
export async function fetchCloudflareCatalogProducts(
  params: {
    limit?: number;
    offset?: number;
    cursor?: string | null;
    category_id?: string;
    category_ids?: string[];
    main_category_id?: string;
    subcategory_id?: string;
    subcategory_slug?: string;
    slug_needles?: string[];
    filter?: string;
    stock?: string;
    sort?: string;
    code?: string;
    post_group_key?: string;
    active_only?: boolean;
    search?: string;
  },
  signal?: AbortSignal
): Promise<CloudflareProductsListPayload | null> {
  if (typeof window === 'undefined') return null;
  try {
    const sp = new URLSearchParams();
    if (params.limit != null) sp.set('limit', String(params.limit));
    if (params.cursor) {
      sp.set('cursor', params.cursor);
    } else if (params.offset != null) {
      sp.set('offset', String(params.offset));
    }
    if (params.category_id) sp.set('category_id', params.category_id);
    if (params.category_ids && params.category_ids.length > 0) {
      sp.set('category_ids', params.category_ids.join(','));
    }
    if (params.main_category_id) sp.set('main_category_id', params.main_category_id);
    if (params.subcategory_id) sp.set('subcategory_id', params.subcategory_id);
    if (params.subcategory_slug) sp.set('subcategory_slug', params.subcategory_slug);
    if (params.slug_needles && params.slug_needles.length > 0) {
      sp.set('slug_needles', params.slug_needles.join(','));
    }
    if (params.filter) sp.set('filter', params.filter);
    if (params.stock && params.stock !== 'all') sp.set('stock', params.stock);
    if (params.sort) sp.set('sort', params.sort);
    if (params.code) sp.set('code', params.code);
    if (params.post_group_key) sp.set('post_group_key', params.post_group_key);
    if (params.active_only === false) sp.set('active_only', 'false');
    if (params.search) sp.set('search', params.search);

    const res = await fetchJsonWithTimeout(`/api/catalog/products?${sp.toString()}`, {
      timeoutMs: 7000,
      signal,
    });
    if (!res.ok || !res.json?.success || !Array.isArray(res.json.products)) {
      return null;
    }
    return {
      count: Number(res.json.count ?? res.json.products.length),
      totalCount: Number(res.json.totalCount ?? res.json.products.length),
      hasMore: Boolean(res.json.hasMore),
      nextCursor: typeof res.json.nextCursor === 'string' && res.json.nextCursor ? res.json.nextCursor : null,
      products: res.json.products,
      source: res.json.source,
    };
  } catch (err: any) {
    if (err?.name === 'AbortError' || signal?.aborted) {
      throw err;
    }
    return null;
  }
}

/**
 * Fetches `/api/catalog/posts` (D1-backed grouped multi-photo posts with full
 * `gallery` & `description`, never stripped by slim-v1 list snapshots).
 */
export async function fetchCloudflareCatalogPosts(
  params: {
    limit?: number;
    page?: number;
    offset?: number;
    cursor?: string | null;
    filter?: 'new' | 'boosting' | 'top_selling' | 'all';
    main_category_id?: string;
    subcategory_id?: string;
    subcategory_slug?: string;
    category_id?: string;
    search?: string;
    active_only?: boolean;
    forceRefresh?: boolean;
  } = {},
  signal?: AbortSignal
): Promise<CloudflarePostsListPayload | null> {
  if (typeof window === 'undefined') return null;
  try {
    const sp = new URLSearchParams();
    if (params.limit != null) sp.set('limit', String(params.limit));
    if (params.cursor) {
      sp.set('cursor', params.cursor);
    } else if (params.offset != null) {
      sp.set('offset', String(params.offset));
    } else if (params.page != null) {
      sp.set('page', String(params.page));
    }
    if (params.filter) sp.set('filter', params.filter);
    if (params.main_category_id) sp.set('main_category_id', params.main_category_id);
    if (params.subcategory_id) sp.set('subcategory_id', params.subcategory_id);
    if (params.subcategory_slug) sp.set('subcategory_slug', params.subcategory_slug);
    if (params.category_id) sp.set('category_id', params.category_id);
    if (params.search) sp.set('search', params.search);
    if (params.active_only === false) sp.set('active_only', 'false');
    if (params.forceRefresh) sp.set('refresh', '1');

    const res = await fetchJsonWithTimeout(`/api/catalog/posts?${sp.toString()}`, {
      timeoutMs: 8000,
      signal,
    });
    if (!res.ok || !res.json?.success || !Array.isArray(res.json.posts)) {
      return null;
    }
    return {
      count: Number(res.json.count ?? res.json.posts.length),
      totalCount: Number(res.json.totalCount ?? res.json.posts.length),
      page: Number(res.json.page ?? 1),
      limit: Number(res.json.limit ?? params.limit ?? 20),
      offset: Number(res.json.offset ?? 0),
      hasMore: Boolean(res.json.hasMore),
      nextCursor: typeof res.json.nextCursor === 'string' && res.json.nextCursor ? res.json.nextCursor : null,
      posts: res.json.posts,
      source: res.json.source,
    };
  } catch (err: any) {
    if (err?.name === 'AbortError' || signal?.aborted) {
      throw err;
    }
    return null;
  }
}

/**
 * Fetches `/api/catalog/products/:slugOrId` (Edge-cached public product detail, zero DB calls).
 */
export async function fetchCloudflareCatalogProductDetail(
  slugOrId: string
): Promise<CloudflareProductDetailPayload | null> {
  if (typeof window === 'undefined' || !slugOrId) return null;
  try {
    const res = await fetchJsonWithTimeout(
      `/api/catalog/products/${encodeURIComponent(slugOrId)}`,
      { timeoutMs: 6000 }
    );
    if (res.status === 404 && res.json && res.json.success === false) {
      return { product: null, notFound: true };
    }
    if (!res.ok || !res.json?.success || !res.json.product) {
      return null;
    }
    return {
      product: res.json.product,
      ...(Array.isArray(res.json.batch_siblings) ? { batch_siblings: res.json.batch_siblings } : {}),
      source: res.json.source,
    };
  } catch {
    return null;
  }
}

const RESELLER_PRICE_CACHE_TTL_MS = 5 * 60 * 1000;
const RESELLER_PRICE_CACHE_MAX_ENTRIES = 2000;
let resellerPriceCacheUserId: string | null = null;
const resellerPriceCache = new Map<string, { price: number; cachedAt: number }>();

function resetResellerPriceCacheIfUserChanged(userId: string | null): void {
  if (userId !== resellerPriceCacheUserId) {
    resellerPriceCache.clear();
    resellerPriceCacheUserId = userId;
  }
}

export function clearResellerPriceCache(): void {
  resellerPriceCache.clear();
  resellerPriceCacheUserId = null;
}

function getFreshCachedResellerPrice(id: string, now = Date.now()): number | undefined {
  const entry = resellerPriceCache.get(id);
  if (!entry) return undefined;
  if (now - entry.cachedAt >= RESELLER_PRICE_CACHE_TTL_MS || !(entry.price > 0)) {
    resellerPriceCache.delete(id);
    return undefined;
  }
  return entry.price;
}

function setCachedResellerPrice(id: string, price: number, now = Date.now()): void {
  if (!id || !Number.isFinite(price) || price <= 0) return;
  if (resellerPriceCache.has(id)) {
    resellerPriceCache.delete(id);
  } else if (resellerPriceCache.size >= RESELLER_PRICE_CACHE_MAX_ENTRIES) {
    const oldestKey = resellerPriceCache.keys().next().value;
    if (oldestKey) resellerPriceCache.delete(oldestKey);
  }
  resellerPriceCache.set(id, { price, cachedAt: now });
}

/**
 * Synchronously overlays cached positive reseller_price values onto products
 * whose reseller_price is currently missing/zero. Never modifies public catalog caches.
 */
export function overlayCachedResellerPrices<T extends Record<string, any>>(products: T[]): T[] {
  if (!Array.isArray(products) || products.length === 0 || resellerPriceCache.size === 0) {
    return products;
  }
  const now = Date.now();
  let changed = false;
  const next = products.map((p) => {
    if (!p || Number(p.reseller_price) > 0) return p;
    const id = String(p.id || '').trim();
    if (!id) return p;
    const cachedPrice = getFreshCachedResellerPrice(id, now);
    if (cachedPrice && cachedPrice > 0) {
      changed = true;
      return { ...p, reseller_price: cachedPrice };
    }
    return p;
  });
  return changed ? next : products;
}

async function fetchResellerPriceChunk(
  chunk: string[],
  initialToken: string
): Promise<Record<string, number>> {
  const endpointUrl = resolveCatalogApiUrl('/api/catalog/reseller-prices');
  let activeToken = initialToken;
  let refreshedOnce = false;
  const maxAttempts = 2;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    let shouldRetry = false;
    try {
      const res = await fetch(endpointUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${activeToken}`,
        },
        cache: 'no-store',
        body: JSON.stringify({ ids: chunk }),
        signal: controller.signal,
      });
      if (!res.ok) {
        if (res.status === 403) {
          return {};
        }
        if (res.status === 401 && !refreshedOnce && isSupabaseConfigured()) {
          refreshedOnce = true;
          const { data: refreshed } = await supabase.auth.refreshSession().catch(() => ({ data: { session: null } }));
          const nextToken = refreshed?.session?.access_token;
          if (nextToken && nextToken !== activeToken) {
            activeToken = nextToken;
            shouldRetry = true;
          } else {
            return {};
          }
        } else if (res.status === 404) {
          // Local dev / preview without Worker mounted — use active-account-checked Supabase RPC
          return await fetchResellerPricesViaRpc(chunk);
        } else {
          shouldRetry = res.status >= 500 || res.status === 429;
          if (!shouldRetry || attempt === maxAttempts - 1) {
            return res.status >= 500 ? await fetchResellerPricesViaRpc(chunk) : {};
          }
        }
      } else {
        const json = await res.json().catch(() => null);
        if (!json?.success || !json.prices || typeof json.prices !== 'object') {
          return {};
        }
        return json.prices as Record<string, number>;
      }
    } catch {
      shouldRetry = true;
      if (attempt === maxAttempts - 1) {
        return await fetchResellerPricesViaRpc(chunk);
      }
    } finally {
      clearTimeout(timer);
    }

    if (shouldRetry && attempt < maxAttempts - 1) {
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
  return {};
}

async function fetchResellerPricesViaRpc(chunk: string[]): Promise<Record<string, number>> {
  if (!isSupabaseConfigured() || chunk.length === 0) return {};
  try {
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const validUuids = chunk.filter((id) => uuidRegex.test(id));
    if (validUuids.length === 0) return {};
    const { data, error } = await supabase.rpc('get_reseller_prices_secure', {
      p_product_ids: validUuids,
    });
    if (error || !Array.isArray(data)) return {};
    const map: Record<string, number> = {};
    for (const row of data) {
      const pid = String(row?.product_id || row?.id || '').trim();
      const rp = Number(row?.reseller_price);
      if (pid && Number.isFinite(rp) && rp > 0) {
        map[pid] = rp;
      }
    }
    return map;
  } catch {
    return {};
  }
}

/**
 * Fetches private reseller_price map for authenticated resellers ONLY.
 * Uses `Cache-Control: no-store` via POST `/api/catalog/reseller-prices` with a
 * separate user-scoped in-memory cache (positive values only) and one retry on transient failures.
 * Never blocks public catalog rendering; returns empty map for guests or errors.
 */
export async function fetchCloudflareResellerPrices(
  ids: string[]
): Promise<Record<string, number>> {
  if (typeof window === 'undefined' || !Array.isArray(ids) || ids.length === 0) {
    return {};
  }
  const { token, userId } = await getOptionalSessionInfo();
  if (!token || !userId) {
    resetResellerPriceCacheIfUserChanged(null);
    return {};
  }
  resetResellerPriceCacheIfUserChanged(userId);

  const uniqueIds = Array.from(new Set(ids.map((id) => String(id || '').trim()).filter(Boolean)));
  if (uniqueIds.length === 0) return {};

  const now = Date.now();
  const result: Record<string, number> = {};
  const missingIds: string[] = [];

  for (const id of uniqueIds) {
    const cachedPrice = getFreshCachedResellerPrice(id, now);
    if (cachedPrice && cachedPrice > 0) {
      result[id] = cachedPrice;
    } else {
      missingIds.push(id);
    }
  }

  if (missingIds.length === 0) return result;

  const CHUNK_SIZE = 250;
  for (let i = 0; i < missingIds.length; i += CHUNK_SIZE) {
    const chunk = missingIds.slice(i, i + CHUNK_SIZE);
    const freshPrices = await fetchResellerPriceChunk(chunk, token);
    const savedAt = Date.now();
    for (const [id, rawVal] of Object.entries(freshPrices)) {
      const val = Number(rawVal);
      if (id && Number.isFinite(val) && val > 0) {
        result[id] = val;
        setCachedResellerPrice(id, val, savedAt);
      }
    }
  }

  return result;
}

/**
 * Non-blocking helper that overlays authenticated reseller_price values onto public snapshot products.
 * Guest users get the untouched public products immediately with zero network requests.
 * Never overwrites an existing positive reseller_price with 0 or missing values.
 */
export async function hydrateProductsWithResellerPricesIfSignedIn(
  products: Array<Record<string, any>>
): Promise<Array<Record<string, any>>> {
  if (!Array.isArray(products) || products.length === 0) return products;
  const ids = products.map((p) => String(p?.id || '')).filter(Boolean);
  const priceMap = await fetchCloudflareResellerPrices(ids);
  if (Object.keys(priceMap).length === 0) return products;
  return products.map((p) => {
    const id = String(p?.id || '');
    const hydratedPrice = id ? Number(priceMap[id]) : 0;
    return Number.isFinite(hydratedPrice) && hydratedPrice > 0
      ? { ...p, reseller_price: hydratedPrice }
      : p;
  });
}
