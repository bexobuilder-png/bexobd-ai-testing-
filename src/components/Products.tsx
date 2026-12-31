import { useState, useEffect } from 'react';
import { ArrowRight, Package } from 'lucide-react';
import { Link } from 'react-router-dom';
import { loadCategoriesFromSupabase, getAllMergedCategories, hasCategoryCountsSynced } from '../lib/catalogHierarchyService';
import { fetchActiveProductCount, fetchCategoryProductCounts, getCachedActiveProductCount } from '../lib/productsService';
import { getCategoryMediaUrl } from '../lib/imageOptimizer';
import { MainCategorySection, SubCategoryItem, toBengaliNumber } from '../data/categoryCatalog';

function getInitialCategories(): MainCategorySection[] {
  const synced = hasCategoryCountsSynced();
  return getAllMergedCategories([], undefined, { hideEmpty: synced });
}

function HomeSubcategoryCard({
  sub,
  categoryId,
}: {
  sub: SubCategoryItem;
  categoryId: string;
}) {
  const [imageFailed, setImageFailed] = useState(false);

  const cleanName = (sub.name || '')
    .replace(/সলিড\s*(?:টু\s*ডি|২ডি|2D)/gi, 'সলিড টু-পিস')
    .trim();

  const countText = sub.countBn || toBengaliNumber(sub.count);
  const targetHref = `/products?category=${encodeURIComponent(sub.categoryId || categoryId)}&sub=${encodeURIComponent(sub.id)}`;

  return (
    <Link
      to={targetHref}
      className="w-full text-left rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c] transition-colors duration-150 cursor-pointer group select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] block p-1.5 sm:p-2 relative overflow-hidden"
    >
      <div className="h-full flex flex-col justify-between relative">
        <span className="absolute top-0.5 right-0.5 z-10 text-[10px] font-semibold text-zinc-600 dark:text-zinc-300 bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 rounded-md leading-none tabular-nums">
          {countText}
        </span>

        <div className="w-full aspect-square rounded-lg flex items-center justify-center p-1 overflow-hidden relative bg-[#fafaf9] dark:bg-zinc-950/60">
          {sub.image && !imageFailed ? (
            <img
              src={getCategoryMediaUrl(sub.image)}
              alt={cleanName}
              width="120"
              height="120"
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain"
              onError={() => setImageFailed(true)}
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-zinc-50 dark:bg-zinc-800/60 rounded-md">
              <Package className="w-6 h-6 sm:w-7 sm:h-7 text-zinc-400 dark:text-zinc-500 group-hover:text-[#c2410c] transition-colors stroke-[1.5]" />
            </div>
          )}
        </div>

        <div className="w-full pt-1.5 pb-0.5 text-center">
          <p className="text-[11px] sm:text-xs font-medium text-zinc-800 dark:text-zinc-200 line-clamp-1 group-hover:text-[#c2410c] dark:group-hover:text-orange-400 transition-colors leading-tight truncate px-0.5">
            {cleanName}
          </p>
        </div>
      </div>
    </Link>
  );
}

function HomeCategoryHeader({ title }: { title: string }) {
  return (
    <div className="flex items-center gap-3 pt-1">
      <span className="w-1.5 h-5 rounded-xs bg-[#c2410c] shrink-0" aria-hidden="true" />
      <h3 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-white tracking-tight leading-snug shrink-0">
        {title}
      </h3>
      <div className="flex-1 h-px bg-zinc-200 dark:bg-zinc-800" aria-hidden="true" />
    </div>
  );
}

export default function Products() {
  const [categoriesHierarchy, setCategoriesHierarchy] = useState<MainCategorySection[]>(() =>
    getInitialCategories()
  );
  const [activeCount, setActiveCount] = useState<number>(() => getCachedActiveProductCount());

  useEffect(() => {
    let mounted = true;
    const loadLiveCatalog = async () => {
      const [, counts, count] = await Promise.all([
        loadCategoriesFromSupabase(),
        fetchCategoryProductCounts().catch(() => null),
        fetchActiveProductCount().catch(() => 0),
      ]);
      if (!mounted) return;
      const merged = getAllMergedCategories([], counts, { hideEmpty: true });
      if (merged.length > 0) {
        setCategoriesHierarchy(merged);
      }
      if (count > 0) setActiveCount(count);
    };
    loadLiveCatalog();

    const handleRefresh = () => {
      const synced = hasCategoryCountsSynced();
      const merged = getAllMergedCategories([], undefined, { hideEmpty: synced });
      setCategoriesHierarchy(merged);
    };
    window.addEventListener('bexo_catalog_hierarchy_updated', handleRefresh);
    window.addEventListener('bexo_products_updated', handleRefresh);
    return () => {
      mounted = false;
      window.removeEventListener('bexo_catalog_hierarchy_updated', handleRefresh);
      window.removeEventListener('bexo_products_updated', handleRefresh);
    };
  }, []);

  return (
    <section id="products" className="py-14 sm:py-18 bg-[#fafaf9] dark:bg-[#09090b] border-b border-zinc-200 dark:border-zinc-800 relative">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        {/* Header */}
        <div className="text-center max-w-2xl mx-auto">
          <h2 className="text-2xl sm:text-3xl font-bold text-zinc-900 dark:text-white tracking-tight mb-2.5">
            সকল ক্যাটাগরি ও সাব-ক্যাটাগরি
          </h2>
          <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-300">
            {activeCount > 0
              ? `বর্তমানে ডাটাবেজে ${toBengaliNumber(activeCount)}টি সক্রিয় পাইকারি পণ্য সরাসরি রিসেলিংয়ের জন্য প্রস্তুত রয়েছে।`
              : 'ডাটাবেজ থেকে সরাসরি আপডেট হওয়া সকল হোলসেল ক্যাটাগরি ও সাব-ক্যাটাগরি ব্রাউজ করুন।'}
          </p>
        </div>

        {/* All Main Categories & Subcategories Directly */}
        {categoriesHierarchy.length > 0 ? (
          <div className="space-y-8">
            {categoriesHierarchy.map((category) => (
              <div key={category.id} className="space-y-3.5">
                <HomeCategoryHeader title={category.nameBn || category.name} />

                {category.subcategories.length > 0 ? (
                  <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-2.5 sm:gap-3">
                    {category.subcategories.map((sub) => (
                      <HomeSubcategoryCard
                        key={sub.id}
                        sub={sub}
                        categoryId={category.id}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="bg-white dark:bg-zinc-900 border border-dashed border-zinc-200 dark:border-zinc-800 rounded-xl p-6 text-center">
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      এই ক্যাটাগরিতে এখনও কোনো সাব-ক্যাটাগরি যুক্ত করা হয়নি।
                    </p>
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-8 text-center">
            <Package className="w-10 h-10 text-zinc-400 mx-auto mb-2 stroke-[1.5]" />
            <p className="text-sm font-medium text-zinc-600 dark:text-zinc-300">
              ক্যাটাগরি তালিকা লোড হচ্ছে...
            </p>
          </div>
        )}

        {/* View All Products Button */}
        <div className="text-center pt-2">
          <Link
            to="/products"
            className="min-h-[46px] inline-flex items-center gap-2 px-6 py-2.5 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] focus-visible:ring-offset-2"
          >
            <span>সকল পণ্যসমূহ দেখুন</span>
            <ArrowRight className="w-4 h-4 stroke-[1.5]" />
          </Link>
        </div>
      </div>
    </section>
  );
}
