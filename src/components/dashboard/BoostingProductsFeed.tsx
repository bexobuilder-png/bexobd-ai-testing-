import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { fetchBoostingProducts, AdminProductItem, DEFAULT_PRODUCTS_PAGE_SIZE } from '../../lib/productsService';
import { CatalogProduct } from '../../data/categoryCatalog';
import ProductFeed from './ProductFeed';
import { getCachedSiteSocialSettings } from '../../lib/siteSettingsService';

interface BoostingProductsFeedProps {
  onAddToCart: (product: CatalogProduct) => void;
  favoriteIds?: string[];
  onToggleFavorite?: (product: CatalogProduct) => void;
}

export default function BoostingProductsFeed({
  onAddToCart,
  favoriteIds = [],
  onToggleFavorite
}: BoostingProductsFeedProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialPagesRef = useRef<number>(
    Math.min(10, Math.max(1, parseInt(searchParams.get('pages') || '1', 10) || 1))
  );
  const [rawProducts, setRawProducts] = useState<AdminProductItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [page, setPage] = useState(initialPagesRef.current);
  const [hasMore, setHasMore] = useState(false);
  const [siteSettingsVersion, setSiteSettingsVersion] = useState(0);

  const nextCursorRef = useRef<string | null>(null);

  const loadDatabaseBoostingProducts = useCallback(async (nextPage = 1, append = false, showSpinner = true, restorePagesCount = 1) => {
    if (showSpinner && !append) {
      setIsLoading(true);
    } else if (append) {
      setIsLoadingMore(true);
    }
    const safeRestoreCount = Math.min(10, Math.max(1, restorePagesCount));
    const effectiveSize = append
      ? DEFAULT_PRODUCTS_PAGE_SIZE
      : DEFAULT_PRODUCTS_PAGE_SIZE * safeRestoreCount;
    try {
      const { products: dbProducts, hasMore: more, nextCursor } = await fetchBoostingProducts(
        append ? nextPage : 1,
        effectiveSize,
        append ? nextCursorRef.current : null
      );
      nextCursorRef.current = nextCursor ?? null;
      setRawProducts((prev) => (append ? [...prev, ...(dbProducts || [])] : (dbProducts || [])));
      setPage(append ? nextPage : safeRestoreCount);
      setHasMore(Boolean(more));
    } catch (err) {
      console.error('Failed to load boosting products:', err);
      if (showSpinner && !append) {
        setRawProducts([]);
      }
    } finally {
      setIsLoading(false);
      setIsLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    loadDatabaseBoostingProducts(1, false, true, initialPagesRef.current);

    const handleProductsUpdated = () => {
      loadDatabaseBoostingProducts(1, false, false, initialPagesRef.current);
    };
    const handleSettingsUpdated = () => {
      setSiteSettingsVersion((v) => v + 1);
    };
    window.addEventListener('bexo_products_updated', handleProductsUpdated);
    window.addEventListener('bexo_site_settings_updated', handleSettingsUpdated);
    window.addEventListener('bexo_delivery_settings_updated', handleSettingsUpdated);

    return () => {
      window.removeEventListener('bexo_products_updated', handleProductsUpdated);
      window.removeEventListener('bexo_site_settings_updated', handleSettingsUpdated);
      window.removeEventListener('bexo_delivery_settings_updated', handleSettingsUpdated);
    };
  }, [loadDatabaseBoostingProducts]);

  const catalogProducts = useMemo<CatalogProduct[]>(() => {
    return rawProducts.map((p) => ({
      id: p.id,
      name: p.name,
      code: p.code || '',
      categoryId: p.categoryId || p.main_category_id || '',
      subcategoryId: p.subcategoryId || p.subcategory_id || '',
      subcategoryName: p.subcategoryName || p.subcategory_name || '',
      categoryName: p.main_category_name || p.category_name || '',
      reseller_price: p.reseller_price,
      regular_price: p.regular_price,
      stock_status: p.stock_status as 'in_stock' | 'low_stock' | 'out_of_stock',
      stock_count: p.stock_count ?? p.stock_quantity ?? 0,
      image_url: p.image_url,
      gallery: Array.isArray(p.gallery) ? p.gallery : [],
      description: p.description || '',
      sizes: Array.isArray(p.sizes) ? p.sizes.map(s => String(s || '').trim()).filter(Boolean) : [],
      colors: Array.isArray(p.colors)
        ? p.colors.map(c => String(c || '').trim()).filter(c => Boolean(c) && c.toLowerCase() !== 'default')
        : [],
      is_verified: p.is_verified ?? true,
      is_boosting: p.is_boosting,
      is_top_selling: p.is_top_selling,
      unit: p.unit || 'Piece',
      rating: p.rating,
      sales_count: p.sales_count,
      sort_order: p.sort_order ?? 0,
      delivery_inside: p.delivery_inside ?? getCachedSiteSocialSettings().delivery_dhaka,
      delivery_outside: p.delivery_outside ?? getCachedSiteSocialSettings().delivery_outside,
      created_at: p.created_at
    }));
  }, [rawProducts, siteSettingsVersion]);

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* BexoBD Boosting Notice Banner */}
      <div className="w-full max-w-4xl mx-auto bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 sm:p-4">
        <p className="text-xs sm:text-sm leading-relaxed select-text">
          <span className="text-[#c2410c] dark:text-orange-400 font-bold">
            বুস্টিং ও স্পেশাল কালেকশন:
          </span>{' '}
          <span className="text-zinc-700 dark:text-zinc-300 font-medium">
            মার্কেট রিসার্চ এবং অর্ডারের হার পর্যালোচনা করে যে সকল প্রোডাক্ট নিয়ে বুস্ট করলে পর্যাপ্ত অর্ডার ও স্টক পাওয়া যাবে, সেগুলো এখানে দেওয়া হয়েছে।
          </span>
        </p>
      </div>

      <ProductFeed
        products={catalogProducts}
        onAddToCart={onAddToCart}
        activeFeedMode="boosting"
        favoriteIds={favoriteIds}
        onToggleFavorite={onToggleFavorite}
        isLoading={isLoading}
        hasMore={hasMore}
        isLoadingMore={isLoadingMore}
        onLoadMore={() => {
          const nextPages = page + 1;
          setSearchParams(
            prev => {
              const next = new URLSearchParams(prev);
              next.set('pages', String(nextPages));
              return next;
            },
            { replace: true }
          );
          loadDatabaseBoostingProducts(nextPages, true, false);
        }}
        emptyTitle="বর্তমানে কোনো বুস্টিং পোস্ট তালিকাভুক্ত নেই"
        emptySubtitle="নতুন বুস্টিং প্রোডাক্ট যুক্ত হলে এখানে দেখতে পাবেন। আপাতত নতুন পোস্ট বা সকল প্রোডাক্ট ক্যাটালগ ব্রাউজ করুন।"
        onRefresh={() => {
          setSearchParams(
            prev => {
              const next = new URLSearchParams(prev);
              next.delete('pages');
              return next;
            },
            { replace: true }
          );
          loadDatabaseBoostingProducts(1, false, true, 1);
        }}
      />
    </div>
  );
}
