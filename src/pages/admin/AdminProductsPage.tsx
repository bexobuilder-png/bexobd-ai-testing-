import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useSearchParams, useLocation, Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Package,
  Plus,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  X,
  Upload,
  FolderKanban,
  Copy,
  AlertTriangle,
  Clock,
  ChevronRight,
} from 'lucide-react';
import {
  AdminProductItem,
  DEFAULT_PRODUCTS_PAGE_SIZE,
  ProductFormData,
  fetchAdminProducts,
  fetchAdminProductById,
  fetchCategoryProductCounts,
  createProduct,
  createBulkProducts,
  updateProduct,
  updateProductPlacement,
  deleteProduct,
  toggleProductStatus,
  clearProductQueryCaches,
  fetchNextSerialProductCodeBatch,
  buildSerialSplitProductPayloads,
} from '../../lib/productsService';
import {
  retryFailedProductSync,
  type ProductEventSyncOutcome,
} from '../../lib/productEventSyncClient';
import {
  getAllMergedCategories,
  loadCategoriesFromSupabase,
  editMainCategory,
  fetchHiddenMainCategories,
  deleteMainCategory,
  deleteSubCategory,
  findMatchingCategoryUuids,
} from '../../lib/catalogHierarchyService';
import { MainCategorySection, SubCategoryItem, toBengaliNumber } from '../../data/categoryCatalog';
import { formatRelativeTimeBn } from '../../lib/postMedia';
import {
  bulkMoveProductsCategory,
  bulkUpdateProductsStatus,
  bulkUpdateProductsFlags,
  bulkUpdateProductsPricing,
  bulkUpdateProductsStock,
  bulkUpdateProductsPlacement,
  bulkUpdateProductsSortOrder,
  bulkSyncProductsSizesFromDescription,
  bulkDeleteProducts,
  fetchAllCategoryProductIds,
  fetchCatalogCacheStatus,
  normalizeCatalogProductSkusToSerial,
  logAdminProductActivity,
  type BulkOperationReport,
  type BulkFlagsPatch,
  type BulkPriceMode,
  type BulkPriceTarget,
  type CatalogCacheStatusInfo,
} from '../../components/admin/products/adminProductService';
import CategoryRail from '../../components/admin/products/CategoryRail';
import SubcategoryRail from '../../components/admin/products/SubcategoryRail';
import CategoryActionBar, {
  type CategoryStatsSnapshot,
} from '../../components/admin/products/CategoryActionBar';
import ProductListArea, {
  type AdminStudioSortOption,
  type QuickFilterKey,
  type SelectedScopeChip,
} from '../../components/admin/products/ProductListArea';
import {
  normalizeProductScope,
  parseAdminProductsUrlParams,
  serializeAdminProductsUrlParams,
  validateSubcategoryMembership,
  type AdminStudioViewMode,
  type ProductStockFilter,
  VALID_STOCK_FILTERS,
} from '../../lib/productScopeFilter';
import {
  BulkFlagsDialog,
  BulkPricingDialog,
  BulkStockDialog,
  ProductQuickPreviewDrawer,
  type BulkEditDialogType,
} from '../../components/admin/products/BulkStudioModals';
import CategoryFormModal from '../../components/admin/products/CategoryFormModal';
import CategoryMoveModal from '../../components/admin/products/CategoryMoveModal';
import ProductFormDrawer, {
  type CreatedCategorySelection,
} from '../../components/admin/products/ProductFormDrawer';
import BulkImportModal from '../../components/admin/products/BulkImportModal';
import CategoryGroupsModal from '../../components/admin/products/CategoryGroupsModal';
import {
  CategoryGroup,
  getCachedCategoryGroups,
  loadCategoryGroups,
} from '../../lib/categoryGroupService';
import { supabase } from '../../lib/supabase';
import {
  ADMIN_PRODUCTS_STALE_TIME_MS,
  ADMIN_STATIC_STALE_TIME_MS,
  QUERY_KEYS,
  scheduleAdminProductsInvalidation,
} from '../../lib/queryClient';
import {
  getThumbnailProductImageUrl,
  normalizeProductSourceImageUrl,
} from '../../lib/imageOptimizer';
import { isRealtimeSyncPaused } from '../../lib/versionedCache';
import { useSubAdminPermissions } from '../subadmin/SubAdminLayout';
import { GlassButton } from '@/components/liquid-glass';

type CategoryProductCounts = Awaited<ReturnType<typeof fetchCategoryProductCounts>>;
type AdminStatusFilter = 'all' | 'active' | 'inactive';

const VALID_ADMIN_STATUS_FILTERS: AdminStatusFilter[] = ['all', 'active', 'inactive'];
const VALID_ADMIN_SORT_OPTIONS: AdminStudioSortOption[] = [
  'placement',
  'oldest',
  'newest',
  'code_serial',
  'name',
  'price_asc',
  'price_desc',
];
const CAT_DEFAULT_ORDER_KEY = 'bexo_admin_cat_default_order_v1';

function readCategoryDefaultOrders(): Record<string, AdminStudioSortOption> {
  try {
    const raw = localStorage.getItem(CAT_DEFAULT_ORDER_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveCategoryDefaultOrder(catId: string, sort: AdminStudioSortOption): void {
  try {
    const current = readCategoryDefaultOrders();
    current[catId] = sort;
    localStorage.setItem(CAT_DEFAULT_ORDER_KEY, JSON.stringify(current));
  } catch {
    // ignore storage errors
  }
}

const SYNC_DISABLED_WARNING =
  'Supabase-এ সেভ হয়েছে, তবে স্টোরফ্রন্টে দেখাতে Manual Incremental Sync চালান';

export default function AdminProductsPage() {
  const queryClient = useQueryClient();
  const location = useLocation();
  const permCtx = useSubAdminPermissions();
  const isSubAdminRoute = location.pathname.startsWith('/sub-admin');
  const actorRole: 'admin' | 'sub_admin' = isSubAdminRoute ? 'sub_admin' : 'admin';
  const canBulkImport =
    !isSubAdminRoute ||
    permCtx?.isMainAdmin === true ||
    permCtx?.permissions.bulk_import_products === true;
  const canBulkDelete =
    !isSubAdminRoute ||
    permCtx?.isMainAdmin === true ||
    permCtx?.permissions.bulk_delete_products === true;
  const canManageCategoryGroups =
    !isSubAdminRoute ||
    permCtx?.isMainAdmin === true ||
    permCtx?.permissions.manage_category_groups === true;

  const manualSyncPath = isSubAdminRoute ? '/sub-admin/sync' : '/admin/sync-logs';
  const [searchParams, setSearchParams] = useSearchParams();

  // Categories Hierarchy + Hidden Categories state
  const [hiddenMainCats, setHiddenMainCats] = useState<MainCategorySection[]>([]);
  const [categoriesHierarchy, setCategoriesHierarchy] = useState<MainCategorySection[]>(() =>
    getAllMergedCategories([])
  );
  const [railExpanded, setRailExpanded] = useState(false);
  const listTopRef = useRef<HTMLDivElement | null>(null);
  const savedViewModeFallback: AdminStudioViewMode = (() => {
    try {
      return localStorage.getItem('bexo_admin_products_view_mode') === 'grid' ? 'grid' : 'table';
    } catch {
      return 'table';
    }
  })();
  const initialUrlState = parseAdminProductsUrlParams(searchParams, savedViewModeFallback);

  // Canonical URL-driven scope: 'all' | 'uncategorized' | mainCategoryId -> subcategoryId
  const [selectedCategory, setSelectedCategory] = useState<string>(initialUrlState.category);
  const [selectedSubcategory, setSelectedSubcategory] = useState<string | undefined>(
    initialUrlState.subcategory
  );
  const [searchQuery, setSearchQuery] = useState(initialUrlState.search);
  const [debouncedSearch, setDebouncedSearch] = useState(initialUrlState.search.trim());
  const [searchAllCategories, setSearchAllCategories] = useState(false);
  const [statusFilter, setStatusFilter] = useState<AdminStatusFilter>(initialUrlState.status);
  const [stockFilter, setStockFilter] = useState<ProductStockFilter>(initialUrlState.stock);
  const [clientQuickFilter, setClientQuickFilter] = useState<QuickFilterKey>(
    initialUrlState.stock !== 'all' ? initialUrlState.stock : 'all'
  );
  const [sortOption, setSortOption] = useState<AdminStudioSortOption>(initialUrlState.sort);
  const [viewMode, setViewMode] = useState<AdminStudioViewMode>(initialUrlState.view);
  const [highlightedProductId, setHighlightedProductId] = useState<string | null>(
    initialUrlState.product || null
  );

  // Multi-category / Multi-subcategory checkbox selection (separate from active tile click)
  const [checkedCategoryIds, setCheckedCategoryIds] = useState<string[]>([]);
  const [checkedSubcategories, setCheckedSubcategories] = useState<
    Record<string, { id: string; slug: string; name: string; categoryId: string; count: number }>
  >({});

  // Cache-status read-only display
  const [cacheStatus, setCacheStatus] = useState<CatalogCacheStatusInfo | null>(null);

  // Extra pagination / modals / selection state
  const [bulkResultReport, setBulkResultReport] = useState<{
    operation: string;
    report: BulkOperationReport;
  } | null>(null);
  const [extraPagesProducts, setExtraPagesProducts] = useState<AdminProductItem[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [currentPage, setCurrentPage] = useState(initialUrlState.page);
  const [extraHasMore, setExtraHasMore] = useState<boolean | null>(null);
  const [isBulkImportOpen, setIsBulkImportOpen] = useState(false);
  const [isCategoryGroupsOpen, setIsCategoryGroupsOpen] = useState(false);
  const [categoryGroups, setCategoryGroups] = useState<CategoryGroup[]>(() =>
    getCachedCategoryGroups()
  );

  const [isProductFormOpen, setIsProductFormOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<AdminProductItem | null>(null);
  const [isCloningProduct, setIsCloningProduct] = useState(false);
  const [cloneSourceId, setCloneSourceId] = useState<string | null>(null);
  const [isFetchingEditProduct, setIsFetchingEditProduct] = useState(false);
  const [editLoadError, setEditLoadError] = useState<string | null>(null);
  const [splitPartialRemainingUrls, setSplitPartialRemainingUrls] = useState<{
    urls: string[];
    nonce: number;
  } | null>(null);
  const editFetchSeqRef = useRef(0);
  const [quickPreviewProduct, setQuickPreviewProduct] = useState<AdminProductItem | null>(null);
  const [activeBulkDialog, setActiveBulkDialog] = useState<BulkEditDialogType>(null);

  const [isCategoryFormOpen, setIsCategoryFormOpen] = useState(false);
  const [categoryFormMode, setCategoryFormMode] = useState<
    'create-main' | 'create-sub' | 'edit-main' | 'edit-sub'
  >('create-main');
  const [targetMainCatIdForSub, setTargetMainCatIdForSub] = useState<string | undefined>(undefined);
  const [editingMainCat, setEditingMainCat] = useState<MainCategorySection | null>(null);
  const [editingSubCat, setEditingSubCat] = useState<SubCategoryItem | null>(null);
  const [createdCategoryForProductForm, setCreatedCategoryForProductForm] =
    useState<CreatedCategorySelection | null>(null);
  const categoryModalOpenedFromProductFormRef = useRef(false);
  const [isTogglingVisibility, setIsTogglingVisibility] = useState(false);
  const [isReorderingCats, setIsReorderingCats] = useState(false);
  const [isReorderingProducts, setIsReorderingProducts] = useState(false);

  const [isCategoryMoveModalOpen, setIsCategoryMoveModalOpen] = useState(false);
  const [moveModalSourceCategoryName, setMoveModalSourceCategoryName] = useState('');
  const [moveModalAffectedIds, setMoveModalAffectedIds] = useState<string[]>([]);
  const [moveModalIsDeleteAction, setMoveModalIsDeleteAction] = useState(false);
  const [deletingCatTarget, setDeletingCatTarget] = useState<{ type: 'main' | 'sub'; cat: any } | null>(
    null
  );

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | undefined>(undefined);
  const [toastMessage, setToastMessage] = useState<{
    text: string;
    type: 'success' | 'warning' | 'error';
    syncPath?: string;
  } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [selectingAllScope, setSelectingAllScope] = useState(false);
  const [bulkActionProcessing, setBulkActionProcessing] = useState(false);
  const selectAllSeqRef = useRef(0);
  const multiScopeSeqRef = useRef(0);
  const latestCatCountsRef = useRef<CategoryProductCounts | null>(null);
  const lastLoadAtRef = useRef<number>(0);
  const loadMoreAbortRef = useRef<AbortController | null>(null);
  const adminNextCursorRef = useRef<string | null>(null);
  const fallbackCoverMapRef = useRef<Record<string, string>>({});
  const [fallbackCoverMap, setFallbackCoverMap] = useState<Record<string, string>>({});

  const [confirmModal, setConfirmModal] = useState<{
    title: string;
    message: string;
    confirmLabel?: string;
    processingLabel?: string;
    confirmVariant?: 'danger' | 'primary';
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [confirmProcessing, setConfirmProcessing] = useState(false);
  const [pendingD1SyncFailure, setPendingD1SyncFailure] =
    useState<ProductEventSyncOutcome | null>(null);
  const [retryingD1Sync, setRetryingD1Sync] = useState(false);

  const showToast = useCallback(
    (
      text: string,
      type: 'success' | 'warning' | 'error' = 'success',
      options?: { syncPath?: string; durationMs?: number }
    ) => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      setToastMessage({ text, type, syncPath: options?.syncPath });
      toastTimerRef.current = setTimeout(() => {
        setToastMessage(null);
        toastTimerRef.current = null;
      }, options?.durationMs ?? (options?.syncPath || type === 'warning' ? 8000 : 4000));
    },
    []
  );

  const showSaveResultToast = useCallback(
    (successMessage: string, d1Sync?: ProductEventSyncOutcome) => {
      if (d1Sync?.disabled) {
        showToast(SYNC_DISABLED_WARNING, 'warning', { syncPath: manualSyncPath, durationMs: 9000 });
        return;
      }
      if (d1Sync && !d1Sync.ok && !d1Sync.disabled) {
        showToast(
          'Supabase-এ সেভ হয়েছে, কিন্তু D1 সিঙ্ক ব্যর্থ হয়েছে। উপরের সতর্কবার্তা থেকে রিট্রাই করুন।',
          'warning',
          { syncPath: manualSyncPath, durationMs: 9000 }
        );
        return;
      }
      showToast(successMessage, 'success');
    },
    [manualSyncPath, showToast]
  );

  const trackD1SyncOutcome = (outcome?: ProductEventSyncOutcome) => {
    if (outcome && !outcome.ok && !outcome.disabled && outcome.failedIds.length > 0) {
      setPendingD1SyncFailure(outcome);
    }
  };

  const handleRetryPendingD1Sync = async () => {
    if (!pendingD1SyncFailure || retryingD1Sync) return;
    setRetryingD1Sync(true);
    try {
      const retryOutcome = await retryFailedProductSync(pendingD1SyncFailure);
      if (retryOutcome.ok || retryOutcome.disabled || retryOutcome.failedIds.length === 0) {
        setPendingD1SyncFailure(null);
        showToast('ব্যর্থ D1 সিঙ্ক আইডিগুলো সফলভাবে পুনরায় সিঙ্ক হয়েছে।', 'success');
      } else {
        setPendingD1SyncFailure(retryOutcome);
        showToast(
          `এখনও ${toBengaliNumber(retryOutcome.failedIds.length)}টি প্রোডাক্ট D1-এ সিঙ্ক হয়নি।`,
          'error'
        );
      }
    } finally {
      setRetryingD1Sync(false);
    }
  };

  // Fetch read-only last storefront publish status
  useEffect(() => {
    let active = true;
    fetchCatalogCacheStatus().then((info) => {
      if (active && info) setCacheStatus(info);
    });
    return () => {
      active = false;
    };
  }, []);

  // Merge active + explicitly-hidden main categories sorted by sortOrder
  const mergeWithHiddenCategories = useCallback(
    (counts: CategoryProductCounts | null, hiddenList: MainCategorySection[]) => {
      const activeList = getAllMergedCategories([], counts).map((c) => ({
        ...c,
        isActive: c.isActive !== false,
      }));
      const seen = new Set(activeList.map((c) => c.id));
      const extras = hiddenList.filter((h) => !seen.has(h.id));
      return [...activeList, ...extras].sort(
        (a, b) => Number(a.sortOrder ?? 999) - Number(b.sortOrder ?? 999)
      );
    },
    []
  );

  // Sync URL params -> canonical state (supports Back/Forward & refresh)
  useEffect(() => {
    const parsed = parseAdminProductsUrlParams(searchParams, savedViewModeFallback);
    setSelectedCategory((prev) => (prev === parsed.category ? prev : parsed.category));
    setSelectedSubcategory((prev) => (prev === parsed.subcategory ? prev : parsed.subcategory));
    setHighlightedProductId((prev) => (prev === (parsed.product || null) ? prev : parsed.product || null));
    setStatusFilter((prev) => (prev === parsed.status ? prev : parsed.status));
    setStockFilter((prev) => (prev === parsed.stock ? prev : parsed.stock));
    setClientQuickFilter((prev) => {
      if (parsed.stock !== 'all') return parsed.stock;
      if (VALID_STOCK_FILTERS.includes(prev as ProductStockFilter) && prev !== 'all') return 'all';
      return prev;
    });
    setSortOption((prev) => (prev === parsed.sort ? prev : parsed.sort));
    setViewMode((prev) => (prev === parsed.view ? prev : parsed.view));
    setCurrentPage((prev) => (prev === parsed.page ? prev : parsed.page));
    setSearchQuery((prev) => (prev === parsed.search ? prev : parsed.search));
    setDebouncedSearch((prev) =>
      prev === parsed.search.trim() ? prev : parsed.search.trim()
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const updateUrlParams = useCallback(
    (
      catId: string,
      subId?: string,
      prodId?: string | null,
      options?: { page?: number; replace?: boolean }
    ) => {
      setSearchParams(
        (prev) =>
          serializeAdminProductsUrlParams(
            {
              category: catId || 'all',
              subcategory: catId === 'all' || catId === 'uncategorized' ? '' : subId || '',
              product: prodId || '',
              ...(options?.page !== undefined ? { page: options.page } : {}),
            },
            prev
          ),
        options?.replace ? { replace: true } : undefined
      );
    },
    [setSearchParams]
  );

  // Debounced scoped search (resets page to 1 when query changes)
  useEffect(() => {
    const trimmed = searchQuery.trim();
    const t = setTimeout(() => {
      setDebouncedSearch(trimmed);
      setSearchParams(
        (prev) => {
          const current = (prev.get('search') ?? prev.get('q') ?? '').trim();
          if (current === trimmed) return prev;
          return serializeAdminProductsUrlParams(
            { search: trimmed, page: 1 },
            prev
          );
        },
        { replace: true }
      );
    }, 350);
    return () => clearTimeout(t);
  }, [searchQuery, setSearchParams]);

  const effectiveSearch = useMemo(() => {
    const trimmed = debouncedSearch.trim();
    return trimmed.length >= 1 ? trimmed : '';
  }, [debouncedSearch]);

  const mapAdminSort = (opt: AdminStudioSortOption) => {
    if (opt === 'price_asc') return 'price_low' as const;
    if (opt === 'price_desc') return 'price_high' as const;
    if (opt === 'code_serial') return 'code_serial' as const;
    if (opt === 'name') return 'name' as const;
    if (opt === 'newest') return 'newest' as const;
    if (opt === 'oldest') return 'oldest' as const;
    return 'default' as const;
  };

  // Explicit global search toggle overrides category scoping
  const isGlobalSearchScope = Boolean(searchAllCategories && effectiveSearch);
  const canonicalScope = useMemo(
    () =>
      isGlobalSearchScope
        ? normalizeProductScope('all', null)
        : normalizeProductScope(selectedCategory, selectedSubcategory),
    [isGlobalSearchScope, selectedCategory, selectedSubcategory]
  );

  // Preserve 'uncategorized' (do NOT coerce to null — null means 'all'!)
  const mainCategoryFilter =
    canonicalScope.mode === 'all'
      ? null
      : canonicalScope.mode === 'uncategorized'
      ? 'uncategorized'
      : canonicalScope.mainCategoryId;

  const subcategoryFilter =
    canonicalScope.mode === 'sub' ? canonicalScope.subcategoryId : null;

  const pageOneQueryKey = useMemo(
    () =>
      QUERY_KEYS.adminProductsList({
        page: currentPage,
        mainCategoryId: mainCategoryFilter,
        subcategoryId: subcategoryFilter,
        search: effectiveSearch,
        statusFilter,
        stockFilter,
        sortOption,
      }),
    [
      currentPage,
      mainCategoryFilter,
      subcategoryFilter,
      effectiveSearch,
      statusFilter,
      stockFilter,
      sortOption,
    ]
  );

  const includeInactiveCounts = statusFilter !== 'active';
  const categoryCountsQueryKey = useMemo(
    () => QUERY_KEYS.adminCategoryCounts(includeInactiveCounts),
    [includeInactiveCounts]
  );

  const { data: catCountsData, isLoading: loadingCategories } = useQuery({
    queryKey: categoryCountsQueryKey,
    staleTime: ADMIN_STATIC_STALE_TIME_MS,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: async () => {
      await loadCategoriesFromSupabase(false, { preferLiveSupabase: true });
      const [counts, hidden] = await Promise.all([
        fetchCategoryProductCounts({
          includeInactive: includeInactiveCounts,
          forceRefresh: false,
          preferLiveCategories: true,
        }).catch(() => null),
        fetchHiddenMainCategories().catch(() => []),
      ]);
      setHiddenMainCats(hidden);
      return counts;
    },
  });

  const latestCatCounts = catCountsData ?? null;

  useEffect(() => {
    latestCatCountsRef.current = latestCatCounts;
    setCategoriesHierarchy(mergeWithHiddenCategories(latestCatCounts, hiddenMainCats));
  }, [latestCatCounts, hiddenMainCats, mergeWithHiddenCategories]);

  useEffect(() => {
    let active = true;
    loadCategoryGroups(false).then((groups) => {
      if (active) setCategoryGroups(groups);
    });
    const onGroupsUpdated = (e: Event) => {
      const detailGroups = (e as CustomEvent)?.detail?.groups;
      if (Array.isArray(detailGroups)) setCategoryGroups(detailGroups);
      else loadCategoryGroups(false).then((g) => active && setCategoryGroups(g));
    };
    window.addEventListener('bexo_category_groups_updated', onGroupsUpdated);
    return () => {
      active = false;
      window.removeEventListener('bexo_category_groups_updated', onGroupsUpdated);
    };
  }, []);

  const subcategoryMembership = useMemo(() => {
    if (canonicalScope.mode !== 'sub' || loadingCategories || categoriesHierarchy.length === 0) {
      return { valid: true as const, mainCategory: null, subcategory: null, reason: undefined };
    }
    return validateSubcategoryMembership(
      categoriesHierarchy,
      canonicalScope.mainCategoryId,
      canonicalScope.subcategoryId
    );
  }, [canonicalScope, loadingCategories, categoriesHierarchy]);

  const unresolvedSubcategoryError = useMemo(() => {
    if (canonicalScope.mode !== 'sub' || loadingCategories || subcategoryMembership.valid) {
      return null;
    }
    return subcategoryMembership.reason === 'subcategory_mismatch'
      ? 'নির্বাচিত সাব-ক্যাটাগরিটি এই মূল ক্যাটাগরির অন্তর্গত নয়।'
      : 'নির্বাচিত সাব-ক্যাটাগরিটি খুঁজে পাওয়া যায়নি।';
  }, [canonicalScope.mode, loadingCategories, subcategoryMembership]);

  const activeSubSlugForQuery = useMemo(() => {
    if (canonicalScope.mode !== 'sub') return null;
    const main = categoriesHierarchy.find((c) => c.id === canonicalScope.mainCategoryId);
    const sub = main?.subcategories.find(
      (s) => s.id === canonicalScope.subcategoryId || s.slug === canonicalScope.subcategoryId
    );
    return sub?.slug || null;
  }, [canonicalScope, categoriesHierarchy]);

  const {
    data: pageOneData,
    isLoading: loading,
    isFetching: isFetchingPageOne,
  } = useQuery({
    queryKey: pageOneQueryKey,
    enabled: !unresolvedSubcategoryError,
    staleTime: ADMIN_PRODUCTS_STALE_TIME_MS,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: async ({ signal }) => {
      const res = await fetchAdminProducts({
        page: currentPage,
        pageSize: DEFAULT_PRODUCTS_PAGE_SIZE,
        mainCategoryId: mainCategoryFilter,
        subcategoryId: subcategoryFilter,
        subcategorySlug: activeSubSlugForQuery,
        search: effectiveSearch,
        statusFilter,
        stockFilter,
        sortBy: mapAdminSort(sortOption),
        signal,
      });
      adminNextCursorRef.current = res.nextCursor ?? null;
      lastLoadAtRef.current = Date.now();
      return res;
    },
  });

  // Cancel stale requests & clear selection when active scope/filter key changes (never silently broaden!)
  const hasMultiScopeChecked =
    checkedCategoryIds.length > 0 || Object.keys(checkedSubcategories).length > 0;
  const scopeFilterSignature = useMemo(
    () =>
      JSON.stringify([
        mainCategoryFilter,
        subcategoryFilter,
        effectiveSearch,
        statusFilter,
        stockFilter,
        sortOption,
      ]),
    [mainCategoryFilter, subcategoryFilter, effectiveSearch, statusFilter, stockFilter, sortOption]
  );

  useEffect(() => {
    loadMoreAbortRef.current?.abort();
    loadMoreAbortRef.current = null;
    adminNextCursorRef.current = null;
    selectAllSeqRef.current++;
    setSelectingAllScope(false);
    if (!hasMultiScopeChecked) {
      setSelectedProductIds([]);
    }
    setExtraPagesProducts([]);
    setExtraHasMore(null);
    setLoadingMore(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeFilterSignature]);

  const products = useMemo(() => {
    const firstPage = pageOneData?.products || [];
    if (extraPagesProducts.length === 0) return firstPage;
    const seen = new Set(firstPage.map((p) => p.id));
    return [...firstPage, ...extraPagesProducts.filter((p) => !seen.has(p.id))];
  }, [pageOneData?.products, extraPagesProducts]);

  // Capture first product image per category as cover fallback (no DB column needed)
  useEffect(() => {
    let changed = false;
    const next = { ...fallbackCoverMapRef.current };
    for (const p of products) {
      const catId = p.main_category_id || p.categoryId;
      if (catId && p.image_url && !next[catId]) {
        next[catId] = p.image_url;
        changed = true;
      }
    }
    if (changed) {
      fallbackCoverMapRef.current = next;
      setFallbackCoverMap(next);
    }
  }, [products]);

  const totalProductsCount = pageOneData?.totalCount ?? 0;
  const hasLoadedPageOneCount = pageOneData !== undefined;
  const hasMoreProducts = extraHasMore !== null ? extraHasMore : Boolean(pageOneData?.hasMore);

  const loadData = useCallback(
    async (_pageToLoad = 1, _append = false, forceCats = false) => {
      lastLoadAtRef.current = Date.now();
      if (forceCats) {
        await loadCategoriesFromSupabase(true, { preferLiveSupabase: true });
        const [freshCounts, hidden] = await Promise.all([
          fetchCategoryProductCounts({
            includeInactive: includeInactiveCounts,
            forceRefresh: true,
            preferLiveCategories: true,
          }).catch(() => null),
          fetchHiddenMainCategories().catch(() => []),
        ]);
        setHiddenMainCats(hidden);
        if (freshCounts) {
          queryClient.setQueryData(categoryCountsQueryKey, freshCounts);
          latestCatCountsRef.current = freshCounts;
          setCategoriesHierarchy(mergeWithHiddenCategories(freshCounts, hidden));
        }
      } else {
        await queryClient.invalidateQueries({ queryKey: ['admin', 'category_counts'] });
      }
      setExtraPagesProducts([]);
      setCurrentPage(1);
      setExtraHasMore(null);
      await queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
      fetchCatalogCacheStatus().then((info) => info && setCacheStatus(info));
    },
    [queryClient, includeInactiveCounts, categoryCountsQueryKey, mergeWithHiddenCategories]
  );

  useEffect(() => {
    const handleCatalogUpdate = () => {
      setCategoriesHierarchy(mergeWithHiddenCategories(latestCatCountsRef.current, hiddenMainCats));
    };
    const handleRemoteProductsUpdate = () => {
      if (isRealtimeSyncPaused()) return;
      if (Date.now() - lastLoadAtRef.current > 2000) {
        lastLoadAtRef.current = Date.now();
        void queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
        void queryClient.invalidateQueries({ queryKey: ['admin', 'category_counts'] });
      }
    };
    window.addEventListener('bexo_catalog_hierarchy_updated', handleCatalogUpdate);
    window.addEventListener('bexo_products_updated', handleRemoteProductsUpdate);
    return () => {
      window.removeEventListener('bexo_catalog_hierarchy_updated', handleCatalogUpdate);
      window.removeEventListener('bexo_products_updated', handleRemoteProductsUpdate);
      loadMoreAbortRef.current?.abort();
    };
  }, [queryClient, hiddenMainCats, mergeWithHiddenCategories]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadData(1, false, true);
    showToast('প্রোডাক্ট ক্যাটালগ ও ক্যাটাগরি আপডেট করা হয়েছে।');
    setRefreshing(false);
  };

  const handleLoadMore = async () => {
    if (loadingMore || !hasMoreProducts) return;
    loadMoreAbortRef.current?.abort();
    const controller = new AbortController();
    loadMoreAbortRef.current = controller;

    const nextPage = currentPage + 1;
    setLoadingMore(true);
    try {
      const cursorToUse = adminNextCursorRef.current ?? pageOneData?.nextCursor ?? null;
      const res = await fetchAdminProducts({
        page: nextPage,
        pageSize: DEFAULT_PRODUCTS_PAGE_SIZE,
        cursor: cursorToUse,
        mainCategoryId: mainCategoryFilter,
        subcategoryId: subcategoryFilter,
        subcategorySlug: activeSubSlugForQuery,
        search: effectiveSearch,
        statusFilter,
        stockFilter,
        sortBy: mapAdminSort(sortOption),
        signal: controller.signal,
      });
      if (!controller.signal.aborted && res.products) {
        adminNextCursorRef.current = res.nextCursor ?? null;
        setExtraPagesProducts((prev) => [...prev, ...res.products]);
        setExtraHasMore(res.hasMore);
        setCurrentPage(nextPage);
      }
    } finally {
      if (loadMoreAbortRef.current === controller) {
        loadMoreAbortRef.current = null;
        setLoadingMore(false);
      }
    }
  };

  const handlePageChange = useCallback(
    (nextPage: number) => {
      const safePage = Math.max(1, Math.floor(nextPage));
      loadMoreAbortRef.current?.abort();
      loadMoreAbortRef.current = null;
      setExtraPagesProducts([]);
      setExtraHasMore(null);
      setCurrentPage(safePage);
      setSearchParams((prev) => serializeAdminProductsUrlParams({ page: safePage }, prev));
      requestAnimationFrame(() => {
        listTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    },
    [setSearchParams]
  );

  // Multi-scope product ID resolver (combines checked categories + checked subcategories)
  const syncSelectionFromMultiScope = useCallback(
    async (
      nextCatIds: string[],
      nextSubs: Record<string, { id: string; slug: string; name: string; categoryId: string; count: number }>
    ) => {
      const subEntries = Object.values(nextSubs);
      if (nextCatIds.length === 0 && subEntries.length === 0) {
        multiScopeSeqRef.current++;
        setSelectingAllScope(false);
        setSelectedProductIds([]);
        return;
      }
      const seq = ++multiScopeSeqRef.current;
      setSelectingAllScope(true);
      try {
        const res = await fetchAllCategoryProductIds({
          mainCategoryIds: nextCatIds,
          subcategoryIds: subEntries.map((s) => s.id),
          subcategorySlugs: subEntries.map((s) => s.slug).filter(Boolean),
          statusFilter,
          stockFilter,
          searchQuery: effectiveSearch,
        });
        if (seq !== multiScopeSeqRef.current) return;
        if (res.error && res.productIds.length === 0) {
          showToast(res.error, 'error');
          return;
        }
        setSelectedProductIds(res.productIds);
      } finally {
        if (seq === multiScopeSeqRef.current) {
          setSelectingAllScope(false);
        }
      }
    },
    [statusFilter, stockFilter, effectiveSearch, showToast]
  );

  const handleToggleCheckCategory = (catId: string) => {
    const nextCatIds = checkedCategoryIds.includes(catId)
      ? checkedCategoryIds.filter((id) => id !== catId)
      : [...checkedCategoryIds, catId];
    setCheckedCategoryIds(nextCatIds);
    void syncSelectionFromMultiScope(nextCatIds, checkedSubcategories);
  };

  const handleToggleCheckSubcategory = (sub: SubCategoryItem) => {
    const nextSubs = { ...checkedSubcategories };
    if (nextSubs[sub.id]) {
      delete nextSubs[sub.id];
    } else {
      nextSubs[sub.id] = {
        id: sub.id,
        slug: sub.slug,
        name: sub.name,
        categoryId: sub.categoryId,
        count: sub.count,
      };
    }
    setCheckedSubcategories(nextSubs);
    void syncSelectionFromMultiScope(checkedCategoryIds, nextSubs);
  };

  const scopeChips = useMemo<SelectedScopeChip[]>(() => {
    const chips: SelectedScopeChip[] = [];
    for (const catId of checkedCategoryIds) {
      if (catId === 'uncategorized') {
        chips.push({ id: catId, label: 'অশ্রেণীভুক্ত', kind: 'uncategorized' });
      } else {
        const cat = categoriesHierarchy.find((c) => c.id === catId);
        chips.push({
          id: catId,
          label: cat?.nameBn || cat?.name || catId,
          kind: 'category',
          count: cat?.totalCount,
        });
      }
    }
    for (const sub of Object.values(checkedSubcategories)) {
      chips.push({
        id: sub.id,
        label: sub.name,
        kind: 'subcategory',
        count: sub.count,
      });
    }
    return chips;
  }, [checkedCategoryIds, checkedSubcategories, categoriesHierarchy]);

  const handleRemoveScopeChip = (chip: SelectedScopeChip) => {
    if (chip.kind === 'subcategory') {
      const nextSubs = { ...checkedSubcategories };
      delete nextSubs[chip.id];
      setCheckedSubcategories(nextSubs);
      void syncSelectionFromMultiScope(checkedCategoryIds, nextSubs);
    } else {
      const nextCats = checkedCategoryIds.filter((id) => id !== chip.id);
      setCheckedCategoryIds(nextCats);
      void syncSelectionFromMultiScope(nextCats, checkedSubcategories);
    }
  };

  const handleClearAllScopeChips = () => {
    setCheckedCategoryIds([]);
    setCheckedSubcategories({});
    multiScopeSeqRef.current++;
    setSelectingAllScope(false);
    setSelectedProductIds([]);
  };

  // Category Selection (tile click / breadcrumb / dropdown) — strictly clears sub when switching main,
  // resets page to 1, clears stale selection, and NEVER auto-selects products.
  const handleSelectCategory = (catId: string, subId?: string) => {
    const cleanCat = (catId || 'all').trim() || 'all';
    const cleanSub =
      cleanCat === 'all' || cleanCat === 'uncategorized' ? undefined : subId || undefined;
    selectAllSeqRef.current++;
    multiScopeSeqRef.current++;
    setSelectingAllScope(false);
    setCheckedCategoryIds([]);
    setCheckedSubcategories({});
    setSelectedProductIds([]);
    setSelectedCategory(cleanCat);
    setSelectedSubcategory(cleanSub);
    setCurrentPage(1);
    setHighlightedProductId(null);
    if (!searchParams.get('sort') && cleanCat !== 'uncategorized' && cleanCat !== 'all') {
      const savedOrder = readCategoryDefaultOrders()[cleanCat];
      if (savedOrder && VALID_ADMIN_SORT_OPTIONS.includes(savedOrder)) {
        setSortOption(savedOrder);
      }
    }
    updateUrlParams(cleanCat, cleanSub, null, { page: 1 });
  };

  const handleStatusFilterChange = (nextStatus: AdminStatusFilter) => {
    setStatusFilter(nextStatus);
    setCurrentPage(1);
    setSelectedProductIds([]);
    setSearchParams((prev) =>
      serializeAdminProductsUrlParams({ status: nextStatus, page: 1 }, prev)
    );
  };

  const handleQuickFilterChange = (nextQuick: QuickFilterKey) => {
    setClientQuickFilter(nextQuick);
    const nextStock: ProductStockFilter =
      nextQuick === 'in_stock' || nextQuick === 'out_of_stock' || nextQuick === 'missing_image'
        ? nextQuick
        : 'all';
    if (nextStock !== stockFilter) {
      setStockFilter(nextStock);
      setCurrentPage(1);
      setSelectedProductIds([]);
      setSearchParams((prev) =>
        serializeAdminProductsUrlParams({ stock: nextStock, page: 1 }, prev)
      );
    }
  };

  const handleViewModeChange = (nextView: AdminStudioViewMode) => {
    setViewMode(nextView);
    setSearchParams((prev) => serializeAdminProductsUrlParams({ view: nextView }, prev), {
      replace: true,
    });
  };

  const handleSortOptionChange = (nextSort: AdminStudioSortOption) => {
    setSortOption(nextSort);
    setCurrentPage(1);
    setSearchParams((prev) =>
      serializeAdminProductsUrlParams({ sort: nextSort, page: 1 }, prev)
    );
  };

  const handleApplyDefaultOrderToCategory = () => {
    if (!selectedCategory || selectedCategory === 'uncategorized') return;
    saveCategoryDefaultOrder(selectedCategory, sortOption);
    showToast(
      `এই ক্যাটাগরির সব সাব-ক্যাটাগরির জন্য ডিফল্ট ক্রম সংরক্ষিত হয়েছে (ব্রাউজার localStorage)।`
    );
  };

  const uncategorizedCount = useMemo(() => {
    if (latestCatCounts && typeof latestCatCounts === 'object') {
      const countsObj = latestCatCounts as CategoryProductCounts;
      const categorizedSum = Object.values(countsObj.mainCounts || {}).reduce<number>(
        (sum, count) => sum + Number(count || 0),
        0
      );
      return Math.max(0, Number(countsObj.totalCount || 0) - categorizedSum);
    }
    return 0;
  }, [latestCatCounts]);

  const activeMainCategory = useMemo(
    () => categoriesHierarchy.find((c) => c.id === selectedCategory),
    [categoriesHierarchy, selectedCategory]
  );

  const activeSubCategory = useMemo(
    () =>
      activeMainCategory?.subcategories.find(
        (s) => s.id === selectedSubcategory || s.slug === selectedSubcategory
      ),
    [activeMainCategory, selectedSubcategory]
  );

  const activeCategoryIndex = categoriesHierarchy.findIndex((c) => c.id === selectedCategory);

  const categoryStats = useMemo<CategoryStatsSnapshot>(() => {
    let active = 0;
    let inactive = 0;
    let outOfStock = 0;
    let missingImage = 0;
    for (const p of products) {
      if (p.is_active) active++;
      else inactive++;
      if ((p.stock_quantity ?? 0) <= 0 || p.stock_status === 'out_of_stock') outOfStock++;
      if (!(p.image_url || '').trim()) missingImage++;
    }
    return {
      total: hasLoadedPageOneCount ? totalProductsCount : products.length,
      active,
      inactive,
      outOfStock,
      missingImage,
    };
  }, [products, hasLoadedPageOneCount, totalProductsCount]);

  const scopeTotalProductsCount = useMemo(() => {
    if (unresolvedSubcategoryError) return 0;
    if (hasLoadedPageOneCount) return totalProductsCount;
    if (selectedCategory === 'uncategorized') return uncategorizedCount;
    if (selectedSubcategory) return activeSubCategory?.count ?? 0;
    if (selectedCategory === 'all') return Number(latestCatCounts?.totalCount || products.length);
    return activeMainCategory?.totalCount ?? products.length;
  }, [
    unresolvedSubcategoryError,
    selectedCategory,
    selectedSubcategory,
    uncategorizedCount,
    hasLoadedPageOneCount,
    totalProductsCount,
    activeSubCategory?.count,
    activeMainCategory?.totalCount,
    latestCatCounts?.totalCount,
    products.length,
  ]);

  const handleSelectAllInScope = useCallback(async () => {
    if (selectingAllScope) return;
    if (unresolvedSubcategoryError) {
      setSelectedProductIds([]);
      showToast(unresolvedSubcategoryError, 'error');
      return;
    }
    const seq = ++selectAllSeqRef.current;

    setSelectingAllScope(true);
    try {
      const res = await fetchAllCategoryProductIds({
        mainCategoryId: isGlobalSearchScope || canonicalScope.mode === 'all' ? null : canonicalScope.mainCategoryId,
        subcategoryId: isGlobalSearchScope || canonicalScope.mode !== 'sub' ? null : canonicalScope.subcategoryId,
        subcategorySlug: isGlobalSearchScope || canonicalScope.mode !== 'sub' ? null : activeSubCategory?.slug || null,
        statusFilter,
        stockFilter,
        searchQuery: effectiveSearch,
      });
      if (seq !== selectAllSeqRef.current) return;
      if (res.error && res.productIds.length === 0) {
        setSelectedProductIds([]);
        showToast(res.error, 'error');
        return;
      }
      setSelectedProductIds(res.productIds);
      showToast(`এই স্কোপের সব ${toBengaliNumber(res.productIds.length)}টি প্রোডাক্ট সিলেক্ট হয়েছে।`);
    } finally {
      if (seq === selectAllSeqRef.current) setSelectingAllScope(false);
    }
  }, [
    selectingAllScope,
    unresolvedSubcategoryError,
    isGlobalSearchScope,
    canonicalScope.mode,
    canonicalScope.mainCategoryId,
    canonicalScope.subcategoryId,
    activeSubCategory?.slug,
    statusFilter,
    stockFilter,
    effectiveSearch,
    showToast,
  ]);

  const handleQuickSelect = (
    mode: 'current_sub_products' | 'all_subs_in_category' | 'only_this_sub'
  ) => {
    if (mode === 'current_sub_products' && activeSubCategory) {
      const nextSubs = {
        ...checkedSubcategories,
        [activeSubCategory.id]: {
          id: activeSubCategory.id,
          slug: activeSubCategory.slug,
          name: activeSubCategory.name,
          categoryId: activeSubCategory.categoryId,
          count: activeSubCategory.count,
        },
      };
      setCheckedSubcategories(nextSubs);
      void syncSelectionFromMultiScope(checkedCategoryIds, nextSubs);
      return;
    }
    if (mode === 'all_subs_in_category' && activeMainCategory) {
      const nextSubs: typeof checkedSubcategories = {};
      for (const sub of activeMainCategory.subcategories) {
        nextSubs[sub.id] = {
          id: sub.id,
          slug: sub.slug,
          name: sub.name,
          categoryId: sub.categoryId,
          count: sub.count,
        };
      }
      setCheckedCategoryIds([]);
      setCheckedSubcategories(nextSubs);
      void syncSelectionFromMultiScope([], nextSubs);
      return;
    }
    if (mode === 'only_this_sub' && activeSubCategory) {
      const nextSubs = {
        [activeSubCategory.id]: {
          id: activeSubCategory.id,
          slug: activeSubCategory.slug,
          name: activeSubCategory.name,
          categoryId: activeSubCategory.categoryId,
          count: activeSubCategory.count,
        },
      };
      setCheckedCategoryIds([]);
      setCheckedSubcategories(nextSubs);
      void syncSelectionFromMultiScope([], nextSubs);
    }
  };

  // Visibility toggle (is_active) for main category
  const handleToggleMainCategoryVisibility = async (cat: MainCategorySection) => {
    const nextActive = cat.isActive === false;
    setIsTogglingVisibility(true);
    try {
      await editMainCategory(cat.id, { isActive: nextActive });
      showToast(
        nextActive
          ? `"${cat.nameBn}" স্টোরফ্রন্টে দৃশ্যমান করা হয়েছে।`
          : `"${cat.nameBn}" স্টোরফ্রন্ট থেকে লুকানো হয়েছে।`,
        'warning',
        { syncPath: manualSyncPath }
      );
      await loadData(1, false, true);
    } catch (err: any) {
      showToast(err?.message || 'ক্যাটাগরি দৃশ্যমানতা পরিবর্তন ব্যর্থ।', 'error');
    } finally {
      setIsTogglingVisibility(false);
    }
  };

  const handleMoveMainCategoryOrder = async (
    cat: MainCategorySection,
    direction: 'up' | 'down'
  ) => {
    const idx = categoriesHierarchy.findIndex((c) => c.id === cat.id);
    if (idx < 0) return;
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= categoriesHierarchy.length) return;
    const targetCat = categoriesHierarchy[targetIdx];
    const currentOrder = cat.sortOrder ?? idx + 1;
    const targetOrder = targetCat.sortOrder ?? targetIdx + 1;

    setIsReorderingCats(true);
    try {
      await editMainCategory(cat.id, { sortOrder: targetOrder });
      await editMainCategory(targetCat.id, { sortOrder: currentOrder });
      showToast('ক্যাটাগরির ক্রম আপডেট হয়েছে।');
      await loadData(1, false, true);
    } catch (err: any) {
      showToast(err?.message || 'ক্যাটাগরি ক্রম পরিবর্তন ব্যর্থ।', 'error');
    } finally {
      setIsReorderingCats(false);
    }
  };

  // Manual drag-and-drop product reorder
  const handleManualProductReorder = async (orderedProductIds: string[]) => {
    if (isReorderingProducts || orderedProductIds.length === 0) return;
    const maxSort = products.reduce(
      (max, p) => Math.max(max, Number(p.sort_order ?? 0)),
      0
    );
    const topBase = Math.max(maxSort, orderedProductIds.length * 10);
    setIsReorderingProducts(true);

    // Optimistic cache update
    const prevPageOne = queryClient.getQueryData<any>(pageOneQueryKey);
    const prevExtra = extraPagesProducts;
    const optimisticMap: Record<string, number> = {};
    orderedProductIds.forEach((id, idx) => {
      optimisticMap[id] = topBase - idx * 10;
    });
    const applyOrderPatch = (list: AdminProductItem[]) =>
      list
        .map((p) =>
          optimisticMap[p.id] !== undefined ? { ...p, sort_order: optimisticMap[p.id] } : p
        )
        .sort((a, b) => (b.sort_order ?? 0) - (a.sort_order ?? 0));

    queryClient.setQueryData<any>(pageOneQueryKey, (old: any) =>
      old?.products ? { ...old, products: applyOrderPatch(old.products) } : old
    );
    setExtraPagesProducts((prev) => applyOrderPatch(prev));

    try {
      const res = await bulkUpdateProductsSortOrder(orderedProductIds, topBase);
      trackD1SyncOutcome(res.d1Sync);
      if (res.success) {
        showSaveResultToast('ম্যানুয়াল অর্ডার সেভ হয়েছে', res.d1Sync);
      } else if (res.partial) {
        const succeededSet = new Set(res.succeededIds || Object.keys(res.orderMap || {}));
        const prevOrderMap = new Map<string, number>();
        for (const p of prevPageOne?.products || []) {
          prevOrderMap.set(p.id, Number(p.sort_order ?? 0));
        }
        for (const p of prevExtra || []) {
          if (!prevOrderMap.has(p.id)) prevOrderMap.set(p.id, Number(p.sort_order ?? 0));
        }
        const reconcilePartial = (list: AdminProductItem[]) =>
          list
            .map((p) => {
              if (succeededSet.has(p.id) && res.orderMap?.[p.id] !== undefined) {
                return { ...p, sort_order: res.orderMap[p.id] };
              }
              if (prevOrderMap.has(p.id)) {
                return { ...p, sort_order: prevOrderMap.get(p.id)! };
              }
              return p;
            })
            .sort((a, b) => (b.sort_order ?? 0) - (a.sort_order ?? 0));
        queryClient.setQueryData<any>(pageOneQueryKey, (old: any) =>
          old?.products ? { ...old, products: reconcilePartial(old.products) } : old
        );
        setExtraPagesProducts((prev) => reconcilePartial(prev));
        const committedCount = res.succeededIds?.length ?? Object.keys(res.orderMap || {}).length;
        const failedCount = res.failedIds?.length ?? Math.max(0, orderedProductIds.length - committedCount);
        showToast(
          res.error ||
            `${toBengaliNumber(committedCount)}টি প্রোডাক্টের অর্ডার সেভ হয়েছে, ${toBengaliNumber(failedCount)}টি ব্যর্থ হয়েছে। তালিকা রিফ্রেশ করা হচ্ছে...`,
          'error'
        );
        await loadData(1, false, true);
      } else {
        queryClient.setQueryData(pageOneQueryKey, prevPageOne);
        setExtraPagesProducts(prevExtra);
        showToast(res.error || 'ম্যানুয়াল অর্ডার সেভ করা যায়নি।', 'error');
      }
    } finally {
      setIsReorderingProducts(false);
    }
  };

  // Inline table cell edit with optimistic update + rollback
  const handleInlineProductUpdate = async (
    product: AdminProductItem,
    patch: { reseller_price?: number; regular_price?: number; stock_quantity?: number }
  ): Promise<boolean> => {
    const prevValues = {
      reseller_price: product.reseller_price,
      regular_price: product.regular_price,
      stock_quantity: product.stock_quantity,
    };

    const applyLocalPatch = (vals: Partial<AdminProductItem>) => {
      queryClient.setQueryData<any>(pageOneQueryKey, (old: any) =>
        old?.products
          ? {
              ...old,
              products: old.products.map((p: AdminProductItem) =>
                p.id === product.id ? { ...p, ...vals } : p
              ),
            }
          : old
      );
      setExtraPagesProducts((prev) =>
        prev.map((p) => (p.id === product.id ? { ...p, ...vals } : p))
      );
    };

    applyLocalPatch(patch);

    const payload: ProductFormData = {
      name: product.name,
      code: product.code || '',
      main_category_id: product.main_category_id || product.categoryId || '',
      main_category_name: product.main_category_name || product.category_name || '',
      subcategory_id: product.subcategory_id || product.subcategoryId || '',
      subcategory_name: product.subcategory_name || product.sub_category || '',
      description: product.description || '',
      reseller_price: patch.reseller_price ?? product.reseller_price,
      regular_price: patch.regular_price ?? product.regular_price,
      stock_quantity: patch.stock_quantity ?? (product.stock_quantity ?? 0),
      stock_status:
        (patch.stock_quantity ?? (product.stock_quantity ?? 0)) <= 0
          ? 'out_of_stock'
          : (patch.stock_quantity ?? (product.stock_quantity ?? 0)) <= 5
          ? 'low_stock'
          : 'in_stock',
      image_url: product.image_url,
      gallery: product.gallery || [],
      sizes: product.sizes || [],
      colors: product.colors || [],
      unit: product.unit || 'Piece',
      is_active: product.is_active,
      is_new_post: Boolean(product.is_new_post ?? product.is_new),
      is_boosting: Boolean(product.is_boosting),
      is_top_selling: Boolean(product.is_top_selling),
      is_verified: Boolean(product.is_verified),
      sort_order: product.sort_order ?? 0,
    };

    const res = await updateProduct(product.id, payload);
    if (res.error || !res.product) {
      applyLocalPatch(prevValues);
      showToast(`আপডেট ব্যর্থ: ${res.error || 'অজানা সমস্যা'}`, 'error');
      return false;
    }
    trackD1SyncOutcome(res.d1Sync);
    showSaveResultToast('পরিবর্তন সংরক্ষিত হয়েছে!', res.d1Sync);
    return true;
  };

  // Product Add / Edit / Clone Handlers
  const handleOpenAddProduct = () => {
    editFetchSeqRef.current++;
    setIsCloningProduct(false);
    setCloneSourceId(null);
    setIsFetchingEditProduct(false);
    setEditLoadError(null);
    setSplitPartialRemainingUrls(null);
    setEditingProduct(null);
    setFormError(undefined);
    setCreatedCategoryForProductForm(null);
    setIsProductFormOpen(true);
  };

  const handleCloneProduct = async (product: AdminProductItem) => {
    const seq = ++editFetchSeqRef.current;
    setIsCloningProduct(true);
    setCloneSourceId(product.id);
    setEditingProduct({ ...product, id: '', code: '', name: `${product.name} (Copy)` });
    setEditLoadError(null);
    setSplitPartialRemainingUrls(null);
    setIsFetchingEditProduct(true);
    setFormError(undefined);
    setCreatedCategoryForProductForm(null);
    setIsProductFormOpen(true);
    try {
      const detail = await fetchAdminProductById(product.id);
      if (seq === editFetchSeqRef.current) {
        if (detail.product) {
          setEditingProduct({
            ...detail.product,
            id: '',
            code: '',
            name: `${detail.product.name} (Copy)`,
          });
          setEditLoadError(null);
        } else {
          const errMsg = detail.error || 'ক্লোন করার জন্য প্রোডাক্টের সম্পূর্ণ তথ্য লোড করা যায়নি।';
          setEditLoadError(errMsg);
          showToast(errMsg, 'error');
        }
      }
    } finally {
      if (seq === editFetchSeqRef.current) setIsFetchingEditProduct(false);
    }
  };

  const handleOpenEditProduct = async (product: AdminProductItem) => {
    const seq = ++editFetchSeqRef.current;
    setIsCloningProduct(false);
    setCloneSourceId(null);
    setEditingProduct(product);
    setEditLoadError(null);
    setSplitPartialRemainingUrls(null);
    setIsFetchingEditProduct(true);
    setFormError(undefined);
    setCreatedCategoryForProductForm(null);
    setIsProductFormOpen(true);
    try {
      const detail = await fetchAdminProductById(product.id);
      if (seq === editFetchSeqRef.current) {
        if (detail.product) {
          setEditingProduct(detail.product);
          setEditLoadError(null);
        } else {
          const errMsg = detail.error || 'প্রোডাক্টের সম্পূর্ণ তথ্য ডাটাবেজ থেকে লোড করা যায়নি।';
          setEditLoadError(errMsg);
          showToast(errMsg, 'error');
        }
      }
    } finally {
      if (seq === editFetchSeqRef.current) setIsFetchingEditProduct(false);
    }
  };

  const handleProductFormSubmit = async (formData: ProductFormData): Promise<boolean> => {
    setIsSubmitting(true);
    setFormError(undefined);

    const isExistingEdit = Boolean(editingProduct && editingProduct.id && !isCloningProduct);

    if (isExistingEdit && editingProduct) {
      const res = await updateProduct(editingProduct.id, formData);
      setIsSubmitting(false);
      if (!res.error && res.product) {
        const savedProd = res.product;
        setExtraPagesProducts((prev) =>
          prev.map((p) =>
            p.id === savedProd.id
              ? { ...p, ...savedProd, image_url: getThumbnailProductImageUrl(savedProd.image_url, 400) }
              : p
          )
        );
        setIsProductFormOpen(false);
        trackD1SyncOutcome(res.d1Sync);
        showSaveResultToast('প্রোডাক্ট সফলভাবে আপডেট করা হয়েছে!', res.d1Sync);
        logAdminProductActivity({
          type: 'edit',
          productName: savedProd.name,
          productId: savedProd.id,
          categoryName: savedProd.main_category_name,
          actorRole,
        });
        updateUrlParams(selectedCategory, selectedSubcategory, savedProd.id);
        await loadData(1, false, true);
        return true;
      }
      setFormError(res.error || 'প্রোডাক্ট সেভ করতে ব্যর্থ হয়েছে');
      return false;
    }

    if (
      formData.split_gallery_as_serial_products &&
      formData.gallery &&
      formData.gallery.length > 1
    ) {
      const {
        split_gallery_as_serial_products: _ignoreFlag,
        serial_codes: previewSerialCodes,
        ...baseForm
      } = formData;
      const galleryList = Array.from(
        new Set(
          formData.gallery
            .map((u) => normalizeProductSourceImageUrl(String(u || '').trim()) || String(u || '').trim())
            .filter(Boolean)
        )
      );
      let allocatedCodes =
        Array.isArray(previewSerialCodes) &&
        previewSerialCodes.length === galleryList.length &&
        new Set(previewSerialCodes.map((c) => String(c || '').trim().toUpperCase()).filter(Boolean)).size ===
          galleryList.length
          ? previewSerialCodes.map((c) => String(c).trim())
          : [];
      if (allocatedCodes.length !== galleryList.length) {
        try {
          allocatedCodes = await fetchNextSerialProductCodeBatch(
            galleryList.length,
            baseForm.code?.trim() || undefined
          );
        } catch {
          allocatedCodes = [];
        }
      }
      const bulkItems: ProductFormData[] = buildSerialSplitProductPayloads(
        baseForm,
        galleryList,
        allocatedCodes
      );
      const res = await createBulkProducts(bulkItems);
      setIsSubmitting(false);
      const inserted = res.products || [];
      const failedCount = res.failedCount || 0;
      const skippedCount = res.skippedDuplicates || 0;
      const isFullSuccess =
        !res.error &&
        failedCount === 0 &&
        skippedCount === 0 &&
        inserted.length === bulkItems.length;

      if (inserted.length > 0) {
        trackD1SyncOutcome(res.d1Sync);
        await loadData(1, false, true);
      }

      if (isFullSuccess) {
        setSplitPartialRemainingUrls(null);
        setIsProductFormOpen(false);
        setIsCloningProduct(false);
        setCloneSourceId(null);
        showSaveResultToast(
          `${toBengaliNumber(inserted.length)}টি প্রোডাক্ট সিরিয়াল SKU সহ যুক্ত হয়েছে!`,
          res.d1Sync
        );
        return true;
      }

      const insertedImgSet = new Set(
        inserted.map((p) => normalizeProductSourceImageUrl(p.image_url)).filter(Boolean)
      );
      const remainingUrls = galleryList.filter(
        (u) => !insertedImgSet.has(normalizeProductSourceImageUrl(u))
      );
      if (remainingUrls.length > 0 && remainingUrls.length < galleryList.length) {
        setSplitPartialRemainingUrls({ urls: remainingUrls, nonce: Date.now() });
      }

      const detailParts: string[] = [];
      if (inserted.length > 0) detailParts.push(`তৈরি হয়েছে: ${toBengaliNumber(inserted.length)}টি`);
      if (skippedCount > 0) detailParts.push(`ডুপ্লিকেট স্কিপ: ${toBengaliNumber(skippedCount)}টি`);
      if (failedCount > 0) detailParts.push(`ব্যর্থ: ${toBengaliNumber(failedCount)}টি`);
      setFormError(
        `${res.error || 'সবগুলো সিরিয়াল প্রোডাক্ট সফলভাবে তৈরি হয়নি।'}${
          detailParts.length > 0 ? ` (${detailParts.join(', ')})` : ''
        }${
          remainingUrls.length > 0 && remainingUrls.length < galleryList.length
            ? ' — শুধু অসংরক্ষিত ছবিগুলো ফর্মে রাখা হয়েছে, পুনরায় চেষ্টা করুন।'
            : ''
        }`
      );
      return false;
    }

    const {
      split_gallery_as_serial_products: _ignoreFlag,
      serial_codes: _ignoreSerialCodes,
      ...cleanForm
    } = formData;
    const res = await createProduct(cleanForm);
    setIsSubmitting(false);
    if (!res.error && res.product) {
      setIsProductFormOpen(false);
      setIsCloningProduct(false);
      setCloneSourceId(null);
      trackD1SyncOutcome(res.d1Sync);
      showSaveResultToast('নতুন প্রোডাক্ট যুক্ত করা হয়েছে!', res.d1Sync);
      logAdminProductActivity({
        type: 'add',
        productName: res.product.name,
        productId: res.product.id,
        categoryName: res.product.main_category_name,
        actorRole,
      });
      updateUrlParams(selectedCategory, selectedSubcategory, res.product.id);
      await loadData(1, false, true);
      return true;
    }
    setFormError(res.error || 'নতুন প্রোডাক্ট যুক্ত করতে ব্যর্থ হয়েছে');
    return false;
  };

  const handleToggleProductStatus = async (product: AdminProductItem) => {
    const originalStatus = product.is_active;
    const applyLocalStatus = (nextActive: boolean) => {
      queryClient.setQueryData<any>(pageOneQueryKey, (old: any) =>
        old?.products
          ? {
              ...old,
              products: old.products.map((p: AdminProductItem) =>
                p.id === product.id ? { ...p, is_active: nextActive } : p
              ),
            }
          : old
      );
      setExtraPagesProducts((prev) =>
        prev.map((p) => (p.id === product.id ? { ...p, is_active: nextActive } : p))
      );
    };
    applyLocalStatus(!originalStatus);
    const res = await toggleProductStatus(product.id, originalStatus);
    if (!res.success) {
      applyLocalStatus(originalStatus);
      showToast('স্ট্যাটাস পরিবর্তন ব্যর্থ হয়েছে', 'error');
    } else {
      trackD1SyncOutcome(res.d1Sync);
      showSaveResultToast(
        `প্রোডাক্ট স্ট্যাটাস ${!originalStatus ? 'সক্রিয়' : 'নিষ্ক্রিয়'} করা হয়েছে।`,
        res.d1Sync
      );
    }
  };

  const handleDeleteProduct = (product: AdminProductItem) => {
    setConfirmModal({
      title: 'প্রোডাক্ট ডিলিট করুন',
      message: `আপনি কি নিশ্চিত যে "${product.name}" প্রোডাক্টটি স্থায়ীভাবে ডিলিট করতে চান?`,
      onConfirm: async () => {
        const res = await deleteProduct(product.id);
        if (res.success) {
          queryClient.setQueryData<any>(pageOneQueryKey, (old: any) =>
            old?.products
              ? {
                  ...old,
                  products: old.products.filter((p: AdminProductItem) => p.id !== product.id),
                  totalCount: Math.max(0, Number(old.totalCount || 0) - 1),
                }
              : old
          );
          setExtraPagesProducts((prev) => prev.filter((p) => p.id !== product.id));
          setSelectedProductIds((prev) => prev.filter((id) => id !== product.id));
          trackD1SyncOutcome(res.d1Sync);
          showSaveResultToast('প্রোডাক্ট মুছে ফেলা হয়েছে।', res.d1Sync);
          logAdminProductActivity({
            type: 'delete',
            productName: product.name,
            productId: product.id,
            actorRole,
          });
          await loadData(1, false, true);
        } else {
          showToast(`ডিলিট করতে ব্যর্থ: ${res.error}`, 'error');
        }
      },
    });
  };

  // Helper to process BulkOperationReport consistently
  const handleBulkReportResult = async (
    opLabel: string,
    res: {
      success: boolean;
      updatedCount?: number;
      deletedCount?: number;
      movedCount?: number;
      report: BulkOperationReport;
      d1Sync?: ProductEventSyncOutcome;
      error?: string;
    }
  ) => {
    trackD1SyncOutcome(res.d1Sync);
    const succeeded = res.report.succeededIds.length;
    const failedIds = res.report.failedItems.map((f) => f.id);
    if (failedIds.length > 0) {
      setBulkResultReport({ operation: opLabel, report: res.report });
      setSelectedProductIds(failedIds);
      showToast(
        `${opLabel}: ${toBengaliNumber(succeeded)} টি সফল, ${toBengaliNumber(failedIds.length)} টি ব্যর্থ।`,
        'error'
      );
      if (succeeded > 0) await loadData(1, false, true);
    } else if (res.success) {
      setBulkResultReport(null);
      setSelectedProductIds([]);
      setCheckedCategoryIds([]);
      setCheckedSubcategories({});
      showSaveResultToast(`${opLabel}: ${toBengaliNumber(succeeded)} টি সফলভাবে আপডেট হয়েছে।`, res.d1Sync);
      await loadData(1, false, true);
    } else {
      showToast(`${opLabel} ব্যর্থ: ${res.error || 'অজানা সমস্যা'}`, 'error');
    }
  };

  const handleBulkFlagsConfirm = async (flags: BulkFlagsPatch) => {
    if (bulkActionProcessing || selectedProductIds.length === 0) return;
    setBulkActionProcessing(true);
    try {
      const res = await bulkUpdateProductsFlags(selectedProductIds, flags);
      setActiveBulkDialog(null);
      await handleBulkReportResult('বাল্ক ফ্ল্যাগ', res);
    } finally {
      setBulkActionProcessing(false);
    }
  };

  const handleBulkPricingConfirm = async (opts: {
    target: BulkPriceTarget;
    mode: BulkPriceMode;
    value: number;
    roundEnding?: number | null;
  }) => {
    if (bulkActionProcessing || selectedProductIds.length === 0) return;
    setBulkActionProcessing(true);
    try {
      const res = await bulkUpdateProductsPricing(selectedProductIds, opts);
      setActiveBulkDialog(null);
      await handleBulkReportResult('বাল্ক দাম আপডেট', res);
    } finally {
      setBulkActionProcessing(false);
    }
  };

  const handleBulkStockConfirm = async (opts: { mode: 'set' | 'adjust'; value: number }) => {
    if (bulkActionProcessing || selectedProductIds.length === 0) return;
    setBulkActionProcessing(true);
    try {
      const res = await bulkUpdateProductsStock(selectedProductIds, opts);
      setActiveBulkDialog(null);
      await handleBulkReportResult('বাল্ক স্টক আপডেট', res);
    } finally {
      setBulkActionProcessing(false);
    }
  };

  const handleBulkMoveTrigger = (productIds: string[]) => {
    setMoveModalAffectedIds(productIds);
    setMoveModalSourceCategoryName(
      scopeChips.length > 0 ? scopeChips.map((c) => c.label).join(', ') : 'চিহ্নিত প্রোডাক্টসমূহ'
    );
    setMoveModalIsDeleteAction(false);
    setDeletingCatTarget(null);
    setIsCategoryMoveModalOpen(true);
  };

  const handleBulkStatusUpdateTrigger = async (productIds: string[], isActive: boolean) => {
    if (bulkActionProcessing || productIds.length === 0) return;
    setBulkActionProcessing(true);
    try {
      const res = await bulkUpdateProductsStatus(productIds, isActive);
      await handleBulkReportResult(isActive ? 'স্ট্যাটাস সক্রিয়' : 'স্ট্যাটাস নিষ্ক্রিয়', res);
    } finally {
      setBulkActionProcessing(false);
    }
  };

  const handleMoveProductPlacement = async (
    product: AdminProductItem,
    placement: 'top' | 'bottom'
  ) => {
    const res = await updateProductPlacement(product.id, placement);
    if (res.success) {
      trackD1SyncOutcome(res.d1Sync);
      showSaveResultToast(
        placement === 'top'
          ? `"${product.name}" সবার প্রথমে সেট করা হয়েছে।`
          : `"${product.name}" সবার শেষে সেট করা হয়েছে।`,
        res.d1Sync
      );
      await loadData();
    } else {
      showToast(`অবস্থান পরিবর্তন ব্যর্থ: ${res.error}`, 'error');
    }
  };

  const handleBulkMovePlacement = async (productIds: string[], placement: 'top' | 'bottom') => {
    if (bulkActionProcessing || productIds.length === 0) return;
    setBulkActionProcessing(true);
    try {
      const res = await bulkUpdateProductsPlacement(productIds, placement);
      if (res.success) {
        trackD1SyncOutcome(res.d1Sync);
        setSelectedProductIds([]);
        showSaveResultToast(
          placement === 'top'
            ? `${toBengaliNumber(res.updatedCount)} টি প্রোডাক্ট সবার প্রথমে নেওয়া হয়েছে।`
            : `${toBengaliNumber(res.updatedCount)} টি প্রোডাক্ট সবার শেষে নেওয়া হয়েছে।`,
          res.d1Sync
        );
        await loadData();
      } else {
        showToast(`অবস্থান পরিবর্তন ব্যর্থ: ${res.error}`, 'error');
      }
    } finally {
      setBulkActionProcessing(false);
    }
  };

  const handleBulkSyncSizes = (productIds: string[]) => {
    if (!productIds.length) return;
    setConfirmModal({
      title: 'বিবরণ থেকে অটো-সাইজ আপডেট করুন',
      message: `সিলেক্ট করা ${toBengaliNumber(productIds.length)}টি প্রোডাক্টের বিবরণ থেকে সাইজ বের করে ডাটাবেজে সেভ করা হবে।`,
      confirmLabel: 'সাইজ আপডেট করুন',
      processingLabel: 'আপডেট হচ্ছে...',
      confirmVariant: 'primary',
      onConfirm: async () => {
        const res = await bulkSyncProductsSizesFromDescription(productIds);
        if (res.success) {
          trackD1SyncOutcome(res.d1Sync);
          setSelectedProductIds([]);
          showSaveResultToast(
            `${toBengaliNumber(res.updatedCount)}টি প্রোডাক্টের সাইজ আপডেট হয়েছে।`,
            res.d1Sync
          );
          await loadData(1, false, true);
        } else {
          showToast(`সাইজ আপডেট ব্যর্থ: ${res.error}`, 'error');
        }
      },
    });
  };

  const handleBulkDeleteTrigger = (productIds: string[]) => {
    if (!canBulkDelete) {
      showToast('আপনার বাল্ক প্রোডাক্ট ডিলিট করার অনুমতি নেই।', 'error');
      return;
    }
    setConfirmModal({
      title: 'একাধিক প্রোডাক্ট ডিলিট করুন',
      message: `আপনি কি নিশ্চিত যে এই ${toBengaliNumber(productIds.length)} টি প্রোডাক্ট একসাথে ডিলিট করতে চান?`,
      onConfirm: async () => {
        const res = await bulkDeleteProducts(productIds);
        await handleBulkReportResult('বাল্ক ডিলিট', res);
      },
    });
  };

  const handleNormalizeSkusTrigger = (mode: 'duplicates_only' | 'all_fresh') => {
    setConfirmModal({
      title: mode === 'all_fresh' ? 'সব SKU নতুন সিরিয়ালে সাজান' : 'ডুপ্লিকেট SKU সিরিয়াল করুন',
      message:
        mode === 'all_fresh'
          ? `লোড করা ${toBengaliNumber(products.length)}টি প্রোডাক্টে নতুন সিরিয়াল SKU সেট করা হবে।`
          : 'ডুপ্লিকেট ও কোডবিহীন প্রোডাক্টগুলোতে নতুন সিরিয়াল SKU বসানো হবে।',
      confirmLabel: 'সিরিয়াল SKU আপডেট করুন',
      processingLabel: 'আপডেট হচ্ছে...',
      confirmVariant: 'primary',
      onConfirm: async () => {
        const res = await normalizeCatalogProductSkusToSerial(products, {
          mode,
          startCode: mode === 'all_fresh' ? 'PRD-1001' : undefined,
        });
        if (res.success) {
          trackD1SyncOutcome(res.d1Sync);
          showSaveResultToast(
            res.updatedCount > 0
              ? `${toBengaliNumber(res.updatedCount)}টি SKU সিরিয়াল করা হয়েছে।`
              : 'সব SKU ইতোমধ্যে ইউনিক রয়েছে।',
            res.d1Sync
          );
          await loadData();
        } else {
          showToast(`SKU আপডেট ব্যর্থ: ${res.error}`, 'error');
        }
      },
    });
  };

  // Category CRUD Handlers
  const handleOpenCreateMainCat = () => {
    categoryModalOpenedFromProductFormRef.current = false;
    setEditingMainCat(null);
    setEditingSubCat(null);
    setTargetMainCatIdForSub(undefined);
    setCategoryFormMode('create-main');
    setIsCategoryFormOpen(true);
  };

  const handleOpenCreateMainCatFromProductForm = () => {
    categoryModalOpenedFromProductFormRef.current = true;
    setEditingMainCat(null);
    setEditingSubCat(null);
    setCategoryFormMode('create-main');
    setTargetMainCatIdForSub(undefined);
    setIsCategoryFormOpen(true);
  };

  const handleOpenCreateSubCat = (mainCatId: string) => {
    categoryModalOpenedFromProductFormRef.current = false;
    setEditingMainCat(null);
    setEditingSubCat(null);
    setCategoryFormMode('create-sub');
    setTargetMainCatIdForSub(mainCatId);
    setIsCategoryFormOpen(true);
  };

  const handleOpenEditMainCat = (cat: MainCategorySection) => {
    categoryModalOpenedFromProductFormRef.current = false;
    setCategoryFormMode('edit-main');
    setEditingMainCat(cat);
    setIsCategoryFormOpen(true);
  };

  const handleOpenEditSubCat = (sub: SubCategoryItem) => {
    categoryModalOpenedFromProductFormRef.current = false;
    setCategoryFormMode('edit-sub');
    setEditingSubCat(sub);
    setIsCategoryFormOpen(true);
  };

  const handleDeleteMainCatTrigger = async (cat: MainCategorySection) => {
    const matchedIdsSet = new Set<string>(
      products.filter((p) => p.main_category_id === cat.id).map((p) => p.id)
    );
    try {
      const uuids = findMatchingCategoryUuids(cat.id);
      const orParts: string[] = [];
      if (uuids.length > 0) orParts.push(`category_id.in.(${uuids.join(',')})`);
      orParts.push(`slug.ilike.%__cat__${cat.id}--%`);
      const { data: dbMatches } = await supabase
        .from('products')
        .select('id')
        .or(orParts.join(','))
        .limit(500);
      if (Array.isArray(dbMatches)) {
        dbMatches.forEach((row: any) => row?.id && matchedIdsSet.add(String(row.id)));
      }
    } catch {
      // ignore
    }

    const matchingIds = Array.from(matchedIdsSet);
    if (matchingIds.length > 0) {
      setMoveModalAffectedIds(matchingIds);
      setMoveModalSourceCategoryName(cat.nameBn);
      setMoveModalIsDeleteAction(true);
      setDeletingCatTarget({ type: 'main', cat });
      setIsCategoryMoveModalOpen(true);
    } else {
      setConfirmModal({
        title: 'ক্যাটাগরি ডিলিট করুন',
        message: `আপনি কি নিশ্চিত যে "${cat.nameBn}" ক্যাটাগরি ডিলিট করতে চান?`,
        onConfirm: async () => {
          await deleteMainCategory(cat.id);
          showToast('ক্যাটাগরি সফলভাবে ডিলিট করা হয়েছে।');
          await loadData(1, false, true);
        },
      });
    }
  };

  const handleDeleteSubCatTrigger = async (sub: SubCategoryItem) => {
    const matchedIdsSet = new Set<string>(
      products
        .filter((p) => p.subcategory_id === sub.id || p.subcategory_id === sub.slug)
        .map((p) => p.id)
    );
    try {
      const uuids = findMatchingCategoryUuids(undefined, sub.id || sub.slug);
      const orParts: string[] = [];
      if (uuids.length > 0) orParts.push(`category_id.in.(${uuids.join(',')})`);
      if (sub.id) orParts.push(`slug.ilike.%--${sub.id}%`);
      if (sub.slug && sub.slug !== sub.id) orParts.push(`slug.ilike.%--${sub.slug}%`);
      if (orParts.length > 0) {
        const { data: dbMatches } = await supabase
          .from('products')
          .select('id')
          .or(orParts.join(','))
          .limit(500);
        if (Array.isArray(dbMatches)) {
          dbMatches.forEach((row: any) => row?.id && matchedIdsSet.add(String(row.id)));
        }
      }
    } catch {
      // ignore
    }

    const matchingIds = Array.from(matchedIdsSet);
    if (matchingIds.length > 0) {
      setMoveModalAffectedIds(matchingIds);
      setMoveModalSourceCategoryName(`${sub.categoryName} › ${sub.name}`);
      setMoveModalIsDeleteAction(true);
      setDeletingCatTarget({ type: 'sub', cat: sub });
      setIsCategoryMoveModalOpen(true);
    } else {
      setConfirmModal({
        title: 'সাব-ক্যাটাগরি ডিলিট করুন',
        message: `আপনি কি নিশ্চিত যে "${sub.name}" সাব-ক্যাটাগরি ডিলিট করতে চান?`,
        onConfirm: async () => {
          await deleteSubCategory(sub.categoryId, sub.id);
          showToast('সাব-ক্যাটাগরি সফলভাবে ডিলিট করা হয়েছে।');
          await loadData(1, false, true);
        },
      });
    }
  };

  const handleConfirmMoveModal = async (targetMainCatId: string, targetSubCatId: string) => {
    setIsSubmitting(true);
    const moveRes = await bulkMoveProductsCategory(
      moveModalAffectedIds,
      targetMainCatId,
      targetSubCatId,
      categoriesHierarchy
    );
    trackD1SyncOutcome(moveRes.d1Sync);
    setIsSubmitting(false);

    const failedIds = moveRes.report.failedItems.map((i) => i.id);
    if (failedIds.length > 0) {
      setBulkResultReport({ operation: 'ক্যাটাগরি মুভ', report: moveRes.report });
      setSelectedProductIds(failedIds);
      showToast(
        moveModalIsDeleteAction
          ? `সব প্রোডাক্ট সরানো যায়নি, নিরাপত্তার জন্য ক্যাটাগরি ডিলিট করা হয়নি।`
          : `${toBengaliNumber(moveRes.movedCount)} টি সফল, ${toBengaliNumber(failedIds.length)} টি ব্যর্থ।`,
        'error'
      );
      if (moveRes.movedCount > 0) await loadData(1, false, true);
      return;
    }

    if (moveRes.success) {
      setBulkResultReport(null);
      if (moveModalIsDeleteAction && deletingCatTarget) {
        if (deletingCatTarget.type === 'main') {
          await deleteMainCategory(deletingCatTarget.cat.id);
        } else {
          await deleteSubCategory(deletingCatTarget.cat.categoryId, deletingCatTarget.cat.id);
        }
        showToast('প্রোডাক্ট স্থানান্তরিত করে ক্যাটাগরি ডিলিট করা হয়েছে।');
      } else {
        showSaveResultToast(
          `${toBengaliNumber(moveRes.movedCount)} টি প্রোডাক্ট স্থানান্তরিত হয়েছে।`,
          moveRes.d1Sync
        );
      }
      setIsCategoryMoveModalOpen(false);
      setDeletingCatTarget(null);
      setSelectedProductIds([]);
      setCheckedCategoryIds([]);
      setCheckedSubcategories({});
      await loadData(1, false, true);
    }
  };

  const lastPublishLabel = cacheStatus?.lastSyncAt
    ? formatRelativeTimeBn(cacheStatus.lastSyncAt)
    : null;

  return (
    <div className="space-y-4 font-sans pb-16">
      {/* Toast Notification (supports success / warning / error + sync link) */}
      {toastMessage && (
        <div
          role={toastMessage.type === 'error' ? 'alert' : 'status'}
          className={`fixed top-16 right-4 sm:right-6 z-[110] max-w-md px-4 py-3 rounded-xl shadow-lg flex items-center gap-2 text-xs font-medium border ${
            toastMessage.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/95 border-emerald-200 dark:border-emerald-900/60 text-emerald-900 dark:text-emerald-200'
              : toastMessage.type === 'warning'
              ? 'bg-amber-50 dark:bg-amber-950/95 border-amber-300 dark:border-amber-800 text-amber-950 dark:text-amber-100'
              : 'bg-rose-50 dark:bg-rose-950/95 border-rose-200 dark:border-rose-900/60 text-rose-900 dark:text-rose-200'
          }`}
        >
          {toastMessage.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          ) : toastMessage.type === 'warning' ? (
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
          )}
          <span className="leading-snug">{toastMessage.text}</span>
          {toastMessage.syncPath && (
            <Link
              to={toastMessage.syncPath}
              className="ml-1 underline font-bold whitespace-nowrap hover:opacity-80"
            >
              Sync পেজ
            </Link>
          )}
        </div>
      )}

      {/* Pending D1 Sync Retry Banner */}
      {pendingD1SyncFailure && pendingD1SyncFailure.failedIds.length > 0 && (
        <div className="bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-900/60 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">
                Supabase সেভ আছে, তবে {toBengaliNumber(pendingD1SyncFailure.failedIds.length)}টি প্রোডাক্টের D1 সিঙ্ক ব্যর্থ হয়েছে
              </div>
              <div className="text-[11px] opacity-90">{pendingD1SyncFailure.error}</div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <GlassButton
              type="button"
              disabled={retryingD1Sync}
              onClick={handleRetryPendingD1Sync}
              className="min-h-[36px] px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold cursor-pointer disabled:opacity-60"
             material="tinted" tint={0.5}>
              {retryingD1Sync ? 'রিট্রাই হচ্ছে...' : 'Retry Sync'}
            </GlassButton>
            <GlassButton
              type="button"
              onClick={() => setPendingD1SyncFailure(null)}
              className="p-1.5 rounded-lg hover:bg-amber-200/50 cursor-pointer"
             tint={0.5}>
              <X className="w-4 h-4" />
            </GlassButton>
          </div>
        </div>
      )}

      {/* STUDIO PAGE HEADER (with Last Storefront Publish Time) */}
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-4 sm:p-5 rounded-xl flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-10 h-10 rounded-[10px] bg-orange-50 dark:bg-orange-950/50 border border-orange-200/80 dark:border-orange-900/60 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
            <Package className="w-5 h-5" strokeWidth={1.6} />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg font-bold text-zinc-900 dark:text-zinc-100 tracking-tight truncate">
              ক্যাটাগরি-ফার্স্ট প্রোডাক্ট স্টুডিও
            </h1>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              <span>ইমেজ ক্যাটাগরি নেভিগেশন, মাল্টি-সাব-ক্যাটাগরি বাল্ক এডিট ও ক্রম নিয়ন্ত্রণ</span>
              <Link
                to={manualSyncPath}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#104b98] dark:text-blue-400 hover:underline"
              >
                <Clock className="w-3.5 h-3.5" />
                <span>
                  {lastPublishLabel
                    ? `শেষ পাবলিশ: ${lastPublishLabel}`
                    : 'Manual Sync স্ট্যাটাস দেখুন'}
                </span>
              </Link>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <GlassButton
            type="button"
            onClick={handleRefresh}
            disabled={refreshing || isFetchingPageOne}
            className="min-h-[40px] px-3.5 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700 rounded-[10px] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
           material="tinted" tint={0.5}>
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing || isFetchingPageOne ? 'animate-spin text-[#c2410c]' : ''}`} />
            <span>রিফ্রেশ</span>
          </GlassButton>

          {canManageCategoryGroups && (
            <GlassButton
              type="button"
              onClick={() => setIsCategoryGroupsOpen(true)}
              className="min-h-[40px] px-3.5 bg-orange-50 dark:bg-orange-950/30 hover:bg-orange-100 dark:hover:bg-orange-950/50 text-[#c2410c] dark:text-orange-400 border border-orange-200 dark:border-orange-900/60 rounded-[10px] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
             material="tinted" tint={0.5}>
              <FolderKanban className="w-3.5 h-3.5" />
              <span>
                গ্রুপ
                {categoryGroups.length > 0 ? ` (${toBengaliNumber(categoryGroups.length)})` : ''}
              </span>
            </GlassButton>
          )}

          {canBulkImport && (
            <GlassButton
              type="button"
              onClick={() => setIsBulkImportOpen(true)}
              className="min-h-[40px] px-3.5 bg-zinc-900 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-900 rounded-[10px] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
             material="tinted" tint={0.5}>
              <Upload className="w-3.5 h-3.5 text-orange-400 dark:text-[#c2410c]" />
              <span>বাল্ক ইমপোর্ট</span>
            </GlassButton>
          )}

          <GlassButton
            type="button"
            onClick={handleOpenAddProduct}
            className="min-h-[40px] px-4 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
           material="tinted" tint={0.5}>
            <Plus className="w-4 h-4" />
            <span>নতুন প্রোডাক্ট</span>
          </GlassButton>
        </div>
      </div>

      {/* BULK PARTIAL/FAILURE REPORT */}
      {bulkResultReport && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-rose-800 dark:text-rose-200 font-semibold">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>
                {bulkResultReport.operation} রিপোর্ট: সফল {toBengaliNumber(bulkResultReport.report.succeededIds.length)} টি, ব্যর্থ {toBengaliNumber(bulkResultReport.report.failedItems.length)} টি (মোট {toBengaliNumber(bulkResultReport.report.totalRequested)} টি)
              </span>
            </div>
            <div className="flex items-center gap-2">
              <GlassButton
                type="button"
                onClick={() => {
                  const idsText = bulkResultReport.report.failedItems.map((f) => f.id).join('\n');
                  void navigator.clipboard
                    ?.writeText(idsText)
                    .then(() => showToast('ব্যর্থ আইডিগুলো কপি করা হয়েছে।'));
                }}
                className="min-h-[34px] px-3 rounded-lg bg-white dark:bg-zinc-900 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-semibold inline-flex items-center gap-1 cursor-pointer"
               material="tinted" tint={0.5}>
                <Copy className="w-3.5 h-3.5" />
                <span>ব্যর্থ আইডি কপি করুন</span>
              </GlassButton>
              <GlassButton
                type="button"
                onClick={() => setBulkResultReport(null)}
                className="p-1.5 text-rose-600 rounded-lg hover:bg-rose-100 cursor-pointer"
               tint={0.5}>
                <X className="w-4 h-4" />
              </GlassButton>
            </div>
          </div>
          <div className="max-h-36 overflow-y-auto rounded-lg bg-white/80 dark:bg-zinc-950/60 border border-rose-200/70 divide-y divide-rose-100 dark:divide-rose-900/40">
            {bulkResultReport.report.failedItems.slice(0, 50).map((item) => (
              <div key={item.id} className="px-3 py-1.5 flex items-start justify-between gap-3 text-[11px]">
                <span className="font-mono text-zinc-800 dark:text-zinc-200 shrink-0">{item.id}</span>
                <span className="text-rose-700 dark:text-rose-300 text-right">{item.reason}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 0. CANONICAL SCOPE BREADCRUMB & DROPDOWN SELECTOR */}
      <nav
        aria-label="প্রোডাক্ট স্কোপ নেভিগেশন"
        className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-2.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 text-xs"
      >
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <GlassButton
            type="button"
            onClick={() => handleSelectCategory('all')}
            className={`min-h-[32px] px-2.5 rounded-lg font-semibold transition-colors cursor-pointer ${
              selectedCategory === 'all'
                ? 'bg-[#c2410c] text-white'
                : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-800'
            }`}
           material="tinted" tint={0.5}>
            সব ক্যাটাগরি
          </GlassButton>

          {selectedCategory === 'uncategorized' && (
            <>
              <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              <span className="inline-flex items-center gap-1 min-h-[32px] px-2.5 rounded-lg bg-[#c2410c] text-white font-semibold">
                <span>অশ্রেণীভুক্ত</span>
                <GlassButton
                  type="button"
                  onClick={() => handleSelectCategory('all')}
                  aria-label="অশ্রেণীভুক্ত ক্লিয়ার করুন"
                  className="hover:bg-white/20 rounded p-0.5 cursor-pointer"
                 tint={0.5}>
                  <X className="w-3 h-3" />
                </GlassButton>
              </span>
            </>
          )}

          {selectedCategory !== 'all' && selectedCategory !== 'uncategorized' && (
            <>
              <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              <span
                className={`inline-flex items-center gap-1 min-h-[32px] px-2.5 rounded-lg font-semibold ${
                  !selectedSubcategory
                    ? 'bg-[#c2410c] text-white'
                    : 'bg-orange-50 dark:bg-orange-950/35 text-[#c2410c] dark:text-orange-300 border border-orange-200 dark:border-orange-900/60'
                }`}
              >
                <GlassButton
                  type="button"
                  onClick={() => handleSelectCategory(selectedCategory)}
                  className="cursor-pointer truncate max-w-[180px]"
                 tint={0.5}>
                  {activeMainCategory?.nameBn || activeMainCategory?.name || selectedCategory}
                </GlassButton>
                <GlassButton
                  type="button"
                  onClick={() => handleSelectCategory('all')}
                  aria-label="মূল ক্যাটাগরি ক্লিয়ার করুন"
                  className="hover:bg-black/10 rounded p-0.5 cursor-pointer"
                 tint={0.5}>
                  <X className="w-3 h-3" />
                </GlassButton>
              </span>
            </>
          )}

          {selectedSubcategory && selectedCategory !== 'all' && selectedCategory !== 'uncategorized' && (
            <>
              <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              <span className="inline-flex items-center gap-1 min-h-[32px] px-2.5 rounded-lg bg-[#c2410c] text-white font-semibold">
                <span className="truncate max-w-[180px]">
                  {activeSubCategory?.name || selectedSubcategory}
                </span>
                <GlassButton
                  type="button"
                  onClick={() => handleSelectCategory(selectedCategory)}
                  aria-label="সাব-ক্যাটাগরি ক্লিয়ার করুন"
                  className="hover:bg-white/20 rounded p-0.5 cursor-pointer"
                 tint={0.5}>
                  <X className="w-3 h-3" />
                </GlassButton>
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            aria-label="মূল ক্যাটাগরি নির্বাচন করুন"
            value={selectedCategory}
            onChange={(e) => handleSelectCategory(e.target.value)}
            className="h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-lg px-2.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200 focus:border-[#c2410c] focus:outline-none cursor-pointer"
          >
            <option value="all">সব ক্যাটাগরি</option>
            {categoriesHierarchy.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.nameBn || cat.name}
              </option>
            ))}
            <option value="uncategorized">অশ্রেণীভুক্ত</option>
          </select>

          {activeMainCategory && selectedCategory !== 'all' && selectedCategory !== 'uncategorized' && (
            <select
              aria-label="সাব-ক্যাটাগরি নির্বাচন করুন"
              value={selectedSubcategory || ''}
              onChange={(e) =>
                handleSelectCategory(activeMainCategory.id, e.target.value || undefined)
              }
              className="h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-lg px-2.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200 focus:border-[#c2410c] focus:outline-none cursor-pointer"
            >
              <option value="">সব সাব-ক্যাটাগরি ({activeMainCategory.nameBn || activeMainCategory.name})</option>
              {activeMainCategory.subcategories.map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </nav>

      {/* 1. HORIZONTAL CATEGORY RAIL */}
      <CategoryRail
        categories={categoriesHierarchy}
        uncategorizedCount={uncategorizedCount}
        selectedCategory={selectedCategory}
        checkedCategoryIds={checkedCategoryIds}
        loading={loadingCategories}
        expanded={railExpanded}
        onToggleExpanded={() => setRailExpanded((v) => !v)}
        onSelectCategory={(catId) => handleSelectCategory(catId)}
        onToggleCheckCategory={handleToggleCheckCategory}
        onOpenCreateMainCat={handleOpenCreateMainCat}
        fallbackProductImagesByCatId={fallbackCoverMap}
      />

      {/* 2. HORIZONTAL SUBCATEGORY RAIL (when a main category is selected) */}
      {activeMainCategory && selectedCategory !== 'uncategorized' && (
        <SubcategoryRail
          mainCategory={activeMainCategory}
          selectedSubcategory={selectedSubcategory}
          checkedSubcategoryIds={Object.keys(checkedSubcategories)}
          onSelectSubcategory={(subId) => handleSelectCategory(activeMainCategory.id, subId)}
          onToggleCheckSubcategory={handleToggleCheckSubcategory}
          onOpenCreateSubCat={handleOpenCreateSubCat}
        />
      )}

      {/* 3. CATEGORY ACTION BAR */}
      <CategoryActionBar
        selectedCategory={selectedCategory}
        activeMainCategory={activeMainCategory}
        activeSubCategory={activeSubCategory}
        canMoveUp={activeCategoryIndex > 0}
        canMoveDown={
          activeCategoryIndex >= 0 && activeCategoryIndex < categoriesHierarchy.length - 1
        }
        canManageCategoryGroups={canManageCategoryGroups}
        categoryGroupsCount={categoryGroups.length}
        stats={categoryStats}
        isTogglingVisibility={isTogglingVisibility}
        isReordering={isReorderingCats}
        onEditMainCat={handleOpenEditMainCat}
        onEditSubCat={handleOpenEditSubCat}
        onCreateSubCat={handleOpenCreateSubCat}
        onToggleVisibility={handleToggleMainCategoryVisibility}
        onMoveMainCat={handleMoveMainCategoryOrder}
        onDeleteMainCat={handleDeleteMainCatTrigger}
        onDeleteSubCat={handleDeleteSubCatTrigger}
        onOpenGroups={() => setIsCategoryGroupsOpen(true)}
        onQuickSelect={handleQuickSelect}
      />

      {/* 4. SCOPED PRODUCT STUDIO WORKSPACE */}
      <ProductListArea
        products={products}
        loading={loading || (isFetchingPageOne && products.length === 0)}
        fetchError={pageOneData?.error || null}
        onRetryFetch={() => void loadData(1, false, false)}
        categoriesHierarchy={categoriesHierarchy}
        selectedCategory={selectedCategory}
        selectedSubcategory={selectedSubcategory}
        onSelectCategory={handleSelectCategory}
        onOpenAddModal={handleOpenAddProduct}
        onOpenEditModal={handleOpenEditProduct}
        onCloneProduct={handleCloneProduct}
        onQuickPreview={(p) => setQuickPreviewProduct(p)}
        onDeleteProduct={handleDeleteProduct}
        onToggleStatus={handleToggleProductStatus}
        onInlineUpdate={handleInlineProductUpdate}
        onBulkMove={handleBulkMoveTrigger}
        onBulkStatusUpdate={handleBulkStatusUpdateTrigger}
        onBulkDelete={handleBulkDeleteTrigger}
        onOpenBulkDialog={(dlg) => setActiveBulkDialog(dlg)}
        onMovePlacement={handleMoveProductPlacement}
        onBulkMovePlacement={handleBulkMovePlacement}
        onBulkSyncSizes={handleBulkSyncSizes}
        onNormalizeSkus={handleNormalizeSkusTrigger}
        onManualReorder={handleManualProductReorder}
        onApplyDefaultOrderToCategory={handleApplyDefaultOrderToCategory}
        isReorderingProducts={isReorderingProducts}
        searchAllCategories={searchAllCategories}
        onToggleSearchAllCategories={setSearchAllCategories}
        scopeChips={scopeChips}
        onRemoveScopeChip={handleRemoveScopeChip}
        onClearAllScopeChips={handleClearAllScopeChips}
        highlightedProductId={highlightedProductId}
        totalProductsCount={scopeTotalProductsCount}
        hasMore={hasMoreProducts}
        loadingMore={loadingMore}
        onLoadMore={handleLoadMore}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        statusFilter={statusFilter}
        onStatusFilterChange={handleStatusFilterChange}
        sortOption={sortOption}
        onSortOptionChange={handleSortOptionChange}
        selectedProductIds={selectedProductIds}
        onSelectedProductIdsChange={setSelectedProductIds}
        onSelectAllInScope={handleSelectAllInScope}
        selectingAllScope={selectingAllScope}
        bulkActionProcessing={bulkActionProcessing}
        canBulkDelete={canBulkDelete}
        quickFilter={clientQuickFilter}
        onQuickFilterChange={handleQuickFilterChange}
        viewMode={viewMode}
        onViewModeChange={handleViewModeChange}
        currentPage={currentPage}
        pageSize={DEFAULT_PRODUCTS_PAGE_SIZE}
        onPageChange={handlePageChange}
        unresolvedSubcategoryError={unresolvedSubcategoryError}
        onClearSubcategoryScope={() => handleSelectCategory(selectedCategory)}
        onResetToAllScope={() => handleSelectCategory('all')}
        listTopRef={listTopRef}
        onCopyFeedback={(msg) => showToast(msg, 'success')}
      />

      {/* QUICK PREVIEW DRAWER */}
      {quickPreviewProduct && (
        <ProductQuickPreviewDrawer
          product={quickPreviewProduct}
          onClose={() => setQuickPreviewProduct(null)}
          onEdit={(p) => void handleOpenEditProduct(p)}
          onClone={(p) => void handleCloneProduct(p)}
        />
      )}

      {/* BULK DIALOGS: Flags / Pricing / Stock */}
      {activeBulkDialog === 'flags' && (
        <BulkFlagsDialog
          selectedCount={selectedProductIds.length}
          scopeSummary={scopeChips.map((c) => c.label).join(', ')}
          isSubmitting={bulkActionProcessing}
          onClose={() => setActiveBulkDialog(null)}
          onConfirm={handleBulkFlagsConfirm}
        />
      )}
      {activeBulkDialog === 'pricing' && (
        <BulkPricingDialog
          selectedCount={selectedProductIds.length}
          scopeSummary={scopeChips.map((c) => c.label).join(', ')}
          isSubmitting={bulkActionProcessing}
          onClose={() => setActiveBulkDialog(null)}
          onConfirm={handleBulkPricingConfirm}
        />
      )}
      {activeBulkDialog === 'stock' && (
        <BulkStockDialog
          selectedCount={selectedProductIds.length}
          scopeSummary={scopeChips.map((c) => c.label).join(', ')}
          isSubmitting={bulkActionProcessing}
          onClose={() => setActiveBulkDialog(null)}
          onConfirm={handleBulkStockConfirm}
        />
      )}

      {/* PRODUCT ADD / EDIT / CLONE DRAWER */}
      {isProductFormOpen && (
        <ProductFormDrawer
          isOpen={isProductFormOpen}
          onClose={() => {
            editFetchSeqRef.current++;
            categoryModalOpenedFromProductFormRef.current = false;
            setCreatedCategoryForProductForm(null);
            setIsCloningProduct(false);
            setCloneSourceId(null);
            setIsFetchingEditProduct(false);
            setEditLoadError(null);
            setSplitPartialRemainingUrls(null);
            setEditingProduct(null);
            setIsProductFormOpen(false);
          }}
          onSubmit={handleProductFormSubmit}
          initialData={editingProduct}
          isCloning={isCloningProduct}
          cloneSourceId={cloneSourceId || undefined}
          isLoadingDetails={isFetchingEditProduct}
          detailsError={editLoadError}
          onRetryLoadDetails={
            isCloningProduct && cloneSourceId
              ? () => {
                  const found = products.find((p) => p.id === cloneSourceId) || editingProduct;
                  if (found) void handleCloneProduct({ ...found, id: cloneSourceId });
                }
              : editingProduct?.id
                ? () => void handleOpenEditProduct(editingProduct)
                : undefined
          }
          categoriesHierarchy={categoriesHierarchy}
          isSubmitting={isSubmitting}
          formError={formError}
          initialCategoryId={
            selectedCategory && selectedCategory !== 'uncategorized'
              ? selectedCategory
              : undefined
          }
          initialSubcategoryId={selectedSubcategory}
          onOpenCreateCategoryShortcut={handleOpenCreateMainCatFromProductForm}
          selectedCreatedCategory={createdCategoryForProductForm}
          splitPartialRemainingUrls={splitPartialRemainingUrls}
        />
      )}

      {/* CATEGORY FORM MODAL */}
      {isCategoryFormOpen && (
        <CategoryFormModal
          isOpen={isCategoryFormOpen}
          onClose={() => {
            categoryModalOpenedFromProductFormRef.current = false;
            setIsCategoryFormOpen(false);
          }}
          onSuccess={async (result) => {
            const openedFromProductForm = categoryModalOpenedFromProductFormRef.current;
            categoryModalOpenedFromProductFormRef.current = false;

            if (result && 'movedParent' in result && result.movedParent) {
              clearProductQueryCaches({ skipQueryInvalidation: true });
              showToast('সাব-ক্যাটাগরি নতুন মেইন ক্যাটাগরিতে স্থানান্তরিত হয়েছে।', 'warning', {
                syncPath: manualSyncPath,
              });
              if (
                editingSubCat &&
                (selectedSubcategory === editingSubCat.id ||
                  selectedSubcategory === editingSubCat.slug)
              ) {
                handleSelectCategory(result.mainCategoryId, result.subId);
              }
            } else {
              if (
                openedFromProductForm &&
                isProductFormOpen &&
                result &&
                'type' in result &&
                (result.type === 'main' || result.type === 'sub')
              ) {
                setCreatedCategoryForProductForm({
                  nonce: Date.now(),
                  mainCategoryId: result.mainCategoryId,
                  mainCategoryName: result.mainCategoryName,
                  subcategoryId: result.type === 'sub' ? result.subId || '' : '',
                  subcategoryName: result.type === 'sub' ? result.subName || '' : '',
                });
              }
              showToast(
                categoryFormMode === 'create-main'
                  ? 'নতুন মেইন ক্যাটাগরি যুক্ত হয়েছে।'
                  : categoryFormMode === 'edit-main'
                  ? 'মেইন ক্যাটাগরি আপডেট হয়েছে।'
                  : categoryFormMode === 'create-sub'
                  ? 'নতুন সাব-ক্যাটাগরি যুক্ত হয়েছে।'
                  : 'সাব-ক্যাটাগরি আপডেট হয়েছে।',
                'success'
              );
            }
            await loadData(1, false, true);
          }}
          mode={categoryFormMode}
          initialMainCat={editingMainCat}
          initialSubCat={editingSubCat}
          targetMainCatId={targetMainCatIdForSub}
          categoriesHierarchy={categoriesHierarchy}
        />
      )}

      {/* CATEGORY MOVE MODAL */}
      {isCategoryMoveModalOpen && (
        <CategoryMoveModal
          isOpen={isCategoryMoveModalOpen}
          onClose={() => setIsCategoryMoveModalOpen(false)}
          onConfirm={handleConfirmMoveModal}
          affectedProductsCount={moveModalAffectedIds.length}
          categoriesHierarchy={categoriesHierarchy}
          sourceCategoryName={moveModalSourceCategoryName}
          isDeleteAction={moveModalIsDeleteAction}
          isSubmitting={isSubmitting}
        />
      )}

      {/* BULK IMPORT MODAL */}
      {isBulkImportOpen && (
        <BulkImportModal
          isOpen={isBulkImportOpen}
          onClose={() => setIsBulkImportOpen(false)}
          onSuccess={async () => {
            scheduleAdminProductsInvalidation();
          }}
          categoriesHierarchy={categoriesHierarchy}
          defaultMainCategoryId={
            selectedCategory && selectedCategory !== 'uncategorized'
              ? selectedCategory
              : undefined
          }
          defaultSubcategoryId={selectedSubcategory}
        />
      )}

      {/* CATEGORY GROUPS MODAL */}
      <CategoryGroupsModal
        isOpen={isCategoryGroupsOpen}
        onClose={() => setIsCategoryGroupsOpen(false)}
        initialGroups={categoryGroups}
        categoriesHierarchy={categoriesHierarchy}
        onSaved={(saved) => {
          setCategoryGroups(saved);
          showToast(
            saved.length > 0
              ? `${toBengaliNumber(saved.length)}টি গ্রুপ ক্যাটাগরি সংরক্ষিত হয়েছে।`
              : 'সব গ্রুপ মুছে ফেলা হয়েছে।'
          );
        }}
      />

      {/* CONFIRMATION MODAL */}
      {confirmModal && (
        <div className="fixed inset-0 z-[100] bg-zinc-950/55 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl w-full max-w-sm p-5 shadow-lg space-y-4">
            <div className="flex items-start gap-3">
              <div
                className={`w-10 h-10 rounded-[10px] border flex items-center justify-center shrink-0 ${
                  confirmModal.confirmVariant === 'primary'
                    ? 'bg-orange-50 dark:bg-orange-950/40 border-orange-200 text-[#c2410c]'
                    : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 text-rose-600'
                }`}
              >
                <AlertCircle className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  {confirmModal.title}
                </h3>
                <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1 leading-relaxed">
                  {confirmModal.message}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-3 border-t border-zinc-100 dark:border-zinc-800">
              <GlassButton
                type="button"
                disabled={confirmProcessing}
                onClick={() => setConfirmModal(null)}
                className="min-h-[38px] px-4 rounded-[10px] text-xs font-semibold bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 cursor-pointer"
               material="tinted" tint={0.5}>
                বাতিল
              </GlassButton>
              <GlassButton
                type="button"
                disabled={confirmProcessing}
                onClick={async () => {
                  setConfirmProcessing(true);
                  try {
                    await confirmModal.onConfirm();
                  } finally {
                    setConfirmProcessing(false);
                    setConfirmModal(null);
                  }
                }}
                className={`min-h-[38px] px-4 rounded-[10px] text-xs font-semibold text-white cursor-pointer disabled:opacity-50 ${
                  confirmModal.confirmVariant === 'primary'
                    ? 'bg-[#c2410c] hover:bg-[#9a3412]'
                    : 'bg-rose-600 hover:bg-rose-700'
                }`}
               material="tinted" tint={0.5}>
                {confirmProcessing
                  ? confirmModal.processingLabel || 'প্রসেস হচ্ছে...'
                  : confirmModal.confirmLabel || 'ডিলিট করুন'}
              </GlassButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
