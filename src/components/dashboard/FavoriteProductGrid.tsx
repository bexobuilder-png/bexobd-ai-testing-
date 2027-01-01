import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Heart,
  Package,
  Loader2,
  Download,
  ShoppingCart,
  Info,
  Search,
  Check,
  ChevronsLeft,
  ChevronsRight,
} from 'lucide-react';
import { CatalogProduct, toBengaliNumber } from '../../data/categoryCatalog';
import { getThumbnailProductImageUrl, handleHdImageError } from '../../lib/imageOptimizer';
import { buildProductPath } from '../../lib/productSlug';
import { filterAndRankProducts } from '../../lib/smartSearch';
import FavoriteHeartCheckbox from '../ui/FavoriteHeartCheckbox';
import NeonSearchBar from '../ui/NeonSearchBar';
import { getRevealStaggerDelay } from '../ui/ScrollRevealObserver';
import { GlassButton } from '@/components/liquid-glass';
import { GlassLayer } from '@/components/liquid-glass';

interface FavoriteProductGridProps {
  products: CatalogProduct[];
  favoriteIds: string[];
  isLoading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onToggleFavorite: (product: CatalogProduct) => void;
  onDownloadImage: (product: CatalogProduct) => void;
  onAddToCart: (product: CatalogProduct) => void;
}

const ITEMS_PER_PAGE = 12;

export default function FavoriteProductGrid({
  products,
  favoriteIds,
  isLoading = false,
  error = null,
  onRetry,
  onToggleFavorite,
  onDownloadImage,
  onAddToCart,
}: FavoriteProductGridProps) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialQuery = searchParams.get('q') || '';
  const initialPage = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);

  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [currentPage, setCurrentPage] = useState(initialPage);
  const [justAddedId, setJustAddedId] = useState<string | null>(null);
  const lastSyncedQueryRef = useRef(initialQuery);
  const prevSearchRef = useRef(initialQuery);

  const filteredProducts = useMemo(() => {
    if (!searchQuery.trim()) return products;
    return filterAndRankProducts(products, searchQuery).products;
  }, [products, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / ITEMS_PER_PAGE));

  useEffect(() => {
    const urlQ = searchParams.get('q') || '';
    const urlP = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    if (urlQ !== lastSyncedQueryRef.current) {
      lastSyncedQueryRef.current = urlQ;
      prevSearchRef.current = urlQ;
      setSearchQuery(urlQ);
    }
    setCurrentPage(urlP);
  }, [searchParams]);

  useEffect(() => {
    if (prevSearchRef.current === searchQuery) return;
    prevSearchRef.current = searchQuery;
    setCurrentPage(1);
    lastSyncedQueryRef.current = searchQuery;
    setSearchParams(
      prev => {
        const next = new URLSearchParams(prev);
        if (searchQuery.trim()) next.set('q', searchQuery);
        else next.delete('q');
        next.delete('page');
        return next;
      },
      { replace: true }
    );
  }, [searchQuery, setSearchParams]);

  useEffect(() => {
    if (!isLoading && products.length > 0 && currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages, isLoading, products.length]);

  const paginatedProducts = useMemo(() => {
    const startIdx = (currentPage - 1) * ITEMS_PER_PAGE;
    return filteredProducts.slice(startIdx, startIdx + ITEMS_PER_PAGE);
  }, [filteredProducts, currentPage]);

  const handleQuickAddToCart = (
    e: React.MouseEvent<HTMLElement>,
    product: CatalogProduct,
    isStockOut: boolean
  ) => {
    e.preventDefault();
    e.stopPropagation();

    if (isStockOut) {
      navigate(buildProductPath(product, true));
      return;
    }

    onAddToCart(product);
    setJustAddedId(product.id);
    setTimeout(() => {
      setJustAddedId((prev) => (prev === product.id ? null : prev));
    }, 1200);
  };

  const handlePageChange = (nextPage: number) => {
    if (nextPage < 1 || nextPage > totalPages) return;
    setCurrentPage(nextPage);
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      if (nextPage <= 1) next.delete('page');
      else next.set('page', String(nextPage));
      return next;
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* 1. Top Header Banner */}
      <section className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113] px-4 py-4 sm:px-6 sm:py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5" data-glass-host="">
        <GlassLayer tint={0.5} swell={false} />
        <div className="flex items-center gap-3.5 sm:gap-4 min-w-0">
          <div className="w-12 h-12 rounded-xl bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-900/50 flex items-center justify-center shrink-0">
            <Heart className="w-6 h-6 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
          </div>

          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold text-zinc-900 dark:text-zinc-100 tracking-tight">
              My Favorite Products
            </h1>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-0.5">
              <span className="font-medium">আপনার পছন্দের প্রোডাক্টগুলো এখানে দেখুন</span>
              {products.length > 0 && (
                <>
                  <span aria-hidden="true" className="text-zinc-400">·</span>
                  <span className="font-semibold text-[#c2410c] dark:text-orange-400 tabular-nums">
                    মোট {toBengaliNumber(products.length)}টি প্রোডাক্ট
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Search Bar when user has favorite products */}
        {products.length > 0 && (
          <div className="w-full sm:w-80 md:w-96 shrink-0">
            <NeonSearchBar
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="ক্যাটাগরি বা পণ্য খুঁজুন..."
              ariaLabel="ফেভারিট প্রোডাক্ট খুঁজুন"
            />
          </div>
        )}
      </section>

      {/* 2. Loading Skeleton / Empty State / Product Grid */}
      {isLoading ? (
        <div className="space-y-4">
          <div className="flex items-center justify-center py-4 gap-2.5 text-zinc-600 dark:text-zinc-300">
            <Loader2 className="w-5 h-5 animate-spin text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
            <span className="text-xs sm:text-sm font-semibold">
              ডাটাবেজ থেকে পছন্দের প্রোডাক্ট লোড হচ্ছে...
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2.5 sm:gap-4">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={`fav-skel-${idx}`}
                className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-2.5 space-y-2.5"
              >
                <div className="w-full aspect-square bg-zinc-100 dark:bg-zinc-800 rounded-xl" />
                <div className="h-3.5 bg-zinc-100 dark:bg-zinc-800 rounded w-4/5" />
                <div className="h-4 bg-zinc-100 dark:bg-zinc-800 rounded w-16" />
                <div className="flex items-center gap-1.5 pt-1">
                  <div className="w-9 h-9 bg-zinc-100 dark:bg-zinc-800 rounded-[10px] shrink-0" />
                  <div className="flex-1 h-9 bg-zinc-100 dark:bg-zinc-800 rounded-[10px]" />
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : products.length === 0 && error ? (
        <div className="bg-white dark:bg-[#111113] rounded-2xl p-8 sm:p-14 text-center border border-zinc-200 dark:border-zinc-800">
          <div className="w-14 h-14 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 flex items-center justify-center mx-auto mb-4">
            <Info className="w-7 h-7 text-red-600 dark:text-red-400" strokeWidth={1.5} />
          </div>
          <h2 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-zinc-100">
            ফেভারিট তালিকা লোড করা যায়নি
          </h2>
          <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-1.5 max-w-md mx-auto leading-relaxed">
            {error}
          </p>
          {onRetry && (
            <GlassButton
              type="button"
              onClick={onRetry}
              className="mt-5 min-h-[42px] px-6 py-2.5 bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs sm:text-sm font-semibold rounded-[10px] transition-colors cursor-pointer"
             material="tinted" tint={0.5}>
              আবার চেষ্টা করুন
            </GlassButton>
          )}
        </div>
      ) : products.length === 0 ? (
        <div className="bg-white dark:bg-[#111113] rounded-2xl p-8 sm:p-14 text-center border border-zinc-200 dark:border-zinc-800">
          <div className="w-14 h-14 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center mx-auto mb-4">
            <Heart className="w-7 h-7 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
          </div>
          <h2 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-zinc-100">
            কোনো ফেভারিট প্রোডাক্ট নেই
          </h2>
          <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-1.5 max-w-md mx-auto leading-relaxed">
            আপনি এখনো কোনো প্রোডাক্ট ফেভারিট লিস্টে যুক্ত করেননি। যেকোনো প্রোডাক্টের হার্ট (♥) আইকনে চাপ দিলে সেটি সাথে সাথে এখানে সংরক্ষিত হয়ে যাবে।
          </p>
          <GlassButton
            type="button"
            onClick={() => navigate('/dashboard/products')}
            className="mt-5 min-h-[42px] px-6 py-2.5 bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs sm:text-sm font-semibold rounded-[10px] transition-colors cursor-pointer"
           material="tinted" tint={0.5}>
            সকল প্রোডাক্ট দেখুন
          </GlassButton>
        </div>
      ) : filteredProducts.length === 0 ? (
        <div className="bg-white dark:bg-[#111113] rounded-2xl p-8 sm:p-12 text-center border border-zinc-200 dark:border-zinc-800 space-y-3">
          <Search className="w-10 h-10 text-zinc-300 dark:text-zinc-600 mx-auto" strokeWidth={1.5} />
          <div>
            <h3 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100">
              No products match — &quot;{searchQuery}&quot; নামে কোনো প্রোডাক্ট পাওয়া যায়নি
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              অনুগ্রহ করে সঠিক প্রোডাক্টের নাম, ক্যাটাগরি বা কোড লিখে আবার খুঁজুন।
            </p>
          </div>
          <GlassButton
            type="button"
            onClick={() => setSearchQuery('')}
            className="min-h-[40px] px-5 py-2 rounded-[10px] border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200 font-semibold text-xs cursor-pointer hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
           material="tinted" tint={0.5}>
            সব ফেভারিট দেখান
          </GlassButton>
        </div>
      ) : (
        <>
          {/* Favorite Products Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2.5 sm:gap-4 items-start">
            {paginatedProducts.map((product, idx) => {
              const isFavorite = favoriteIds.includes(product.id);
              const resellerPrice = Number(product.reseller_price || 0);
              const hasValidResellerPrice = resellerPrice > 0;
              const thumbImageUrl = getThumbnailProductImageUrl(product.image_url, 500);
              const stockQty =
                (product as any).stock_quantity !== undefined
                  ? Number((product as any).stock_quantity)
                  : product.stock_count !== undefined
                  ? Number(product.stock_count)
                  : 100;
              const isStockOut = product.stock_status === 'out_of_stock' || stockQty <= 0;
              const orderPagePath = buildProductPath(product, true);
              const isJustAdded = justAddedId === product.id;

              return (
                <article
                  key={product.id}
                  style={getRevealStaggerDelay(idx, 6)}
                  className="reveal bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-2 flex flex-col justify-between transition-colors group"
                 data-glass-host="">
                  <GlassLayer tint={0.5} swell={false} />
                  <div>
                    {/* Product Image + Floating Top-Right Red Heart Button */}
                    <div className="relative w-full rounded-xl bg-zinc-50 dark:bg-zinc-900 overflow-hidden mb-2 border border-zinc-100 dark:border-zinc-800">
                      <Link
                        to={orderPagePath}
                        className="block w-full cursor-pointer"
                      >
                        {thumbImageUrl ? (
                          <img
                            src={thumbImageUrl}
                            alt={product.name}
                            className="w-full h-auto block rounded-xl"
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            onError={handleHdImageError}
                          />
                        ) : (
                          <div className="w-full aspect-square flex items-center justify-center bg-zinc-100 dark:bg-zinc-900 text-zinc-400">
                            <Package className="w-8 h-8" strokeWidth={1.5} />
                          </div>
                        )}
                      </Link>

                      {isStockOut && (
                        <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-zinc-900/85 text-white text-[10px] font-semibold pointer-events-none">
                          স্টকআউট
                        </span>
                      )}

                      <div className="absolute top-1.5 right-1.5 rounded-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center z-10">
                        <FavoriteHeartCheckbox
                          checked={isFavorite}
                          size="sm"
                          onToggle={() => onToggleFavorite(product)}
                        />
                      </div>
                    </div>

                    {/* Product Title & Price */}
                    <Link
                      to={orderPagePath}
                      className="block px-0.5 mb-2.5 space-y-0.5 cursor-pointer"
                    >
                      <h3
                        className="text-xs sm:text-[13px] font-semibold text-zinc-900 dark:text-zinc-100 truncate group-hover:text-[#c2410c] dark:group-hover:text-orange-400 transition-colors leading-snug"
                        title={product.name}
                      >
                        {product.name}
                      </h3>
                      <p
                        className={
                          hasValidResellerPrice
                            ? 'text-sm sm:text-[15px] font-bold text-[#c2410c] dark:text-orange-400 tabular-nums'
                            : 'text-sm sm:text-[15px] font-semibold text-zinc-400 dark:text-zinc-500 tabular-nums'
                        }
                      >
                        {hasValidResellerPrice ? `৳${toBengaliNumber(resellerPrice)}` : '—'}
                      </p>
                    </Link>
                  </div>

                  {/* Bottom Action Row */}
                  <div className="flex items-center gap-1.5 pt-0.5">
                    <GlassButton
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onDownloadImage(product);
                      }}
                      title="এইচডি ছবি ডাউনলোড করুন"
                      aria-label="ছবি ডাউনলোড করুন"
                      className="w-9 min-w-[36px] min-h-[38px] rounded-[10px] bg-gradient-to-b from-[#1d63c4] via-[#104b98] to-[#0b3a75] hover:from-[#2270db] hover:to-[#092f61] border border-[#0b3a75] shadow-[0_2px_0_rgba(11,58,117,0.65),0_3px_8px_rgba(16,75,152,0.22)] active:translate-y-[1px] text-white flex items-center justify-center shrink-0 transition-all cursor-pointer touch-manipulation"
                     material="tinted" tint={0.5}>
                      <Download className="w-4 h-4 shrink-0 text-white" strokeWidth={2} />
                    </GlassButton>

                    <GlassButton
                      type="button"
                      onClick={(e) => handleQuickAddToCart(e, product, isStockOut)}
                      className={`flex-1 min-h-[38px] px-2 py-2 rounded-[10px] font-semibold text-[11px] sm:text-xs flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap truncate ${
                        isJustAdded
                          ? 'bg-emerald-600 text-white'
                          : isStockOut
                          ? 'bg-zinc-700 hover:bg-zinc-800 text-white'
                          : 'bg-[#c2410c] hover:bg-[#9a3412] text-white'
                      }`}
                     material="tinted" tint={0.5}>
                      {isJustAdded ? (
                        <>
                          <Check className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                          <span className="truncate">যোগ হয়েছে</span>
                        </>
                      ) : isStockOut ? (
                        <span className="truncate">বিস্তারিত দেখুন</span>
                      ) : (
                        <>
                          <ShoppingCart className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                          <span className="truncate">কার্টে যোগ করুন</span>
                        </>
                      )}
                    </GlassButton>
                  </div>
                </article>
              );
            })}
          </div>

          {/* 3. Centered Pagination Card Box */}
          <div className="bg-white dark:bg-[#111113] rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4 sm:p-5 flex flex-col items-center justify-center gap-2.5">
            <div className="flex items-center justify-center gap-3">
              <GlassButton
                type="button"
                onClick={() => handlePageChange(currentPage - 1)}
                disabled={currentPage <= 1}
                className="min-h-[40px] min-w-[104px] px-4 py-2 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] disabled:bg-zinc-100 disabled:text-zinc-400 dark:disabled:bg-zinc-900 dark:disabled:text-zinc-600 text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
               material="tinted" tint={0.5}>
                <ChevronsLeft className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                <span>Prev</span>
              </GlassButton>

              <GlassButton
                type="button"
                onClick={() => handlePageChange(currentPage + 1)}
                disabled={currentPage >= totalPages}
                className="min-h-[40px] min-w-[104px] px-4 py-2 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] disabled:bg-zinc-100 disabled:text-zinc-400 dark:disabled:bg-zinc-900 dark:disabled:text-zinc-600 text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
               material="tinted" tint={0.5}>
                <span>Next</span>
                <ChevronsRight className="w-4 h-4 shrink-0" strokeWidth={1.5} />
              </GlassButton>
            </div>

            <p className="text-xs sm:text-sm font-bold text-zinc-800 dark:text-zinc-200 tabular-nums">
              Page {currentPage} of {totalPages}
            </p>
          </div>
        </>
      )}

      {/* 4. Bottom Info Banner Card */}
      <div className="reveal rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-4 py-3.5 sm:px-6 sm:py-4">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-[10px] bg-[#c2410c] text-white flex items-center justify-center shrink-0">
            <Info className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <div className="min-w-0">
            <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100 leading-snug">
              পছন্দের প্রোডাক্টগুলো সেভ করে রাখুন
            </h4>
            <p className="text-[11px] sm:text-xs text-zinc-600 dark:text-zinc-400 mt-0.5 leading-relaxed">
              পরে সহজেই দেখতে ও দ্রুত অর্ডার করতে পারবেন
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
