import { useState, useEffect, useLayoutEffect, useRef } from 'react';
import {
  ArrowLeft,
  Download,
  Package,
  Star,
  CheckCircle2,
  LayoutGrid,
  Grid,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Megaphone,
  Shirt
} from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { CatalogProduct, SubCategoryItem, toBengaliNumber } from '../../data/categoryCatalog';
import QuickOrderModal from './QuickOrderModal';
import {
  downloadHdProductImage, getHdProductImageUrl,
  getCategoryMediaUrl,
  getThumbnailProductImageUrl,
  handleHdImageError,
} from '../../lib/imageOptimizer';
import {
  DEFAULT_PRODUCTS_PAGE_SIZE,
  compareProductCodesSerial,
} from '../../lib/productsService';
import { buildProductPath } from '../../lib/productSlug';
import { filterAndRankProducts } from '../../lib/smartSearch';
import { useAuth } from '../../contexts/AuthContext';
import NeonSearchBar from '../ui/NeonSearchBar';
import FavoriteHeartCheckbox from '../ui/FavoriteHeartCheckbox';
import TypewriterLoader from '../ui/TypewriterLoader';
import PublicProductImageOverlay from '../ui/PublicProductImageOverlay';
import LockedPriceTag from '../ui/LockedPriceTag';
import PriceUnlockModal, { type UnlockTargetProduct } from '../ui/PriceUnlockModal';
import { GlassButton } from '@/components/liquid-glass';

export type CategoryListSortBy =
  | 'default'
  | 'code_serial'
  | 'newest'
  | 'popular'
  | 'most_ordered'
  | 'price_low'
  | 'price_high'
  | 'profit';

interface CategoryProductListProps {
  subcategory: SubCategoryItem | null;
  categoryName?: string;
  products: CatalogProduct[];
  subcategories?: SubCategoryItem[];
  onSelectSubcategory?: (subcategory: SubCategoryItem) => void;
  onShowAllInCategory?: () => void;
  onBack: () => void;
  onAddToCart?: (product: CatalogProduct) => void;
  hideBackBtn?: boolean;
  favoriteIds?: string[];
  onToggleFavorite?: (product: CatalogProduct) => void;
  onDownloadImage?: (product: CatalogProduct) => void;
  categoryStats?: Record<string, any>;
  // Optional server-side 50/page pagination controls
  totalCount?: number;
  currentPage?: number;
  pageSize?: number;
  hasMore?: boolean;
  isLoading?: boolean;
  onPageChange?: (page: number) => void;
  onLoadMore?: () => void;
  searchTerm?: string;
  onSearchChange?: (term: string) => void;
  sortBy?: CategoryListSortBy;
  onSortChange?: (sort: CategoryListSortBy) => void;
  viewMode?: 'compact' | 'grid';
  onViewModeChange?: (mode: 'compact' | 'grid') => void;
  hideSearchBar?: boolean;
}

interface ProductListCardProps {
  prod: CatalogProduct;
  idx: number;
  mode: 'compact' | 'grid';
  isFav: boolean;
  isDashboard: boolean;
  canSeePrices: boolean;
  onDownloadImage: (product: CatalogProduct) => void;
  onToggleFavorite?: (product: CatalogProduct) => void;
  onLockedPriceClick?: (product: CatalogProduct) => void;
}

function ProductListCard({
  prod,
  idx,
  mode,
  isFav,
  isDashboard,
  canSeePrices,
  onDownloadImage,
  onToggleFavorite,
  onLockedPriceClick,
}: ProductListCardProps) {
  const displayThumbUrl = canSeePrices ? getHdProductImageUrl(prod.image_url) : getThumbnailProductImageUrl(prod.image_url, 360);
  const [imgReady, setImgReady] = useState(!displayThumbUrl);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useLayoutEffect(() => {
    if (!displayThumbUrl) {
      setImgReady(true);
      return;
    }
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setImgReady(true);
    } else {
      setImgReady(false);
    }
  }, [displayThumbUrl]);

  const activeCode = prod.code;
  const targetUrl = buildProductPath(
    {
      id: prod.id,
      name: prod.name,
    },
    isDashboard
  );

  const regularPrice = Number(prod.regular_price || 0);
  const resellerPrice = Number(prod.reseller_price || 0);
  const hasValidResellerPrice = resellerPrice > 0;
  const discountPercent =
    hasValidResellerPrice && regularPrice > resellerPrice && regularPrice > 0
      ? Math.round(((regularPrice - resellerPrice) / regularPrice) * 100)
      : 0;
  const liveSalesCount = Number((prod as any).sales_count || 0);
  const isOutOfStock =
    prod.stock_status === 'out_of_stock' ||
    Number((prod as any).stock_quantity ?? prod.stock_count ?? 100) <= 0;

  const validColors =
    mode === 'grid'
      ? (prod.colors || []).filter((c) => c && c.toLowerCase() !== 'default')
      : [];

  return (
    <div
      data-card-index={idx}
      className="bg-transparent border-0 p-0 shadow-none flex flex-col justify-between group select-none relative"
    >
      <div className="flex-1">
        <div
          className={`w-full rounded-xl overflow-hidden relative flex items-center justify-center border border-zinc-200/80 dark:border-zinc-800 transition-colors duration-200 ${
            !imgReady
              ? 'aspect-square bg-zinc-100 dark:bg-zinc-800/80'
              : 'bg-zinc-50 dark:bg-zinc-900'
          }`}
          onContextMenu={!canSeePrices ? (e) => e.preventDefault() : undefined}
        >
          <Link
            to={targetUrl}
            className={`block w-full cursor-pointer touch-manipulation ${
              !imgReady ? 'h-full' : ''
            }`}
          >
            {displayThumbUrl ? (
              <img
                ref={imgRef}
                src={displayThumbUrl}
                alt={prod.name}
                loading={idx < 12 ? 'eager' : 'lazy'}
                decoding="async"
                fetchPriority={idx < 6 ? 'high' : 'auto'}
                draggable={canSeePrices}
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
                        canSeePrices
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

            {/* Corner badges appear only after image finishes loading */}
            {imgReady && isOutOfStock ? (
              <span
                className={`absolute top-1.5 left-1.5 z-10 rounded-md bg-zinc-900/90 text-white font-semibold ${
                  mode === 'compact'
                    ? 'px-1.5 py-0.5 text-[9px] sm:text-[10px]'
                    : 'px-2 py-0.5 text-[10px]'
                }`}
              >
                {mode === 'compact' ? 'আউট' : 'স্টক আউট'}
              </span>
            ) : imgReady && canSeePrices && discountPercent > 0 ? (
              <span
                className={`absolute top-1.5 left-1.5 z-10 rounded-md bg-[#c2410c] text-white font-semibold leading-none tabular-nums ${
                  mode === 'compact'
                    ? 'px-1.5 py-0.5 text-[9px] sm:text-[10px]'
                    : 'px-2 py-0.5 text-[10px]'
                }`}
              >
                -{toBengaliNumber(discountPercent)}%
              </span>
            ) : null}

            {imgReady && liveSalesCount > 0 ? (
              <span
                className={`absolute top-1.5 right-1.5 z-10 rounded-md bg-white/95 dark:bg-zinc-900/95 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 font-semibold text-center tabular-nums ${
                  mode === 'compact'
                    ? 'px-1.5 py-0.5 text-[8.5px] sm:text-[9.5px] leading-[1.1]'
                    : 'px-2 py-0.5 text-[10px] leading-tight'
                }`}
              >
                {mode === 'compact' ? (
                  <>
                    <span className="block">{toBengaliNumber(liveSalesCount)}+</span>
                    <span className="block">বিক্রি</span>
                  </>
                ) : (
                  <>{toBengaliNumber(liveSalesCount)}+ বিক্রি</>
                )}
              </span>
            ) : imgReady && canSeePrices && activeCode ? (
              <span
                className={`absolute top-1.5 right-1.5 z-10 rounded-md bg-white/95 dark:bg-zinc-900/95 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 font-semibold font-mono leading-none tabular-nums ${
                  mode === 'compact'
                    ? 'px-1.5 py-0.5 text-[8px] sm:text-[9px]'
                    : 'px-2 py-0.5 text-[10px]'
                }`}
              >
                #{activeCode}
              </span>
            ) : null}
          </Link>

          {!canSeePrices && displayThumbUrl && imgReady && (
            <PublicProductImageOverlay
              size={mode === 'compact' ? 'sm' : 'md'}
              onUnlockClick={onLockedPriceClick ? () => onLockedPriceClick(prod) : undefined}
            />
          )}
        </div>

        {/* Title & Price */}
        {!imgReady ? (
          <div className="mt-2 space-y-1.5 px-1" aria-hidden="true">
            <div className="h-3 w-4/5 mx-auto rounded bg-zinc-200/85 dark:bg-zinc-800/85" />
            <div className="h-3 w-1/2 mx-auto rounded bg-zinc-200/70 dark:bg-zinc-800/70" />
          </div>
        ) : mode === 'compact' ? (
          <div className="animate-fadeIn">
            <Link
              to={targetUrl}
              className="block cursor-pointer touch-manipulation"
            >
              <p
                className="text-center text-[11px] sm:text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate mt-1.5 px-0.5 leading-tight group-hover:text-[#c2410c] dark:group-hover:text-orange-400 transition-colors"
                title={prod.name}
              >
                {prod.name}
              </p>

              {canSeePrices && (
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

            {!canSeePrices && (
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
        ) : (
          <div className="pt-1.5 animate-fadeIn">
            <Link
              to={targetUrl}
              className="block cursor-pointer touch-manipulation"
            >
              <h3 className="text-xs sm:text-sm font-semibold text-zinc-900 dark:text-zinc-100 line-clamp-1 mb-1 hover:text-[#c2410c] transition-colors flex items-center justify-center gap-1 text-center">
                <span className="truncate">{prod.name}</span>
                {prod.is_verified && (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" strokeWidth={1.5} />
                )}
              </h3>
              {canSeePrices && (
                <div className="flex items-center justify-center gap-2 mb-1 tabular-nums">
                  {hasValidResellerPrice && regularPrice > resellerPrice && (
                    <span className="text-[11px] text-zinc-400 line-through font-medium">
                      ৳{toBengaliNumber(regularPrice)}
                    </span>
                  )}
                  <span
                    className={
                      hasValidResellerPrice
                        ? 'text-sm sm:text-base font-bold text-[#c2410c] dark:text-orange-400 flex items-baseline gap-1'
                        : 'text-sm sm:text-base font-semibold text-zinc-400 dark:text-zinc-500 flex items-baseline gap-1'
                    }
                  >
                    {hasValidResellerPrice ? (
                      <>
                        ৳{toBengaliNumber(resellerPrice)}
                        {prod.unit && <span className="text-[10px] text-zinc-500 font-normal">/ {prod.unit}</span>}
                      </>
                    ) : (
                      '—'
                    )}
                  </span>
                </div>
              )}
            </Link>

            {!canSeePrices && (
              <div className="flex justify-center">
                <LockedPriceTag
                  size="grid"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onLockedPriceClick?.(prod);
                  }}
                />
              </div>
            )}

            {prod.rating != null && Number(prod.rating) > 0 && Number((prod as any).reviews_count ?? (prod as any).rating_count ?? 0) > 0 && (
              <div className="flex items-center justify-center gap-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400 mb-1 tabular-nums">
                <Star className="w-3 h-3 fill-current" />
                <span>{prod.rating} ({toBengaliNumber(Number((prod as any).reviews_count ?? (prod as any).rating_count ?? 0))})</span>
              </div>
            )}
            {validColors.length > 0 && (
              <div className="flex flex-wrap items-center justify-center gap-1 mb-1">
                {validColors.slice(0, 3).map((clr, cIdx) => (
                  <span
                    key={`${prod.id}-c-${cIdx}`}
                    className="px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700 text-[9.5px] font-medium"
                  >
                    {clr}
                  </span>
                ))}
                {validColors.length > 3 && (
                  <span className="text-[9.5px] text-zinc-400 font-medium tabular-nums">
                    +{toBengaliNumber(validColors.length - 3)}
                  </span>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Action Buttons Row */}
      {isDashboard && imgReady && (
        <div
          className={`grid grid-cols-2 gap-1.5 sm:gap-2 ${
            mode === 'compact' ? 'mt-1.5 pt-0.5' : 'mt-1.5'
          }`}
        >
          <GlassButton
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onDownloadImage(prod);
            }}
            aria-label="ডাউনলোড"
            className="h-8 sm:h-9 w-full bg-gradient-to-b from-[#1d63c4] via-[#104b98] to-[#0b3a75] hover:from-[#2270db] hover:to-[#092f61] border border-[#0b3a75] shadow-[0_2px_0_rgba(11,58,117,0.65),0_3px_8px_rgba(16,75,152,0.22)] active:translate-y-[1px] text-white rounded-[8px] flex items-center justify-center transition-all cursor-pointer touch-manipulation"
            title="ডাউনলোড"
           size="sm" material="tinted" tint={0.5}>
            <Download className="w-4 h-4 shrink-0 text-white" strokeWidth={2} />
          </GlassButton>

          <div
            role="button"
            tabIndex={0}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (onToggleFavorite) onToggleFavorite(prod);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                if (onToggleFavorite) onToggleFavorite(prod);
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
              onToggle={() => onToggleFavorite?.(prod)}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export default function CategoryProductList({
  subcategory,
  categoryName,
  products,
  subcategories = [],
  onSelectSubcategory,
  onShowAllInCategory,
  onBack,
  hideBackBtn,
  favoriteIds = [],
  onToggleFavorite,
  onDownloadImage,
  totalCount: serverTotalCount,
  currentPage: serverCurrentPage,
  pageSize = DEFAULT_PRODUCTS_PAGE_SIZE,
  hasMore = false,
  isLoading = false,
  onPageChange,
  searchTerm: controlledSearchTerm,
  onSearchChange,
  sortBy: controlledSortBy,
  onSortChange,
  viewMode: controlledViewMode,
  onViewModeChange,
  hideSearchBar = false,
}: CategoryProductListProps) {
  const location = useLocation();
  const navigate = useNavigate();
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
  const canSeePrices = isDashboard || Boolean(user);

  const ITEMS_PER_PAGE = Math.max(1, pageSize);
  const isServerPaginated = typeof onPageChange === 'function';

  const [internalSearchTerm, setInternalSearchTerm] = useState('');
  const [internalSortBy, setInternalSortBy] = useState<CategoryListSortBy>('default');
  const [internalViewMode, setInternalViewMode] = useState<'compact' | 'grid'>('compact');
  const [internalCurrentPage, setInternalCurrentPage] = useState(1);
  const [selectedProductForOrder, setSelectedProductForOrder] = useState<CatalogProduct | null>(null);
  const [unlockModalProduct, setUnlockModalProduct] = useState<UnlockTargetProduct | null>(null);
  const [showQuickFilters, setShowQuickFilters] = useState(false);

  const handleLockedPriceClick = (prod: CatalogProduct) => {
    if (user || isResellerOrAdmin) {
      navigate(buildProductPath({ id: prod.id, name: prod.name }, true));
      return;
    }
    setUnlockModalProduct({
      id: prod.id,
      name: prod.name,
      image_url: prod.image_url,
    });
  };

  const searchTerm = controlledSearchTerm !== undefined ? controlledSearchTerm : internalSearchTerm;
  const setSearchTerm = (val: string) => {
    if (onSearchChange) onSearchChange(val);
    else setInternalSearchTerm(val);
  };

  const sortBy = controlledSortBy !== undefined ? controlledSortBy : internalSortBy;
  const setSortBy = (val: CategoryListSortBy) => {
    if (onSortChange) onSortChange(val);
    else setInternalSortBy(val);
  };

  const viewMode = controlledViewMode !== undefined ? controlledViewMode : internalViewMode;
  const setViewMode = (val: 'compact' | 'grid') => {
    if (onViewModeChange) onViewModeChange(val);
    else setInternalViewMode(val);
  };

  const listTopRef = useRef<HTMLDivElement | null>(null);
  const pillsScrollRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Filter live products locally only when NOT already server-paginated/filtered
  const subcategoryProducts = isServerPaginated
    ? products
    : products.filter((p) => {
        if (!subcategory) return true;
        const pSubId = p.subcategoryId || (p as any).subcategory_id || '';
        const pSubName = p.subcategoryName || (p as any).subcategory_name || (p as any).sub_category || '';

        const matchesSubId =
          pSubId === subcategory.id ||
          pSubId === subcategory.slug ||
          (subcategory.slug && pSubId.includes(subcategory.slug)) ||
          (subcategory.slug && (p as any).slug && (p as any).slug.includes(subcategory.slug)) ||
          ((p as any).category_id && (p as any).category_id === subcategory.id);
        const matchesSubName =
          pSubName === subcategory.name ||
          pSubName.toLowerCase().trim() === subcategory.name.toLowerCase().trim();

        return matchesSubId || matchesSubName;
      });

  // Search filter (smart multi-keyword + fuzzy/similar-word ranking when local)
  const filtered = isServerPaginated
    ? subcategoryProducts
    : filterAndRankProducts(subcategoryProducts, searchTerm).products;

  // Sort (default: respects relevance when searching locally, otherwise Admin sort_order placement, then serial SKU)
  const sorted = !isServerPaginated && sortBy === 'default' && searchTerm.trim()
    ? filtered
    : [...filtered].sort((a, b) => {
    if (sortBy === 'newest') {
      const orderDiff = (Number(b.sort_order) || 0) - (Number(a.sort_order) || 0);
      if (orderDiff !== 0) return orderDiff;
      return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
    }
    if (sortBy === 'popular') {
      return (b.rating || 0) - (a.rating || 0);
    }
    if (sortBy === 'most_ordered') {
      const aSales = Number((a as any).sales_count || 0);
      const bSales = Number((b as any).sales_count || 0);
      return bSales - aSales;
    }
    if (sortBy === 'price_low') return a.reseller_price - b.reseller_price;
    if (sortBy === 'price_high') return b.reseller_price - a.reseller_price;
    if (sortBy === 'profit') return (b.regular_price - b.reseller_price) - (a.regular_price - a.reseller_price);
    if (sortBy === 'code_serial') {
      const codeDiff = compareProductCodesSerial(a.code, b.code);
      if (codeDiff !== 0) return codeDiff;
      return new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime();
    }

    const orderDiff = (Number(b.sort_order) || 0) - (Number(a.sort_order) || 0);
    if (orderDiff !== 0) return orderDiff;
    const codeDiff = compareProductCodesSerial(a.code, b.code);
    if (codeDiff !== 0) return codeDiff;
    return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
  });

  const rawTotalCount =
    isServerPaginated && typeof serverTotalCount === 'number'
      ? serverTotalCount
      : sorted.length;
  const requestedPage = Math.max(1, serverCurrentPage ?? 1);
  const minLoadedCount = isServerPaginated
    ? sorted.length > 0
      ? (requestedPage - 1) * ITEMS_PER_PAGE + sorted.length
      : 0
    : sorted.length;
  const displayTotalCount = Math.max(rawTotalCount, minLoadedCount);
  const computedTotalPages = Math.max(1, Math.ceil(displayTotalCount / ITEMS_PER_PAGE));
  const totalPages =
    isServerPaginated && hasMore
      ? Math.max(computedTotalPages, requestedPage + 1)
      : computedTotalPages;
  const safePage = isServerPaginated
    ? isLoading
      ? requestedPage
      : Math.min(requestedPage, totalPages)
    : Math.min(Math.max(1, internalCurrentPage), totalPages);
  const paginatedProducts = isServerPaginated
    ? sorted
    : sorted.slice((safePage - 1) * ITEMS_PER_PAGE, safePage * ITEMS_PER_PAGE);

  useEffect(() => {
    if (!isServerPaginated) {
      setInternalCurrentPage(1);
    }
  }, [subcategory?.id, categoryName, searchTerm, sortBy, isServerPaginated]);

  const scrollToListTop = () => {
    const el = listTopRef.current;
    if (!el) {
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      return;
    }
    let parent: HTMLElement | null = el.parentElement;
    while (parent) {
      const style = window.getComputedStyle(parent);
      if (
        (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
        parent.scrollHeight > parent.clientHeight
      ) {
        parent.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      parent = parent.parentElement;
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePageChange = (nextPage: number) => {
    if (isLoading && isServerPaginated) return;
    const clamped = Math.min(Math.max(1, nextPage), Math.max(totalPages, nextPage));
    if (clamped === safePage) return;
    if (onPageChange) {
      onPageChange(clamped);
    } else {
      setInternalCurrentPage(clamped);
    }
    scrollToListTop();
  };

  const handleDownloadImageClick = async (product: CatalogProduct) => {
    if (onDownloadImage) {
      onDownloadImage(product);
    } else {
      await downloadHdProductImage(product.image_url);
    }
  };

  const sanitizeName = (text: string) =>
    (text || '')
      .replace(/সলিড\s*(?:টু\s*ডি|২ডি|2D)/gi, 'সলিড টু-পিস')
      .trim();

  const cleanCatName = sanitizeName(categoryName || '');
  const cleanSubName = sanitizeName(subcategory?.name || '');
  const displayTitle =
    cleanSubName ||
    (cleanCatName && cleanCatName !== 'সকল প্রোডাক্ট' ? cleanCatName : 'সকল প্রোডাক্ট ক্যাটালগ');

  const scrollPillsRight = () => {
    if (pillsScrollRef.current) {
      pillsScrollRef.current.scrollBy({ left: 180, behavior: 'smooth' });
    }
  };

  return (
    <div ref={listTopRef} className="space-y-3 sm:space-y-4">
      {/* 1. CATEGORY HEADER */}
      <div className="rounded-2xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 px-3.5 sm:px-5 py-3">
        <div className="flex items-center justify-between gap-2.5 sm:gap-4">
          {!hideBackBtn ? (
            <GlassButton
              type="button"
              onClick={onBack}
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 hover:border-[#c2410c]/50 hover:text-[#c2410c] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
              aria-label="ফিরে যান"
              title="সকল ক্যাটাগরি"
             material="tinted" tint={0.5}>
              <ArrowLeft className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={1.5} />
            </GlassButton>
          ) : (
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[#c2410c] flex items-center justify-center shrink-0">
              <Shirt className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={1.5} />
            </div>
          )}

          {/* Center Category Icon + Title & Subtitle */}
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
            {subcategory?.image ? (
              <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-1 flex items-center justify-center shrink-0 overflow-hidden">
                <img
                  src={getCategoryMediaUrl(subcategory.image)}
                  alt={displayTitle}
                  width="44"
                  height="44"
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={handleHdImageError}
                  className="w-full h-full object-contain"
                />
              </div>
            ) : (
              <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-[10px] bg-orange-50 dark:bg-orange-950/40 border border-orange-200/80 dark:border-orange-900/50 text-[#c2410c] flex items-center justify-center shrink-0">
                <Shirt className="w-5 h-5" strokeWidth={1.5} />
              </div>
            )}

            <div className="min-w-0 text-left">
              <h2 className="text-base sm:text-xl font-bold text-zinc-900 dark:text-white leading-tight truncate">
                {displayTitle}
              </h2>
              <p className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 font-normal truncate">
                {isDashboard ? 'এখান থেকে আপনার পছন্দের পণ্য কিনুন' : 'এখান থেকে আমাদের পণ্যগুলো ব্রাউজ করুন'}
              </p>
            </div>
          </div>

          {/* Right Live Product Count Tag */}
          {!(isLoading && paginatedProducts.length === 0) && (
            <div className="shrink-0">
              <span className="inline-flex items-center px-2.5 sm:px-3 py-1 rounded-md bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 text-[11px] sm:text-xs font-semibold whitespace-nowrap tabular-nums">
                {toBengaliNumber(displayTotalCount)} টি পণ্য
              </span>
            </div>
          )}
        </div>
      </div>

      {/* 2. SEARCH & QUICK SORT */}
      {!hideSearchBar && (
        <div className="space-y-2">
          <NeonSearchBar
            inputRef={searchInputRef}
            value={searchTerm}
            onChange={setSearchTerm}
            placeholder="ক্যাটাগরি বা পণ্য খুঁজুন..."
            onFilterClick={() => setShowQuickFilters((prev) => !prev)}
            filterActive={showQuickFilters || sortBy !== 'default'}
            filterTitle="দ্রুত সাজানো ও ফিল্টার"
          />

          {showQuickFilters && (
            <div className="flex flex-wrap items-center gap-1.5 px-1">
              {(
                [
                  { value: 'default', label: 'ডিফল্ট' },
                  { value: 'newest', label: 'সর্বশেষ' },
                  { value: 'popular', label: 'জনপ্রিয়' },
                  { value: 'most_ordered', label: 'সর্বাধিক বিক্রি' },
                  ...(canSeePrices
                    ? [
                        { value: 'price_low', label: 'কম দাম' },
                        { value: 'price_high', label: 'বেশি দাম' },
                        { value: 'profit', label: 'সর্বোচ্চ লাভ' },
                      ]
                    : []),
                ] as { value: CategoryListSortBy; label: string }[]
              ).map((opt) => (
                <GlassButton
                  key={opt.value}
                  type="button"
                  onClick={() => setSortBy(opt.value)}
                  className={`px-3 py-1.5 rounded-[10px] text-xs font-semibold border transition-colors cursor-pointer ${
                    sortBy === opt.value
                      ? 'bg-[#c2410c] text-white border-[#c2410c]'
                      : 'bg-white dark:bg-[#111113] text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c]/50'
                  }`}
                 material="tinted" tint={0.5}>
                  {opt.label}
                </GlassButton>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 3. SUBCATEGORY FILTER BAR + SORT/VIEW CONTROLS */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <div
            ref={pillsScrollRef}
            className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar scroll-smooth py-0.5 flex-1"
          >
            <GlassButton
              type="button"
              onClick={() => {
                if (onShowAllInCategory) {
                  onShowAllInCategory();
                } else {
                  setSearchTerm('');
                }
              }}
              className={`inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 rounded-[10px] text-xs sm:text-[13px] whitespace-nowrap transition-colors shrink-0 cursor-pointer border ${
                !subcategory
                  ? 'bg-[#c2410c] text-white border-[#c2410c] font-semibold'
                  : 'bg-white dark:bg-[#111113] text-zinc-800 dark:text-zinc-200 border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c]/50 font-medium'
              }`}
             material="tinted" tint={0.5}>
              <LayoutGrid className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
              <span>সবগুলো</span>
            </GlassButton>

            {subcategories.map((sub) => {
              const isSelected = subcategory?.id === sub.id;
              const pillLabel = sanitizeName(sub.name);
              return (
                <GlassButton
                  key={sub.id}
                  type="button"
                  onClick={() => {
                    if (onSelectSubcategory) {
                      onSelectSubcategory(sub);
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 rounded-[10px] text-xs sm:text-[13px] whitespace-nowrap transition-colors shrink-0 cursor-pointer border ${
                    isSelected
                      ? 'bg-[#c2410c] text-white border-[#c2410c] font-semibold'
                      : 'bg-white dark:bg-[#111113] text-zinc-800 dark:text-zinc-200 border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c]/50 font-medium'
                  }`}
                 material="tinted" tint={0.5}>
                  {sub.image && (
                    <img
                      src={getCategoryMediaUrl(sub.image)}
                      alt={pillLabel}
                      width="16"
                      height="16"
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      onError={handleHdImageError}
                      className="w-4 h-4 rounded-sm object-contain shrink-0"
                    />
                  )}
                  <span>{pillLabel}</span>
                </GlassButton>
              );
            })}
          </div>

          {subcategories.length > 2 && (
            <GlassButton
              type="button"
              onClick={scrollPillsRight}
              className="w-8 h-8 rounded-[10px] bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 flex items-center justify-center shrink-0 hover:bg-zinc-50 dark:hover:bg-zinc-800 cursor-pointer"
              aria-label="আরও দেখুন"
             size="sm" material="tinted" tint={0.5}>
              <ChevronRight className="w-4 h-4" strokeWidth={1.5} />
            </GlassButton>
          )}
        </div>

        {/* Compact Sort & View Toggle */}
        <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-auto">
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            className="px-2.5 py-1.5 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-[11px] sm:text-xs font-semibold text-zinc-700 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-[#c2410c]/30 cursor-pointer"
          >
            <option value="default">সাজানো: ডিফল্ট (প্রথমে ➔ শেষে)</option>
            {canSeePrices && <option value="code_serial">কোড: সিরিয়াল (১ ➔ ১০০)</option>}
            <option value="newest">সর্বশেষ আপলোড</option>
            <option value="popular">জনপ্রিয়</option>
            <option value="most_ordered">সর্বাধিক বিক্রি</option>
            {canSeePrices && <option value="price_low">দাম: কম → বেশি</option>}
            {canSeePrices && <option value="price_high">দাম: বেশি → কম</option>}
            {canSeePrices && <option value="profit">সর্বোচ্চ লাভ</option>}
          </select>

          <div className="flex items-center bg-white dark:bg-[#111113] p-0.5 rounded-[10px] border border-zinc-200 dark:border-zinc-800 shrink-0">
            <GlassButton
              type="button"
              onClick={() => setViewMode('compact')}
              className={`p-1.5 rounded-[8px] text-xs transition-colors cursor-pointer ${
                viewMode === 'compact'
                  ? 'bg-[#c2410c] text-white'
                  : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400'
              }`}
              title="৩ কলাম গ্রিড"
             material="tinted" tint={0.5}>
              <LayoutGrid className="w-3.5 h-3.5" strokeWidth={1.5} />
            </GlassButton>
            <GlassButton
              type="button"
              onClick={() => setViewMode('grid')}
              className={`p-1.5 rounded-[8px] text-xs transition-colors cursor-pointer ${
                viewMode === 'grid'
                  ? 'bg-[#c2410c] text-white'
                  : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400'
              }`}
              title="বিস্তারিত গ্রিড"
             material="tinted" tint={0.5}>
              <Grid className="w-3.5 h-3.5" strokeWidth={1.5} />
            </GlassButton>
          </div>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* 4. COLOR-SPECIFIC PRODUCT CARDS GRID (100% LIVE SERVER DATA)          */}
      {/* ===================================================================== */}
      {isLoading && paginatedProducts.length === 0 ? (
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl py-10 px-4">
          <TypewriterLoader variant="impala" label="প্রোডাক্ট তালিকা লোড হচ্ছে..." />
        </div>
      ) : paginatedProducts.length > 0 ? (
        <div className="relative space-y-2">
          {isLoading && (
            <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl py-3 px-4">
              <TypewriterLoader variant="impala" label={`পৃষ্ঠা ${toBengaliNumber(safePage)} লোড হচ্ছে...`} />
            </div>
          )}
          {viewMode === 'compact' ? (
            <div
              className={`grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2.5 sm:gap-3.5 items-start transition-opacity duration-200 ${
                isLoading ? 'opacity-50 pointer-events-none' : 'opacity-100'
              }`}
            >
              {paginatedProducts.map((prod, idx) => (
                <ProductListCard
                  key={prod.id}
                  prod={prod}
                  idx={idx}
                  mode="compact"
                  isFav={favoriteIds.includes(prod.id)}
                  isDashboard={isDashboard}
                  canSeePrices={canSeePrices}
                  onDownloadImage={handleDownloadImageClick}
                  onToggleFavorite={onToggleFavorite}
                  onLockedPriceClick={handleLockedPriceClick}
                />
              ))}
            </div>
          ) : (
            /* Detailed View Mode */
            <div
              className={`grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4 items-start transition-opacity duration-200 ${
                isLoading ? 'opacity-50 pointer-events-none' : 'opacity-100'
              }`}
            >
              {paginatedProducts.map((prod, idx) => (
                <ProductListCard
                  key={prod.id}
                  prod={prod}
                  idx={idx}
                  mode="grid"
                  isFav={favoriteIds.includes(prod.id)}
                  isDashboard={isDashboard}
                  canSeePrices={canSeePrices}
                  onDownloadImage={handleDownloadImageClick}
                  onToggleFavorite={onToggleFavorite}
                  onLockedPriceClick={handleLockedPriceClick}
                />
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="text-center py-14 px-4 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl">
          <div className="w-12 h-12 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[#c2410c] rounded-xl flex items-center justify-center mx-auto mb-3">
            <Package className="w-6 h-6" strokeWidth={1.5} />
          </div>
          <h4 className="text-base font-bold text-zinc-900 dark:text-white mb-1">
            কোনো প্রোডাক্ট পাওয়া যায়নি
          </h4>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-sm mx-auto mb-4">
            এই ক্যাটাগরিতে বর্তমানে কোনো প্রোডাক্ট পাওয়া যায়নি। অন্য ক্যাটাগরি বা সার্চ কীওয়ার্ড চেষ্টা করুন।
          </p>
          <GlassButton
            type="button"
            onClick={onBack}
            className="px-5 py-2 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-semibold cursor-pointer transition-colors"
           material="tinted" tint={0.5}>
            ← সকল ক্যাটাগরিতে ফিরে যান
          </GlassButton>
        </div>
      )}

      {/* 4.5. PAGINATION */}
      {totalPages > 1 && (
        <div className="flex flex-col items-center justify-center gap-2 py-2 sm:py-3">
          <div className="flex items-center justify-center gap-2">
            <GlassButton
              type="button"
              onClick={() => handlePageChange(safePage - 1)}
              disabled={safePage <= 1 || isLoading}
              className={`inline-flex items-center justify-center gap-1 min-w-[104px] sm:min-w-[116px] px-4 py-2 rounded-[10px] text-xs sm:text-sm font-semibold transition-colors select-none border ${
                safePage <= 1 || isLoading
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
              onClick={() => handlePageChange(safePage + 1)}
              disabled={safePage >= totalPages || isLoading}
              className={`inline-flex items-center justify-center gap-1 min-w-[104px] sm:min-w-[116px] px-4 py-2 rounded-[10px] text-xs sm:text-sm font-semibold transition-colors select-none ${
                safePage >= totalPages || isLoading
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
            পৃষ্ঠা {toBengaliNumber(safePage)} / {toBengaliNumber(totalPages)}
          </p>
        </div>
      )}

      {/* 5. BOTTOM FOOTER BAR */}
      <div className="rounded-xl py-2.5 px-4 flex items-center justify-center gap-2 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 text-center select-none">
        <Megaphone className="w-4 h-4 text-[#c2410c] shrink-0" strokeWidth={1.5} />
        <span className="text-xs sm:text-sm font-semibold text-zinc-700 dark:text-zinc-300">
          {isDashboard ? 'সেরা হোলসেল দামে মানসম্মত পণ্য' : 'সেরা মানের যাচাইকৃত পণ্য ক্যাটালগ'}
        </span>
      </div>

      {/* Quick Order Modal */}
      {selectedProductForOrder && (
        <QuickOrderModal
          product={selectedProductForOrder}
          isOpen={!!selectedProductForOrder}
          onClose={() => setSelectedProductForOrder(null)}
          onOrderSuccess={() => {}}
        />
      )}

      {/* Price Unlock Modal for Public Visitors */}
      <PriceUnlockModal
        product={unlockModalProduct}
        onClose={() => setUnlockModalProduct(null)}
      />
    </div>
  );
}

