import React, { useState, useRef, useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  Download,
  Star,
  Clock,
  Users,
  ChevronLeft,
  ChevronRight,
  Store,
  ShieldCheck,
  Package,
  BookOpen,
  Images,
  ArrowRight
} from 'lucide-react';
import { CatalogProduct, SubCategoryItem, toBengaliNumber } from '../../data/categoryCatalog';
import { getAllMergedCategories, loadCategoriesFromSupabase } from '../../lib/catalogHierarchyService';
import PostDetailsModal from './PostDetailsModal';
import FavoriteHeartCheckbox from '../ui/FavoriteHeartCheckbox';
import CubeLoader from '../ui/CubeLoader';
import {
  downloadHdProductImage,
  getCategoryMediaUrl,
  getPostImageUrl,
  handleHdImageError
} from '../../lib/imageOptimizer';
import {
  getDeliveryChargeSettings,
  INITIAL_DELIVERY_CHARGE_SETTINGS,
  type DeliveryChargeSettings
} from '../../lib/deliveryChargeService';
import {
  fetchCategoryProductCounts,
  fetchPublicProductByIdOrSlug,
} from '../../lib/productsService';
import { extractPostImages } from '../../lib/postGrouping';
import { slugMatchesSegment } from '../../lib/productScopeFilter';
import { GlassButton, GlassLayer } from '@/components/liquid-glass';

interface ProductFeedProps {
  products: CatalogProduct[];
  onAddToCart: (product: CatalogProduct) => void;
  onProductClick?: (product: CatalogProduct) => void;
  title?: string;
  initialTab?: 'main' | 'vendor';
  activeFeedMode?: 'new' | 'boosting';
  favoriteIds?: string[];
  onToggleFavorite?: (product: CatalogProduct) => void;
  isLoading?: boolean;
  hasMore?: boolean;
  isLoadingMore?: boolean;
  onLoadMore?: () => void;
  emptyTitle?: string;
  emptySubtitle?: string;
  onRefresh?: () => void;
}

export default function ProductFeed({
  products,
  onAddToCart: _onAddToCart,
  onProductClick,
  activeFeedMode = 'new',
  favoriteIds = [],
  onToggleFavorite,
  isLoading = false,
  hasMore = false,
  isLoadingMore = false,
  onLoadMore,
  emptyTitle,
  emptySubtitle,
  onRefresh
}: ProductFeedProps) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  // Category & Subcategory filters synced with URL ?cat= & ?sub=
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(() => searchParams.get('cat') || 'all');
  const [selectedSubcategoryId, setSelectedSubcategoryId] = useState<string>(() => searchParams.get('sub') || 'all');

  useEffect(() => {
    setSelectedCategoryId(searchParams.get('cat') || 'all');
    setSelectedSubcategoryId(searchParams.get('sub') || 'all');
  }, [searchParams]);

  const updateFeedFilterParams = (nextCat: string, nextSub: string) => {
    setSelectedCategoryId(nextCat);
    setSelectedSubcategoryId(nextSub);
    setSearchParams(
      prev => {
        const next = new URLSearchParams(prev);
        if (!nextCat || nextCat === 'all') next.delete('cat');
        else next.set('cat', nextCat);
        if (!nextSub || nextSub === 'all') next.delete('sub');
        else next.set('sub', nextSub);
        return next;
      },
      { replace: true }
    );
  };

  // Post Details modal
  const [selectedPostDetails, setSelectedPostDetails] = useState<CatalogProduct | null>(null);
  const [selectedImageIndex, setSelectedImageIndex] = useState<number | null>(null);
  const [hierarchyTick, setHierarchyTick] = useState(0);

  const openPostModal = (product: CatalogProduct, imageIndex: number | null = null) => {
    setSelectedImageIndex(imageIndex);
    setSelectedPostDetails(product);
  };

  useEffect(() => {
    if (!selectedPostDetails) return;
    const latestMatch = products.find((p) => p.id === selectedPostDetails.id);
    if (latestMatch && latestMatch !== selectedPostDetails) {
      setSelectedPostDetails(latestMatch);
    }
  }, [products, selectedPostDetails]);

  // Download feedback & delivery settings
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [deliverySettings, setDeliverySettings] = useState<DeliveryChargeSettings>(
    INITIAL_DELIVERY_CHARGE_SETTINGS
  );

  useEffect(() => {
    getDeliveryChargeSettings()
      .then(setDeliverySettings)
      .catch((err) => console.warn('Delivery charge fetch note:', err));
  }, []);

  // Scroll references for category & subcategory scrollbars
  const catScrollRef = useRef<HTMLDivElement>(null);
  const subcatScrollRef = useRef<HTMLDivElement>(null);

  // Load FULL catalog hierarchy & accurate product counts (stable across pagination)
  useEffect(() => {
    let active = true;
    loadCategoriesFromSupabase()
      .then(() => {
        if (active) setHierarchyTick((v) => v + 1);
      })
      .catch(() => {});
    fetchCategoryProductCounts()
      .then(() => {
        if (active) setHierarchyTick((v) => v + 1);
      })
      .catch(() => {});

    const onHierarchyUpdate = () => {
      if (active) setHierarchyTick((v) => v + 1);
    };
    const onProductsUpdate = () => {
      fetchCategoryProductCounts({ forceRefresh: true })
        .then(() => {
          if (active) setHierarchyTick((v) => v + 1);
        })
        .catch(() => {});
    };

    window.addEventListener('bexo_catalog_hierarchy_updated', onHierarchyUpdate);
    window.addEventListener('bexo_products_updated', onProductsUpdate);
    return () => {
      active = false;
      window.removeEventListener('bexo_catalog_hierarchy_updated', onHierarchyUpdate);
      window.removeEventListener('bexo_products_updated', onProductsUpdate);
    };
  }, []);

  // Full catalog hierarchy with accurate counts (never shrinks to only current page rows)
  const dynamicCategories = useMemo(
    () => getAllMergedCategories([], undefined, { hideEmpty: true }),
    [hierarchyTick]
  );

  const currentCategory = useMemo(
    () => dynamicCategories.find((c) => c.id === selectedCategoryId),
    [dynamicCategories, selectedCategoryId]
  );

  const availableSubcategories: SubCategoryItem[] = useMemo(() => {
    return selectedCategoryId === 'all'
      ? dynamicCategories.flatMap((c) => c.subcategories)
      : currentCategory?.subcategories || [];
  }, [selectedCategoryId, dynamicCategories, currentCategory]);

  // Strict filtering: subcategory MUST match exclusively and validate parent membership
  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      const pCatId = String(p.categoryId || (p as any).main_category_id || '').trim();
      const pCatName = String(p.categoryName || (p as any).main_category_name || '').trim();
      const pSubId = String(p.subcategoryId || (p as any).subcategory_id || '').trim();
      const pSubName = String(p.subcategoryName || (p as any).subcategory_name || '').trim();
      const pSlug = String((p as any).slug || '').trim();

      if (selectedSubcategoryId !== 'all') {
        const subPool =
          selectedCategoryId !== 'all'
            ? currentCategory?.subcategories || []
            : availableSubcategories;
        const matchedSubObj = subPool.find(
          (s) => s.id === selectedSubcategoryId || s.slug === selectedSubcategoryId
        );
        if (!matchedSubObj && subPool.length > 0) {
          return false;
        }
        const targetIds = new Set(
          [selectedSubcategoryId, matchedSubObj?.id, matchedSubObj?.slug]
            .map((v) => String(v || '').trim().toLowerCase())
            .filter(Boolean)
        );
        const matchById = Boolean(pSubId && targetIds.has(pSubId.toLowerCase()));
        const matchByRawCat = Boolean(
          (p as any).category_id && targetIds.has(String((p as any).category_id).trim().toLowerCase())
        );
        const matchBySlug = Array.from(targetIds).some((needle) => slugMatchesSegment(pSlug, needle));
        const matchByExactName = Boolean(
          matchedSubObj &&
            pSubName.toLowerCase() === matchedSubObj.name.toLowerCase().trim() &&
            (!selectedCategoryId || selectedCategoryId === 'all' || pCatId === selectedCategoryId)
        );
        return matchById || matchByRawCat || matchBySlug || matchByExactName;
      }

      if (selectedCategoryId !== 'all') {
        const mainLower = selectedCategoryId.toLowerCase();
        const matchCat =
          pCatId.toLowerCase() === mainLower ||
          (currentCategory &&
            (pCatName === currentCategory.nameBn || pCatName === currentCategory.name)) ||
          slugMatchesSegment(pSlug, mainLower);
        if (!matchCat) return false;
      }

      return true;
    });
  }, [products, selectedCategoryId, selectedSubcategoryId, currentCategory, availableSubcategories]);

  const scrollContainer = (
    ref: React.RefObject<HTMLDivElement | null>,
    direction: 'left' | 'right'
  ) => {
    if (ref.current) {
      const scrollAmount = direction === 'left' ? -260 : 260;
      ref.current.scrollBy({ left: scrollAmount, behavior: 'smooth' });
    }
  };

  const getAllProductImages = (p: CatalogProduct): string[] => {
    return extractPostImages(p)
      .map((raw) => getPostImageUrl(raw) || raw)
      .filter(Boolean);
  };

  const handleDownloadAllImages = async (p: CatalogProduct, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    let targetProduct = p;
    if (!Array.isArray(p.gallery) || p.gallery.length === 0) {
      setDownloadingId(p.id);
      try {
        const { product: fullDetail } = await fetchPublicProductByIdOrSlug(p.id);
        if (fullDetail) {
          targetProduct = {
            ...p,
            image_url: fullDetail.image_url || p.image_url,
            gallery: Array.isArray(fullDetail.gallery) ? fullDetail.gallery : p.gallery,
          };
        }
      } catch {
        // Fallback to primary image_url if detail hydration fails
      }
    }
    const imagesToDownload = getAllProductImages(targetProduct);
    if (imagesToDownload.length === 0) {
      setDownloadingId(null);
      return;
    }

    setDownloadingId(p.id);
    try {
      for (let i = 0; i < imagesToDownload.length; i++) {
        await downloadHdProductImage(imagesToDownload[i]);
        await new Promise((r) => setTimeout(r, 240));
      }
    } finally {
      setDownloadingId(null);
    }
  };

  const getRelativeTime = (dateStr?: string): string => {
    if (!dateStr) return 'Recently';
    try {
      const date = new Date(dateStr);
      if (Number.isNaN(date.getTime())) return 'Recently';
      const diffMs = Math.max(0, Date.now() - date.getTime());
      const mins = Math.floor(diffMs / (1000 * 60));
      if (mins < 60) return mins <= 1 ? 'Just now' : `${mins} mins ago`;
      const hours = Math.floor(mins / 60);
      if (hours < 24) return `${hours} hrs ago`;
      const days = Math.floor(hours / 24);
      return days === 1 ? '1 day ago' : `${days} days ago`;
    } catch {
      return 'Recently';
    }
  };

  return (
    <div className="w-full max-w-4xl mx-auto space-y-3 sm:space-y-4 pb-10">
      {/* ===================================================================== */}
      {/* 1. TOP DUAL FEED SWITCHER                                             */}
      {/* ===================================================================== */}
      <div className="grid grid-cols-2 rounded-xl overflow-hidden border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113] p-1 gap-1 mt-1">
        <GlassButton
          type="button"
          onClick={() => {
            if (activeFeedMode !== 'new') {
              navigate('/dashboard/products?filter=new');
            }
          }}
          className={`py-2.5 sm:py-3 px-3 rounded-[10px] flex items-center justify-center gap-2 text-xs sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap ${
            activeFeedMode === 'new'
              ? 'bg-[#104b98] text-white'
              : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
          }`}
         material="tinted" tint={0.5}>
          <span
            className={`w-5 h-5 rounded-md flex items-center justify-center font-bold text-xs shrink-0 ${
              activeFeedMode === 'new'
                ? 'bg-white text-[#104b98]'
                : 'bg-[#104b98]/10 text-[#104b98] dark:bg-sky-900/40 dark:text-sky-300'
            }`}
          >
            f
          </span>
          <span className="truncate">নতুন পোস্ট</span>
        </GlassButton>

        <GlassButton
          type="button"
          onClick={() => {
            if (activeFeedMode !== 'boosting') {
              navigate('/dashboard/products?filter=boosting');
            }
          }}
          className={`py-2.5 sm:py-3 px-3 rounded-[10px] flex items-center justify-center gap-2 text-xs sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap ${
            activeFeedMode === 'boosting'
              ? 'bg-[#c2410c] text-white'
              : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
          }`}
         material="tinted" tint={0.5}>
          <Store className="w-4 h-4 shrink-0" strokeWidth={1.5} />
          <span className="truncate">বুস্টিং পোস্ট</span>
        </GlassButton>
      </div>

      {/* ===================================================================== */}
      {/* 2. CATEGORY FILTER ROW                                                */}
      {/* ===================================================================== */}
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl px-2.5 py-2 sm:px-3 sm:py-2.5">
        <div className="flex items-center gap-1.5">
          <GlassButton
            type="button"
            onClick={() => scrollContainer(catScrollRef, 'left')}
            className="hidden sm:flex w-7 h-7 rounded-[8px] items-center justify-center text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
            aria-label="পূর্ববর্তী ক্যাটাগরি"
           size="sm" tint={0.5}>
            <ChevronLeft className="w-4 h-4" strokeWidth={1.5} />
          </GlassButton>

          <div
            ref={catScrollRef}
            className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar py-0.5 scroll-smooth flex-1"
          >
            <GlassButton
              type="button"
              onClick={() => updateFeedFilterParams('all', 'all')}
              className={`px-3.5 py-1.5 rounded-[8px] text-xs sm:text-[13px] font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
                selectedCategoryId === 'all'
                  ? 'bg-[#c2410c] border-[#c2410c] text-white'
                  : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-zinc-300 dark:hover:border-zinc-700'
              }`}
             material="tinted" tint={0.5}>
              সব
            </GlassButton>

            {dynamicCategories.map((cat) => {
              const isSelected = selectedCategoryId === cat.id;
              return (
                <GlassButton
                  key={cat.id}
                  type="button"
                  onClick={() => updateFeedFilterParams(cat.id, 'all')}
                  className={`px-3.5 py-1.5 rounded-[8px] text-xs sm:text-[13px] font-semibold whitespace-nowrap shrink-0 border cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-[#c2410c] border-[#c2410c] text-white'
                      : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-zinc-300 dark:hover:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                  }`}
                 material="tinted" tint={0.5}>
                  {cat.nameBn || cat.name}
                </GlassButton>
              );
            })}
          </div>

          <GlassButton
            type="button"
            onClick={() => scrollContainer(catScrollRef, 'right')}
            className="hidden sm:flex w-7 h-7 rounded-[8px] items-center justify-center text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
            aria-label="পরবর্তী ক্যাটাগরি"
           size="sm" tint={0.5}>
            <ChevronRight className="w-4 h-4" strokeWidth={1.5} />
          </GlassButton>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* 3. SUBCATEGORIES VISUAL THUMBNAIL STRIP                               */}
      {/* ===================================================================== */}
      {availableSubcategories.length > 0 && (
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-2 sm:p-2.5">
          <div className="flex items-stretch gap-2">
            {/* 'সব' Subcategory Button */}
            <GlassButton
              type="button"
              onClick={() => updateFeedFilterParams(selectedCategoryId, 'all')}
              className={`w-12 sm:w-14 rounded-[10px] text-xs sm:text-[13px] font-bold shrink-0 flex items-center justify-center cursor-pointer transition-colors border ${
                selectedSubcategoryId === 'all'
                  ? 'bg-[#c2410c] border-[#c2410c] text-white'
                  : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-zinc-300 dark:hover:border-zinc-700'
              }`}
             material="tinted" tint={0.5}>
              সব
            </GlassButton>

            <div
              ref={subcatScrollRef}
              className="flex items-stretch gap-2 overflow-x-auto no-scrollbar scroll-smooth flex-1 py-0.5"
            >
              {availableSubcategories.map((sub, idx) => (
                <SubCategoryTabItem
                  key={`${sub.categoryId || ''}-${sub.id}-${idx}`}
                  sub={sub}
                  isSelected={selectedSubcategoryId === sub.id}
                  onSelect={() => updateFeedFilterParams(selectedCategoryId, sub.id)}
                />
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* 4. POST FEED CARDS (3x2 = 6 IMAGES + 6TH IMAGE FOLDER OVERLAY)        */}
      {/* ===================================================================== */}
      <div className="space-y-4 sm:space-y-5">
        {isLoading ? (
          <CubeLoader />
        ) : filteredProducts.length === 0 ? (
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-8 sm:p-12 text-center">
            <div className="w-12 h-12 rounded-xl bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 flex items-center justify-center mx-auto mb-3.5 border border-zinc-200 dark:border-zinc-800">
              <Package className="w-6 h-6" strokeWidth={1.5} />
            </div>
            <h3 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-zinc-50">
              {emptyTitle || 'এই ক্যাটাগরিতে কোনো পোস্ট পাওয়া যায়নি'}
            </h3>
            <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-1.5 max-w-md mx-auto leading-relaxed">
              {emptySubtitle ||
                'অন্য কোনো ক্যাটাগরি বা সাব-ক্যাটাগরি নির্বাচন করে দেখুন অথবা সকল প্রোডাক্ট ক্যাটালগ ব্রাউজ করুন।'}
            </p>
            <div className="mt-5 flex items-center justify-center gap-2.5 flex-wrap">
              {(selectedCategoryId !== 'all' || selectedSubcategoryId !== 'all') && (
                <GlassButton
                  type="button"
                  onClick={() => updateFeedFilterParams('all', 'all')}
                  className="px-4 py-2 bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs sm:text-sm font-semibold rounded-[10px] transition-colors cursor-pointer"
                 material="tinted" tint={0.5}>
                  সব পোস্ট দেখুন
                </GlassButton>
              )}
              <GlassButton
                type="button"
                onClick={() => navigate('/dashboard/products')}
                className="px-4 py-2 bg-zinc-900 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-900 text-xs sm:text-sm font-semibold rounded-[10px] transition-colors cursor-pointer inline-flex items-center gap-1.5"
               material="tinted" tint={0.5}>
                <span>সকল প্রোডাক্টস</span>
                <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
              </GlassButton>
              {onRefresh && (
                <GlassButton
                  type="button"
                  onClick={onRefresh}
                  className="px-4 py-2 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 text-xs sm:text-sm font-semibold rounded-[10px] transition-colors cursor-pointer"
                 material="tinted" tint={0.5}>
                  রিফ্রেশ করুন
                </GlassButton>
              )}
            </div>
          </div>
        ) : (
          filteredProducts.map((product) => {
            const allImages = getAllProductImages(product);
            // Strictly max 6 visible tiles in 3x2 grid; extra photos fold into the 6th tile
            const displayImages = allImages.slice(0, 6);
            const extraCount = allImages.length > 6 ? allImages.length - 6 : 0;
            const rawRating = Number(product.rating);
            const ratingValue = !Number.isNaN(rawRating) && rawRating > 0
              ? Math.min(5, Math.max(1, Math.round(rawRating)))
              : 5;
            const validColors = (Array.isArray(product.colors) ? product.colors : [])
              .map((c) => String(c || '').trim())
              .filter((c) => Boolean(c) && c.toLowerCase() !== 'default');
            const isFav = favoriteIds.includes(product.id);

            const gridColsClass =
              displayImages.length === 1
                ? 'grid-cols-1'
                : displayImages.length === 2
                ? 'grid-cols-2'
                : 'grid-cols-3';

            return (
              <article
                data-glass-host=""
                key={product.post_key || product.id}
                onClick={() => {
                  if (onProductClick) {
                    onProductClick(product);
                  } else {
                    openPostModal(product, null);
                  }
                }}
                className="reveal bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 rounded-2xl overflow-hidden transition-colors cursor-pointer"
              >
                <GlassLayer tint={0.5} swell={false} />
                {/* Post Header */}
                <div className="p-3.5 sm:p-5 pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      {/* Circular White & Royal Blue BexoBd Logo */}
                      <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-white dark:bg-zinc-900 border border-[#104b98] dark:border-sky-500 flex items-center justify-center shrink-0">
                        <span className="font-bold italic text-[10.5px] sm:text-[11.5px] tracking-tighter leading-none select-none">
                          <span className="text-[#e51b23]">Bexo</span>
                          <span className="text-[#104b98] dark:text-sky-400">Bd</span>
                        </span>
                      </div>

                      {/* Brand Name & Timestamp */}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <h3 className="text-sm sm:text-[15px] font-bold text-zinc-900 dark:text-zinc-50 truncate">
                            বেক্সো বিডি রিসেলার-প্লেস
                          </h3>
                          <CheckCircle2 className="w-4 h-4 text-[#104b98] dark:text-sky-400 shrink-0" strokeWidth={1.75} />
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 font-medium">
                          <Clock className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                          <span>{getRelativeTime(product.created_at)}</span>
                          <Users className="w-3.5 h-3.5 ml-0.5 shrink-0" strokeWidth={1.5} />
                          {product.code && (
                            <span className="ml-1 font-mono text-[10.5px] text-zinc-400 dark:text-zinc-500">
                              #{product.code}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Quick Favorite Heart Checkbox */}
                    {onToggleFavorite && (
                      <div
                        className={`w-10 h-10 rounded-[10px] border flex items-center justify-center transition-colors shrink-0 ${
                          isFav
                            ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/60'
                            : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 hover:border-rose-300'
                        }`}
                      >
                        <FavoriteHeartCheckbox
                          checked={isFav}
                          size="sm"
                          onToggle={() => onToggleFavorite(product)}
                        />
                      </div>
                    )}
                  </div>

                  {/* 3-Box Meta Bar: [প্রাইস ৳...] | [ভেরিফাইড] | [★★★★☆] */}
                  <div className="grid grid-cols-3 gap-2 my-3.5">
                    <div className="py-2 px-2 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center text-xs sm:text-[13px] font-bold text-[#c2410c] dark:text-orange-400 tabular-nums">
                      <span>প্রাইস: ৳{toBengaliNumber(product.reseller_price)}</span>
                    </div>

                    <div className="py-2 px-2 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center gap-1 text-xs sm:text-[13px] font-semibold text-emerald-700 dark:text-emerald-400">
                      <ShieldCheck className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" strokeWidth={1.5} />
                      <span>ভেরিফাইড</span>
                    </div>

                    <div className="py-2 px-2 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center gap-0.5">
                      {[1, 2, 3, 4, 5].map((starIdx) => (
                        <Star
                          key={starIdx}
                          className={`w-3.5 h-3.5 sm:w-4 sm:h-4 fill-current ${
                            starIdx <= ratingValue
                              ? 'text-amber-500'
                              : 'text-zinc-300 dark:text-zinc-700'
                          }`}
                        />
                      ))}
                    </div>
                  </div>

                  {/* Product Title Only (Single First Line) */}
                  <h4 className="text-[15px] sm:text-base font-bold text-zinc-900 dark:text-zinc-50 leading-snug mb-2 line-clamp-1 truncate hover:text-[#c2410c] dark:hover:text-orange-400 transition-colors">
                    {product.name}
                  </h4>

                  {/* Available Colors Preview */}
                  {validColors.length > 0 && (
                    <div className="flex items-center flex-wrap gap-1.5 mb-2.5 text-[11px]">
                      <span className="font-semibold text-zinc-500 dark:text-zinc-400">কালার:</span>
                      {validColors.slice(0, 6).map((clr) => (
                        <span
                          key={clr}
                          className="px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 font-medium"
                        >
                          {clr}
                        </span>
                      ))}
                      {validColors.length > 6 && (
                        <span className="text-zinc-500 dark:text-zinc-400 font-medium tabular-nums">
                          +{toBengaliNumber(validColors.length - 6)}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Action Chips Row: [READ MORE] & [IMAGE] */}
                  <div className="flex items-center flex-wrap gap-2">
                    <GlassButton
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openPostModal(product, null);
                      }}
                      className="px-3 py-1.5 bg-[#104b98] hover:bg-[#0d3e7e] text-white rounded-[8px] text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                     material="tinted" tint={0.5}>
                      <BookOpen className="w-3.5 h-3.5" strokeWidth={1.5} />
                      <span>READ MORE</span>
                    </GlassButton>

                    <GlassButton
                      type="button"
                      onClick={(e) => handleDownloadAllImages(product, e)}
                      disabled={downloadingId === product.id || allImages.length === 0}
                      className="px-3 py-1.5 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-800 rounded-[8px] text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                     material="tinted" tint={0.5}>
                      <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
                      <span>{downloadingId === product.id ? 'DOWNLOADING...' : 'IMAGE'}</span>
                    </GlassButton>

                    {extraCount > 0 && (
                      <GlassButton
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openPostModal(product, null);
                        }}
                        className="ml-auto px-2.5 py-1.5 bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-800 rounded-[8px] text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer tabular-nums"
                       material="tinted" tint={0.5}>
                        <Images className="w-3.5 h-3.5" strokeWidth={1.5} />
                        <span>মোট {toBengaliNumber(allImages.length)}টি ছবি</span>
                      </GlassButton>
                    )}
                  </div>
                </div>

                {/* 3x2 = 6-IMAGE GRID (6th image becomes +N folder if > 6 images) */}
                {displayImages.length > 0 && (
                  <div className="px-3.5 sm:px-5 pb-4">
                    <div className={`grid ${gridColsClass} gap-1.5 sm:gap-2`}>
                      {displayImages.map((imgUrl, idx) => {
                        const isFolderTile = idx === 5 && extraCount > 0;
                        const isSingle = displayImages.length === 1;
                        return (
                          <div
                            key={idx}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (onProductClick) {
                                onProductClick(product);
                              } else {
                                openPostModal(product, idx);
                              }
                            }}
                            className={`relative ${
                              isSingle ? 'w-full' : 'aspect-square flex items-center justify-center'
                            } rounded-xl overflow-hidden bg-zinc-50 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 group/img cursor-pointer`}
                          >
                            <img
                              src={getPostImageUrl(imgUrl) || imgUrl}
                              alt={`${product.name} - view ${idx + 1}`}
                              referrerPolicy="no-referrer"
                              className={`${
                                isSingle
                                  ? 'w-full h-auto max-h-[520px] object-contain block'
                                  : 'w-full h-full object-contain'
                              } ${isFolderTile ? 'brightness-75' : ''}`}
                              loading="lazy"
                              decoding="async"
                              onError={handleHdImageError}
                            />

                            {/* 6th Image Folder Overlay (+N) when more than 6 photos exist */}
                            {isFolderTile && (
                              <div className="absolute inset-0 bg-zinc-950/65 flex flex-col items-center justify-center text-white select-none group-hover/img:bg-zinc-950/75 transition-colors">
                                <span className="text-2xl sm:text-3xl font-bold tracking-tight leading-none tabular-nums">
                                  +{toBengaliNumber(extraCount)}
                                </span>
                                <span className="text-[10px] sm:text-xs font-semibold text-zinc-200 mt-1">
                                  আরও ছবি
                                </span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </article>
            );
          })
        )}

        {hasMore && onLoadMore && !isLoading && (
          <div className="flex justify-center pt-2">
            <GlassButton
              type="button"
              onClick={onLoadMore}
              disabled={isLoadingMore}
              className="px-6 py-2.5 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold text-xs sm:text-sm transition-colors cursor-pointer disabled:opacity-60"
             material="tinted" tint={0.5}>
              {isLoadingMore ? 'লোড হচ্ছে...' : 'আরও পোস্ট দেখুন'}
            </GlassButton>
          </div>
        )}
      </div>

      {/* Post Details Modal */}
      {selectedPostDetails && (
        <PostDetailsModal
          product={selectedPostDetails}
          initialImageIndex={selectedImageIndex}
          onClose={() => {
            setSelectedPostDetails(null);
            setSelectedImageIndex(null);
          }}
          isFavorite={favoriteIds.includes(selectedPostDetails.id)}
          onToggleFavorite={onToggleFavorite}
          deliverySettings={deliverySettings}
        />
      )}
    </div>
  );
}

function SubCategoryTabItem({
  sub,
  isSelected,
  onSelect
}: {
  sub: SubCategoryItem;
  isSelected: boolean;
  onSelect: () => void;
}) {
  const [imgError, setImgError] = useState(false);

  return (
    <GlassButton
      type="button"
      onClick={onSelect}
      className={`w-20 sm:w-24 p-1.5 flex flex-col items-center justify-between shrink-0 rounded-[10px] border transition-colors cursor-pointer group ${
        isSelected
          ? 'border-[#c2410c] bg-orange-50/40 dark:bg-orange-950/20'
          : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113] hover:border-zinc-300 dark:hover:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-900'
      }`}
     material="tinted" tint={0.5}>
      <div className="w-full h-14 sm:h-16 rounded-lg overflow-hidden flex items-center justify-center bg-zinc-50 dark:bg-zinc-900 border border-zinc-100 dark:border-zinc-800 relative p-1">
        {sub.image && !imgError ? (
          <img
            src={getCategoryMediaUrl(sub.image)}
            alt={sub.name}
            width="64"
            height="64"
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className="w-full h-full object-contain"
            onError={() => setImgError(true)}
          />
        ) : (
          <Package
            className={`w-5 h-5 ${
              isSelected ? 'text-[#c2410c]' : 'text-zinc-400 dark:text-zinc-500'
            }`}
            strokeWidth={1.5}
          />
        )}
      </div>
      <span
        className={`text-[10.5px] sm:text-[11px] font-semibold leading-tight text-center line-clamp-1 truncate w-full mt-1.5 ${
          isSelected
            ? 'text-[#c2410c] dark:text-orange-400'
            : 'text-zinc-700 dark:text-zinc-300'
        }`}
      >
        {sub.name}
      </span>
    </GlassButton>
  );
}
