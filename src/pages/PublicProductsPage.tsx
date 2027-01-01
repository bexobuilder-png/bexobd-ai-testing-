import { useState, useEffect, useMemo, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import SEO from '../components/SEO';
import { ROUTE_META_MAP, buildProductsSchemas } from '../data/seoRoutes';
import { 
  CheckCircle2,
  Lock,
  Store
} from 'lucide-react';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import { useInPublicLayout, useSetPublicRouteLoading } from '../components/PublicLayout';
import { 
  MainCategorySection,
  SubCategoryItem, 
  CatalogProduct, 
  toBengaliNumber 
} from '../data/categoryCatalog';
import CategoryProductList, { type CategoryListSortBy } from '../components/dashboard/CategoryProductList';
import CategoryProductGridSection from '../components/dashboard/CategoryProductGridSection';
import PostsSection from '../components/posts/PostsSection';
import {
  DEFAULT_PRODUCTS_PAGE_SIZE,
  fetchActiveProductCount,
  fetchCategoryProductCounts,
  fetchProductsPage,
  getCachedProducts,
} from '../lib/productsService';
import { loadCategoriesFromSupabase, getAllMergedCategories } from '../lib/catalogHierarchyService';
import NeonSearchBar from '../components/ui/NeonSearchBar';
import {
  buildAuthPathWithUnlockRedirect,
  savePendingUnlockRedirect,
} from '../lib/unlockRedirect';
import {
  getCachedSiteSocialSettings,
  getDeliveryChargesSummary,
  getSiteSocialSettings,
  type SiteSocialSettings,
} from '../lib/siteSettingsService';
import { useAuth } from '../contexts/AuthContext';
import { GlassButton } from '@/components/liquid-glass';
import { GlassLayer } from '@/components/liquid-glass';

const VALID_PUBLIC_SORTS: CategoryListSortBy[] = [
  'default',
  'newest',
  'popular',
  'most_ordered',
];

function parsePublicSort(raw: string | null): CategoryListSortBy {
  if (raw && VALID_PUBLIC_SORTS.includes(raw as CategoryListSortBy)) {
    return raw as CategoryListSortBy;
  }
  return 'default';
}

function resolvePublicCategorySelection(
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

function getInitialCachedPublicProducts(
  catId: string | null,
  sub: SubCategoryItem | null,
  query: string
): CatalogProduct[] {
  const cached = getCachedProducts();
  if (!cached || cached.length === 0) return [];
  const cleanQ = query.trim().toLowerCase();
  if (cleanQ) {
    return cached.filter(
      (p) =>
        (p.name || '').toLowerCase().includes(cleanQ) ||
        (p.code || '').toLowerCase().includes(cleanQ) ||
        (p.subcategory_name || '').toLowerCase().includes(cleanQ)
    ) as unknown as CatalogProduct[];
  }
  if (sub) {
    return cached.filter((p) => {
      const pSubId = (p as any).subcategory_id || '';
      const pSubName = (p as any).subcategory_name || '';
      return (
        pSubId === sub.id ||
        (p as any).category_id === sub.id ||
        (sub.slug && (pSubId === sub.slug || (p.slug || '').includes(sub.slug))) ||
        pSubName.toLowerCase().trim() === sub.name.toLowerCase().trim()
      );
    }) as unknown as CatalogProduct[];
  }
  if (catId) {
    return cached.filter(
      (p) =>
        (p as any).main_category_id === catId ||
        (p as any).category_id === catId ||
        (p.slug || '').includes(catId)
    ) as unknown as CatalogProduct[];
  }
  return [];
}

export default function PublicProductsPage() {
  const { user } = useAuth();
  const inPublicLayout = useInPublicLayout();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialSelection = resolvePublicCategorySelection(
    searchParams.get('category'),
    searchParams.get('sub'),
    getAllMergedCategories([])
  );
  const initialQuery = searchParams.get('q') || '';
  const initialPage = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
  const initialSort = parsePublicSort(searchParams.get('sort'));
  const initialView: 'compact' | 'grid' = searchParams.get('view') === 'grid' ? 'grid' : 'compact';
  const initialCachedItems = getInitialCachedPublicProducts(
    initialSelection.catId,
    initialSelection.sub,
    initialQuery
  );

  const [selectedSubcategory, setSelectedSubcategory] = useState<SubCategoryItem | null>(initialSelection.sub);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(initialSelection.catId);
  const [selectedCategoryName, setSelectedCategoryName] = useState<string>(initialSelection.catName);
  const [globalSearch, setGlobalSearch] = useState(initialQuery);
  const [debouncedSearch, setDebouncedSearch] = useState(initialQuery.trim());
  const [notification, setNotification] = useState<string | null>(null);
  const [activeProductCount, setActiveProductCount] = useState(0);
  const [catalogVersion, setCatalogVersion] = useState(0);

  // Server-paginated list state (50 per page)
  const [listItems, setListItems] = useState<CatalogProduct[]>(initialCachedItems);
  const [listTotalCount, setListTotalCount] = useState(initialCachedItems.length);
  const [listPage, setListPage] = useState(initialPage);
  const [listHasMore, setListHasMore] = useState(false);
  const [listSort, setListSort] = useState<CategoryListSortBy>(initialSort);
  const [listViewMode, setListViewMode] = useState<'compact' | 'grid'>(initialView);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [showSortStrip, setShowSortStrip] = useState(false);

  const lastSyncedUrlQueryRef = useRef<string>(initialQuery);
  const prevScopeKeyRef = useRef<string>(
    `${initialSelection.catId || ''}|${initialSelection.sub?.id || ''}|${initialQuery.trim()}|${initialSort}`
  );

  useSetPublicRouteLoading(loading && listItems.length === 0);

  // Debounce global search (300ms) and persist to URL
  useEffect(() => {
    const timer = setTimeout(() => {
      const trimmed = globalSearch.trim();
      setDebouncedSearch(trimmed);
      const currentUrlQ = searchParams.get('q') || '';
      if (globalSearch !== currentUrlQ) {
        lastSyncedUrlQueryRef.current = globalSearch;
        setListPage(1);
        setSearchParams(
          prev => {
            const next = new URLSearchParams(prev);
            if (trimmed) {
              next.set('q', globalSearch);
              next.delete('category');
              next.delete('sub');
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
  }, [globalSearch, searchParams, setSearchParams]);

  const mergedCategories = useMemo(() => {
    return getAllMergedCategories([], undefined, { hideEmpty: true });
  }, [catalogVersion]);

  const subcategoryCount = useMemo(() => {
    return mergedCategories.reduce((sum, cat) => sum + cat.subcategories.length, 0);
  }, [mergedCategories]);

  const activeSiblingSubcategories = useMemo(() => {
    const targetCatId = selectedSubcategory?.categoryId || selectedCategoryId;
    if (!targetCatId) return [];
    const matched = mergedCategories.find(
      c => c.id === targetCatId || c.nameBn === selectedCategoryName || c.name === selectedCategoryName
    );
    return matched?.subcategories || [];
  }, [selectedSubcategory, selectedCategoryId, selectedCategoryName, mergedCategories]);

  // Load version-cached categories & active product + category counts on mount & resolve URL params cleanly
  useEffect(() => {
    let active = true;
    fetchActiveProductCount().then(c => { if (active) setActiveProductCount(c); }).catch(() => {});
    fetchCategoryProductCounts().catch(() => {});

    const catParam = searchParams.get('category');
    const subParam = searchParams.get('sub');
    const urlPage = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const urlQuery = searchParams.get('q') || '';
    const urlSort = parsePublicSort(searchParams.get('sort'));
    const urlView: 'compact' | 'grid' = searchParams.get('view') === 'grid' ? 'grid' : 'compact';

    setListPage(urlPage);
    setListSort(urlSort);
    setListViewMode(urlView);

    if (urlQuery !== lastSyncedUrlQueryRef.current) {
      lastSyncedUrlQueryRef.current = urlQuery;
      setGlobalSearch(urlQuery);
      setDebouncedSearch(urlQuery.trim());
    }

    if (!catParam && !subParam) {
      setSelectedSubcategory(null);
      setSelectedCategoryId(null);
      setSelectedCategoryName('');
    } else {
      const syncMatch = resolvePublicCategorySelection(catParam, subParam, getAllMergedCategories([]));
      if (syncMatch.catId || syncMatch.sub) {
        setSelectedSubcategory(syncMatch.sub);
        setSelectedCategoryId(syncMatch.catId);
        setSelectedCategoryName(syncMatch.catName);
      }
    }

    loadCategoriesFromSupabase().then(() => {
      if (!active) return;
      setCatalogVersion(v => v + 1);
      if (!catParam && !subParam) return;
      const asyncMatch = resolvePublicCategorySelection(catParam, subParam, getAllMergedCategories([]));
      if (asyncMatch.catId || asyncMatch.sub) {
        setSelectedSubcategory(asyncMatch.sub);
        setSelectedCategoryId(asyncMatch.catId);
        setSelectedCategoryName(asyncMatch.catName);
      }
    });

    return () => {
      active = false;
    };
  }, [searchParams]);

  // Live catalog & product sync across devices/tabs
  useEffect(() => {
    const handleHierarchySync = () => {
      setCatalogVersion(v => v + 1);
      fetchCategoryProductCounts().catch(() => {});
    };
    const handleProductsSync = () => {
      forceNextListFetchRef.current = true;
      setCatalogVersion(v => v + 1);
      fetchActiveProductCount(true).then(setActiveProductCount).catch(() => {});
      fetchCategoryProductCounts({ forceRefresh: true }).catch(() => {});
    };
    window.addEventListener('bexo_catalog_hierarchy_updated', handleHierarchySync);
    window.addEventListener('bexo_products_updated', handleProductsSync);
    return () => {
      window.removeEventListener('bexo_catalog_hierarchy_updated', handleHierarchySync);
      window.removeEventListener('bexo_products_updated', handleProductsSync);
    };
  }, []);

  const isGlobalSearchActive = debouncedSearch.length > 0;
  const reqIdRef = useRef(0);
  const forceNextListFetchRef = useRef(false);
  const cursorByPageRef = useRef<Map<number, string>>(new Map());

  const loadPaginatedProducts = () => {
    if (!isGlobalSearchActive && !selectedSubcategory && !selectedCategoryId) return;
    const shouldForceRefresh = forceNextListFetchRef.current;
    forceNextListFetchRef.current = false;
    const scopeKey = `${selectedCategoryId || ''}|${selectedSubcategory?.id || ''}|${debouncedSearch}|${listSort}`;
    if (prevScopeKeyRef.current !== scopeKey || shouldForceRefresh) {
      cursorByPageRef.current.clear();
    }
    if (prevScopeKeyRef.current !== scopeKey) {
      prevScopeKeyRef.current = scopeKey;
      const seeded = getInitialCachedPublicProducts(selectedCategoryId, selectedSubcategory, debouncedSearch);
      setListItems(seeded);
      setListTotalCount(seeded.length);
      setListHasMore(false);
    }
    const reqId = ++reqIdRef.current;
    setLoading(true);
    setFetchError(null);
    const pageCursor = listPage > 1 ? (cursorByPageRef.current.get(listPage) || null) : null;

    fetchProductsPage({
      page: listPage,
      pageSize: DEFAULT_PRODUCTS_PAGE_SIZE,
      cursor: pageCursor,
      mainCategoryId: selectedCategoryId,
      subcategoryId: selectedSubcategory?.id,
      subcategorySlug: selectedSubcategory?.slug,
      subcategoryName: selectedSubcategory?.name,
      search: debouncedSearch,
      sortBy: listSort === 'profit' ? 'default' : listSort,
      forceRefresh: shouldForceRefresh,
    })
      .then(({ products, totalCount, hasMore, nextCursor, error }) => {
        if (reqId !== reqIdRef.current) return;
        if (error) {
          setFetchError(error);
        } else {
          if (nextCursor) {
            cursorByPageRef.current.set(listPage + 1, nextCursor);
          }
          setListItems(products as unknown as CatalogProduct[]);
          setListTotalCount(totalCount);
          setListHasMore(hasMore);
        }
      })
      .catch((err: any) => {
        if (reqId === reqIdRef.current) {
          setFetchError(err?.message || 'Failed to load products');
        }
      })
      .finally(() => {
        if (reqId === reqIdRef.current) {
          setLoading(false);
        }
      });
  };

  useEffect(() => {
    if (isGlobalSearchActive || selectedSubcategory || selectedCategoryId) {
      loadPaginatedProducts();
    }
  }, [isGlobalSearchActive, selectedSubcategory, selectedCategoryId, debouncedSearch, listPage, listSort, catalogVersion]);

  const handleSubcategoryClick = (sub: SubCategoryItem, catName: string) => {
    lastSyncedUrlQueryRef.current = '';
    setGlobalSearch('');
    setDebouncedSearch('');
    setSelectedSubcategory(sub);
    setSelectedCategoryId(sub.categoryId || null);
    setSelectedCategoryName(catName);
    setListPage(1);
    setListSort('default');

    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      next.delete('q');
      next.delete('page');
      next.delete('sort');
      if (sub.categoryId) next.set('category', sub.categoryId);
      else next.delete('category');
      next.set('sub', sub.id);
      return next;
    });
  };

  const handlePublicPageChange = (nextPage: number) => {
    setListPage(nextPage);
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      if (nextPage <= 1) next.delete('page');
      else next.set('page', String(nextPage));
      return next;
    });
  };

  const handlePublicSortChange = (s: CategoryListSortBy) => {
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

  const handlePublicViewModeChange = (mode: 'compact' | 'grid') => {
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

  const handleClearPublicSearch = () => {
    lastSyncedUrlQueryRef.current = '';
    setGlobalSearch('');
    setDebouncedSearch('');
    setListPage(1);
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      next.delete('q');
      next.delete('page');
      return next;
    });
  };

  const handleAddToCart = (product: CatalogProduct) => {
    try {
      const existing = JSON.parse(localStorage.getItem('dropship_user_cart') || '[]');
      const itemIndex = existing.findIndex((item: any) => item.product_id === product.id);
      
      const firstValidColor = (Array.isArray(product.colors) ? product.colors : [])
        .map((c) => String(c || '').trim())
        .find((c) => Boolean(c) && c.toLowerCase() !== 'default') || '';
      const firstValidSize = (Array.isArray(product.sizes) ? product.sizes : [])
        .map((s) => String(s || '').trim())
        .find((s) => Boolean(s) && s.toLowerCase() !== 'default') || '';

      if (itemIndex > -1) {
        existing[itemIndex].quantity += 1;
        existing[itemIndex].code = product.code || existing[itemIndex].code || '';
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
      showToast('প্রোডাক্ট কার্ট লিস্টে যোগ করা হয়েছে');
    } catch (e) {
      console.error(e);
    }
  };

  const showToast = (msg: string) => {
    setNotification(msg);
    setTimeout(() => {
      setNotification(null);
    }, 3000);
  };

  const productsMeta = ROUTE_META_MAP['/products'];
  const liveCountSummary = activeProductCount > 0 && subcategoryCount > 0
    ? `বর্তমানে ${toBengaliNumber(subcategoryCount)}টি সাব-ক্যাটাগরিতে মোট ${toBengaliNumber(activeProductCount)}টি সক্রিয় পাইকারি পণ্য রয়েছে।`
    : 'ডাটাবেজে সক্রিয় সকল হোলসেল ক্যাটাগরি ও যাচাইকৃত পণ্য সরাসরি ব্রাউজ করুন।';

  const ContentTag = inPublicLayout ? 'div' : 'main';

  return (
    <div className="min-h-screen flex flex-col font-sans w-full bg-[#fafaf9] dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 transition-colors duration-200">
      <SEO
        title={productsMeta.title}
        description={productsMeta.description}
        path={productsMeta.path}
        lang={productsMeta.lang}
        schema={buildProductsSchemas(listItems)}
      />
      {!inPublicLayout && <Navbar isLoading={loading} />}
      
      <ContentTag className={`flex-grow w-full max-w-7xl mx-auto px-4 py-8 space-y-6 ${inPublicLayout ? '' : 'pb-24'}`}>
        {/* Toast Notification */}
        {notification && (
          <div className="fixed bottom-20 lg:bottom-6 right-4 sm:right-6 z-50 bg-zinc-900 text-white px-4 py-3 rounded-xl shadow-md border border-zinc-800 flex items-center gap-2.5 animate-slide-up text-sm font-semibold" role="status" aria-live="polite">
            <CheckCircle2 className="w-5 h-5 text-orange-400 shrink-0" strokeWidth={1.5} />
            <span>{notification}</span>
          </div>
        )}

        {/* Action Header & Search Bar */}
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-[10px] bg-orange-50 dark:bg-orange-950/30 border border-orange-200/70 dark:border-orange-900/40 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
                <Store className="w-5 h-5" strokeWidth={1.5} />
              </div>
              <div>
                <h1 className="text-xl sm:text-2xl font-bold text-zinc-900 dark:text-zinc-50 tracking-tight">
                  পাবলিক পণ্য ক্যাটালগ (BexoBD)
                </h1>
                <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400">
                  {liveCountSummary}
                </p>
              </div>
            </div>

            <div className="w-full md:w-80 lg:w-96 shrink-0">
              <NeonSearchBar
                id="public-catalog-search"
                value={globalSearch}
                onChange={(val) => {
                  setGlobalSearch(val);
                  if (selectedSubcategory) setSelectedSubcategory(null);
                }}
                placeholder="ক্যাটাগরি বা পণ্য খুঁজুন..."
                ariaLabel="ক্যাটাগরি বা পণ্য খুঁজুন"
                onFilterClick={() => setShowSortStrip((prev) => !prev)}
                filterActive={showSortStrip || listSort !== 'default'}
                filterTitle="সাজানো / ফিল্টার"
              />
            </div>
          </div>

          {showSortStrip && (
            <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-zinc-100 dark:border-zinc-800">
              {(
                [
                  { value: 'default', label: 'ডিফল্ট' },
                  { value: 'newest', label: 'সর্বশেষ' },
                  { value: 'popular', label: 'জনপ্রিয়' },
                  { value: 'most_ordered', label: 'সর্বাধিক বিক্রি' },
                ] as { value: CategoryListSortBy; label: string }[]
              ).map((opt) => (
                <GlassButton
                  key={opt.value}
                  type="button"
                  onClick={() => handlePublicSortChange(opt.value)}
                  className={`px-3 py-1.5 rounded-[10px] text-xs font-semibold border transition-colors cursor-pointer ${
                    listSort === opt.value
                      ? 'bg-[#c2410c] text-white border-[#c2410c]'
                      : 'bg-zinc-50 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700 hover:border-zinc-400'
                  }`}
                 material="tinted" tint={0.5}>
                  {opt.label}
                </GlassButton>
              ))}
            </div>
          )}
        </div>

        {/* Fetch Error Display */}
        {fetchError && (
          <div className="bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-900/30 rounded-2xl p-4 text-red-700 dark:text-red-300 text-xs sm:text-sm flex items-center gap-3">
            <span className="font-semibold">তথ্য লোড ত্রুটি:</span>
            <span>{fetchError}</span>
            <GlassButton 
              type="button"
              onClick={loadPaginatedProducts}
              className="ml-auto bg-red-100 hover:bg-red-200 dark:bg-red-900/40 dark:hover:bg-red-900/60 text-red-800 dark:text-red-200 px-3.5 py-2 min-h-[44px] rounded-[10px] text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
             size="lg" material="tinted" tint={0.5}>
              আবার চেষ্টা করুন
            </GlassButton>
          </div>
        )}

        {/* Reseller Unlock Notice when browsing public product cards (hidden once logged in) */}
        {!user && (isGlobalSearchActive || selectedSubcategory || selectedCategoryId) && (() => {
          const qs = searchParams.toString();
          const dashboardCatalogTarget = qs ? `/dashboard/products?${qs}` : '/dashboard/products';
          return (
            <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs sm:text-sm">
              <div className="flex items-center gap-2 text-zinc-800 dark:text-zinc-200 font-medium">
                <Lock className="w-4 h-4 text-[#c2410c] dark:text-orange-400 shrink-0" strokeWidth={1.5} />
                <span>পণ্যের আসল দাম দেখতে ও ওয়াটারমার্কমুক্ত এইচডি ছবি ডাউনলোড করতে রিসেলার অ্যাকাউন্টে লগইন করুন।</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Link
                  to={buildAuthPathWithUnlockRedirect('/login', dashboardCatalogTarget, true)}
                  onClick={() => savePendingUnlockRedirect(dashboardCatalogTarget)}
                  className="px-3.5 py-1.5 rounded-[10px] bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 hover:border-zinc-300 text-zinc-800 dark:text-zinc-100 text-xs font-semibold transition-colors"
                >
                  লগইন
                </Link>
                <Link
                  to={buildAuthPathWithUnlockRedirect('/register', dashboardCatalogTarget, true)}
                  onClick={() => savePendingUnlockRedirect(dashboardCatalogTarget)}
                  className="px-3.5 py-1.5 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs font-semibold transition-colors"
                >
                  ফ্রি রেজিস্ট্রেশন
                </Link>
              </div>
            </div>
          );
        })()}

        {isGlobalSearchActive ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-zinc-900 p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800">
              <div className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
                অনুসন্ধানের ফলাফল: <span className="font-bold text-[#c2410c] dark:text-orange-400">&quot;{debouncedSearch}&quot;</span> (<span className="tabular-nums">{toBengaliNumber(listTotalCount)}</span> টি পণ্য পাওয়া গেছে)
              </div>
              <GlassButton
                type="button"
                onClick={handleClearPublicSearch}
                className="min-h-[44px] px-3 inline-flex items-center text-xs text-zinc-700 dark:text-zinc-300 hover:text-[#c2410c] dark:hover:text-orange-400 font-semibold underline cursor-pointer rounded-[10px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
               size="lg" tint={0.5}>
                অনুসন্ধান মুছুন
              </GlassButton>
            </div>

            <CategoryProductList
              subcategory={null}
              categoryName="অনুসন্ধান ফলাফল"
              products={listItems}
              onBack={handleClearPublicSearch}
              onAddToCart={handleAddToCart}
              totalCount={listTotalCount}
              currentPage={listPage}
              pageSize={DEFAULT_PRODUCTS_PAGE_SIZE}
              hasMore={listHasMore}
              isLoading={loading}
              onPageChange={handlePublicPageChange}
              sortBy={listSort}
              onSortChange={handlePublicSortChange}
              viewMode={listViewMode}
              onViewModeChange={handlePublicViewModeChange}
              hideSearchBar={true}
            />
          </div>
        ) : selectedSubcategory || selectedCategoryId ? (
          /* View Mode: Selected Subcategory / Category Product Catalog (50/page) */
          <CategoryProductList
            subcategory={selectedSubcategory}
            categoryName={selectedCategoryName}
            products={listItems}
            subcategories={activeSiblingSubcategories}
            onSelectSubcategory={(sub) => {
              setSelectedSubcategory(sub);
              setListPage(1);
              setSearchParams(prev => {
                const next = new URLSearchParams(prev);
                if (sub.categoryId) next.set('category', sub.categoryId);
                else if (selectedCategoryId) next.set('category', selectedCategoryId);
                next.set('sub', sub.id);
                next.delete('page');
                return next;
              });
            }}
            onShowAllInCategory={() => {
              setSelectedSubcategory(null);
              setListPage(1);
              setSearchParams(prev => {
                const next = new URLSearchParams(prev);
                if (selectedCategoryId) next.set('category', selectedCategoryId);
                next.delete('sub');
                next.delete('page');
                return next;
              });
            }}
            onBack={() => {
              setSelectedSubcategory(null);
              setSelectedCategoryId(null);
              setSelectedCategoryName('');
              setListPage(1);
              setSearchParams(prev => {
                const next = new URLSearchParams(prev);
                next.delete('category');
                next.delete('sub');
                next.delete('page');
                next.delete('sort');
                next.delete('view');
                return next;
              });
            }}
            onAddToCart={handleAddToCart}
            totalCount={listTotalCount}
            currentPage={listPage}
            pageSize={DEFAULT_PRODUCTS_PAGE_SIZE}
            hasMore={listHasMore}
            isLoading={loading}
            onPageChange={handlePublicPageChange}
            sortBy={listSort}
            onSortChange={handlePublicSortChange}
            viewMode={listViewMode}
            onViewModeChange={handlePublicViewModeChange}
            hideSearchBar={true}
          />
        ) : (
          /* View Mode: Main Category Grid without fetching all products (single top search bar only) */
          <div className="space-y-8">
            <CategoryProductGridSection
              allProducts={[]}
              totalProductCount={activeProductCount}
              hideSearchBar={true}
              onSelectSubcategory={(sub, catName) => handleSubcategoryClick(sub, catName)}
              onRefreshProducts={() => {
                loadCategoriesFromSupabase(true);
                fetchActiveProductCount(true).then(setActiveProductCount).catch(() => {});
                fetchCategoryProductCounts({ forceRefresh: true }).catch(() => {});
              }}
            />
            <div className="-mx-4 sm:-mx-0 sm:rounded-2xl sm:overflow-hidden sm:border sm:border-zinc-200 sm:dark:border-zinc-800">
              <PostsSection
                id="posts-feed"
                initialLimit={12}
                showLoadMore={true}
                onAddToCart={handleAddToCart}
              />
            </div>
          </div>
        )}

        {/* Wholesale Reselling & Dropshipping Catalog Guide */}
        <section className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 sm:p-8 space-y-6" data-glass-host="">
          <GlassLayer tint={0.5} swell={false} />
          <div className="space-y-2.5">
            <h2 className="text-xl sm:text-2xl font-bold text-zinc-900 dark:text-zinc-50 tracking-tight">
              বাংলাদেশে হোলসেল ড্রপশিপিং ও রিসেলিং পণ্য ক্যাটালগ
            </h2>
            <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-300 leading-relaxed">
              বেক্সো বিডি (BexoBD) বাংলাদেশের অনলাইন রিসেলার ও ড্রপশিপারদের জন্য{' '}
              {mergedCategories.length > 0 && subcategoryCount > 0 ? (
                <>
                  <strong className="font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">{toBengaliNumber(mergedCategories.length)}</strong>টি মূল ক্যাটাগরি ও{' '}
                  <strong className="font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">{toBengaliNumber(subcategoryCount)}</strong>টি সাব-ক্যাটাগরিতে{' '}
                </>
              ) : (
                'বিভিন্ন জনপ্রিয় ক্যাটাগরিতে '
              )}
              {activeProductCount > 0 ? (
                <strong className="font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">{toBengaliNumber(activeProductCount)}টি </strong>
              ) : (
                'যাচাইকৃত '
              )}
              হোলসেল পণ্য সরবরাহ করে। কোনো আগাম স্টক বা গুদাম ভাড়া ছাড়াই আপনি সরাসরি অনলাইনে এসব পণ্য বিক্রি করতে পারবেন।
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="p-4 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-800 space-y-1.5">
              <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                সরাসরি পাইকারি দাম ও লাভ
              </h3>
              <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
                রিসেলার অ্যাকাউন্টে লগইন করলে প্রতিটি পণ্যের নির্ধারিত পাইকারি মূল্য ও প্রস্তাবিত বিক্রয়মূল্য দেখা যাবে। ডেলিভারি সফলভাবে সম্পন্ন হলে আপনার ওয়ালেটে লাভ যুক্ত হয়।
              </p>
            </div>

            <div className="p-4 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-800 space-y-1.5">
              <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                সারাদেশে ক্যাশ অন ডেলিভারি (COD)
              </h3>
              <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed tabular-nums">
                {(() => {
                  const d = getDeliveryChargesSummary(getCachedSiteSocialSettings());
                  return `ঢাকা সিটিতে ${d.dhakaBn} টাকা (২৪–৪৮ ঘণ্টা), সাব-ঢাকা ${d.subDhakaBn} টাকা এবং ঢাকার বাইরে ${d.outsideBn} টাকায় (৪৮–৭২ ঘণ্টা) হোম ডেলিভারি করা হয়। প্রতিদিন বিকেল ৩টার মধ্যে কনফার্ম করা অর্ডার একই দিনে কুরিয়ারে পাঠানো হয় এবং কুরিয়ারের সামনে পণ্য চেক করে না নিলে আলাদা রিটার্ন চার্জ নেওয়া হয় না।`;
                })()}
              </p>
            </div>

            <div className="p-4 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-800 space-y-1.5">
              <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                পণ্যের ছবি ও বিবরণ সহায়তা
              </h3>
              <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
                রিসেলার অ্যাকাউন্টে লগইন করে প্রতিটি পণ্যের বিস্তারিত পেজ থেকে উচ্চমানের ছবি ডাউনলোড এবং পণ্যের বিবরণ এক ক্লিকে কপি করে নিজের শপ বা সোশ্যাল মিডিয়ায় ব্যবহার করতে পারবেন।
              </p>
            </div>
          </div>

          <p className="text-xs text-zinc-600 dark:text-zinc-400">
            দ্রষ্টব্য: প্রথম ২টি অর্ডারে ডেলিভারি চার্জ অগ্রিম পরিশোধযোগ্য এবং পেআউট/রিটার্ন সংক্রান্ত বিস্তারিত{' '}
            <Link to="/terms" className="font-semibold text-[#c2410c] dark:text-orange-400 underline">
              ব্যবহারের শর্তাবলী
            </Link>{' '}
            ও{' '}
            <Link to="/faq" className="font-semibold text-zinc-800 dark:text-zinc-200 underline">
              সাধারণ জিজ্ঞাসা (FAQ)
            </Link>{' '}
            পেজে নির্ধারিত রয়েছে।
          </p>

          <div className="flex flex-wrap gap-4 text-sm font-semibold pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <Link to="/services" className="text-zinc-700 dark:text-zinc-300 hover:text-[#c2410c] dark:hover:text-orange-400 hover:underline inline-flex items-center min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] rounded">
              সার্ভিস সমূহ জানুন →
            </Link>
            <Link to="/faq" className="text-zinc-700 dark:text-zinc-300 hover:text-[#c2410c] dark:hover:text-orange-400 hover:underline inline-flex items-center min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] rounded">
              ডেলিভারি ও পেমেন্ট FAQ →
            </Link>
            <Link to="/register" className="text-[#c2410c] dark:text-orange-400 hover:underline inline-flex items-center min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] rounded">
              রেজিস্ট্রেশন করুন →
            </Link>
          </div>
        </section>
      </ContentTag>

      {!inPublicLayout && <Footer />}
    </div>
  );
}
