import React, { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Package,
  ShoppingCart,
  Download,
  ChevronsLeft,
  ChevronsRight,
  Search,
  ArrowLeft,
  ArrowRight,
  FolderKanban,
  Layers,
} from 'lucide-react';
import { CatalogProduct, SubCategoryItem, MainCategorySection, toBengaliNumber } from '../../data/categoryCatalog';
import { getAllMergedCategories, loadCategoriesFromSupabase, hasCategoryCountsSynced } from '../../lib/catalogHierarchyService';
import {
  CategoryGroup,
  getActiveCategoryGroups,
  getCachedCategoryGroups,
  getGroupStats,
  loadCategoryGroups,
  resolveCategoriesInGroup,
} from '../../lib/categoryGroupService';
import { DEFAULT_PRODUCTS_PAGE_SIZE, fetchCategoryProductCounts, searchProductsSmart, type AdminProductItem } from '../../lib/productsService';
import {
  downloadHdProductImage,
  getCategoryMediaUrl,
  getThumbnailProductImageUrl,
  handleHdImageError,
} from '../../lib/imageOptimizer';
import { buildProductPath } from '../../lib/productSlug';
import { searchCategoriesSmart } from '../../lib/smartSearch';
import { useAuth } from '../../contexts/AuthContext';
import NeonSearchBar from '../ui/NeonSearchBar';
import FavoriteHeartCheckbox from '../ui/FavoriteHeartCheckbox';
import TypewriterLoader from '../ui/TypewriterLoader';
import PublicProductImageOverlay from '../ui/PublicProductImageOverlay';
import LockedPriceTag from '../ui/LockedPriceTag';
import PriceUnlockModal, { type UnlockTargetProduct } from '../ui/PriceUnlockModal';
import { GlassButton } from '@/components/liquid-glass';
import { GlassLayer } from '@/components/liquid-glass';

interface CategoryProductGridSectionProps {
  allProducts: CatalogProduct[];
  totalProductCount?: number;
  onSelectSubcategory?: (subcategory: SubCategoryItem, categoryName: string) => void;
  onRefreshProducts?: () => void;
  favoriteIds?: string[];
  onToggleFavorite?: (product: CatalogProduct) => void;
  onDownloadImage?: (product: CatalogProduct) => void;
  onAddToCart?: (product: CatalogProduct) => void;
  hideSearchBar?: boolean;
  externalSearchTerm?: string;
}

const SEARCH_PRODUCTS_PAGE_SIZE = DEFAULT_PRODUCTS_PAGE_SIZE;

interface SearchedProductGridCardProps {
  prod: AdminProductItem;
  idx: number;
  isFav: boolean;
  isDashboard: boolean;
  productUrl: string;
  onDownloadClick: (prod: AdminProductItem) => void;
  onToggleFavorite?: (product: CatalogProduct) => void;
  onLockedPriceClick?: (prod: AdminProductItem) => void;
}

function SearchedProductGridCard({
  prod,
  idx,
  isFav,
  isDashboard,
  productUrl,
  onDownloadClick,
  onToggleFavorite,
  onLockedPriceClick,
}: SearchedProductGridCardProps) {
  const thumbImgUrl = getThumbnailProductImageUrl(prod.image_url, 360);
  const [imgReady, setImgReady] = useState(!thumbImgUrl);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useLayoutEffect(() => {
    if (!thumbImgUrl) {
      setImgReady(true);
      return;
    }
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setImgReady(true);
    } else {
      setImgReady(false);
    }
  }, [thumbImgUrl]);

  const regularPrice = Number(prod.regular_price || 0);
  const resellerPrice = Number(prod.reseller_price || 0);
  const hasValidResellerPrice = resellerPrice > 0;
  const discountPercent =
    hasValidResellerPrice && regularPrice > resellerPrice && regularPrice > 0
      ? Math.round(((regularPrice - resellerPrice) / regularPrice) * 100)
      : 0;
  const liveSalesCount = Number(prod.sales_count || 0);
  const isOutOfStock =
    prod.stock_status === 'out_of_stock' ||
    Number(prod.stock_quantity ?? prod.stock_count ?? 100) <= 0;

  return (
    <div className="bg-transparent border-0 p-0 shadow-none flex flex-col justify-between group select-none relative">
      <div className="flex-1">
        <div
          className={`w-full rounded-xl overflow-hidden relative flex items-center justify-center border border-zinc-200/80 dark:border-zinc-800 transition-colors duration-200 ${
            !imgReady
              ? 'aspect-square bg-zinc-100 dark:bg-zinc-800/80'
              : 'bg-zinc-50 dark:bg-zinc-900'
          }`}
          onContextMenu={!isDashboard ? (e) => e.preventDefault() : undefined}
        >
          <Link
            to={productUrl}
            className={`block w-full cursor-pointer touch-manipulation ${!imgReady ? 'h-full' : ''}`}
          >
            {thumbImgUrl ? (
              <img
                ref={imgRef}
                src={thumbImgUrl}
                alt={prod.name}
                loading={idx < 12 ? 'eager' : 'lazy'}
                decoding="async"
                fetchPriority={idx < 6 ? 'high' : 'auto'}
                draggable={isDashboard}
                referrerPolicy="no-referrer"
                onLoad={() => setImgReady(true)}
                onError={(e) => {
                  handleHdImageError(e);
                  const cur = e.currentTarget.currentSrc || e.currentTarget.src || '';
                  if (cur.startsWith('data:image/svg+xml') || e.currentTarget.dataset.fallbackDone === '1') {
                    setImgReady(true);
                  }
                }}
                className={`rounded-xl transition-opacity duration-300 ${
                  imgReady
                    ? `w-full h-auto block opacity-100 ${
                        isDashboard
                          ? ''
                          : 'blur-[1.5px] scale-[1.01] select-none pointer-events-none'
                      }`
                    : 'absolute inset-0 w-full h-full object-cover opacity-0 pointer-events-none'
                }`}
              />
            ) : (
              <div className="w-full aspect-square flex items-center justify-center rounded-xl bg-zinc-100 dark:bg-zinc-800/40">
                <Package className="w-8 h-8 text-zinc-300 dark:text-zinc-600" strokeWidth={1.5} />
              </div>
            )}

            {imgReady && isOutOfStock ? (
              <span className="absolute top-1.5 left-1.5 z-10 px-1.5 py-0.5 rounded-md bg-zinc-900/90 text-white text-[9px] sm:text-[10px] font-semibold">
                আউট
              </span>
            ) : imgReady && isDashboard && discountPercent > 0 ? (
              <span className="absolute top-1.5 left-1.5 z-10 px-1.5 py-0.5 rounded-md bg-[#c2410c] text-white text-[9px] sm:text-[10px] font-semibold leading-none tabular-nums">
                -{toBengaliNumber(discountPercent)}%
              </span>
            ) : null}

            {imgReady && liveSalesCount > 0 ? (
              <span className="absolute top-1.5 right-1.5 z-10 px-1.5 py-0.5 rounded-md bg-white/95 dark:bg-zinc-900/95 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 text-[8.5px] sm:text-[9.5px] font-semibold leading-[1.15] text-center tabular-nums">
                <span className="block">{toBengaliNumber(liveSalesCount)}+</span>
                <span className="block">বিক্রি</span>
              </span>
            ) : imgReady && isDashboard && prod.code ? (
              <span className="absolute top-1.5 right-1.5 z-10 px-1.5 py-0.5 rounded-md bg-white/95 dark:bg-zinc-900/95 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 text-[8px] sm:text-[9px] font-semibold font-mono leading-none tabular-nums">
                #{prod.code}
              </span>
            ) : null}
          </Link>
          {!isDashboard && thumbImgUrl && imgReady && (
            <PublicProductImageOverlay
              size="sm"
              onUnlockClick={onLockedPriceClick ? () => onLockedPriceClick(prod) : undefined}
            />
          )}
        </div>

        {!imgReady ? (
          <div className="mt-2 space-y-1.5 px-1" aria-hidden="true">
            <div className="h-3 w-4/5 mx-auto rounded bg-zinc-200/85 dark:bg-zinc-800/85" />
            <div className="h-3 w-1/2 mx-auto rounded bg-zinc-200/70 dark:bg-zinc-800/70" />
          </div>
        ) : (
          <div className="animate-fadeIn">
            <Link
              to={productUrl}
              className="block cursor-pointer touch-manipulation"
            >
              <p
                className="text-center text-[11px] sm:text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate mt-1.5 px-0.5 leading-tight group-hover:text-[#c2410c] dark:group-hover:text-orange-400 transition-colors"
                title={prod.name}
              >
                {prod.name}
              </p>

              {isDashboard && (
                <div className="flex items-center justify-center gap-1 sm:gap-1.5 mt-0.5 flex-wrap tabular-nums">
                  {hasValidResellerPrice && regularPrice > resellerPrice && (
                    <span className="text-[10px] sm:text-[11px] text-zinc-400 dark:text-zinc-500 line-through font-medium">
                      ৳{toBengaliNumber(regularPrice)}
                    </span>
                  )}
                  <span
                    className={
                      hasValidResellerPrice
                        ? 'text-xs sm:text-sm font-bold text-[#c2410c] dark:text-orange-400'
                        : 'text-xs sm:text-sm font-semibold text-zinc-400 dark:text-zinc-500'
                    }
                  >
                    {hasValidResellerPrice ? `৳${toBengaliNumber(resellerPrice)}` : '—'}
                  </span>
                </div>
              )}
            </Link>

            {!isDashboard && (
              <LockedPriceTag
                size="compact"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onLockedPriceClick?.(prod);
                }}
              />
            )}
          </div>
        )}
      </div>

      {isDashboard && imgReady && (
        <div className={`grid ${onToggleFavorite ? 'grid-cols-2' : 'grid-cols-1'} gap-1.5 sm:gap-2 mt-1.5 pt-1`}>
          <GlassButton
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onDownloadClick(prod);
            }}
            aria-label="ডাউনলোড"
            className="h-8 sm:h-9 w-full bg-gradient-to-b from-[#1d63c4] via-[#104b98] to-[#0b3a75] hover:from-[#2270db] hover:to-[#092f61] border border-[#0b3a75] shadow-[0_2px_0_rgba(11,58,117,0.65),0_3px_8px_rgba(16,75,152,0.22)] active:translate-y-[1px] text-white rounded-[8px] flex items-center justify-center transition-all cursor-pointer touch-manipulation"
            title="ডাউনলোড"
           size="sm" material="tinted" tint={0.5}>
            <Download className="w-4 h-4 shrink-0 text-white" strokeWidth={2} />
          </GlassButton>

          {onToggleFavorite && (
            <div
              role="button"
              tabIndex={0}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onToggleFavorite(prod as unknown as CatalogProduct);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  e.stopPropagation();
                  onToggleFavorite(prod as unknown as CatalogProduct);
                }
              }}
              aria-pressed={isFav}
              aria-label={isFav ? 'ফেভারিট থেকে সরান' : 'ফেভারিট করুন'}
              className={`h-8 sm:h-9 w-full border rounded-[8px] flex items-center justify-center transition-colors cursor-pointer touch-manipulation ${
                isFav
                  ? 'bg-orange-50 dark:bg-orange-950/40 text-[#c2410c] dark:text-orange-400 border-orange-200 dark:border-orange-900/60'
                  : 'bg-white dark:bg-[#111113] text-zinc-700 dark:text-zinc-200 border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c]/50'
              }`}
              title={isFav ? 'ফেভারিট থেকে সরান' : 'ফেভারিট করুন'}
            >
              <FavoriteHeartCheckbox
                checked={isFav}
                size="xs"
                onToggle={() => onToggleFavorite(prod as unknown as CatalogProduct)}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function CategoryProductGridSection({
  allProducts,
  onSelectSubcategory,
  favoriteIds = [],
  onToggleFavorite,
  onDownloadImage,
  hideSearchBar = false,
  externalSearchTerm,
}: CategoryProductGridSectionProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const isDashboard = location.pathname.startsWith('/dashboard');
  const { user, profile, loading: authLoading } = useAuth();
  const normalizedRole = String(profile?.role || '').trim().toLowerCase();
  const isResellerOrAdmin = Boolean(
    user &&
      !authLoading &&
      (normalizedRole === 'reseller' ||
        normalizedRole === 'admin' ||
        normalizedRole === 'administrator')
  );
  const getProductUrl = (item: { id: string; name: string }) => buildProductPath(item, isDashboard);

  const [internalSearchTerm, setInternalSearchTerm] = useState('');
  const searchTerm = externalSearchTerm !== undefined ? externalSearchTerm : internalSearchTerm;
  const setSearchTerm = setInternalSearchTerm;
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [categoriesHierarchy, setCategoriesHierarchy] = useState<MainCategorySection[]>(() =>
    getAllMergedCategories(allProducts, undefined, { hideEmpty: hasCategoryCountsSynced() })
  );
  const [categoryGroups, setCategoryGroups] = useState<CategoryGroup[]>(() =>
    getCachedCategoryGroups()
  );
  const urlGroupId = searchParams.get('group') || '';

  // Live smart product search results state
  const [searchedProducts, setSearchedProducts] = useState<AdminProductItem[]>([]);
  const [searchedProductsTotal, setSearchedProductsTotal] = useState(0);
  const [searchedProductsPage, setSearchedProductsPage] = useState(1);
  const [isSearchingProducts, setIsSearchingProducts] = useState(false);
  const [isProductSimilarFallback, setIsProductSimilarFallback] = useState(false);
  const [unlockModalProduct, setUnlockModalProduct] = useState<UnlockTargetProduct | null>(null);
  const productSearchReqIdRef = useRef(0);

  const handleLockedPriceClick = (prod: AdminProductItem) => {
    if (isResellerOrAdmin) {
      navigate(buildProductPath({ id: prod.id, name: prod.name }, true));
      return;
    }
    setUnlockModalProduct({
      id: prod.id,
      name: prod.name,
      image_url: prod.image_url,
    });
  };

  const rootContainerRef = useRef<HTMLDivElement | null>(null);
  const stickyBarRef = useRef<HTMLDivElement | null>(null);
  const tabsScrollRef = useRef<HTMLDivElement | null>(null);
  const categoryButtonRefs = useRef<{ [id: string]: HTMLButtonElement | null }>({});
  const isProgrammaticScrollRef = useRef(false);
  const scrollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Locate the real vertical scroll container (<main> inside DashboardLayout, or window on public pages)
  const getScrollContainer = useCallback((): HTMLElement | Window => {
    let node: HTMLElement | null = rootContainerRef.current?.parentElement || null;
    while (node && node !== document.body && node !== document.documentElement) {
      const style = window.getComputedStyle(node);
      if (style.overflowY === 'auto' || style.overflowY === 'scroll') {
        return node;
      }
      node = node.parentElement;
    }
    return window;
  }, []);

  // Load and refresh categories hierarchy with dynamic product counts (auto-hiding 0-product categories once synced)
  const refreshHierarchy = () => {
    const merged = getAllMergedCategories(allProducts, undefined, { hideEmpty: hasCategoryCountsSynced() });
    setCategoriesHierarchy(merged);
  };

  useEffect(() => {
    refreshHierarchy();
  }, [allProducts]);

  useEffect(() => {
    let isMounted = true;
    const fetchCats = async () => {
      try {
        const [, , loadedGroups] = await Promise.all([
          loadCategoriesFromSupabase(),
          allProducts.length === 0 ? fetchCategoryProductCounts() : Promise.resolve(null),
          loadCategoryGroups(false),
        ]);
        if (isMounted && Array.isArray(loadedGroups)) {
          setCategoryGroups(loadedGroups);
        }
      } finally {
        if (isMounted) {
          refreshHierarchy();
        }
      }
    };
    fetchCats();
    return () => {
      isMounted = false;
    };
  }, [allProducts.length]);

  useEffect(() => {
    const handleUpdate = () => {
      refreshHierarchy();
    };
    const handleGroupsUpdate = (e: Event) => {
      const detailGroups = (e as CustomEvent)?.detail?.groups;
      if (Array.isArray(detailGroups)) {
        setCategoryGroups(detailGroups);
      } else {
        loadCategoryGroups(false).then((g) => setCategoryGroups(g)).catch(() => {});
      }
    };
    window.addEventListener('bexo_catalog_hierarchy_updated', handleUpdate);
    window.addEventListener('bexo_products_updated', handleUpdate);
    window.addEventListener('bexo_category_groups_updated', handleGroupsUpdate);
    return () => {
      window.removeEventListener('bexo_catalog_hierarchy_updated', handleUpdate);
      window.removeEventListener('bexo_products_updated', handleUpdate);
      window.removeEventListener('bexo_category_groups_updated', handleGroupsUpdate);
    };
  }, [allProducts]);

  // Use unfiltered hierarchy for resolving active groups so a newly created group
  // stays visible on the dashboard even before products are added to its categories.
  const allCategoriesForGroups = useMemo(
    () => getAllMergedCategories(allProducts, undefined, { hideEmpty: false }),
    [allProducts, categoriesHierarchy]
  );

  // Only show active groups that actually have at least 1 matching category.
  // When no groups exist, the dashboard stays 100% identical to the default version.
  const visibleCategoryGroups = useMemo(() => {
    const active = getActiveCategoryGroups(categoryGroups);
    return active.filter(
      (g) => resolveCategoriesInGroup(g, allCategoriesForGroups).length > 0
    );
  }, [categoryGroups, allCategoriesForGroups]);

  const activeGroup = useMemo(() => {
    if (!urlGroupId || visibleCategoryGroups.length === 0) return null;
    return visibleCategoryGroups.find((g) => g.id === urlGroupId) || null;
  }, [urlGroupId, visibleCategoryGroups]);

  const scopedCategories = useMemo(() => {
    if (!activeGroup) return categoriesHierarchy;
    const fromVisible = resolveCategoriesInGroup(activeGroup, categoriesHierarchy);
    if (fromVisible.length > 0) return fromVisible;
    return resolveCategoriesInGroup(activeGroup, allCategoriesForGroups);
  }, [activeGroup, categoriesHierarchy, allCategoriesForGroups]);

  const handleSelectGroup = useCallback(
    (groupId: string | null) => {
      setSelectedCategoryId('all');
      setSearchTerm('');
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        if (groupId) {
          next.set('group', groupId);
        } else {
          next.delete('group');
        }
        next.delete('category');
        next.delete('sub');
        next.delete('page');
        return next;
      });
      const sc = getScrollContainer();
      if (sc instanceof HTMLElement) {
        sc.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [setSearchParams, getScrollContainer]
  );

  // Perform pixel-accurate vertical scroll to a category section without triggering conflicting nested scrollIntoView calls
  const scrollToCategorySection = useCallback((categoryId: string) => {
    const scrollContainer = getScrollContainer();
    const stickyHeight = stickyBarRef.current ? stickyBarRef.current.getBoundingClientRect().height : 120;

    if (categoryId === 'all') {
      if (scrollContainer instanceof HTMLElement) {
        scrollContainer.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }

    const targetSection = document.getElementById(`category-section-${categoryId}`);
    if (!targetSection) return;

    const gap = 12;
    if (scrollContainer instanceof HTMLElement) {
      const containerRect = scrollContainer.getBoundingClientRect();
      const targetRect = targetSection.getBoundingClientRect();
      const desiredTop = containerRect.top + stickyHeight + gap;
      const delta = targetRect.top - desiredTop;
      const nextScrollTop = Math.max(0, scrollContainer.scrollTop + delta);
      scrollContainer.scrollTo({ top: nextScrollTop, behavior: 'smooth' });
    } else {
      const targetRect = targetSection.getBoundingClientRect();
      const desiredViewportTop = stickyHeight + gap;
      const delta = targetRect.top - desiredViewportTop;
      window.scrollTo({ top: Math.max(0, window.scrollY + delta), behavior: 'smooth' });
    }
  }, [getScrollContainer]);

  // Smoothly jump to the clicked category while keeping all categories above & below accessible by swiping/scrolling
  const handleCategoryClick = useCallback((categoryId: string) => {
    setSelectedCategoryId(categoryId);
    isProgrammaticScrollRef.current = true;
    if (scrollTimeoutRef.current) clearTimeout(scrollTimeoutRef.current);

    if (searchTerm.trim()) {
      setSearchTerm('');
      // Wait for full category sections to re-render after clearing search before measuring & scrolling
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          scrollToCategorySection(categoryId);
        });
      });
    } else {
      scrollToCategorySection(categoryId);
    }

    scrollTimeoutRef.current = setTimeout(() => {
      isProgrammaticScrollRef.current = false;
    }, 950);
  }, [searchTerm, scrollToCategorySection]);

  // Cleanup timer on unmount
  useEffect(() => {
    return () => {
      if (scrollTimeoutRef.current) clearTimeout(scrollTimeoutRef.current);
    };
  }, []);

  // Scroll Spy: when user swipes or scrolls up/down through categories,
  // automatically update the active category pill in the top navigation bar
  useEffect(() => {
    if (searchTerm.trim()) return;

    const scrollContainer = getScrollContainer();

    const handleUserManualScrollStart = () => {
      if (isProgrammaticScrollRef.current) {
        isProgrammaticScrollRef.current = false;
        if (scrollTimeoutRef.current) {
          clearTimeout(scrollTimeoutRef.current);
          scrollTimeoutRef.current = null;
        }
      }
    };

    const handleScrollSpy = () => {
      if (isProgrammaticScrollRef.current) return;

      const sections = scopedCategories
        .map(cat => ({
          id: cat.id,
          el: document.getElementById(`category-section-${cat.id}`)
        }))
        .filter((item): item is { id: string; el: HTMLElement } => item.el !== null);

      if (sections.length === 0) return;

      const scrollTop = scrollContainer instanceof HTMLElement ? scrollContainer.scrollTop : window.scrollY;
      if (scrollTop <= 16) {
        setSelectedCategoryId('all');
        return;
      }

      const stickyBottom = stickyBarRef.current
        ? stickyBarRef.current.getBoundingClientRect().bottom
        : 180;
      const triggerY = stickyBottom + 48;

      let activeId = 'all';
      const firstRect = sections[0].el.getBoundingClientRect();

      if (firstRect.top > triggerY + 30) {
        activeId = 'all';
      } else {
        for (let i = 0; i < sections.length; i++) {
          const rect = sections[i].el.getBoundingClientRect();
          if (rect.top <= triggerY) {
            activeId = sections[i].id;
          } else {
            break;
          }
        }
      }

      setSelectedCategoryId(activeId);
    };

    if (scrollContainer instanceof HTMLElement) {
      scrollContainer.addEventListener('scroll', handleScrollSpy, { passive: true });
      scrollContainer.addEventListener('wheel', handleUserManualScrollStart, { passive: true });
      scrollContainer.addEventListener('touchstart', handleUserManualScrollStart, { passive: true });
    } else {
      window.addEventListener('scroll', handleScrollSpy, { passive: true });
      window.addEventListener('wheel', handleUserManualScrollStart, { passive: true });
      window.addEventListener('touchstart', handleUserManualScrollStart, { passive: true });
    }

    return () => {
      if (scrollContainer instanceof HTMLElement) {
        scrollContainer.removeEventListener('scroll', handleScrollSpy);
        scrollContainer.removeEventListener('wheel', handleUserManualScrollStart);
        scrollContainer.removeEventListener('touchstart', handleUserManualScrollStart);
      } else {
        window.removeEventListener('scroll', handleScrollSpy);
        window.removeEventListener('wheel', handleUserManualScrollStart);
        window.removeEventListener('touchstart', handleUserManualScrollStart);
      }
    };
  }, [scopedCategories, searchTerm, getScrollContainer]);

  // Auto-center active category button ONLY inside the horizontal tab strip (never using btn.scrollIntoView which cancels vertical scroll)
  useEffect(() => {
    const tabContainer = tabsScrollRef.current;
    const btn = selectedCategoryId ? categoryButtonRefs.current[selectedCategoryId] : null;
    if (!tabContainer || !btn) return;

    const targetLeft = btn.offsetLeft - (tabContainer.clientWidth / 2) + (btn.offsetWidth / 2);
    tabContainer.scrollTo({
      left: Math.max(0, targetLeft),
      behavior: 'smooth'
    });
  }, [selectedCategoryId]);

  // Debounce product search term (250ms) and reset page when query changes
  useEffect(() => {
    const trimmed = searchTerm.trim();
    if (!trimmed) {
      setDebouncedSearch('');
      setSearchedProducts([]);
      setSearchedProductsTotal(0);
      setSearchedProductsPage(1);
      setIsSearchingProducts(false);
      setIsProductSimilarFallback(false);
      return;
    }

    setIsSearchingProducts(true);
    const timer = setTimeout(() => {
      setSearchedProductsPage(1);
      setDebouncedSearch(trimmed);
    }, 250);

    return () => clearTimeout(timer);
  }, [searchTerm]);

  // Fetch matching products by name, code, keywords/description, category, or similar words
  useEffect(() => {
    if (!debouncedSearch) return;
    const reqId = ++productSearchReqIdRef.current;
    setIsSearchingProducts(true);

    searchProductsSmart({
      query: debouncedSearch,
      page: searchedProductsPage,
      pageSize: SEARCH_PRODUCTS_PAGE_SIZE,
    })
      .then((res) => {
        if (reqId !== productSearchReqIdRef.current) return;
        setSearchedProducts(res.products);
        setSearchedProductsTotal(res.totalCount);
        setIsProductSimilarFallback(res.isSimilarFallback);
      })
      .catch(() => {
        if (reqId !== productSearchReqIdRef.current) return;
        setSearchedProducts([]);
        setSearchedProductsTotal(0);
      })
      .finally(() => {
        if (reqId === productSearchReqIdRef.current) {
          setIsSearchingProducts(false);
        }
      });
  }, [debouncedSearch, searchedProductsPage]);

  // Categories for Categories View: smart bilingual + fuzzy/similar-word matching when searching
  const categorySearchResult = useMemo(() => {
    if (!searchTerm.trim()) {
      return {
        categories: scopedCategories,
        isFuzzyMatch: false,
      };
    }
    const res = searchCategoriesSmart(scopedCategories, searchTerm);
    return {
      categories: res.categories,
      isFuzzyMatch: res.isFuzzyMatch,
    };
  }, [scopedCategories, searchTerm]);

  const displayedCategories = categorySearchResult.categories;
  const isSearchActive = Boolean(searchTerm.trim());
  const productSearchTotalPages = Math.max(1, Math.ceil(searchedProductsTotal / SEARCH_PRODUCTS_PAGE_SIZE));

  const handleDownloadClick = async (prod: AdminProductItem) => {
    const asCatalog = prod as unknown as CatalogProduct;
    if (onDownloadImage) {
      onDownloadImage(asCatalog);
    } else {
      await downloadHdProductImage(prod.image_url);
    }
  };

  return (
    <div ref={rootContainerRef} className="space-y-4 sm:space-y-6">
      {/* Top Search & Filter Bar - Sticky so tabs remain available anywhere as user swipes/scrolls */}
      <div
        ref={stickyBarRef}
        className="sticky top-0 z-20 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-2.5 sm:p-4 transition-colors"
      >
        {/* Row 1: Search Bar */}
        {!hideSearchBar && (
          <div className="w-full">
            <NeonSearchBar
              id="category-grid-search"
              value={searchTerm}
              onChange={setSearchTerm}
              placeholder="ক্যাটাগরি বা পণ্য খুঁজুন..."
              ariaLabel="ক্যাটাগরি বা পণ্য খুঁজুন"
              filterTitle={searchTerm ? 'সার্চ রিসেট করুন' : 'সব ক্যাটাগরি'}
              onFilterClick={() => {
                if (searchTerm.trim()) {
                  setSearchTerm('');
                } else {
                  handleCategoryClick('all');
                }
              }}
            />
          </div>
        )}

        {/* Row 2: Category Names Consecutively Listed on the Line Below Search */}
        <div className={hideSearchBar ? '' : 'mt-2.5 sm:mt-3 pt-2.5 sm:pt-3 border-t border-zinc-100 dark:border-zinc-800/80'}>
          <div
            ref={tabsScrollRef}
            className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar scroll-smooth py-1"
          >
            {/* Back to All Groups Button when a group is selected */}
            {activeGroup && (
              <GlassButton
                type="button"
                onClick={() => handleSelectGroup(null)}
                className="min-h-[40px] px-3 py-2 rounded-[10px] text-xs sm:text-sm whitespace-nowrap transition-colors cursor-pointer shrink-0 select-none flex items-center gap-1.5 bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 font-semibold hover:bg-zinc-800 dark:hover:bg-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
               material="tinted" tint={0.5}>
                <ArrowLeft className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                <span>সকল গ্রুপ</span>
              </GlassButton>
            )}

            {/* All Categories Button */}
            <GlassButton
              ref={(el) => { categoryButtonRefs.current['all'] = el; }}
              type="button"
              onClick={() => handleCategoryClick('all')}
              className={`min-h-[40px] px-3.5 py-2 rounded-[10px] text-xs sm:text-sm whitespace-nowrap transition-colors cursor-pointer shrink-0 select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] ${
                selectedCategoryId === 'all'
                  ? 'bg-[#c2410c] text-white font-semibold'
                  : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c]/50 hover:text-[#c2410c] dark:hover:text-orange-400 font-medium'
              }`}
             material="tinted" tint={0.5}>
              <span>{activeGroup ? `${activeGroup.nameBn} - সব` : 'সব ক্যাটাগরি'}</span>
            </GlassButton>

            {/* List of Category Names Consecutively */}
            {scopedCategories.map((category) => {
              const catName = category.nameBn || category.name;
              const isSelected = selectedCategoryId === category.id;
              return (
                <GlassButton
                  key={category.id}
                  ref={(el) => { categoryButtonRefs.current[category.id] = el; }}
                  type="button"
                  onClick={() => handleCategoryClick(category.id)}
                  className={`min-h-[40px] px-3.5 py-2 rounded-[10px] text-xs sm:text-sm whitespace-nowrap transition-colors cursor-pointer shrink-0 select-none flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] ${
                    isSelected
                      ? 'bg-[#c2410c] text-white font-semibold'
                      : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c]/50 hover:text-[#c2410c] dark:hover:text-orange-400 font-medium'
                  }`}
                 material="tinted" tint={0.5}>
                  <span>{catName}</span>
                  {category.subcategories && category.subcategories.length > 0 && (
                    <span
                      className={`text-[10px] sm:text-[11px] px-1.5 py-0.5 rounded-md font-semibold leading-none tabular-nums ${
                        isSelected
                          ? 'bg-white/20 text-white'
                          : 'bg-zinc-200/80 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300'
                      }`}
                    >
                      {toBengaliNumber(category.subcategories.length)}
                    </span>
                  )}
                </GlassButton>
              );
            })}
          </div>
        </div>
      </div>

      {/* BIG SCALABLE GROUP CATEGORY SHOWCASE DASHBOARD (only when admin created active groups) */}
      {visibleCategoryGroups.length > 0 && !isSearchActive && !activeGroup && (
        <section className="space-y-3.5 sm:space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-zinc-200 dark:border-zinc-800">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-[10px] bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-900/60 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
                <FolderKanban className="w-4 h-4" strokeWidth={1.75} />
              </div>
              <div>
                <h2 className="text-base sm:text-lg md:text-xl font-bold text-zinc-900 dark:text-white tracking-tight leading-tight">
                  গ্রুপ ক্যাটাগরি
                </h2>
                <p className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400">
                  পছন্দের গ্রুপে ক্লিক করে সংশ্লিষ্ট সকল ক্যাটাগরি ও সাব-ক্যাটাগরি একসাথে দেখুন
                </p>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-[8px] bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs font-semibold text-zinc-700 dark:text-zinc-300 tabular-nums">
              {toBengaliNumber(visibleCategoryGroups.length)}টি গ্রুপ
            </span>
          </div>

          <div
            className={`grid gap-3 sm:gap-4 ${
              visibleCategoryGroups.length === 1
                ? 'grid-cols-1'
                : visibleCategoryGroups.length === 2
                ? 'grid-cols-1 sm:grid-cols-2'
                : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
            }`}
          >
            {visibleCategoryGroups.map((group) => (
              <CategoryGroupShowcaseCard
                key={group.id}
                group={group}
                allCategories={allCategoriesForGroups}
                onSelect={() => handleSelectGroup(group.id)}
              />
            ))}
          </div>
        </section>
      )}

      {/* ACTIVE GROUP HERO BANNER (when user clicked into a specific group) */}
      {activeGroup && (
        <section className="bg-white dark:bg-[#111113] border border-[#c2410c]/40 rounded-2xl p-4 sm:p-6 space-y-4" data-glass-host="">
          <GlassLayer tint={0.5} swell={false} />
          {(() => {
            const stats = getGroupStats(activeGroup, allCategoriesForGroups);
            return (
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-2 min-w-0">
                  <GlassButton
                    type="button"
                    onClick={() => handleSelectGroup(null)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#c2410c] dark:text-orange-400 hover:underline cursor-pointer"
                   tint={0.5}>
                    <ArrowLeft className="w-3.5 h-3.5" strokeWidth={2} />
                    <span>সকল গ্রুপে ফিরে যান</span>
                  </GlassButton>
                  <h2 className="text-xl sm:text-2xl md:text-3xl font-bold text-zinc-900 dark:text-white tracking-tight">
                    {activeGroup.nameBn || activeGroup.name}
                  </h2>
                  {activeGroup.description ? (
                    <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 max-w-2xl">
                      {activeGroup.description}
                    </p>
                  ) : activeGroup.name && activeGroup.name !== activeGroup.nameBn ? (
                    <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400">
                      {activeGroup.name}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-2 pt-1 text-xs font-semibold tabular-nums">
                    <span className="px-2.5 py-1 rounded-[8px] bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-900/60 text-[#c2410c] dark:text-orange-300">
                      {toBengaliNumber(stats.categoriesCount)} ক্যাটাগরি
                    </span>
                    <span className="px-2.5 py-1 rounded-[8px] bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300">
                      {toBengaliNumber(stats.subcategoriesCount)} সাব-ক্যাটাগরি
                    </span>
                    {stats.productsCount > 0 && (
                      <span className="px-2.5 py-1 rounded-[8px] bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300">
                        {toBengaliNumber(stats.productsCount)} প্রোডাক্ট
                      </span>
                    )}
                  </div>
                </div>

                <GroupPreviewVisual
                  imageUrl={activeGroup.imageUrl}
                  previewImages={stats.previewImages}
                  size="lg"
                />
              </div>
            );
          })()}

          {visibleCategoryGroups.length > 1 && (
            <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 shrink-0 mr-1">
                অন্যান্য গ্রুপ:
              </span>
              {visibleCategoryGroups.map((g) => {
                const isCurrent = g.id === activeGroup.id;
                return (
                  <GlassButton
                    key={g.id}
                    type="button"
                    onClick={() => handleSelectGroup(g.id)}
                    className={`px-3 py-1.5 rounded-[8px] text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer shrink-0 border ${
                      isCurrent
                        ? 'bg-[#c2410c] text-white border-[#c2410c]'
                        : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c]/60'
                    }`}
                   material="tinted" tint={0.5}>
                    {g.nameBn || g.name}
                  </GlassButton>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Categories View Anchor */}
      <div id="categories-top-anchor" className="scroll-mt-36 sm:scroll-mt-40 -mt-2" />

      {/* Categories & Live Product Search Results View */}
      <div className="space-y-6 sm:space-y-8">
        <>
        {isSearchActive && (categorySearchResult.isFuzzyMatch || isProductSimilarFallback) && (displayedCategories.length > 0 || searchedProducts.length > 0) && (
          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-orange-50/70 dark:bg-orange-950/25 border border-orange-200 dark:border-orange-900/50 text-xs sm:text-sm text-zinc-800 dark:text-zinc-200 font-medium">
            <span className="flex items-center gap-2 min-w-0">
              <Search className="w-4 h-4 text-[#c2410c] dark:text-orange-400 shrink-0" strokeWidth={1.5} />
              <span className="truncate">
                «{searchTerm.trim()}»-এর কাছাকাছি ও অনুরূপ ফলাফল দেখানো হচ্ছে
              </span>
            </span>
            <GlassButton
              type="button"
              onClick={() => setSearchTerm('')}
              className="text-xs font-semibold text-[#c2410c] dark:text-orange-400 hover:underline shrink-0 cursor-pointer"
             tint={0.5}>
              রিসেট
            </GlassButton>
          </div>
        )}

        {displayedCategories.length > 0 &&
          displayedCategories.map((category) => (
            <div key={category.id} id={`category-section-${category.id}`} className="space-y-3 sm:space-y-4 scroll-mt-36 sm:scroll-mt-40">
              
              {/* Category Header Capsule Pill */}
              <CategorySectionHeader title={category.nameBn || category.name} />

              {/* Sub-categories Grid */}
              {category.subcategories.length > 0 ? (
                <div className="grid grid-cols-4 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-2 sm:gap-2.5 md:gap-3">
                  {category.subcategories.map((sub, subIdx) => (
                    <SubCategoryCardItem
                      key={sub.id}
                      sub={sub}
                      index={subIdx}
                      categoryNameBn={category.nameBn}
                      onSelect={onSelectSubcategory}
                    />
                  ))}
                </div>
              ) : (
                <div className="bg-white dark:bg-[#111113] border border-dashed border-zinc-200 dark:border-zinc-800 rounded-xl p-6 text-center">
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">এই ক্যাটাগরিতে এখনও কোনো সাব-ক্যাটাগরি যুক্ত করা হয়নি।</p>
                </div>
              )}
            </div>
          ))}

        {/* Matched Products Section when user searches */}
        {isSearchActive && (
          <div className="space-y-3 sm:space-y-4">
            {isSearchingProducts && searchedProducts.length === 0 ? (
              <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl py-8 px-4">
                <TypewriterLoader variant="impala" label="প্রোডাক্ট খোঁজা হচ্ছে..." />
              </div>
            ) : searchedProducts.length > 0 ? (
              <>
                <CategorySectionHeader
                  title={`সম্পর্কিত প্রোডাক্ট (${toBengaliNumber(searchedProductsTotal)} টি)`}
                />

                <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2.5 sm:gap-3.5 items-start">
                  {searchedProducts.map((prod, idx) => (
                    <SearchedProductGridCard
                      key={prod.id}
                      prod={prod}
                      idx={idx}
                      isFav={favoriteIds.includes(prod.id)}
                      isDashboard={isDashboard}
                      productUrl={getProductUrl(prod)}
                      onDownloadClick={(p) => {
                        void handleDownloadClick(p);
                      }}
                      onToggleFavorite={onToggleFavorite}
                      onLockedPriceClick={handleLockedPriceClick}
                    />
                  ))}
                </div>

                {productSearchTotalPages > 1 && (
                  <div className="flex flex-col items-center justify-center gap-2 py-2 sm:py-3">
                    <div className="flex items-center justify-center gap-2">
                      <GlassButton
                        type="button"
                        onClick={() => {
                          setSearchedProductsPage((p) => Math.max(1, p - 1));
                          scrollToCategorySection('all');
                        }}
                        disabled={searchedProductsPage <= 1}
                        className={`inline-flex items-center justify-center gap-1 min-w-[104px] sm:min-w-[116px] px-4 py-2 rounded-[10px] text-xs sm:text-sm font-semibold transition-colors select-none border ${
                          searchedProductsPage <= 1
                            ? 'bg-zinc-100 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-400 dark:text-zinc-600 cursor-not-allowed'
                            : 'bg-white dark:bg-[#111113] border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c] text-zinc-900 dark:text-white cursor-pointer'
                        }`}
                        aria-label="পূর্ববর্তী পৃষ্ঠা"
                       material="tinted" tint={0.5}>
                        <ChevronsLeft className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                        <span>পূর্ববর্তী</span>
                      </GlassButton>

                      <GlassButton
                        type="button"
                        onClick={() => {
                          setSearchedProductsPage((p) => Math.min(productSearchTotalPages, p + 1));
                          scrollToCategorySection('all');
                        }}
                        disabled={searchedProductsPage >= productSearchTotalPages}
                        className={`inline-flex items-center justify-center gap-1 min-w-[104px] sm:min-w-[116px] px-4 py-2 rounded-[10px] text-xs sm:text-sm font-semibold transition-colors select-none ${
                          searchedProductsPage >= productSearchTotalPages
                            ? 'bg-[#c2410c]/40 text-white/80 cursor-not-allowed'
                            : 'bg-[#c2410c] hover:bg-[#9a3412] text-white cursor-pointer'
                        }`}
                        aria-label="পরবর্তী পৃষ্ঠা"
                       material="tinted" tint={0.5}>
                        <span>পরবর্তী</span>
                        <ChevronsRight className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                      </GlassButton>
                    </div>

                    <p className="text-xs sm:text-[13px] font-medium text-zinc-600 dark:text-zinc-400 tabular-nums">
                      পৃষ্ঠা {toBengaliNumber(searchedProductsPage)} / {toBengaliNumber(productSearchTotalPages)}
                    </p>
                  </div>
                )}
              </>
            ) : null}
          </div>
        )}

        {/* Empty State only when BOTH categories and products have 0 matches */}
        {displayedCategories.length === 0 && (!isSearchActive || (!isSearchingProducts && searchedProducts.length === 0)) && (
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-8 sm:p-12 text-center">
            <Package className="w-10 h-10 text-zinc-400 dark:text-zinc-500 mx-auto mb-3" strokeWidth={1.5} />
            <h3 className="text-sm sm:text-base font-semibold text-zinc-900 dark:text-zinc-100">
              কোনো ক্যাটাগরি বা পণ্য পাওয়া যায়নি
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">ভিন্ন নাম বা কীওয়ার্ড দিয়ে খুঁজুন অথবা সব ক্যাটাগরি ব্রাউজ করুন</p>
            <GlassButton
              type="button"
              onClick={() => {
                setSearchTerm('');
                setSelectedCategoryId('all');
                if (activeGroup) handleSelectGroup(null);
              }}
              className="mt-4 px-5 min-h-[40px] bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-semibold cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
             material="tinted" tint={0.5}>
              সব ক্যাটাগরি দেখুন
            </GlassButton>
          </div>
        )}
        </>
      </div>

      {/* Trust Banner at Bottom */}
      <div className="pt-6 pb-2 sm:pt-8 sm:pb-4 border-t border-zinc-200/80 dark:border-zinc-800/80 text-center select-none mt-6 sm:mt-10">
        <div className="flex flex-col items-center justify-center gap-1">
          <div className="flex items-center gap-1.5 text-sm sm:text-base font-bold tracking-tight">
            <ShoppingCart className="w-4 h-4 text-[#c2410c]" strokeWidth={1.5} />
            <span className="text-[#e51b23]">বেক্সো</span>
            <span className="text-[#104b98] dark:text-sky-400">বিডি</span>
          </div>
          <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            আপনার বিশ্বাস, আমাদের অঙ্গীকার
          </p>
        </div>
      </div>

      <PriceUnlockModal
        product={unlockModalProduct}
        onClose={() => setUnlockModalProduct(null)}
      />
    </div>
  );
}

function GroupPreviewVisual({
  imageUrl,
  previewImages,
  size = 'md',
}: {
  imageUrl?: string;
  previewImages: string[];
  size?: 'md' | 'lg';
}) {
  const [coverFailed, setCoverFailed] = useState(false);

  useEffect(() => {
    setCoverFailed(false);
  }, [imageUrl]);

  const boxClass =
    size === 'lg'
      ? 'w-full md:w-44 h-36 md:h-32 rounded-xl'
      : 'w-28 h-28 sm:w-32 sm:h-32 rounded-xl';

  if (imageUrl && !coverFailed) {
    return (
      <div className={`${boxClass} shrink-0 overflow-hidden border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900`}>
        <img
          src={getCategoryMediaUrl(imageUrl)}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
          onError={() => setCoverFailed(true)}
        />
      </div>
    );
  }

  if (previewImages.length > 0) {
    const shown = previewImages.slice(0, 4);
    const gridClass =
      shown.length === 1 ? 'grid-cols-1 grid-rows-1' : 'grid-cols-2 grid-rows-2';
    return (
      <div className={`${boxClass} shrink-0 overflow-hidden border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 p-1 grid ${gridClass} gap-1`}>
        {shown.map((img, i) => (
          <div
            key={`${img}-${i}`}
            className="w-full h-full rounded-md overflow-hidden bg-white dark:bg-zinc-800 flex items-center justify-center"
          >
            <img
              src={getCategoryMediaUrl(img)}
              alt=""
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className={`${boxClass} shrink-0 border border-zinc-200 dark:border-zinc-800 bg-orange-50/70 dark:bg-orange-950/25 flex items-center justify-center text-[#c2410c] dark:text-orange-400`}>
      <Layers className="w-9 h-9" strokeWidth={1.5} />
    </div>
  );
}

function CategoryGroupShowcaseCard({
  group,
  allCategories,
  onSelect,
}: {
  group: CategoryGroup;
  allCategories: MainCategorySection[];
  onSelect: () => void;
  key?: string | number;
}) {
  const stats = getGroupStats(group, allCategories);

  return (
    <GlassButton
      type="button"
      onClick={onSelect}
      className="w-full text-left bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c] rounded-2xl p-4 sm:p-5 flex items-center gap-4 min-h-[144px] sm:min-h-[164px] transition-all duration-200 cursor-pointer group select-none shadow-xs hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
     material="tinted" tint={0.5}>
      <GroupPreviewVisual
        imageUrl={group.imageUrl}
        previewImages={stats.previewImages}
        size="md"
      />

      <div className="min-w-0 flex-1 flex flex-col justify-between self-stretch py-0.5">
        <div className="space-y-1">
          <h3 className="text-base sm:text-lg lg:text-xl font-bold text-zinc-900 dark:text-white tracking-tight leading-snug line-clamp-2 group-hover:text-[#c2410c] dark:group-hover:text-orange-400 transition-colors">
            {group.nameBn || group.name}
          </h3>
          {group.description ? (
            <p className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 line-clamp-2 leading-relaxed">
              {group.description}
            </p>
          ) : group.name && group.name !== group.nameBn ? (
            <p className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 truncate">
              {group.name}
            </p>
          ) : null}
        </div>

        <div className="space-y-2 pt-2">
          <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] sm:text-[11px] font-semibold tabular-nums">
            <span className="px-2 py-0.5 rounded-md bg-orange-50 dark:bg-orange-950/40 border border-orange-200/80 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-300">
              {toBengaliNumber(stats.categoriesCount)} ক্যাটাগরি
            </span>
            <span className="px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300">
              {toBengaliNumber(stats.subcategoriesCount)} সাব
            </span>
            {stats.productsCount > 0 && (
              <span className="px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300">
                {toBengaliNumber(stats.productsCount)}+ পণ্য
              </span>
            )}
          </div>

          <div className="inline-flex items-center gap-1 text-xs font-bold text-[#c2410c] dark:text-orange-400 group-hover:translate-x-0.5 transition-transform">
            <span>সব দেখুন</span>
            <ArrowRight className="w-3.5 h-3.5" strokeWidth={2} />
          </div>
        </div>
      </div>
    </GlassButton>
  );
}

function CategorySectionHeader({ title }: { title: string }) {
  return (
    <div className="flex items-center justify-between gap-3 pb-2 border-b border-zinc-200 dark:border-zinc-800">
      <div className="flex items-center gap-2.5">
        <div className="grid grid-cols-2 gap-[2px] w-3.5 h-3.5 shrink-0" aria-hidden="true">
          <span className="w-1.5 h-1.5 rounded-[1px] bg-[#c2410c]" />
          <span className="w-1.5 h-1.5 rounded-[1px] bg-[#c2410c]" />
          <span className="w-1.5 h-1.5 rounded-[1px] bg-[#c2410c]" />
          <span className="w-1.5 h-1.5 rounded-[1px] bg-[#c2410c]" />
        </div>
        <h2 className="text-sm sm:text-base md:text-lg font-bold text-zinc-900 dark:text-white tracking-tight leading-none">
          {title}
        </h2>
      </div>
    </div>
  );
}

function SubCategoryCardItem({
  sub,
  categoryNameBn,
  onSelect
}: {
  sub: SubCategoryItem;
  index?: number;
  categoryNameBn: string;
  onSelect?: (sub: SubCategoryItem, catName: string) => void;
  key?: string | number;
}) {
  const [imageFailed, setImageFailed] = useState(false);

  const cleanName = (sub.name || '')
    .replace(/সলিড\s*(?:টু\s*ডি|২ডি|2D)/gi, 'সলিড টু-পিস')
    .trim();

  const countText = sub.countBn || toBengaliNumber(sub.count);

  return (
    <GlassButton
      type="button"
      onClick={() => onSelect ? onSelect(sub, categoryNameBn) : undefined}
      className="w-full text-left bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c]/50 rounded-xl p-1.5 h-full flex flex-col justify-between relative overflow-hidden transition-colors duration-200 cursor-pointer group select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
     material="tinted" tint={0.5}>
      <span className="absolute top-1.5 right-1.5 z-10 text-[9.5px] sm:text-[10px] font-semibold text-zinc-700 dark:text-zinc-300 bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 px-1.5 py-0.5 rounded-md leading-none tabular-nums">
        {countText}
      </span>

      <div className="w-full aspect-square rounded-lg flex items-center justify-center p-1 overflow-hidden relative bg-zinc-50/70 dark:bg-zinc-900/60">
        {sub.image && !imageFailed ? (
          <img
            src={getCategoryMediaUrl(sub.image)}
            alt={cleanName}
            width="120"
            height="120"
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className="w-full h-full object-contain transition-transform duration-200"
            onError={() => setImageFailed(true)}
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center rounded-md">
            <Package className="w-6 h-6 sm:w-7 sm:h-7 text-zinc-400 dark:text-zinc-500 group-hover:text-[#c2410c] transition-colors" strokeWidth={1.5} />
          </div>
        )}
      </div>

      <div className="w-full pt-1.5 pb-0.5 text-center">
        <p className="text-[10.5px] sm:text-xs font-semibold text-zinc-800 dark:text-zinc-200 line-clamp-1 group-hover:text-[#c2410c] dark:group-hover:text-orange-400 transition-colors leading-tight truncate px-0.5">
          {cleanName}
        </p>
      </div>
    </GlassButton>
  );
}
