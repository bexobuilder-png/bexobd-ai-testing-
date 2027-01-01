import { useState, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom';
import SEO, { buildCanonicalUrl, resolveActiveSiteOrigin } from '../components/SEO';
import {
  clampProductTitle,
  formatCleanProductMetaDescription,
  isOwnSupabaseStorageUrl,
  resolveSeoProductImageUrl,
} from '../data/seoRoutes';
import { 
  ArrowLeft, 
  CheckCircle2, 
  Download, 
  ShoppingBag, 
  PlusCircle, 
  Check, 
  Copy, 
  AlertCircle, 
  ShoppingCart,
  ChevronRight,
  Video,
  ExternalLink,
  Lock
} from 'lucide-react';
import FavoriteHeartCheckbox from '../components/ui/FavoriteHeartCheckbox';
import PublicProductImageOverlay from '../components/ui/PublicProductImageOverlay';
import LockedPriceTag from '../components/ui/LockedPriceTag';
import PriceUnlockModal, { type UnlockTargetProduct } from '../components/ui/PriceUnlockModal';
import {
  buildAuthPathWithUnlockRedirect,
  savePendingUnlockRedirect,
} from '../lib/unlockRedirect';
import { emitAddedToCartToast } from '../components/ui/AddedToCartToastCard';
import { Product } from '../types/dashboard';
import { CatalogProduct, toBengaliNumber } from '../data/categoryCatalog';
import DashboardLayout from '../components/dashboard/DashboardLayout';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import { useInPublicLayout, useSetPublicRouteLoading } from '../components/PublicLayout';
import { buildProductPath, buildProductSlug, parseProductRouteParam, shortIdFromUuid } from '../lib/productSlug';
import QuickOrderModal from '../components/dashboard/QuickOrderModal';
import {
  areProductsSameBatch,
  compareProductCodesSerial,
  fetchProductBatchSiblings,
  fetchPublicProductByIdOrSlug,
  getCachedProducts,
  setCachedProducts,
  normalizeProductCodeDigits,
  resolveDuplicateBatchSerialSkus
} from '../lib/productsService';
import { useAuth } from '../contexts/AuthContext';
import {
  fetchUserFavoriteIds,
  getInitialFavoriteState,
  toggleFavoriteProductInDb
} from '../lib/favoriteProductsService';
import {
  downloadHdProductImage,
  getHdProductImageUrl,
  getThumbnailProductImageUrl,
  handleHdImageError
} from '../lib/imageOptimizer';
import {
  getDeliveryChargeSettings,
  INITIAL_DELIVERY_CHARGE_SETTINGS,
  type DeliveryChargeSettings
} from '../lib/deliveryChargeService';
import { GlassButton } from '@/components/liquid-glass';

function sanitizeProductText(raw?: string | null): string {
  return String(raw || '')
    .replace(/\uFFFD/g, '')
    .replace(/(^|\s)\?+(\s|$)/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseProductVideoDescription(rawDesc?: string | null): {
  cleanDescription: string;
  videoUrl: string | null;
} {
  const text = String(rawDesc || '');
  const match = text.match(/\[VIDEO:(.*?)\]/);
  let safeVideoUrl: string | null = null;
  if (match && match[1]) {
    const rawVideo = match[1].trim();
    if (rawVideo.startsWith('/api/media/video/') && !rawVideo.includes('..') && !rawVideo.toLowerCase().includes('supabase.co')) {
      safeVideoUrl = rawVideo;
    } else {
      try {
        const parsed = new URL(rawVideo);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          if (parsed.hostname.toLowerCase().endsWith('.supabase.co')) {
            const sbMatch = parsed.pathname.match(/\/storage\/v1\/(?:object|render\/image)\/public\/([^/?#]+)\/([^?#]+)/i);
            if (sbMatch && ['products', 'site-assets', 'banners', 'categories', 'logos'].includes(sbMatch[1]) && !sbMatch[2].includes('..')) {
              safeVideoUrl = `/api/media/video/${sbMatch[1]}/${sbMatch[2]}`;
            } else {
              safeVideoUrl = null;
            }
          } else {
            safeVideoUrl = parsed.toString();
          }
        }
      } catch {
        safeVideoUrl = null;
      }
    }
  }
  const cleanDescription = sanitizeProductText(
    text.replace(/\[VIDEO:.*?\]/g, '')
  );
  return { cleanDescription, videoUrl: safeVideoUrl };
}

function readSavedSellingPrice(productId?: string): string {
  if (!productId || typeof window === 'undefined') return '0';
  try {
    const saved = window.localStorage.getItem(`bexo_selling_price_${productId}`);
    return saved !== null && saved !== '' ? saved : '0';
  } catch {
    return '0';
  }
}

function writeSavedSellingPrice(productId: string | undefined, val: string): void {
  if (!productId || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`bexo_selling_price_${productId}`, val);
  } catch {
    // ignore quota errors
  }
}

interface BatchItem {
  id: string;
  name: string;
  slug?: string;
  image_url: string;
  code?: string;
  reseller_price?: number;
  created_at?: string | null;
  sort_order?: number | null;
}

function findCachedProductByParam(routeParam: string, cachedAll: any[]) {
  if (!routeParam || !Array.isArray(cachedAll) || cachedAll.length === 0) return undefined;
  const parsedParam = parseProductRouteParam(routeParam);
  const normalizedParam = normalizeProductCodeDigits(routeParam).toUpperCase();
  return cachedAll.find(
    (p) =>
      p.id === routeParam ||
      (parsedParam.fullUuid && p.id.toLowerCase() === parsedParam.fullUuid) ||
      (parsedParam.shortId && p.id.toLowerCase().startsWith(`${parsedParam.shortId}-`)) ||
      p.slug === routeParam ||
      (normalizedParam !== '' && normalizeProductCodeDigits(p.code).toUpperCase() === normalizedParam)
  );
}

function buildProductSnapshot(
  dbProduct: any,
  cachedAll: any[],
  canSeeReseller: boolean,
  requestedSelectedImage: string | undefined,
  deliverySettings: DeliveryChargeSettings
) {
  const hdMainImage = getHdProductImageUrl(dbProduct.image_url);
  const galleryList = Array.isArray(dbProduct.gallery) && dbProduct.gallery.length > 0
    ? dbProduct.gallery.map((g: string) => getHdProductImageUrl(g)).filter(Boolean)
    : (hdMainImage ? [hdMainImage] : []);

  const batchMap = new Map<string, BatchItem>();
  batchMap.set(dbProduct.id, {
    id: dbProduct.id,
    name: dbProduct.name,
    slug: dbProduct.slug,
    image_url: hdMainImage,
    code: dbProduct.code,
    ...(canSeeReseller ? { reseller_price: dbProduct.reseller_price } : {}),
    created_at: dbProduct.created_at,
    sort_order: dbProduct.sort_order
  });

  const embeddedSiblings = Array.isArray(dbProduct.batch_siblings) ? dbProduct.batch_siblings : [];
  const candidateSiblings = [...embeddedSiblings, ...(cachedAll || [])];
  if (candidateSiblings.length > 0) {
    candidateSiblings.forEach((item) => {
      if (!item?.id || batchMap.has(item.id)) return;
      if (areProductsSameBatch(dbProduct, item)) {
        batchMap.set(item.id, {
          id: item.id,
          name: item.name,
          slug: item.slug,
          image_url: getHdProductImageUrl(item.image_url),
          code: item.code,
          ...(canSeeReseller ? { reseller_price: item.reseller_price } : {}),
          created_at: item.created_at,
          sort_order: item.sort_order
        });
      }
    });
  }

  const resolvedBatchList = resolveDuplicateBatchSerialSkus(Array.from(batchMap.values())).sort((a, b) =>
    compareProductCodesSerial(a.code, b.code)
  );
  const resolvedCurrent = resolvedBatchList.find((b) => b.id === dbProduct.id);
  const resolvedCode = resolvedCurrent?.code || dbProduct.code || '';

  const parsedSizes = Array.isArray(dbProduct.sizes)
    ? dbProduct.sizes.map((s: any) => String(s || '').trim()).filter(Boolean)
    : typeof dbProduct.sizes === 'string' && dbProduct.sizes.trim()
    ? dbProduct.sizes.replace(/^\{|\}$/g, '').split(',').map((s: string) => s.replace(/^"|"$/g, '').trim()).filter(Boolean)
    : [];

  const parsedColors = (Array.isArray(dbProduct.colors)
    ? dbProduct.colors.map((c: any) => String(c || '').trim())
    : typeof dbProduct.colors === 'string' && dbProduct.colors.trim()
    ? dbProduct.colors.replace(/^\{|\}$/g, '').split(',').map((c: string) => c.replace(/^"|"$/g, '').trim())
    : []
  )
    .map((c: any) => String(c || '').trim())
    .filter((c: string) => Boolean(c) && c.toLowerCase() !== 'default');

  const upgradedProduct = {
    ...dbProduct,
    rawCode: dbProduct.code ? String(dbProduct.code).trim() : '',
    code: resolvedCode,
    reseller_price: canSeeReseller ? Number(dbProduct.reseller_price) || 0 : 0,
    image_url: hdMainImage,
    gallery: galleryList,
    sizes: parsedSizes,
    colors: parsedColors,
  };

  const requestedNormalized = requestedSelectedImage
    ? getHdProductImageUrl(requestedSelectedImage)
    : '';
  const preferredImage =
    requestedNormalized &&
    (galleryList.includes(requestedNormalized) || requestedNormalized === hdMainImage)
      ? requestedNormalized
      : hdMainImage;

  const adapted: CatalogProduct = {
    id: dbProduct.id,
    name: dbProduct.name,
    code: resolvedCode,
    categoryId: dbProduct.category_id || dbProduct.main_category_id || '',
    subcategoryId: dbProduct.subcategory_id || '',
    subcategoryName: dbProduct.subcategory_name || dbProduct.categories?.name || '',
    categoryName: dbProduct.main_category_name || (dbProduct as any).category_name || dbProduct.categories?.name || '',
    reseller_price: canSeeReseller ? Number(dbProduct.reseller_price) || 0 : 0,
    regular_price: Number(dbProduct.regular_price) || 0,
    stock_status: dbProduct.stock_status as any,
    stock_count: dbProduct.stock_quantity ?? 0,
    image_url: hdMainImage,
    gallery: galleryList,
    description: dbProduct.description || '',
    sizes: parsedSizes,
    colors: parsedColors,
    is_verified: dbProduct.is_verified,
    unit: dbProduct.unit || 'Piece',
    rating: dbProduct.rating,
    delivery_inside: deliverySettings.dhaka_city_charge,
    delivery_outside: deliverySettings.outside_dhaka_charge,
    created_at: dbProduct.created_at
  };

  return {
    upgradedProduct,
    preferredImage,
    adapted,
    parsedSizes,
    parsedColors,
    resolvedBatchList
  };
}

const GENERIC_LOADING_PRODUCT_DESC =
  'BexoBD Dropshipping Bangladesh হোলসেল প্রোডাক্ট ক্যাটালগ থেকে পণ্যের বিস্তারিত তথ্য, পাইকারি মূল্য ও ক্যাশ অন ডেলিভারি সুবিধা।';

function buildPendingProductSeoMeta(routeParam: string): {
  title: string;
  description: string;
  headingName: string;
  shortId: string;
} {
  const parsed = parseProductRouteParam(routeParam);
  const shortId = parsed.shortId || shortIdFromUuid(parsed.fullUuid);
  const shortId4 = shortId ? shortId.slice(0, 4) : '';

  const slugWords = (parsed.slugPart || '')
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const fallbackName =
    slugWords && slugWords.toLowerCase() !== 'product'
      ? slugWords.replace(/\b[a-z]/g, (ch) => ch.toUpperCase())
      : 'হোলসেল পণ্য বিবরণ';

  let title = '';
  let description = '';

  if (typeof document !== 'undefined') {
    const preTitle = (document.title || '').trim();
    const isMatchingSsrProductTitle =
      Boolean(preTitle) &&
      !preTitle.includes('লোড হচ্ছে') &&
      preTitle !== 'BexoBD Dropshipping' &&
      !preTitle.startsWith('রিসেলার ড্যাশবোর্ড') &&
      preTitle.includes('(#') &&
      (!shortId4 || preTitle.toLowerCase().includes(shortId4.toLowerCase()));
    if (isMatchingSsrProductTitle) {
      title = preTitle;
      const preDesc = (
        document.querySelector('meta[name="description"]')?.getAttribute('content') || ''
      ).trim();
      if (
        preDesc &&
        preDesc !== GENERIC_LOADING_PRODUCT_DESC &&
        (!shortId4 || preDesc.toLowerCase().includes(shortId4.toLowerCase()))
      ) {
        description = preDesc;
      }
    }
  }

  if (!title) {
    title = clampProductTitle(fallbackName, { id: shortId });
  }
  if (!description) {
    description = formatCleanProductMetaDescription(fallbackName, undefined, undefined, 155, {
      id: shortId,
    });
  }

  return { title, description, headingName: fallbackName, shortId };
}

interface DetailsThumbMediaProps {
  src: string;
  alt: string;
  isDashboardRoute: boolean;
  isCurrent: boolean;
  to?: string;
  onClick?: () => void;
  hoverOverlay?: ReactNode;
  onUnlockClick?: () => void;
}

function DetailsThumbMedia({
  src,
  alt,
  isDashboardRoute,
  isCurrent,
  to,
  onClick,
  hoverOverlay,
  onUnlockClick,
}: DetailsThumbMediaProps) {
  const [imgReady, setImgReady] = useState(!src);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useLayoutEffect(() => {
    if (!src) {
      setImgReady(true);
      return;
    }
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setImgReady(true);
    } else {
      setImgReady(false);
    }
  }, [src]);

  const mediaContent = (
    <>
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        draggable={isDashboardRoute}
        referrerPolicy="no-referrer"
        onLoad={() => setImgReady(true)}
        onError={(e) => {
          handleHdImageError(e);
          const cur = e.currentTarget.currentSrc || e.currentTarget.src || '';
          if (cur.startsWith('data:image/svg+xml') || e.currentTarget.dataset.fallbackDone === '1') {
            setImgReady(true);
          }
        }}
        className={`rounded-xl transition-opacity duration-200 ${
          imgReady
            ? `w-full h-auto block opacity-100 ${
                isDashboardRoute
                  ? 'group-hover/link:scale-[1.02]'
                  : 'blur-[1.5px] scale-[1.01] select-none pointer-events-none'
              }`
            : 'absolute inset-0 w-full h-full object-cover opacity-0 pointer-events-none'
        }`}
      />
      {imgReady && hoverOverlay}
    </>
  );

  return (
    <div
      onContextMenu={!isDashboardRoute ? (e) => e.preventDefault() : undefined}
      className={`w-full rounded-xl overflow-hidden border-0 relative ${
        !imgReady
          ? 'aspect-square bg-zinc-200/80 dark:bg-zinc-800/80'
          : 'bg-transparent'
      } ${
        isCurrent
          ? 'ring-2 ring-[#104b98] dark:ring-sky-400'
          : ''
      }`}
    >
      {to ? (
        <Link
          to={to}
          onClick={onClick}
          className={`w-full bg-transparent cursor-pointer border-0 group/link block ${!imgReady ? 'h-full' : ''}`}
        >
          {mediaContent}
        </Link>
      ) : (
        <GlassButton
          type="button"
          onClick={onClick}
          className={`w-full bg-transparent cursor-pointer border-0 p-0 group/link block ${!imgReady ? 'h-full' : ''}`}
         material="tinted" tint={0.5}>
          {mediaContent}
        </GlassButton>
      )}
      {!isDashboardRoute && src && imgReady && (
        <PublicProductImageOverlay size="sm" onUnlockClick={onUnlockClick} />
      )}
    </div>
  );
}

export default function ProductDetailsPage() {
  const { productSlug, productId: legacyProductId } = useParams();
  const routeParam = productSlug || legacyProductId || '';
  const navigate = useNavigate();
  const location = useLocation();
  const isDashboardRoute = location.pathname.startsWith('/dashboard');
  const inPublicLayout = useInPublicLayout();
  const requestedSelectedImage = (location.state as { selectedImage?: string } | null)?.selectedImage;
  const { user, profile, loading: authLoading } = useAuth();
  const activeUserId = user?.id || profile?.id || '';
  const normalizedRole = String(profile?.role || '').trim().toLowerCase();
  const isResellerOrAdmin = Boolean(
    user &&
      !authLoading &&
      (normalizedRole === 'reseller' ||
        normalizedRole === 'admin' ||
        normalizedRole === 'administrator')
  );
  const canViewResellerData = Boolean(user);
  const showResellerControls = canViewResellerData;
  const isResellerRef = useRef(showResellerControls);
  isResellerRef.current = showResellerControls;

  const initialMatchRef = useRef<{ routeParam: string; snapshot: ReturnType<typeof buildProductSnapshot> | null } | null>(null);
  if (!initialMatchRef.current || initialMatchRef.current.routeParam !== routeParam) {
    const cachedAll = routeParam ? getCachedProducts() : [];
    const cachedHit = routeParam ? findCachedProductByParam(routeParam, cachedAll) : undefined;
    initialMatchRef.current = {
      routeParam,
      snapshot: cachedHit
        ? buildProductSnapshot(
            cachedHit,
            cachedAll,
            showResellerControls,
            requestedSelectedImage,
            INITIAL_DELIVERY_CHARGE_SETTINGS
          )
        : null,
    };
  }
  const initialSnapshot = initialMatchRef.current.snapshot;

  const [product, setProduct] = useState<CatalogProduct | Product | null>(
    () => initialSnapshot?.upgradedProduct || null
  );
  const [catalogProductForOrder, setCatalogProductForOrder] = useState<CatalogProduct | null>(
    () => initialSnapshot?.adapted || null
  );
  const [batchProducts, setBatchProducts] = useState<BatchItem[]>(
    () => initialSnapshot?.resolvedBatchList || []
  );
  const [isLoading, setIsLoading] = useState(() => !initialSnapshot);
  const [errorMsg, setErrorMsg] = useState('');
  const [activeImage, setActiveImage] = useState(() => initialSnapshot?.preferredImage || '');

  // Reseller Interactive Form State
  const [selectedSize, setSelectedSize] = useState<string>(
    () => initialSnapshot?.parsedSizes[0] || ''
  );
  const [selectedColor, setSelectedColor] = useState<string>(
    () => initialSnapshot?.parsedColors[0] || ''
  );
  const [quantity, setQuantity] = useState<number>(1);
  const lastAppliedProductIdRef = useRef<string | null>(initialSnapshot?.upgradedProduct?.id || null);
  const [sellingPrice, setSellingPrice] = useState<number | string>(() =>
    readSavedSellingPrice(initialSnapshot?.upgradedProduct?.id)
  );
  const [deliverySettings, setDeliverySettings] = useState<DeliveryChargeSettings>(INITIAL_DELIVERY_CHARGE_SETTINGS);

  // Feedback & Action States
  const [isOrderModalOpen, setIsOrderModalOpen] = useState(false);
  const [unlockModalProduct, setUnlockModalProduct] = useState<UnlockTargetProduct | null>(null);
  const [copied, setCopied] = useState(false);
  const [isFavorite, setIsFavorite] = useState(() =>
    routeParam ? getInitialFavoriteState(activeUserId).favoriteIds.includes(routeParam) : false
  );
  const [showOrderToast, setShowOrderToast] = useState(false);
  const [favToastMsg, setFavToastMsg] = useState<string | null>(null);
  const [priceErrorMsg, setPriceErrorMsg] = useState<string>('');
  const [instantThumbLoaded, setInstantThumbLoaded] = useState(false);
  const [mainHeroLoaded, setMainHeroLoaded] = useState(false);
  const instantHeroImgRef = useRef<HTMLImageElement | null>(null);
  const mainHeroImgRef = useRef<HTMLImageElement | null>(null);
  const productTopRef = useRef<HTMLDivElement | null>(null);

  const scrollToProductTop = (behavior: ScrollBehavior = 'smooth') => {
    if (typeof window === 'undefined') return;
    let node: HTMLElement | null = productTopRef.current?.parentElement || null;
    while (node && node !== document.body && node !== document.documentElement) {
      const style = window.getComputedStyle(node);
      if (style.overflowY === 'auto' || style.overflowY === 'scroll') {
        node.scrollTo({ top: 0, behavior });
        if (behavior === 'instant') {
          node.scrollTop = 0;
        }
        break;
      }
      node = node.parentElement;
    }
    window.scrollTo({ top: 0, behavior });
  };

  const resolvePublicProductDisplayImg = (rawUrl: string, _itemId: string, _idx = 0, thumbWidth?: number) => {
    const hd = getHdProductImageUrl(rawUrl);
    if (!hd) return '';
    if (!canViewResellerData) {
      return hd.startsWith('/') || hd.startsWith('data:')
        ? hd
        : getThumbnailProductImageUrl(rawUrl, thumbWidth || 360);
    }
    return thumbWidth && !hd.startsWith('/') && !hd.startsWith('data:')
      ? hd
      : hd;
  };

  const rawMainUrl = product ? (activeImage || (product as any).image_url || '') : '';
  const rawGalleryList = product && Array.isArray((product as any).gallery) ? (product as any).gallery : [];
  const allRawGalleryForIndex = product
    ? [
        getHdProductImageUrl((product as any).image_url),
        ...rawGalleryList.map((g: string) => getHdProductImageUrl(g)),
      ].filter(Boolean)
    : [];
  const activeGalleryIdx = product
    ? Math.max(0, allRawGalleryForIndex.indexOf(getHdProductImageUrl(rawMainUrl)))
    : 0;
  const mainDisplayImg = product
    ? resolvePublicProductDisplayImg(rawMainUrl, product.id, activeGalleryIdx)
    : '';
  const instantThumbImg = rawMainUrl ? '' : '';

  useLayoutEffect(() => {
    const mainEl = mainHeroImgRef.current;
    if (!mainDisplayImg) {
      setMainHeroLoaded(true);
    } else if (mainEl && mainEl.complete && mainEl.naturalWidth > 0) {
      setMainHeroLoaded(true);
    } else {
      setMainHeroLoaded(false);
    }

    const thumbEl = instantHeroImgRef.current;
    if (!instantThumbImg || instantThumbImg === mainDisplayImg) {
      setInstantThumbLoaded(false);
    } else if (thumbEl && thumbEl.complete && thumbEl.naturalWidth > 0) {
      setInstantThumbLoaded(true);
    } else {
      setInstantThumbLoaded(false);
    }
  }, [mainDisplayImg, instantThumbImg]);

  useSetPublicRouteLoading(!isDashboardRoute && isLoading && !product);

  useEffect(() => {
    const loadSettings = () => {
      getDeliveryChargeSettings()
        .then(setDeliverySettings)
        .catch((err) => console.warn('Delivery settings fetch note:', err));
    };
    loadSettings();
    window.addEventListener('bexo_delivery_settings_updated', loadSettings);
    window.addEventListener('bexo_site_settings_updated', loadSettings);
    return () => {
      window.removeEventListener('bexo_delivery_settings_updated', loadSettings);
      window.removeEventListener('bexo_site_settings_updated', loadSettings);
    };
  }, []);

  useEffect(() => {
    let rafId: number | null = null;
    if (routeParam) {
      fetchProductDetails();
      scrollToProductTop('smooth');
      rafId = window.requestAnimationFrame(() => {
        scrollToProductTop('smooth');
      });
    }

    const handleProductsUpdated = () => {
      if (routeParam) {
        fetchProductDetails(true);
      }
    };
    window.addEventListener('bexo_products_updated', handleProductsUpdated);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('bexo_products_updated', handleProductsUpdated);
    };
  }, [routeParam]);

  // Re-sync product data if auth state settles as reseller/admin after initial render,
  // or redact reseller numbers from state if user logs out.
  useEffect(() => {
    if (!routeParam || authLoading) return;
    if (showResellerControls) {
      if (product && !(Number(product.reseller_price) > 0)) {
        fetchProductDetails();
      }
    } else if (product && Number(product.reseller_price) > 0) {
      setProduct(prev => (prev ? { ...prev, reseller_price: 0 } : prev));
      setCatalogProductForOrder(prev => (prev ? { ...prev, reseller_price: 0 } : prev));
      setBatchProducts(prev => prev.map(({ reseller_price: _omit, ...rest }) => rest));
      setShowOrderToast(false);
      setIsOrderModalOpen(false);
    }
  }, [showResellerControls, authLoading, routeParam]);

  useEffect(() => {
    if (!product?.id || !product?.name || !routeParam) return;
    const expectedSlug = buildProductSlug(product);
    if (routeParam !== expectedSlug) {
      navigate(`${buildProductPath(product, isDashboardRoute)}${location.search}`, {
        replace: true,
        state: location.state,
      });
    }
  }, [product?.id, product?.name, routeParam, isDashboardRoute, location.search, location.state, navigate]);

  useEffect(() => {
    let isMounted = true;
    const targetId = product?.id || routeParam || '';
    if (!targetId) return;

    setIsFavorite(getInitialFavoriteState(activeUserId).favoriteIds.includes(targetId));

    const checkFavStatus = async () => {
      const favIds = await fetchUserFavoriteIds(activeUserId);
      if (isMounted) {
        setIsFavorite(favIds.includes(targetId));
      }
    };
    checkFavStatus();

    const handleFavSync = (e: Event) => {
      const customEvent = e as CustomEvent;
      if (customEvent.detail?.favoriteIds && Array.isArray(customEvent.detail.favoriteIds)) {
        if (isMounted) setIsFavorite(customEvent.detail.favoriteIds.includes(targetId));
      } else {
        checkFavStatus();
      }
    };

    window.addEventListener('bexo_favorites_updated', handleFavSync);
    return () => {
      isMounted = false;
      window.removeEventListener('bexo_favorites_updated', handleFavSync);
    };
  }, [product?.id, routeParam, activeUserId]);

  const applyProductToState = (dbProduct: any, cachedAll: any[]) => {
    const snap = buildProductSnapshot(
      dbProduct,
      cachedAll,
      isResellerRef.current,
      requestedSelectedImage,
      deliverySettings
    );
    const isDifferentProduct = lastAppliedProductIdRef.current !== dbProduct.id;
    lastAppliedProductIdRef.current = dbProduct.id;

    setProduct(snap.upgradedProduct);
    setActiveImage(snap.preferredImage);
    setCatalogProductForOrder(snap.adapted);
    if (isDifferentProduct) {
      setSelectedSize(snap.parsedSizes[0] || '');
      setSelectedColor(snap.parsedColors[0] || '');
      setSellingPrice(readSavedSellingPrice(dbProduct.id));
      setPriceErrorMsg('');
    } else {
      setSelectedSize(prev =>
        prev && snap.parsedSizes.includes(prev) ? prev : (snap.parsedSizes[0] || '')
      );
      setSelectedColor(prev =>
        prev && snap.parsedColors.includes(prev) ? prev : (snap.parsedColors[0] || '')
      );
    }

    if (snap.resolvedBatchList.length > 0) {
      setBatchProducts(snap.resolvedBatchList);
    }
  };

  const fetchProductDetails = async (forceRefresh = false) => {
    setErrorMsg('');
    
    try {
      if (!routeParam) {
        throw new Error('প্রোডাক্ট আইডি পাওয়া যায়নি');
      }

      // 0. Instant 0ms render from memory/localStorage cache if present
      const cachedAll = getCachedProducts();
      const cachedHit = !forceRefresh ? findCachedProductByParam(routeParam, cachedAll) : undefined;
      if (cachedHit) {
        applyProductToState(cachedHit, cachedAll);
        setIsLoading(false);
      } else {
        setIsLoading(true);
      }

      // 1. Fetch live product from Supabase using slim PRODUCT_DETAIL_COLUMNS (no cost_price, no categories join)
      let dbProduct: any = null;
      try {
        const { product: fetchedProd } = await fetchPublicProductByIdOrSlug(routeParam, { forceRefresh });
        if (fetchedProd) {
          dbProduct = fetchedProd;
        }
      } catch (sbErr) {
        console.warn('Supabase product query note:', sbErr);
      }

      if (dbProduct) {
        const patchedCachedAll = cachedAll.some((p) => p.id === dbProduct.id)
          ? cachedAll.map((p) => (p.id === dbProduct.id ? { ...p, ...dbProduct } : p))
          : cachedAll;
        if (patchedCachedAll !== cachedAll) {
          setCachedProducts(patchedCachedAll);
        }
        applyProductToState(dbProduct, patchedCachedAll);

        // Fetch sibling variants in the same multi-photo batch or matching SKU (deduplicated & version-cached)
        const rawBatchList: BatchItem[] = await fetchProductBatchSiblings(dbProduct);
        if (lastAppliedProductIdRef.current !== dbProduct.id) return;
        const batchList: BatchItem[] = isResellerRef.current
          ? rawBatchList
          : rawBatchList.map(({ reseller_price: _omit, ...rest }) => rest);

        const resolvedSelf = batchList.find(b => b.id === dbProduct.id);
        if (resolvedSelf?.code) {
          setProduct(prev => (prev ? { ...prev, code: resolvedSelf.code! } : prev));
          setCatalogProductForOrder(prev => (prev ? { ...prev, code: resolvedSelf.code! } : prev));
        }

        setBatchProducts(batchList);
        setIsLoading(false);
        return;
      } else if (!cachedHit) {
        setErrorMsg('প্রোডাক্টটি পাওয়া যায়নি বা স্টক আউট');
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'প্রোডাক্ট লোড করতে সমস্যা হয়েছে');
    } finally {
      setIsLoading(false);
    }
  };

  const handleDownloadSpecificImage = async (imgUrl: string, _name?: string) => {
    if (!imgUrl) return;
    await downloadHdProductImage(imgUrl);
  };

  const handleToggleFavorite = async () => {
    if (!product?.id) return;
    const prev = isFavorite;
    setIsFavorite(!prev);

    const payload = catalogProductForOrder || {
      ...(product as any),
      id: product.id,
      name: product.name,
      code: (product as any).code || ''
    };

    const { isFavorite: updatedFav, error, ignored } = await toggleFavoriteProductInDb(
      payload,
      activeUserId
    );
    if (ignored) {
      setIsFavorite(prev);
      return;
    }
    if (error) {
      setIsFavorite(prev);
      setFavToastMsg(error);
    } else {
      setIsFavorite(updatedFav);
      setFavToastMsg(
        updatedFav
          ? 'প্রোডাক্টটি ফেভারিট তালিকায় যুক্ত করা হয়েছে'
          : 'প্রোডাক্টটি ফেভারিট তালিকা থেকে সরানো হয়েছে'
      );
    }
    setTimeout(() => setFavToastMsg(null), 2800);
  };

  const handleOpenUnlockFlow = () => {
    if (!product) return;
    const dashboardTarget = buildProductPath(product, true);
    if (canViewResellerData) {
      navigate(dashboardTarget);
      return;
    }
    setUnlockModalProduct({
      id: product.id,
      name: product.name,
      image_url: (product as any).image_url,
    });
  };

  const handleAddToOrderList = () => {
    if (!catalogProductForOrder) return;

    if (!canViewResellerData) {
      const dashboardTarget = product ? buildProductPath(product, true) : '/dashboard';
      savePendingUnlockRedirect(dashboardTarget);
      navigate(buildAuthPathWithUnlockRedirect('/login', dashboardTarget, true));
      return;
    }

    const mrpSellingPrice = Number(catalogProductForOrder.regular_price) || 0;
    let finalSellingPrice = mrpSellingPrice;

    if (showResellerControls) {
      const wholesalePrice = Number(catalogProductForOrder.reseller_price) || 0;
      const numSelling = Number(sellingPrice) || 0;

      // Check if reseller entered a selling price
      if (!sellingPrice || numSelling <= 0) {
        setPriceErrorMsg(`অনুগ্রহ করে আপনার কাঙ্ক্ষিত বিক্রয়মূল্য লিখুন (৳${toBengaliNumber(wholesalePrice)}-এর বেশি)।`);
        setTimeout(() => setPriceErrorMsg(''), 5000);
        return;
      }

      // Validate that reseller selling price must be strictly greater than wholesale buying price
      if (numSelling <= wholesalePrice) {
        setPriceErrorMsg(`বিক্রয় মূল্য পাইকারি মূল্যের (৳${toBengaliNumber(wholesalePrice)}) চেয়ে বেশি হতে হবে।`);
        setTimeout(() => setPriceErrorMsg(''), 5000);
        return;
      }

      finalSellingPrice = numSelling;
    }

    setPriceErrorMsg('');

    const finalQty = Math.max(1, Number(quantity) || 1);

    try {
      const existing = JSON.parse(localStorage.getItem('dropship_user_cart') || '[]');
      const normalizedSize = selectedSize || catalogProductForOrder.sizes?.[0] || '';
      const normalizedColor = selectedColor || catalogProductForOrder.colors?.[0] || '';
      const itemIndex = existing.findIndex(
        (item: any) =>
          item.product_id === catalogProductForOrder.id &&
          (item.size || '') === normalizedSize &&
          (item.color || '') === normalizedColor
      );
      
      const storedWholesale = isResellerOrAdmin ? catalogProductForOrder.reseller_price : finalSellingPrice;
      if (itemIndex > -1) {
        existing[itemIndex].quantity += finalQty;
        existing[itemIndex].customer_price = finalSellingPrice;
        existing[itemIndex].code = catalogProductForOrder.code || existing[itemIndex].code || '';
        existing[itemIndex].color = normalizedColor || existing[itemIndex].color || '';
      } else {
        existing.push({
          id: 'cart-' + Date.now(),
          product_id: catalogProductForOrder.id,
          code: catalogProductForOrder.code || '',
          name: catalogProductForOrder.name,
          image: activeImage || catalogProductForOrder.image_url,
          wholesale_price: storedWholesale,
          customer_price: finalSellingPrice,
          quantity: finalQty,
          size: normalizedSize,
          color: normalizedColor
        });
      }
      localStorage.setItem('dropship_user_cart', JSON.stringify(existing));
      window.dispatchEvent(new Event('bexo_cart_updated'));
      emitAddedToCartToast({
        name: catalogProductForOrder.name,
        price: finalSellingPrice,
        quantity: finalQty,
      });
      
      // Navigate directly to cart list page
      navigate('/dashboard/cart');
    } catch (e) {
      console.error(e);
      navigate('/dashboard/cart');
    }
  };

  const handleCopyDescription = () => {
    if (!product) return;
    const copyWholesale = Number(product.reseller_price) || 0;
    const copyOutside = Number(deliverySettings.outside_dhaka_charge) || 130;
    const copyMinSafe = copyWholesale > 0 ? copyWholesale + copyOutside + 50 : 0;
    const copySuggested = Math.max(Number(product.regular_price) || 0, copyMinSafe);
    const displayPrice = sellingPrice !== '' && Number(sellingPrice) > 0 
      ? sellingPrice 
      : copySuggested;
    const copyColors = (Array.isArray((product as any).colors)
      ? (product as any).colors
      : typeof (product as any).colors === 'string' && (product as any).colors.trim()
      ? (product as any).colors.split(',').map((c: string) => c.trim())
      : []
    )
      .map((c: any) => String(c || '').trim())
      .filter((c: string) => Boolean(c) && c.toLowerCase() !== 'default');
    const copySizes = Array.isArray((product as any).sizes)
      ? (product as any).sizes
      : typeof (product as any).sizes === 'string' && (product as any).sizes.trim()
      ? (product as any).sizes.split(',').map((s: string) => s.trim()).filter(Boolean)
      : [];
    const variantLines = [
      copyColors.length > 0 ? `কালার: ${copyColors.join(', ')}` : '',
      copySizes.length > 0 ? `সাইজ: ${copySizes.join(', ')}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const { cleanDescription } = parseProductVideoDescription(product.description);
    const textToCopy = [
      sanitizeProductText(product.name),
      cleanDescription,
      variantLines,
      `মূল্য: ৳${displayPrice}\nডেলিভারি চার্জ: ঢাকা সিটি ${toBengaliNumber(deliverySettings.dhaka_city_charge ?? 70)} টাকা, ঢাকার আশেপাশে (সাব-ঢাকা) ${toBengaliNumber(deliverySettings.sub_dhaka_charge ?? 100)} টাকা, ঢাকার বাইরে ${toBengaliNumber(deliverySettings.outside_dhaka_charge ?? 130)} টাকা।\nকুরিয়ারের সামনে পণ্য চেক করুন।\nঅর্ডার করতে ইনবক্সে আপনার নাম, ঠিকানা ও মোবাইল নম্বর দিন।`
    ]
      .filter(Boolean)
      .join('\n\n');

    navigator.clipboard.writeText(textToCopy);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const wrapPageLayout = (content: React.ReactNode) => {
    if (isDashboardRoute) {
      return <DashboardLayout>{content}</DashboardLayout>;
    }
    if (inPublicLayout) {
      return (
        <div className="w-full max-w-7xl mx-auto px-3 sm:px-6 py-5 sm:py-8">
          {content}
        </div>
      );
    }
    return (
      <div className="min-h-screen flex flex-col font-sans w-full bg-[#fafaf9] dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 transition-colors duration-200">
        <Navbar />
        <main className="flex-grow w-full max-w-7xl mx-auto px-3 sm:px-6 py-5 sm:py-8 pb-24">
          {content}
        </main>
        <Footer />
      </div>
    );
  };

  if (isLoading && !product) {
    const pendingSeoMeta = buildPendingProductSeoMeta(routeParam);
    return wrapPageLayout(
      <>
        <SEO
          title={pendingSeoMeta.title}
          description={pendingSeoMeta.description}
          path={isDashboardRoute ? `/dashboard/products/${routeParam || ''}` : `/products/${routeParam || ''}`}
          noindex={isDashboardRoute}
        />
        <div className="w-full space-y-3.5 font-sans" aria-busy="true" aria-label="পণ্য লোড হচ্ছে">
          <div className="h-10 w-44 rounded-xl bg-zinc-200/70 dark:bg-zinc-800/70" />

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4 items-start w-full">
            <div className="lg:col-span-5">
              <div className="w-full aspect-square rounded-xl bg-zinc-200/75 dark:bg-zinc-800/75" />
            </div>

            <div className="lg:col-span-7 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 space-y-3.5">
              <div className="h-6 w-4/5 rounded-lg bg-zinc-200/75 dark:bg-zinc-800/75" />
              <div className="h-9 w-full rounded-lg bg-zinc-200/60 dark:bg-zinc-800/60" />
              <div className="grid grid-cols-3 gap-2">
                <div className="h-9 rounded-lg bg-zinc-200/65 dark:bg-zinc-800/65" />
                <div className="h-9 rounded-lg bg-zinc-200/65 dark:bg-zinc-800/65" />
                <div className="h-9 rounded-lg bg-zinc-200/65 dark:bg-zinc-800/65" />
              </div>
              <div className="h-10 w-40 rounded-lg bg-zinc-200/60 dark:bg-zinc-800/60" />
              <div className="h-11 w-full rounded-lg bg-zinc-200/65 dark:bg-zinc-800/65" />
              <div className="h-11 w-48 rounded-lg bg-zinc-200/75 dark:bg-zinc-800/75" />
            </div>
          </div>

          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 sm:p-5 space-y-3">
            <h1 className="text-lg sm:text-xl font-bold text-zinc-900 dark:text-zinc-100 leading-snug">
              {pendingSeoMeta.headingName}
              {pendingSeoMeta.shortId ? ` (#${pendingSeoMeta.shortId})` : ''} – হোলসেল ও ড্রপশিপিং পণ্য
            </h1>
            <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
              {pendingSeoMeta.description} BexoBD Dropshipping Bangladesh-এর মাধ্যমে কোনো অগ্রিম স্টক ছাড়াই এই পণ্যটি আপনার অনলাইন শপ বা ফেসবুক পেজ থেকে সারা দেশের ৬৪ জেলায় ক্যাশ অন ডেলিভারিতে (COD) অর্ডার ও বিক্রি করতে পারবেন।
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 text-xs sm:text-sm text-zinc-600 dark:text-zinc-300">
              <div className="p-3 rounded-lg bg-[#fafaf9] dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-1">
                <h2 className="font-semibold text-zinc-900 dark:text-zinc-100">ডেলিভারি সময় ও চার্জ</h2>
                <p className="leading-relaxed">
                  ঢাকা সিটিতে {toBengaliNumber(deliverySettings.dhaka_city_charge ?? 70)} টাকা (২৪-৪৮ ঘণ্টা), সাব-ঢাকা {toBengaliNumber(deliverySettings.sub_dhaka_charge ?? 100)} টাকা এবং ঢাকার বাইরে {toBengaliNumber(deliverySettings.outside_dhaka_charge ?? 130)} টাকা ডেলিভারি চার্জ (৪৮-৭২ ঘণ্টা)। প্রতিদিন বিকেল ৩টার মধ্যে কনফার্ম হওয়া অর্ডার একই দিনে কুরিয়ারে বুকিং দেওয়া হয়।
                </p>
              </div>
              <div className="p-3 rounded-lg bg-[#fafaf9] dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-1">
                <h2 className="font-semibold text-zinc-900 dark:text-zinc-100">কোয়ালিটি চেক ও জিরো রিটার্ন সুবিধা</h2>
                <p className="leading-relaxed">
                  ঝিকরগাছা, যশোর কেন্দ্রীয় ওয়্যারহাউস থেকে প্রতিটি পার্সেল আপনার শপের নিজস্ব ইনভয়েসসহ পাঠানো হয়। কাস্টমার কুরিয়ারের সামনে পণ্য চেক করে রিসিভ না করলে আলাদা রিটার্ন চার্জ নেওয়া হয় না।
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-4 pt-1 text-xs sm:text-sm font-semibold">
              <Link to={isDashboardRoute ? '/dashboard/products' : '/products'} className="text-[#c2410c] dark:text-orange-400 hover:underline">
                সকল হোলসেল পণ্য দেখুন
              </Link>
              <Link to="/faq" className="text-zinc-700 dark:text-zinc-300 hover:underline">
                ডেলিভারি ও রিসেলিং FAQ
              </Link>
              <Link to="/contact" className="text-zinc-700 dark:text-zinc-300 hover:underline">
                সাপোর্ট ও যোগাযোগ
              </Link>
            </div>
          </div>
        </div>
      </>
    );
  }

  if (errorMsg || !product) {
    return wrapPageLayout(
      <>
        <SEO
          title="পণ্য পাওয়া যায়নি | BexoBD Dropshipping"
          description="দুঃখিত, খোঁজা হোলসেল পণ্যটি BexoBD Dropshipping ক্যাটালগে পাওয়া যায়নি। অন্য পণ্যসমূহ দেখতে ক্যাটালগ ভিজিট করুন।"
          path={isDashboardRoute ? `/dashboard/products/${routeParam || ''}` : `/products/${routeParam || ''}`}
          noindex
        />
        <div className="max-w-3xl mx-auto text-center py-16 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl mt-10">
          <AlertCircle className="w-12 h-12 text-rose-600 dark:text-rose-400 mx-auto mb-4" strokeWidth={1.5} />
          <h1 className="text-lg font-bold text-zinc-900 dark:text-zinc-100 mb-2">প্রোডাক্ট পাওয়া যায়নি</h1>
          <p className="text-zinc-500 dark:text-zinc-400 text-sm mb-6">{errorMsg}</p>
          <Link 
            to={isDashboardRoute ? '/dashboard/products' : '/products'} 
            className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] font-semibold text-xs transition-colors"
          >
            <ArrowLeft className="w-4 h-4" strokeWidth={1.5} /> সকল প্রোডাক্টে ফিরে যান
          </Link>
        </div>
      </>
    );
  }

  const availableSizes: string[] = Array.isArray((product as any).sizes)
    ? (product as any).sizes
    : typeof (product as any).sizes === 'string' && (product as any).sizes.trim()
    ? (product as any).sizes.split(',').map((s: string) => s.trim()).filter(Boolean)
    : [];

  const availableColors: string[] = (Array.isArray((product as any).colors)
    ? (product as any).colors
    : typeof (product as any).colors === 'string' && (product as any).colors.trim()
    ? (product as any).colors.split(',').map((c: string) => c.trim())
    : []
  )
    .map((c: any) => String(c || '').trim())
    .filter((c: string) => Boolean(c) && c.toLowerCase() !== 'default');

  const productSku = (product as any).code || '';

  const activeOrigin = resolveActiveSiteOrigin();
  const productOgImg = resolveSeoProductImageUrl(rawMainUrl, product.id, 'og', 0, activeOrigin);
  const seoGalleryUrls = [
    resolveSeoProductImageUrl(rawMainUrl, product.id, 'gallery', 0, activeOrigin),
    ...rawGalleryList.map((g: string, idx: number) =>
      resolveSeoProductImageUrl(g, product.id, 'gallery', idx + 1, activeOrigin)
    ),
  ].filter((val, idx, arr) => Boolean(val) && arr.indexOf(val) === idx);
  const showInstantThumb = Boolean(canViewResellerData && instantThumbImg && instantThumbImg !== mainDisplayImg);
  const heroReady = !mainDisplayImg || mainHeroLoaded || (showInstantThumb && instantThumbLoaded);

  const customerSellingPrice = Number(product.regular_price) > 0 ? Number(product.regular_price) : 0;
  const seoOfferPrice = showResellerControls
    ? (typeof product.reseller_price === 'number' && product.reseller_price > 0 ? product.reseller_price : customerSellingPrice)
    : 0;

  const pageSeoTitle = clampProductTitle(product.name, {
    code: (product as any).rawCode ?? (product as any).code,
    id: product.id,
  });
  const pageMetaDesc = formatCleanProductMetaDescription(
    product.name,
    product.description,
    showResellerControls ? product.reseller_price : undefined,
    155,
    {
      code: (product as any).rawCode ?? (product as any).code,
      id: product.id,
    }
  );

  const productSlugPath = buildProductSlug(product);
  const productPath = buildProductPath(product, isDashboardRoute);
  const pageCanonicalUrl = buildCanonicalUrl(`/products/${productSlugPath}`);

  const publicCode = ((product as any).code || '').replace(/^(?:sku\s*:\s*|#)+/i, '').trim();
  const publicShortId = shortIdFromUuid(product.id);

  const productSchemaJson: Record<string, unknown> = {
    '@context': 'https://schema.org/',
    '@type': 'Product',
    name: product.name,
    image: seoGalleryUrls.length > 0 ? seoGalleryUrls : [productOgImg],
    description: pageMetaDesc,
    ...(isDashboardRoute
      ? { sku: (product as any).code || product.id }
      : publicCode
      ? { sku: publicCode, productID: publicShortId }
      : publicShortId
      ? { productID: publicShortId }
      : {}),
    ...(availableColors.length > 0 ? { color: availableColors.join(', ') } : {}),
    brand: {
      '@type': 'Brand',
      name: 'BexoBD',
    },
    ...(isDashboardRoute && seoOfferPrice > 0
      ? {
          offers: {
            '@type': 'Offer',
            url: pageCanonicalUrl,
            priceCurrency: 'BDT',
            price: seoOfferPrice,
            itemCondition: 'https://schema.org/NewCondition',
            availability:
              product.stock_status === 'out_of_stock'
                ? 'https://schema.org/OutOfStock'
                : 'https://schema.org/InStock',
            seller: {
              '@type': 'Organization',
              name: 'BexoBD Dropshipping',
            },
          },
        }
      : {}),
  };

  const breadcrumbSchemaJson: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: 'হোম',
        item: buildCanonicalUrl('/'),
      },
      {
        '@type': 'ListItem',
        position: 2,
        name: 'পণ্যসমূহ',
        item: buildCanonicalUrl('/products'),
      },
      {
        '@type': 'ListItem',
        position: 3,
        name: product.name,
        item: pageCanonicalUrl,
      },
    ],
  };

  return wrapPageLayout(
    <>
      <SEO
        title={pageSeoTitle}
        description={pageMetaDesc}
        path={productPath}
        image={productOgImg}
        type="product"
        noindex={isDashboardRoute}
        schema={isDashboardRoute ? undefined : [productSchemaJson, breadcrumbSchemaJson]}
      />

      <div
        ref={productTopRef}
        className="w-full space-y-3 sm:space-y-3.5 font-sans text-zinc-900 dark:text-zinc-200 bg-transparent border-0 p-0"
      >
        {favToastMsg && (
          <div className="fixed bottom-20 lg:bottom-6 right-4 lg:right-6 z-50 bg-zinc-900 text-white px-4 py-3 rounded-xl shadow-lg border border-zinc-700 flex items-center gap-2 text-xs sm:text-sm font-semibold">
            <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0" strokeWidth={1.5} />
            <span>{favToastMsg}</span>
          </div>
        )}

        {priceErrorMsg && (
          <div className="fixed bottom-20 lg:bottom-6 right-4 lg:right-6 z-50 bg-rose-600 text-white px-4 py-3 rounded-xl shadow-lg border border-rose-700 flex items-center gap-2.5 text-xs sm:text-sm font-semibold">
            <AlertCircle className="w-4 h-4 text-white shrink-0" strokeWidth={1.5} />
            <span>{priceErrorMsg}</span>
          </div>
        )}
        
        {/* Top Product Section: Side-by-Side Left Photo & Right Info */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4 items-start w-full">
          
          {/* Left Photo & Actions: Sits directly on page background without white box/layer */}
          <div className="lg:col-span-5 bg-transparent border-0 p-0 shadow-none flex flex-col gap-2.5">
            {/* Image Box (Reserves square shimmer while loading; renders cached preview instantly on click) */}
            <div
              className={`w-full rounded-xl overflow-hidden border-0 relative ${
                !heroReady
                  ? 'aspect-square bg-zinc-200/80 dark:bg-zinc-800/80'
                  : 'bg-transparent'
              }`}
              onContextMenu={!canViewResellerData ? (e) => e.preventDefault() : undefined}
            >
              {showInstantThumb && !mainHeroLoaded && (
                <img
                  ref={instantHeroImgRef}
                  src={instantThumbImg}
                  alt={product.name}
                  decoding="async"
                  fetchPriority="high"
                  draggable={canViewResellerData}
                  referrerPolicy="no-referrer"
                  onLoad={() => setInstantThumbLoaded(true)}
                  className={
                    instantThumbLoaded
                      ? 'w-full h-auto block rounded-xl'
                      : 'absolute inset-0 w-full h-full object-cover opacity-0 pointer-events-none'
                  }
                />
              )}
              {mainDisplayImg && (
                <img
                  ref={mainHeroImgRef}
                  src={mainDisplayImg}
                  alt={product.name}
                  decoding="async"
                  fetchPriority="high"
                  draggable={canViewResellerData}
                  referrerPolicy="no-referrer"
                  onLoad={() => setMainHeroLoaded(true)}
                  onError={(e) => {
                    handleHdImageError(e);
                    const cur = e.currentTarget.currentSrc || e.currentTarget.src || '';
                    if (cur.startsWith('data:image/svg+xml') || e.currentTarget.dataset.fallbackDone === '1') {
                      setMainHeroLoaded(true);
                    }
                  }}
                  className={`rounded-xl transition-opacity duration-200 ${
                    mainHeroLoaded
                      ? `w-full h-auto block opacity-100 ${
                          canViewResellerData ? '' : 'blur-[1.5px] scale-[1.01] select-none pointer-events-none'
                        }`
                      : 'absolute inset-0 w-full h-full object-cover opacity-0 pointer-events-none'
                  }`}
                />
              )}
              {!canViewResellerData && heroReady && mainDisplayImg && (
                <PublicProductImageOverlay size="lg" onUnlockClick={handleOpenUnlockFlow} />
              )}
            </div>

            {/* Row of Action Buttons (Unlocked Reseller/Logged-in User) */}
            {canViewResellerData && (
              <div className="grid grid-cols-2 gap-2.5">
                <GlassButton
                  type="button"
                  onClick={() => handleDownloadSpecificImage(activeImage || (product as any).image_url, product.name)}
                  aria-label="ডাউনলোড"
                  title="ডাউনলোড"
                  className="w-full min-h-[44px] py-2.5 px-3 bg-gradient-to-b from-[#1d63c4] via-[#104b98] to-[#0b3a75] hover:from-[#2270db] hover:to-[#092f61] text-white border border-[#0b3a75] shadow-[0_2px_0_rgba(11,58,117,0.7),0_4px_10px_rgba(16,75,152,0.28)] active:translate-y-[1px] rounded-[10px] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all cursor-pointer touch-manipulation"
                 size="lg" material="tinted" tint={0.5}>
                  <Download className="w-4 h-4 shrink-0 text-white" strokeWidth={2} />
                  <span className="whitespace-nowrap">ডাউনলোড</span>
                </GlassButton>

                <div
                  role="button"
                  tabIndex={0}
                  onClick={handleToggleFavorite}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleToggleFavorite();
                    }
                  }}
                  aria-pressed={isFavorite}
                  aria-label={isFavorite ? 'ফেভারিট থেকে সরান' : 'ফেভারিট তালিকায় যুক্ত করুন'}
                  className={`w-full min-h-[44px] py-2.5 px-3 border rounded-[10px] text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer touch-manipulation ${
                    isFavorite
                      ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-500 text-rose-600 dark:text-rose-400'
                      : 'bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:border-zinc-300'
                  }`}
                >
                  <FavoriteHeartCheckbox
                    checked={isFavorite}
                    size="xs"
                    onToggle={handleToggleFavorite}
                  />
                  <span className="truncate">{isFavorite ? 'ফেভারিট করা হয়েছে' : 'ফেভারিট'}</span>
                </div>
              </div>
            )}
          </div>

          {/* Right Card: Product Info & Reseller Pricing Controls */}
          <div className="lg:col-span-7 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 sm:p-4 flex flex-col gap-3">
            <div className="space-y-2.5">
              {/* Main Product Title H1 Heading */}
              <h1 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-white leading-snug">
                {sanitizeProductText(product.name)}
              </h1>

              {/* Row 1: Verified Product Top Badge (strictly dynamically from DB is_verified) */}
              <div className={`rounded-[10px] py-2 px-3 text-center flex items-center justify-center gap-1.5 border ${
                (product as any).is_verified
                  ? 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800/60 text-[#059669] dark:text-emerald-400'
                  : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-300'
              }`}>
                {(product as any).is_verified ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-[#059669] dark:text-emerald-400 shrink-0" strokeWidth={1.5} />
                    <span className="font-semibold text-xs sm:text-sm">ভেরিফাইড প্রোডাক্ট</span>
                  </>
                ) : (
                  <>
                    <ShoppingBag className="w-4 h-4 text-[#104b98] dark:text-sky-400 shrink-0" strokeWidth={1.5} />
                    <span className="font-semibold text-xs sm:text-sm">রেগুলার প্রোডাক্ট</span>
                  </>
                )}
              </div>

              {/* Row 2: 3-column stats bar */}
              <div className="grid grid-cols-3 gap-2">
                {/* Reseller sees wholesale price on dashboard; public route keeps price blurred */}
                {showResellerControls ? (
                  <div className="bg-zinc-50 dark:bg-zinc-900 rounded-[10px] py-2 px-2 text-center text-xs sm:text-[13px] font-semibold text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-800 tabular-nums">
                    প্রাইস:{' '}
                    {Number(product.reseller_price) > 0 ? (
                      <span className="text-[#c2410c] dark:text-orange-400 font-bold">
                        ৳{toBengaliNumber(product.reseller_price)}
                      </span>
                    ) : (
                      <span className="text-zinc-400 dark:text-zinc-500 font-semibold">—</span>
                    )}
                  </div>
                ) : (
                  <div
                    className="bg-zinc-50 dark:bg-zinc-900 rounded-[10px] py-1.5 px-2 text-center text-xs sm:text-[13px] font-semibold text-zinc-800 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center gap-1.5 flex-wrap"
                    title="দাম দেখতে রিসেলার অ্যাকাউন্টে লগইন করুন"
                  >
                    <span>মূল্য:</span>
                    <LockedPriceTag size="detail" onClick={handleOpenUnlockFlow} />
                  </div>
                )}

                {/* Stock Status */}
                <div className="bg-zinc-50 dark:bg-zinc-900 rounded-[10px] py-2 px-2 text-center text-xs sm:text-[13px] font-semibold text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-800">
                  স্টক:{' '}
                  <span className={`font-bold ${product.stock_status === 'out_of_stock' ? 'text-rose-600 dark:text-rose-400' : 'text-[#059669] dark:text-emerald-400'}`}>
                    {product.stock_status === 'out_of_stock' ? 'নেই' : 'আছে'}
                  </span>
                </div>

                {/* Star Rating & Real Review Count (never fake 5 stars with 0 reviews) */}
                {(() => {
                  const reviewCount = Math.max(
                    0,
                    Number((product as any).reviews_count ?? (product as any).rating_count ?? 0) || 0
                  );
                  const rawRating = Number((product as any).rating);
                  const hasRealReviews = reviewCount > 0 && !Number.isNaN(rawRating) && rawRating > 0;
                  if (!hasRealReviews) {
                    return (
                      <div
                        className="bg-zinc-50 dark:bg-zinc-900 rounded-[10px] py-2 px-2 text-center flex items-center justify-center text-[11px] sm:text-xs font-semibold text-zinc-500 dark:text-zinc-400 border border-zinc-200 dark:border-zinc-800 tabular-nums"
                        title="এখনো কোনো ভেরিফাইড রিভিউ নেই"
                      >
                        ০টি রিভিউ
                      </div>
                    );
                  }
                  const ratingVal = Math.min(5, Math.max(1, Math.round(rawRating)));
                  return (
                    <div
                      className="bg-zinc-50 dark:bg-zinc-900 rounded-[10px] py-2 px-2 text-center flex items-center justify-center gap-1 text-xs sm:text-[13px] font-bold border border-zinc-200 dark:border-zinc-800 tabular-nums"
                      title={`${toBengaliNumber(ratingVal)} স্টার (${toBengaliNumber(reviewCount)}টি রিভিউ)`}
                      aria-label={`${ratingVal} out of 5 stars (${reviewCount} reviews)`}
                    >
                      {[1, 2, 3, 4, 5].map((star) => (
                        <span key={star} className={star <= ratingVal ? 'text-amber-500' : 'text-zinc-300 dark:text-zinc-700'}>
                          {star <= ratingVal ? '★' : '☆'}
                        </span>
                      ))}
                      <span className="text-[11px] text-zinc-500 dark:text-zinc-400 ml-0.5">
                        ({toBengaliNumber(reviewCount)})
                      </span>
                    </div>
                  );
                })()}
              </div>

              <div className="border-b border-zinc-200 dark:border-zinc-800" />

              {/* Row 3: Suggested Retail Price (always ensures wholesale + delivery coverage) */}
              {showResellerControls && (() => {
                const wholesaleVal = Number(product.reseller_price) || 0;
                const outsideDel = Number(deliverySettings.outside_dhaka_charge) || 130;
                const dbRegular = Number(product.regular_price) || 0;
                const minProfitableMax = wholesaleVal > 0 ? wholesaleVal + outsideDel + 50 : 0;
                const wasAdjustedForMargin = wholesaleVal > 0 && (dbRegular - wholesaleVal - outsideDel) <= 0;
                const safeSuggestedMax = wholesaleVal > 0 ? Math.max(dbRegular, minProfitableMax) : dbRegular;

                return (
                  <div className="space-y-1 text-xs sm:text-sm text-zinc-700 dark:text-zinc-200 font-medium tabular-nums">
                    <div>
                      প্রোডাক্টটির সাজেস্টেড বিক্রয় মূল্য সর্বোচ্চ{' '}
                      <span className="text-[#c2410c] dark:text-orange-400 font-bold">{toBengaliNumber(safeSuggestedMax)}</span> টাকা।
                    </div>
                    {wasAdjustedForMargin && (
                      <p className="text-[11px] text-amber-700 dark:text-amber-400 font-semibold">
                        সতর্কতা: ন্যূনতম ৳{toBengaliNumber(wholesaleVal + outsideDel)} টাকার বেশি মূল্যে বিক্রি না করলে ডেলিভারি চার্জ বাদে লাভ থাকবে না।
                      </p>
                    )}
                  </div>
                );
              })()}

              {/* Row 4: SKU (Unlocked User) */}
              {canViewResellerData && productSku && (
                <div className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 px-2.5 py-1 rounded-md">
                  <span className="text-zinc-500 dark:text-zinc-400 font-semibold">SKU:</span>
                  <span className="font-mono tracking-tight tabular-nums">{productSku}</span>
                </div>
              )}

              <div className="border-b border-zinc-200 dark:border-zinc-800" />

              {/* Row 5: Size Selection */}
              {availableSizes.length > 0 && (
                <>
                  <div className="flex items-start sm:items-center gap-4 sm:gap-6 py-0.5">
                    <span className="text-xs sm:text-sm font-semibold text-zinc-700 dark:text-zinc-200 w-20 shrink-0 pt-0.5 sm:pt-0">
                      সাইজ:
                    </span>
                    <div className="flex items-center gap-x-4 gap-y-2 flex-wrap">
                      {availableSizes.map((size: string) => {
                        const isSelected = selectedSize === size;
                        return (
                          <GlassButton
                            key={size}
                            type="button"
                            onClick={() => setSelectedSize(size)}
                            className="flex items-center gap-2 cursor-pointer select-none group text-left"
                           tint={0.5}>
                            <div 
                              className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-colors ${
                                isSelected 
                                  ? 'border-[#c2410c] bg-white dark:bg-zinc-900' 
                                  : 'border-zinc-300 dark:border-zinc-600 group-hover:border-[#c2410c]'
                              }`}
                            >
                              {isSelected && (
                                <div className="w-2.5 h-2.5 rounded-full bg-[#c2410c]" />
                              )}
                            </div>
                            <span className={`text-xs sm:text-sm transition-colors ${isSelected ? 'font-bold text-zinc-900 dark:text-white' : 'font-medium text-zinc-500 dark:text-zinc-300'}`}>
                              {size}
                            </span>
                          </GlassButton>
                        );
                      })}
                    </div>
                  </div>

                  <div className="border-b border-zinc-200 dark:border-zinc-800" />
                </>
              )}

              {/* Row 5b: Color Selection */}
              {availableColors.length > 0 && (
                <>
                  <div className="flex items-start sm:items-center gap-4 sm:gap-6 py-0.5">
                    <span className="text-xs sm:text-sm font-semibold text-zinc-700 dark:text-zinc-200 w-20 shrink-0 pt-0.5 sm:pt-0">
                      কালার:
                    </span>
                    <div className="flex items-center gap-x-4 gap-y-2 flex-wrap">
                      {availableColors.map((color: string) => {
                        const isSelected = selectedColor === color;
                        return (
                          <GlassButton
                            key={color}
                            type="button"
                            onClick={() => setSelectedColor(color)}
                            className="flex items-center gap-2 cursor-pointer select-none group text-left"
                           tint={0.5}>
                            <div
                              className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-colors shrink-0 ${
                                isSelected
                                  ? 'border-[#c2410c] bg-white dark:bg-zinc-900'
                                  : 'border-zinc-300 dark:border-zinc-600 group-hover:border-[#c2410c]'
                              }`}
                            >
                              {isSelected && (
                                <div className="w-2.5 h-2.5 rounded-full bg-[#c2410c]" />
                              )}
                            </div>
                            <span className={`text-xs sm:text-sm transition-colors ${isSelected ? 'font-bold text-zinc-900 dark:text-white' : 'font-medium text-zinc-500 dark:text-zinc-300'}`}>
                              {color}
                            </span>
                          </GlassButton>
                        );
                      })}
                    </div>
                  </div>

                  <div className="border-b border-zinc-200 dark:border-zinc-800" />
                </>
              )}

              {/* Row 6: Quantity/Pieces Input with +/- Stepper Controls */}
              <div className="flex items-center gap-4 sm:gap-6 py-0.5">
                <span className="text-xs sm:text-sm font-semibold text-zinc-700 dark:text-zinc-200 w-20 shrink-0">
                  পরিমান/{(product as any).unit || 'পিস'}
                </span>
                <div className="w-36 flex items-center border border-zinc-200 dark:border-zinc-700 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 overflow-hidden">
                  <GlassButton
                    type="button"
                    onClick={() => setQuantity(Math.max(1, quantity - 1))}
                    className="w-11 h-11 flex items-center justify-center bg-zinc-100 dark:bg-zinc-800 hover:bg-[#c2410c] hover:text-white text-zinc-800 dark:text-zinc-200 font-bold text-base transition-colors select-none cursor-pointer border-r border-zinc-200 dark:border-zinc-700 shrink-0"
                    aria-label="Decrease quantity"
                   size="lg" material="tinted" tint={0.5}>
                    -
                  </GlassButton>
                  <input
                    type="number"
                    min="1"
                    aria-label="পরিমাণ"
                    value={quantity}
                    onChange={(e) => setQuantity(Math.max(1, parseInt(e.target.value) || 1))}
                    className="w-full min-h-[44px] bg-transparent px-2 py-1.5 text-xs sm:text-sm text-center font-bold tabular-nums text-zinc-900 dark:text-white focus:outline-hidden"
                  />
                  <GlassButton
                    type="button"
                    onClick={() => setQuantity(quantity + 1)}
                    className="w-11 h-11 flex items-center justify-center bg-zinc-100 dark:bg-zinc-800 hover:bg-[#c2410c] hover:text-white text-zinc-800 dark:text-zinc-200 font-bold text-base transition-colors select-none cursor-pointer border-l border-zinc-200 dark:border-zinc-700 shrink-0"
                    aria-label="Increase quantity"
                   size="lg" material="tinted" tint={0.5}>
                    +
                  </GlassButton>
                </div>
              </div>

              <div className="border-b border-zinc-200 dark:border-zinc-800" />

              {/* Row 7: Reseller Selling Price Input + Live Profit Preview */}
              {showResellerControls ? (() => {
                const wholesaleVal = Number(product.reseller_price) || 0;
                const qtyVal = Math.max(1, Number(quantity) || 1);
                const dhakaCh = Number.isFinite(Number(deliverySettings.dhaka_city_charge)) ? Number(deliverySettings.dhaka_city_charge) : 70;
                const subDhakaCh = Number.isFinite(Number(deliverySettings.sub_dhaka_charge)) ? Number(deliverySettings.sub_dhaka_charge) : 100;
                const outsideCh = Number.isFinite(Number(deliverySettings.outside_dhaka_charge)) ? Number(deliverySettings.outside_dhaka_charge) : 130;
                const numSelling = Number(sellingPrice) || 0;
                const hasTypedSelling = sellingPrice !== '' && numSelling > 0;
                const isPriceTooLow = hasTypedSelling && numSelling <= wholesaleVal;

                const grossMargin = (numSelling - wholesaleVal) * qtyVal;
                const netDhaka = grossMargin - dhakaCh;
                const netSubDhaka = grossMargin - subDhakaCh;
                const netOutside = grossMargin - outsideCh;
                const hasZeroOrLossNet = hasTypedSelling && (netOutside <= 0 || netDhaka <= 0);

                return (
                  <div className="py-0.5 space-y-2">
                    <div className="flex items-center gap-4 sm:gap-6 flex-wrap sm:flex-nowrap">
                      <span className="text-xs sm:text-sm font-semibold text-zinc-700 dark:text-zinc-200 w-20 shrink-0">
                        বিক্রয়-মূল্য
                      </span>
                      <div className="relative w-36">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500 dark:text-zinc-400 text-xs sm:text-sm font-bold select-none">
                          ৳
                        </span>
                        <input
                          type="number"
                          min={wholesaleVal + 1}
                          aria-label="বিক্রয়-মূল্য"
                          value={sellingPrice}
                          onFocus={(e) => {
                            if (e.target.value === '0') {
                              setSellingPrice('');
                            }
                          }}
                          onBlur={(e) => {
                            if (e.target.value === '' || isNaN(Number(e.target.value))) {
                              setSellingPrice('0');
                              writeSavedSellingPrice(product.id, '0');
                            } else {
                              writeSavedSellingPrice(product.id, e.target.value);
                            }
                          }}
                          onChange={(e) => {
                            const nextVal = e.target.value;
                            setSellingPrice(nextVal);
                            writeSavedSellingPrice(product.id, nextVal);
                            if (priceErrorMsg) setPriceErrorMsg('');
                          }}
                          placeholder="0"
                          className={`w-full border rounded-[10px] pl-7 pr-3 py-1.5 text-xs sm:text-sm text-center font-bold tabular-nums transition-colors focus:outline-hidden bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-white ${
                            isPriceTooLow || hasZeroOrLossNet
                              ? 'border-rose-500 focus:border-rose-500 focus:ring-2 focus:ring-rose-500/20'
                              : 'border-zinc-200 dark:border-zinc-700 focus:border-[#c2410c] focus:ring-2 focus:ring-[#c2410c]/20'
                          }`}
                        />
                      </div>
                    </div>

                    {isPriceTooLow && (
                      <p className="text-[11px] sm:text-xs font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                        বিক্রয় মূল্য পাইকারি মূল্যের (৳{toBengaliNumber(wholesaleVal)}) চেয়ে বেশি হতে হবে।
                      </p>
                    )}

                    {hasTypedSelling && !isPriceTooLow && (
                      <div className={`rounded-[10px] border px-3 py-2 text-[11px] sm:text-xs space-y-1 tabular-nums ${
                        hasZeroOrLossNet
                          ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/60 text-rose-800 dark:text-rose-200'
                          : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200'
                      }`}>
                        <div className="font-bold flex items-center justify-between gap-2 flex-wrap">
                          <span>সম্ভাব্য নিট লাভ (বিক্রয় − পাইকারি − ডেলিভারি):</span>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5 text-[11px] font-bold">
                          <div className={netDhaka > 0 ? 'text-[#059669] dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                            ঢাকা: ৳{toBengaliNumber(netDhaka)}
                          </div>
                          <div className={netSubDhaka > 0 ? 'text-[#059669] dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                            সাব-ঢাকা: ৳{toBengaliNumber(netSubDhaka)}
                          </div>
                          <div className={netOutside > 0 ? 'text-[#059669] dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                            ঢাকার বাইরে: ৳{toBengaliNumber(netOutside)}
                          </div>
                        </div>
                        {netOutside <= 0 && (
                          <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400">
                            সতর্কতা: এই বিক্রয় মূল্যে ডেলিভারি চার্জ বাদ দিলে লাভ থাকছে না। অন্তত ৳{toBengaliNumber(Math.ceil((wholesaleVal * qtyVal + outsideCh + 1) / qtyVal))} বা তার বেশি নির্ধারণ করুন।
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })() : (
                <div
                  className="flex items-center justify-between rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-3 py-2 text-xs sm:text-sm"
                  title="দাম দেখতে রিসেলার অ্যাকাউন্টে লগইন করুন"
                >
                  <span className="font-semibold text-zinc-800 dark:text-zinc-200 tabular-nums">
                    মোট মূল্য ({toBengaliNumber(quantity)} {(product as any).unit || 'পিস'}):
                  </span>
                  <LockedPriceTag size="detail-row" onClick={handleOpenUnlockFlow} />
                </div>
              )}

              {/* Row 8: Reseller Helper Notice & Reseller Delivery Policy */}
              {showResellerControls && (
                <>
                  <div className="text-xs sm:text-[13px] text-rose-600 dark:text-rose-400 font-medium leading-snug">
                    বিক্রয় মূল্যের জায়গায় শুধু প্রোডাক্ট এর প্রাইজ লিখুন, কুরিয়ার চার্জের অপশন পরবর্তী পেইজে পাবেন।
                  </div>

                  <div className="rounded-[10px] bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-800/50 px-3 py-2.5 text-[11px] sm:text-xs text-zinc-700 dark:text-zinc-200 space-y-1 tabular-nums">
                    <p className="font-bold text-[#059669] dark:text-emerald-400">
                      কুরিয়ারের সামনে পণ্য চেক করুন।
                    </p>
                    <p className="leading-relaxed">
                      ডেলিভারি চার্জ ও সময়: ঢাকা সিটি ৳{toBengaliNumber(deliverySettings.dhaka_city_charge ?? 70)} (২৪-৪৮ ঘণ্টা), ঢাকার আশেপাশে (সাব-ঢাকা) ৳{toBengaliNumber(deliverySettings.sub_dhaka_charge ?? 100)}, ঢাকার বাইরে ৳{toBengaliNumber(deliverySettings.outside_dhaka_charge ?? 130)} (৪৮-৭২ ঘণ্টা)। দুপুর ৩:০০ টার আগে অর্ডার করলে একই দিনে কুরিয়ার ডিসপ্যাচ এবং প্রথম ২টি অর্ডারে অগ্রিম ডেলিভারি চার্জ প্রযোজ্য। পছন্দ না হলে বা সমস্যা থাকলে আলাদা কোনো রিটার্ন চার্জ নেই।
                    </p>
                  </div>
                </>
              )}
            </div>

            {/* Row 9: Order / Buy CTA Button & Public Reseller Unlock Notice */}
            <div className="pt-1 space-y-2.5">
              {showResellerControls && priceErrorMsg && (
                <div className="mb-2.5 p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-[10px] text-xs sm:text-sm font-semibold text-rose-600 dark:text-rose-400 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" strokeWidth={1.5} />
                  <span>{priceErrorMsg}</span>
                </div>
              )}

              {!canViewResellerData && (
                <div className="rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-3.5 py-2.5 text-xs text-zinc-800 dark:text-zinc-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-medium">
                    <Lock className="w-4 h-4 text-[#c2410c] shrink-0" strokeWidth={1.5} />
                    <span>
                      আসল দাম দেখতে ও ওয়াটারমার্কমুক্ত এইচডি ছবি ডাউনলোড করতে রিসেলার অ্যাকাউন্টে লগইন করুন।
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Link
                      to={buildAuthPathWithUnlockRedirect('/login', buildProductPath(product, true), true)}
                      onClick={() => savePendingUnlockRedirect(buildProductPath(product, true))}
                      className="px-3 py-1.5 rounded-[10px] bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 font-semibold text-[11px] hover:border-zinc-300 transition-colors"
                    >
                      লগইন
                    </Link>
                    <Link
                      to={buildAuthPathWithUnlockRedirect('/register', buildProductPath(product, true), true)}
                      onClick={() => savePendingUnlockRedirect(buildProductPath(product, true))}
                      className="px-3 py-1.5 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold text-[11px] transition-colors"
                    >
                      রেজিস্ট্রেশন
                    </Link>
                  </div>
                </div>
              )}

              <GlassButton
                type="button"
                onClick={handleAddToOrderList}
                className="w-full sm:w-auto py-2.5 px-7 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] font-semibold text-sm sm:text-base inline-flex items-center justify-center gap-2.5 cursor-pointer transition-colors"
               material="tinted" tint={0.5}>
                <ShoppingBag className="w-5 h-5 shrink-0" strokeWidth={1.5} />
                <span>
                  {showResellerControls
                    ? 'অর্ডার তালিকায় অ্যাড করুন'
                    : 'অর্ডার করতে লগইন করুন'}
                </span>
              </GlassButton>
            </div>
          </div>

        </div>

        {/* Middle Section: Product Description (পণ্যের বিবরণ) Card */}
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 sm:p-4">
          <h2 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100 mb-2">
            পণ্যের বিবরণ
          </h2>
          <div className="border-b border-zinc-200 dark:border-zinc-800 mb-2.5" />

          {(() => {
            const { cleanDescription, videoUrl } = parseProductVideoDescription(product.description);
            const catLabel = (product as any).categoryName || (product as any).main_category_name || '';
            const subcatLabel = (product as any).subcategoryName || (product as any).subcategory_name || '';
            const structuredFallback = [
              `পণ্যের নাম: ${sanitizeProductText(product.name)}`,
              catLabel ? `ক্যাটাগরি: ${catLabel}${subcatLabel ? ` > ${subcatLabel}` : ''}` : '',
              availableColors.length > 0 ? `উপলব্ধ কালার: ${availableColors.join(', ')}` : '',
              availableSizes.length > 0 ? `উপলব্ধ সাইজ: ${availableSizes.join(', ')}` : '',
              `বিক্রয় ও ডেলিভারি সুবিধা: কুরিয়ারের সামনে পণ্য চেক করে নেওয়ার সুযোগ এবং ক্যাশ অন ডেলিভারি (COD) সারাদেশে উপলব্ধ।`,
            ]
              .filter(Boolean)
              .join('\n');

            return (
              <>
                <div className="text-xs sm:text-sm text-zinc-700 dark:text-zinc-200 leading-relaxed font-normal whitespace-pre-line space-y-1.5">
                  {cleanDescription || structuredFallback}
                </div>
                {videoUrl && (
                  <div className="mt-3">
                    <a
                      href={videoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 px-3.5 py-2 rounded-[10px] bg-blue-50 dark:bg-sky-950/40 border border-blue-200 dark:border-sky-800 text-[#104b98] dark:text-sky-300 text-xs font-semibold hover:bg-blue-100 dark:hover:bg-sky-900/60 transition-colors"
                    >
                      <Video className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                      <span>প্রোডাক্টের ভিডিও দেখুন</span>
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                    </a>
                  </div>
                )}
              </>
            );
          })()}

          {/* Copy Button (Unlocked Reseller/Logged-in User) */}
          {showResellerControls && (
            <div className="pt-3">
              <GlassButton
                type="button"
                onClick={handleCopyDescription}
                className={`min-h-[44px] py-2.5 px-5 rounded-[10px] text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors ${
                  copied
                    ? 'bg-[#059669] text-white border border-[#059669]'
                    : 'bg-blue-50 dark:bg-sky-950/50 hover:bg-[#104b98] hover:text-white text-[#104b98] dark:text-sky-300 border border-[#104b98]/30 hover:border-[#104b98]'
                }`}
               size="lg" material="tinted" tint={0.5}>
                {copied ? <Check className="w-4 h-4 shrink-0" strokeWidth={1.5} /> : <Copy className="w-4 h-4 shrink-0" strokeWidth={1.5} />}
                <span>{copied ? 'কপি হয়েছে' : 'বিবরণ কপি করুন'}</span>
              </GlassButton>
            </div>
          )}
        </div>

        {/* Real Product Reviews Section (strictly reflects real count; 0 if none) */}
        {(() => {
          const reviewCount = Math.max(
            0,
            Number((product as any).reviews_count ?? (product as any).rating_count ?? 0) || 0
          );
          const rawRating = Number((product as any).rating) || 0;
          const hasReviews = reviewCount > 0 && rawRating > 0;
          const roundedRating = hasReviews ? Math.min(5, Math.max(1, Math.round(rawRating))) : 0;

          return (
            <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 sm:p-4">
              <div className="flex items-center justify-between gap-2 mb-2">
                <h2 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
                  ক্রেতা ও রিসেলার রিভিউ ({toBengaliNumber(reviewCount)}টি)
                </h2>
                {hasReviews && (
                  <div className="flex items-center gap-1 text-xs sm:text-sm font-bold tabular-nums">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <span key={s} className={s <= roundedRating ? 'text-amber-500' : 'text-zinc-300 dark:text-zinc-700'}>
                        {s <= roundedRating ? '★' : '☆'}
                      </span>
                    ))}
                    <span className="text-zinc-900 dark:text-zinc-200 ml-1">
                      {toBengaliNumber(rawRating.toFixed(1))} / ৫
                    </span>
                  </div>
                )}
              </div>
              <div className="border-b border-zinc-200 dark:border-zinc-800 mb-2.5" />
              {hasReviews ? (
                <p className="text-xs sm:text-sm text-zinc-700 dark:text-zinc-300 tabular-nums">
                  মোট {toBengaliNumber(reviewCount)}টি ভেরিফাইড রিভিউর গড় রেটিং {toBengaliNumber(rawRating.toFixed(1))} (৫ এর মধ্যে)।
                </p>
              ) : (
                <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400">
                  এখনো এই পণ্যটিতে কোনো রিভিউ যুক্ত হয়নি (০টি রিভিউ)। ক্রেতা বা রিসেলারের বাস্তব রিভিউ পেলে এখানে প্রকাশিত হবে।
                </p>
              )}
            </div>
          );
        })()}

        {/* Bottom Section: Bulk Uploaded Products Grid OR Multi-Photo Gallery Cards */}
        {(() => {
          const uniqueGallery = Array.from(
            new Set(
              (Array.isArray((product as any).gallery) ? (product as any).gallery : [])
                .map((g: string) => getHdProductImageUrl(g))
                .filter(Boolean)
            )
          ) as string[];
          const showGalleryCards = batchProducts.length <= 1 && uniqueGallery.length > 1;
          if (batchProducts.length === 0 && !showGalleryCards) return null;

          if (showGalleryCards) {
            return (
              <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800">
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 sm:gap-3.5 items-start">
                  {uniqueGallery.map((imgUrl, index) => {
                    const isCurrent = getHdProductImageUrl(activeImage || (product as any).image_url) === imgUrl;
                    return (
                      <div
                        key={`${imgUrl}-${index}`}
                        className="bg-transparent border-0 p-0 shadow-none flex flex-col items-center justify-between group transition-all relative"
                      >
                        {isCurrent && (
                          <div className="absolute top-2 left-2 z-10 bg-zinc-900/90 text-white text-[10px] font-semibold px-2 py-0.5 rounded-md flex items-center gap-1 pointer-events-none">
                            <span>✓</span>
                            <span>বর্তমান ভিউ</span>
                          </div>
                        )}
                        <DetailsThumbMedia
                          src={resolvePublicProductDisplayImg(imgUrl, product.id, Math.max(0, allRawGalleryForIndex.indexOf(imgUrl)), 360)}
                          alt={`${product.name} - ${index + 1}`}
                          isDashboardRoute={canViewResellerData}
                          isCurrent={isCurrent}
                          onUnlockClick={handleOpenUnlockFlow}
                          onClick={() => {
                            setActiveImage(imgUrl);
                            scrollToProductTop('smooth');
                          }}
                        />
                        {canViewResellerData && (
                          <div className="w-full pt-2 flex justify-center">
                            <GlassButton
                              type="button"
                              onClick={() => handleDownloadSpecificImage(imgUrl, product.name)}
                              aria-label="ছবি ডাউনলোড করুন"
                              title="ছবি ডাউনলোড করুন"
                              className="w-11 h-11 shrink-0 inline-flex items-center justify-center bg-gradient-to-b from-[#1d63c4] via-[#104b98] to-[#0b3a75] hover:from-[#2270db] hover:to-[#092f61] text-white border border-[#0b3a75] shadow-[0_2px_0_rgba(11,58,117,0.7),0_4px_10px_rgba(16,75,152,0.28)] active:translate-y-[1px] rounded-[10px] transition-all cursor-pointer touch-manipulation"
                             size="lg" material="tinted" tint={0.5}>
                              <Download className="w-4 h-4 shrink-0 text-white" strokeWidth={2} />
                            </GlassButton>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          }

          return (
            <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800">
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 sm:gap-3.5 items-start">
                {batchProducts.map((item, index) => {
                  const isCurrent = item.id === product.id;
                  return (
                    <div 
                      key={`${item.id}-${index}`}
                      className="bg-transparent border-0 p-0 shadow-none flex flex-col items-center justify-between group transition-all relative"
                    >
                      {isCurrent && (
                        <div className="absolute top-2 left-2 z-10 bg-zinc-900/90 text-white text-[10px] font-semibold px-2 py-0.5 rounded-md flex items-center gap-1 pointer-events-none">
                          <span>✓</span>
                          <span>বর্তমান ভিউ</span>
                        </div>
                      )}

                      {canViewResellerData && !isCurrent && item.code && (
                        <div className="absolute top-2 right-2 z-10 bg-zinc-900/80 text-white text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded pointer-events-none">
                          #{item.code}
                        </div>
                      )}

                      {/* Photo Container linking to the readable product slug */}
                      <DetailsThumbMedia
                        src={resolvePublicProductDisplayImg(item.image_url, item.id, 0, 360)}
                        alt={item.name}
                        isDashboardRoute={canViewResellerData}
                        isCurrent={isCurrent}
                        to={buildProductPath(item, isDashboardRoute)}
                        onClick={() => scrollToProductTop('smooth')}
                        onUnlockClick={() => {
                          if (canViewResellerData) {
                            navigate(buildProductPath(item, true));
                            scrollToProductTop('smooth');
                            return;
                          }
                          setUnlockModalProduct({
                            id: item.id,
                            name: item.name,
                            image_url: item.image_url,
                          });
                        }}
                        hoverOverlay={
                          canViewResellerData && !isCurrent ? (
                            <div className="absolute inset-0 bg-zinc-900/25 opacity-0 group-hover/link:opacity-100 transition-opacity flex items-center justify-center">
                              <span className="bg-[#c2410c] text-white text-[11px] font-semibold px-3 py-1 rounded-[10px]">
                                ভিউ ও অর্ডার
                              </span>
                            </div>
                          ) : undefined
                        }
                      />

                      {/* Compact Centered Download Button below image directly on page background (Unlocked user) */}
                      {canViewResellerData && (
                        <div className="w-full pt-2 flex justify-center">
                          <GlassButton
                            type="button"
                            onClick={() => handleDownloadSpecificImage(item.image_url, item.name)}
                            aria-label="ছবি ডাউনলোড করুন"
                            title="ছবি ডাউনলোড করুন"
                            className="w-11 h-11 shrink-0 inline-flex items-center justify-center bg-gradient-to-b from-[#1d63c4] via-[#104b98] to-[#0b3a75] hover:from-[#2270db] hover:to-[#092f61] text-white border border-[#0b3a75] shadow-[0_2px_0_rgba(11,58,117,0.7),0_4px_10px_rgba(16,75,152,0.28)] active:translate-y-[1px] rounded-[10px] transition-all cursor-pointer touch-manipulation"
                           size="lg" material="tinted" tint={0.5}>
                            <Download className="w-4 h-4 shrink-0 text-white" strokeWidth={2} />
                          </GlassButton>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}

        {/* Floating / Interactive Notification Toast when item is added to Order List (Dashboard Reseller/Admin ONLY) */}
        {showResellerControls && showOrderToast && (
          <div className="fixed bottom-20 lg:bottom-6 right-4 sm:right-6 z-50 bg-white dark:bg-zinc-900 border border-emerald-600 shadow-lg rounded-xl p-4 max-w-md animate-in slide-in-from-bottom-5 duration-200">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-[10px] bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" strokeWidth={1.5} />
              </div>
              <div className="flex-1 min-w-0">
                <h4 className="text-sm font-bold text-zinc-900 dark:text-white">
                  অর্ডার তালিকায় যুক্ত হয়েছে
                </h4>
                <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5 tabular-nums">
                  {selectedColor ? <>কালার: <strong>{selectedColor}</strong> | </> : null}
                  {selectedSize ? <>সাইজ: <strong>{selectedSize}</strong> | </> : null}
                  পরিমাণ: <strong>{quantity} {(product as any).unit || 'পিস'}</strong> | বিক্রয় মূল্য: <strong className="text-[#c2410c]">৳{toBengaliNumber(sellingPrice || 0)}</strong>
                </p>
                <div className="flex items-center gap-2 mt-3">
                  <Link
                    to="/dashboard/cart"
                    className="px-3 py-1.5 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <ShoppingCart className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>কার্ট তালিকা দেখুন</span>
                  </Link>
                  <GlassButton
                    type="button"
                    onClick={() => {
                      setShowOrderToast(false);
                      setIsOrderModalOpen(true);
                    }}
                    className="px-3 py-1.5 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-900 dark:text-zinc-200 rounded-[10px] text-xs font-semibold inline-flex items-center gap-1 transition-colors border border-zinc-200 dark:border-zinc-700"
                   material="tinted" tint={0.5}>
                    <span>সরাসরি পার্সেল বুক করুন</span>
                  </GlassButton>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Quick Order Modal for Reseller Instant Booking (Dashboard Reseller/Admin ONLY) */}
        {showResellerControls && catalogProductForOrder && (
          <QuickOrderModal
            product={catalogProductForOrder}
            isOpen={isOrderModalOpen}
            onClose={() => setIsOrderModalOpen(false)}
            initialQuantity={quantity}
            initialSellingPrice={Number(sellingPrice) > 0 ? Number(sellingPrice) : 0}
            initialSize={selectedSize}
            initialColor={selectedColor}
            onOrderSuccess={() => {
              navigate('/dashboard/orders');
            }}
          />
        )}

        {/* Price Unlock Modal for Public Visitors */}
        <PriceUnlockModal
          product={unlockModalProduct}
          onClose={() => setUnlockModalProduct(null)}
          showViewDetailsLink={unlockModalProduct?.id !== product.id}
        />

      </div>
    </>
  );
}
