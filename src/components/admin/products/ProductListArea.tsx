import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDownToLine,
  ArrowUpToLine,
  Boxes,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  CopyPlus,
  DollarSign,
  Edit3,
  Eye,
  FolderInput,
  GripVertical,
  LayoutGrid,
  List,
  Loader2,
  Package,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  AdminProductItem,
  compareProductCodesSerial,
  normalizeProductCodeDigits,
} from '../../../lib/productsService';
import { getThumbnailProductImageUrl, handleHdImageError } from '../../../lib/imageOptimizer';
import { MainCategorySection, toBengaliNumber } from '../../../data/categoryCatalog';
import { getUuidCategoryMap } from '../../../lib/catalogHierarchyService';
import { slugMatchesSegment } from '../../../lib/productScopeFilter';
import type { BulkEditDialogType } from './BulkStudioModals';
import { GlassButton } from '@/components/liquid-glass';

export type AdminStudioSortOption =
  | 'placement'
  | 'oldest'
  | 'newest'
  | 'code_serial'
  | 'name'
  | 'price_asc'
  | 'price_desc';

export type QuickFilterKey =
  | 'all'
  | 'active'
  | 'inactive'
  | 'in_stock'
  | 'out_of_stock'
  | 'missing_image'
  | 'duplicate_sku';

export interface SelectedScopeChip {
  id: string;
  label: string;
  kind: 'category' | 'subcategory' | 'uncategorized';
  count?: number;
}

const VIEW_MODE_STORAGE_KEY = 'bexo_admin_products_view_mode';

function loadSavedViewMode(): 'table' | 'grid' {
  try {
    const raw = localStorage.getItem(VIEW_MODE_STORAGE_KEY);
    return raw === 'grid' ? 'grid' : 'table';
  } catch {
    return 'table';
  }
}

export interface ProductListAreaProps {
  products: AdminProductItem[];
  loading: boolean;
  fetchError?: string | null;
  onRetryFetch?: () => void;
  categoriesHierarchy: MainCategorySection[];
  selectedCategory: string;
  selectedSubcategory?: string;
  onSelectCategory: (catId: string, subId?: string) => void;
  onOpenAddModal: () => void;
  onOpenEditModal: (product: AdminProductItem) => void;
  onCloneProduct?: (product: AdminProductItem) => void;
  onQuickPreview?: (product: AdminProductItem) => void;
  onDeleteProduct: (product: AdminProductItem) => void;
  onToggleStatus: (product: AdminProductItem) => void;
  onInlineUpdate?: (
    product: AdminProductItem,
    patch: { reseller_price?: number; regular_price?: number; stock_quantity?: number }
  ) => Promise<boolean>;
  onBulkMove: (selectedProductIds: string[]) => void;
  onBulkStatusUpdate: (selectedProductIds: string[], isActive: boolean) => void;
  onBulkDelete: (selectedProductIds: string[]) => void;
  onOpenBulkDialog?: (dialog: BulkEditDialogType) => void;
  onMovePlacement?: (product: AdminProductItem, placement: 'top' | 'bottom') => void;
  onBulkMovePlacement?: (selectedProductIds: string[], placement: 'top' | 'bottom') => void;
  onBulkSyncSizes?: (selectedProductIds: string[]) => void;
  onNormalizeSkus?: (mode: 'duplicates_only' | 'all_fresh') => void;
  onManualReorder?: (orderedProductIds: string[]) => Promise<void>;
  onApplyDefaultOrderToCategory?: () => void;
  isReorderingProducts?: boolean;
  searchAllCategories?: boolean;
  onToggleSearchAllCategories?: (next: boolean) => void;
  scopeChips?: SelectedScopeChip[];
  onRemoveScopeChip?: (chip: SelectedScopeChip) => void;
  onClearAllScopeChips?: () => void;
  highlightedProductId?: string | null;
  totalProductsCount?: number;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  searchQuery?: string;
  onSearchChange?: (val: string) => void;
  statusFilter?: 'all' | 'active' | 'inactive';
  onStatusFilterChange?: (val: 'all' | 'active' | 'inactive') => void;
  sortOption?: AdminStudioSortOption;
  onSortOptionChange?: (val: AdminStudioSortOption) => void;
  selectedProductIds?: string[];
  onSelectedProductIdsChange?: (ids: string[]) => void;
  onSelectAllInScope?: () => void | Promise<void>;
  selectingAllScope?: boolean;
  bulkActionProcessing?: boolean;
  canBulkDelete?: boolean;
  quickFilter?: QuickFilterKey;
  onQuickFilterChange?: (val: QuickFilterKey) => void;
  viewMode?: 'table' | 'grid';
  onViewModeChange?: (val: 'table' | 'grid') => void;
  currentPage?: number;
  pageSize?: number;
  onPageChange?: (page: number) => void;
  unresolvedSubcategoryError?: string | null;
  onClearSubcategoryScope?: () => void;
  onResetToAllScope?: () => void;
  listTopRef?: React.RefObject<HTMLDivElement | null>;
  onCopyFeedback?: (msg: string) => void;
}

export default function ProductListArea({
  products,
  loading,
  fetchError,
  onRetryFetch,
  categoriesHierarchy,
  selectedCategory,
  selectedSubcategory,
  onSelectCategory,
  onOpenAddModal,
  onOpenEditModal,
  onCloneProduct,
  onQuickPreview,
  onDeleteProduct,
  onToggleStatus,
  onInlineUpdate,
  onBulkMove,
  onBulkStatusUpdate,
  onBulkDelete,
  onOpenBulkDialog,
  onMovePlacement,
  onBulkMovePlacement,
  onBulkSyncSizes,
  onNormalizeSkus,
  onManualReorder,
  onApplyDefaultOrderToCategory,
  isReorderingProducts = false,
  searchAllCategories = false,
  onToggleSearchAllCategories,
  scopeChips = [],
  onRemoveScopeChip,
  onClearAllScopeChips,
  highlightedProductId,
  totalProductsCount,
  hasMore,
  loadingMore,
  onLoadMore,
  searchQuery: controlledSearch,
  onSearchChange,
  statusFilter: controlledStatus,
  onStatusFilterChange,
  sortOption: controlledSort,
  onSortOptionChange,
  selectedProductIds: controlledSelectedIds,
  onSelectedProductIdsChange,
  onSelectAllInScope,
  selectingAllScope = false,
  bulkActionProcessing = false,
  canBulkDelete = true,
  quickFilter: controlledQuickFilter,
  onQuickFilterChange,
  viewMode: controlledViewMode,
  onViewModeChange,
  currentPage = 1,
  pageSize = 30,
  onPageChange,
  unresolvedSubcategoryError,
  onClearSubcategoryScope,
  onResetToAllScope,
  listTopRef,
  onCopyFeedback,
}: ProductListAreaProps) {
  const [localSearch, setLocalSearch] = useState('');
  const [localStatus, setLocalStatus] = useState<'all' | 'active' | 'inactive'>('all');
  const [localSort, setLocalSort] = useState<AdminStudioSortOption>('placement');
  const searchQuery = controlledSearch !== undefined ? controlledSearch : localSearch;
  const setSearchQuery = onSearchChange || setLocalSearch;
  const statusFilter = controlledStatus !== undefined ? controlledStatus : localStatus;
  const setStatusFilter = onStatusFilterChange || setLocalStatus;
  const sortOption = controlledSort !== undefined ? controlledSort : localSort;
  const setSortOption = onSortOptionChange || setLocalSort;

  const [localViewMode, setLocalViewMode] = useState<'table' | 'grid'>(() => loadSavedViewMode());
  const viewMode = controlledViewMode !== undefined ? controlledViewMode : localViewMode;
  const setViewMode = (next: 'table' | 'grid') => {
    setLocalViewMode(next);
    onViewModeChange?.(next);
  };
  const [localQuickFilter, setLocalQuickFilter] = useState<QuickFilterKey>('all');
  const quickFilter = controlledQuickFilter !== undefined ? controlledQuickFilter : localQuickFilter;
  const setQuickFilter = (next: QuickFilterKey) => {
    setLocalQuickFilter(next);
    onQuickFilterChange?.(next);
  };
  const [groupByCode, setGroupByCode] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});

  // Inline edit state for table cells
  const [editingCell, setEditingCell] = useState<{
    productId: string;
    field: 'reseller_price' | 'regular_price' | 'stock_quantity';
    value: string;
  } | null>(null);
  const [savingCellKey, setSavingCellKey] = useState<string | null>(null);

  // Drag-and-drop manual ordering state
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  const [localSelectedProductIds, setLocalSelectedProductIds] = useState<string[]>([]);
  const selectedProductIds =
    controlledSelectedIds !== undefined ? controlledSelectedIds : localSelectedProductIds;
  const selectedIdsRef = useRef<string[]>(selectedProductIds);
  selectedIdsRef.current = selectedProductIds;

  const setSelectedProductIds = (updater: string[] | ((prev: string[]) => string[])) => {
    const next = typeof updater === 'function' ? updater(selectedIdsRef.current) : updater;
    if (onSelectedProductIdsChange) {
      onSelectedProductIdsChange(next);
    } else {
      setLocalSelectedProductIds(next);
    }
  };

  useEffect(() => {
    try {
      localStorage.setItem(VIEW_MODE_STORAGE_KEY, viewMode);
    } catch {
      // ignore storage errors
    }
  }, [viewMode]);

  const activeMainCat = categoriesHierarchy.find((c) => c.id === selectedCategory);
  const activeSubCat = activeMainCat?.subcategories.find(
    (s) => s.id === selectedSubcategory || s.slug === selectedSubcategory
  );

  // Duplicate SKU audit across loaded products
  const skuAudit = useMemo(() => {
    const counts = new Map<string, number>();
    let missingCount = 0;

    products.forEach((p) => {
      const normalized = normalizeProductCodeDigits(p.code).toUpperCase();
      if (!normalized) {
        missingCount += 1;
      } else {
        counts.set(normalized, (counts.get(normalized) || 0) + 1);
      }
    });

    const duplicateCodes = new Set<string>();
    let duplicateItemsCount = 0;
    counts.forEach((cnt, code) => {
      if (cnt > 1) {
        duplicateCodes.add(code);
        duplicateItemsCount += cnt - 1;
      }
    });

    return {
      duplicateCodes,
      missingCount,
      duplicateGroupsCount: duplicateCodes.size,
      duplicateItemsCount,
      totalNeedsFix: duplicateItemsCount + missingCount,
    };
  }, [products]);

  // Strict canonical scoped category filtering (skip only when global search toggle is explicitly enabled)
  const categoryFilteredProducts = useMemo(() => {
    if (unresolvedSubcategoryError) return [];
    if (searchAllCategories && searchQuery.trim()) return products;
    if (!selectedCategory || selectedCategory === 'all') return products;

    const uuidCatMap = getUuidCategoryMap();

    return products.filter((p) => {
      if (selectedCategory === 'uncategorized') {
        const rawCatUuid = String(p.category_id || '');
        const mapped = rawCatUuid ? uuidCatMap[rawCatUuid] : undefined;
        if (mapped) return false;
        const isKnownCat = categoriesHierarchy.some(
          (c) =>
            c.id === p.main_category_id ||
            c.id === p.categoryId ||
            c.subcategories.some(
              (s) =>
                s.id === p.subcategory_id ||
                s.slug === p.subcategory_id ||
                s.id === p.subcategoryId ||
                s.slug === p.subcategoryId
            )
        );
        return !isKnownCat;
      }

      if (selectedSubcategory) {
        if (!activeSubCat) {
          // Never fall back to parent category when a subcategory is requested but cannot be resolved.
          return false;
        }
        const rawMain = String(p.main_category_id || p.categoryId || '').trim();
        if (rawMain && activeMainCat && rawMain !== activeMainCat.id) {
          return false;
        }
        const allowedSubIds = new Set(
          [activeSubCat.id, activeSubCat.slug].map((v) => String(v || '').trim()).filter(Boolean)
        );
        const prodSubId = String(p.subcategory_id || '').trim();
        const prodSubCamel = String(p.subcategoryId || '').trim();
        if (prodSubId && allowedSubIds.has(prodSubId)) return true;
        if (prodSubCamel && allowedSubIds.has(prodSubCamel)) return true;

        const rawCatUuid = String(p.category_id || '').trim();
        if (rawCatUuid && uuidCatMap[rawCatUuid]) {
          const entry = uuidCatMap[rawCatUuid];
          const parentOk = !activeMainCat || entry.mainId === activeMainCat.id;
          const subOk =
            allowedSubIds.has(String(entry.subId || '').trim()) ||
            allowedSubIds.has(String(entry.slug || '').trim()) ||
            Array.from(allowedSubIds).some((tok) => slugMatchesSegment(entry.slug, tok));
          return parentOk && subOk;
        }

        if (activeSubCat.slug && slugMatchesSegment(p.slug, activeSubCat.slug)) return true;
        if (activeSubCat.id && slugMatchesSegment(p.slug, activeSubCat.id)) return true;
        return false;
      }

      const rawMain = String(p.main_category_id || p.categoryId || '').trim();
      if (rawMain === selectedCategory) return true;
      const rawCatUuid = String(p.category_id || '').trim();
      if (rawCatUuid && uuidCatMap[rawCatUuid]?.mainId === selectedCategory) return true;
      if (activeMainCat) {
        const subIdSet = new Set(
          activeMainCat.subcategories.flatMap((s) =>
            [s.id, s.slug].map((v) => String(v || '').trim()).filter(Boolean)
          )
        );
        const prodSubId = String(p.subcategory_id || p.subcategoryId || '').trim();
        if (prodSubId && subIdSet.has(prodSubId)) return true;
      }
      return slugMatchesSegment(p.slug, selectedCategory);
    });
  }, [
    products,
    unresolvedSubcategoryError,
    searchAllCategories,
    searchQuery,
    selectedCategory,
    selectedSubcategory,
    categoriesHierarchy,
    activeMainCat,
    activeSubCat,
  ]);

  // Apply search, status, quick filter chips, and sorting
  const processedProducts = useMemo(() => {
    let list = [...categoryFilteredProducts];

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(
        (p) =>
          (p.name || '').toLowerCase().includes(q) ||
          (p.code || '').toLowerCase().includes(q) ||
          (p.subcategory_name || '').toLowerCase().includes(q)
      );
    }

    if (statusFilter === 'active') {
      list = list.filter((p) => p.is_active);
    } else if (statusFilter === 'inactive') {
      list = list.filter((p) => !p.is_active);
    }

    if (quickFilter === 'active') {
      list = list.filter((p) => p.is_active);
    } else if (quickFilter === 'inactive') {
      list = list.filter((p) => !p.is_active);
    } else if (quickFilter === 'in_stock') {
      list = list.filter(
        (p) => (p.stock_quantity ?? 0) > 0 && p.stock_status !== 'out_of_stock'
      );
    } else if (quickFilter === 'out_of_stock') {
      list = list.filter(
        (p) => (p.stock_quantity ?? 0) <= 0 || p.stock_status === 'out_of_stock'
      );
    } else if (quickFilter === 'missing_image') {
      list = list.filter((p) => !(p.image_url || '').trim());
    } else if (quickFilter === 'duplicate_sku') {
      list = list.filter((p) => {
        const norm = normalizeProductCodeDigits(p.code).toUpperCase();
        return !norm || skuAudit.duplicateCodes.has(norm);
      });
    }

    list.sort((a, b) => {
      if (sortOption === 'placement') {
        const orderDiff = (b.sort_order ?? 0) - (a.sort_order ?? 0);
        if (orderDiff !== 0) return orderDiff;
        const timeDiff =
          new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
        if (timeDiff !== 0) return timeDiff;
        return String(a.id).localeCompare(String(b.id));
      }
      if (sortOption === 'oldest') {
        const timeDiff =
          new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime();
        if (timeDiff !== 0) return timeDiff;
        return String(a.id).localeCompare(String(b.id));
      }
      if (sortOption === 'newest') {
        const timeDiff =
          new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
        if (timeDiff !== 0) return timeDiff;
        return String(a.id).localeCompare(String(b.id));
      }
      if (sortOption === 'code_serial') {
        const codeDiff = compareProductCodesSerial(a.code, b.code);
        if (codeDiff !== 0) return codeDiff;
        return new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime();
      }
      if (sortOption === 'name') {
        return (a.name || '').localeCompare(b.name || '');
      }
      if (sortOption === 'price_asc') {
        return (a.reseller_price || 0) - (b.reseller_price || 0);
      }
      if (sortOption === 'price_desc') {
        return (b.reseller_price || 0) - (a.reseller_price || 0);
      }
      return 0;
    });

    return list;
  }, [categoryFilteredProducts, searchQuery, statusFilter, quickFilter, sortOption, skuAudit.duplicateCodes]);

  const groupedProducts = useMemo(() => {
    if (!groupByCode) return null;
    const map = new Map<string, AdminProductItem[]>();
    processedProducts.forEach((p) => {
      const codeKey = (p.code || 'NO-CODE').toUpperCase();
      if (!map.has(codeKey)) map.set(codeKey, []);
      map.get(codeKey)!.push(p);
    });
    return Array.from(map.entries())
      .map(([code, items]) => ({ code, items }))
      .sort((a, b) => compareProductCodesSerial(a.code, b.code));
  }, [processedProducts, groupByCode]);

  const selectedIdSet = useMemo(() => new Set(selectedProductIds), [selectedProductIds]);
  const effectiveScopeCount =
    totalProductsCount !== undefined ? totalProductsCount : categoryFilteredProducts.length;
  const isAllSelected =
    processedProducts.length > 0 && processedProducts.every((p) => selectedIdSet.has(p.id));
  const isEntireScopeSelected =
    selectedProductIds.length > 0 &&
    (effectiveScopeCount > 0
      ? selectedProductIds.length >= effectiveScopeCount &&
        (processedProducts.length === 0 || isAllSelected)
      : isAllSelected);

  const toggleSelectAll = () => {
    if (isAllSelected) {
      setSelectedProductIds([]);
    } else {
      setSelectedProductIds(
        Array.from(new Set([...selectedProductIds, ...processedProducts.map((p) => p.id)]))
      );
    }
  };

  const handleOneClickSelectAllScope = () => {
    if (selectingAllScope || bulkActionProcessing) return;
    if (isEntireScopeSelected) {
      setSelectedProductIds([]);
      return;
    }
    if (onSelectAllInScope) {
      void onSelectAllInScope();
    } else {
      setSelectedProductIds(processedProducts.map((p) => p.id));
    }
  };

  const toggleSelectOne = (id: string, e: React.SyntheticEvent) => {
    e.stopPropagation();
    setSelectedProductIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  const toggleSelectGroup = (items: AdminProductItem[], e: React.SyntheticEvent) => {
    e.stopPropagation();
    const itemIds = items.map((i) => i.id);
    const allGroupSelected = itemIds.length > 0 && itemIds.every((id) => selectedIdSet.has(id));
    if (allGroupSelected) {
      const removeSet = new Set(itemIds);
      setSelectedProductIds((prev) => prev.filter((id) => !removeSet.has(id)));
    } else {
      setSelectedProductIds((prev) => Array.from(new Set([...prev, ...itemIds])));
    }
  };

  const handleInlineSave = async (product: AdminProductItem) => {
    if (!editingCell || !onInlineUpdate) return;
    const rawNum = Number(editingCell.value);
    if (!Number.isFinite(rawNum) || rawNum < 0) {
      setEditingCell(null);
      return;
    }
    const nextVal = Math.round(rawNum);
    const currentVal = Number(product[editingCell.field] ?? 0);
    if (nextVal === currentVal) {
      setEditingCell(null);
      return;
    }
    const key = `${product.id}:${editingCell.field}`;
    setSavingCellKey(key);
    setEditingCell(null);
    try {
      await onInlineUpdate(product, { [editingCell.field]: nextVal });
    } finally {
      setSavingCellKey(null);
    }
  };

  const canDragReorder =
    Boolean(onManualReorder) &&
    sortOption === 'placement' &&
    !groupByCode &&
    quickFilter === 'all' &&
    !searchQuery.trim() &&
    !isReorderingProducts;

  const handleDragStart = (id: string, e: React.DragEvent) => {
    if (!canDragReorder) {
      e.preventDefault();
      return;
    }
    setDraggedId(id);
    e.dataTransfer.effectAllowed = 'move';
    try {
      e.dataTransfer.setData('text/plain', id);
    } catch {
      // ignore
    }
  };

  const handleDropOn = async (targetId: string) => {
    const sourceId = draggedId;
    setDraggedId(null);
    setDragOverId(null);
    if (!canDragReorder || !onManualReorder || !sourceId || sourceId === targetId) return;

    const currentIds = processedProducts.map((p) => p.id);
    const fromIdx = currentIds.indexOf(sourceId);
    const toIdx = currentIds.indexOf(targetId);
    if (fromIdx < 0 || toIdx < 0) return;

    const reordered = [...currentIds];
    const [moved] = reordered.splice(fromIdx, 1);
    reordered.splice(toIdx, 0, moved);
    await onManualReorder(reordered);
  };

  const copyText = (text: string, label: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      onCopyFeedback?.(`${label} কপি করা হয়েছে: ${text}`);
    });
  };

  const scopeNamesSummary = scopeChips.map((c) => c.label).join(', ');
  const activeSearchPlaceholder = searchAllCategories
    ? 'সব ক্যাটাগরিতে নাম বা কোড দিয়ে খুঁজুন...'
    : 'এই ক্যাটাগরিতে খুঁজুন...';

  const totalPages = Math.max(1, Math.ceil(effectiveScopeCount / Math.max(1, pageSize)));
  const rangeStart = effectiveScopeCount === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const rangeEnd = Math.min(effectiveScopeCount, (currentPage - 1) * pageSize + products.length);

  return (
    <div ref={listTopRef} className="space-y-3.5 text-xs scroll-mt-20">
      {/* UNRESOLVED SUBCATEGORY SCOPE ERROR */}
      {unresolvedSubcategoryError && (
        <div
          role="alert"
          className="bg-amber-50 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-800 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-amber-950 dark:text-amber-100"
        >
          <div className="flex items-center gap-2 text-xs font-medium">
            <AlertCircle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>{unresolvedSubcategoryError}</span>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {onClearSubcategoryScope && activeMainCat && (
              <GlassButton
                type="button"
                onClick={onClearSubcategoryScope}
                className="min-h-[34px] px-3 rounded-lg bg-white dark:bg-zinc-900 border border-amber-300 dark:border-amber-700 text-xs font-semibold cursor-pointer"
               material="tinted" tint={0.5}>
                {activeMainCat.nameBn || activeMainCat.name} দেখুন
              </GlassButton>
            )}
            {onResetToAllScope && (
              <GlassButton
                type="button"
                onClick={onResetToAllScope}
                className="min-h-[34px] px-3 rounded-lg bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs font-semibold cursor-pointer"
               material="tinted" tint={0.5}>
                সব ক্যাটাগরি দেখুন
              </GlassButton>
            )}
          </div>
        </div>
      )}

      {/* FETCH ERROR BANNER */}
      {fetchError && (
        <div
          role="alert"
          className="bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-rose-800 dark:text-rose-200"
        >
          <div className="flex items-center gap-2 text-xs font-medium">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>প্রোডাক্ট লোড করতে সমস্যা: {fetchError}</span>
          </div>
          {onRetryFetch && (
            <GlassButton
              type="button"
              onClick={onRetryFetch}
              className="min-h-[36px] px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
             material="tinted" tint={0.5}>
              <RefreshCw className="w-3.5 h-3.5" />
              <span>আবার চেষ্টা করুন</span>
            </GlassButton>
          )}
        </div>
      )}

      {/* TOOLBAR: Scoped Search, Status, Order Dropdown, Quick Chips, View Toggle */}
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          {/* Scoped Search + Explicit Global Toggle */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 flex-1 min-w-0">
            <div className="relative flex-1 max-w-md min-w-0">
              <Search
                className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2"
                strokeWidth={1.6}
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={activeSearchPlaceholder}
                className="w-full h-10 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-[10px] pl-9 pr-8 text-xs text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-none focus:border-[#c2410c]"
              />
              {searchQuery && (
                <GlassButton
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
                  aria-label="সার্চ মুছুন"
                 tint={0.5}>
                  <X className="w-3.5 h-3.5" />
                </GlassButton>
              )}
            </div>

            {onToggleSearchAllCategories && (
              <label className="min-h-[38px] inline-flex items-center gap-1.5 px-3 rounded-[10px] border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 font-semibold cursor-pointer shrink-0 select-none">
                <input
                  type="checkbox"
                  checked={searchAllCategories}
                  onChange={(e) => onToggleSearchAllCategories(e.target.checked)}
                  className="w-3.5 h-3.5 accent-[#c2410c]"
                />
                <span>সব ক্যাটাগরিতে খুঁজুন</span>
              </label>
            )}
          </div>

          {/* Right controls: Order dropdown, Grouping, View Toggle, Select-all-in-scope */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Explicit Order Control Dropdown */}
            <div className="inline-flex items-center gap-1.5">
              <label
                htmlFor="admin-studio-order-select"
                className="text-[11px] font-bold text-zinc-600 dark:text-zinc-400 whitespace-nowrap"
              >
                ক্রম (Order)
              </label>
              <select
                id="admin-studio-order-select"
                value={sortOption}
                onChange={(e) => setSortOption(e.target.value as AdminStudioSortOption)}
                className="h-10 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 text-xs rounded-[10px] px-2.5 focus:border-[#c2410c] focus:outline-none cursor-pointer font-semibold"
              >
                <option value="placement">ম্যানুয়াল (উপরে/নিচে)</option>
                <option value="oldest">প্রথমে যুক্তটি আগে (Oldest first)</option>
                <option value="newest">প্রথমে যুক্তটি পরে (Newest first)</option>
                <option value="code_serial">কোড অনুযায়ী</option>
                <option value="name">নাম</option>
                <option value="price_asc">দাম ↑</option>
                <option value="price_desc">দাম ↓</option>
              </select>
            </div>

            {onApplyDefaultOrderToCategory && selectedCategory !== 'uncategorized' && (
              <GlassButton
                type="button"
                onClick={onApplyDefaultOrderToCategory}
                className="min-h-[40px] px-3 rounded-[10px] border border-orange-200 dark:border-orange-900/60 bg-orange-50 dark:bg-orange-950/30 hover:bg-orange-100 dark:hover:bg-orange-950/50 text-[#c2410c] dark:text-orange-300 text-[11px] font-semibold cursor-pointer"
                title="এই ক্যাটাগরির জন্য নির্বাচিত ক্রমটি ডিফল্ট হিসেবে সংরক্ষণ করুন (localStorage)"
               material="tinted" tint={0.5}>
                সব সাব-ক্যাটাগরিতে এই ক্রম প্রয়োগ করুন
              </GlassButton>
            )}

            <label className="min-h-[40px] flex items-center gap-1.5 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-[10px] cursor-pointer text-zinc-700 dark:text-zinc-300 font-semibold">
              <input
                type="checkbox"
                checked={groupByCode}
                onChange={(e) => setGroupByCode(e.target.checked)}
                className="w-3.5 h-3.5 accent-[#c2410c]"
              />
              <span>কোড গ্রুপিং</span>
            </label>

            {/* Table / Grid toggle (persisted) */}
            <div className="flex items-center gap-0.5 border border-zinc-200 dark:border-zinc-700 rounded-[10px] p-0.5 bg-zinc-100 dark:bg-zinc-900">
              <GlassButton
                type="button"
                onClick={() => setViewMode('table')}
                className={`h-9 w-9 flex items-center justify-center rounded-[8px] transition-colors cursor-pointer ${
                  viewMode === 'table'
                    ? 'bg-white dark:bg-[#111113] text-[#c2410c] dark:text-orange-400 border border-zinc-200 dark:border-zinc-700'
                    : 'text-zinc-500 dark:text-zinc-400 border border-transparent'
                }`}
                title="টেবিল ভিউ"
                aria-label="টেবিল ভিউ"
               material="tinted" tint={0.5}>
                <List className="w-4 h-4" strokeWidth={1.6} />
              </GlassButton>
              <GlassButton
                type="button"
                onClick={() => setViewMode('grid')}
                className={`h-9 w-9 flex items-center justify-center rounded-[8px] transition-colors cursor-pointer ${
                  viewMode === 'grid'
                    ? 'bg-white dark:bg-[#111113] text-[#c2410c] dark:text-orange-400 border border-zinc-200 dark:border-zinc-700'
                    : 'text-zinc-500 dark:text-zinc-400 border border-transparent'
                }`}
                title="গ্রিড ভিউ"
                aria-label="গ্রিড ভিউ"
               material="tinted" tint={0.5}>
                <LayoutGrid className="w-4 h-4" strokeWidth={1.6} />
              </GlassButton>
            </div>
          </div>
        </div>

        {/* Status Segmented + Quick Filter Chips + Drag Order Hint */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
          <div className="flex flex-wrap items-center gap-1.5">
            {/* Server-side status */}
            {(
              [
                { id: 'all', label: 'সব স্ট্যাটাস' },
                { id: 'active', label: 'সক্রিয়' },
                { id: 'inactive', label: 'নিষ্ক্রিয়' },
              ] as const
            ).map((opt) => (
              <GlassButton
                key={opt.id}
                type="button"
                onClick={() => setStatusFilter(opt.id)}
                className={`min-h-[34px] px-3 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                  statusFilter === opt.id
                    ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 border-zinc-900 dark:border-zinc-100'
                    : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700 hover:border-zinc-400'
                }`}
               material="tinted" tint={0.5}>
                {opt.label}
              </GlassButton>
            ))}

            <span className="w-px h-5 bg-zinc-200 dark:bg-zinc-700 mx-0.5 hidden sm:inline-block" />

            {/* Client Quick Filter Chips */}
            {(
              [
                { id: 'in_stock', label: 'In stock' },
                { id: 'out_of_stock', label: 'Out of stock' },
                { id: 'missing_image', label: 'Missing image' },
                { id: 'duplicate_sku', label: 'Duplicate SKU' },
              ] as const
            ).map((chip) => {
              const active = quickFilter === chip.id;
              return (
                <GlassButton
                  key={chip.id}
                  type="button"
                  onClick={() => setQuickFilter(active ? 'all' : chip.id)}
                  className={`min-h-[34px] px-3 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#c2410c] text-white border-[#c2410c]'
                      : 'bg-white dark:bg-zinc-950 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700 hover:border-[#c2410c]/60'
                  }`}
                 material="tinted" tint={0.5}>
                  {chip.label}
                </GlassButton>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* One-click Select All In Scope */}
            {(effectiveScopeCount > 0 || processedProducts.length > 0) && (
              <GlassButton
                type="button"
                onClick={handleOneClickSelectAllScope}
                disabled={selectingAllScope || bulkActionProcessing}
                className={`min-h-[34px] px-3 rounded-[8px] border text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer tabular-nums disabled:opacity-60 ${
                  isEntireScopeSelected
                    ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 border-zinc-900'
                    : 'bg-orange-50 dark:bg-orange-950/35 text-[#c2410c] dark:text-orange-300 border-orange-200 dark:border-orange-900/60'
                }`}
               material="tinted" tint={0.5}>
                {selectingAllScope ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : isEntireScopeSelected ? (
                  <CheckSquare className="w-3.5 h-3.5" />
                ) : (
                  <Square className="w-3.5 h-3.5" />
                )}
                <span>
                  {isEntireScopeSelected
                    ? `সিলেকশন বাতিল (${toBengaliNumber(selectedProductIds.length)})`
                    : `সব সিলেক্ট (${toBengaliNumber(effectiveScopeCount)})`}
                </span>
              </GlassButton>
            )}

            <span className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
              নির্বাচিত: <strong className="text-zinc-900 dark:text-zinc-100">{toBengaliNumber(selectedProductIds.length)}</strong>
            </span>
          </div>
        </div>

        {/* Drag Order Status Hint */}
        {sortOption !== 'placement' ? (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-zinc-50 dark:bg-zinc-900/80 border border-zinc-200/80 dark:border-zinc-800 text-[11px] text-zinc-600 dark:text-zinc-400">
            <span>
              ড্র্যাগ করে ম্যানুয়াল অর্ডার সাজাতে চাইলে ক্রম পরিবর্তন করে <strong>ম্যানুয়াল (উপরে/নিচে)</strong> নির্বাচন করুন।
            </span>
            <GlassButton
              type="button"
              onClick={() => setSortOption('placement')}
              className="text-[#c2410c] dark:text-orange-400 font-semibold underline cursor-pointer"
             tint={0.5}>
              ম্যানুয়ালে ফিরুন
            </GlassButton>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-orange-50/60 dark:bg-orange-950/20 border border-orange-200/60 dark:border-orange-900/40 text-[11px] text-zinc-700 dark:text-zinc-300">
            <span>
              {isReorderingProducts
                ? 'ম্যানুয়াল অর্ডার সেভ হচ্ছে...'
                : 'টিপ: বাম দিকের গ্রিপ (⋮⋮) ধরে টেনে প্রোডাক্টের ক্রম পরিবর্তন করুন। স্টোরফ্রন্টে দেখাতে Manual Incremental Sync প্রয়োজন।'}
            </span>
          </div>
        )}
      </div>

      {/* DUPLICATE SKU AUDIT BANNER */}
      {onNormalizeSkus && skuAudit.totalNeedsFix > 0 && (
        <div className="p-3 bg-amber-50/80 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 rounded-xl flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <p className="text-xs font-semibold text-amber-950 dark:text-amber-200 tabular-nums">
              ডুপ্লিকেট / কোডবিহীন SKU শনাক্ত: {toBengaliNumber(skuAudit.duplicateGroupsCount)}টি গ্রুপে {toBengaliNumber(skuAudit.totalNeedsFix)}টি আইটেম
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <GlassButton
              type="button"
              onClick={() => onNormalizeSkus('duplicates_only')}
              className="min-h-[34px] px-3 bg-amber-600 hover:bg-amber-700 text-white font-semibold rounded-[8px] text-[11px] cursor-pointer"
             material="tinted" tint={0.5}>
              ডুপ্লিকেট সিরিয়াল করুন
            </GlassButton>
            <GlassButton
              type="button"
              onClick={() => onNormalizeSkus('all_fresh')}
              className="min-h-[34px] px-3 bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 font-semibold rounded-[8px] text-[11px] cursor-pointer"
             material="tinted" tint={0.5}>
              সব নতুন সিরিয়াল
            </GlassButton>
          </div>
        </div>
      )}

      {/* STICKY MULTI-SUBCATEGORY BULK ACTIONS BAR */}
      {(selectedProductIds.length > 0 || scopeChips.length > 0) && (
        <div className="sticky top-[68px] z-30 p-3 bg-[#c2410c] text-white rounded-xl shadow-lg space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 font-semibold tabular-nums text-xs">
              <CheckSquare className="w-4 h-4 shrink-0" />
              <span>
                {toBengaliNumber(selectedProductIds.length)} টি প্রোডাক্ট নির্বাচিত
                {scopeNamesSummary ? ` (${scopeNamesSummary})` : ''}
              </span>

              {scopeChips.map((chip) => (
                <span
                  key={`${chip.kind}-${chip.id}`}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/20 text-white text-[11px] font-semibold"
                >
                  <span>{chip.label}</span>
                  {onRemoveScopeChip && (
                    <GlassButton
                      type="button"
                      onClick={() => onRemoveScopeChip(chip)}
                      className="hover:bg-white/25 rounded-full p-0.5 cursor-pointer"
                      aria-label={`${chip.label} সরান`}
                     tint={0.5}>
                      <X className="w-3 h-3" />
                    </GlassButton>
                  )}
                </span>
              ))}

              {scopeChips.length > 1 && onClearAllScopeChips && (
                <GlassButton
                  type="button"
                  onClick={onClearAllScopeChips}
                  className="text-[11px] underline text-orange-100 hover:text-white cursor-pointer"
                 tint={0.5}>
                  স্কোপ ক্লিয়ার
                </GlassButton>
              )}
            </div>

            <GlassButton
              type="button"
              disabled={bulkActionProcessing}
              onClick={() => {
                setSelectedProductIds([]);
                onClearAllScopeChips?.();
              }}
              className="p-1 text-orange-100 hover:text-white cursor-pointer disabled:opacity-60"
              title="সিলেকশন ক্লিয়ার করুন"
              aria-label="সিলেকশন ক্লিয়ার করুন"
             tint={0.5}>
              <X className="w-4 h-4" />
            </GlassButton>
          </div>

          {selectedProductIds.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap">
              <GlassButton
                type="button"
                disabled={bulkActionProcessing}
                onClick={() => onBulkMove(selectedProductIds)}
                className="min-h-[36px] px-3 bg-white text-zinc-900 hover:bg-orange-50 font-semibold rounded-[8px] text-[11px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
               material="tinted" tint={0.5}>
                <FolderInput className="w-3.5 h-3.5 text-[#c2410c]" />
                <span>ক্যাটাগরিতে সরান</span>
              </GlassButton>

              {onOpenBulkDialog && (
                <>
                  <GlassButton
                    type="button"
                    disabled={bulkActionProcessing}
                    onClick={() => onOpenBulkDialog('pricing')}
                    className="min-h-[36px] px-3 bg-white/95 text-zinc-900 hover:bg-orange-50 font-semibold rounded-[8px] text-[11px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                   material="tinted" tint={0.5}>
                    <DollarSign className="w-3.5 h-3.5 text-[#c2410c]" />
                    <span>দাম এডিট (±%)</span>
                  </GlassButton>
                  <GlassButton
                    type="button"
                    disabled={bulkActionProcessing}
                    onClick={() => onOpenBulkDialog('stock')}
                    className="min-h-[36px] px-3 bg-white/95 text-zinc-900 hover:bg-orange-50 font-semibold rounded-[8px] text-[11px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                   material="tinted" tint={0.5}>
                    <Boxes className="w-3.5 h-3.5 text-[#c2410c]" />
                    <span>স্টক</span>
                  </GlassButton>
                  <GlassButton
                    type="button"
                    disabled={bulkActionProcessing}
                    onClick={() => onOpenBulkDialog('flags')}
                    className="min-h-[36px] px-3 bg-[#104b98] hover:bg-blue-800 text-white font-semibold rounded-[8px] text-[11px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                   material="tinted" tint={0.5}>
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>ফ্ল্যাগ</span>
                  </GlassButton>
                </>
              )}

              {onBulkMovePlacement && (
                <>
                  <GlassButton
                    type="button"
                    disabled={bulkActionProcessing}
                    onClick={() => onBulkMovePlacement(selectedProductIds, 'top')}
                    className="min-h-[36px] px-3 bg-emerald-600 hover:bg-emerald-700 font-semibold text-white rounded-[8px] text-[11px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                   material="tinted" tint={0.5}>
                    <ArrowUpToLine className="w-3.5 h-3.5" />
                    <span>প্রথমে নিন</span>
                  </GlassButton>
                  <GlassButton
                    type="button"
                    disabled={bulkActionProcessing}
                    onClick={() => onBulkMovePlacement(selectedProductIds, 'bottom')}
                    className="min-h-[36px] px-3 bg-amber-700 hover:bg-amber-800 font-semibold text-white rounded-[8px] text-[11px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                   material="tinted" tint={0.5}>
                    <ArrowDownToLine className="w-3.5 h-3.5" />
                    <span>শেষে নিন</span>
                  </GlassButton>
                </>
              )}

              {onBulkSyncSizes && (
                <GlassButton
                  type="button"
                  disabled={bulkActionProcessing}
                  onClick={() => onBulkSyncSizes(selectedProductIds)}
                  className="min-h-[36px] px-3 bg-indigo-700 hover:bg-indigo-800 font-semibold text-white rounded-[8px] text-[11px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                 material="tinted" tint={0.5}>
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>অটো-সাইজ</span>
                </GlassButton>
              )}

              <GlassButton
                type="button"
                disabled={bulkActionProcessing}
                onClick={() => onBulkStatusUpdate(selectedProductIds, true)}
                className="min-h-[36px] px-3 bg-emerald-700 hover:bg-emerald-800 font-semibold text-white rounded-[8px] text-[11px] cursor-pointer disabled:opacity-60"
               material="tinted" tint={0.5}>
                সক্রিয়
              </GlassButton>

              <GlassButton
                type="button"
                disabled={bulkActionProcessing}
                onClick={() => onBulkStatusUpdate(selectedProductIds, false)}
                className="min-h-[36px] px-3 bg-zinc-800 hover:bg-zinc-900 font-semibold text-white rounded-[8px] text-[11px] cursor-pointer disabled:opacity-60"
               material="tinted" tint={0.5}>
                নিষ্ক্রিয়
              </GlassButton>

              {canBulkDelete && (
                <GlassButton
                  type="button"
                  disabled={bulkActionProcessing}
                  onClick={() => onBulkDelete(selectedProductIds)}
                  className="min-h-[36px] px-3 bg-rose-700 hover:bg-rose-800 font-semibold text-white rounded-[8px] text-[11px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                 material="tinted" tint={0.5}>
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>ডিলিট</span>
                </GlassButton>
              )}
            </div>
          )}
        </div>
      )}

      {/* SKELETON LOADERS */}
      {loading ? (
        <div className="space-y-2.5">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-16 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 flex items-center justify-between animate-pulse"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-zinc-200 dark:bg-zinc-800 rounded-lg" />
                <div className="space-y-2">
                  <div className="h-3.5 w-44 bg-zinc-200 dark:bg-zinc-800 rounded" />
                  <div className="h-2.5 w-24 bg-zinc-200 dark:bg-zinc-800 rounded" />
                </div>
              </div>
              <div className="h-6 w-24 bg-zinc-200 dark:bg-zinc-800 rounded" />
            </div>
          ))}
        </div>
      ) : processedProducts.length === 0 ? (
        /* EMPTY STATE */
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-10 sm:p-12 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-400 flex items-center justify-center mx-auto">
            <Package className="w-6 h-6" strokeWidth={1.5} />
          </div>
          <div>
            <h3 className="font-bold text-zinc-900 dark:text-zinc-50 text-sm">
              {unresolvedSubcategoryError
                ? 'নির্বাচিত সাব-ক্যাটাগরি খুঁজে পাওয়া যায়নি'
                : 'এই স্কোপে এখনো প্রোডাক্ট নেই'}
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 max-w-sm mx-auto">
              {unresolvedSubcategoryError
                ? 'নিরাপত্তার জন্য মূল ক্যাটাগরির প্রোডাক্ট দেখানো হয়নি। সঠিক সাব-ক্যাটাগরি নির্বাচন করুন বা স্কোপ ক্লিয়ার করুন।'
                : 'নতুন প্রোডাক্ট যুক্ত করলে নির্বাচিত ক্যাটাগরি ও সাব-ক্যাটাগরি স্বয়ংক্রিয়ভাবে প্রিসিলেক্ট থাকবে।'}
            </p>
          </div>
          <div className="flex items-center justify-center gap-2 flex-wrap">
            {unresolvedSubcategoryError && onResetToAllScope && (
              <GlassButton
                type="button"
                onClick={onResetToAllScope}
                className="min-h-[40px] px-4 rounded-[10px] border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-300 cursor-pointer"
               tint={0.5}>
                সব ক্যাটাগরিতে ফিরুন
              </GlassButton>
            )}
            {quickFilter !== 'all' && (
              <GlassButton
                type="button"
                onClick={() => setQuickFilter('all')}
                className="min-h-[40px] px-4 rounded-[10px] border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-300 cursor-pointer"
               tint={0.5}>
                ফিল্টার মুছুন
              </GlassButton>
            )}
            {!unresolvedSubcategoryError && (
              <GlassButton
                type="button"
                onClick={onOpenAddModal}
                className="min-h-[40px] px-4 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] inline-flex items-center gap-1.5 cursor-pointer"
               material="tinted" tint={0.5}>
                <Plus className="w-4 h-4" />
                <span>নতুন প্রোডাক্ট</span>
              </GlassButton>
            )}
          </div>
        </div>
      ) : groupByCode && groupedProducts ? (
        /* GROUPED BY SKU CODE VIEW */
        <div className="space-y-2.5">
          {groupedProducts.map((group) => {
            const isGroupExpanded = Boolean(expandedGroups[group.code]);
            const firstItem = group.items[0];
            return (
              <div
                key={group.code}
                className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden"
              >
                <div
                  onClick={() =>
                    setExpandedGroups((prev) => ({ ...prev, [group.code]: !isGroupExpanded }))
                  }
                  className="p-3.5 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100/80 dark:hover:bg-zinc-800/80 transition-colors flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <input
                      type="checkbox"
                      checked={
                        group.items.length > 0 &&
                        group.items.every((item) => selectedIdSet.has(item.id))
                      }
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => toggleSelectGroup(group.items, e)}
                      className="w-4 h-4 accent-[#c2410c] cursor-pointer shrink-0"
                    />
                    {isGroupExpanded ? (
                      <ChevronDown className="w-4 h-4 text-zinc-400 shrink-0" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-zinc-400 shrink-0" />
                    )}
                    <div className="w-10 h-10 bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-lg overflow-hidden shrink-0 flex items-center justify-center">
                      <img
                        src={getThumbnailProductImageUrl(firstItem.image_url, 200)}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        onError={handleHdImageError}
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-zinc-900 dark:text-zinc-50 text-xs truncate">
                          {firstItem.name}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-400 font-mono text-[10px] font-semibold">
                          #{group.code}
                        </span>
                      </div>
                      <p className="text-[11px] text-zinc-500 tabular-nums">
                        {toBengaliNumber(group.items.length)} টি ভ্যারিয়েন্ট
                      </p>
                    </div>
                  </div>
                  <span className="font-bold text-[#c2410c] dark:text-orange-400 font-mono tabular-nums text-sm">
                    ৳{toBengaliNumber(firstItem.reseller_price)}
                  </span>
                </div>

                {isGroupExpanded && (
                  <div className="divide-y divide-zinc-100 dark:divide-zinc-800 p-2">
                    {group.items.map((item) => (
                      <div
                        key={item.id}
                        className="p-2.5 flex items-center justify-between gap-3 hover:bg-zinc-50 dark:hover:bg-zinc-900/60 rounded-lg"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <input
                            type="checkbox"
                            checked={selectedIdSet.has(item.id)}
                            onChange={(e) => toggleSelectOne(item.id, e)}
                            className="w-4 h-4 accent-[#c2410c] cursor-pointer"
                          />
                          <div className="min-w-0">
                            <p className="font-semibold text-zinc-800 dark:text-zinc-200 truncate">
                              {item.name}
                            </p>
                            <span className="text-[10px] text-zinc-500">
                              {[
                                item.colors?.filter((c) => c && c.toLowerCase() !== 'default').join(', '),
                                item.sizes?.filter(Boolean).join(', '),
                              ]
                                .filter(Boolean)
                                .join(' | ') || 'ভ্যারিয়েন্ট নেই'}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-bold text-[#c2410c] font-mono tabular-nums">
                            ৳{toBengaliNumber(item.reseller_price)}
                          </span>
                          <GlassButton
                            type="button"
                            onClick={() => onOpenEditModal(item)}
                            className="p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-lg cursor-pointer"
                            title="এডিট"
                           tint={0.5}>
                            <Edit3 className="w-3.5 h-3.5" />
                          </GlassButton>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : viewMode === 'grid' ? (
        /* GRID VIEW (click image/card to edit, drag handle for manual order) */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5 items-start">
          {processedProducts.map((p) => {
            const isSelected = selectedIdSet.has(p.id);
            const isHighlighted = highlightedProductId === p.id;
            const isDragOver = dragOverId === p.id && draggedId !== p.id;

            return (
              <div
                key={p.id}
                draggable={canDragReorder}
                onDragStart={(e) => handleDragStart(p.id, e)}
                onDragOver={(e) => {
                  if (!canDragReorder) return;
                  e.preventDefault();
                  setDragOverId(p.id);
                }}
                onDragLeave={() => setDragOverId((prev) => (prev === p.id ? null : prev))}
                onDrop={() => void handleDropOn(p.id)}
                onDragEnd={() => {
                  setDraggedId(null);
                  setDragOverId(null);
                }}
                onClick={() => onOpenEditModal(p)}
                className={`bg-white dark:bg-[#111113] border rounded-xl p-3 space-y-2.5 transition-all cursor-pointer group ${
                  isDragOver
                    ? 'border-[#104b98] ring-2 ring-[#104b98]/40'
                    : isHighlighted || isSelected
                    ? 'border-[#c2410c] bg-orange-50/15 dark:bg-orange-950/15'
                    : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
                }`}
              >
                <div className="relative rounded-lg overflow-hidden bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                  <div className="absolute top-2 left-2 z-10 flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => toggleSelectOne(p.id, e)}
                      className="w-4 h-4 accent-[#c2410c] cursor-pointer"
                    />
                    {canDragReorder && (
                      <span
                        className="p-0.5 rounded bg-white/90 dark:bg-zinc-900/90 text-zinc-500 cursor-grab active:cursor-grabbing"
                        title="ড্র্যাগ করে ক্রম সাজান"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <GripVertical className="w-3.5 h-3.5" />
                      </span>
                    )}
                  </div>

                  {p.image_url ? (
                    <img
                      src={getThumbnailProductImageUrl(p.image_url, 400)}
                      alt={p.name}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      onError={handleHdImageError}
                      className="w-full aspect-[4/3] object-contain bg-white dark:bg-zinc-950 block"
                    />
                  ) : (
                    <div className="w-full aspect-[4/3] flex items-center justify-center">
                      <Package className="w-8 h-8 text-zinc-400" strokeWidth={1.5} />
                    </div>
                  )}

                  <span className="absolute bottom-2 left-2 bg-zinc-900/85 text-white px-2 py-0.5 rounded-md font-mono text-[10px]">
                    #{p.code || 'N/A'}
                  </span>
                  <span
                    className={`absolute top-2 right-2 px-2 py-0.5 rounded-md font-semibold text-[10px] tabular-nums ${
                      (p.sort_order ?? 0) > 0
                        ? 'bg-emerald-700 text-white'
                        : (p.sort_order ?? 0) < 0
                        ? 'bg-[#c2410c] text-white'
                        : 'bg-zinc-800 text-white'
                    }`}
                  >
                    {toBengaliNumber(p.sort_order ?? 0)}
                  </span>
                </div>

                <div className="space-y-1">
                  <h4 className="font-bold text-zinc-900 dark:text-zinc-50 text-xs line-clamp-2 leading-snug">
                    {p.name}
                  </h4>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                    {p.main_category_name || p.category_name}
                    {p.subcategory_name ? ` › ${p.subcategory_name}` : ''}
                  </p>
                </div>

                <div
                  className="flex items-center justify-between pt-2 border-t border-zinc-100 dark:border-zinc-800 gap-1"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div>
                    <span className="font-bold text-[#c2410c] dark:text-orange-400 font-mono tabular-nums text-sm">
                      ৳{toBengaliNumber(p.reseller_price)}
                    </span>
                    <span className="block text-[10px] text-zinc-500 tabular-nums">
                      স্টক: {toBengaliNumber(p.stock_quantity ?? 0)}
                    </span>
                  </div>

                  <div className="flex items-center gap-1">
                    {onQuickPreview && (
                      <GlassButton
                        type="button"
                        onClick={() => onQuickPreview(p)}
                        className="p-2 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-300 cursor-pointer"
                        title="কুইক প্রিভিউ"
                       tint={0.5}>
                        <Eye className="w-3.5 h-3.5" />
                      </GlassButton>
                    )}
                    {onCloneProduct && (
                      <GlassButton
                        type="button"
                        onClick={() => onCloneProduct(p)}
                        className="p-2 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-300 cursor-pointer"
                        title="ক্লোন করুন"
                       tint={0.5}>
                        <CopyPlus className="w-3.5 h-3.5" />
                      </GlassButton>
                    )}
                    <GlassButton
                      type="button"
                      onClick={() => onToggleStatus(p)}
                      className={`px-2 py-1.5 rounded-lg text-[10px] font-semibold border cursor-pointer ${
                        p.is_active
                          ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900/50'
                          : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-500 border-zinc-200 dark:border-zinc-700'
                      }`}
                     material="tinted" tint={0.5}>
                      {p.is_active ? 'On' : 'Off'}
                    </GlassButton>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* TABLE VIEW with Drag Handle + Inline Editing + Quick Actions */
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[940px]">
              <thead>
                <tr className="bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                  <th className="py-3 px-3 w-16">
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={isAllSelected}
                        onChange={toggleSelectAll}
                        className="w-4 h-4 accent-[#c2410c] cursor-pointer"
                        aria-label="সব সিলেক্ট করুন"
                      />
                    </div>
                  </th>
                  <th className="py-3 px-3">প্রোডাক্ট ও ক্যাটাগরি</th>
                  <th className="py-3 px-3">SKU</th>
                  <th className="py-3 px-3">অর্ডার</th>
                  <th className="py-3 px-3">রিসেলার দাম (ক্লিক এডিট)</th>
                  <th className="py-3 px-3">MRP (ক্লিক এডিট)</th>
                  <th className="py-3 px-3">স্টক (ক্লিক এডিট)</th>
                  <th className="py-3 px-3">স্ট্যাটাস</th>
                  <th className="py-3 px-3 text-right">অ্যাকশন</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800 text-xs">
                {processedProducts.map((p) => {
                  const isSelected = selectedIdSet.has(p.id);
                  const isHighlighted = highlightedProductId === p.id;
                  const isDragOver = dragOverId === p.id && draggedId !== p.id;
                  const sortVal = p.sort_order ?? 0;

                  const renderInlineNumberCell = (
                    field: 'reseller_price' | 'regular_price' | 'stock_quantity',
                    displayPrefix: string,
                    className: string
                  ) => {
                    const isEditing =
                      editingCell?.productId === p.id && editingCell.field === field;
                    const isSaving = savingCellKey === `${p.id}:${field}`;
                    const value = Number(p[field] ?? 0);

                    if (isEditing) {
                      return (
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            min={0}
                            autoFocus
                            value={editingCell.value}
                            onChange={(e) =>
                              setEditingCell({ ...editingCell, value: e.target.value })
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void handleInlineSave(p);
                              if (e.key === 'Escape') setEditingCell(null);
                            }}
                            onBlur={() => void handleInlineSave(p)}
                            className="w-20 h-8 px-2 rounded-md border border-[#c2410c] bg-white dark:bg-zinc-950 font-mono text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none"
                          />
                          <GlassButton
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              void handleInlineSave(p);
                            }}
                            className="p-1 rounded bg-[#c2410c] text-white cursor-pointer"
                            aria-label="সেভ করুন"
                           material="tinted" tint={0.5}>
                            <Check className="w-3 h-3" />
                          </GlassButton>
                        </div>
                      );
                    }

                    return (
                      <GlassButton
                        type="button"
                        disabled={!onInlineUpdate || isSaving}
                        onClick={() =>
                          setEditingCell({
                            productId: p.id,
                            field,
                            value: String(value),
                          })
                        }
                        className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md border border-transparent hover:border-zinc-300 dark:hover:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 transition-colors cursor-pointer disabled:cursor-default tabular-nums font-mono ${className}`}
                        title={onInlineUpdate ? 'ক্লিক করে সরাসরি এডিট করুন' : undefined}
                       tint={0.5}>
                        {isSaving ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <span>
                            {displayPrefix}
                            {toBengaliNumber(value)}
                          </span>
                        )}
                      </GlassButton>
                    );
                  };

                  return (
                    <tr
                      key={p.id}
                      draggable={canDragReorder}
                      onDragStart={(e) => handleDragStart(p.id, e)}
                      onDragOver={(e) => {
                        if (!canDragReorder) return;
                        e.preventDefault();
                        setDragOverId(p.id);
                      }}
                      onDragLeave={() => setDragOverId((prev) => (prev === p.id ? null : prev))}
                      onDrop={() => void handleDropOn(p.id)}
                      onDragEnd={() => {
                        setDraggedId(null);
                        setDragOverId(null);
                      }}
                      className={`transition-colors ${
                        isDragOver
                          ? 'bg-blue-50/70 dark:bg-blue-950/30 outline outline-2 outline-[#104b98]'
                          : isHighlighted
                          ? 'bg-orange-50/70 dark:bg-orange-950/20'
                          : isSelected
                          ? 'bg-orange-50/30 dark:bg-orange-950/10'
                          : 'hover:bg-zinc-50 dark:hover:bg-zinc-900/60'
                      }`}
                    >
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`text-zinc-400 ${
                              canDragReorder
                                ? 'cursor-grab active:cursor-grabbing hover:text-[#c2410c]'
                                : 'opacity-30 cursor-not-allowed'
                            }`}
                            title={
                              canDragReorder
                                ? 'ড্র্যাগ করে অর্ডার পরিবর্তন করুন'
                                : 'ম্যানুয়াল ক্রম নির্বাচন করুন'
                            }
                          >
                            <GripVertical className="w-4 h-4" />
                          </span>
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={(e) => toggleSelectOne(p.id, e)}
                            className="w-4 h-4 accent-[#c2410c] cursor-pointer"
                          />
                        </div>
                      </td>

                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-2.5">
                          <div className="w-10 h-10 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 overflow-hidden shrink-0 flex items-center justify-center">
                            {p.image_url ? (
                              <img
                                src={getThumbnailProductImageUrl(p.image_url, 200)}
                                alt=""
                                width={40}
                                height={40}
                                loading="lazy"
                                decoding="async"
                                referrerPolicy="no-referrer"
                                onError={handleHdImageError}
                                className="w-full h-full object-contain"
                              />
                            ) : (
                              <Package className="w-4 h-4 text-zinc-400" strokeWidth={1.5} />
                            )}
                          </div>
                          <div className="min-w-0">
                            <GlassButton
                              type="button"
                              onClick={() => onOpenEditModal(p)}
                              className="font-bold text-zinc-900 dark:text-zinc-50 hover:text-[#c2410c] dark:hover:text-orange-400 text-xs truncate max-w-[230px] block text-left cursor-pointer"
                             tint={0.5}>
                              {p.name}
                            </GlassButton>
                            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate max-w-[220px]">
                              {p.main_category_name || p.category_name || 'অশ্রেণীভুক্ত'}
                              {p.subcategory_name ? ` › ${p.subcategory_name}` : ''}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="py-2.5 px-3">
                        <GlassButton
                          type="button"
                          onClick={() => copyText(p.code || p.id, p.code ? 'SKU' : 'ID')}
                          className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-zinc-700 dark:text-zinc-300 hover:text-[#c2410c] cursor-pointer"
                          title="SKU কপি করুন"
                         tint={0.5}>
                          <span>#{p.code || 'N/A'}</span>
                          <Copy className="w-3 h-3 opacity-60" />
                        </GlassButton>
                      </td>

                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold border font-mono tabular-nums ${
                            sortVal > 0
                              ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/50'
                              : sortVal < 0
                              ? 'bg-orange-50 dark:bg-orange-950/30 text-[#c2410c] dark:text-orange-400 border-orange-200 dark:border-orange-900/50'
                              : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 border-zinc-200 dark:border-zinc-800'
                          }`}
                        >
                          {toBengaliNumber(sortVal)}
                        </span>
                      </td>

                      <td className="py-2.5 px-3">
                        {renderInlineNumberCell(
                          'reseller_price',
                          '৳',
                          'font-bold text-[#c2410c] dark:text-orange-400 text-xs'
                        )}
                      </td>

                      <td className="py-2.5 px-3">
                        {renderInlineNumberCell(
                          'regular_price',
                          '৳',
                          'text-zinc-700 dark:text-zinc-300 text-xs'
                        )}
                      </td>

                      <td className="py-2.5 px-3">
                        {renderInlineNumberCell(
                          'stock_quantity',
                          '',
                          (p.stock_quantity ?? 0) <= 0
                            ? 'text-rose-600 dark:text-rose-400 font-semibold text-xs'
                            : 'text-zinc-800 dark:text-zinc-200 font-semibold text-xs'
                        )}
                      </td>

                      <td className="py-2.5 px-3">
                        <GlassButton
                          type="button"
                          onClick={() => onToggleStatus(p)}
                          className={`min-h-[30px] px-2.5 text-[10px] font-semibold rounded-lg border cursor-pointer ${
                            p.is_active
                              ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/50'
                              : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-500 dark:text-zinc-400 border-zinc-200 dark:border-zinc-700'
                          }`}
                         material="tinted" tint={0.5}>
                          {p.is_active ? 'Active' : 'Inactive'}
                        </GlassButton>
                      </td>

                      <td className="py-2.5 px-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {onQuickPreview && (
                            <GlassButton
                              type="button"
                              onClick={() => onQuickPreview(p)}
                              className="p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-300 rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
                              title="কুইক প্রিভিউ"
                             tint={0.5}>
                              <Eye className="w-3.5 h-3.5" />
                            </GlassButton>
                          )}
                          {onCloneProduct && (
                            <GlassButton
                              type="button"
                              onClick={() => onCloneProduct(p)}
                              className="p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-300 rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
                              title="ক্লোন করুন"
                             tint={0.5}>
                              <CopyPlus className="w-3.5 h-3.5" />
                            </GlassButton>
                          )}
                          {onMovePlacement && (
                            <>
                              <GlassButton
                                type="button"
                                onClick={() => onMovePlacement(p, 'top')}
                                className="p-2 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 rounded-lg border border-emerald-200 dark:border-emerald-900/50 cursor-pointer"
                                title="সবার প্রথমে নিন"
                               tint={0.5}>
                                <ArrowUpToLine className="w-3.5 h-3.5" />
                              </GlassButton>
                              <GlassButton
                                type="button"
                                onClick={() => onMovePlacement(p, 'bottom')}
                                className="p-2 hover:bg-orange-50 dark:hover:bg-orange-950/40 text-[#c2410c] dark:text-orange-400 rounded-lg border border-orange-200 dark:border-orange-900/50 cursor-pointer"
                                title="সবার শেষে নিন"
                               tint={0.5}>
                                <ArrowDownToLine className="w-3.5 h-3.5" />
                              </GlassButton>
                            </>
                          )}
                          <GlassButton
                            type="button"
                            onClick={() => onOpenEditModal(p)}
                            className="p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
                            title="এডিট"
                           tint={0.5}>
                            <Edit3 className="w-3.5 h-3.5" />
                          </GlassButton>
                          <GlassButton
                            type="button"
                            onClick={() => onDeleteProduct(p)}
                            className="p-2 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 rounded-lg border border-rose-200 dark:border-rose-900/50 cursor-pointer"
                            title="ডিলিট"
                           tint={0.5}>
                            <Trash2 className="w-3.5 h-3.5" />
                          </GlassButton>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {!loading && loadingMore && (
        <div className="space-y-2 pt-1">
          {Array.from({ length: 3 }).map((_, i) => (
            <div
              key={`more-skel-${i}`}
              className="h-14 bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl animate-pulse"
            />
          ))}
        </div>
      )}

      {!loading && onPageChange && effectiveScopeCount > 0 && (
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="text-zinc-500 dark:text-zinc-400 tabular-nums">
            দেখানো হচ্ছে{' '}
            <strong className="text-zinc-900 dark:text-zinc-100">
              {toBengaliNumber(rangeStart)}–{toBengaliNumber(rangeEnd)}
            </strong>{' '}
            / মোট{' '}
            <strong className="text-zinc-900 dark:text-zinc-100">
              {toBengaliNumber(effectiveScopeCount)}
            </strong>{' '}
            টি
          </span>
          <div className="flex items-center gap-2">
            <GlassButton
              type="button"
              onClick={() => onPageChange(Math.max(1, currentPage - 1))}
              disabled={currentPage <= 1 || loadingMore}
              className="min-h-[38px] px-3 rounded-[9px] border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
             material="tinted" tint={0.5}>
              <ChevronLeft className="w-4 h-4" />
              <span>আগের পৃষ্ঠা</span>
            </GlassButton>
            <span className="px-2.5 py-1.5 rounded-[8px] bg-orange-50 dark:bg-orange-950/35 border border-orange-200 dark:border-orange-900/60 text-[#c2410c] dark:text-orange-300 font-semibold tabular-nums">
              পৃষ্ঠা {toBengaliNumber(currentPage)} / {toBengaliNumber(totalPages)}
            </span>
            <GlassButton
              type="button"
              onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
              disabled={currentPage >= totalPages || loadingMore}
              className="min-h-[38px] px-3 rounded-[9px] border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
             material="tinted" tint={0.5}>
              <span>পরের পৃষ্ঠা</span>
              <ChevronRight className="w-4 h-4" />
            </GlassButton>
          </div>
        </div>
      )}

      {!loading && !onPageChange && hasMore && onLoadMore && (
        <div className="flex justify-center pt-2">
          <GlassButton
            type="button"
            onClick={onLoadMore}
            disabled={loadingMore}
            className="min-h-[42px] px-5 bg-white dark:bg-[#111113] hover:bg-orange-50 dark:hover:bg-orange-950/30 text-[#c2410c] dark:text-orange-400 border border-orange-200 dark:border-orange-900/50 rounded-[10px] font-semibold text-xs cursor-pointer disabled:opacity-50 tabular-nums"
           material="tinted" tint={0.5}>
            {loadingMore
              ? 'আরো লোড হচ্ছে...'
              : `আরো প্রোডাক্ট দেখুন (${toBengaliNumber(products.length)} / ${toBengaliNumber(
                  totalProductsCount || products.length
                )})`}
          </GlassButton>
        </div>
      )}
    </div>
  );
}
