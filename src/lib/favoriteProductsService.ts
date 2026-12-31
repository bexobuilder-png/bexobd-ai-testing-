import { supabase, isSupabaseConfigured } from './supabase';
import { dedupeInFlight, queryClient, QUERY_KEYS } from './queryClient';
import { CatalogProduct } from '../data/categoryCatalog';
import { rowToAdminProduct, AdminProductItem, getCachedProducts, PRODUCT_LIST_COLUMNS } from './productsService';
import { loadCategoriesFromSupabase } from './catalogHierarchyService';
import { generateUUID } from './walletLedgerService';
import { getCachedSiteSocialSettings } from './siteSettingsService';
import { overlayCachedResellerPrices, hydrateProductsWithResellerPricesIfSignedIn } from './cloudflareCatalogClient';

const FAVORITE_ACCOUNT_TYPE = 'FAVORITE_PRODUCT';
const LOCAL_FAV_IDS_PREFIX = 'bexo_db_fav_ids_';
const LOCAL_FAV_RAW_IDS_PREFIX = 'bexo_db_fav_raw_ids_';
const LOCAL_FAV_PRODUCTS_PREFIX = 'bexo_db_fav_prods_';

// In-memory state for 0ms instant access across route transitions and mobile navigation
let memoryUserId: string = '';
let memoryFavoriteIds: string[] = [];
let memoryRawFavoriteIds: string[] = [];
const knownProductsById = new Map<string, CatalogProduct>();
let toggleInFlightCount = 0;
let lastFavoriteFetchAt = 0;
let lastFavoriteFetchUid = '';
let lastLocalToggleAt = 0;
const inFlightToggleKeys = new Set<string>();
const productToggleChain = new Map<string, Promise<any>>();

const FAVORITE_SAVE_ERROR_MSG = 'ফেভারিট সেভ হয়নি, আবার চেষ্টা করুন।';

export function isLocalFavoriteToggleRecent(windowMs = 2000): boolean {
  return lastLocalToggleAt > 0 && Date.now() - lastLocalToggleAt < windowMs;
}

export function clearFavoriteState(clearPersistedForUserId?: string): void {
  const uidToClear = clearPersistedForUserId || memoryUserId;
  memoryUserId = '';
  memoryFavoriteIds = [];
  memoryRawFavoriteIds = [];
  knownProductsById.clear();
  toggleInFlightCount = 0;
  lastFavoriteFetchAt = 0;
  lastFavoriteFetchUid = '';
  lastLocalToggleAt = 0;
  inFlightToggleKeys.clear();
  productToggleChain.clear();

  if (uidToClear) {
    queryClient.removeQueries({ queryKey: QUERY_KEYS.favoriteIds(uidToClear) });
  }
  queryClient.removeQueries({ queryKey: ['dashboard', 'favorite_ids'] });

  if (clearPersistedForUserId && typeof window !== 'undefined') {
    try {
      localStorage.removeItem(LOCAL_FAV_IDS_PREFIX + clearPersistedForUserId);
      localStorage.removeItem(LOCAL_FAV_RAW_IDS_PREFIX + clearPersistedForUserId);
      localStorage.removeItem(LOCAL_FAV_PRODUCTS_PREFIX + clearPersistedForUserId);
    } catch {
      // ignore storage cleanup errors
    }
  }

  broadcastFavoritesUpdated([], []);
}

export function adaptAdminProductToCatalog(p: AdminProductItem | any): CatalogProduct {
  return {
    id: String(p.id || ''),
    name: p.name || '',
    code: p.code || '',
    categoryId: p.main_category_id || p.categoryId || p.category_id || '',
    subcategoryId: p.subcategory_id || p.subcategoryId || '',
    subcategoryName: p.subcategory_name || p.subcategoryName || '',
    categoryName: p.main_category_name || p.categoryName || p.category_name || '',
    reseller_price: Number(p.reseller_price || 0),
    regular_price: Number(p.regular_price || 0),
    stock_status: p.stock_status || 'in_stock',
    stock_count: p.stock_quantity ?? p.stock_count ?? 100,
    image_url: p.image_url || '',
    gallery: Array.isArray(p.gallery) && p.gallery.length > 0 ? p.gallery : (p.image_url ? [p.image_url] : []),
    description: p.description || '',
    sizes: Array.isArray(p.sizes) ? p.sizes.map((s: any) => String(s || '').trim()).filter(Boolean) : [],
    colors: Array.isArray(p.colors)
      ? p.colors.map((c: any) => String(c || '').trim()).filter((c: string) => Boolean(c) && c.toLowerCase() !== 'default')
      : [],
    delivery_inside: p.delivery_inside ?? getCachedSiteSocialSettings().delivery_dhaka,
    delivery_outside: p.delivery_outside ?? getCachedSiteSocialSettings().delivery_outside,
    is_admin_uploaded: true,
    is_new_post: Boolean(p.is_new || p.is_new_post),
    is_boosting: Boolean(p.is_boosting),
    is_top_selling: Boolean(p.is_top_selling),
    is_verified: Boolean(p.is_verified),
    unit: p.unit || 'Piece',
    rating: p.rating,
    created_at: p.created_at || new Date().toISOString()
  };
}

function registerKnownProduct(prod: CatalogProduct) {
  if (!prod || !prod.id) return;
  const prodId = String(prod.id);
  const existing = knownProductsById.get(prodId);
  const safeProd =
    existing && Number(existing.reseller_price) > 0 && !(Number(prod.reseller_price) > 0)
      ? { ...prod, reseller_price: existing.reseller_price }
      : prod;
  knownProductsById.set(prodId, safeProd);
  if (safeProd.code) {
    knownProductsById.set(String(safeProd.code), safeProd);
  }
}

function loadPersistedCacheForUser(uid: string) {
  if (!uid || typeof window === 'undefined') return;
  if (memoryUserId && memoryUserId !== uid) {
    // Never retain another user's in-memory favorites or known product map on user switch
    memoryFavoriteIds = [];
    memoryRawFavoriteIds = [];
    knownProductsById.clear();
    lastFavoriteFetchAt = 0;
    lastFavoriteFetchUid = '';
    inFlightToggleKeys.clear();
    productToggleChain.clear();
  }
  try {
    const rawIds = localStorage.getItem(LOCAL_FAV_IDS_PREFIX + uid);
    if (rawIds) {
      const parsedIds = JSON.parse(rawIds);
      if (Array.isArray(parsedIds)) {
        memoryFavoriteIds = Array.from(new Set(parsedIds.filter(Boolean).map(String)));
      }
    } else {
      memoryFavoriteIds = [];
    }

    const rawStoredIds = localStorage.getItem(LOCAL_FAV_RAW_IDS_PREFIX + uid);
    if (rawStoredIds) {
      const parsedRawIds = JSON.parse(rawStoredIds);
      if (Array.isArray(parsedRawIds)) {
        memoryRawFavoriteIds = Array.from(new Set(parsedRawIds.filter(Boolean).map(String)));
      }
    } else {
      memoryRawFavoriteIds = [...memoryFavoriteIds];
    }

    const rawProds = localStorage.getItem(LOCAL_FAV_PRODUCTS_PREFIX + uid);
    if (rawProds) {
      const parsedProds = JSON.parse(rawProds);
      if (Array.isArray(parsedProds)) {
        for (const prod of parsedProds) {
          if (prod && prod.id) {
            registerKnownProduct(prod);
          }
        }
      }
    }
    memoryUserId = uid;
  } catch {
    // ignore storage errors
  }
}

function savePersistedCacheForUser(
  uid: string,
  favIds: string[],
  rawFavIds?: string[],
  markFetched = false
) {
  if (!uid || typeof window === 'undefined') return;
  const dedupedFavIds = Array.from(new Set(favIds.filter(Boolean).map(String)));
  const dedupedRawIds = Array.from(
    new Set((rawFavIds ? rawFavIds : memoryRawFavoriteIds).filter(Boolean).map(String))
  );
  memoryUserId = uid;
  memoryFavoriteIds = dedupedFavIds;
  memoryRawFavoriteIds = dedupedRawIds;

  if (markFetched) {
    lastFavoriteFetchUid = uid;
    lastFavoriteFetchAt = Date.now();
  }

  try {
    localStorage.setItem(LOCAL_FAV_IDS_PREFIX + uid, JSON.stringify(dedupedFavIds));
    localStorage.setItem(LOCAL_FAV_RAW_IDS_PREFIX + uid, JSON.stringify(dedupedRawIds));

    // Merge with previously cached products so we never shrink or lose cards for IDs still favorited
    const mergedByKey = new Map<string, CatalogProduct>();
    const existingRawProds = localStorage.getItem(LOCAL_FAV_PRODUCTS_PREFIX + uid);
    if (existingRawProds) {
      const parsedExisting = JSON.parse(existingRawProds);
      if (Array.isArray(parsedExisting)) {
        for (const prod of parsedExisting) {
          if (prod && prod.id) {
            const pId = String(prod.id);
            mergedByKey.set(pId, prod);
            if (prod.code) mergedByKey.set(String(prod.code), prod);
            if (!knownProductsById.has(pId)) {
              registerKnownProduct(prod);
            }
          }
        }
      }
    }

    for (const [key, prod] of knownProductsById.entries()) {
      if (prod && prod.id) {
        mergedByKey.set(key, prod);
      }
    }

    const idsToKeep = Array.from(new Set([...dedupedRawIds, ...dedupedFavIds]));
    const prodsToSave: CatalogProduct[] = [];
    const seenIds = new Set<string>();
    for (const id of idsToKeep) {
      const p = mergedByKey.get(String(id));
      if (p && p.id && !seenIds.has(String(p.id))) {
        seenIds.add(String(p.id));
        prodsToSave.push(p);
      }
    }

    localStorage.setItem(LOCAL_FAV_PRODUCTS_PREFIX + uid, JSON.stringify(prodsToSave));
  } catch {
    // ignore quota errors
  }
}

function populateKnownProductsFromCache() {
  const cached = getCachedProducts();
  if (Array.isArray(cached)) {
    const hydratedCached = overlayCachedResellerPrices(cached);
    for (const item of hydratedCached) {
      if (item && item.id) {
        const adapted = adaptAdminProductToCatalog(item);
        registerKnownProduct(adapted);
      }
    }
  }
}

function buildOrderedProductsList(favIds: string[]): CatalogProduct[] {
  populateKnownProductsFromCache();
  const ordered: CatalogProduct[] = [];
  const seen = new Set<string>();
  for (const id of favIds) {
    const prod = knownProductsById.get(String(id));
    if (prod && (prod as any).is_active !== false && !seen.has(prod.id)) {
      seen.add(prod.id);
      ordered.push(prod);
    }
  }
  return ordered;
}

function broadcastFavoritesUpdated(favoriteIds: string[], products?: CatalogProduct[]) {
  if (typeof window !== 'undefined') {
    const dedupedIds = Array.from(new Set(favoriteIds.filter(Boolean).map(String)));
    const resolvedProducts = Array.isArray(products) ? products : buildOrderedProductsList(dedupedIds);
    window.dispatchEvent(
      new CustomEvent('bexo_favorites_updated', {
        detail: { favoriteIds: dedupedIds, products: resolvedProducts }
      })
    );
  }
}

/**
 * Synchronous 0ms getter for initial component mount so mobile navigation never flashes empty state
 */
export function getInitialFavoriteState(userId?: string): {
  favoriteIds: string[];
  products: CatalogProduct[];
} {
  if (!userId) {
    return { favoriteIds: [], products: [] };
  }
  if (userId !== memoryUserId) {
    loadPersistedCacheForUser(userId);
  }
  const dedupedIds = Array.from(new Set(memoryFavoriteIds));
  const products = buildOrderedProductsList(dedupedIds);
  return {
    favoriteIds: dedupedIds,
    products
  };
}

/**
 * Resolve the currently authenticated user ID from Supabase session
 */
async function resolveActiveUserId(providedUserId?: string): Promise<string | null> {
  if (providedUserId && providedUserId.trim()) {
    const clean = providedUserId.trim();
    if (clean !== memoryUserId) {
      loadPersistedCacheForUser(clean);
    }
    return clean;
  }
  if (!isSupabaseConfigured()) return null;
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    if (sessionData?.session?.user?.id) {
      const uid = sessionData.session.user.id;
      if (uid !== memoryUserId) {
        loadPersistedCacheForUser(uid);
      }
      return uid;
    }
    const { data: userData } = await supabase.auth.getUser();
    const uid = userData?.user?.id || null;
    if (uid && uid !== memoryUserId) {
      loadPersistedCacheForUser(uid);
    }
    return uid;
  } catch {
    return null;
  }
}

async function fetchRawFavoriteIdsFromDb(uid: string): Promise<{ ids: string[]; error?: string }> {
  const tableRes = await supabase
    .from('payout_accounts')
    .select('id, account_number, created_at')
    .eq('user_id', uid)
    .eq('account_type', FAVORITE_ACCOUNT_TYPE)
    .order('created_at', { ascending: false });

  if (tableRes.error) {
    return {
      ids: memoryUserId === uid ? [...memoryRawFavoriteIds] : [],
      error: tableRes.error.message
    };
  }

  const tableIds: string[] = [];
  if (Array.isArray(tableRes.data)) {
    for (const row of tableRes.data) {
      const prodId = String(row.account_number || '').trim();
      if (prodId && !tableIds.includes(prodId)) {
        tableIds.push(prodId);
      }
    }
  }

  return { ids: tableIds };
}

/**
 * Fetch resolved active favorite product IDs for the authenticated user.
 * Uses the exact same resolved product list as fetchUserFavoriteProducts (single source of truth).
 */
export async function fetchUserFavoriteIds(userId?: string, forceRefresh = false): Promise<string[]> {
  const { favoriteIds } = await fetchUserFavoriteProducts(userId, forceRefresh);
  return favoriteIds;
}

/**
 * Fetch full live product records for the user's favorite products directly from Supabase database.
 * NEVER auto-deletes favorite rows from payout_accounts; inactive or missing products are simply
 * omitted from the resolved active list everywhere while keeping the user's favorite row intact.
 */
export async function fetchUserFavoriteProducts(
  userId?: string,
  forceRefresh = false
): Promise<{
  products: CatalogProduct[];
  favoriteIds: string[];
  error?: string;
}> {
  const uid = await resolveActiveUserId(userId);
  if (!uid) {
    return { products: [], favoriteIds: [] };
  }

  if (toggleInFlightCount > 0 && memoryUserId === uid) {
    const products = buildOrderedProductsList(memoryFavoriteIds);
    return {
      products,
      favoriteIds: [...memoryFavoriteIds]
    };
  }

  if (!isSupabaseConfigured()) {
    return {
      products: buildOrderedProductsList(memoryFavoriteIds),
      favoriteIds: [...memoryFavoriteIds],
      error: 'ডাটাবেস সংযোগ পাওয়া যায়নি।'
    };
  }

  if (
    !forceRefresh &&
    lastFavoriteFetchUid === uid &&
    Date.now() - lastFavoriteFetchAt < 30_000 &&
    memoryUserId === uid
  ) {
    return {
      products: buildOrderedProductsList(memoryFavoriteIds),
      favoriteIds: [...memoryFavoriteIds]
    };
  }

  return dedupeInFlight(`fav_products_${uid}`, async () => {
    try {
      const rawRes = await fetchRawFavoriteIdsFromDb(uid);

      if (toggleInFlightCount > 0 && memoryUserId === uid) {
        const products = buildOrderedProductsList(memoryFavoriteIds);
        return {
          products,
          favoriteIds: [...memoryFavoriteIds]
        };
      }

      if (rawRes.error) {
        // Keep existing cache untouched on DB error
        const cachedProducts = buildOrderedProductsList(memoryFavoriteIds);
        return {
          products: cachedProducts,
          favoriteIds: [...memoryFavoriteIds],
          error: rawRes.error
        };
      }

      const rawFavoriteIds = rawRes.ids;
      if (rawFavoriteIds.length === 0) {
        savePersistedCacheForUser(uid, [], [], true);
        queryClient.setQueryData(QUERY_KEYS.favoriteIds(uid), []);
        broadcastFavoritesUpdated([], []);
        return { products: [], favoriteIds: [] };
      }

      // Filter valid UUIDs vs custom IDs/codes to query Supabase products table cleanly in chunks of 100
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const validUuids = rawFavoriteIds.filter((id) => uuidRegex.test(id));
      const nonUuids = rawFavoriteIds.filter((id) => !uuidRegex.test(id));

      await loadCategoriesFromSupabase();
      const fetchedRows: any[] = [];
      let queryErrored = false;

      const CHUNK_SIZE = 100;
      for (let i = 0; i < validUuids.length; i += CHUNK_SIZE) {
        const chunk = validUuids.slice(i, i + CHUNK_SIZE);
        const { data, error: uuidErr } = await supabase
          .from('products')
          .select(PRODUCT_LIST_COLUMNS)
          .in('id', chunk);

        if (uuidErr) {
          queryErrored = true;
        } else if (data && data.length > 0) {
          fetchedRows.push(...data);
        }
      }

      for (let i = 0; i < nonUuids.length; i += CHUNK_SIZE) {
        const chunk = nonUuids.slice(i, i + CHUNK_SIZE);
        const { data: codeData, error: codeErr } = await supabase
          .from('products')
          .select(PRODUCT_LIST_COLUMNS)
          .in('code', chunk);

        if (codeErr) {
          queryErrored = true;
        } else if (codeData && codeData.length > 0) {
          fetchedRows.push(...codeData);
        }
      }

      if (toggleInFlightCount > 0 && memoryUserId === uid) {
        const products = buildOrderedProductsList(memoryFavoriteIds);
        return {
          products,
          favoriteIds: [...memoryFavoriteIds]
        };
      }

      // On product query failure: keep existing cache untouched and surface error
      if (queryErrored) {
        const cachedProducts = buildOrderedProductsList(memoryFavoriteIds);
        return {
          products: cachedProducts,
          favoriteIds: [...memoryFavoriteIds],
          error: 'ডাটাবেস থেকে ফেভারিট প্রোডাক্ট লোড করতে সমস্যা হয়েছে।'
        };
      }

      if (fetchedRows.length > 0) {
        const hydrated = await hydrateProductsWithResellerPricesIfSignedIn(fetchedRows);
        fetchedRows.length = 0;
        fetchedRows.push(...hydrated);
      }

      const freshActiveByKey = new Map<string, CatalogProduct>();
      const inactiveKeys = new Set<string>();

      for (const row of fetchedRows) {
        if (row.is_active === false) {
          if (row.id) inactiveKeys.add(String(row.id));
          if (row.code) inactiveKeys.add(String(row.code));
          continue;
        }
        const adminProd = rowToAdminProduct(row);
        const catalogProd = {
          ...adaptAdminProductToCatalog(adminProd),
          stock_quantity: row.stock_quantity ?? 100,
          updated_at: row.updated_at || row.created_at
        } as CatalogProduct;
        registerKnownProduct(catalogProd);
        freshActiveByKey.set(catalogProd.id, catalogProd);
        if (catalogProd.code) {
          freshActiveByKey.set(String(catalogProd.code), catalogProd);
        }
      }

      const orderedProducts: CatalogProduct[] = [];
      const resolvedIds: string[] = [];
      const seenProductIds = new Set<string>();

      for (const favId of rawFavoriteIds) {
        const key = String(favId);
        if (inactiveKeys.has(key)) continue;

        const prod = freshActiveByKey.get(key);
        if (prod && (prod as any).is_active !== false && !seenProductIds.has(prod.id)) {
          seenProductIds.add(prod.id);
          orderedProducts.push(prod);
          resolvedIds.push(prod.id);
        }
      }

      savePersistedCacheForUser(uid, resolvedIds, rawFavoriteIds, true);
      queryClient.setQueryData(QUERY_KEYS.favoriteIds(uid), resolvedIds);
      broadcastFavoritesUpdated(resolvedIds, orderedProducts);

      return {
        products: orderedProducts,
        favoriteIds: resolvedIds
      };
    } catch (err: any) {
      console.error('Exception loading favorite products from database:', err);
      const fallbackProducts = buildOrderedProductsList(memoryFavoriteIds);
      return {
        products: fallbackProducts,
        favoriteIds: [...memoryFavoriteIds],
        error: err.message || 'ডাটাবেস থেকে ফেভারিট প্রোডাক্ট লোড করতে সমস্যা হয়েছে।'
      };
    }
  });
}

/**
 * Toggle a product in the user's database favorites (Insert if not favorited, Delete if already favorited).
 * Serialized per product ID and rejects/ignores re-taps while a write for the same product is in flight.
 * Never swallows DB write failures; rolls back UI & cache on error and returns Bangla failure text.
 */
export async function toggleFavoriteProductInDb(
  product: CatalogProduct | { id: string; name?: string; code?: string; [key: string]: any },
  userId?: string
): Promise<{
  isFavorite: boolean;
  favoriteIds: string[];
  products: CatalogProduct[];
  error?: string;
  ignored?: boolean;
}> {
  const uid = await resolveActiveUserId(userId);
  if (!uid) {
    return {
      isFavorite: false,
      favoriteIds: [],
      products: [],
      error: 'ফেভারিট লিস্টে যুক্ত করতে অনুগ্রহ করে লগইন করুন।'
    };
  }

  const targetProductId = String(product?.id || '').trim();
  const targetProductCode = String(product?.code || '').trim();
  if (!targetProductId) {
    return {
      isFavorite: false,
      favoriteIds: [...memoryFavoriteIds],
      products: buildOrderedProductsList(memoryFavoriteIds),
      error: 'প্রোডাক্ট আইডি সঠিক নয়।'
    };
  }

  const lockKey = `${uid}:${targetProductId}`;
  // Ignore rapid re-tap while this product's DB write is currently in flight
  if (inFlightToggleKeys.has(lockKey)) {
    const currentIsFav =
      memoryFavoriteIds.includes(targetProductId) ||
      (targetProductCode ? memoryFavoriteIds.includes(targetProductCode) : false);
    return {
      isFavorite: currentIsFav,
      favoriteIds: [...memoryFavoriteIds],
      products: buildOrderedProductsList(memoryFavoriteIds),
      ignored: true
    };
  }

  inFlightToggleKeys.add(lockKey);

  const prevPromise = productToggleChain.get(lockKey) || Promise.resolve();
  const currentPromise = prevPromise.then(async () => {
    populateKnownProductsFromCache();
    if (product && (product.name || (product as any).image_url)) {
      const adapted = adaptAdminProductToCatalog(product);
      registerKnownProduct(adapted);
    }

    const targetKeys = Array.from(new Set([targetProductId, targetProductCode].filter(Boolean)));
    const prevResolvedIds = [...memoryFavoriteIds];
    const prevRawIds = [...memoryRawFavoriteIds];

    const wasFavorite = targetKeys.some(
      (key) => memoryFavoriteIds.includes(key) || memoryRawFavoriteIds.includes(key)
    );
    const isNowFavorite = !wasFavorite;
    const nextFavoriteIds = isNowFavorite
      ? [targetProductId, ...memoryFavoriteIds.filter((id) => !targetKeys.includes(id))]
      : memoryFavoriteIds.filter((id) => !targetKeys.includes(id));
    const nextRawIds = isNowFavorite
      ? [targetProductId, ...memoryRawFavoriteIds.filter((id) => !targetKeys.includes(id))]
      : memoryRawFavoriteIds.filter((id) => !targetKeys.includes(id));

    // Optimistic immediate UI/cache update (reverted cleanly if DB write fails)
    lastLocalToggleAt = Date.now();
    savePersistedCacheForUser(uid, nextFavoriteIds, nextRawIds, false);
    queryClient.setQueryData(QUERY_KEYS.favoriteIds(uid), nextFavoriteIds);
    broadcastFavoritesUpdated(nextFavoriteIds);

    if (!isSupabaseConfigured()) {
      return {
        isFavorite: isNowFavorite,
        favoriteIds: nextFavoriteIds,
        products: buildOrderedProductsList(nextFavoriteIds)
      };
    }

    toggleInFlightCount += 1;
    try {
      lastLocalToggleAt = Date.now();

      if (!isNowFavorite) {
        const { error: deleteErr } = await supabase
          .from('payout_accounts')
          .delete()
          .eq('user_id', uid)
          .eq('account_type', FAVORITE_ACCOUNT_TYPE)
          .in('account_number', targetKeys);

        if (deleteErr) throw deleteErr;
      } else {
        const { data: existingRows, error: selectErr } = await supabase
          .from('payout_accounts')
          .select('id')
          .eq('user_id', uid)
          .eq('account_type', FAVORITE_ACCOUNT_TYPE)
          .in('account_number', targetKeys);

        if (selectErr) throw selectErr;

        if (!existingRows || existingRows.length === 0) {
          const { error: insertErr } = await supabase
            .from('payout_accounts')
            .insert([
              {
                id: generateUUID(),
                user_id: uid,
                account_type: FAVORITE_ACCOUNT_TYPE,
                account_number: targetProductId,
                bank_name: product.code || '',
                account_holder: product.name || '',
                branch_name: 'FAVORITE',
                is_default: false
              }
            ]);

          if (insertErr && insertErr.code !== '23505') {
            throw insertErr;
          }
        }
      }

      lastLocalToggleAt = Date.now();
      const updatedProducts = buildOrderedProductsList(nextFavoriteIds);
      broadcastFavoritesUpdated(nextFavoriteIds, updatedProducts);

      return {
        isFavorite: isNowFavorite,
        favoriteIds: nextFavoriteIds,
        products: updatedProducts
      };
    } catch (err: any) {
      console.error('Error toggling favorite product in database:', err);
      // Roll back memory IDs, localStorage cache, React Query cache, and sidebar broadcast
      savePersistedCacheForUser(uid, prevResolvedIds, prevRawIds, false);
      queryClient.setQueryData(QUERY_KEYS.favoriteIds(uid), prevResolvedIds);
      const revertedProducts = buildOrderedProductsList(prevResolvedIds);
      broadcastFavoritesUpdated(prevResolvedIds, revertedProducts);
      return {
        isFavorite: wasFavorite,
        favoriteIds: prevResolvedIds,
        products: revertedProducts,
        error: FAVORITE_SAVE_ERROR_MSG
      };
    } finally {
      toggleInFlightCount = Math.max(0, toggleInFlightCount - 1);
    }
  });

  productToggleChain.set(lockKey, currentPromise.catch(() => {}));
  try {
    return await currentPromise;
  } finally {
    inFlightToggleKeys.delete(lockKey);
    if (productToggleChain.get(lockKey) === currentPromise) {
      productToggleChain.delete(lockKey);
    }
  }
}

