import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Images,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import {
  CatalogProduct,
  MainCategorySection,
  SubCategoryItem,
  toBengaliNumber,
} from '../../data/categoryCatalog';
import {
  fetchCategoryProductCounts,
  fetchProductsPage,
} from '../../lib/productsService';
import {
  getAllMergedCategories,
  loadCategoriesFromSupabase,
} from '../../lib/catalogHierarchyService';
import {
  clearPostHydrationCache,
  groupProductsIntoPosts,
  toCatalogPostProduct,
} from '../../lib/postMedia';
import { fetchCloudflareCatalogPosts } from '../../lib/cloudflareCatalogClient';
import {
  fetchUserFavoriteIds,
  getInitialFavoriteState,
  toggleFavoriteProductInDb,
} from '../../lib/favoriteProductsService';
import { QUERY_KEYS } from '../../lib/queryClient';
import { useAuth } from '../../contexts/AuthContext';
import PostCard from './PostCard';
import PostModal from './PostModal';

export interface PostsSectionProps {
  id?: string;
  title?: string;
  subtitle?: string;
  initialLimit?: number;
  showLoadMore?: boolean;
  viewAllHref?: string;
  viewAllLabel?: string;
  favoriteIds?: string[];
  onToggleFavorite?: (product: CatalogProduct) => void;
  onAddToCart?: (product: CatalogProduct) => void;
}

function PostCardSkeleton() {
  return (
    <div
      className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl overflow-hidden animate-pulse"
      aria-hidden="true"
    >
      <div className="p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-2 flex-1">
            <div className="flex items-center gap-2">
              <div className="h-5 w-20 rounded-md bg-zinc-200 dark:bg-zinc-800" />
              <div className="h-5 w-24 rounded-md bg-zinc-200 dark:bg-zinc-800" />
            </div>
            <div className="h-4 w-3/4 rounded bg-zinc-200 dark:bg-zinc-800" />
          </div>
          <div className="h-4 w-16 rounded bg-zinc-200 dark:bg-zinc-800" />
        </div>
        <div className="space-y-1.5">
          <div className="h-3.5 w-full rounded bg-zinc-200 dark:bg-zinc-800" />
          <div className="h-3.5 w-11/12 rounded bg-zinc-200 dark:bg-zinc-800" />
          <div className="h-3.5 w-2/3 rounded bg-zinc-200 dark:bg-zinc-800" />
        </div>
      </div>
      <div className="px-3 pb-3">
        <div className="grid grid-cols-2 gap-1.5 aspect-[4/3] sm:aspect-[16/10]">
          <div className="rounded-lg bg-zinc-200 dark:bg-zinc-800" />
          <div className="grid grid-rows-2 gap-1.5">
            <div className="rounded-lg bg-zinc-200 dark:bg-zinc-800" />
            <div className="rounded-lg bg-zinc-200 dark:bg-zinc-800" />
          </div>
        </div>
      </div>
      <div className="px-4 py-3 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between">
        <div className="h-5 w-24 rounded bg-zinc-200 dark:bg-zinc-800" />
        <div className="flex items-center gap-2">
          <div className="h-9 w-24 rounded-[10px] bg-zinc-200 dark:bg-zinc-800" />
          <div className="h-9 w-20 rounded-[10px] bg-zinc-200 dark:bg-zinc-800" />
        </div>
      </div>
    </div>
  );
}

export default function PostsSection({
  id = 'posts-feed',
  title = 'সর্বশেষ প্রোডাক্ট পোস্ট',
  subtitle = 'একাধিক ছবি, ক্যাটাগরি ও বিস্তারিত বিবরণসহ ফেসবুক-স্টাইল প্রোডাক্ট ফিড',
  initialLimit = 12,
  showLoadMore = true,
  viewAllHref,
  viewAllLabel = 'সকল পোস্ট দেখুন',
  favoriteIds,
  onToggleFavorite,
  onAddToCart,
}: PostsSectionProps) {
  const { user } = useAuth();
  const [catalogVersion, setCatalogVersion] = useState(0);
  const [productsSyncTick, setProductsSyncTick] = useState(0);
  const [selectedMainCategoryId, setSelectedMainCategoryId] = useState<string | null>(null);
  const [selectedSubcategory, setSelectedSubcategory] = useState<SubCategoryItem | null>(null);

  const [posts, setPosts] = useState<CatalogProduct[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const useInternalFavorites = !onToggleFavorite;
  const [localFavoriteIds, setLocalFavoriteIds] = useState<string[]>(() =>
    useInternalFavorites && user?.id ? getInitialFavoriteState(user.id).favoriteIds : []
  );

  const { data: fetchedFavoriteIds } = useQuery({
    queryKey: QUERY_KEYS.favoriteIds(user?.id || 'guest'),
    queryFn: () => fetchUserFavoriteIds(user?.id),
    enabled: Boolean(useInternalFavorites && user?.id),
    staleTime: 60_000,
  });

  useEffect(() => {
    if (!useInternalFavorites) return;
    if (!user?.id) {
      setLocalFavoriteIds([]);
      return;
    }
    setLocalFavoriteIds(
      Array.isArray(fetchedFavoriteIds)
        ? fetchedFavoriteIds
        : getInitialFavoriteState(user.id).favoriteIds
    );
  }, [useInternalFavorites, user?.id, fetchedFavoriteIds]);

  useEffect(() => {
    if (!useInternalFavorites) return;
    const handleFavUpdated = (e: Event) => {
      const detail = (e as CustomEvent<{ favoriteIds?: string[] }>).detail;
      if (Array.isArray(detail?.favoriteIds)) {
        setLocalFavoriteIds(detail.favoriteIds);
      }
    };
    window.addEventListener('bexo_favorites_updated', handleFavUpdated);
    return () => window.removeEventListener('bexo_favorites_updated', handleFavUpdated);
  }, [useInternalFavorites]);

  const [activeModal, setActiveModal] = useState<{
    product: CatalogProduct;
    imageIndex: number;
  } | null>(null);

  const cursorRef = useRef<string | null>(null);
  const reqIdRef = useRef(0);
  const mainChipsRef = useRef<HTMLDivElement>(null);
  const subChipsRef = useRef<HTMLDivElement>(null);

  const categories = useMemo<MainCategorySection[]>(() => {
    return getAllMergedCategories([], undefined, { hideEmpty: true });
  }, [catalogVersion]);

  const activeMainCategory = useMemo(() => {
    if (!selectedMainCategoryId) return null;
    return categories.find((cat) => cat.id === selectedMainCategoryId) || null;
  }, [categories, selectedMainCategoryId]);

  const effectiveFavoriteIds = useInternalFavorites ? localFavoriteIds : favoriteIds || [];
  const favoriteSet = useMemo(() => {
    return new Set(effectiveFavoriteIds.filter(Boolean));
  }, [effectiveFavoriteIds]);

  const showToastMessage = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 2800);
  }, []);

  const handleEffectiveToggleFavorite = useCallback(
    async (product: CatalogProduct) => {
      if (onToggleFavorite) {
        onToggleFavorite(product);
        return;
      }
      if (!user?.id) {
        showToastMessage('ফেভারিট করতে অনুগ্রহ করে লগইন করুন');
        return;
      }
      const res = await toggleFavoriteProductInDb(product, user.id);
      if (res.ignored) return;
      if (res.error) {
        showToastMessage(res.error);
        return;
      }
      setLocalFavoriteIds(res.favoriteIds);
      showToastMessage(
        res.isFavorite ? 'ফেভারিট লিস্টে যুক্ত হয়েছে' : 'ফেভারিট লিস্ট থেকে সরানো হয়েছে'
      );
    },
    [onToggleFavorite, user?.id, showToastMessage]
  );

  const handleDefaultAddToCart = useCallback(
    (product: CatalogProduct) => {
      if (onAddToCart) {
        onAddToCart(product);
        return;
      }
      try {
        const existing = JSON.parse(localStorage.getItem('dropship_user_cart') || '[]');
        const list = Array.isArray(existing) ? existing : [];
        const itemIndex = list.findIndex((item: { product_id?: string }) => item.product_id === product.id);
        const firstValidColor =
          (Array.isArray(product.colors) ? product.colors : [])
            .map((c) => String(c || '').trim())
            .find((c) => Boolean(c) && c.toLowerCase() !== 'default') || '';
        const firstValidSize =
          (Array.isArray(product.sizes) ? product.sizes : [])
            .map((s) => String(s || '').trim())
            .find((s) => Boolean(s) && s.toLowerCase() !== 'default') || '';

        if (itemIndex > -1) {
          list[itemIndex].quantity = Number(list[itemIndex].quantity || 0) + 1;
          list[itemIndex].code = product.code || list[itemIndex].code || '';
        } else {
          list.push({
            id: `cart-${Date.now()}`,
            product_id: product.id,
            code: product.code || '',
            name: product.name,
            image: product.image_url,
            wholesale_price: product.reseller_price,
            customer_price: product.regular_price,
            quantity: 1,
            size: firstValidSize,
            color: firstValidColor,
          });
        }
        localStorage.setItem('dropship_user_cart', JSON.stringify(list));
        window.dispatchEvent(new Event('bexo_cart_updated'));
        showToastMessage('প্রোডাক্ট কার্ট লিস্টে যোগ করা হয়েছে');
      } catch {
        showToastMessage('কার্টে যোগ করতে সমস্যা হয়েছে');
      }
    },
    [onAddToCart, showToastMessage]
  );

  // Sync categories via existing cached hierarchy service (no direct product bypass)
  useEffect(() => {
    let active = true;
    loadCategoriesFromSupabase()
      .then(() => {
        if (active) setCatalogVersion((v) => v + 1);
      })
      .catch(() => {});
    fetchCategoryProductCounts().catch(() => {});

    const handleHierarchySync = () => {
      if (active) setCatalogVersion((v) => v + 1);
    };
    const handleProductsSync = () => {
      clearPostHydrationCache();
      if (active) {
        setCatalogVersion((v) => v + 1);
        setProductsSyncTick((t) => t + 1);
      }
    };

    window.addEventListener('bexo_catalog_hierarchy_updated', handleHierarchySync);
    window.addEventListener('bexo_products_updated', handleProductsSync);
    return () => {
      active = false;
      window.removeEventListener('bexo_catalog_hierarchy_updated', handleHierarchySync);
      window.removeEventListener('bexo_products_updated', handleProductsSync);
    };
  }, []);

  const loadPosts = useCallback(
    async (opts?: { append?: boolean; forceRefresh?: boolean }) => {
      const append = Boolean(opts?.append);
      const nextPage = append ? page + 1 : 1;
      const reqId = ++reqIdRef.current;

      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        cursorRef.current = null;
      }
      setError(null);

      try {
        // Primary: dedicated D1-backed grouped-posts endpoint (keeps full `gallery` & `description`).
        const postsPayload = await fetchCloudflareCatalogPosts({
          limit: initialLimit,
          page: nextPage,
          cursor: append ? cursorRef.current : null,
          filter: 'all',
          main_category_id: selectedMainCategoryId || undefined,
          subcategory_id: selectedSubcategory?.id || undefined,
          subcategory_slug: selectedSubcategory?.slug || undefined,
          forceRefresh: Boolean(opts?.forceRefresh),
        });

        if (reqId !== reqIdRef.current) return;

        let normalized: CatalogProduct[];
        let nextTotalCount: number;
        let nextHasMore: boolean;
        let nextCursorVal: string | null;

        if (postsPayload) {
          normalized = postsPayload.posts.map((item) => toCatalogPostProduct(item as any));
          nextTotalCount = Number(postsPayload.totalCount || 0);
          nextHasMore = Boolean(postsPayload.hasMore);
          nextCursorVal = postsPayload.nextCursor || null;
        } else {
          // Safe fallback: list endpoint + exact same shared grouping helper
          const res = await fetchProductsPage({
            page: nextPage,
            pageSize: initialLimit,
            cursor: append ? cursorRef.current : null,
            isActiveOnly: true,
            sortBy: 'newest',
            mainCategoryId: selectedMainCategoryId || undefined,
            subcategoryId: selectedSubcategory?.id || undefined,
            subcategorySlug: selectedSubcategory?.slug || undefined,
            subcategoryName: selectedSubcategory?.name || undefined,
            forceRefresh: Boolean(opts?.forceRefresh),
          });

          if (reqId !== reqIdRef.current) return;

          if (res.error) {
            setError(res.error);
            if (!append) {
              setPosts([]);
              setTotalCount(0);
              setHasMore(false);
            }
            return;
          }

          const rawNormalized = (res.products || []).map((item) => toCatalogPostProduct(item));
          normalized = groupProductsIntoPosts(rawNormalized);
          nextTotalCount = Number(res.totalCount || 0);
          nextHasMore = Boolean(res.hasMore);
          nextCursorVal = res.nextCursor || null;
        }

        cursorRef.current = nextCursorVal;
        setPage(nextPage);
        setTotalCount(nextTotalCount);
        setHasMore(nextHasMore);

        if (append) {
          setPosts((prev) => {
            const seen = new Set(prev.map((p) => p.post_key || p.id));
            const merged = [...prev];
            for (const item of normalized) {
              const key = item.post_key || item.id;
              if (!seen.has(key)) {
                seen.add(key);
                merged.push(item);
              }
            }
            return merged;
          });
        } else {
          setPosts(normalized);
        }
      } catch (err) {
        if (reqId !== reqIdRef.current) return;
        const message =
          err instanceof Error ? err.message : 'পোস্ট লোড করতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।';
        setError(message);
        if (!append) {
          setPosts([]);
          setTotalCount(0);
          setHasMore(false);
        }
      } finally {
        if (reqId === reqIdRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [initialLimit, page, selectedMainCategoryId, selectedSubcategory]
  );

  // Refetch page 1 whenever category/subcategory filter or limit changes
  useEffect(() => {
    void loadPosts({ append: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedMainCategoryId, selectedSubcategory?.id, initialLimit]);

  // Refetch feed with forceRefresh when product sync event fires
  useEffect(() => {
    if (productsSyncTick === 0) return;
    void loadPosts({ append: false, forceRefresh: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productsSyncTick]);

  const handleSelectAll = () => {
    setSelectedMainCategoryId(null);
    setSelectedSubcategory(null);
  };

  const handleSelectMainCategory = (catId: string) => {
    if (selectedMainCategoryId === catId && !selectedSubcategory) return;
    setSelectedMainCategoryId(catId);
    setSelectedSubcategory(null);
    if (subChipsRef.current) {
      subChipsRef.current.scrollTo({ left: 0, behavior: 'smooth' });
    }
  };

  const handleSelectSubcategory = (sub: SubCategoryItem | null) => {
    setSelectedSubcategory(sub);
  };

  const scrollChips = (ref: React.RefObject<HTMLDivElement | null>, direction: 'left' | 'right') => {
    if (!ref.current) return;
    ref.current.scrollBy({
      left: direction === 'left' ? -240 : 240,
      behavior: 'smooth',
    });
  };

  const isFiltered = Boolean(selectedMainCategoryId || selectedSubcategory);

  return (
    <section
      id={id}
      aria-labelledby={`${id}-heading`}
      className="py-10 sm:py-14 bg-[#fafaf9] dark:bg-[#09090b] border-y border-zinc-200/80 dark:border-zinc-800/80 scroll-mt-20"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-5 sm:space-y-6">
        {/* Local feedback toast (only used when parent does not provide onAddToCart) */}
        {toast && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-20 lg:bottom-6 right-4 sm:right-6 z-50 bg-zinc-900 text-white px-4 py-3 rounded-xl shadow-md border border-zinc-800 flex items-center gap-2.5 text-sm font-semibold"
          >
            <CheckCircle2 className="w-5 h-5 text-orange-400 shrink-0" strokeWidth={1.5} />
            <span>{toast}</span>
          </div>
        )}

        {/* Section Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#c2410c] dark:text-orange-400">
              <Images className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
              <span>প্রোডাক্ট পোস্ট ফিড</span>
            </div>
            <h2
              id={`${id}-heading`}
              className="text-2xl sm:text-3xl font-bold text-zinc-900 dark:text-white tracking-tight"
            >
              {title}
            </h2>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 max-w-2xl">
              {subtitle}
              {!loading && !error && totalCount > 0 && (
                <span className="ml-1.5 text-zinc-500 dark:text-zinc-400 font-medium tabular-nums">
                  ({toBengaliNumber(totalCount)}টি পোস্ট)
                </span>
              )}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                clearPostHydrationCache();
                void loadPosts({ append: false, forceRefresh: true });
              }}
              disabled={loading}
              className="min-h-[42px] px-3.5 rounded-[10px] border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
              aria-label="পোস্ট রিফ্রেশ করুন"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span className="hidden sm:inline">রিফ্রেশ</span>
            </button>

            {viewAllHref && (
              <Link
                to={viewAllHref}
                className="min-h-[42px] px-4 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] focus-visible:ring-offset-2"
              >
                <span>{viewAllLabel}</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            )}
          </div>
        </div>

        {/* Horizontal Category Filter Chips (Facebook-feed style) */}
        <div className="space-y-2.5">
          <div className="relative flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => scrollChips(mainChipsRef, 'left')}
              className="hidden md:inline-flex items-center justify-center w-9 h-9 rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
              aria-label="ক্যাটাগরি বামে স্ক্রল করুন"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div
              ref={mainChipsRef}
              role="tablist"
              aria-label="মূল ক্যাটাগরি ফিল্টার"
              className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1 flex-1 min-w-0 scroll-smooth"
            >
              <button
                type="button"
                role="tab"
                aria-selected={!selectedMainCategoryId}
                onClick={handleSelectAll}
                className={`min-h-[38px] px-4 py-1.5 rounded-full text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] ${
                  !selectedMainCategoryId
                    ? 'bg-[#c2410c] text-white border-[#c2410c] shadow-sm'
                    : 'bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 border-zinc-200 dark:border-zinc-700 hover:border-[#c2410c]/60 dark:hover:border-orange-500/60'
                }`}
              >
                সব
              </button>

              {categories.map((cat) => {
                const active = selectedMainCategoryId === cat.id;
                const label = cat.nameBn || cat.name;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => handleSelectMainCategory(cat.id)}
                    className={`min-h-[38px] px-4 py-1.5 rounded-full text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer inline-flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] ${
                      active
                        ? 'bg-[#c2410c] text-white border-[#c2410c] shadow-sm'
                        : 'bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 border-zinc-200 dark:border-zinc-700 hover:border-[#c2410c]/60 dark:hover:border-orange-500/60'
                    }`}
                  >
                    <span>{label}</span>
                    {cat.totalCount > 0 && (
                      <span
                        className={`text-[11px] tabular-nums ${
                          active ? 'text-orange-100' : 'text-zinc-400 dark:text-zinc-500'
                        }`}
                      >
                        {toBengaliNumber(cat.totalCount)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => scrollChips(mainChipsRef, 'right')}
              className="hidden md:inline-flex items-center justify-center w-9 h-9 rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
              aria-label="ক্যাটাগরি ডানে স্ক্রল করুন"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Subcategory Filter Chips (shown when a main category is selected) */}
          {activeMainCategory && activeMainCategory.subcategories.length > 0 && (
            <div className="flex items-center gap-1.5 pl-0 sm:pl-1">
              <div
                ref={subChipsRef}
                role="tablist"
                aria-label={`${activeMainCategory.nameBn || activeMainCategory.name} সাব-ক্যাটাগরি ফিল্টার`}
                className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5 flex-1 min-w-0 scroll-smooth"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={!selectedSubcategory}
                  onClick={() => handleSelectSubcategory(null)}
                  className={`min-h-[34px] px-3.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#104b98] ${
                    !selectedSubcategory
                      ? 'bg-[#104b98] text-white border-[#104b98]'
                      : 'bg-zinc-100 dark:bg-zinc-800/80 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700 hover:border-[#104b98]/60'
                  }`}
                >
                  সব ({activeMainCategory.nameBn || activeMainCategory.name})
                </button>

                {activeMainCategory.subcategories.map((sub) => {
                  const active = selectedSubcategory?.id === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => handleSelectSubcategory(sub)}
                      className={`min-h-[34px] px-3.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer inline-flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#104b98] ${
                        active
                          ? 'bg-[#104b98] text-white border-[#104b98]'
                          : 'bg-zinc-100 dark:bg-zinc-800/80 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700 hover:border-[#104b98]/60'
                      }`}
                    >
                      <span>{sub.name}</span>
                      {sub.count > 0 && (
                        <span
                          className={`text-[10px] tabular-nums ${
                            active ? 'text-blue-100' : 'text-zinc-400 dark:text-zinc-500'
                          }`}
                        >
                          {toBengaliNumber(sub.count)}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Error State */}
        {error && !loading && (
          <div
            role="alert"
            className="bg-red-50 dark:bg-red-950/25 border border-red-200 dark:border-red-900/40 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-red-700 dark:text-red-300"
          >
            <div className="flex items-start gap-2.5 text-sm">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="font-semibold">পোস্ট লোড করা যায়নি</p>
                <p className="text-xs sm:text-sm opacity-90 mt-0.5">{error}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void loadPosts({ append: false, forceRefresh: true })}
              className="min-h-[42px] px-4 rounded-[10px] bg-red-100 hover:bg-red-200 dark:bg-red-900/40 dark:hover:bg-red-900/60 text-red-800 dark:text-red-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
            >
              আবার চেষ্টা করুন
            </button>
          </div>
        )}

        {/* Loading Skeleton Grid */}
        {loading && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5 items-start">
            {Array.from({ length: Math.min(initialLimit, 4) }).map((_, idx) => (
              <PostCardSkeleton key={idx} />
            ))}
          </div>
        )}

        {/* Empty State */}
        {!loading && !error && posts.length === 0 && (
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-8 sm:p-10 text-center space-y-3">
            <div className="w-12 h-12 mx-auto rounded-full bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-zinc-500 dark:text-zinc-400">
              <Images className="w-6 h-6" aria-hidden="true" />
            </div>
            <h3 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-zinc-100">
              এই ক্যাটাগরিতে কোনো পোস্ট পাওয়া যায়নি
            </h3>
            <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 max-w-md mx-auto">
              অন্য একটি ক্যাটাগরি বেছে নিন অথবা সকল প্রোডাক্ট পোস্ট একসাথে দেখুন।
            </p>
            {isFiltered && (
              <button
                type="button"
                onClick={handleSelectAll}
                className="min-h-[42px] px-5 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-sm font-semibold transition-colors cursor-pointer inline-flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
              >
                সব পোস্ট দেখুন
              </button>
            )}
          </div>
        )}

        {/* Posts Feed Grid */}
        {!loading && posts.length > 0 && (
          <>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5 items-start">
              {posts.map((post) => (
                <PostCard
                  key={post.id}
                  product={post}
                  isAuthenticated={Boolean(user)}
                  isFavorite={favoriteSet.has(post.id)}
                  onOpenModal={(prod, idx = 0) => setActiveModal({ product: prod, imageIndex: idx })}
                  onToggleFavorite={handleEffectiveToggleFavorite}
                  onAddToCart={handleDefaultAddToCart}
                />
              ))}
            </div>

            {/* Footer Controls: Load More or View All */}
            {(hasMore && showLoadMore) || (viewAllHref && posts.length > 0) ? (
              <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
                {hasMore && showLoadMore && (
                  <button
                    type="button"
                    onClick={() => void loadPosts({ append: true })}
                    disabled={loadingMore}
                    className="min-h-[46px] px-7 rounded-[10px] bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 hover:border-[#c2410c] dark:hover:border-orange-500 text-zinc-900 dark:text-zinc-100 hover:text-[#c2410c] dark:hover:text-orange-400 text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
                  >
                    {loadingMore ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        <span>লোড হচ্ছে...</span>
                      </>
                    ) : (
                      <span>আরও পোস্ট দেখুন</span>
                    )}
                  </button>
                )}

                {viewAllHref && (
                  <Link
                    to={viewAllHref}
                    className="min-h-[46px] px-6 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
                  >
                    <span>{viewAllLabel}</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </Link>
                )}
              </div>
            ) : null}
          </>
        )}
      </div>

      {/* Full Post Modal with Image Slider / Carousel */}
      {activeModal && (
        <PostModal
          product={activeModal.product}
          initialImageIndex={activeModal.imageIndex}
          isAuthenticated={Boolean(user)}
          isFavorite={favoriteSet.has(activeModal.product.id)}
          onClose={() => setActiveModal(null)}
          onToggleFavorite={handleEffectiveToggleFavorite}
          onAddToCart={handleDefaultAddToCart}
        />
      )}
    </section>
  );
}
