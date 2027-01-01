import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { 
  Loader2, 
  PackageOpen, 
  RefreshCw,
  ChevronRight
} from 'lucide-react';
import { fetchTopSellingProducts, AdminProductItem, DEFAULT_PRODUCTS_PAGE_SIZE } from '../../lib/productsService';
import { toBengaliNumber } from '../../data/categoryCatalog';
import { getThumbnailProductImageUrl, handleHdImageError } from '../../lib/imageOptimizer';
import { buildProductPath } from '../../lib/productSlug';
import { GlassButton } from '@/components/liquid-glass';

interface TopSellingProductsFeedProps {
  onAddToCart?: (product: any) => void;
}

export default function TopSellingProductsFeed({ onAddToCart }: TopSellingProductsFeedProps) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialPagesRef = useRef<number>(
    Math.min(10, Math.max(1, parseInt(searchParams.get('pages') || '1', 10) || 1))
  );
  const [products, setProducts] = useState<AdminProductItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [page, setPage] = useState(initialPagesRef.current);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nextCursorRef = useRef<string | null>(null);

  const loadTopSellingProducts = async (nextPage = 1, append = false, restorePagesCount = 1) => {
    if (append) setLoadingMore(true);
    else setLoading(true);
    setError(null);
    const safeRestoreCount = Math.min(10, Math.max(1, restorePagesCount));
    const effectiveSize = append
      ? DEFAULT_PRODUCTS_PAGE_SIZE
      : DEFAULT_PRODUCTS_PAGE_SIZE * safeRestoreCount;
    try {
      const { products: data, hasMore: more, nextCursor, error: err } = await fetchTopSellingProducts(
        append ? nextPage : 1,
        effectiveSize,
        append ? nextCursorRef.current : null
      );
      if (err) {
        setError(err);
      } else {
        nextCursorRef.current = nextCursor ?? null;
        setProducts((prev) => (append ? [...prev, ...(data || [])] : (data || [])));
        setPage(append ? nextPage : safeRestoreCount);
        setHasMore(Boolean(more));
      }
    } catch (e: any) {
      console.error('Failed to load top selling products:', e);
      setError('টপ সেলিং প্রোডাক্ট লোড করতে সমস্যা হয়েছে।');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    loadTopSellingProducts(1, false, initialPagesRef.current);

    const handleProductsUpdated = () => {
      loadTopSellingProducts(1, false, initialPagesRef.current);
    };
    window.addEventListener('bexo_products_updated', handleProductsUpdated);
    return () => {
      window.removeEventListener('bexo_products_updated', handleProductsUpdated);
    };
  }, []);

  const handleViewProduct = (product: { id: string; name: string }) => {
    navigate(buildProductPath(product, true));
  };

  return (
    <div className="w-full max-w-5xl mx-auto space-y-4 pb-12">
      
      {/* Top Banner Card */}
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-3.5 sm:p-4 text-center">
        <h2 className="text-zinc-900 dark:text-zinc-100 font-bold text-sm sm:text-base md:text-lg">
          টপ সেলিং প্রোডাক্টস
        </h2>
      </div>

      {/* Loading Skeleton */}
      {loading && (
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-center py-10 gap-3 text-zinc-500 dark:text-zinc-400">
            <Loader2 className="w-6 h-6 animate-spin text-[#c2410c]" strokeWidth={1.5} />
            <span className="text-sm font-medium">ডাটাবেজ থেকে টপ সেলিং প্রোডাক্ট লোড হচ্ছে...</span>
          </div>
        </div>
      )}

      {/* Error View */}
      {!loading && error && (
        <div className="bg-white dark:bg-[#111113] border border-rose-200 dark:border-rose-900/40 rounded-2xl p-6 text-center">
          <p className="text-sm text-rose-600 dark:text-rose-400 font-medium mb-3">{error}</p>
          <GlassButton
            onClick={() => loadTopSellingProducts(1, false)}
            className="px-4 py-2 bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs font-semibold rounded-[10px] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
           material="tinted" tint={0.5}>
            <RefreshCw className="w-4 h-4" strokeWidth={1.5} />
            <span>আবার চেষ্টা করুন</span>
          </GlassButton>
        </div>
      )}

      {/* Empty State */}
      {!loading && !error && products.length === 0 && (
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-8 sm:p-12 text-center">
          <div className="w-14 h-14 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-400 flex items-center justify-center mx-auto mb-3">
            <PackageOpen className="w-7 h-7" strokeWidth={1.5} />
          </div>
          <h4 className="text-base font-bold text-zinc-900 dark:text-zinc-100">
            টপ সেলিং প্রোডাক্টস শীঘ্রই আসছে
          </h4>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 max-w-sm mx-auto">
            বিক্রি ও অর্ডার সংখ্যার ভিত্তিতে সবচেয়ে বেশি অর্ডার হওয়া প্রোডাক্টগুলো এখানে স্বয়ংক্রিয়ভাবে দেখানো হবে।
          </p>
        </div>
      )}

      {/* Top Selling Products Table */}
      {!loading && !error && products.length > 0 && (
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              {/* Header Row */}
              <thead className="bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800">
                <tr>
                  <th scope="col" className="py-3.5 sm:py-4 px-4 sm:px-8 text-xs sm:text-sm font-semibold text-zinc-700 dark:text-zinc-300 w-1/2 sm:w-2/5">
                    প্রোডাক্ট
                  </th>
                  <th scope="col" className="py-3.5 sm:py-4 px-4 sm:px-8 text-center text-xs sm:text-sm font-semibold text-zinc-700 dark:text-zinc-300 w-1/4">
                    অর্ডার
                  </th>
                  <th scope="col" className="py-3.5 sm:py-4 px-4 sm:px-8 text-center text-xs sm:text-sm font-semibold text-zinc-700 dark:text-zinc-300 w-1/4">
                    পোস্ট
                  </th>
                </tr>
              </thead>

              {/* Rows */}
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {products.map((product) => {
                  const salesNumber = Number(product.sales_count) || 0;

                  return (
                    <tr 
                      key={product.id}
                      className="hover:bg-zinc-50 dark:hover:bg-zinc-900/60 transition-colors group"
                    >
                      {/* Column 1: প্রোডাক্ট */}
                      <td className="py-3.5 sm:py-4 px-4 sm:px-8 align-middle">
                        <div className="flex items-center gap-3 sm:gap-4">
                          {/* Thumbnail Image */}
                          <div 
                            onClick={() => handleViewProduct(product)}
                            className="w-16 h-16 sm:w-20 sm:h-20 shrink-0 rounded-lg overflow-hidden border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 cursor-pointer relative"
                            title="প্রোডাক্টের বিস্তারিত দেখতে চাপ দিন"
                          >
                            <img 
                              src={getThumbnailProductImageUrl(product.image_url, 200)} 
                              alt={product.name} 
                              width="80"
                              height="80"
                              className="w-full h-full object-contain bg-white dark:bg-[#111113]"
                              loading="lazy"
                              decoding="async"
                              referrerPolicy="no-referrer"
                              onError={handleHdImageError}
                            />
                          </div>

                          {/* Product Info */}
                          <div className="min-w-0 flex-1">
                            <h3 
                              onClick={() => handleViewProduct(product)}
                              className="text-xs sm:text-sm font-semibold text-zinc-900 dark:text-zinc-100 line-clamp-2 hover:text-[#c2410c] dark:hover:text-orange-400 cursor-pointer transition-colors leading-snug"
                              title={product.name}
                            >
                              {product.name}
                            </h3>
                            <div className="mt-1 flex items-center gap-2 text-[11px] text-zinc-500 dark:text-zinc-400 flex-wrap">
                              {product.code && (
                                <span className="font-mono text-zinc-600 dark:text-zinc-400 bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 rounded">
                                  {product.code}
                                </span>
                              )}
                              <span className="font-bold text-[#c2410c] dark:text-orange-400 tabular-nums">
                                ৳{toBengaliNumber(product.reseller_price)}
                              </span>
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Column 2: অর্ডার */}
                      <td className="py-3.5 sm:py-4 px-4 sm:px-8 text-center align-middle">
                        {salesNumber > 0 ? (
                          <span className="font-bold text-sm sm:text-base text-zinc-800 dark:text-zinc-100 font-mono tabular-nums">
                            {toBengaliNumber(salesNumber)}
                          </span>
                        ) : (
                          <span className="inline-block px-2 py-0.5 rounded bg-orange-50 dark:bg-orange-950/40 text-[#c2410c] dark:text-orange-400 text-[11px] font-semibold">
                            টপ অর্ডার
                          </span>
                        )}
                      </td>

                      {/* Column 3: পোস্ট */}
                      <td className="py-3.5 sm:py-4 px-4 sm:px-8 text-center align-middle">
                        <GlassButton
                          type="button"
                          onClick={() => handleViewProduct(product)}
                          className="px-3.5 sm:px-4 py-1.5 sm:py-2 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold text-xs sm:text-sm rounded-[8px] inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                          title="সরাসরি প্রোডাক্টের ইন্টারফেস ওপেন করুন"
                         material="tinted" tint={0.5}>
                          <span>দেখুন</span>
                          <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.5} />
                        </GlassButton>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {hasMore && (
            <div className="p-4 flex justify-center border-t border-zinc-100 dark:border-zinc-800">
              <GlassButton
                type="button"
                onClick={() => {
                  const nextPages = page + 1;
                  setSearchParams(
                    prev => {
                      const next = new URLSearchParams(prev);
                      next.set('pages', String(nextPages));
                      return next;
                    },
                    { replace: true }
                  );
                  loadTopSellingProducts(nextPages, true);
                }}
                disabled={loadingMore}
                className="px-5 py-2 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold text-xs sm:text-sm rounded-[10px] cursor-pointer disabled:opacity-60 transition-colors"
               material="tinted" tint={0.5}>
                {loadingMore ? 'লোড হচ্ছে...' : 'আরও দেখুন'}
              </GlassButton>
            </div>
          )}
        </div>
      )}

    </div>
  );
}
