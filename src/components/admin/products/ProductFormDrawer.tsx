import React, { useState, useEffect, useRef, ChangeEvent } from 'react';
import { 
  X, Info, ListTree, Image as ImageIcon, DollarSign, Ruler, ToggleLeft, 
  Upload, Trash2, Star, Check, AlertCircle, Plus, RefreshCw, ArrowUpDown, Video, Layers, CheckCircle2,
  Sparkles, ArrowUpToLine, ArrowDownToLine, Hash, ChevronLeft, ChevronRight,
  Eye, RotateCcw, AlertTriangle, Package
} from 'lucide-react';
import {
  ProductFormData,
  AdminProductItem,
  fetchNextSerialProductCode,
  fetchNextSerialProductCodeBatch,
  generateSerialProductCodeBatch,
  uploadProductImage
} from '../../../lib/productsService';
import { MainCategorySection, toBengaliNumber } from '../../../data/categoryCatalog';
import {
  compressImageClientSide,
  compressImageToBlob,
  getHdProductImageUrl,
  handleHdImageError,
  normalizeExternalImageUrl,
  normalizeProductSourceImageUrl,
} from '../../../lib/imageOptimizer';
import { uploadToSiteAssets } from '../../../lib/storageService';
import { extractSizesFromDescription } from '../../../lib/extractSizesFromDescription';
import { getProductPostImages } from '../../../lib/postMedia';
import { checkDuplicateProductCode } from './adminProductService';
import { GlassButton } from '@/components/liquid-glass';

export interface CreatedCategorySelection {
  nonce: number;
  mainCategoryId: string;
  mainCategoryName: string;
  subcategoryId?: string;
  subcategoryName?: string;
}

interface ProductFormDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (formData: ProductFormData) => Promise<boolean | void>;
  initialData?: AdminProductItem | null;
  isCloning?: boolean;
  cloneSourceId?: string;
  isLoadingDetails?: boolean;
  detailsError?: string | null;
  onRetryLoadDetails?: () => void;
  categoriesHierarchy: MainCategorySection[];
  isSubmitting: boolean;
  formError?: string;
  initialCategoryId?: string;
  initialSubcategoryId?: string;
  onOpenCreateCategoryShortcut?: () => void;
  selectedCreatedCategory?: CreatedCategorySelection | null;
  splitPartialRemainingUrls?: { urls: string[]; nonce: number } | null;
}

const UNITS = ['Piece', 'Kg', 'Gram', 'Liter', 'Meter', 'Pair', 'Box', 'Set'];
const MAX_IMAGES = 40;
const COMMON_SIZES = ['S', 'M', 'L', 'XL', 'XXL', '3XL', 'Free Size'];
const COMMON_COLORS = ['Black', 'White', 'Navy Blue', 'Red', 'Maroon', 'Olive', 'Ash Grey', 'Blue', 'Green', 'Pink', 'Yellow', 'Brown'];

function getUnitBnLabel(unitStr: string): string {
  if (!unitStr) return 'পিস';
  const lower = unitStr.trim().toLowerCase();
  if (lower === 'piece' || lower === 'pisc' || lower === 'পিস') return 'পিস (Piece)';
  if (lower === 'dozen' || lower === 'ডজন') return 'ডজন (Dozen)';
  if (lower === 'box' || lower === 'বক্স') return 'বক্স (Box)';
  if (lower === 'carton' || lower === 'কার্টন') return 'কার্টন (Carton)';
  if (lower === 'packet' || lower === 'প্যাকেট') return 'প্যাকেট (Packet)';
  if (lower === 'set' || lower === 'সেট') return 'সেট (Set)';
  if (lower === 'pair' || lower === 'জোড়া') return 'জোড়া (Pair)';
  if (lower === 'kg' || lower === 'কেজি') return 'কেজি (Kg)';
  if (lower === 'gram' || lower === 'গ্রাম') return 'গ্রাম (Gram)';
  if (lower === 'liter' || lower === 'লিটার') return 'লিটার (Liter)';
  if (lower === 'meter' || lower === 'মিটার') return 'মিটার (Meter)';
  return unitStr;
}

interface ProductFormInternalState {
  name: string;
  code: string;
  main_category_id: string;
  main_category_name: string;
  subcategory_id: string;
  subcategory_name: string;
  description: string;
  reseller_price: number | '';
  regular_price: number | '';
  cost_price: number | '';
  stock_quantity: number | '';
  stock_status: 'in_stock' | 'low_stock' | 'out_of_stock';
  image_url: string;
  gallery: string[];
  sizes: string[];
  colors: string[];
  unit: string;
  is_verified: boolean;
  rating?: number;
  is_active: boolean;
  is_boosting: boolean;
  is_top_selling: boolean;
  sales_count: number;
  is_new_post: boolean;
  is_placement_top: boolean;
  display_placement: 'top' | 'bottom' | 'keep' | 'custom';
  sort_order: number;
}

export default function ProductFormDrawer({
  isOpen,
  onClose,
  onSubmit,
  initialData,
  isCloning = false,
  cloneSourceId,
  isLoadingDetails = false,
  detailsError = null,
  onRetryLoadDetails,
  categoriesHierarchy,
  isSubmitting,
  formError,
  initialCategoryId,
  initialSubcategoryId,
  onOpenCreateCategoryShortcut,
  selectedCreatedCategory,
  splitPartialRemainingUrls
}: ProductFormDrawerProps) {
  // Form State: Starts completely clean and empty for new products
  const [formData, setFormData] = useState<ProductFormInternalState>({
    name: '',
    code: '',
    main_category_id: '',
    main_category_name: '',
    subcategory_id: '',
    subcategory_name: '',
    description: '',
    reseller_price: '',
    regular_price: '',
    cost_price: '',
    stock_quantity: '',
    stock_status: 'in_stock',
    image_url: '',
    gallery: [],
    sizes: [],
    colors: [],
    unit: 'Piece',
    is_verified: false,
    rating: 5,
    is_active: true,
    is_boosting: false,
    is_top_selling: false,
    sales_count: 0,
    is_new_post: true,
    is_placement_top: true,
    display_placement: 'top',
    sort_order: 0
  });

  // Auxiliary inputs & states
  const [videoUrlInput, setVideoUrlInput] = useState('');
  const [sizesInput, setSizesInput] = useState('');
  const [autoExtractSize, setAutoExtractSize] = useState(true);
  const [manualSizeOverride, setManualSizeOverride] = useState(false);
  const [colorsInput, setColorsInput] = useState('');
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [imageUrlError, setImageUrlError] = useState<string | null>(null);
  const [brokenPreviewUrls, setBrokenPreviewUrls] = useState<Record<string, boolean>>({});
  const [compressing, setCompressing] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [showUnsavedWarning, setShowUnsavedWarning] = useState(false);
  const [activeSection, setActiveSection] = useState<string>('field-name-card');
  const [pendingDraft, setPendingDraft] = useState<{
    formData: ProductFormData;
    sizesInput: string;
    colorsInput: string;
    videoUrlInput: string;
    savedAt: number;
  } | null>(null);
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);
  const formScrollRef = useRef<HTMLFormElement | null>(null);

  const draftStorageKey = isCloning
    ? `bexo_product_draft_clone_${cloneSourceId || 'copy'}`
    : `bexo_product_draft_${initialData?.id || 'new'}`;

  const clearSavedDraft = () => {
    try {
      localStorage.removeItem(draftStorageKey);
    } catch {
      // Ignore storage errors
    }
    setPendingDraft(null);
    setDraftSavedAt(null);
  };

  const scrollToSection = (sectionId: string) => {
    setActiveSection(sectionId);
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  // Field-level missing validation states
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [validationList, setValidationList] = useState<string[]>([]);

  // Live duplicate SKU code check
  const [isCheckingCode, setIsCheckingCode] = useState(false);
  const [codeDuplicateWarning, setCodeDuplicateWarning] = useState<string | null>(null);
  const [codeCheckError, setCodeCheckError] = useState<string | null>(null);

  // Authoritative server-side serial SKU preview for multi-photo split mode
  const [authoritativeSerialBatch, setAuthoritativeSerialBatch] = useState<string[] | null>(null);
  const [isLoadingSerialPreview, setIsLoadingSerialPreview] = useState(false);
  const [serialPreviewIsFallback, setSerialPreviewIsFallback] = useState(false);
  const serialPreviewSeqRef = useRef(0);

  // Drag & drop image reordering
  const [draggedImgIdx, setDraggedImgIdx] = useState<number | null>(null);
  const [splitAsSerialProducts, setSplitAsSerialProducts] = useState(false);
  const [manualSplitOverride, setManualSplitOverride] = useState(false);

  const hydratedProductIdRef = useRef<string | null>(null);
  const hydratedFullDetailRef = useRef<boolean>(false);
  const hasUnsavedChangesRef = useRef(false);
  const dirtyFieldsRef = useRef<Set<string>>(new Set());
  const autoExtractSizeRef = useRef<boolean>(true);
  const manualSizeOverrideRef = useRef<boolean>(false);

  useEffect(() => {
    hasUnsavedChangesRef.current = hasUnsavedChanges;
  }, [hasUnsavedChanges]);

  useEffect(() => {
    autoExtractSizeRef.current = autoExtractSize;
  }, [autoExtractSize]);

  useEffect(() => {
    manualSizeOverrideRef.current = manualSizeOverride;
  }, [manualSizeOverride]);

  const categoriesHierarchyRef = useRef<MainCategorySection[]>(categoriesHierarchy);
  const appliedCreatedCategoryNonceRef = useRef<number | null>(null);
  const appliedSplitPartialNonceRef = useRef<number | null>(null);
  const codeCheckSeqRef = useRef(0);

  useEffect(() => {
    categoriesHierarchyRef.current = categoriesHierarchy;
  }, [categoriesHierarchy]);

  const resolveProductCategory = (prod: AdminProductItem, hierarchy: MainCategorySection[]) => {
    let mainId =
      prod.main_category_id && prod.main_category_id !== 'uncategorized'
        ? prod.main_category_id
        : '';
    let mainName = mainId ? (prod.main_category_name || prod.category_name || '') : '';
    let subId =
      prod.subcategory_id && prod.subcategory_id !== 'uncategorized'
        ? prod.subcategory_id
        : '';
    let subName = subId ? (prod.subcategory_name || prod.sub_category || '') : '';

    if ((!mainId || !subId) && hierarchy.length > 0) {
      const catUuid = prod.category_id ? String(prod.category_id) : '';
      if (catUuid) {
        for (const main of hierarchy) {
          if ((main as any).dbId === catUuid || main.id === catUuid) {
            mainId = main.id;
            mainName = main.nameBn || main.name;
            break;
          }
          const subMatch = main.subcategories.find(
            (s) => (s as any).dbId === catUuid || s.id === catUuid
          );
          if (subMatch) {
            mainId = main.id;
            mainName = main.nameBn || main.name;
            subId = subMatch.id;
            subName = subMatch.name;
            break;
          }
        }
      }
    }

    if (mainId && !mainName) {
      const matchedMain = hierarchy.find((c) => c.id === mainId);
      if (matchedMain) mainName = matchedMain.nameBn || matchedMain.name;
    }
    if (mainId && subId && !subName) {
      const matchedMain = hierarchy.find((c) => c.id === mainId);
      const matchedSub = matchedMain?.subcategories.find((s) => s.id === subId || s.slug === subId);
      if (matchedSub) subName = matchedSub.name;
    }

    return { mainId, mainName, subId, subName };
  };

  useEffect(() => {
    if (!isOpen) {
      hydratedProductIdRef.current = null;
      hydratedFullDetailRef.current = false;
      hasUnsavedChangesRef.current = false;
      appliedCreatedCategoryNonceRef.current = null;
      appliedSplitPartialNonceRef.current = null;
      codeCheckSeqRef.current += 1;
      setIsCheckingCode(false);
      setCodeDuplicateWarning(null);
      dirtyFieldsRef.current.clear();
      setPendingDraft(null);
      setDraftSavedAt(null);
      return;
    }

    try {
      const rawDraft = localStorage.getItem(draftStorageKey);
      if (rawDraft) {
        const parsed = JSON.parse(rawDraft);
        if (parsed && parsed.formData && typeof parsed.savedAt === 'number') {
          setPendingDraft(parsed);
        } else {
          setPendingDraft(null);
        }
      } else {
        setPendingDraft(null);
      }
    } catch {
      setPendingDraft(null);
    }

    const hierarchy = categoriesHierarchyRef.current;

    const incomingId = isCloning
      ? `__clone__${cloneSourceId || 'copy'}`
      : (initialData?.id || '__new__');
    const isSameOpenProduct = hydratedProductIdRef.current === incomingId;
    const incomingIsFullDetail = Boolean(initialData && !isLoadingDetails && !detailsError);

    // If full detail for the open Edit product just arrived, hydrate all non-dirty fields
    if (isSameOpenProduct) {
      if (initialData && incomingIsFullDetail && !hydratedFullDetailRef.current) {
        hydratedFullDetailRef.current = true;
        const dirty = dirtyFieldsRef.current;

        const rawColors = Array.isArray(initialData.colors)
          ? initialData.colors
          : typeof (initialData as any).colors === 'string' && String((initialData as any).colors).trim()
          ? String((initialData as any).colors).split(',')
          : [];
        const cleanedColors = rawColors
          .map(c => String(c).trim())
          .filter(c => Boolean(c) && c.toLowerCase() !== 'default');

        const rawSizes = Array.isArray(initialData.sizes)
          ? initialData.sizes
          : typeof (initialData as any).sizes === 'string' && String((initialData as any).sizes).trim()
          ? String((initialData as any).sizes).split(',')
          : [];
        const cleanedSizes = rawSizes.map(s => String(s).trim()).filter(Boolean);

        const incomingDesc = initialData.description || '';
        const extractedFromDesc = extractSizesFromDescription(incomingDesc);
        const shouldUseAutoExtracted =
          autoExtractSizeRef.current &&
          !manualSizeOverrideRef.current &&
          !dirty.has('sizes') &&
          extractedFromDesc.length > 0;
        const resolvedSizes = shouldUseAutoExtracted ? extractedFromDesc : cleanedSizes;

        const resolvedCat = resolveProductCategory(initialData, hierarchy);
        const initialRating =
          initialData.rating != null && Number(initialData.rating) > 0
            ? Math.min(5, Math.max(1, Math.round(Number(initialData.rating))))
            : 5;

        setFormData(prev => ({
          ...prev,
          name: dirty.has('name') ? prev.name : (initialData.name || prev.name),
          code: dirty.has('code') ? prev.code : (initialData.code || prev.code),
          main_category_id: dirty.has('category') ? prev.main_category_id : (resolvedCat.mainId || prev.main_category_id),
          main_category_name: dirty.has('category') ? prev.main_category_name : (resolvedCat.mainName || prev.main_category_name),
          subcategory_id: dirty.has('category') ? prev.subcategory_id : (resolvedCat.subId || prev.subcategory_id),
          subcategory_name: dirty.has('category') ? prev.subcategory_name : (resolvedCat.subName || prev.subcategory_name),
          description: dirty.has('description') ? prev.description : incomingDesc,
          reseller_price: dirty.has('reseller_price')
            ? prev.reseller_price
            : (initialData.reseller_price !== undefined ? initialData.reseller_price : prev.reseller_price),
          regular_price: dirty.has('regular_price')
            ? prev.regular_price
            : (initialData.regular_price !== undefined ? initialData.regular_price : prev.regular_price),
          cost_price: dirty.has('cost_price')
            ? prev.cost_price
            : (initialData.cost_price !== undefined ? initialData.cost_price : ''),
          stock_quantity: dirty.has('stock_quantity')
            ? prev.stock_quantity
            : (initialData.stock_quantity !== undefined ? initialData.stock_quantity : ''),
          stock_status: dirty.has('stock_status') ? prev.stock_status : (initialData.stock_status || 'in_stock'),
          image_url: dirty.has('gallery') ? prev.image_url : (initialData.image_url || prev.image_url),
          gallery: dirty.has('gallery')
            ? prev.gallery
            : (() => {
                const parsed = getProductPostImages({
                  image_url: initialData.image_url,
                  gallery: initialData.gallery,
                });
                return parsed.length > 0 ? parsed : prev.gallery;
              })(),
          sizes: (dirty.has('sizes') || manualSizeOverrideRef.current) ? prev.sizes : resolvedSizes,
          colors: dirty.has('colors') ? prev.colors : cleanedColors,
          unit: dirty.has('unit') ? prev.unit : (initialData.unit || 'Piece'),
          is_verified: dirty.has('flags') ? prev.is_verified : Boolean(initialData.is_verified),
          rating: dirty.has('rating') ? prev.rating : initialRating,
          is_active: dirty.has('flags') ? prev.is_active : (initialData.is_active ?? true),
          is_boosting: dirty.has('flags') ? prev.is_boosting : Boolean(initialData.is_boosting),
          is_top_selling: dirty.has('flags') ? prev.is_top_selling : Boolean(initialData.is_top_selling),
          sales_count: initialData.sales_count ?? prev.sales_count ?? 0,
          is_new_post: dirty.has('flags') ? prev.is_new_post : (initialData.is_new_post ?? initialData.is_new ?? false),
          sort_order: dirty.has('placement') ? prev.sort_order : (initialData.sort_order ?? 0),
          is_placement_top: dirty.has('placement') ? prev.is_placement_top : ((initialData.sort_order ?? 0) >= 0),
          display_placement: dirty.has('placement') ? prev.display_placement : 'keep',
        }));

        if (!dirty.has('sizes') && !manualSizeOverrideRef.current) {
          setSizesInput(resolvedSizes.join(', '));
        }
        if (!dirty.has('colors')) {
          setColorsInput(cleanedColors.join(', '));
        }
        if (!dirty.has('video')) {
          const vidMatch = incomingDesc.match(/\[VIDEO:(.*?)\]/);
          setVideoUrlInput(vidMatch && vidMatch[1] ? vidMatch[1].trim() : '');
        }
      }
      return;
    }

    hydratedProductIdRef.current = incomingId;
    hydratedFullDetailRef.current = !initialData || incomingIsFullDetail;
    dirtyFieldsRef.current.clear();

    setHasUnsavedChanges(false);
    hasUnsavedChangesRef.current = false;
    setShowUnsavedWarning(false);
    setCodeDuplicateWarning(null);
    setFieldErrors({});
    setValidationList([]);
    setImageUrlError(null);
    setBrokenPreviewUrls({});
    setSplitAsSerialProducts(false);
    setManualSplitOverride(false);
    // Always default Auto-Size to ON in both New & Edit modes per admin workflow requirement
    setAutoExtractSize(true);
    autoExtractSizeRef.current = true;
    setManualSizeOverride(false);
    manualSizeOverrideRef.current = false;

    if (initialData) {
      const rawColors = Array.isArray(initialData.colors)
        ? initialData.colors
        : typeof (initialData as any).colors === 'string' && String((initialData as any).colors).trim()
        ? String((initialData as any).colors).split(',')
        : [];
      const cleanedColors = rawColors
        .map(c => String(c).trim())
        .filter(c => Boolean(c) && c.toLowerCase() !== 'default');
      const rawSizes = Array.isArray(initialData.sizes)
        ? initialData.sizes
        : typeof (initialData as any).sizes === 'string' && String((initialData as any).sizes).trim()
        ? String((initialData as any).sizes).split(',')
        : [];
      const cleanedSizes = rawSizes.map(s => String(s).trim()).filter(Boolean);
      const incomingDesc = initialData.description || '';
      const extractedFromDesc = incomingIsFullDetail ? extractSizesFromDescription(incomingDesc) : [];
      const resolvedSizes =
        incomingIsFullDetail && extractedFromDesc.length > 0 ? extractedFromDesc : cleanedSizes;

      const initialRating =
        initialData.rating != null && Number(initialData.rating) > 0
          ? Math.min(5, Math.max(1, Math.round(Number(initialData.rating))))
          : 5;

      const resolvedCat = resolveProductCategory(initialData, hierarchy);
      setFormData({
        name: initialData.name || '',
        code: initialData.code || '',
        main_category_id: resolvedCat.mainId,
        main_category_name: resolvedCat.mainName,
        subcategory_id: resolvedCat.subId,
        subcategory_name: resolvedCat.subName,
        description: incomingDesc,
        reseller_price: initialData.reseller_price !== undefined ? initialData.reseller_price : '',
        regular_price: initialData.regular_price !== undefined ? initialData.regular_price : '',
        cost_price: initialData.cost_price !== undefined ? initialData.cost_price : '',
        stock_quantity: initialData.stock_quantity !== undefined ? initialData.stock_quantity : '',
        stock_status: initialData.stock_status || 'in_stock',
        image_url: initialData.image_url || '',
        gallery: getProductPostImages({
          image_url: initialData.image_url,
          gallery: initialData.gallery,
        }),
        sizes: resolvedSizes,
        colors: cleanedColors,
        unit: initialData.unit || 'Piece',
        is_verified: initialData.is_verified || false,
        rating: initialRating,
        is_active: initialData.is_active ?? true,
        is_boosting: Boolean(initialData.is_boosting),
        is_top_selling: Boolean(initialData.is_top_selling),
        sales_count: initialData.sales_count ?? 0,
        is_new_post: initialData.is_new_post ?? initialData.is_new ?? false,
        sort_order: initialData.sort_order ?? 0,
        is_placement_top: (initialData.sort_order ?? 0) >= 0,
        display_placement: 'keep'
      });

      setSizesInput(resolvedSizes.join(', '));
      setColorsInput(cleanedColors.join(', '));

      const vidMatch = incomingDesc.match(/\[VIDEO:(.*?)\]/);
      if (vidMatch && vidMatch[1]) {
        setVideoUrlInput(vidMatch[1].trim());
      } else {
        setVideoUrlInput('');
      }
    } else {
      // NEW PRODUCT MODE: Pre-fill selected sidebar category/subcategory if active, otherwise clean
      const matchedInitialMain = initialCategoryId
        ? hierarchy.find(
            c => c.id === initialCategoryId || c.nameBn === initialCategoryId || c.name === initialCategoryId
          )
        : undefined;
      const matchedInitialSub = initialSubcategoryId
        ? (matchedInitialMain
            ? matchedInitialMain.subcategories.find(
                s => s.id === initialSubcategoryId || s.slug === initialSubcategoryId || s.name === initialSubcategoryId
              )
            : hierarchy
                .flatMap(c => c.subcategories)
                .find(s => s.id === initialSubcategoryId || s.slug === initialSubcategoryId || s.name === initialSubcategoryId))
        : undefined;
      const resolvedMain = matchedInitialMain || (matchedInitialSub
        ? hierarchy.find(c => c.id === matchedInitialSub.categoryId)
        : undefined);

      setFormData({
        name: '',
        code: '',
        main_category_id: resolvedMain?.id || '',
        main_category_name: resolvedMain?.nameBn || resolvedMain?.name || '',
        subcategory_id: matchedInitialSub?.id || '',
        subcategory_name: matchedInitialSub?.name || '',
        description: '',
        reseller_price: '',
        regular_price: '',
        cost_price: '',
        stock_quantity: '',
        stock_status: 'in_stock',
        image_url: '',
        gallery: [],
        sizes: [],
        colors: [],
        unit: 'Piece',
        is_verified: false,
        rating: 5,
        is_active: true,
        is_boosting: false,
        is_top_selling: false,
        sales_count: 0,
        is_new_post: true,
        sort_order: 0,
        is_placement_top: true,
        display_placement: 'top'
      });

      setSizesInput('');
      setColorsInput('');
      setVideoUrlInput('');
      setImageUrlInput('');
    }
  }, [
    isOpen,
    initialData,
    isCloning,
    cloneSourceId,
    draftStorageKey,
    isLoadingDetails,
    detailsError,
    initialCategoryId,
    initialSubcategoryId,
  ]);

  // Resolve edit-mode category once categoriesHierarchy finishes loading, without resetting any open/dirty fields
  useEffect(() => {
    if (!isOpen || !initialData || categoriesHierarchy.length === 0) return;
    if (dirtyFieldsRef.current.has('category') || hasUnsavedChangesRef.current) return;
    const resolvedCat = resolveProductCategory(initialData, categoriesHierarchy);
    if (!resolvedCat.mainId) return;
    setFormData(prev => {
      if (prev.main_category_id) return prev;
      return {
        ...prev,
        main_category_id: resolvedCat.mainId,
        main_category_name: resolvedCat.mainName,
        subcategory_id: resolvedCat.subId,
        subcategory_name: resolvedCat.subName,
      };
    });
  }, [isOpen, initialData, categoriesHierarchy]);

  // Auto-select category created from inside the open product form while preserving every other field
  useEffect(() => {
    if (!isOpen || !selectedCreatedCategory?.mainCategoryId) return;
    if (appliedCreatedCategoryNonceRef.current === selectedCreatedCategory.nonce) return;
    appliedCreatedCategoryNonceRef.current = selectedCreatedCategory.nonce;

    dirtyFieldsRef.current.add('category');
    hasUnsavedChangesRef.current = true;
    setHasUnsavedChanges(true);
    setFieldErrors(prev => {
      if (!prev.category && !prev.subcategory) return prev;
      const copy = { ...prev };
      delete copy.category;
      delete copy.subcategory;
      return copy;
    });
    setFormData(prev => ({
      ...prev,
      main_category_id: selectedCreatedCategory.mainCategoryId,
      main_category_name: selectedCreatedCategory.mainCategoryName,
      subcategory_id: selectedCreatedCategory.subcategoryId || '',
      subcategory_name: selectedCreatedCategory.subcategoryName || '',
    }));
  }, [isOpen, selectedCreatedCategory]);

  // Keep only unsaved/failed URLs in gallery after partial split-gallery creation so retry never duplicates created products
  useEffect(() => {
    if (!isOpen || !splitPartialRemainingUrls) return;
    if (appliedSplitPartialNonceRef.current === splitPartialRemainingUrls.nonce) return;
    appliedSplitPartialNonceRef.current = splitPartialRemainingUrls.nonce;
    const remaining = Array.from(
      new Set((splitPartialRemainingUrls.urls || []).map(u => String(u || '').trim()).filter(Boolean))
    );
    if (remaining.length === 0) return;
    dirtyFieldsRef.current.add('gallery');
    hasUnsavedChangesRef.current = true;
    setHasUnsavedChanges(true);
    setFormData(prev => ({
      ...prev,
      gallery: remaining,
      image_url: remaining[0] || '',
    }));
  }, [isOpen, splitPartialRemainingUrls]);

  // Fetch authoritative serial SKU batch preview from Supabase RPC so preview matches saved codes
  const galleryCountForSerial = formData.gallery?.length || 0;
  const preferredStartCode = formData.code.trim();
  useEffect(() => {
    const isCreateOrClone = !initialData?.id || isCloning;
    if (!isOpen || !isCreateOrClone || !splitAsSerialProducts || galleryCountForSerial <= 1) {
      setAuthoritativeSerialBatch(null);
      setIsLoadingSerialPreview(false);
      setSerialPreviewIsFallback(false);
      return;
    }

    const seq = ++serialPreviewSeqRef.current;
    setIsLoadingSerialPreview(true);
    const timer = window.setTimeout(async () => {
      try {
        const batch = await fetchNextSerialProductCodeBatch(
          galleryCountForSerial,
          preferredStartCode || undefined
        );
        if (seq !== serialPreviewSeqRef.current) return;
        setAuthoritativeSerialBatch(batch);
        setSerialPreviewIsFallback(false);
      } catch {
        if (seq !== serialPreviewSeqRef.current) return;
        setAuthoritativeSerialBatch(
          generateSerialProductCodeBatch(galleryCountForSerial, {
            startCode: preferredStartCode || undefined,
          })
        );
        setSerialPreviewIsFallback(true);
      } finally {
        if (seq === serialPreviewSeqRef.current) {
          setIsLoadingSerialPreview(false);
        }
      }
    }, 250);

    return () => window.clearTimeout(timer);
  }, [isOpen, initialData?.id, isCloning, splitAsSerialProducts, galleryCountForSerial, preferredStartCode]);

  if (!isOpen) return null;

  const markUnsaved = (fieldKey?: string) => {
    if (fieldKey) {
      dirtyFieldsRef.current.add(fieldKey);
    }
    hasUnsavedChangesRef.current = true;
    if (!hasUnsavedChanges) setHasUnsavedChanges(true);
  };

  const clearFieldError = (key: string) => {
    setFieldErrors(prev => {
      if (!prev[key]) return prev;
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
  };

  const handleCloseAttempt = () => {
    if (hasUnsavedChanges) {
      setShowUnsavedWarning(true);
    } else {
      onClose();
    }
  };

  // Live duplicate code check (race-safe: stale async responses are ignored)
  const handleCodeChange = async (val: string) => {
    markUnsaved('code');
    clearFieldError('code');
    setFormData(prev => ({ ...prev, code: val }));
    const seq = ++codeCheckSeqRef.current;

    if (!val.trim()) {
      setIsCheckingCode(false);
      setCodeDuplicateWarning(null);
      setCodeCheckError(null);
      return;
    }

    setIsCheckingCode(true);
    setCodeCheckError(null);
    const result = await checkDuplicateProductCode(val, initialData?.id || undefined);
    if (seq !== codeCheckSeqRef.current) return;
    setIsCheckingCode(false);

    if (result.checkError) {
      setCodeDuplicateWarning(null);
      setCodeCheckError(`কোড যাচাই করা যায়নি: ${result.checkError}`);
    } else if (result.isDuplicate) {
      setCodeCheckError(null);
      setCodeDuplicateWarning(`সতর্কতা: কোড "${val.trim()}" ইতোমধ্যে "${result.existingProduct?.name || 'অন্য একটি'}" প্রোডাক্টে ব্যবহৃত হয়েছে!`);
    } else {
      setCodeCheckError(null);
      setCodeDuplicateWarning(null);
    }
  };

  const handleRetryCodeCheck = async () => {
    const currentVal = formData.code;
    if (!currentVal.trim()) return;
    await handleCodeChange(currentVal);
  };

  // Generate sequential serial SKU shortcut
  const handleGenerateCode = async () => {
    const seq = ++codeCheckSeqRef.current;
    setIsCheckingCode(true);
    try {
      const nextSerialCode = await fetchNextSerialProductCode();
      if (seq !== codeCheckSeqRef.current) return;
      await handleCodeChange(nextSerialCode);
    } catch {
      if (seq === codeCheckSeqRef.current) {
        setIsCheckingCode(false);
      }
    }
  };

  // Category Tree Selection
  const currentMainCat = categoriesHierarchy.find(c => c.id === formData.main_category_id);
  const currentSubcategories = currentMainCat?.subcategories || [];

  const handleSelectCategoryTree = (mainId: string, subId?: string) => {
    markUnsaved('category');
    clearFieldError('category');
    clearFieldError('subcategory');
    const main = categoriesHierarchy.find(c => c.id === mainId);
    if (!main) return;

    const sub = subId 
      ? main.subcategories.find(s => s.id === subId || s.slug === subId)
      : undefined;

    setFormData(prev => ({
      ...prev,
      main_category_id: main.id,
      main_category_name: main.nameBn,
      subcategory_id: sub ? sub.id : '',
      subcategory_name: sub ? sub.name : ''
    }));
  };

  // Reset category selection
  const handleResetCategory = () => {
    markUnsaved('category');
    setFormData(prev => ({
      ...prev,
      main_category_id: '',
      main_category_name: '',
      subcategory_id: '',
      subcategory_name: ''
    }));
  };

  // Sizes handlers
  const applyExtractedSizesFromDescription = (descText: string) => {
    const detected = extractSizesFromDescription(descText);
    setFormData(prev => ({ ...prev, sizes: detected }));
    setSizesInput(detected.join(', '));
  };

  const handleToggleAutoExtractSize = () => {
    const nextEnabled = !autoExtractSize;
    setAutoExtractSize(nextEnabled);
    autoExtractSizeRef.current = nextEnabled;
    if (nextEnabled) {
      dirtyFieldsRef.current.delete('sizes');
      setManualSizeOverride(false);
      manualSizeOverrideRef.current = false;
      markUnsaved('sizes');
      if (!isLoadingDetails || formData.description.trim()) {
        applyExtractedSizesFromDescription(formData.description);
      }
    }
  };

  const handleResyncSizesFromDescription = () => {
    dirtyFieldsRef.current.delete('sizes');
    markUnsaved('sizes');
    setManualSizeOverride(false);
    manualSizeOverrideRef.current = false;
    setAutoExtractSize(true);
    autoExtractSizeRef.current = true;
    applyExtractedSizesFromDescription(formData.description);
  };

  const handleRemoveSize = (sizeToRemove: string) => {
    markUnsaved('sizes');
    setManualSizeOverride(true);
    manualSizeOverrideRef.current = true;
    const updated = (formData.sizes || []).filter(s => s !== sizeToRemove);
    setFormData(prev => ({ ...prev, sizes: updated }));
    setSizesInput(updated.join(', '));
  };

  const handleToggleQuickSize = (sizeToToggle: string) => {
    markUnsaved('sizes');
    setManualSizeOverride(true);
    manualSizeOverrideRef.current = true;
    const current = formData.sizes || [];
    let updated: string[];
    if (current.includes(sizeToToggle)) {
      updated = current.filter(s => s !== sizeToToggle);
    } else {
      updated = [...current, sizeToToggle];
    }
    setFormData(prev => ({ ...prev, sizes: updated }));
    setSizesInput(updated.join(', '));
  };

  // Colors handlers
  const handleRemoveColor = (colorToRemove: string) => {
    markUnsaved('colors');
    const updated = (formData.colors || []).filter(c => c !== colorToRemove);
    setFormData(prev => ({ ...prev, colors: updated }));
    setColorsInput(updated.join(', '));
  };

  const handleToggleQuickColor = (colorToToggle: string) => {
    markUnsaved('colors');
    const current = formData.colors || [];
    const exists = current.some(c => c.toLowerCase() === colorToToggle.toLowerCase());
    const updated = exists
      ? current.filter(c => c.toLowerCase() !== colorToToggle.toLowerCase())
      : [...current, colorToToggle];
    setFormData(prev => ({ ...prev, colors: updated }));
    setColorsInput(updated.join(', '));
  };

  // Image Upload & Drag Reorder
  const isLikelyDirectImageUrl = (rawUrl: string): boolean => {
    const trimmed = rawUrl.trim();
    if (!trimmed) return false;
    if (trimmed.startsWith('data:image/') || trimmed.startsWith('/')) return true;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
      const host = parsed.hostname.toLowerCase();
      const path = parsed.pathname.toLowerCase();
      const hasImageExt = /\.(jpe?g|png|webp|gif|avif|bmp|svg)(\?|#|$)/i.test(path);
      if (
        !hasImageExt &&
        (
          /(^|\.)(youtube\.com|youtu\.be|tiktok\.com|instagram\.com|pinterest\.com|pin\.it|facebook\.com|fb\.com|fb\.watch)$/i.test(host) ||
          /(\/posts\/|\/share\/|\/watch|\/reel\/|\/videos\/)/i.test(path)
        )
      ) {
        return false;
      }
      return true;
    } catch {
      return false;
    }
  };

  const handleMultipleFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    markUnsaved('gallery');
    clearFieldError('image');
    setImageUrlError(null);
    const files: File[] = Array.from(e.target.files);
    const existingCount = formData.gallery?.length || 0;
    const availableSlots = Math.max(0, MAX_IMAGES - existingCount);
    if (availableSlots <= 0) {
      setImageUrlError(`সর্বোচ্চ ${toBengaliNumber(MAX_IMAGES)}টি ছবি যুক্ত করা যাবে। নতুন ছবি যোগ করতে আগে কিছু ছবি মুছে ফেলুন।`);
      e.target.value = '';
      return;
    }

    const filesToProcess = files.slice(0, availableSlots);
    const skippedForLimit = Math.max(0, files.length - filesToProcess.length);
    setCompressing(true);

    try {
      const newImgs: string[] = [];
      let failedUploads = 0;
      let lastUploadError = '';

      for (const file of filesToProcess) {
        try {
          const isStandardWebImage =
            file.type === 'image/jpeg' || file.type === 'image/png' || file.type === 'image/webp';
          const stamp = `${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;

          let uploadBlob: File | Blob = file;
          let mainExt = (file.name.split('.').pop() || 'jpg').toLowerCase();
          if (file.type === 'image/webp') mainExt = 'webp';
          else if (file.type === 'image/png') mainExt = 'png';
          else if (file.type === 'image/jpeg') mainExt = 'jpg';

          if (!isStandardWebImage || file.size > 3 * 1024 * 1024) {
            const webpBlob = await compressImageToBlob(file, 2400, 2400, 0.9, 1200 * 1024);
            uploadBlob = webpBlob;
            mainExt = webpBlob.type.includes('webp') ? 'webp' : 'jpg';
          }

          const mainName = `products_${stamp}.${mainExt}`;
          const uploadRes = await uploadToSiteAssets(uploadBlob, 'products', mainName);

          if (uploadRes.url) {
            newImgs.push(uploadRes.url);
          } else {
            const fallbackRes = await uploadProductImage(file);
            if (fallbackRes.url) {
              newImgs.push(fallbackRes.url);
            } else {
              failedUploads++;
              lastUploadError = fallbackRes.error || uploadRes.error || 'স্টোরেজে ছবি আপলোড করা যায়নি';
            }
          }
        } catch (fileErr: any) {
          try {
            const fallbackRes = await uploadProductImage(file);
            if (fallbackRes.url) {
              newImgs.push(fallbackRes.url);
            } else {
              failedUploads++;
              lastUploadError = fallbackRes.error || fileErr?.message || 'ছবি আপলোড ব্যর্থ হয়েছে';
            }
          } catch (innerErr: any) {
            failedUploads++;
            lastUploadError = innerErr?.message || 'ছবি আপলোড ব্যর্থ হয়েছে';
          }
        }
      }

      if (newImgs.length > 0) {
        setFormData(prev => {
          const combined = [...(prev.gallery || []), ...newImgs].slice(0, MAX_IMAGES);
          const nextCover = prev.image_url && combined.includes(prev.image_url)
            ? prev.image_url
            : (combined[0] || '');
          const orderedGallery = nextCover
            ? [nextCover, ...combined.filter(u => u !== nextCover)]
            : combined;
          return {
            ...prev,
            gallery: orderedGallery,
            image_url: orderedGallery[0] || ''
          };
        });
      }

      const notices: string[] = [];
      if (failedUploads > 0) {
        notices.push(
          `${toBengaliNumber(newImgs.length)}টি ছবি আপলোড সফল, ${toBengaliNumber(failedUploads)}টি ব্যর্থ হয়েছে (${lastUploadError})।`
        );
      }
      if (skippedForLimit > 0) {
        notices.push(
          `সর্বোচ্চ ${toBengaliNumber(MAX_IMAGES)}টি ছবির সীমার কারণে অতিরিক্ত ${toBengaliNumber(skippedForLimit)}টি ছবি বাদ দেওয়া হয়েছে।`
        );
      }
      if (notices.length > 0) {
        setImageUrlError(notices.join(' '));
      }
    } catch (err: any) {
      console.warn('Image upload warning:', err);
      setImageUrlError(err?.message || 'ছবি আপলোড করতে সমস্যা হয়েছে।');
    } finally {
      setCompressing(false);
      e.target.value = '';
    }
  };

  const handleAddImageUrl = () => {
    const rawText = imageUrlInput.trim();
    if (!rawText) return;

    // Support pasting 1 URL or multiple URLs separated by commas/newlines
    const rawParts = rawText
      .split(/[\n,]+/)
      .map((s) => normalizeExternalImageUrl(s))
      .filter(Boolean);

    const validUrls: string[] = [];
    let invalidCount = 0;
    for (const part of rawParts) {
      if (isLikelyDirectImageUrl(part)) {
        const finalUrl = normalizeProductSourceImageUrl(part) || getHdProductImageUrl(part);
        if (finalUrl && !validUrls.includes(finalUrl)) {
          validUrls.push(finalUrl);
        }
      } else {
        invalidCount++;
      }
    }

    if (validUrls.length === 0) {
      setImageUrlError('সঠিক Image URL দিন (যেমন: https://.../photo.jpg)। পেইজের সাধারণ লিংক নয়, ছবির ডাইরেক্ট লিংক দিন।');
      return;
    }

    const existing = [...(formData.gallery || [])];
    const availableSlots = Math.max(0, MAX_IMAGES - existing.length);
    if (availableSlots <= 0) {
      setImageUrlError(`সর্বোচ্চ ${toBengaliNumber(MAX_IMAGES)}টি ছবি যুক্ত করা যাবে। নতুন ছবি যোগ করতে আগে কিছু ছবি মুছে ফেলুন।`);
      return;
    }

    const uniqueNewUrls = validUrls.filter((u) => !existing.includes(u));
    const toAdd = uniqueNewUrls.slice(0, availableSlots);
    const skippedForLimit = Math.max(0, uniqueNewUrls.length - toAdd.length);

    markUnsaved('gallery');
    clearFieldError('image');

    if (toAdd.length > 0) {
      setFormData(prev => {
        const prevExisting = [...(prev.gallery || [])];
        const prevAvailable = Math.max(0, MAX_IMAGES - prevExisting.length);
        const added = validUrls.filter((u) => !prevExisting.includes(u)).slice(0, prevAvailable);
        const combined = [...prevExisting, ...added];
        const nextCover = prev.image_url && combined.includes(prev.image_url)
          ? prev.image_url
          : (combined[0] || '');
        const orderedGallery = nextCover
          ? [nextCover, ...combined.filter(u => u !== nextCover)]
          : combined;
        return {
          ...prev,
          gallery: orderedGallery,
          image_url: orderedGallery[0] || ''
        };
      });
    }

    const notices: string[] = [];
    if (invalidCount > 0) {
      notices.push(`${toBengaliNumber(invalidCount)}টি অবৈধ বা নন-ডাইরেক্ট লিংক বাদ দেওয়া হয়েছে।`);
    }
    if (skippedForLimit > 0) {
      notices.push(`সর্বোচ্চ ${toBengaliNumber(MAX_IMAGES)}টি ছবির সীমার কারণে অতিরিক্ত ${toBengaliNumber(skippedForLimit)}টি ছবি যোগ করা যায়নি।`);
    }
    setImageUrlError(notices.length > 0 ? notices.join(' ') : null);
    setImageUrlInput('');
  };

  const handleRemoveImage = (index: number) => {
    markUnsaved('gallery');
    setFormData(prev => {
      const prevGallery = prev.gallery || [];
      const newGallery = prevGallery.filter((_, i) => i !== index);
      const nextCover = newGallery.length > 0 ? (index === 0 || !newGallery.includes(prev.image_url) ? newGallery[0] : prev.image_url) : '';
      const orderedGallery = nextCover
        ? [nextCover, ...newGallery.filter(u => u !== nextCover)]
        : newGallery;
      return { ...prev, gallery: orderedGallery, image_url: orderedGallery[0] || '' };
    });
  };

  const handleSetCover = (imgUrl: string) => {
    markUnsaved('gallery');
    setFormData(prev => {
      const filtered = (prev.gallery || []).filter(g => g !== imgUrl);
      return {
        ...prev,
        image_url: imgUrl,
        gallery: [imgUrl, ...filtered]
      };
    });
  };

  // Drag-and-drop image reordering
  const handleDragStart = (idx: number) => {
    setDraggedImgIdx(idx);
  };

  const handleDragOver = (e: React.DragEvent, idx: number) => {
    e.preventDefault();
    if (draggedImgIdx === null || draggedImgIdx === idx) return;

    markUnsaved('gallery');
    setFormData(prev => {
      const gallery = [...(prev.gallery || [])];
      const item = gallery[draggedImgIdx];
      gallery.splice(draggedImgIdx, 1);
      gallery.splice(idx, 0, item);
      return {
        ...prev,
        gallery,
        image_url: gallery[0] || ''
      };
    });
    setDraggedImgIdx(idx);
  };

  const handleMoveImage = (fromIdx: number, toIdx: number) => {
    setFormData(prev => {
      const gallery = [...(prev.gallery || [])];
      if (
        fromIdx < 0 ||
        toIdx < 0 ||
        fromIdx >= gallery.length ||
        toIdx >= gallery.length ||
        fromIdx === toIdx
      ) {
        return prev;
      }
      const [moved] = gallery.splice(fromIdx, 1);
      gallery.splice(toIdx, 0, moved);
      return {
        ...prev,
        gallery,
        image_url: gallery[0] || ''
      };
    });
    markUnsaved('gallery');
  };

  // Form Validation & Submission
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      isSubmitting ||
      compressing ||
      isCheckingCode ||
      Boolean(detailsError) ||
      (Boolean(initialData) && isLoadingDetails)
    ) {
      return;
    }

    const errors: Record<string, string> = {};
    const summary: string[] = [];

    // 1. Basic Info: Name
    if (!formData.name.trim()) {
      errors.name = 'এই অপশনটা অ্যাড করা হয়নি (প্রোডাক্টের নাম লিখুন)';
      summary.push('প্রোডাক্টের নাম (Product Name)');
    }

    // 2. Basic Info: Code / SKU (plus fresh submit-time duplicate re-check)
    const trimmedCode = formData.code.trim();
    if (!trimmedCode) {
      errors.code = 'এই অপশনটা অ্যাড করা হয়নি (প্রোডাক্ট কোড দিন বা অটো কোড বাটনে চাপ দিন)';
      summary.push('প্রোডাক্ট কোড / SKU');
    } else if (codeCheckError) {
      errors.code = codeCheckError;
      summary.push('প্রোডাক্ট কোড যাচাই ব্যর্থ হয়েছে (পুনরায় চেষ্টা করুন)');
    } else if (codeDuplicateWarning) {
      errors.code = codeDuplicateWarning;
      summary.push('প্রোডাক্ট কোড ডুপ্লিকেট হয়েছে (ভিন্ন কোড দিন)');
    }

    // 3. Category Tree Picker: Main Category
    if (!formData.main_category_id) {
      errors.category = 'এই অপশনটা অ্যাড করা হয়নি (একটি মেইন ক্যাটাগরি নির্বাচন করুন)';
      summary.push('মেইন ক্যাটাগরি (Main Category)');
    }

    // 4. Category Tree Picker: Subcategory (required if main category has subcategories)
    const selectedMain = categoriesHierarchy.find(c => c.id === formData.main_category_id);
    if (selectedMain && selectedMain.subcategories && selectedMain.subcategories.length > 0 && !formData.subcategory_id) {
      errors.subcategory = 'এই অপশনটা অ্যাড করা হয়নি (এই ক্যাটাগরির অধীনে একটি সাব-ক্যাটাগরি সিলেক্ট করুন)';
      summary.push('সাব-ক্যাটাগরি (Subcategory)');
    }

    // 5. Images: Minimum 1 image required
    const normalizedGallery = Array.from(
      new Set((formData.gallery || []).map(u => String(u || '').trim()).filter(Boolean))
    );
    const trimmedCover = String(formData.image_url || '').trim();
    const effectiveCover = trimmedCover || normalizedGallery[0] || '';
    const orderedSubmitGallery = effectiveCover
      ? [effectiveCover, ...normalizedGallery.filter(u => u !== effectiveCover)]
      : normalizedGallery;
    if (orderedSubmitGallery.length === 0) {
      errors.image = 'এই অপশনটা অ্যাড করা হয়নি (কমপক্ষে ১টি প্রোডাক্ট ছবি আপলোড করুন)';
      summary.push('প্রোডাক্ট ছবি (Minimum 1 Image)');
    }

    // 6. Pricing: Cost Price (optional, but must be finite & >= 0 when provided)
    const hasCostPrice = formData.cost_price !== '' && formData.cost_price !== null && formData.cost_price !== undefined;
    const costPriceNum = hasCostPrice ? Number(formData.cost_price) : undefined;
    if (hasCostPrice && (!Number.isFinite(costPriceNum) || (costPriceNum as number) < 0)) {
      errors.cost_price = 'সঠিক পাইকারি ক্রয় খরচ লিখুন (ঋণাত্মক বা অকার্যকর মান গ্রহণযোগ্য নয়)';
      summary.push('পাইকারি ক্রয় খরচ (Factory Cost)');
    }

    // 7. Pricing: Reseller Wholesale Price
    const hasResellerPrice = formData.reseller_price !== '' && formData.reseller_price !== null && formData.reseller_price !== undefined;
    const resellerPriceNum = Number(formData.reseller_price);
    if (!hasResellerPrice || !Number.isFinite(resellerPriceNum) || resellerPriceNum <= 0) {
      errors.reseller_price = 'সঠিক রিসেলার পাইকারি দর লিখুন (০-এর বেশি বৈধ সংখ্যা হতে হবে)';
      summary.push('রিসেলার পাইকারি দর (Wholesale Rate)');
    }

    // 8. Pricing: Regular / MRP Price
    const hasRegularPrice = formData.regular_price !== '' && formData.regular_price !== null && formData.regular_price !== undefined;
    const regularPriceNum = Number(formData.regular_price);
    if (!hasRegularPrice || !Number.isFinite(regularPriceNum) || regularPriceNum <= 0) {
      errors.regular_price = 'সঠিক সর্বোচ্চ খুচরা বিক্রয় মূল্য লিখুন (০-এর বেশি বৈধ সংখ্যা হতে হবে)';
      summary.push('সর্বোচ্চ খুচরা বিক্রয় মূল্য (MRP)');
    } else if (hasResellerPrice && Number.isFinite(resellerPriceNum) && regularPriceNum < resellerPriceNum) {
      errors.regular_price = 'সর্বোচ্চ খুচরা মূল্য অবশ্যই রিসেলার পাইকারি মূল্যের সমান বা বেশি হতে হবে';
      summary.push('খুচরা মূল্য পাইকারি মূল্যের সমান বা বেশি হতে হবে');
    }

    // 9. Stock Quantity & Stock Status Consistency
    const hasStockQty = formData.stock_quantity !== '' && formData.stock_quantity !== null && formData.stock_quantity !== undefined;
    const stockQtyNum = Number(formData.stock_quantity);
    if (!hasStockQty || !Number.isFinite(stockQtyNum) || stockQtyNum < 0 || !Number.isInteger(stockQtyNum)) {
      errors.stock_quantity = 'সঠিক স্টক সংখ্যা লিখুন (০ বা তার বেশি পূর্ণ সংখ্যা হতে হবে)';
      summary.push('স্টক পরিমাণ (Stock Quantity)');
    } else if (stockQtyNum === 0 && formData.stock_status !== 'out_of_stock') {
      errors.stock_status = 'স্টক পরিমাণ ০ হলে স্টক স্ট্যাটাস "স্টক আউট (Out of Stock)" নির্বাচন করুন';
      summary.push('স্টক স্ট্যাটাস সামঞ্জস্য (স্টক ০ হলে স্টক আউট হবে)');
    } else if (stockQtyNum > 0 && formData.stock_status === 'out_of_stock') {
      errors.stock_status = 'স্টক পরিমাণ ০-এর বেশি হলে স্টক স্ট্যাটাস "স্টক আউট" রাখা যাবে না';
      summary.push('স্টক স্ট্যাটাস সামঞ্জস্য (স্টক থাকলে ইন-স্টক/সীমিত স্টক দিন)');
    }

    const scrollToFirstError = (errMap: Record<string, string>) => {
      const firstErrorKey = Object.keys(errMap)[0];
      const targetElement = document.getElementById(`field-${firstErrorKey}`) || document.getElementById('validation-notice-banner');
      if (targetElement) {
        targetElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    };

    // If any required field is missing/invalid, stop upload and show notice
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setValidationList(summary);
      scrollToFirstError(errors);
      return;
    }

    // Re-check duplicate SKU at submit time to prevent race-condition duplicates
    const submitSeq = ++codeCheckSeqRef.current;
    setIsCheckingCode(true);
    const liveDupCheck = await checkDuplicateProductCode(trimmedCode, initialData?.id || undefined);
    if (submitSeq === codeCheckSeqRef.current) {
      setIsCheckingCode(false);
    }
    if (liveDupCheck.checkError) {
      const checkErrMsg = `কোড যাচাই করা যায়নি: ${liveDupCheck.checkError}। ডুপ্লিকেট ঝুঁকি এড়াতে সেভ বন্ধ রাখা হয়েছে।`;
      setCodeCheckError(checkErrMsg);
      const nextErrors = { ...errors, code: checkErrMsg };
      setFieldErrors(nextErrors);
      setValidationList(['প্রোডাক্ট কোড যাচাই ব্যর্থ হয়েছে (পুনরায় চেষ্টা করুন)']);
      scrollToFirstError(nextErrors);
      return;
    }
    setCodeCheckError(null);
    if (liveDupCheck.isDuplicate) {
      const dupMsg = `সতর্কতা: কোড "${trimmedCode}" ইতোমধ্যে "${liveDupCheck.existingProduct?.name || 'অন্য একটি'}" প্রোডাক্টে ব্যবহৃত হয়েছে!`;
      setCodeDuplicateWarning(dupMsg);
      const nextErrors = { ...errors, code: dupMsg };
      setFieldErrors(nextErrors);
      setValidationList(['প্রোডাক্ট কোড ডুপ্লিকেট হয়েছে (ভিন্ন কোড দিন)']);
      scrollToFirstError(nextErrors);
      return;
    }

    // Video URL is optional: if provided, include it in description
    let finalDesc = formData.description || '';
    if (videoUrlInput.trim()) {
      finalDesc = finalDesc.replace(/\[VIDEO:.*?\]/g, '').trim();
      finalDesc = `${finalDesc}\n\n[VIDEO:${videoUrlInput.trim()}]`.trim();
    }

    const rawSubmitColors =
      formData.colors && formData.colors.length > 0
        ? formData.colors
        : colorsInput.split(/[,;\n]+/);
    const cleanedColors = Array.from(
      new Set(
        rawSubmitColors
          .map(c => String(c || '').trim())
          .filter(c => Boolean(c) && c.toLowerCase() !== 'default')
      )
    );
    const rawSubmitSizes =
      autoExtractSize && !manualSizeOverride
        ? (() => {
            const fromDesc = extractSizesFromDescription(finalDesc);
            if (fromDesc.length > 0) return fromDesc;
            // In edit mode when description has no size yet, preserve existing sizes only if description was not edited
            if (initialData && !dirtyFieldsRef.current.has('description') && formData.sizes && formData.sizes.length > 0) {
              return formData.sizes;
            }
            return [];
          })()
        : sizesInput.trim()
        ? sizesInput.split(/[,;\n]+/)
        : [];
    const cleanedSizes = Array.from(
      new Set(
        rawSubmitSizes
          .map(s => String(s || '').trim())
          .filter(Boolean)
      )
    );
    const selectedRating = formData.rating != null && Number.isFinite(Number(formData.rating)) && Number(formData.rating) > 0
      ? Math.min(5, Math.max(1, Math.round(Number(formData.rating))))
      : 5;

    // Submit validated payload — clear autosaved draft ONLY on confirmed success
    try {
      const submitOk = await onSubmit({
        ...formData,
        code: trimmedCode,
        image_url: orderedSubmitGallery[0] || '',
        gallery: orderedSubmitGallery,
        sizes: cleanedSizes,
        colors: cleanedColors,
        rating: selectedRating,
        reseller_price: resellerPriceNum,
        regular_price: regularPriceNum,
        cost_price: hasCostPrice ? costPriceNum : undefined,
        stock_quantity: stockQtyNum,
        description: finalDesc,
        display_placement: formData.display_placement,
        is_placement_top: formData.display_placement === 'top',
        sort_order: formData.display_placement === 'custom' ? (Number.isFinite(Number(formData.sort_order)) ? Number(formData.sort_order) : 0) : undefined,
        split_gallery_as_serial_products:
          (!initialData?.id || isCloning) && orderedSubmitGallery.length > 1 ? splitAsSerialProducts : false,
        serial_codes:
          (!initialData?.id || isCloning) && orderedSubmitGallery.length > 1 && splitAsSerialProducts
            ? previewSerialBatch
            : undefined,
      });
      if (submitOk === true) {
        clearSavedDraft();
      }
    } catch {
      // Keep saved draft so user never loses work on failure
    }
  };

  useEffect(() => {
    if (!isOpen || !hasUnsavedChanges) return;
    const timer = window.setTimeout(() => {
      try {
        const safeGallery = (formData.gallery || []).filter(
          (u) => typeof u === 'string' && !u.startsWith('data:')
        );
        const safeImageUrl =
          typeof formData.image_url === 'string' && !formData.image_url.startsWith('data:')
            ? formData.image_url
            : safeGallery[0] || '';
        const payload = {
          formData: {
            ...formData,
            image_url: safeImageUrl,
            gallery: safeGallery,
          },
          sizesInput,
          colorsInput,
          videoUrlInput,
          savedAt: Date.now(),
        };
        localStorage.setItem(draftStorageKey, JSON.stringify(payload));
        setDraftSavedAt(payload.savedAt);
      } catch {
        // Ignore quota or storage restrictions
      }
    }, 800);
    return () => window.clearTimeout(timer);
  }, [isOpen, hasUnsavedChanges, formData, sizesInput, colorsInput, videoUrlInput, draftStorageKey]);

  const handleRestoreDraft = () => {
    if (!pendingDraft) return;
    // Mark all restored fields dirty so late full-detail hydration cannot overwrite user edits
    const draftObj = (pendingDraft.formData || {}) as Record<string, any>;
    (
      [
        'name',
        'code',
        'category',
        'main_category_id',
        'subcategory_id',
        'description',
        'gallery',
        'image_url',
        'reseller_price',
        'regular_price',
        'cost_price',
        'stock_quantity',
        'stock_status',
        'sizes',
        'colors',
        'unit',
        'is_active',
        'is_new_post',
        'is_boosting',
        'is_top_selling',
        'is_verified',
        'rating',
        'display_placement',
        'sort_order',
      ] as const
    ).forEach((key) => {
      if (key in draftObj && (draftObj as Record<string, unknown>)[key] !== undefined) {
        dirtyFieldsRef.current.add(key);
      }
    });
    if (draftObj.main_category_id !== undefined || draftObj.subcategory_id !== undefined) {
      dirtyFieldsRef.current.add('category');
    }
    if (
      draftObj.is_active !== undefined ||
      draftObj.is_new_post !== undefined ||
      draftObj.is_boosting !== undefined ||
      draftObj.is_top_selling !== undefined ||
      draftObj.is_verified !== undefined
    ) {
      dirtyFieldsRef.current.add('flags');
    }
    if (draftObj.display_placement !== undefined || draftObj.sort_order !== undefined) {
      dirtyFieldsRef.current.add('placement');
    }
    if (typeof pendingDraft.sizesInput === 'string' && pendingDraft.sizesInput.trim()) {
      dirtyFieldsRef.current.add('sizes');
      setManualSizeOverride(true);
    }
    if (typeof pendingDraft.colorsInput === 'string' && pendingDraft.colorsInput.trim()) {
      dirtyFieldsRef.current.add('colors');
    }
    if (typeof pendingDraft.videoUrlInput === 'string' && pendingDraft.videoUrlInput.trim()) {
      dirtyFieldsRef.current.add('description');
      dirtyFieldsRef.current.add('video');
    }

    setFormData((prev) => ({
      ...prev,
      ...pendingDraft.formData,
      gallery:
        pendingDraft.formData.gallery && pendingDraft.formData.gallery.length > 0
          ? pendingDraft.formData.gallery
          : prev.gallery,
      image_url: pendingDraft.formData.image_url || prev.image_url,
    }));
    if (typeof pendingDraft.sizesInput === 'string') setSizesInput(pendingDraft.sizesInput);
    if (typeof pendingDraft.colorsInput === 'string') setColorsInput(pendingDraft.colorsInput);
    if (typeof pendingDraft.videoUrlInput === 'string') setVideoUrlInput(pendingDraft.videoUrlInput);
    hasUnsavedChangesRef.current = true;
    setHasUnsavedChanges(true);
    setPendingDraft(null);
  };

  const handleDiscardDraft = () => {
    clearSavedDraft();
  };

  const previewSerialBatch =
    (!initialData?.id || isCloning) && (formData.gallery?.length || 0) > 1
      ? authoritativeSerialBatch ??
        generateSerialProductCodeBatch(formData.gallery.length, {
          startCode: formData.code.trim() || undefined
        })
      : [];

  const estimatedProfit = Math.max(0, Number(formData.regular_price || 0) - Number(formData.reseller_price || 0));
  const hasNumericCost =
    formData.cost_price !== '' &&
    formData.cost_price !== null &&
    formData.cost_price !== undefined &&
    Number.isFinite(Number(formData.cost_price)) &&
    Number(formData.cost_price) > 0;
  const hasNumericReseller =
    formData.reseller_price !== '' &&
    formData.reseller_price !== null &&
    formData.reseller_price !== undefined &&
    Number.isFinite(Number(formData.reseller_price));
  const isResellerBelowCost =
    hasNumericCost && hasNumericReseller && Number(formData.reseller_price) < Number(formData.cost_price);

  const previewCoverUrl = formData.gallery?.[0] || formData.image_url || '';
  const previewCategoryLabel = [formData.main_category_name, formData.subcategory_name]
    .filter(Boolean)
    .join(' / ');

  const sectionNavItems = [
    { id: 'field-name-card', label: 'মৌলিক তথ্য' },
    { id: 'section-description', label: 'বিবরণ' },
    { id: 'field-category', label: 'ক্যাটাগরি' },
    { id: 'field-image', label: 'ছবি' },
    { id: 'section-pricing', label: 'মূল্য' },
    { id: 'section-inventory', label: 'স্টক ও ভ্যারিয়েন্ট' },
    { id: 'section-flags', label: 'ফ্ল্যাগ ও অবস্থান' },
  ];

  return (
    <div className="fixed inset-0 bg-zinc-950/50 z-[90] flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl w-full max-w-6xl xl:max-w-7xl shadow-sm overflow-hidden my-auto max-h-[96vh] flex flex-col text-xs">
        
        {/* HEADER */}
        <div className="px-4 sm:px-5 py-3.5 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-[10px] bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4" strokeWidth={1.5} />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-50 truncate">
                {isCloning
                  ? 'প্রোডাক্ট ক্লোন করুন'
                  : initialData
                  ? 'প্রোডাক্ট এডিট করুন'
                  : 'নতুন প্রোডাক্ট আপলোড (Add Product Form)'}
              </h2>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                {formData.name ? formData.name : 'প্রয়োজনীয় তথ্য ও ছবি দিয়ে নতুন প্রোডাক্ট যুক্ত করুন'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {draftSavedAt && hasUnsavedChanges && (
              <span className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-100 dark:bg-zinc-800 text-[10px] font-medium text-zinc-500 dark:text-zinc-400">
                ড্রাফট সংরক্ষিত
              </span>
            )}
            <GlassButton
              type="button"
              onClick={handleCloseAttempt}
              className="p-1.5 hover:bg-zinc-200/60 dark:hover:bg-zinc-800 rounded-[8px] text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors cursor-pointer"
             tint={0.5}>
              <X className="w-4 h-4" strokeWidth={1.5} />
            </GlassButton>
          </div>
        </div>

        {/* STICKY INTERNAL SECTION NAV */}
        <div className="px-4 sm:px-5 py-2 bg-white dark:bg-[#111113] border-b border-zinc-200 dark:border-zinc-800 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
          {sectionNavItems.map((item) => {
            const isActive = activeSection === item.id;
            return (
              <GlassButton
                key={item.id}
                type="button"
                onClick={() => scrollToSection(item.id)}
                className={`shrink-0 px-2.5 py-1.5 rounded-[8px] text-[11px] font-semibold transition-colors cursor-pointer border ${
                  isActive
                    ? 'bg-[#c2410c] text-white border-[#c2410c]'
                    : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800 hover:border-orange-300 dark:hover:border-orange-800 hover:text-[#c2410c] dark:hover:text-orange-400'
                }`}
               material="tinted" tint={0.5}>
                {item.label}
              </GlassButton>
            );
          })}
        </div>

        {/* SPLIT BODY: SCROLLABLE FORM + DESKTOP LIVE PREVIEW */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <form
            ref={formScrollRef}
            id="product-form"
            onSubmit={handleSubmit}
            className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-5 min-w-0"
          >
            {/* DRAFT RESTORE BANNER */}
            {pendingDraft && (
              <div className="p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 rounded-xl flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[11px] font-semibold">
                  <RotateCcw className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" strokeWidth={1.5} />
                  <span>
                    আগের অসংরক্ষিত ড্রাফট পাওয়া গেছে ({new Date(pendingDraft.savedAt).toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' })})। পুনরুদ্ধার করবেন?
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <GlassButton
                    type="button"
                    onClick={handleRestoreDraft}
                    className="h-7 px-2.5 rounded-[7px] bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold cursor-pointer transition-colors"
                   size="sm" material="tinted" tint={0.5}>
                    রিস্টোর করুন
                  </GlassButton>
                  <GlassButton
                    type="button"
                    onClick={handleDiscardDraft}
                    className="h-7 px-2.5 rounded-[7px] bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-[11px] font-semibold cursor-pointer transition-colors"
                   size="sm" material="tinted" tint={0.5}>
                    বাদ দিন
                  </GlassButton>
                </div>
              </div>
            )}
          
          {/* EDIT DETAIL LOAD / ERROR GUARD BANNER */}
          {Boolean(initialData) && detailsError && (
            <div className="p-3.5 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-rose-900 dark:text-rose-200 rounded-xl flex flex-wrap items-center justify-between gap-2 font-semibold">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" strokeWidth={1.5} />
                <span>{detailsError} (তথ্য সুরক্ষার জন্য সেভ বন্ধ রাখা হয়েছে)</span>
              </div>
              {onRetryLoadDetails && (
                <GlassButton
                  type="button"
                  onClick={onRetryLoadDetails}
                  className="h-8 px-3 rounded-[8px] bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                 size="sm" material="tinted" tint={0.5}>
                  <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>পুনরায় লোড করুন</span>
                </GlassButton>
              )}
            </div>
          )}

          {/* BACKEND FORM ERROR BANNER */}
          {formError && (
            <div className="p-3.5 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-rose-800 dark:text-rose-300 rounded-xl flex items-center gap-2 font-semibold">
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" strokeWidth={1.5} />
              <span>{formError}</span>
            </div>
          )}

          {/* MISSING REQUIRED FIELDS NOTICE BANNER */}
          {validationList.length > 0 && (
            <div id="validation-notice-banner" className="p-4 bg-rose-50 dark:bg-rose-950/30 border border-rose-300 dark:border-rose-800 text-rose-950 dark:text-rose-200 rounded-xl space-y-2">
              <div className="flex items-center gap-2 text-rose-700 dark:text-rose-400 font-bold text-xs sm:text-sm">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" strokeWidth={1.5} />
                <span>প্রোডাক্ট আপলোড করা সম্ভব হয়নি! নিচের প্রয়োজনীয় তথ্যগুলো মিসিং রয়েছে:</span>
              </div>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs text-rose-800 dark:text-rose-300 font-medium pl-5 list-disc">
                {validationList.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
              <p className="text-[11px] text-rose-600 dark:text-rose-400 italic pt-1">
                * অনুগ্রহ করে লাল বর্ডারে চিহ্নিত অপশনগুলো পূরণ করে আবার সাবমিট করুন।
              </p>
            </div>
          )}

          {/* CARD 1: BASIC INFO */}
          <div id="field-name-card" className="bg-zinc-50/70 dark:bg-zinc-900/40 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex items-center gap-2.5 text-zinc-900 dark:text-zinc-50 font-bold text-sm border-b border-zinc-200 dark:border-zinc-800 pb-3">
              <div className="w-7 h-7 rounded-[8px] bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
                <Info className="w-4 h-4" strokeWidth={1.5} />
              </div>
              <span>১. মৌলিক তথ্য (Basic Product Info)</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {/* Product Name */}
              <div className="sm:col-span-2">
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  প্রোডাক্টের নাম (Bengali & English) <span className="text-rose-500 font-bold">*</span>
                </label>
                <input
                  id="field-name"
                  type="text"
                  placeholder="যেমন: প্রিমিয়াম কটন পোলো টি-শার্ট (Premium Cotton Polo Shirt)"
                  value={formData.name}
                  onChange={(e) => { 
                    markUnsaved('name'); 
                    clearFieldError('name');
                    setFormData(prev => ({ ...prev, name: e.target.value })); 
                  }}
                  className={`w-full h-9 bg-white dark:bg-zinc-900 border rounded-[10px] px-3 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none transition-colors font-sans ${
                    fieldErrors.name 
                      ? 'border-rose-500 bg-rose-50/20 dark:bg-rose-950/20' 
                      : 'border-zinc-200 dark:border-zinc-800 focus:border-[#c2410c]'
                  }`}
                />
                {fieldErrors.name && (
                  <div className="flex items-center gap-1 text-rose-600 dark:text-rose-400 font-semibold text-xs mt-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                    <span>{fieldErrors.name}</span>
                  </div>
                )}
              </div>

              {/* Product Code / SKU */}
              <div>
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  প্রোডাক্ট কোড (SKU) <span className="text-rose-500 font-bold">*</span>
                </label>
                <div className="flex gap-1.5 relative">
                  <input
                    id="field-code"
                    type="text"
                    placeholder="যেমন: PRD-1001"
                    value={formData.code}
                    onChange={(e) => handleCodeChange(e.target.value)}
                    className={`w-full h-9 bg-white dark:bg-zinc-900 border rounded-[10px] px-3 text-xs font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none transition-colors ${
                      fieldErrors.code || codeDuplicateWarning || codeCheckError
                        ? 'border-rose-500 bg-rose-50/20 dark:bg-rose-950/20' 
                        : 'border-zinc-200 dark:border-zinc-800 focus:border-[#c2410c]'
                    }`}
                  />
                  {isCheckingCode && (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#c2410c] absolute right-24 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
                  )}
                  <GlassButton
                    type="button"
                    onClick={handleGenerateCode}
                    className="h-9 px-3 bg-orange-50 dark:bg-orange-950/30 hover:bg-orange-100 dark:hover:bg-orange-900/40 text-[#c2410c] dark:text-orange-400 border border-orange-200 dark:border-orange-900/50 font-semibold rounded-[10px] text-[11px] whitespace-nowrap transition-colors cursor-pointer shrink-0"
                    title="স্বয়ংক্রিয় সিরিয়াল কোড তৈরি করুন"
                   material="tinted" tint={0.5}>
                    অটো কোড
                  </GlassButton>
                </div>

                {fieldErrors.code ? (
                  <div className="flex flex-wrap items-center gap-2 text-rose-600 dark:text-rose-400 font-semibold text-xs mt-1.5">
                    <div className="flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                      <span>{fieldErrors.code}</span>
                    </div>
                    {codeCheckError && (
                      <GlassButton
                        type="button"
                        onClick={handleRetryCodeCheck}
                        disabled={isCheckingCode}
                        className="px-2 py-0.5 rounded-md border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-[11px] hover:bg-rose-100 cursor-pointer disabled:opacity-50"
                       material="tinted" tint={0.5}>
                        পুনরায় যাচাই করুন
                      </GlassButton>
                    )}
                  </div>
                ) : codeCheckError ? (
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-rose-600 dark:text-rose-400 font-semibold mt-1">
                    <span>{codeCheckError}</span>
                    <GlassButton
                      type="button"
                      onClick={handleRetryCodeCheck}
                      disabled={isCheckingCode}
                      className="px-2 py-0.5 rounded-md border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 cursor-pointer disabled:opacity-50"
                     material="tinted" tint={0.5}>
                      পুনরায় যাচাই করুন
                    </GlassButton>
                  </div>
                ) : codeDuplicateWarning ? (
                  <p className="text-[11px] text-rose-600 dark:text-rose-400 font-semibold mt-1">{codeDuplicateWarning}</p>
                ) : null}
              </div>
            </div>

            {/* Description Area */}
            <div id="section-description" className="space-y-2 scroll-mt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300">
                  প্রোডাক্টের বিবরণ ও বৈশিষ্ট্য (Description & Details)
                </label>

                <div className="flex items-center gap-2 flex-wrap">
                  {autoExtractSize && manualSizeOverride && formData.description.trim() && (
                    <GlassButton
                      type="button"
                      onClick={handleResyncSizesFromDescription}
                      className="h-7 px-2.5 rounded-[8px] bg-orange-50 dark:bg-orange-950/30 hover:bg-orange-100 dark:hover:bg-orange-900/40 text-[#c2410c] dark:text-orange-400 border border-orange-200 dark:border-orange-900/50 text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                     size="sm" material="tinted" tint={0.5}>
                      <RefreshCw className="w-3 h-3" strokeWidth={1.5} />
                      <span>ডেসক্রিপশন থেকে পুনরায় সাইজ নিন</span>
                    </GlassButton>
                  )}

                  <GlassButton
                    type="button"
                    role="switch"
                    aria-checked={autoExtractSize}
                    onClick={handleToggleAutoExtractSize}
                    className={`h-7 inline-flex items-center gap-2 px-2.5 rounded-[8px] border text-[11px] font-semibold transition-colors cursor-pointer ${
                      autoExtractSize
                        ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/50 text-emerald-800 dark:text-emerald-300'
                        : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800'
                    }`}
                   size="sm" material="tinted" tint={0.5}>
                    <Sparkles className={`w-3.5 h-3.5 ${autoExtractSize ? 'text-emerald-600 dark:text-emerald-400' : 'text-zinc-400'}`} strokeWidth={1.5} />
                    <span>অটো সাইজ (বিবরণ থেকে):</span>
                    <span
                      className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                        autoExtractSize ? 'bg-emerald-600' : 'bg-zinc-300 dark:bg-zinc-700'
                      }`}
                    >
                      <span
                        className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                          autoExtractSize ? 'translate-x-3.5' : 'translate-x-0.5'
                        }`}
                      />
                    </span>
                    <span>{autoExtractSize ? 'ON' : 'OFF'}</span>
                  </GlassButton>
                </div>
              </div>

              <textarea
                rows={4}
                placeholder="প্রোডাক্টের মেটেরিয়াল, ফেব্রিক কোয়ালিটি, সাইজ চার্ট, ওয়াশ কেয়ার ইত্যাদি বিস্তারিত তথ্য..."
                value={formData.description}
                onChange={(e) => {
                  const nextDesc = e.target.value;
                  markUnsaved('description');
                  if (autoExtractSize && !manualSizeOverride) {
                    const detected = extractSizesFromDescription(nextDesc);
                    setFormData(prev => ({ ...prev, description: nextDesc, sizes: detected }));
                    setSizesInput(detected.join(', '));
                  } else {
                    setFormData(prev => ({ ...prev, description: nextDesc }));
                  }
                }}
                className="w-full bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] p-3 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c] leading-relaxed"
              />

              {isLoadingDetails && initialData ? (
                <div className="flex items-center gap-2 px-3 py-2 rounded-[10px] bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/50 text-[11px] text-orange-800 dark:text-orange-300 font-semibold">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#c2410c] shrink-0" strokeWidth={1.5} />
                  <span>প্রোডাক্টের বিস্তারিত বিবরণ ও আগের তথ্য ডাটাবেজ থেকে লোড হচ্ছে...</span>
                </div>
              ) : autoExtractSize ? (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-[10px] bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[11px]">
                  {manualSizeOverride ? (
                    <span className="text-amber-700 dark:text-amber-400 font-semibold">
                      * আপনি সাইজ ঘরে ম্যানুয়াল পরিবর্তন করেছেন। পুনরায় বিবরণ থেকে নিতে “পুনরায় সাইজ নিন” চাপুন।
                    </span>
                  ) : formData.description.trim() ? (
                    (() => {
                      const previewDetected = extractSizesFromDescription(formData.description);
                      return previewDetected.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" strokeWidth={1.5} />
                          <span>বিবরণ থেকে অটো-ডিটেক্ট সাইজ:</span>
                          {previewDetected.map((sz) => (
                            <span
                              key={sz}
                              className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 text-emerald-800 dark:text-emerald-300 font-mono text-[11px]"
                            >
                              {sz}
                            </span>
                          ))}
                          {initialData && (
                            <span className="text-[10px] text-zinc-500 dark:text-zinc-400 font-medium ml-1">
                              (সেভ করতে নিচে “আপডেট তথ্য সেভ করুন” চাপুন)
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-zinc-500 dark:text-zinc-400">
                          বিবরণে আলাদা কোনো সাইজ পাওয়া যায়নি (যেমন: <code className="font-mono text-zinc-700 dark:text-zinc-300">সাইজ: M, L, XL</code>)।
                        </span>
                      );
                    })()
                  ) : (
                    <span className="text-zinc-500 dark:text-zinc-400">
                      বিবরণের ভেতর সাইজ লেখা থাকলে (যেমন: <code className="font-mono text-zinc-700 dark:text-zinc-300">সাইজ: M, L, XL</code>) অটোমেটিক নিচের সাইজ ঘরে বসে যাবে।
                    </span>
                  )}
                </div>
              ) : (
                <div className="px-3 py-2 rounded-[10px] bg-zinc-100/70 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[11px] text-zinc-600 dark:text-zinc-400">
                  অটো-সাইজ বর্তমানে বন্ধ রয়েছে। বিবরণ থেকে স্বয়ংক্রিয়ভাবে সাইজ বসাতে চাইলে ডানের <strong>অটো সাইজ</strong> সুইচটি ON করুন।
                </div>
              )}
            </div>

            {/* Video Link: 100% Optional */}
            <div className="p-3.5 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                  <Video className="w-4 h-4 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
                  <span>প্রোডাক্ট ভিডিও লিংক (YouTube Shorts / Video Reel URL)</span>
                </label>
                <span className="text-[10px] font-semibold text-zinc-600 dark:text-zinc-400 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 px-2 py-0.5 rounded-md">
                  ঐচ্ছিক / না দিলেও চলবে
                </span>
              </div>
              <input
                type="url"
                placeholder="https://youtube.com/shorts/... বা https://youtu.be/... (ইচ্ছা হলে দিন, না দিলে খালি রাখুন)"
                value={videoUrlInput}
                onChange={(e) => { markUnsaved('video'); setVideoUrlInput(e.target.value); }}
                className="w-full h-9 bg-zinc-50 dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
              />
              <p className="text-[10px] text-zinc-500 dark:text-zinc-400 italic">
                * ভিডিও লিংক বাধ্যতামূলক নয়, এটি আপনার সম্পূর্ণ ইচ্ছা। না দিলেও প্রোডাক্ট প্রকাশ হবে।
              </p>
            </div>
          </div>

          {/* CARD 2: CATEGORY TREE PICKER */}
          <div id="field-category" className={`bg-zinc-50/70 dark:bg-zinc-900/40 border rounded-xl p-4 sm:p-5 space-y-4 transition-colors ${
            fieldErrors.category || fieldErrors.subcategory
              ? 'border-rose-500'
              : 'border-zinc-200 dark:border-zinc-800'
          }`}>
            <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-3">
              <div className="flex items-center gap-2.5 text-zinc-900 dark:text-zinc-50 font-bold text-sm">
                <div className="w-7 h-7 rounded-[8px] bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
                  <ListTree className="w-4 h-4" strokeWidth={1.5} />
                </div>
                <span>২. ক্যাটাগরি নির্বাচন (Category Tree Picker) <span className="text-rose-500 font-bold">*</span></span>
              </div>

              {onOpenCreateCategoryShortcut && (
                <GlassButton
                  type="button"
                  onClick={onOpenCreateCategoryShortcut}
                  className="h-8 px-3 bg-orange-50 dark:bg-orange-950/30 text-[#c2410c] dark:text-orange-400 hover:bg-orange-100 dark:hover:bg-orange-900/40 border border-orange-200 dark:border-orange-900/50 font-semibold rounded-[8px] text-[11px] transition-colors flex items-center gap-1 cursor-pointer"
                 size="sm" material="tinted" tint={0.5}>
                  <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>+ নতুন ক্যাটাগরি তৈরি করুন</span>
                </GlassButton>
              )}
            </div>

            {/* Selected category preview summary */}
            <div className={`p-3 bg-white dark:bg-[#111113] border rounded-[10px] flex items-center justify-between font-semibold text-xs ${
              fieldErrors.category || fieldErrors.subcategory
                ? 'border-rose-400 bg-rose-50/20 dark:bg-rose-950/20 text-rose-800 dark:text-rose-300'
                : 'border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200'
            }`}>
              <div className="flex items-center gap-2">
                {formData.main_category_name ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" strokeWidth={1.5} />
                ) : (
                  <AlertCircle className="w-4 h-4 text-amber-500 shrink-0" strokeWidth={1.5} />
                )}
                <span>নির্বাচিত ক্যাটাগরি:</span>
                {formData.main_category_name ? (
                  <span className="text-[#c2410c] dark:text-orange-400 font-bold">
                    {formData.main_category_name} {formData.subcategory_name ? `› ${formData.subcategory_name}` : ''}
                  </span>
                ) : (
                  <span className="text-zinc-400 italic font-normal">
                    এখনো কোনো ক্যাটাগরি নির্বাচিত হয়নি (নিচ থেকে নির্বাচন করুন)
                  </span>
                )}
              </div>

              {formData.main_category_id && (
                <GlassButton
                  type="button"
                  onClick={handleResetCategory}
                  className="text-[11px] text-zinc-500 dark:text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 font-semibold cursor-pointer underline"
                 tint={0.5}>
                  রিসেট
                </GlassButton>
              )}
            </div>

            {/* Inline Category Error Indicators */}
            {fieldErrors.category && (
              <div className="flex items-center gap-1 text-rose-600 dark:text-rose-400 font-semibold text-xs">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                <span>{fieldErrors.category}</span>
              </div>
            )}
            {fieldErrors.subcategory && (
              <div className="flex items-center gap-1 text-rose-600 dark:text-rose-400 font-semibold text-xs">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                <span>{fieldErrors.subcategory}</span>
              </div>
            )}

            {/* Tree Picker Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              
              {/* Main Categories Tree List */}
              <div className={`bg-white dark:bg-[#111113] border rounded-[10px] p-3 space-y-2 max-h-64 overflow-y-auto ${
                fieldErrors.category ? 'border-rose-400 bg-rose-50/10 dark:bg-rose-950/10' : 'border-zinc-200 dark:border-zinc-800'
              }`}>
                <span className="font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                  ১. মেইন ক্যাটাগরি সিলেক্ট করুন <span className="text-rose-500 font-bold">*</span>:
                </span>
                <div className="space-y-1">
                  {categoriesHierarchy.map(mainCat => {
                    const isSelected = formData.main_category_id === mainCat.id;
                    return (
                      <GlassButton
                        key={mainCat.id}
                        type="button"
                        onClick={() => handleSelectCategoryTree(mainCat.id)}
                        className={`w-full flex items-center justify-between px-3 py-2 rounded-[8px] text-left transition-colors cursor-pointer border ${
                          isSelected 
                            ? 'bg-[#c2410c] text-white font-semibold border-[#c2410c]' 
                            : 'bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 font-medium'
                        }`}
                       material="tinted" tint={0.5}>
                        <span>{mainCat.nameBn}</span>
                        <span className={`text-[10px] px-2 py-0.5 rounded-md font-mono tabular-nums font-semibold ${
                          isSelected ? 'bg-white/20 text-white' : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400'
                        }`}>
                          {toBengaliNumber(mainCat.totalCount)}
                        </span>
                      </GlassButton>
                    );
                  })}
                </div>
              </div>

              {/* Subcategories Tree List */}
              <div className={`bg-white dark:bg-[#111113] border rounded-[10px] p-3 space-y-2 max-h-64 overflow-y-auto ${
                fieldErrors.subcategory ? 'border-rose-400 bg-rose-50/10 dark:bg-rose-950/10' : 'border-zinc-200 dark:border-zinc-800'
              }`}>
                <span className="font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                  ২. "{currentMainCat?.nameBn || 'ক্যাটাগরি'}" এর সাব-ক্যাটাগরি:
                </span>

                {!formData.main_category_id ? (
                  <div className="py-8 text-center text-zinc-400 font-medium">
                    আগে বাম দিক থেকে একটি মেইন ক্যাটাগরি নির্বাচন করুন
                  </div>
                ) : currentSubcategories.length === 0 ? (
                  <div className="py-8 text-center text-zinc-400 font-medium">
                    এই ক্যাটাগরিতে কোনো সাব-ক্যাটাগরি নেই (মেইন ক্যাটাগরিতেই সেভ হবে)
                  </div>
                ) : (
                  <div className="space-y-1">
                    {currentSubcategories.map(sub => {
                      const isSelected = formData.subcategory_id === sub.id || formData.subcategory_id === sub.slug;
                      return (
                        <GlassButton
                          key={sub.id}
                          type="button"
                          onClick={() => handleSelectCategoryTree(formData.main_category_id, sub.id)}
                          className={`w-full flex items-center justify-between px-3 py-2 rounded-[8px] text-left transition-colors cursor-pointer border ${
                            isSelected 
                              ? 'bg-[#c2410c] text-white font-semibold border-[#c2410c]' 
                              : 'bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 font-medium'
                          }`}
                         material="tinted" tint={0.5}>
                          <span>{sub.name}</span>
                          <span className={`text-[10px] px-2 py-0.5 rounded-md font-mono tabular-nums font-semibold ${
                            isSelected ? 'bg-white/20 text-white' : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400'
                          }`}>
                            {toBengaliNumber(sub.count)}
                          </span>
                        </GlassButton>
                      );
                    })}
                  </div>
                )}
              </div>

            </div>
          </div>

          {/* CARD 3: MULTI-IMAGE MANAGEMENT WITH DRAG & DROP */}
          <div id="field-image" className={`bg-zinc-50/70 dark:bg-zinc-900/40 border rounded-xl p-4 sm:p-5 space-y-4 transition-colors ${
            fieldErrors.image ? 'border-rose-500' : 'border-zinc-200 dark:border-zinc-800'
          }`}>
            <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-3">
              <div className="flex items-center gap-2.5 text-zinc-900 dark:text-zinc-50 font-bold text-sm">
                <div className="w-7 h-7 rounded-[8px] bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
                  <ImageIcon className="w-4 h-4" strokeWidth={1.5} />
                </div>
                <span>৩. ছবি আপলোড ও প্রচ্ছদ (Images & Gallery) <span className="text-rose-500 font-bold">*</span></span>
              </div>
              <span className="text-zinc-500 dark:text-zinc-400 font-semibold tabular-nums">
                {formData.gallery?.length || 0} / {MAX_IMAGES} টি ছবি
              </span>
            </div>

            {/* Inline Image Error Notice */}
            {fieldErrors.image && (
              <div className="flex items-center gap-1 text-rose-600 dark:text-rose-400 font-semibold text-xs">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                <span>{fieldErrors.image}</span>
              </div>
            )}

            {/* Dropzone */}
            <div className={`border border-dashed rounded-xl p-5 text-center transition-colors ${
              fieldErrors.image 
                ? 'border-rose-400 bg-rose-50/30 dark:bg-rose-950/20' 
                : 'border-orange-300 dark:border-orange-800 bg-orange-50/30 dark:bg-orange-950/10 hover:bg-orange-50/50 dark:hover:bg-orange-950/20'
            }`}>
              <input
                type="file"
                multiple
                accept="image/*"
                onChange={handleMultipleFiles}
                id="drawer-multi-image"
                className="hidden"
              />
              <label htmlFor="drawer-multi-image" className="cursor-pointer block space-y-1.5">
                <div className="w-10 h-10 rounded-[10px] bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-400 flex items-center justify-center mx-auto">
                  <Upload className="w-5 h-5" strokeWidth={1.5} />
                </div>
                <p className="font-bold text-zinc-900 dark:text-zinc-50 text-xs">
                  {compressing ? 'ছবি আপলোড ও প্রসেস হচ্ছে...' : 'ছবি আপলোড করতে ক্লিক করুন (একসাথে ৪০টি পর্যন্ত)'}
                </p>
                <p className="text-zinc-500 dark:text-zinc-400 text-[10px]">অরিজিনাল সাইজ ও রেশিও অক্ষুণ্ণ থাকবে (কোনো ছবি ক্রপ হবে না)</p>
              </label>
            </div>

            {/* Image URL Direct Input */}
            <div className="space-y-1.5">
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="অথবা অনলাইন ইমেজ URL লিংক পেস্ট করুন (একসাথে একাধিক URL কমা বা নতুন লাইনে দেওয়া যাবে)..."
                  value={imageUrlInput}
                  onChange={(e) => {
                    setImageUrlInput(e.target.value);
                    if (imageUrlError) setImageUrlError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddImageUrl();
                    }
                  }}
                  className="flex-1 h-9 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                />
                <GlassButton
                  type="button"
                  onClick={handleAddImageUrl}
                  className="h-9 px-4 bg-zinc-900 dark:bg-zinc-800 hover:bg-zinc-800 dark:hover:bg-zinc-700 text-white font-semibold rounded-[10px] cursor-pointer whitespace-nowrap transition-colors"
                 material="tinted" tint={0.5}>
                  যোগ করুন
                </GlassButton>
              </div>
              {imageUrlError && (
                <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                  <span>{imageUrlError}</span>
                </p>
              )}
              {Object.values(brokenPreviewUrls).some(Boolean) && (
                <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 rounded-[8px] px-2.5 py-1.5 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400" strokeWidth={1.5} />
                  <span>কিছু URL-এর ছবি লোড হচ্ছে না (লাল চিহ্নিত)। অনুগ্রহ করে সরাসরি ইমেজ ফাইল (.jpg/.png/.webp) আপলোড করুন বা সঠিক লিংক দিন।</span>
                </p>
              )}
            </div>

            {/* Gallery Grid with Drag-to-Reorder + Touch/Keyboard Controls */}
            {(formData.gallery || []).length > 0 && (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-zinc-700 dark:text-zinc-300 text-xs">
                    ছবি ড্র্যাগ অথবা তীর বাটনে সাজান (১ম ছবি = কভার, প্রথম ৪টি = পোস্ট কোলাজ):
                  </span>
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                    পোস্ট কোলাজে প্রদর্শিত: {toBengaliNumber(Math.min(4, (formData.gallery || []).length))} / {toBengaliNumber((formData.gallery || []).length)}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3 items-start">
                  {formData.gallery?.map((img, idx) => {
                    const total = formData.gallery?.length || 0;
                    const isCover = formData.image_url ? formData.image_url === img : idx === 0;
                    const isBroken = Boolean(brokenPreviewUrls[img]);
                    const inCollage = idx < 4;
                    return (
                      <div
                        key={`${img}-${idx}`}
                        draggable
                        onDragStart={() => handleDragStart(idx)}
                        onDragOver={(e) => handleDragOver(e, idx)}
                        className={`group rounded-[10px] overflow-hidden border-2 bg-white dark:bg-zinc-900 cursor-grab active:cursor-grabbing flex flex-col ${
                          isBroken
                            ? 'border-rose-500'
                            : isCover
                            ? 'border-[#c2410c]'
                            : 'border-zinc-200 dark:border-zinc-800'
                        }`}
                      >
                        <div className="relative aspect-square w-full overflow-hidden bg-zinc-50 dark:bg-zinc-950">
                          <img
                            src={img}
                            alt={`প্রোডাক্ট ছবি ${idx + 1}`}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover block"
                            onLoad={(e) => {
                              if (e.currentTarget.dataset.fallbackDone !== '1' && brokenPreviewUrls[img]) {
                                setBrokenPreviewUrls((prev) => ({ ...prev, [img]: false }));
                              }
                            }}
                            onError={(e) => {
                              handleHdImageError(e);
                              if (e.currentTarget.dataset.fallbackDone === '1') {
                                setBrokenPreviewUrls((prev) => ({ ...prev, [img]: true }));
                              }
                            }}
                          />

                          {/* Order number badge */}
                          <span className={`absolute top-1 left-1 text-[10px] font-bold px-1.5 py-0.5 rounded-md tabular-nums flex items-center gap-0.5 ${
                            isCover
                              ? 'bg-[#c2410c] text-white'
                              : inCollage
                              ? 'bg-zinc-900/80 text-white'
                              : 'bg-zinc-700/75 text-zinc-100'
                          }`}>
                            {isCover ? (
                              <>
                                <Star className="w-2.5 h-2.5 fill-current" strokeWidth={1.5} />
                                <span>কভার</span>
                              </>
                            ) : (
                              <span>#{toBengaliNumber(idx + 1)}</span>
                            )}
                          </span>

                          {isBroken && (
                            <span className="absolute top-1 right-1 bg-rose-600 text-white text-[9px] font-semibold px-1.5 py-0.5 rounded-md pointer-events-none">
                              লোড ব্যর্থ
                            </span>
                          )}

                          {splitAsSerialProducts && !initialData && previewSerialBatch[idx] && (
                            <span className="absolute bottom-1 left-1 right-1 text-center bg-zinc-900/90 text-white text-[9px] font-mono tabular-nums font-semibold px-1 py-0.5 rounded-md truncate pointer-events-none">
                              #{previewSerialBatch[idx]}
                            </span>
                          )}
                        </div>

                        {/* Always-accessible mobile & keyboard controls */}
                        <div className="flex items-center justify-between gap-1 p-1.5 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60">
                          <div className="flex items-center gap-0.5">
                            <GlassButton
                              type="button"
                              onClick={() => handleMoveImage(idx, idx - 1)}
                              disabled={idx === 0}
                              aria-label={`ছবি ${idx + 1} বামে সরান`}
                              title="বামে সরান"
                              className="w-7 h-7 rounded-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center cursor-pointer transition-colors"
                             size="sm" material="tinted" tint={0.5}>
                              <ChevronLeft className="w-3.5 h-3.5" strokeWidth={1.75} />
                            </GlassButton>
                            <GlassButton
                              type="button"
                              onClick={() => handleMoveImage(idx, idx + 1)}
                              disabled={idx >= total - 1}
                              aria-label={`ছবি ${idx + 1} ডানে সরান`}
                              title="ডানে সরান"
                              className="w-7 h-7 rounded-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center cursor-pointer transition-colors"
                             size="sm" material="tinted" tint={0.5}>
                              <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.75} />
                            </GlassButton>
                          </div>

                          <div className="flex items-center gap-0.5">
                            {!isCover && (
                              <GlassButton
                                type="button"
                                onClick={() => handleSetCover(img)}
                                aria-label={`ছবি ${idx + 1} কভার ছবি করুন`}
                                title="কভার করুন"
                                className="w-7 h-7 rounded-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30 flex items-center justify-center cursor-pointer transition-colors"
                               size="sm" material="tinted" tint={0.5}>
                                <Star className="w-3.5 h-3.5" strokeWidth={1.75} />
                              </GlassButton>
                            )}
                            <GlassButton
                              type="button"
                              onClick={() => handleRemoveImage(idx)}
                              aria-label={`ছবি ${idx + 1} মুছে ফেলুন`}
                              title="ডিলিট"
                              className="w-7 h-7 rounded-md bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-rose-600 dark:text-rose-400 hover:bg-rose-600 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                             size="sm" material="tinted" tint={0.5}>
                              <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                            </GlassButton>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Multi-Photo Upload Mode Selector (Single Product vs Bulk Serial SKU Split) */}
                {(!initialData?.id || isCloning) && (formData.gallery?.length || 0) > 1 && (
                  <div className="mt-3 p-3.5 bg-white dark:bg-[#111113] border border-orange-200 dark:border-orange-900/50 rounded-[10px] space-y-2.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-bold text-zinc-900 dark:text-zinc-50 text-xs flex items-center gap-1.5 tabular-nums">
                        <Sparkles className="w-3.5 h-3.5 text-[#c2410c] dark:text-orange-400 shrink-0" strokeWidth={1.5} />
                        <span>একাধিক ছবির SKU ও আপলোড মোড ({toBengaliNumber(formData.gallery.length)} টি ছবি)</span>
                      </span>
                      <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 px-2 py-0.5 rounded-md">
                        Global Serial Standard
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <label
                        className={`p-2.5 rounded-[10px] border cursor-pointer flex items-start gap-2 transition-colors ${
                          !splitAsSerialProducts
                            ? 'border-[#c2410c] bg-orange-50/50 dark:bg-orange-950/20 text-zinc-900 dark:text-zinc-50'
                            : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                        }`}
                      >
                        <input
                          type="radio"
                          name="multi-image-upload-mode"
                          checked={!splitAsSerialProducts}
                          onChange={() => {
                            setManualSplitOverride(true);
                            setSplitAsSerialProducts(false);
                          }}
                          className="mt-0.5 accent-[#c2410c] cursor-pointer"
                        />
                        <div className="min-w-0">
                          <span className="font-semibold text-xs block">১টি প্রোডাক্ট (Single SKU)</span>
                          <span className="text-[10px] text-zinc-500 dark:text-zinc-400 block mt-0.5">
                            সবগুলো ছবি ১টি প্রোডাক্টের গ্যালারিতে থাকবে।
                          </span>
                        </div>
                      </label>

                      <label
                        className={`p-2.5 rounded-[10px] border cursor-pointer flex items-start gap-2 transition-colors ${
                          splitAsSerialProducts
                            ? 'border-[#c2410c] bg-orange-50/50 dark:bg-orange-950/20 text-zinc-900 dark:text-zinc-50'
                            : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                        }`}
                      >
                        <input
                          type="radio"
                          name="multi-image-upload-mode"
                          checked={splitAsSerialProducts}
                          onChange={() => {
                            setManualSplitOverride(true);
                            setSplitAsSerialProducts(true);
                          }}
                          className="mt-0.5 accent-[#c2410c] cursor-pointer"
                        />
                        <div className="min-w-0">
                          <span className="font-semibold text-xs block">সিরিয়াল SKU (+১ করে বাড়বে)</span>
                          <span className="text-[10px] text-zinc-500 dark:text-zinc-400 block mt-0.5">
                            ১ম ছবির কোড থেকে প্রতিটি ছবি +১ করে বাড়বে (যেমন: 150311, 150312...)।
                          </span>
                        </div>
                      </label>
                    </div>

                    {splitAsSerialProducts && previewSerialBatch.length > 0 && (
                      <div className="p-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[8px] text-[11px] text-zinc-700 dark:text-zinc-300 space-y-1">
                        <span className="font-semibold text-zinc-800 dark:text-zinc-200 flex items-center justify-between gap-2 tabular-nums">
                          <span>
                            অটো +১ সিরিয়াল SKU প্রিভিউ ({toBengaliNumber(previewSerialBatch.length)}টি আলাদা SKU, একসাথে আপলোড করা সব ছবি নিচে সাজেশন হিসেবে যুক্ত থাকবে):
                          </span>
                          {isLoadingSerialPreview ? (
                            <span className="text-[10px] text-zinc-500 font-normal">যাচাই হচ্ছে...</span>
                          ) : serialPreviewIsFallback ? (
                            <span className="text-[10px] text-amber-600 dark:text-amber-400 font-normal">আনুমানিক (সেভের সময় সার্ভার থেকে নির্ধারিত হবে)</span>
                          ) : (
                            <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-normal">সার্ভার সিঙ্কড</span>
                          )}
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {previewSerialBatch.slice(0, 8).map((codeVal, i) => (
                            <span
                              key={i}
                              className="px-2 py-0.5 rounded-md bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 font-mono tabular-nums font-semibold text-[10px] text-[#c2410c] dark:text-orange-400"
                            >
                              #{codeVal}
                            </span>
                          ))}
                          {previewSerialBatch.length > 8 && (
                            <span className="px-2 py-0.5 text-[10px] font-semibold text-zinc-500 dark:text-zinc-400 tabular-nums">
                              +{toBengaliNumber(previewSerialBatch.length - 8)} টি আরও
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* CARD 4: PRICING & PROFIT */}
          <div id="section-pricing" className="bg-zinc-50/70 dark:bg-zinc-900/40 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 sm:p-5 space-y-4 scroll-mt-4">
            <div className="flex items-center gap-2.5 text-zinc-900 dark:text-zinc-50 font-bold text-sm border-b border-zinc-200 dark:border-zinc-800 pb-3">
              <div className="w-7 h-7 rounded-[8px] bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
                <DollarSign className="w-4 h-4" strokeWidth={1.5} />
              </div>
              <span>৪. মূল্য ও মুনাফা (Pricing & Profit Guidance)</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {/* Cost Price */}
              <div id="field-cost_price" className={`p-3.5 rounded-[10px] space-y-1.5 transition-colors ${
                fieldErrors.cost_price
                  ? 'bg-rose-50/70 dark:bg-rose-950/20 border-2 border-rose-500'
                  : 'bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800'
              }`}>
                <div className="flex items-center justify-between">
                  <label className="block text-zinc-700 dark:text-zinc-300 font-semibold">
                    ১. পাইকারি ক্রয় খরচ (Factory Cost) ৳
                  </label>
                  <span className="text-[10px] text-zinc-400">ঐচ্ছিক</span>
                </div>
                <input
                  type="number"
                  min="0"
                  placeholder="যেমন: ৭০০ (বা ফাঁকা রাখুন)"
                  value={formData.cost_price}
                  onChange={(e) => { 
                    markUnsaved('cost_price');
                    clearFieldError('cost_price');
                    const val = e.target.value;
                    setFormData(prev => ({ ...prev, cost_price: val === '' ? '' : Number(val) })); 
                  }}
                  className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-sm font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                />
                {fieldErrors.cost_price && (
                  <div className="flex items-center gap-1 text-rose-600 dark:text-rose-400 font-semibold text-xs mt-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                    <span>{fieldErrors.cost_price}</span>
                  </div>
                )}
              </div>

              {/* Reseller Wholesale Price */}
              <div id="field-reseller_price" className={`p-3.5 rounded-[10px] space-y-1.5 transition-colors ${
                fieldErrors.reseller_price 
                  ? 'bg-rose-50/70 dark:bg-rose-950/20 border-2 border-rose-500'
                  : isResellerBelowCost
                  ? 'bg-amber-50/70 dark:bg-amber-950/25 border-2 border-amber-500'
                  : 'bg-orange-50/50 dark:bg-orange-950/20 border border-orange-200 dark:border-orange-900/50'
              }`}>
                <label className="block text-orange-950 dark:text-orange-200 font-semibold">
                  ২. রিসেলার পাইকারি দর (Wholesale) <span className="text-rose-500 font-bold">*</span> ৳
                </label>
                <input
                  type="number"
                  min="0"
                  placeholder="যেমন: ৮৮০"
                  value={formData.reseller_price}
                  onChange={(e) => { 
                    markUnsaved('reseller_price'); 
                    clearFieldError('reseller_price');
                    const val = e.target.value;
                    setFormData(prev => ({ ...prev, reseller_price: val === '' ? '' : Number(val) })); 
                  }}
                  className="w-full h-9 bg-white dark:bg-zinc-900 border border-orange-300 dark:border-orange-800 rounded-[10px] px-3 text-sm font-bold font-mono tabular-nums text-[#c2410c] dark:text-orange-400 focus:outline-none focus:border-[#c2410c]"
                />
                {fieldErrors.reseller_price && (
                  <div className="flex items-center gap-1 text-rose-600 dark:text-rose-400 font-semibold text-xs mt-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                    <span>{fieldErrors.reseller_price}</span>
                  </div>
                )}
              </div>

              {/* Regular MRP Price */}
              <div id="field-regular_price" className={`p-3.5 rounded-[10px] space-y-1.5 transition-colors ${
                fieldErrors.regular_price 
                  ? 'bg-rose-50/70 dark:bg-rose-950/20 border-2 border-rose-500' 
                  : 'bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/50'
              }`}>
                <label className="block text-emerald-950 dark:text-emerald-200 font-semibold">
                  ৩. সর্বোচ্চ খুচরা মূল্য (MRP) <span className="text-rose-500 font-bold">*</span> ৳
                </label>
                <input
                  type="number"
                  min="0"
                  placeholder="যেমন: ১২৫০"
                  value={formData.regular_price}
                  onChange={(e) => { 
                    markUnsaved('regular_price'); 
                    clearFieldError('regular_price');
                    const val = e.target.value;
                    setFormData(prev => ({ ...prev, regular_price: val === '' ? '' : Number(val) })); 
                  }}
                  className="w-full h-9 bg-white dark:bg-zinc-900 border border-emerald-300 dark:border-emerald-800 rounded-[10px] px-3 text-sm font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 focus:outline-none focus:border-emerald-600"
                />
                {fieldErrors.regular_price && (
                  <div className="flex items-center gap-1 text-rose-600 dark:text-rose-400 font-semibold text-xs mt-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                    <span>{fieldErrors.regular_price}</span>
                  </div>
                )}
              </div>
            </div>

            {/* PRICE < COST WARNING */}
            {isResellerBelowCost && (
              <div className="p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 rounded-[10px] flex items-start gap-2 text-[11px] font-semibold">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" strokeWidth={1.75} />
                <span>
                  সতর্কতা: রিসেলার পাইকারি দর (৳{toBengaliNumber(Number(formData.reseller_price))}) পাইকারি ক্রয় খরচের (৳{toBengaliNumber(Number(formData.cost_price))}) চেয়ে কম! এতে লোকসান হতে পারে।
                </span>
              </div>
            )}

            {/* Profit Bar */}
            <div className="p-3.5 bg-zinc-900 dark:bg-zinc-950 border border-zinc-800 text-white rounded-[10px] flex items-center justify-between">
              <div>
                <span className="text-zinc-400 text-xs">রিসেলারের সম্ভাব্য প্রফিট মার্জিন:</span>
                <p className="text-base font-bold text-emerald-400 font-mono tabular-nums mt-0.5">
                  +৳{toBengaliNumber(estimatedProfit)} / প্রতি {getUnitBnLabel(formData.unit || 'Piece')}
                </p>
              </div>
              <div className="text-right">
                <span className="text-zinc-400 text-xs">ইনভেন্টরি স্টক:</span>
                <p className="text-base font-bold text-white font-mono tabular-nums mt-0.5">
                  {formData.stock_quantity !== '' ? toBengaliNumber(formData.stock_quantity) : '০'} {getUnitBnLabel(formData.unit || 'Piece')}
                </p>
              </div>
            </div>
          </div>

          {/* CARD 5: VARIANTS & STOCK */}
          <div id="section-inventory" className="bg-zinc-50/70 dark:bg-zinc-900/40 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 sm:p-5 space-y-4 scroll-mt-4">
            <div className="flex items-center gap-2.5 text-zinc-900 dark:text-zinc-50 font-bold text-sm border-b border-zinc-200 dark:border-zinc-800 pb-3">
              <div className="w-7 h-7 rounded-[8px] bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
                <Ruler className="w-4 h-4" strokeWidth={1.5} />
              </div>
              <span>৫. সাইজ, কালার ভ্যারিয়েন্ট, ইউনিট ও স্টক (Variants, Unit & Stock)</span>
            </div>

            {/* SELLING UNIT / QUANTITY VARIANT SELECTOR */}
            <div className="p-3.5 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <label className="block font-semibold text-zinc-900 dark:text-zinc-100 text-xs">
                  বিক্রি ও স্টকের হিসাবের একক (Unit / Variant Type) <span className="text-rose-500 font-bold">*</span>
                </label>
                <span className="text-[10px] text-zinc-500 dark:text-zinc-400 font-medium">
                  (যেমন: পিস, ডজন, বক্স, কার্টন, প্যাকেট, সেট, জোড়া ইত্যাদি)
                </span>
              </div>

              {/* Quick Unit Buttons */}
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { value: 'Piece', labelBn: 'পিস (Piece)' },
                  { value: 'Dozen', labelBn: 'ডজন (Dozen / ১২ টি)' },
                  { value: 'Box', labelBn: 'বক্স (Box)' },
                  { value: 'Carton', labelBn: 'কার্টন (Carton)' },
                  { value: 'Packet', labelBn: 'প্যাকেট (Packet)' },
                  { value: 'Set', labelBn: 'সেট (Set)' },
                  { value: 'Pair', labelBn: 'জোড়া (Pair / ২ টি)' },
                  { value: 'Kg', labelBn: 'কেজি (Kg)' }
                ].map(u => {
                  const isSelected = (formData.unit || '').toLowerCase() === u.value.toLowerCase() || (formData.unit || '').toLowerCase() === u.labelBn.toLowerCase();
                  return (
                    <GlassButton
                      key={u.value}
                      type="button"
                      onClick={() => {
                        markUnsaved('unit');
                        setFormData(prev => ({ ...prev, unit: u.value }));
                      }}
                      className={`px-2.5 py-1 rounded-[8px] text-xs font-semibold transition-colors cursor-pointer border ${
                        isSelected 
                          ? 'bg-[#c2410c] text-white border-[#c2410c]' 
                          : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800 hover:bg-orange-50 dark:hover:bg-orange-950/30 hover:text-[#c2410c] dark:hover:text-orange-400'
                      }`}
                     material="tinted" tint={0.5}>
                      {isSelected ? `✓ ${u.labelBn}` : `+ ${u.labelBn}`}
                    </GlassButton>
                  );
                })}
              </div>

              {/* Select Box + Custom Unit Text Input */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                <div>
                  <select
                    value={
                      ['Piece', 'Dozen', 'Box', 'Carton', 'Packet', 'Set', 'Pair', 'Kg', 'Gram', 'Liter', 'Meter'].includes(formData.unit)
                        ? formData.unit
                        : 'Custom'
                    }
                    onChange={(e) => {
                      markUnsaved('unit');
                      const val = e.target.value;
                      if (val !== 'Custom') {
                        setFormData(prev => ({ ...prev, unit: val }));
                      }
                    }}
                    className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs font-semibold text-zinc-800 dark:text-zinc-200 focus:outline-none focus:border-[#c2410c] cursor-pointer"
                  >
                    <option value="Piece">পিস (Piece)</option>
                    <option value="Dozen">ডজন (Dozen / ১২ টি)</option>
                    <option value="Box">বক্স (Box)</option>
                    <option value="Carton">কার্টন (Carton)</option>
                    <option value="Packet">প্যাকেট (Packet)</option>
                    <option value="Set">সেট (Set)</option>
                    <option value="Pair">জোড়া (Pair / ২ টি)</option>
                    <option value="Kg">কেজি (Kg)</option>
                    <option value="Gram">গ্রাম (Gram)</option>
                    <option value="Liter">লিটার (Liter)</option>
                    <option value="Meter">মিটার (Meter)</option>
                    <option value="Custom">অন্যান্য / কাস্টম একক (টাইপ করুন)</option>
                  </select>
                </div>

                <div>
                  <input
                    type="text"
                    placeholder="কাস্টম একক লিখুন (যেমন: রোল, বস্তা, পাউন্ড...)"
                    value={formData.unit}
                    onChange={(e) => {
                      markUnsaved('unit');
                      setFormData(prev => ({ ...prev, unit: e.target.value }));
                    }}
                    className="w-full h-9 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs font-semibold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* SIZES */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
                  <label className="block font-semibold text-zinc-800 dark:text-zinc-200">
                    সাইজ অপশন (M, L, XL, XXL ইত্যাদি)
                  </label>
                  <div className="flex items-center gap-1.5">
                    {formData.description.trim() && (
                      <GlassButton
                        type="button"
                        onClick={handleResyncSizesFromDescription}
                        className="px-2 py-0.5 rounded-md bg-orange-50 dark:bg-orange-950/30 hover:bg-orange-100 dark:hover:bg-orange-900/40 text-[#c2410c] dark:text-orange-400 border border-orange-200 dark:border-orange-900/50 text-[10px] font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                        title="বিবরণ বক্স থেকে সাইজ অটোমেটিক বসিয়ে নিন"
                       material="tinted" tint={0.5}>
                        <RefreshCw className="w-2.5 h-2.5" strokeWidth={1.5} />
                        <span>বিবরণ থেকে নিন</span>
                      </GlassButton>
                    )}
                    <GlassButton
                      type="button"
                      onClick={handleToggleAutoExtractSize}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border transition-colors cursor-pointer ${
                        autoExtractSize
                          ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/50'
                          : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 border-zinc-200 dark:border-zinc-800'
                      }`}
                     material="tinted" tint={0.5}>
                      অটো সাইজ: {autoExtractSize ? 'ON' : 'OFF'}
                    </GlassButton>
                  </div>
                </div>

                <input
                  type="text"
                  placeholder="ডেসক্রিপশনে সাইজ লিখুন অথবা ম্যানুয়ালি লিখুন (যেমন: M, L, XL)"
                  value={sizesInput}
                  onChange={(e) => {
                    markUnsaved('sizes');
                    setManualSizeOverride(true);
                    manualSizeOverrideRef.current = true;
                    setSizesInput(e.target.value);
                    const parsed = e.target.value
                      .split(/[,;\n]+/)
                      .map(s => s.trim())
                      .filter(Boolean);
                    setFormData(prev => ({ ...prev, sizes: parsed }));
                  }}
                  className="w-full h-9 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c] font-semibold"
                />

                {/* Interactive size chips */}
                <div className="flex flex-wrap items-center gap-1.5 mt-2">
                  <span className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">বর্তমানে যুক্ত সাইজ:</span>
                  {formData.sizes && formData.sizes.length > 0 ? (
                    formData.sizes.map((sz, idx) => (
                      <span 
                        key={idx}
                        className="inline-flex items-center gap-1 px-2 py-0.5 bg-orange-50 dark:bg-orange-950/30 text-[#c2410c] dark:text-orange-400 border border-orange-200 dark:border-orange-900/50 rounded-md text-xs font-semibold"
                      >
                        <span>{sz}</span>
                        <GlassButton
                          type="button"
                          onClick={() => handleRemoveSize(sz)}
                          className="hover:text-rose-600 hover:bg-orange-100 dark:hover:bg-orange-900/50 p-0.5 rounded transition-colors cursor-pointer"
                          title={`${sz} সাইজটি কেটে ফেলুন`}
                         tint={0.5}>
                          <X className="w-3 h-3" strokeWidth={1.75} />
                        </GlassButton>
                      </span>
                    ))
                  ) : (
                    <span className="text-[11px] text-zinc-400 italic">কোনো সাইজ নেই (প্রয়োজনে টাইপ করুন বা নিচ থেকে সিলেক্ট করুন)</span>
                  )}
                </div>

                {/* Quick Add / Toggle Buttons */}
                <div className="flex flex-wrap items-center gap-1.5 mt-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                  <span className="text-[10px] text-zinc-500 dark:text-zinc-400 font-semibold">ক্লিক করে সাইজ অন/অফ করুন:</span>
                  {COMMON_SIZES.map(sz => {
                    const isAdded = formData.sizes?.includes(sz);
                    return (
                      <GlassButton
                        key={sz}
                        type="button"
                        onClick={() => handleToggleQuickSize(sz)}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border transition-colors cursor-pointer ${
                          isAdded 
                            ? 'bg-[#c2410c] text-white border-[#c2410c]' 
                            : 'bg-white dark:bg-[#111113] text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800 hover:bg-orange-50 dark:hover:bg-orange-950/30 hover:text-[#c2410c] dark:hover:text-orange-400'
                        }`}
                       material="tinted" tint={0.5}>
                        {isAdded ? `✓ ${sz}` : `+ ${sz}`}
                      </GlassButton>
                    );
                  })}
                </div>
              </div>

              {/* Colors */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block font-semibold text-zinc-800 dark:text-zinc-200">
                    কালার অপশন (কমা দিয়ে লিখুন বা ক্লিক করে যুক্ত করুন)
                  </label>
                  <span className="text-[10px] text-zinc-500 dark:text-zinc-400 font-medium">
                    (প্রয়োজনে এডিট বা মুছতে পারবেন)
                  </span>
                </div>
                <input
                  type="text"
                  placeholder="যেমন: Black, White, Navy Blue, Olive"
                  value={colorsInput}
                  onChange={(e) => {
                    markUnsaved('colors');
                    setColorsInput(e.target.value);
                    const parsed = e.target.value
                      .split(/[,;\n]+/)
                      .map(s => s.trim())
                      .filter(s => Boolean(s) && s.toLowerCase() !== 'default');
                    setFormData(prev => ({ ...prev, colors: parsed }));
                  }}
                  className="w-full h-9 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c] font-semibold"
                />

                {/* Interactive color chips */}
                <div className="flex flex-wrap items-center gap-1.5 mt-2">
                  <span className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">বর্তমানে যুক্ত কালার:</span>
                  {formData.colors && formData.colors.length > 0 ? (
                    formData.colors.map((clr, idx) => (
                      <span
                        key={`${clr}-${idx}`}
                        className="inline-flex items-center gap-1 px-2 py-0.5 bg-blue-50 dark:bg-blue-950/30 text-[#104b98] dark:text-blue-400 border border-blue-200 dark:border-blue-900/50 rounded-md text-xs font-semibold"
                      >
                        <span>{clr}</span>
                        <GlassButton
                          type="button"
                          onClick={() => handleRemoveColor(clr)}
                          className="hover:text-rose-600 hover:bg-blue-100 dark:hover:bg-blue-900/50 p-0.5 rounded transition-colors cursor-pointer"
                          title={`${clr} কালারটি মুছে ফেলুন`}
                         tint={0.5}>
                          <X className="w-3 h-3" strokeWidth={1.75} />
                        </GlassButton>
                      </span>
                    ))
                  ) : (
                    <span className="text-[11px] text-zinc-400 italic">কোনো কালার নেই (প্রয়োজনে টাইপ করুন বা নিচে ক্লিক করুন)</span>
                  )}
                </div>

                {/* Quick Add / Toggle Color Buttons */}
                <div className="flex flex-wrap items-center gap-1.5 mt-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                  <span className="text-[10px] text-zinc-500 dark:text-zinc-400 font-semibold">ক্লিক করে কালার অন/অফ করুন:</span>
                  {COMMON_COLORS.map(clr => {
                    const isAdded = (formData.colors || []).some(c => c.toLowerCase() === clr.toLowerCase());
                    return (
                      <GlassButton
                        key={clr}
                        type="button"
                        onClick={() => handleToggleQuickColor(clr)}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border transition-colors cursor-pointer ${
                          isAdded
                            ? 'bg-[#104b98] text-white border-[#104b98]'
                            : 'bg-white dark:bg-[#111113] text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800 hover:bg-blue-50 dark:hover:bg-blue-950/30 hover:text-[#104b98] dark:hover:text-blue-400'
                        }`}
                       material="tinted" tint={0.5}>
                        {isAdded ? `✓ ${clr}` : `+ ${clr}`}
                      </GlassButton>
                    );
                  })}
                </div>
              </div>

              {/* Stock Quantity */}
              <div id="field-stock_quantity">
                <label className="block font-semibold text-zinc-800 dark:text-zinc-200 mb-1.5">
                  স্টক পরিমাণ (Stock Quantity) <span className="text-rose-500 font-bold">*</span>
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  placeholder="যেমন: ১০০"
                  value={formData.stock_quantity}
                  onChange={(e) => { 
                    markUnsaved('stock_quantity'); 
                    clearFieldError('stock_quantity');
                    clearFieldError('stock_status');
                    const val = e.target.value;
                    if (val === '') {
                      setFormData(prev => ({ ...prev, stock_quantity: '' }));
                    } else {
                      const nextQty = Number(val);
                      setFormData(prev => ({
                        ...prev,
                        stock_quantity: nextQty,
                        stock_status:
                          Number.isFinite(nextQty) && nextQty === 0
                            ? 'out_of_stock'
                            : Number.isFinite(nextQty) && nextQty > 0 && prev.stock_status === 'out_of_stock'
                            ? 'in_stock'
                            : prev.stock_status
                      }));
                    }
                  }}
                  className={`w-full h-9 bg-white dark:bg-zinc-900 border rounded-[10px] px-3 text-xs font-mono tabular-nums text-zinc-900 dark:text-zinc-100 focus:outline-none transition-colors ${
                    fieldErrors.stock_quantity 
                      ? 'border-rose-500 bg-rose-50/20 dark:bg-rose-950/20' 
                      : 'border-zinc-200 dark:border-zinc-800 focus:border-[#c2410c]'
                  }`}
                />
                {fieldErrors.stock_quantity && (
                  <div className="flex items-center gap-1 text-rose-600 dark:text-rose-400 font-semibold text-xs mt-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                    <span>{fieldErrors.stock_quantity}</span>
                  </div>
                )}
              </div>

              {/* Stock Status */}
              <div id="field-stock_status">
                <label className="block font-semibold text-zinc-800 dark:text-zinc-200 mb-1.5">
                  স্টক স্ট্যাটাস
                </label>
                <select
                  value={formData.stock_status}
                  onChange={(e) => {
                    markUnsaved('stock_status');
                    clearFieldError('stock_status');
                    setFormData(prev => ({ ...prev, stock_status: e.target.value as any }));
                  }}
                  className={`w-full h-9 bg-white dark:bg-zinc-900 border rounded-[10px] px-3 text-xs font-semibold text-zinc-800 dark:text-zinc-200 focus:outline-none cursor-pointer ${
                    fieldErrors.stock_status
                      ? 'border-rose-500 bg-rose-50/20 dark:bg-rose-950/20'
                      : 'border-zinc-200 dark:border-zinc-800 focus:border-[#c2410c]'
                  }`}
                >
                  <option value="in_stock">ইন-স্টক (In Stock)</option>
                  <option value="low_stock">সীমিত স্টক (Low Stock)</option>
                  <option value="out_of_stock">স্টক আউট (Out of Stock)</option>
                </select>
                {fieldErrors.stock_status && (
                  <div className="flex items-center gap-1 text-rose-600 dark:text-rose-400 font-semibold text-xs mt-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                    <span>{fieldErrors.stock_status}</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* CARD 6: STATUS & PLACEMENT */}
          <div id="section-flags" className="bg-zinc-50/70 dark:bg-zinc-900/40 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 sm:p-5 space-y-4 scroll-mt-4">
            <div className="flex items-center justify-between gap-2 border-b border-zinc-200 dark:border-zinc-800 pb-3 flex-wrap">
              <div className="flex items-center gap-2.5 text-zinc-900 dark:text-zinc-50 font-bold text-sm">
                <div className="w-7 h-7 rounded-[8px] bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
                  <ToggleLeft className="w-4 h-4" strokeWidth={1.5} />
                </div>
                <span>৬. প্লেসমেন্ট ও এক্টিভ স্ট্যাটাস (Placement & Status)</span>
              </div>
              {initialData && (
                <span className="px-2.5 py-1 rounded-[8px] bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 font-mono tabular-nums">
                  বর্তমান প্রায়োরিটি: {initialData.sort_order ?? 0}
                </span>
              )}
            </div>

            {/* DISPLAY ORDER / FIRST VS LAST SELECTOR */}
            <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 sm:p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <h4 className="font-bold text-zinc-900 dark:text-zinc-50 text-xs sm:text-[13px] flex items-center gap-1.5">
                    <ArrowUpDown className="w-4 h-4 text-[#c2410c] dark:text-orange-400 shrink-0" strokeWidth={1.5} />
                    <span>প্রোডাক্ট প্রদর্শন অবস্থান (ক্যাটালগে প্রথমে না কি শেষে রাখবেন?)</span>
                  </h4>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                    সিলেক্ট করা অবস্থান অনুযায়ী সরাসরি ডাটাবেজে <code className="font-mono text-[#c2410c] dark:text-orange-400">sort_order</code> সেভ হবে এবং ইউজার ও অ্যাডমিন প্যানেলে সেভাবেই সাজানো থাকবে।
                  </p>
                </div>
              </div>

              <div className={`grid grid-cols-1 ${initialData ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3'} gap-2.5`}>
                {initialData && (
                  <GlassButton
                    type="button"
                    onClick={() => {
                      markUnsaved('placement');
                      setFormData(prev => ({ ...prev, display_placement: 'keep' }));
                    }}
                    className={`p-3 rounded-[10px] border-2 text-left transition-colors cursor-pointer flex items-start gap-2.5 ${
                      formData.display_placement === 'keep'
                        ? 'border-zinc-900 dark:border-zinc-100 bg-zinc-50 dark:bg-zinc-900'
                        : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113] hover:border-zinc-300 dark:hover:border-zinc-700'
                    }`}
                   material="tinted" tint={0.5}>
                    <div className={`w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0 ${
                      formData.display_placement === 'keep'
                        ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900'
                        : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400'
                    }`}>
                      <CheckCircle2 className="w-4 h-4" strokeWidth={1.5} />
                    </div>
                    <div className="min-w-0">
                      <span className="font-bold text-zinc-900 dark:text-zinc-50 text-xs block">বর্তমান অবস্থান রাখুন</span>
                      <span className="text-[10px] text-zinc-500 dark:text-zinc-400 block mt-0.5 tabular-nums">
                        আগের পজিশন ({initialData.sort_order ?? 0}) অপরিবর্তিত থাকবে
                      </span>
                    </div>
                  </GlassButton>
                )}

                <GlassButton
                  type="button"
                  onClick={() => {
                    markUnsaved('placement');
                    setFormData(prev => ({
                      ...prev,
                      display_placement: 'top',
                      is_placement_top: true
                    }));
                  }}
                  className={`p-3 rounded-[10px] border-2 text-left transition-colors cursor-pointer flex items-start gap-2.5 ${
                    formData.display_placement === 'top'
                      ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/20'
                      : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113] hover:border-emerald-300 dark:hover:border-emerald-800'
                  }`}
                 material="tinted" tint={0.5}>
                  <div className={`w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0 ${
                    formData.display_placement === 'top'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400'
                  }`}>
                    <ArrowUpToLine className="w-4 h-4" strokeWidth={1.5} />
                  </div>
                  <div className="min-w-0">
                    <span className="font-bold text-zinc-900 dark:text-zinc-50 text-xs block">
                      {initialData ? 'সবার প্রথমে নিন (First)' : 'প্রথমে রাখুন (সবার আগে)'}
                    </span>
                    <span className="text-[10px] text-zinc-600 dark:text-zinc-400 block mt-0.5">
                      ক্যাটালগের একদম শুরুতে (১ নম্বরে) প্রদর্শিত হবে
                    </span>
                  </div>
                </GlassButton>

                <GlassButton
                  type="button"
                  onClick={() => {
                    markUnsaved('placement');
                    setFormData(prev => ({
                      ...prev,
                      display_placement: 'bottom',
                      is_placement_top: false
                    }));
                  }}
                  className={`p-3 rounded-[10px] border-2 text-left transition-colors cursor-pointer flex items-start gap-2.5 ${
                    formData.display_placement === 'bottom'
                      ? 'border-[#c2410c] bg-orange-50/70 dark:bg-orange-950/20'
                      : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113] hover:border-orange-300 dark:hover:border-orange-800'
                  }`}
                 material="tinted" tint={0.5}>
                  <div className={`w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0 ${
                    formData.display_placement === 'bottom'
                      ? 'bg-[#c2410c] text-white'
                      : 'bg-orange-50 dark:bg-orange-950/40 text-[#c2410c] dark:text-orange-400'
                  }`}>
                    <ArrowDownToLine className="w-4 h-4" strokeWidth={1.5} />
                  </div>
                  <div className="min-w-0">
                    <span className="font-bold text-zinc-900 dark:text-zinc-50 text-xs block">
                      {initialData ? 'সবার শেষে নিন (Last)' : 'শেষে অ্যাড করুন (সবার পরে)'}
                    </span>
                    <span className="text-[10px] text-zinc-600 dark:text-zinc-400 block mt-0.5">
                      সব প্রোডাক্টের একদম শেষে যুক্ত হবে
                    </span>
                  </div>
                </GlassButton>

                <GlassButton
                  type="button"
                  onClick={() => {
                    markUnsaved('placement');
                    setFormData(prev => ({
                      ...prev,
                      display_placement: 'custom',
                      is_placement_top: prev.sort_order >= 0
                    }));
                  }}
                  className={`p-3 rounded-[10px] border-2 text-left transition-colors cursor-pointer flex items-start gap-2.5 ${
                    formData.display_placement === 'custom'
                      ? 'border-[#104b98] bg-blue-50/70 dark:bg-blue-950/20'
                      : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113] hover:border-blue-300 dark:hover:border-blue-800'
                  }`}
                 material="tinted" tint={0.5}>
                  <div className={`w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0 ${
                    formData.display_placement === 'custom'
                      ? 'bg-[#104b98] text-white'
                      : 'bg-blue-50 dark:bg-blue-950/40 text-[#104b98] dark:text-blue-400'
                  }`}>
                    <Hash className="w-4 h-4" strokeWidth={1.5} />
                  </div>
                  <div className="min-w-0">
                    <span className="font-bold text-zinc-900 dark:text-zinc-50 text-xs block">কাস্টম নম্বর দিন</span>
                    <span className="text-[10px] text-zinc-600 dark:text-zinc-400 block mt-0.5">
                      নিজে নির্দিষ্ট প্রায়োরিটি নম্বর সেট করুন
                    </span>
                  </div>
                </GlassButton>
              </div>

              {formData.display_placement === 'custom' && (
                <div className="pt-2.5 border-t border-zinc-100 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center gap-3">
                  <div className="flex-1">
                    <label className="block font-semibold text-zinc-800 dark:text-zinc-200 text-[11px] mb-1">
                      কাস্টম প্রায়োরিটি নম্বর (Custom Sort Order)
                    </label>
                    <input
                      type="number"
                      value={formData.sort_order}
                      onChange={(e) => {
                        markUnsaved('placement');
                        const val = Number(e.target.value || 0);
                        setFormData(prev => ({
                          ...prev,
                          sort_order: val,
                          is_placement_top: val >= 0
                        }));
                      }}
                      placeholder="যেমন: 100 (প্রথমে) বা -100 (শেষে)"
                      className="w-full sm:max-w-xs h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs font-mono tabular-nums font-semibold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#104b98]"
                    />
                  </div>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 sm:max-w-sm leading-relaxed">
                    সংখ্যা যত বড় হবে (যেমন <code className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">100</code>) প্রোডাক্ট তত প্রথমে দেখাবে; মাইনাস সংখ্যা (যেমন <code className="font-mono font-semibold text-[#c2410c] dark:text-orange-400">-50</code>) দিলে শেষে দেখাবে।
                  </p>
                </div>
              )}
            </div>

            {/* STAR REVIEW RATING SELECTOR (1 - 5 STARS) */}
            <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 sm:p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <h4 className="font-bold text-zinc-900 dark:text-zinc-50 text-xs sm:text-[13px] flex items-center gap-1.5">
                    <Star className="w-4 h-4 text-amber-500 fill-amber-400 shrink-0" strokeWidth={1.5} />
                    <span>প্রোডাক্ট রিভিউ রেটিং (কত স্টার রিভিউ দেখাবে?)</span>
                  </h4>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                    ইউজার প্যানেলে প্রোডাক্টের কার্ড ও ডিটেইলস পেজে কয়টি স্টার রিভিউ দেখাবে তা এখান থেকে সিলেক্ট করুন।
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-[8px] bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-amber-800 dark:text-amber-300 font-semibold text-xs tabular-nums">
                  নির্বাচিত: {toBengaliNumber(formData.rating ?? 5)} স্টার
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {[1, 2, 3, 4, 5].map((starNum) => {
                  const currentRating = formData.rating ?? 5;
                  const isFilled = starNum <= currentRating;
                  const isExact = starNum === currentRating;
                  return (
                    <GlassButton
                      key={starNum}
                      type="button"
                      onClick={() => {
                        markUnsaved('rating');
                        setFormData(prev => ({ ...prev, rating: starNum }));
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-[10px] border-2 font-semibold text-xs transition-colors cursor-pointer tabular-nums ${
                        isExact
                          ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
                          : isFilled
                          ? 'border-amber-200 dark:border-amber-900/50 bg-amber-50/40 dark:bg-amber-950/10 text-amber-800 dark:text-amber-300 hover:border-amber-400'
                          : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113] text-zinc-600 dark:text-zinc-400 hover:border-amber-300'
                      }`}
                      title={`${toBengaliNumber(starNum)} স্টার রেটিং দিন`}
                     material="tinted" tint={0.5}>
                      <Star
                        className={`w-4 h-4 transition-colors ${
                          isFilled ? 'text-amber-500 fill-amber-400' : 'text-zinc-300 dark:text-zinc-600'
                        }`}
                        strokeWidth={1.5}
                      />
                      <span>{toBengaliNumber(starNum)} স্টার</span>
                    </GlassButton>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex items-center justify-between p-3.5 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] cursor-pointer">
                <span className="font-semibold text-zinc-800 dark:text-zinc-200">প্রোডাক্ট লাইভ / সক্রিয় (Active)</span>
                <input
                  type="checkbox"
                  checked={formData.is_active}
                  onChange={(e) => { markUnsaved('flags'); setFormData(prev => ({ ...prev, is_active: e.target.checked })); }}
                  className="w-4 h-4 accent-[#c2410c] cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between p-3.5 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] cursor-pointer">
                <span className="font-semibold text-zinc-800 dark:text-zinc-200">বুস্টিং প্রোডাক্ট হিসেবে ট্যাগ</span>
                <input
                  type="checkbox"
                  checked={formData.is_boosting}
                  onChange={(e) => { markUnsaved('flags'); setFormData(prev => ({ ...prev, is_boosting: e.target.checked })); }}
                  className="w-4 h-4 accent-[#c2410c] cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between p-3.5 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] cursor-pointer">
                <span className="font-semibold text-zinc-800 dark:text-zinc-200">সর্বাধিক বিক্রিত (Top Selling)</span>
                <input
                  type="checkbox"
                  checked={formData.is_top_selling}
                  onChange={(e) => { markUnsaved('flags'); setFormData(prev => ({ ...prev, is_top_selling: e.target.checked })); }}
                  className="w-4 h-4 accent-[#c2410c] cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between p-3.5 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] cursor-pointer">
                <span className="font-semibold text-zinc-800 dark:text-zinc-200">ভেরিফাইড ব্যাজ (Verified Badge)</span>
                <input
                  type="checkbox"
                  checked={formData.is_verified}
                  onChange={(e) => { markUnsaved('flags'); setFormData(prev => ({ ...prev, is_verified: e.target.checked })); }}
                  className="w-4 h-4 accent-[#c2410c] cursor-pointer"
                />
              </label>
            </div>
          </div>

          </form>

          {/* DESKTOP LIVE STOREFRONT PREVIEW */}
          <aside className="hidden lg:flex lg:flex-col w-72 xl:w-80 shrink-0 border-l border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/60 p-4 overflow-y-auto space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-bold text-zinc-800 dark:text-zinc-200">
                <Eye className="w-3.5 h-3.5 text-[#c2410c] dark:text-orange-400" strokeWidth={1.75} />
                <span>লাইভ প্রিভিউ (স্টোরফ্রন্ট)</span>
              </div>
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                  formData.is_active
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/50'
                    : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400'
                }`}
              >
                {formData.is_active ? 'লাইভ' : 'লুকানো'}
              </span>
            </div>

            <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden shadow-xs">
              <div className="relative aspect-square bg-zinc-100 dark:bg-zinc-900 overflow-hidden">
                {previewCoverUrl ? (
                  <img
                    src={getHdProductImageUrl(previewCoverUrl)}
                    alt={formData.name || 'প্রোডাক্ট প্রিভিউ'}
                    onError={(e) => handleHdImageError(e)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center text-zinc-400 gap-1.5">
                    <Package className="w-8 h-8" strokeWidth={1.25} />
                    <span className="text-[11px]">কোনো ছবি নেই</span>
                  </div>
                )}

                <div className="absolute top-2 left-2 flex flex-wrap gap-1">
                  {formData.is_new_post && (
                    <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9px] font-bold">
                      নতুন
                    </span>
                  )}
                  {formData.is_boosting && (
                    <span className="px-1.5 py-0.5 rounded bg-[#c2410c] text-white text-[9px] font-bold">
                      বুস্টিং
                    </span>
                  )}
                  {formData.is_top_selling && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-500 text-white text-[9px] font-bold">
                      টপ
                    </span>
                  )}
                  {formData.is_verified && (
                    <span className="px-1.5 py-0.5 rounded bg-[#104b98] text-white text-[9px] font-bold">
                      ভেরিফাইড
                    </span>
                  )}
                </div>

                {(formData.gallery?.length || 0) > 1 && (
                  <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded-full bg-zinc-950/70 text-white text-[10px] font-semibold tabular-nums">
                    {toBengaliNumber(formData.gallery.length)} ছবি
                  </span>
                )}
              </div>

              <div className="p-3 space-y-2">
                {previewCategoryLabel && (
                  <p className="text-[10px] font-semibold text-[#c2410c] dark:text-orange-400 truncate">
                    {previewCategoryLabel}
                  </p>
                )}

                <h3 className="text-[13px] font-bold text-zinc-900 dark:text-zinc-50 leading-snug line-clamp-2 min-h-[2.2rem]">
                  {formData.name || 'প্রোডাক্টের নাম এখানে দেখাবে'}
                </h3>

                <div className="flex items-center justify-between gap-2 text-[10px] text-zinc-500 dark:text-zinc-400">
                  <span className="font-mono font-semibold truncate">
                    {formData.code ? `#${formData.code}` : '#SKU'}
                  </span>
                  <span className="inline-flex items-center gap-0.5 text-amber-500 font-semibold tabular-nums">
                    <Star className="w-3 h-3 fill-amber-400" strokeWidth={1.5} />
                    {toBengaliNumber(formData.rating ?? 5)}
                  </span>
                </div>

                <div className="pt-1.5 border-t border-zinc-100 dark:border-zinc-800 flex items-baseline justify-between gap-2">
                  <div>
                    <span className="text-[10px] text-zinc-400 block">রিসেলার দর</span>
                    <span className="text-sm font-bold text-[#c2410c] dark:text-orange-400 font-mono tabular-nums">
                      ৳{formData.reseller_price !== '' ? toBengaliNumber(Number(formData.reseller_price)) : '০'}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] text-zinc-400 block">MRP</span>
                    <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-300 font-mono tabular-nums line-through">
                      ৳{formData.regular_price !== '' ? toBengaliNumber(Number(formData.regular_price)) : '০'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    প্রফিট: +৳{toBengaliNumber(estimatedProfit)}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                      formData.stock_status === 'out_of_stock'
                        ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400'
                        : formData.stock_status === 'low_stock'
                        ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400'
                        : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400'
                    }`}
                  >
                    {formData.stock_status === 'out_of_stock'
                      ? 'স্টক আউট'
                      : formData.stock_status === 'low_stock'
                      ? 'সীমিত স্টক'
                      : 'ইন-স্টক'}
                  </span>
                </div>

                {formData.description && (
                  <p className="text-[10px] text-zinc-500 dark:text-zinc-400 line-clamp-2 pt-1 border-t border-zinc-100 dark:border-zinc-800">
                    {formData.description}
                  </p>
                )}

                {((formData.sizes?.length || 0) > 0 || (formData.colors?.length || 0) > 0) && (
                  <div className="flex flex-wrap gap-1 pt-1">
                    {(formData.sizes || []).slice(0, 4).map((sz) => (
                      <span
                        key={`p-sz-${sz}`}
                        className="px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[9px] font-semibold text-zinc-700 dark:text-zinc-300"
                      >
                        {sz}
                      </span>
                    ))}
                    {(formData.colors || []).slice(0, 3).map((cl) => (
                      <span
                        key={`p-cl-${cl}`}
                        className="px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/50 text-[9px] font-semibold text-[#104b98] dark:text-blue-400"
                      >
                        {cl}
                      </span>
                    ))}
                  </div>
                )}

                {isResellerBelowCost && (
                  <div className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-[10px] text-amber-800 dark:text-amber-200 font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600" strokeWidth={1.75} />
                    <span>রিসেলার দর ক্রয় খরচের চেয়ে কম</span>
                  </div>
                )}
              </div>
            </div>

            <p className="text-[10px] text-zinc-400 leading-relaxed">
              * এটি একটি লাইভ আনুমানিক প্রিভিউ। সেভ করার পর ক্যাটালগে দেখতে প্রয়োজনে Manual Incremental Sync চালান।
            </p>
          </aside>
        </div>

        {/* STICKY BOTTOM ACTIONS BAR */}
        <div className="px-4 sm:px-5 py-3.5 bg-zinc-50 dark:bg-zinc-900 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            {hasUnsavedChanges && (
              <span className="px-2.5 py-1 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-amber-700 dark:text-amber-300 font-semibold text-[11px] flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>অসংরক্ষিত পরিবর্তন রয়েছে</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <GlassButton
              type="button"
              onClick={handleCloseAttempt}
              className="h-9 px-4 bg-white dark:bg-[#111113] hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 font-semibold rounded-[10px] cursor-pointer transition-colors"
             material="tinted" tint={0.5}>
              বাতিল
            </GlassButton>

            <GlassButton
              type="submit"
              form="product-form"
              disabled={
                isSubmitting ||
                compressing ||
                isCheckingCode ||
                Boolean(codeCheckError) ||
                Boolean(detailsError) ||
                (Boolean(initialData) && isLoadingDetails)
              }
              className="h-9 px-5 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-2"
             material="tinted" tint={0.5}>
              {isSubmitting ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                  <span>সংরক্ষণ হচ্ছে...</span>
                </>
              ) : isCheckingCode ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                  <span>কোড যাচাই হচ্ছে...</span>
                </>
              ) : isLoadingDetails && initialData ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                  <span>আগের তথ্য লোড হচ্ছে...</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4" strokeWidth={1.5} />
                  <span>
                    {isCloning
                      ? 'ক্লোন সেভ ও পাবলিশ করুন'
                      : initialData
                      ? 'আপডেট তথ্য সেভ করুন'
                      : 'প্রোডাক্ট সেভ ও পাবলিশ করুন'}
                  </span>
                </>
              )}
            </GlassButton>
          </div>
        </div>

      </div>

      {/* UNSAVED CHANGES WARNING DIALOG */}
      {showUnsavedWarning && (
        <div className="fixed inset-0 z-[100] bg-zinc-950/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111113] rounded-xl p-5 max-w-sm w-full space-y-3 shadow-sm border border-zinc-200 dark:border-zinc-800">
            <h4 className="font-bold text-zinc-900 dark:text-zinc-50 text-sm">অসংরক্ষিত পরিবর্তন মুছে যাবে</h4>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              আপনি কিছু তথ্য পরিবর্তন করেছেন যা এখনো সেভ করেননি। বের হয়ে গেলে এই পরিবর্তনগুলো মুছে যাবে।
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <GlassButton
                onClick={() => setShowUnsavedWarning(false)}
                className="h-9 px-4 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 font-semibold rounded-[10px] text-xs cursor-pointer"
               material="tinted" tint={0.5}>
                ফিরে যান
              </GlassButton>
              <GlassButton
                onClick={() => {
                  onClose();
                }}
                className="h-9 px-4 bg-rose-600 hover:bg-rose-700 text-white font-semibold rounded-[10px] text-xs cursor-pointer"
               material="tinted" tint={0.5}>
                হ্যাঁ, বের হন
              </GlassButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
