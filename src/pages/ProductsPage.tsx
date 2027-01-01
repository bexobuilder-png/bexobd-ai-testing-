import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { CheckCircle2, Clock } from 'lucide-react';
import DashboardLayout from '../components/dashboard/DashboardLayout';
import { CatalogProduct, MainCategorySection, SubCategoryItem } from '../data/categoryCatalog';
import ProductFeed from '../components/dashboard/ProductFeed';
import CategoryProductList, { type CategoryListSortBy } from '../components/dashboard/CategoryProductList';
import CategoryProductGridSection from '../components/dashboard/CategoryProductGridSection';
import { safeNavigateBack } from '../lib/navigationUtils';
import FavoriteProductGrid from '../components/dashboard/FavoriteProductGrid';
import ProductVideosView from '../components/dashboard/ProductVideosView';
import QuickOrderModal from '../components/dashboard/QuickOrderModal';
import BoostingProductsFeed from '../components/dashboard/BoostingProductsFeed';
import TopSellingProductsFeed from '../components/dashboard/TopSellingProductsFeed';
import ProductAdvancedSearch from '../components/dashboard/ProductAdvancedSearch';
import { supabase } from '../lib/supabase';
import {
  DEFAULT_PRODUCTS_PAGE_SIZE,
  fetchCategoryProductCounts,
  fetchProductsPage,
  getCachedProducts
} from '../lib/productsService';
import { loadCategoriesFromSupabase, getAllMergedCategories } from '../lib/catalogHierarchyService';
import { downloadHdProductImage } from '../lib/imageOptimizer';
import { fetchCloudflareCatalogPosts } from '../lib/cloudflareCatalogClient';
import { groupProductsIntoPosts, toCatalogPostProduct } from '../lib/postMedia';
import { useAuth } from '../contexts/AuthContext';
import {
  fetchUserFavoriteProducts,
  getInitialFavoriteState,
  isLocalFavoriteToggleRecent,
  toggleFavoriteProductInDb
} from '../lib/favoriteProductsService';
import { emitAddedToCartToast } from '../components/ui/AddedToCartToastCard';
import { GlassButton } from '@/components/liquid-glass';

const VALID_LIST_SORTS: CategoryListSortBy[] = [
  'default',
  'code_serial',
  'newest',
  'popular',
  'most_ordered',
  'price_low',
  'price_high',
  'profit',
];

function parseSortParam(raw: string | null): CategoryListSortBy {
  if (raw && VALID_LIST_SORTS.includes(raw as CategoryListSortBy)) {
    return raw as CategoryListSortBy;
  }
  return 'default';
}

function resolveCatalogSelection(
  catParam: string | null,
  subParam: string | null,
  merged: MainCategorySection[]
): { sub: SubCategoryItem | null; catId: string | null; catName: string } {
  if (!catParam && !subParam) {
    return { sub: null, catId: null, catName: '' };
  }

  if (subParam) {
    if (catParam) {
      const preferredMain = merged.find(
        c => c.id === catParam || c.nameBn === catParam || c.name === catParam
      );
      const preferredSub = preferredMain?.subcategories.find(
        s => s.id === subParam || s.slug === subParam || s.name === subParam
      );
      if (preferredMain && preferredSub) {
        return {
          sub: preferredSub,
          catId: preferredMain.id,
          catName: preferredMain.nameBn || preferredMain.name,
        };
      }
    }
    for (const mainCat of merged) {
      const matchedSub = mainCat.subcategories.find(
        s => s.id === subParam || s.slug === subParam || s.name === subParam
      );
      if (matchedSub) {
        return {
          sub: matchedSub,
          catId: mainCat.id,
          catName: mainCat.nameBn || mainCat.name,
        };
      }
    }
  }

  if (catParam) {
    const matchedMain = merged.find(
      c => c.id === catParam || c.nameBn === catParam || c.name === catParam
    );
    if (matchedMain) {
      return {
        sub: null,
        catId: matchedMain.id,
        catName: matchedMain.nameBn || matchedMain.name,
      };
    }
    for (const mainCat of merged) {
      const matchedSub = mainCat.subcategories.find(
        s => s.id === catParam || s.slug === catParam || s.name === catParam
      );
      if (matchedSub) {
        return {
          sub: matchedSub,
          catId: mainCat.id,
          catName: mainCat.nameBn || mainCat.name,
        };
      }
    }
  }

  return { sub: null, catId: null, catName: '' };
}

function getInitialCachedDashboardList(
  catId: string | null,
  sub: SubCategoryItem | null,
  query: string,
  filter: string | null
): CatalogProduct[] {
  const cached = getCachedProducts();
  if (!cached || cached.length === 0) return [];
  const cleanQ = query.trim().toLowerCase();
  let items = cached;
  if (filter === 'stockout') {
    items = items.filter((p) => p.stock_status === 'out_of_stock' || Number((p as any).stock_quantity ?? 100) <= 0);
  }
  if (sub) {
    items = items.filter((p) => {
      const pSubId = (p as any).subcategory_id || '';
      const pSubName = (p as any).subcategory_name || '';
      return (
        pSubId === sub.id ||
        (p as any).category_id === sub.id ||
        (sub.slug && (pSubId === sub.slug || (p.slug || '').includes(sub.slug))) ||
        pSubName.toLowerCase().trim() === sub.name.toLowerCase().trim()
      );
    });
  } else if (catId) {
    items = items.filter(
      (p) =>
        (p as any).main_category_id === catId ||
        (p as any).category_id === catId ||
        (p.slug || '').includes(catId)
    );
  }
  if (cleanQ) {
    items = items.filter(
      (p) =>
        (p.name || '').toLowerCase().includes(cleanQ) ||
        (p.code || '').toLowerCase().includes(cleanQ)
    );
  }
  return items as unknown as CatalogProduct[];
}

export default function ProductsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const filter = searchParams.get('filter');
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const activeUserId = user?.id || profile?.id || '';

  const [notification, setNotification] = useState<string | null>(null);
  const [selectedProductForOrder, setSelectedProductForOrder] = useState<CatalogProduct | null>(null);

  const initialSelection = resolveCatalogSelection(
    searchParams.get('category'),
    searchParams.get('sub'),
    getAllMergedCategories([])
  );
  const initialUrlQuery = searchParams.get('q') || '';
  const initialUrlPage = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
  const initialUrlSort = parseSortParam(searchParams.get('sort'));
  const initialUrlView: 'compact' | 'grid' = searchParams.get('view') === 'grid' ? 'grid' : 'compact';

  const initialSeededList =
    initialSelection.sub || initialSelection.catId || filter === 'stockout'
      ? getInitialCachedDashboardList(initialSelection.catId, initialSelection.sub, initialUrlQuery, filter)
      : [];

  // Category state
  const [selectedSubcategory, setSelectedSubcategory] = useState<SubCategoryItem | null>(initialSelection.sub);
  const [selectedCategoryName, setSelectedCategoryName] = useState<string>(initialSelection.catName);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(initialSelection.catId);
  const [catalogVersion, setCatalogVersion] = useState<number>(0);

  // Server-paginated "নতুন পোস্ট" (filter === 'new') feed state (50 per page)
  const [newFeedItems, setNewFeedItems] = useState<CatalogProduct[]>(() =>
    filter === 'new'
      ? (getCachedProducts().filter((p) => (p as any).is_new !== false && (p as any).is_new_post !== false) as unknown as CatalogProduct[])
      : []
  );
  const [newFeedPage, setNewFeedPage] = useState(1);
  const [newFeedHasMore, setNewFeedHasMore] = useState(false);
  const [newFeedLoading, setNewFeedLoading] = useState(false);
  const [newFeedLoadingMore, setNewFeedLoadingMore] = useState(false);

  // Server-paginated category/subcategory/stockout list state (50 per page)
  const [listItems, setListItems] = useState<CatalogProduct[]>(initialSeededList);
  const [listTotalCount, setListTotalCount] = useState(initialSeededList.length);
  const [listPage, setListPage] = useState(initialUrlPage);
  const [listHasMore, setListHasMore] = useState(false);
  const [listLoading, setListLoading] = useState(false);
  const [listSearch, setListSearch] = useState(initialUrlQuery);
  const [debouncedListSearch, setDebouncedListSearch] = useState(initialUrlQuery);
  const [listSort, setListSort] = useState<CategoryListSortBy>(initialUrlSort);
  const [listViewMode, setListViewMode] = useState<'compact' | 'grid'>(initialUrlView);

  const lastSyncedUrlQueryRef = useRef<string>(initialUrlQuery);
  const prevFilterRef = useRef<string | null>(null);
  const prevListScopeKeyRef = useRef<string>(
    `${filter || ''}|${initialSelection.catId || ''}|${initialSelection.sub?.id || ''}|${initialUrlQuery}|${initialUrlSort}`
  );

  const isCategoryListActive = Boolean(
    selectedSubcategory ||
      selectedCategoryId ||
      (filter &&
        !['new', 'favorites', 'videos', 'search', 'boosting', 'top-selling', 'customize'].includes(filter) &&
        !searchParams.has('search'))
  );

  // Debounce list search term (300ms) and persist to URL without pushing history per keystroke
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedListSearch(listSearch);
      if (!isCategoryListActive) return;
      const currentUrlQ = searchParams.get('q') || '';
      if (listSearch !== currentUrlQ) {
        lastSyncedUrlQueryRef.current = listSearch;
        setListPage(1);
        setSearchParams(
          prev => {
            const next = new URLSearchParams(prev);
            if (listSearch.trim()) {
              next.set('q', listSearch);
            } else {
              next.delete('q');
            }
            next.delete('page');
            return next;
          },
          { replace: true }
        );
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [listSearch, isCategoryListActive, searchParams, setSearchParams]);

  const activeSiblingSubcategories = useMemo(() => {
    const targetCatId = selectedSubcategory?.categoryId || selectedCategoryId;
    if (!targetCatId) return [];
    const merged = getAllMergedCategories([], undefined, { hideEmpty: true });
    const matched = merged.find(
      c => c.id === targetCatId || c.nameBn === selectedCategoryName || c.name === selectedCategoryName
    );
    return matched?.subcategories || [];
  }, [selectedSubcategory, selectedCategoryId, selectedCategoryName, catalogVersion]);

  // Database-driven Favorites state (initialized synchronously from user's synced state)
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() =>
    getInitialFavoriteState(activeUserId).favoriteIds
  );
  const [favoriteProducts, setFavoriteProducts] = useState<CatalogProduct[]>(() =>
    getInitialFavoriteState(activeUserId).products
  );
  const [isFavoritesLoading, setIsFavoritesLoading] = useState<boolean>(false);
  const [favoritesError, setFavoritesError] = useState<string | null>(null);

  // Sync URL ?category= / ?sub= / ?page= / ?q= / ?sort= / ?view= on mount & browser Back/Forward (POP)
  useEffect(() => {
    let active = true;
    const catParam = searchParams.get('category');
    const subParam = searchParams.get('sub');
    const urlPage = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const urlQuery = searchParams.get('q') || '';
    const urlSort = parseSortParam(searchParams.get('sort'));
    const urlView: 'compact' | 'grid' = searchParams.get('view') === 'grid' ? 'grid' : 'compact';

    setListPage(urlPage);
    setListSort(urlSort);
    setListViewMode(urlView);

    if (urlQuery !== lastSyncedUrlQueryRef.current) {
      lastSyncedUrlQueryRef.current = urlQuery;
      setListSearch(urlQuery);
      setDebouncedListSearch(urlQuery);
    }

    if (!catParam && !subParam) {
      setSelectedSubcategory(null);
      setSelectedCategoryId(null);
      setSelectedCategoryName('');
      return;
    }

    // Synchronous resolution first to prevent flashing CategoryProductGridSection on Back
    const syncMatch = resolveCatalogSelection(catParam, subParam, getAllMergedCategories([]));
    if (syncMatch.catId || syncMatch.sub) {
      setSelectedSubcategory(syncMatch.sub);
      setSelectedCategoryId(syncMatch.catId);
      setSelectedCategoryName(syncMatch.catName);
    }

    loadCategoriesFromSupabase().then(() => {
      if (!active) return;
      const asyncMatch = resolveCatalogSelection(catParam, subParam, getAllMergedCategories([]));
      if (asyncMatch.catId || asyncMatch.sub) {
        setSelectedSubcategory(asyncMatch.sub);
        setSelectedCategoryId(asyncMatch.catId);
        setSelectedCategoryName(asyncMatch.catName);
      }
    });

    return () => {
      active = false;
    };
  }, [filter, searchParams]);

  useEffect(() => {
    const handleSidebarClick = () => {
      setSelectedSubcategory(null);
      setSelectedCategoryId(null);
      setListPage(1);
    };
    window.addEventListener('bexo_sidebar_nav', handleSidebarClick);
    return () => window.removeEventListener('bexo_sidebar_nav', handleSidebarClick);
  }, []);

  // Sync initial favorite state as soon as activeUserId becomes available
  useEffect(() => {
    if (activeUserId) {
      const initial = getInitialFavoriteState(activeUserId);
      setFavoriteIds(initial.favoriteIds);
      setFavoriteProducts(initial.products);
    } else {
      setFavoriteIds([]);
      setFavoriteProducts([]);
    }
  }, [activeUserId]);

  const loadFavoritesFromDatabase = useCallback(async (showSpinner = false) => {
    if (showSpinner) {
      setIsFavoritesLoading(true);
    }
    try {
      const { products: dbFavProducts, favoriteIds: dbFavIds, error } = await fetchUserFavoriteProducts(activeUserId, true);
      setFavoriteIds(dbFavIds);
      setFavoriteProducts(dbFavProducts);
      setFavoritesError(error || null);
    } catch (e: any) {
      console.error('Error loading favorites from database:', e);
      setFavoritesError(e?.message || 'ফেভারিট প্রোডাক্ট লোড করতে সমস্যা হয়েছে।');
    } finally {
      if (showSpinner) {
        setIsFavoritesLoading(false);
      }
    }
  }, [activeUserId]);

  // Load version-cached categories & lightweight active product + category counts
  useEffect(() => {
    loadCategoriesFromSupabase();
    if (!filter && !selectedSubcategory && !selectedCategoryId) {
      fetchCategoryProductCounts().catch(() => {});
    }
    if (filter === 'favorites') {
      loadFavoritesFromDatabase(true);
    }
  }, [activeUserId, filter, selectedSubcategory, selectedCategoryId, loadFavoritesFromDatabase]);

  // Paginated loader for "নতুন পোস্ট" feed
  const newFeedReqIdRef = useRef(0);
  const newFeedNextCursorRef = useRef<string | null>(null);
  const loadNewFeedPage = useCallback(async (pageToLoad: number, append: boolean, restorePagesCount = 1, forceRefresh = false) => {
    const reqId = ++newFeedReqIdRef.current;
    if (append) setNewFeedLoadingMore(true);
    else setNewFeedLoading(true);

    const safeRestoreCount = Math.min(2, Math.max(1, restorePagesCount));
    const effectivePageSize = append
      ? DEFAULT_PRODUCTS_PAGE_SIZE
      : DEFAULT_PRODUCTS_PAGE_SIZE * safeRestoreCount;

    try {
      // Primary: dedicated grouped posts endpoint (preserves full gallery & description)
      const postsPayload = await fetchCloudflareCatalogPosts({
        limit: effectivePageSize,
        page: append ? pageToLoad : 1,
        cursor: append ? newFeedNextCursorRef.current : null,
        filter: 'new',
        forceRefresh,
      });
      if (reqId !== newFeedReqIdRef.current) return;

      let loadedProducts: CatalogProduct[];
      let hasMore: boolean;
      let nextCursor: string | null;

      if (postsPayload) {
        loadedProducts = postsPayload.posts.map((p) => toCatalogPostProduct(p as any));
        hasMore = Boolean(postsPayload.hasMore);
        nextCursor = postsPayload.nextCursor ?? null;
      } else {
        const res = await fetchProductsPage({
          page: append ? pageToLoad : 1,
          pageSize: effectivePageSize,
          cursor: append ? newFeedNextCursorRef.current : null,
          filter: 'new',
          includeFeedFields: true,
          forceRefresh,
        });
        if (reqId !== newFeedReqIdRef.current) return;
        loadedProducts = (res.products || []).map((p) => toCatalogPostProduct(p));
        hasMore = Boolean(res.hasMore);
        nextCursor = res.nextCursor ?? null;
      }

      newFeedNextCursorRef.current = nextCursor;
      setNewFeedItems(prev => {
        if (!append) return loadedProducts;
        const seen = new Set(prev.map(p => p.post_key || p.id));
        const next = [...prev];
        for (const item of loadedProducts) {
          const key = item.post_key || item.id;
          if (!seen.has(key)) {
            seen.add(key);
            next.push(item);
          }
        }
        return next;
      });
      setNewFeedPage(append ? pageToLoad : safeRestoreCount);
      setNewFeedHasMore(hasMore);
    } finally {
      if (reqId === newFeedReqIdRef.current) {
        setNewFeedLoading(false);
        setNewFeedLoadingMore(false);
      }
    }
  }, []);

  useEffect(() => {
    if (filter === 'new') {
      if (prevFilterRef.current !== 'new') {
        const savedPages = Math.max(1, parseInt(searchParams.get('pages') || '1', 10) || 1);
        loadNewFeedPage(1, false, savedPages);
      }
    }
    prevFilterRef.current = filter;
  }, [filter, loadNewFeedPage, searchParams]);

  // Listen for live hierarchy & product updates across devices/tabs
  useEffect(() => {
    const handleHierarchySync = () => {
      setCatalogVersion(v => v + 1);
      fetchCategoryProductCounts().catch(() => {});
    };
    const handleProductsSync = () => {
      forceNextListFetchRef.current = true;
      setCatalogVersion(v => v + 1);
      fetchCategoryProductCounts({ forceRefresh: true }).catch(() => {});
      if (filter === 'new') {
        loadNewFeedPage(1, false, 1, true);
      } else if (filter === 'favorites') {
        loadFavoritesFromDatabase(false);
      }
    };
    window.addEventListener('bexo_catalog_hierarchy_updated', handleHierarchySync);
    window.addEventListener('bexo_products_updated', handleProductsSync);
    return () => {
      window.removeEventListener('bexo_catalog_hierarchy_updated', handleHierarchySync);
      window.removeEventListener('bexo_products_updated', handleProductsSync);
    };
  }, [filter, loadNewFeedPage, loadFavoritesFromDatabase]);

  // Paginated loader for selected subcategory / category / stockout list
  const listReqIdRef = useRef(0);
  const forceNextListFetchRef = useRef(false);
  const listCursorByPageRef = useRef<Map<number, string>>(new Map());
  useEffect(() => {
    if (!isCategoryListActive) return;
    const shouldForceRefresh = forceNextListFetchRef.current;
    forceNextListFetchRef.current = false;
    const scopeKey = `${filter || ''}|${selectedCategoryId || ''}|${selectedSubcategory?.id || ''}|${debouncedListSearch}|${listSort}`;
    if (prevListScopeKeyRef.current !== scopeKey || shouldForceRefresh) {
      listCursorByPageRef.current.clear();
    }
    if (prevListScopeKeyRef.current !== scopeKey) {
      prevListScopeKeyRef.current = scopeKey;
      const seeded = getInitialCachedDashboardList(selectedCategoryId, selectedSubcategory, debouncedListSearch, filter);
      setListItems(seeded);
      setListTotalCount(seeded.length);
      setListHasMore(false);
    }
    const reqId = ++listReqIdRef.current;
    setListLoading(true);
    const pageCursor = listPage > 1 ? (listCursorByPageRef.current.get(listPage) || null) : null;

    fetchProductsPage({
      page: listPage,
      pageSize: DEFAULT_PRODUCTS_PAGE_SIZE,
      cursor: pageCursor,
      filter: filter === 'stockout' ? 'stockout' : 'all',
      mainCategoryId: selectedCategoryId,
      subcategoryId: selectedSubcategory?.id,
      subcategorySlug: selectedSubcategory?.slug,
      subcategoryName: selectedSubcategory?.name,
      search: debouncedListSearch,
      sortBy: listSort === 'profit' ? 'default' : listSort,
      forceRefresh: shouldForceRefresh,
    })
      .then(({ products, totalCount, hasMore, nextCursor }) => {
        if (reqId !== listReqIdRef.current) return;
        if (nextCursor) {
          listCursorByPageRef.current.set(listPage + 1, nextCursor);
        }
        setListItems(products as unknown as CatalogProduct[]);
        setListTotalCount(totalCount);
        setListHasMore(hasMore);
      })
      .finally(() => {
        if (reqId === listReqIdRef.current) {
          setListLoading(false);
        }
      });
  }, [
    isCategoryListActive,
    listPage,
    filter,
    selectedCategoryId,
    selectedSubcategory,
    debouncedListSearch,
    listSort,
    catalogVersion
  ]);

  // Realtime subscription for user favorites only (scoped to active user & FAVORITE_PRODUCT rows)
  useEffect(() => {
    let realtimeDebounceTimer: ReturnType<typeof setTimeout> | null = null;
    const favoritesChannel = activeUserId
      ? supabase
          .channel(`user-favorites-${activeUserId}`)
          .on(
            'postgres_changes',
            {
              event: '*',
              schema: 'public',
              table: 'payout_accounts',
              filter: `user_id=eq.${activeUserId}`
            },
            (payload: any) => {
              const newType = payload?.new?.account_type;
              const oldType = payload?.old?.account_type;
              if (newType && newType !== 'FAVORITE_PRODUCT') return;
              if (!newType && oldType && oldType !== 'FAVORITE_PRODUCT') return;
              if (isLocalFavoriteToggleRecent(2000)) return;
              if (realtimeDebounceTimer) clearTimeout(realtimeDebounceTimer);
              realtimeDebounceTimer = setTimeout(() => {
                if (!isLocalFavoriteToggleRecent(2000)) {
                  loadFavoritesFromDatabase(false);
                }
              }, 400);
            }
          )
          .subscribe()
      : null;

    const handleLocalFavSync = (e: Event) => {
      const customEvent = e as CustomEvent;
      if (customEvent.detail?.favoriteIds && Array.isArray(customEvent.detail.favoriteIds)) {
        setFavoriteIds(customEvent.detail.favoriteIds);
        if (Array.isArray(customEvent.detail.products)) {
          setFavoriteProducts(customEvent.detail.products);
        }
      } else {
        loadFavoritesFromDatabase(false);
      }
    };
    window.addEventListener('bexo_favorites_updated', handleLocalFavSync);

    return () => {
      if (realtimeDebounceTimer) clearTimeout(realtimeDebounceTimer);
      if (favoritesChannel) {
        supabase.removeChannel(favoritesChannel);
      }
      window.removeEventListener('bexo_favorites_updated', handleLocalFavSync);
    };
  }, [activeUserId, loadFavoritesFromDatabase]);

  // Combine favoriteProducts and cached products for every ID in favoriteIds so no favorited item is ever missing
  const resolvedFavoriteProducts = useMemo(() => {
    if (favoriteIds.length === 0) return [];
    const byId = new Map<string, CatalogProduct>();
    for (const p of getCachedProducts() as unknown as CatalogProduct[]) {
      if (p && p.id) byId.set(String(p.id), p);
    }
    for (const p of favoriteProducts) {
      if (p && p.id) byId.set(String(p.id), p);
    }
    const list: CatalogProduct[] = [];
    const seen = new Set<string>();
    for (const id of favoriteIds) {
      const prod = byId.get(String(id));
      if (prod && !seen.has(prod.id)) {
        seen.add(prod.id);
        list.push(prod);
      }
    }
    return list;
  }, [favoriteIds, favoriteProducts]);

  const showToast = (msg: string) => {
    setNotification(msg);
    setTimeout(() => {
      setNotification(null);
    }, 2800);
  };

  const handleAddToCart = (product: CatalogProduct) => {
    try {
      const existing = JSON.parse(localStorage.getItem('dropship_user_cart') || '[]');
      const itemIndex = existing.findIndex((item: any) => item.product_id === product.id);
      
      const firstValidColor = (Array.isArray(product.colors) ? product.colors : [])
        .map((c) => String(c || '').trim())
        .find((c) => Boolean(c) && c.toLowerCase() !== 'default') || '';
      const firstValidSize = product.sizes?.[0] || '';

      if (itemIndex > -1) {
        existing[itemIndex].quantity += 1;
        existing[itemIndex].code = product.code || existing[itemIndex].code || '';
        existing[itemIndex].color = firstValidColor || existing[itemIndex].color || '';
      } else {
        existing.push({
          id: 'cart-' + Date.now(),
          product_id: product.id,
          code: product.code || '',
          name: product.name,
          image: product.image_url,
          wholesale_price: product.reseller_price,
          customer_price: product.regular_price,
          quantity: 1,
          size: firstValidSize,
          color: firstValidColor
        });
      }
      localStorage.setItem('dropship_user_cart', JSON.stringify(existing));
      window.dispatchEvent(new Event('bexo_cart_updated'));
      emitAddedToCartToast({
        name: product.name,
        price: Number(product.regular_price || product.reseller_price) || undefined,
        quantity: 1,
      });
    } catch (e) {
      console.error(e);
    }
  };

  const handleToggleFavorite = async (product: CatalogProduct) => {
    const { isFavorite, favoriteIds: updatedIds, products: updatedProds, error, ignored } =
      await toggleFavoriteProductInDb(product, activeUserId);

    if (ignored) {
      return;
    }

    setFavoriteIds(updatedIds);
    setFavoriteProducts(updatedProds);

    if (error) {
      showToast(error);
      return;
    }

    showToast(
      isFavorite
        ? 'প্রোডাক্টটি ফেভারিট তালিকায় যুক্ত করা হয়েছে!'
        : 'প্রোডাক্টটি ফেভারিট তালিকা থেকে সরানো হয়েছে!'
    );
  };

  const handleDownloadImage = async (product: CatalogProduct) => {
    showToast('এইচডি ছবি ডাউনলোড শুরু হয়েছে (BEXO BD)...');
    const ok = await downloadHdProductImage(product.image_url);
    if (!ok) {
      showToast('ছবি ডাউনলোড করতে সমস্যা হয়েছে!');
    }
  };

  const handleSubcategoryClick = (sub: SubCategoryItem, catName: string) => {
    lastSyncedUrlQueryRef.current = '';
    setListSearch('');
    setDebouncedListSearch('');
    setListPage(1);
    setListSort('default');
    setSelectedSubcategory(sub);
    setSelectedCategoryName(catName);
    setSelectedCategoryId(sub.categoryId || null);

    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      next.delete('filter');
      next.delete('search');
      next.delete('type');
      next.delete('page');
      next.delete('q');
      next.delete('sort');
      if (sub.categoryId) {
        next.set('category', sub.categoryId);
      } else {
        next.delete('category');
      }
      next.set('sub', sub.id);
      return next;
    });
  };

  // Canonical grouping shared verbatim with GET /api/catalog/posts and public PostsSection
  const newPostProducts = useMemo(() => {
    if (filter !== 'new') return [];
    const newItems = newFeedItems.filter(
      p => (p as any).is_new !== false && (p as any).is_new_post !== false
    );
    return groupProductsIntoPosts(newItems);
  }, [newFeedItems, filter]);

  const handleListPageChange = (nextPage: number) => {
    setListPage(nextPage);
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      if (nextPage <= 1) next.delete('page');
      else next.set('page', String(nextPage));
      return next;
    });
  };

  const handleListSortChange = (s: CategoryListSortBy) => {
    setListSort(s);
    setListPage(1);
    setSearchParams(
      prev => {
        const next = new URLSearchParams(prev);
        if (s === 'default') next.delete('sort');
        else next.set('sort', s);
        next.delete('page');
        return next;
      },
      { replace: true }
    );
  };

  const handleListViewModeChange = (mode: 'compact' | 'grid') => {
    setListViewMode(mode);
    setSearchParams(
      prev => {
        const next = new URLSearchParams(prev);
        if (mode === 'compact') next.delete('view');
        else next.set('view', mode);
        return next;
      },
      { replace: true }
    );
  };

  const renderContent = () => {
    if (filter === 'new') {
      return (
        <ProductFeed
          products={newPostProducts}
          onAddToCart={handleAddToCart}
          title="নতুন পোস্ট"
          favoriteIds={favoriteIds}
          onToggleFavorite={handleToggleFavorite}
          isLoading={newFeedLoading && newPostProducts.length === 0}
          hasMore={newFeedHasMore}
          isLoadingMore={newFeedLoadingMore}
          onLoadMore={() => {
            const nextPages = newFeedPage + 1;
            setSearchParams(
              prev => {
                const next = new URLSearchParams(prev);
                next.set('pages', String(nextPages));
                return next;
              },
              { replace: true }
            );
            loadNewFeedPage(nextPages, true);
          }}
          onRefresh={() => {
            setSearchParams(
              prev => {
                const next = new URLSearchParams(prev);
                next.delete('pages');
                return next;
              },
              { replace: true }
            );
            loadNewFeedPage(1, false, 1);
          }}
        />
      );
    }
    
    // Database-Connected Favorite Products View
    if (filter === 'favorites') {
      return (
        <div className="pt-1 sm:pt-2">
          <FavoriteProductGrid
            products={resolvedFavoriteProducts}
            favoriteIds={favoriteIds}
            isLoading={isFavoritesLoading && resolvedFavoriteProducts.length === 0}
            error={favoritesError}
            onRetry={() => loadFavoritesFromDatabase(true)}
            onToggleFavorite={handleToggleFavorite}
            onDownloadImage={handleDownloadImage}
            onAddToCart={handleAddToCart}
          />
        </div>
      );
    }
    
    // Product Videos View
    if (filter === 'videos') {
      return <ProductVideosView />;
    }

    // Advanced Search Products View (Database Connected)
    if (filter === 'search' || searchParams.has('search')) {
      return (
        <ProductAdvancedSearch
          initialQuery={searchParams.get('search') || ''}
          initialType={(searchParams.get('type') as any) || 'name'}
          onAddToCart={handleAddToCart}
          syncUrl={true}
        />
      );
    }

    // Boosting Products View (Database Connected)
    if (filter === 'boosting') {
      return (
        <BoostingProductsFeed
          onAddToCart={handleAddToCart}
          favoriteIds={favoriteIds}
          onToggleFavorite={handleToggleFavorite}
        />
      );
    }

    // Top Selling Products View (Database Connected)
    if (filter === 'top-selling') {
      return (
        <TopSellingProductsFeed onAddToCart={handleAddToCart} />
      );
    }

    // Customize Print Service View (Service temporarily closed notice)
    if (filter === 'customize') {
      return (
        <div className="w-full max-w-4xl mx-auto py-6 sm:py-12 px-4">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl min-h-[420px] sm:min-h-[480px] flex flex-col items-center justify-center p-8 sm:p-16 text-center">
            <div className="w-16 h-16 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center mb-6 text-zinc-400 dark:text-zinc-500">
              <Clock className="w-8 h-8" strokeWidth={1.5} />
            </div>

            <h1 className="text-xl sm:text-2xl md:text-3xl font-bold text-zinc-900 dark:text-white tracking-tight">
              আমাদের এই সার্ভিসটি আপাতত বন্ধ আছে।
            </h1>
            
            <p className="mt-3 text-sm sm:text-base text-zinc-500 dark:text-zinc-400 max-w-md">
              কাস্টমাইজ প্রিন্ট সার্ভিসটি সাময়িকভাবে স্থগিত রয়েছে। বর্তমানে ক্যাটালগের অন্যান্য সক্রিয় প্রোডাক্ট থেকে অর্ডার করতে পারবেন।
            </p>

            <GlassButton
              onClick={() => safeNavigateBack(navigate, '/dashboard/products')}
              className="mt-6 px-5 py-2.5 text-xs sm:text-sm font-semibold text-zinc-700 dark:text-zinc-200 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 rounded-[10px] transition-colors cursor-pointer"
             material="tinted" tint={0.5}>
              পেছনে ফিরে যান
            </GlassButton>
          </div>
        </div>
      );
    }
    
    // Stockout or other filtered product lists
    if (filter && filter !== 'new') {
      return (
        <CategoryProductList
          subcategory={null}
          categoryName={
            filter === 'stockout' ? 'স্টকআউট প্রোডাক্ট' : 'সকল প্রোডাক্ট'
          }
          products={listItems}
          onBack={() => safeNavigateBack(navigate, '/dashboard/products')}
          hideBackBtn={true}
          onAddToCart={handleAddToCart}
          favoriteIds={favoriteIds}
          onToggleFavorite={handleToggleFavorite}
          onDownloadImage={handleDownloadImage}
          totalCount={listTotalCount}
          currentPage={listPage}
          pageSize={DEFAULT_PRODUCTS_PAGE_SIZE}
          hasMore={listHasMore}
          isLoading={listLoading}
          onPageChange={handleListPageChange}
          searchTerm={listSearch}
          onSearchChange={setListSearch}
          sortBy={listSort}
          onSortChange={handleListSortChange}
          viewMode={listViewMode}
          onViewModeChange={handleListViewModeChange}
        />
      );
    }

    // Selected Subcategory or Main Category View
    if (selectedSubcategory || selectedCategoryId) {
      return (
        <CategoryProductList
          subcategory={selectedSubcategory}
          categoryName={selectedCategoryName}
          products={listItems}
          subcategories={activeSiblingSubcategories}
          onSelectSubcategory={(sub) => {
            lastSyncedUrlQueryRef.current = '';
            setListSearch('');
            setDebouncedListSearch('');
            setListPage(1);
            setSelectedSubcategory(sub);
            setSearchParams(prev => {
              const next = new URLSearchParams(prev);
              if (sub.categoryId) {
                next.set('category', sub.categoryId);
              } else if (selectedCategoryId) {
                next.set('category', selectedCategoryId);
              }
              next.set('sub', sub.id);
              next.delete('page');
              next.delete('q');
              return next;
            });
          }}
          onShowAllInCategory={() => {
            lastSyncedUrlQueryRef.current = '';
            setListSearch('');
            setDebouncedListSearch('');
            setListPage(1);
            setSelectedSubcategory(null);
            setSearchParams(prev => {
              const next = new URLSearchParams(prev);
              if (selectedCategoryId) {
                next.set('category', selectedCategoryId);
              }
              next.delete('sub');
              next.delete('page');
              next.delete('q');
              return next;
            });
          }}
          onBack={() => {
            lastSyncedUrlQueryRef.current = '';
            setListSearch('');
            setDebouncedListSearch('');
            setListPage(1);
            setSelectedSubcategory(null);
            setSelectedCategoryId(null);
            setSelectedCategoryName('');
            setSearchParams(prev => {
              const next = new URLSearchParams(prev);
              next.delete('category');
              next.delete('sub');
              next.delete('page');
              next.delete('q');
              next.delete('sort');
              next.delete('view');
              return next;
            });
          }}
          hideBackBtn={false}
          onAddToCart={handleAddToCart}
          favoriteIds={favoriteIds}
          onToggleFavorite={handleToggleFavorite}
          onDownloadImage={handleDownloadImage}
          totalCount={listTotalCount}
          currentPage={listPage}
          pageSize={DEFAULT_PRODUCTS_PAGE_SIZE}
          hasMore={listHasMore}
          isLoading={listLoading}
          onPageChange={handleListPageChange}
          searchTerm={listSearch}
          onSearchChange={setListSearch}
          sortBy={listSort}
          onSortChange={handleListSortChange}
          viewMode={listViewMode}
          onViewModeChange={handleListViewModeChange}
        />
      );
    }

    // Default "সকল প্রোডাক্ট" (All Products) View - Shows Categories without fetching all products
    return (
      <CategoryProductGridSection
        allProducts={[]}
        favoriteIds={favoriteIds}
        onToggleFavorite={handleToggleFavorite}
        onDownloadImage={handleDownloadImage}
        onAddToCart={handleAddToCart}
        onSelectSubcategory={(sub, catName) => handleSubcategoryClick(sub, catName)}
        onRefreshProducts={() => {
          loadCategoriesFromSupabase(true);
          fetchCategoryProductCounts({ forceRefresh: true }).catch(() => {});
        }}
      />
    );
  };

  return (
    <DashboardLayout>
      <div className="w-full max-w-[1320px] mx-auto px-1 sm:px-3 md:px-5 pb-10">
        
        {notification && (
          <div className="fixed bottom-20 lg:bottom-6 right-4 lg:right-6 z-50 bg-zinc-900 text-white px-4 sm:px-5 py-3 rounded-xl shadow-lg border border-zinc-700 flex items-center gap-2.5 animate-slide-up text-xs sm:text-sm font-semibold">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" strokeWidth={1.5} />
            <span>{notification}</span>
          </div>
        )}

        {renderContent()}

        {selectedProductForOrder && (
          <QuickOrderModal
            product={selectedProductForOrder}
            isOpen={!!selectedProductForOrder}
            onClose={() => setSelectedProductForOrder(null)}
            onOrderSuccess={() => {
              showToast('অর্ডারটি সফলভাবে গ্রহণ করা হয়েছে!');
            }}
          />
        )}
      </div>
    </DashboardLayout>
  );
}
