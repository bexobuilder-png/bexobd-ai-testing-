import { type RefObject, useEffect, useRef, useState } from 'react';
import { CatalogProduct, toBengaliNumber } from '../data/categoryCatalog';
import { AdminProductItem, fetchPublicProductByIdOrSlug } from './productsService';

import {
  extractExplicitPostGroupKey,
  extractPostImages,
  groupProductsIntoPosts,
  paginateGroupedPosts,
  parsePostGalleryValue,
  type GroupedPostRecord,
  type PostMemberProduct,
} from './postGrouping';

export {
  extractExplicitPostGroupKey,
  extractPostImages,
  groupProductsIntoPosts,
  paginateGroupedPosts,
  parsePostGalleryValue,
  type GroupedPostRecord,
  type PostMemberProduct,
};

/**
 * Parses a product's `gallery` column safely across array, JSON-string,
 * Postgres array literal (`{"a","b"}`), and CSV/newline-string formats.
 * Never mutates or rewrites original image URLs — only trims whitespace.
 */
export function parseGalleryValue(rawGallery: unknown): string[] {
  return parsePostGalleryValue(rawGallery);
}

/**
 * Returns deduplicated original image URLs for a product post with `image_url` first.
 * Never alters original URLs.
 */
export function getProductPostImages(product: {
  image_url?: string | null;
  gallery?: unknown;
  images?: unknown;
}): string[] {
  return extractPostImages(product);
}

/**
 * Strips `[VIDEO:...]` markup from product description and extracts a safe http(s) video URL.
 */
export function parsePostDescription(rawDesc?: string | null): {
  cleanDescription: string;
  videoUrl: string | null;
} {
  const text = String(rawDesc || '');
  const match = text.match(/\[VIDEO:(.*?)\]/);
  let safeVideoUrl: string | null = null;
  if (match && match[1]) {
    try {
      const parsed = new URL(match[1].trim());
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        safeVideoUrl = parsed.toString();
      }
    } catch {
      safeVideoUrl = null;
    }
  }
  const cleanDescription = text
    .replace(/\[VIDEO:.*?\]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { cleanDescription, videoUrl: safeVideoUrl };
}

/**
 * Formats an ISO timestamp into concise Bengali relative time.
 */
export function formatRelativeTimeBn(dateStr?: string | null): string {
  if (!dateStr) return 'সাম্প্রতিক';
  try {
    const date = new Date(dateStr);
    if (Number.isNaN(date.getTime())) return 'সাম্প্রতিক';
    const diffMs = Math.max(0, Date.now() - date.getTime());
    const mins = Math.floor(diffMs / 60000);
    if (mins < 2) return 'এইমাত্র';
    if (mins < 60) return `${toBengaliNumber(mins)} মিনিট আগে`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${toBengaliNumber(hours)} ঘণ্টা আগে`;
    const days = Math.floor(hours / 24);
    if (days < 30) return `${toBengaliNumber(days)} দিন আগে`;
    const months = Math.floor(days / 30);
    if (months < 12) return `${toBengaliNumber(months)} মাস আগে`;
    return date.toLocaleDateString('bn-BD');
  } catch {
    return 'সাম্প্রতিক';
  }
}

// =============================================================================
// Lightweight in-memory hydration cache (works for BOTH guests & signed-in users)
// Keeps the KV list snapshot strictly "slim-v1" without bloating payloads.
// =============================================================================

export interface HydratedPostDetail {
  id: string;
  description: string;
  gallery: string[];
  image_url: string;
  sizes?: string[];
  colors?: string[];
  fetchedAt: number;
}

const POST_HYDRATION_TTL_MS = 5 * 60 * 1000;
const POST_HYDRATION_MAX_ENTRIES = 200;
const MAX_CONCURRENT_HYDRATIONS = 4;

const postHydrationCache = new Map<string, HydratedPostDetail>();
const postHydrationInFlight = new Map<string, Promise<HydratedPostDetail | null>>();

let activeHydrations = 0;
const hydrationQueue: Array<() => void> = [];

function runWithHydrationSlot<T>(task: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const execute = () => {
      activeHydrations++;
      task()
        .then(resolve, reject)
        .finally(() => {
          activeHydrations--;
          const next = hydrationQueue.shift();
          if (next) next();
        });
    };

    if (activeHydrations < MAX_CONCURRENT_HYDRATIONS) {
      execute();
    } else {
      hydrationQueue.push(execute);
    }
  });
}

function setCachedPostDetail(key: string, detail: HydratedPostDetail): void {
  if (!key) return;
  if (postHydrationCache.has(key)) {
    postHydrationCache.delete(key);
  } else if (postHydrationCache.size >= POST_HYDRATION_MAX_ENTRIES) {
    const oldestKey = postHydrationCache.keys().next().value;
    if (oldestKey) postHydrationCache.delete(oldestKey);
  }
  postHydrationCache.set(key, detail);
}

export function getCachedPostDetail(idOrSlug: string): HydratedPostDetail | null {
  const key = (idOrSlug || '').trim();
  if (!key) return null;
  const hit = postHydrationCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.fetchedAt >= POST_HYDRATION_TTL_MS) {
    postHydrationCache.delete(key);
    return null;
  }
  return hit;
}

export function clearPostHydrationCache(): void {
  postHydrationCache.clear();
}

export async function fetchHydratedPostDetail(
  idOrSlug: string,
  options?: { highPriority?: boolean }
): Promise<HydratedPostDetail | null> {
  const key = (idOrSlug || '').trim();
  if (!key) return null;

  const cached = getCachedPostDetail(key);
  if (cached) return cached;

  const existing = postHydrationInFlight.get(key);
  if (existing) return existing;

  const performFetch = async (): Promise<HydratedPostDetail | null> => {
    try {
      const { product } = await fetchPublicProductByIdOrSlug(key);
      if (!product) return null;
      const gallery = parseGalleryValue(product.gallery);
      const imageUrl = typeof product.image_url === 'string' ? product.image_url.trim() : '';
      const mergedGallery = getProductPostImages({ image_url: imageUrl, gallery });
      const detail: HydratedPostDetail = {
        id: product.id,
        description: typeof product.description === 'string' ? product.description : '',
        gallery: mergedGallery,
        image_url: imageUrl,
        sizes: Array.isArray(product.sizes) ? product.sizes : undefined,
        colors: Array.isArray(product.colors) ? product.colors : undefined,
        fetchedAt: Date.now(),
      };
      setCachedPostDetail(key, detail);
      if (product.id && product.id !== key) {
        setCachedPostDetail(product.id, detail);
      }
      if (product.slug && product.slug !== key) {
        setCachedPostDetail(product.slug, detail);
      }
      return detail;
    } catch {
      return null;
    } finally {
      postHydrationInFlight.delete(key);
    }
  };

  const promise = options?.highPriority
    ? performFetch()
    : runWithHydrationSlot(performFetch);

  postHydrationInFlight.set(key, promise);
  return promise;
}

/**
 * Merges base slim list product with hydrated detail fields safely without overwriting
 * existing positive prices or category metadata.
 */
export function mergePostWithDetail<T extends CatalogProduct | AdminProductItem>(
  base: T,
  detail: HydratedPostDetail | null
): T {
  if (!detail || detail.id !== base.id) return base;
  const mergedGallery =
    detail.gallery.length > 0
      ? detail.gallery
      : getProductPostImages({ image_url: base.image_url, gallery: base.gallery });
  return {
    ...base,
    description: detail.description || base.description || '',
    gallery: mergedGallery,
    image_url: base.image_url || detail.image_url || '',
    sizes:
      Array.isArray(base.sizes) && base.sizes.length > 0
        ? base.sizes
        : detail.sizes || base.sizes,
    colors:
      Array.isArray(base.colors) && base.colors.length > 0
        ? base.colors
        : detail.colors || base.colors,
  };
}

function needsPostHydration(product: { description?: string; gallery?: unknown; image_url?: string }): boolean {
  const hasDesc = Boolean(product.description && product.description.trim().length > 0);
  const imgs = getProductPostImages(product);
  const hasMultiplePhotos = imgs.length > 1;
  return !hasDesc || !hasMultiplePhotos;
}

/**
 * Lazily hydrates a product post's `gallery` and `description` via GET /api/catalog/products/:slugOrId
 * when it enters the viewport (or immediately when `eager` is true, e.g., inside PostModal).
 */
export function useHydratedPostProduct<T extends CatalogProduct | AdminProductItem>(
  product: T,
  options?: { eager?: boolean }
): {
  product: T;
  isHydrating: boolean;
  observeRef: RefObject<HTMLElement | null>;
} {
  const eager = Boolean(options?.eager);
  const observeRef = useRef<HTMLElement | null>(null);
  const lookupKey = product.id || (product as { slug?: string }).slug || '';

  const [detail, setDetail] = useState<HydratedPostDetail | null>(() => {
    if (!lookupKey) return null;
    const hit = getCachedPostDetail(lookupKey);
    return hit && hit.id === product.id ? hit : null;
  });
  const [inView, setInView] = useState(eager);
  const [isHydrating, setIsHydrating] = useState(false);

  useEffect(() => {
    if (!lookupKey) {
      setDetail(null);
      return;
    }
    const hit = getCachedPostDetail(lookupKey);
    setDetail(hit && hit.id === product.id ? hit : null);
  }, [lookupKey, product.id]);

  useEffect(() => {
    if (eager) {
      setInView(true);
      return;
    }
    const el = observeRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: '250px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [eager, product.id]);

  useEffect(() => {
    if (!inView || !lookupKey) return;
    const cached = getCachedPostDetail(lookupKey);
    if (cached && cached.id === product.id) {
      setDetail(cached);
      return;
    }
    if (!needsPostHydration(product)) return;

    let active = true;
    setIsHydrating(true);
    fetchHydratedPostDetail(lookupKey, { highPriority: eager })
      .then((res) => {
        if (active && res && res.id === product.id) {
          setDetail(res);
        }
      })
      .finally(() => {
        if (active) setIsHydrating(false);
      });

    return () => {
      active = false;
    };
  }, [inView, lookupKey, eager, product.id, product.description, product.gallery]);

  const merged = detail && detail.id === product.id ? mergePostWithDetail(product, detail) : product;
  return { product: merged, isHydrating, observeRef };
}

/**
 * Normalizes any product row/item from Supabase/Cloudflare list endpoints into a clean CatalogProduct.
 */
export function toCatalogPostProduct(p: AdminProductItem | CatalogProduct): CatalogProduct {
  const admin = p as AdminProductItem;
  const cat = p as CatalogProduct;
  const images = getProductPostImages({ image_url: p.image_url, gallery: p.gallery });
  return {
    id: p.id,
    name: p.name,
    code: p.code || '',
    categoryId: cat.categoryId || admin.main_category_id || admin.category_id || '',
    subcategoryId: cat.subcategoryId || admin.subcategory_id || '',
    subcategoryName: cat.subcategoryName || admin.subcategory_name || admin.sub_category || '',
    categoryName: cat.categoryName || admin.main_category_name || admin.category_name || '',
    reseller_price: Number(p.reseller_price || 0),
    regular_price: Number(p.regular_price || 0),
    stock_status: (p.stock_status as CatalogProduct['stock_status']) || 'in_stock',
    stock_count: Number(cat.stock_count ?? admin.stock_quantity ?? 0),
    image_url: p.image_url || images[0] || '',
    gallery: images,
    description: typeof p.description === 'string' ? p.description : '',
    sizes: Array.isArray(p.sizes) ? p.sizes.map((s) => String(s || '').trim()).filter(Boolean) : [],
    colors: Array.isArray(p.colors)
      ? p.colors
          .map((c) => String(c || '').trim())
          .filter((c) => Boolean(c) && c.toLowerCase() !== 'default')
      : [],
    delivery_inside: Number(cat.delivery_inside ?? admin.delivery_inside ?? 0),
    delivery_outside: Number(cat.delivery_outside ?? admin.delivery_outside ?? 0),
    is_admin_uploaded: Boolean(cat.is_admin_uploaded ?? admin.is_admin_uploaded),
    is_new_post: Boolean(cat.is_new_post ?? admin.is_new_post ?? admin.is_new),
    is_boosting: Boolean(cat.is_boosting ?? admin.is_boosting),
    is_top_selling: Boolean(cat.is_top_selling ?? admin.is_top_selling),
    is_verified: Boolean(cat.is_verified ?? admin.is_verified),
    unit: p.unit || 'Piece',
    rating: p.rating,
    sales_count: p.sales_count,
    sort_order: p.sort_order ?? 0,
    created_at: p.created_at || '',
    ...(cat.post_key ? { post_key: cat.post_key } : {}),
    ...((p as any).post_group_key !== undefined ? { post_group_key: (p as any).post_group_key } : {}),
    ...(Array.isArray(cat.images) && cat.images.length > 0 ? { images: cat.images } : { images }),
    ...(Array.isArray(cat.member_products) && cat.member_products.length > 0
      ? { member_products: cat.member_products }
      : {}),
  };
}
