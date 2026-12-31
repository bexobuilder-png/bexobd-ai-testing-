import type React from 'react';

const BROKEN_IMAGE_FALLBACK_SVG =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" fill="none"><rect width="240" height="240" fill="#F1F5F9"/><rect x="76" y="76" width="88" height="88" rx="16" stroke="#CBD5E1" stroke-width="6"/><circle cx="102" cy="104" r="8" fill="#CBD5E1"/><path d="M84 148l24-24 18 18 14-12 18 18" stroke="#94A3B8" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/></svg>`
  );

const ALLOWED_STORAGE_BUCKETS = new Set([
  'products',
  'site-assets',
  'banners',
  'categories',
  'logos',
]);

const SUPABASE_OBJECT_MARKER_REGEX = /\/storage\/v1\/object\/(?:public|render\/image\/public)\/([^/?#]+)\/([^?#]+)/i;

function getConfiguredSupabaseOrigin(): string {
  try {
    const raw = String(import.meta.env.VITE_SUPABASE_URL || '').trim();
    if (raw && !raw.includes('placeholder')) {
      return new URL(raw).origin;
    }
  } catch {
    // ignore
  }
  return 'https://tblehqhuofxfaqxdfivh.supabase.co';
}

function parseSupabaseStorageParts(rawUrl: string): { bucket: string; objectPath: string } | null {
  if (!rawUrl || !rawUrl.includes('supabase.co')) return null;
  try {
    const parsed = new URL(rawUrl);
    if (!parsed.hostname.toLowerCase().endsWith('.supabase.co')) return null;
    const match = parsed.pathname.match(SUPABASE_OBJECT_MARKER_REGEX);
    if (!match) return null;
    const bucket = match[1].trim();
    const objectPath = match[2].trim();
    if (!ALLOWED_STORAGE_BUCKETS.has(bucket) || !objectPath || objectPath.includes('..')) {
      return null;
    }
    return { bucket, objectPath };
  } catch {
    return null;
  }
}

function shouldProxyRemoteMediaHost(rawUrl: string): boolean {
  if (!rawUrl) return false;
  if (rawUrl.startsWith('http://') && !rawUrl.startsWith('http://localhost') && !rawUrl.startsWith('http://127.0.0.1')) {
    return true;
  }
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    // Never proxy *.supabase.co via ?url= query params; Supabase Storage assets must use opaque /api/media/{banner,category,product/sb}/<bucket>/<path> routes.
    if (host.endsWith('.supabase.co')) return false;
    return (
      host === 'merrono.com' ||
      host.endsWith('.merrono.com') ||
      host === 'shopbasebd.com' ||
      host.endsWith('.shopbasebd.com') ||
      host === 'bexobd.com' ||
      host.endsWith('.bexobd.com') ||
      host === 'lh3.googleusercontent.com' ||
      host === 'dl.dropboxusercontent.com' ||
      host === 'dropbox.com' ||
      host === 'www.dropbox.com'
    );
  } catch {
    return false;
  }
}

/**
 * Normalizes pasted external image URLs (trims whitespace/quotes, converts Google Drive & Dropbox share links
 * into direct embeddable image URLs).
 */
export function normalizeExternalImageUrl(url: string | undefined | null): string {
  if (!url || typeof url !== 'string') return '';
  let trimmed = url.trim().replace(/^["'\s]+|["'\s]+$/g, '');
  if (!trimmed) return '';

  if (trimmed.startsWith('data:') || trimmed.startsWith('blob:') || trimmed.startsWith('/')) {
    return trimmed;
  }

  // Handle protocol-relative URLs (//cdn.example.com/...)
  if (trimmed.startsWith('//')) {
    trimmed = `https:${trimmed}`;
  }

  // Convert Google Drive sharing links to direct image links
  if (trimmed.includes('drive.google.com')) {
    const fileMatch = trimmed.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    const idParamMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    const driveId = fileMatch?.[1] || idParamMatch?.[1];
    if (driveId) {
      return `https://lh3.googleusercontent.com/d/${driveId}`;
    }
  }

  // Convert Dropbox share links (?dl=0 / ?dl=1 -> ?raw=1)
  if (trimmed.includes('dropbox.com/')) {
    if (/[?&]dl=[01]/.test(trimmed)) {
      trimmed = trimmed.replace(/([?&])dl=[01]/, '$1raw=1');
    } else if (!trimmed.includes('raw=1')) {
      trimmed += trimmed.includes('?') ? '&raw=1' : '?raw=1';
    }
  }

  return trimmed;
}

/**
 * Unwraps any first-party Cloudflare media proxy URL or legacy wsrv.nl wrapper back to the
 * canonical source URL for safe Postgres persistence (never saves `/api/media/*` into DB).
 */
export function unwrapMediaProxyUrl(url: string | undefined | null): string {
  let current = normalizeExternalImageUrl(url);
  if (!current) return '';

  for (let depth = 0; depth < 3; depth++) {
    if (
      current.startsWith('/api/media/product?url=') ||
      current.startsWith('/api/media/category?url=') ||
      current.startsWith('/api/media/banner?url=') ||
      current.startsWith('/api/image-proxy?url=') ||
      current.includes('/api/media/product?') ||
      current.includes('/api/media/category?') ||
      current.includes('/api/media/banner?') ||
      current.includes('/api/image-proxy?') ||
      current.includes('wsrv.nl/')
    ) {
      try {
        const parsed = new URL(current, 'https://www.bexobd.online');
        const inner = parsed.searchParams.get('url');
        if (inner && inner.trim() && inner.trim() !== current) {
          current = normalizeExternalImageUrl(inner);
          continue;
        }
      } catch {
        break;
      }
    }

    const sbProductMatch = current.match(/^\/api\/media\/product\/sb\/([^/?#]+)\/([^?#]+)/);
    if (sbProductMatch) {
      return `${getConfiguredSupabaseOrigin()}/storage/v1/object/public/${sbProductMatch[1]}/${sbProductMatch[2]}`;
    }

    const sbBannerMatch = current.match(/^\/api\/media\/banner\/([^/?#]+)\/([^?#]+)/);
    if (sbBannerMatch && ALLOWED_STORAGE_BUCKETS.has(sbBannerMatch[1])) {
      return `${getConfiguredSupabaseOrigin()}/storage/v1/object/public/${sbBannerMatch[1]}/${sbBannerMatch[2]}`;
    }

    const sbCategoryMatch = current.match(/^\/api\/media\/category\/([^/?#]+)\/([^?#]+)/);
    if (sbCategoryMatch && ALLOWED_STORAGE_BUCKETS.has(sbCategoryMatch[1])) {
      return `${getConfiguredSupabaseOrigin()}/storage/v1/object/public/${sbCategoryMatch[1]}/${sbCategoryMatch[2]}`;
    }

    const sbVideoMatch = current.match(/^\/api\/media\/video\/([^/?#]+)\/([^?#]+)/);
    if (sbVideoMatch && ALLOWED_STORAGE_BUCKETS.has(sbVideoMatch[1])) {
      return `${getConfiguredSupabaseOrigin()}/storage/v1/object/public/${sbVideoMatch[1]}/${sbVideoMatch[2]}`;
    }

    const cdnMatch = current.match(/^\/cdn\/images\/([^/?#]+)\/([^?#]+)/);
    if (cdnMatch && ALLOWED_STORAGE_BUCKETS.has(cdnMatch[1])) {
      return `${getConfiguredSupabaseOrigin()}/storage/v1/object/public/${cdnMatch[1]}/${cdnMatch[2]}`;
    }

    break;
  }

  return current;
}

/**
 * Normalizes a product source image URL for DB persistence (`_L_` HD, `.webp`, Unsplash HD)
 * WITHOUT wrapping in `/api/media/*` or `wsrv.nl`.
 */
export function normalizeProductSourceImageUrl(url: string | undefined | null): string {
  const trimmed = unwrapMediaProxyUrl(url);
  if (!trimmed) return '';

  if (trimmed.includes('site-assets/')) {
    if (trimmed.includes('1793639368328') || trimmed.includes('/slider_1.')) {
      return '/assets/aistudio/slider_1.webp';
    }
    if (trimmed.includes('1790967282179') || trimmed.includes('/slider_2.')) {
      return '/assets/aistudio/slider_2.webp';
    }
  }

  let out = trimmed;
  if (out.includes('_thumb.webp')) {
    out = out.replace('_thumb.webp', '.webp');
  }
  if ((out.includes('bexobd.com') || out.includes('shopbasebd.com')) && out.includes('/products/') && out.includes('_S_')) {
    out = out.replace('_S_', '_L_').replace(/\.(jpg|png)$/i, '.jpeg');
  }
  if (out.includes('images.unsplash.com') && /[?&]w=\d+/.test(out)) {
    out = out
      .replace(/([?&])w=\d+/, '$1w=1200')
      .replace(/([?&])q=\d+/, '$1q=95');
  }
  return out;
}

/**
 * Routes Supabase Storage category/subcategory/banner/logo images through Cloudflare Worker
 * `/api/media/category/...` (Edge Cache API, zero `supabase.co` in public DOM).
 */
export function getBannerMediaUrl(url: string | undefined | null, width = 1200): string {
  const cleanRaw = normalizeExternalImageUrl(url);
  if (!cleanRaw) return '';

  if (cleanRaw.startsWith('data:') || cleanRaw.startsWith('blob:')) return cleanRaw;
  if (cleanRaw.startsWith('/api/media/banner/') && !cleanRaw.toLowerCase().includes('supabase.co')) {
    return cleanRaw;
  }

  const clean = unwrapMediaProxyUrl(cleanRaw);
  if (!clean) return '';
  if (clean.startsWith('data:') || clean.startsWith('blob:')) return clean;
  if (clean.startsWith('/')) {
    return clean.toLowerCase().includes('supabase.co') ? '' : clean;
  }

  if (clean.includes('site-assets/')) {
    if (clean.includes('1793639368328') || clean.includes('/slider_1.')) {
      return '/assets/aistudio/slider_1.webp';
    }
    if (clean.includes('1790967282179') || clean.includes('/slider_2.')) {
      return '/assets/aistudio/slider_2.webp';
    }
  }

  const sb = parseSupabaseStorageParts(clean);
  if (sb) {
    return `/api/media/banner/${sb.bucket}/${sb.objectPath}`;
  }

  if (clean.toLowerCase().includes('supabase.co')) {
    return '';
  }

  if (clean.includes('images.unsplash.com')) {
    const clampedWidth = Math.max(320, Math.min(1600, Math.round(width || 1200)));
    if (/[?&]w=\d+/.test(clean)) {
      return clean.replace(/([?&])w=\d+/, `$1w=${clampedWidth}`).replace(/([?&])q=\d+/, '$1q=85');
    }
    const sep = clean.includes('?') ? '&' : '?';
    return `${clean}${sep}w=${clampedWidth}&q=85&auto=format`;
  }

  if (shouldProxyRemoteMediaHost(clean)) {
    const clampedWidth = Math.max(320, Math.min(1600, Math.round(width || 1200)));
    return `/api/media/banner?url=${encodeURIComponent(clean)}&w=${clampedWidth}&q=85`;
  }

  return clean;
}

/**
 * Routes Supabase Storage category/subcategory/logo images through Cloudflare Worker
 * `/api/media/category/...` (Edge Cache API, zero `supabase.co` in public DOM).
 */
export function getCategoryMediaUrl(url: string | undefined | null, width = 200): string {
  const clean = unwrapMediaProxyUrl(url);
  if (!clean) return '';

  if (clean.startsWith('data:') || clean.startsWith('blob:')) return clean;
  if (clean.startsWith('/')) {
    return clean.toLowerCase().includes('supabase.co') ? '' : clean;
  }

  if (clean.includes('site-assets/')) {
    if (clean.includes('1793639368328') || clean.includes('/slider_1.')) {
      return '/assets/aistudio/slider_1.webp';
    }
    if (clean.includes('1790967282179') || clean.includes('/slider_2.')) {
      return '/assets/aistudio/slider_2.webp';
    }
  }

  const sb = parseSupabaseStorageParts(clean);
  if (sb) {
    return `/api/media/category/${sb.bucket}/${sb.objectPath}`;
  }

  if (clean.toLowerCase().includes('supabase.co')) {
    return '';
  }

  if (clean.includes('images.unsplash.com')) {
    const clampedWidth = Math.max(48, Math.min(800, Math.round(width || 240)));
    if (/[?&]w=\d+/.test(clean)) {
      return clean.replace(/([?&])w=\d+/, `$1w=${clampedWidth}`).replace(/([?&])q=\d+/, '$1q=80');
    }
    const sep = clean.includes('?') ? '&' : '?';
    return `${clean}${sep}w=${clampedWidth}&q=80&auto=format`;
  }

  if (shouldProxyRemoteMediaHost(clean)) {
    const clampedWidth = Math.max(48, Math.min(1200, Math.round(width || 320)));
    return `/api/media/category?url=${encodeURIComponent(clean)}&w=${clampedWidth}&q=82`;
  }

  return clean;
}

/**
 * Returns Cloudflare Worker `/api/media/product/...` URL for full-resolution product images
 * (merrono.com, shopbasebd.com, bexobd.com, Supabase Storage `products` bucket, etc.)
 * with ZERO `supabase.co` URLs exposed in public DOM.
 */
export function getHdProductImageUrl(url: string | undefined | null): string {
  const cleanRaw = normalizeExternalImageUrl(url);
  if (!cleanRaw) return '';

  // Keep already-resolved self-hosted product media endpoints intact unless they wrap supabase.co in ?url=
  if (
    ((cleanRaw.startsWith('/api/media/product/') || cleanRaw.startsWith('/api/media/product?')) &&
      !cleanRaw.toLowerCase().includes('supabase.co')) ||
    cleanRaw.startsWith('data:') ||
    cleanRaw.startsWith('blob:')
  ) {
    return cleanRaw;
  }

  const hdSource = unwrapMediaProxyUrl(cleanRaw); // exact uploaded/linked image: same format, no rewrite
  if (!hdSource) return '';
  if (hdSource.startsWith('/') || hdSource.startsWith('data:') || hdSource.startsWith('blob:')) {
    return hdSource.toLowerCase().includes('supabase.co') ? '' : hdSource;
  }

  const sb = parseSupabaseStorageParts(hdSource);
  if (sb) {
    return `/api/media/product/sb/${sb.bucket}/${sb.objectPath}`;
  }

  if (hdSource.toLowerCase().includes('supabase.co')) {
    return '';
  }

  if (shouldProxyRemoteMediaHost(hdSource)) {
    return `/api/media/product?url=${encodeURIComponent(hdSource)}`;
  }

  return hdSource;
}

/**
 * Returns a full-resolution post image URL suitable for post cards, collage grids,
 * modal main images, and zoom views. NEVER rewrites `_L_` to `_S_`, `.webp` to `_thumb.webp`,
 * or appends `w=400` thumbnail params — only wraps approved remote hosts in `/api/media/product`.
 */
export function getPostImageUrl(url: string | undefined | null): string {
  return getHdProductImageUrl(url);
}

/**
 * Returns a Cloudflare-cached thumbnail URL (~200-400px wide) via `/api/media/product`
 * for product grids, cards, search, and admin tables (zero `supabase.co` or `wsrv.nl` in DOM).
 */
export function getThumbnailProductImageUrl(url: string | undefined | null, width = 400): string {
  const cleanRaw = normalizeExternalImageUrl(url);
  if (!cleanRaw) return '';

  if (cleanRaw.startsWith('/api/media/product/') && !cleanRaw.startsWith('/api/media/product/sb/')) {
    return cleanRaw;
  }

  const unwrapped = unwrapMediaProxyUrl(cleanRaw);
  if (!unwrapped) return '';
  if (unwrapped.startsWith('data:') || unwrapped.startsWith('blob:')) return unwrapped;

  if (unwrapped.includes('site-assets/')) {
    if (unwrapped.includes('1793639368328') || unwrapped.includes('/slider_1.')) {
      return '/assets/aistudio/slider_1.webp';
    }
    if (unwrapped.includes('1790967282179') || unwrapped.includes('/slider_2.')) {
      return '/assets/aistudio/slider_2.webp';
    }
  }

  if (unwrapped.startsWith('/')) {
    return unwrapped;
  }

  const clampedWidth = Math.max(48, Math.min(800, Math.round(width || 400)));

  let targetSource = unwrapped;
  if (targetSource.includes('/pt_') && targetSource.endsWith('.webp') && !targetSource.endsWith('_thumb.webp')) {
    targetSource = targetSource.replace(/\.webp$/, '_thumb.webp');
  } else if (
    (targetSource.includes('bexobd.com') || targetSource.includes('shopbasebd.com')) &&
    targetSource.includes('/products/') &&
    targetSource.includes('_L_')
  ) {
    targetSource = targetSource.replace('_L_', '_S_').replace(/\.jpeg$/i, '.jpg');
  }

  const sb = parseSupabaseStorageParts(targetSource);
  if (sb) {
    return `/api/media/product/sb/${sb.bucket}/${sb.objectPath}?w=${clampedWidth}&q=80`;
  }

  if (targetSource.toLowerCase().includes('supabase.co')) {
    return '';
  }

  if (shouldProxyRemoteMediaHost(targetSource)) {
    return `/api/media/product?url=${encodeURIComponent(targetSource)}&w=${clampedWidth}&q=80`;
  }

  // Resize Unsplash URLs compactly
  if (targetSource.includes('images.unsplash.com')) {
    if (/[?&]w=\d+/.test(targetSource)) {
      let out = targetSource.replace(/([?&])w=\d+/, `$1w=${clampedWidth}`);
      if (/[?&]q=\d+/.test(out)) {
        out = out.replace(/([?&])q=\d+/, '$1q=75');
      }
      return out;
    }
    const sep = targetSource.includes('?') ? '&' : '?';
    return `${targetSource}${sep}w=${clampedWidth}&q=75&auto=format`;
  }

  return targetSource;
}

/**
 * Graceful multi-stage fallback handler for <img> elements:
 * Strictly stays on Cloudflare `/api/media/...` (NEVER falls back to raw `supabase.co` or `wsrv.nl` in DOM).
 */
export function handleHdImageError(e: React.SyntheticEvent<HTMLImageElement, Event>) {
  const img = e.currentTarget;
  const currentSrc = img.currentSrc || img.src || '';

  if (img.dataset.fallbackDone === '1' || currentSrc.startsWith('data:image/svg+xml')) {
    return;
  }

  // Recover full .webp when _thumb.webp is absent on Storage
  if (currentSrc.includes('_thumb.webp') && img.dataset.thumbFallbackTried !== '1') {
    img.dataset.thumbFallbackTried = '1';
    img.src = currentSrc.replace('_thumb.webp', '.webp');
    return;
  }

  // Recover BexoBD / ShopbaseBD extension & _S_ <-> _L_ variants still wrapped via /api/media/product
  if (currentSrc.includes('/api/media/product?')) {
    try {
      const parsed = new URL(currentSrc, typeof window !== 'undefined' ? window.location.origin : 'https://www.bexobd.online');
      const rawTarget = parsed.searchParams.get('url') || '';
      if ((rawTarget.includes('bexobd.com') || rawTarget.includes('shopbasebd.com')) && rawTarget.includes('_L_')) {
        if (rawTarget.endsWith('.jpeg') && img.dataset.lJpgTried !== '1') {
          img.dataset.lJpgTried = '1';
          parsed.searchParams.set('url', rawTarget.replace(/\.jpeg$/i, '.jpg'));
          img.src = parsed.pathname + parsed.search;
          return;
        }
        if (img.dataset.lToSTried !== '1') {
          img.dataset.lToSTried = '1';
          parsed.searchParams.set('url', rawTarget.replace('_L_', '_S_').replace(/\.jpeg$/i, '.jpg'));
          img.src = parsed.pathname + parsed.search;
          return;
        }
      }
      if ((rawTarget.includes('bexobd.com') || rawTarget.includes('shopbasebd.com')) && rawTarget.includes('_S_')) {
        if (rawTarget.endsWith('.jpg') && img.dataset.sJpegTried !== '1') {
          img.dataset.sJpegTried = '1';
          parsed.searchParams.set('url', rawTarget.replace(/\.jpg$/i, '.jpeg'));
          img.src = parsed.pathname + parsed.search;
          return;
        }
        if (img.dataset.sToLTried !== '1') {
          img.dataset.sToLTried = '1';
          parsed.searchParams.set('url', rawTarget.replace('_S_', '_L_').replace(/\.(jpg|png)$/i, '.jpeg'));
          img.src = parsed.pathname + parsed.search;
          return;
        }
      }
    } catch {
      // fall through to clean SVG
    }
  }

  // Terminal clean fallback: prevents broken image icon and overflowing alt text
  img.dataset.fallbackDone = '1';
  img.alt = '';
  img.src = BROKEN_IMAGE_FALLBACK_SVG;
}

/**
 * No-op: eager preloading of 18+ HD images on list views is disabled to minimize bandwidth/egress.
 * Native <img loading="lazy" decoding="async" /> handles on-demand image loading.
 */
export function preloadProductImages(_urls: (string | undefined | null)[], _limit = 18) {
  // Intentionally disabled for egress optimization
}

/**
 * Renders any image Blob/DataURL onto a high-definition canvas if needed, or returns a crisp HD JPEG Blob.
 */
async function ensureCrispHdBlob(blob: Blob): Promise<Blob> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return blob;
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const natW = img.naturalWidth || img.width || 1080;
      const natH = img.naturalHeight || img.height || 1080;

      const minTarget = 1080;
      let targetW = natW;
      let targetH = natH;

      if (natW < minTarget && natH < minTarget && natW > 0 && natH > 0) {
        const scale = minTarget / Math.max(natW, natH);
        targetW = Math.round(natW * scale);
        targetH = Math.round(natH * scale);
      }

      if (targetW === natW && targetH === natH && blob.type === 'image/jpeg') {
        resolve(blob);
        return;
      }

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(blob);
        return;
      }

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(img, 0, 0, targetW, targetH);

      canvas.toBlob(
        (outBlob) => {
          resolve(outBlob || blob);
        },
        'image/jpeg',
        0.96
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(blob);
    };
    img.src = objectUrl;
  });
}

/**
 * Downloads a product image in clear Full HD quality with the exact filename "BEXO BD.jpg"
 * through Cloudflare first-party `/api/media/product` edge cache (zero third-party `wsrv.nl`).
 */
export async function downloadHdProductImage(rawImageUrl: string): Promise<boolean> {
  if (!rawImageUrl) return false;
  const hdUrl = getHdProductImageUrl(rawImageUrl);
  const downloadFileName = 'BEXO BD.jpg';

  const triggerBlobDownload = (blob: Blob) => {
    const blobUrl = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = downloadFileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => window.URL.revokeObjectURL(blobUrl), 3000);
  };

  try {
    if (hdUrl.startsWith('data:') || hdUrl.startsWith('blob:')) {
      const res = await fetch(hdUrl);
      const rawBlob = await res.blob();
      const hdBlob = rawBlob;
      triggerBlobDownload(hdBlob);
      return true;
    }

    // Fetch via same-origin Cloudflare Worker (/api/media/product...) or CORS-enabled CDN
    const candidates = Array.from(
      new Set([
        hdUrl,
        getThumbnailProductImageUrl(rawImageUrl, 800),
      ].filter(Boolean))
    );

    for (const candidateUrl of candidates) {
      try {
        const res = await fetch(candidateUrl, { mode: 'cors' });
        if (res.ok) {
          const rawBlob = await res.blob();
          if (rawBlob.size > 0 && rawBlob.type.startsWith('image/')) {
            const hdBlob = rawBlob;
            triggerBlobDownload(hdBlob);
            return true;
          }
        }
      } catch {
        // try next candidate
      }
    }
  } catch (err) {
    console.warn('HD download fallback notice:', err);
  }

  const a = document.createElement('a');
  a.href = hdUrl;
  a.download = downloadFileName;
  a.target = '_blank';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  return false;
}

/**
 * Utility to compress and resize images client-side before sending to Supabase or saving to state.
 */
export async function compressImageClientSide(
  fileOrDataUrl: File | Blob | string,
  maxWidth = 2400,
  maxHeight = 2400,
  quality = 0.9
): Promise<string> {
  return new Promise((resolve) => {
    let src = '';
    let isObjectUrl = false;

    if (typeof fileOrDataUrl === 'string') {
      src = fileOrDataUrl;
    } else {
      src = URL.createObjectURL(fileOrDataUrl);
      isObjectUrl = true;
    }

    const img = new Image();
    img.crossOrigin = 'anonymous';

    img.onload = () => {
      if (isObjectUrl) {
        URL.revokeObjectURL(src);
      }

      let width = img.naturalWidth || img.width;
      let height = img.naturalHeight || img.height;

      if (maxWidth > 0 && maxHeight > 0 && (width > maxWidth || height > maxHeight)) {
        const ratio = Math.min(maxWidth / width, maxHeight / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(typeof fileOrDataUrl === 'string' ? fileOrDataUrl : src);
        return;
      }

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, width, height);

      try {
        const webpData = canvas.toDataURL('image/webp', quality);
        if (webpData.startsWith('data:image/webp') && webpData.length < 950000) {
          resolve(webpData);
          return;
        }
        const balancedWebp = canvas.toDataURL('image/webp', 0.78);
        if (balancedWebp.startsWith('data:image/webp')) {
          resolve(balancedWebp);
          return;
        }
      } catch {
        // ignore
      }

      try {
        const jpegData = canvas.toDataURL('image/jpeg', quality);
        resolve(jpegData);
      } catch {
        resolve(typeof fileOrDataUrl === 'string' ? fileOrDataUrl : '');
      }
    };

    img.onerror = () => {
      if (isObjectUrl) {
        URL.revokeObjectURL(src);
      }
      resolve(typeof fileOrDataUrl === 'string' ? fileOrDataUrl : '');
    };

    img.src = src;
  });
}

/**
 * Compresses an image client-side to a WebP Blob while preserving exact aspect ratio and original dimensions
 * up to maxWidth/maxHeight (defaults to 2400px, quality 0.90) with zero cropping.
 */
export async function compressImageToBlob(
  fileOrBlobOrUrl: File | Blob | string,
  maxWidth = 2400,
  maxHeight = 2400,
  initialQuality = 0.9,
  maxBytes = 1024 * 1024
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    let src = '';
    let isObjectUrl = false;

    if (typeof fileOrBlobOrUrl === 'string') {
      src = fileOrBlobOrUrl;
    } else {
      src = URL.createObjectURL(fileOrBlobOrUrl);
      isObjectUrl = true;
    }

    const img = new Image();
    img.crossOrigin = 'anonymous';

    img.onload = async () => {
      if (isObjectUrl) {
        URL.revokeObjectURL(src);
      }

      let width = img.naturalWidth || img.width;
      let height = img.naturalHeight || img.height;

      if (maxWidth > 0 && maxHeight > 0 && (width > maxWidth || height > maxHeight)) {
        const ratio = Math.min(maxWidth / width, maxHeight / height);
        width = Math.max(1, Math.round(width * ratio));
        height = Math.max(1, Math.round(height * ratio));
      }

      const renderAndEncode = async (w: number, h: number, q: number): Promise<Blob | null> => {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, w, h);

        const webpBlob = await new Promise<Blob | null>((res) =>
          canvas.toBlob((blob) => res(blob), 'image/webp', q)
        );
        if (webpBlob && webpBlob.type.includes('webp')) {
          return webpBlob;
        }
        return await new Promise<Blob | null>((res) =>
          canvas.toBlob((blob) => res(blob), 'image/jpeg', q)
        );
      };

      let curW = width;
      let curH = height;
      let resultBlob = await renderAndEncode(curW, curH, initialQuality);

      const qualitySteps =
        initialQuality <= 0.82 ? [0.72, 0.62, 0.52] : [0.82, 0.72];
      for (const q of qualitySteps) {
        if (!resultBlob || resultBlob.size <= maxBytes) break;
        const candidate = await renderAndEncode(curW, curH, q);
        if (candidate && candidate.size < resultBlob.size) {
          resultBlob = candidate;
        }
      }

      const minDownscaleDim = maxWidth > 0 && maxWidth <= 512 ? 256 : 600;
      let resizePass = 0;
      while (resultBlob && resultBlob.size > maxBytes && resizePass < 3 && curW > minDownscaleDim) {
        curW = Math.max(minDownscaleDim, Math.round(curW * 0.85));
        curH = Math.max(1, Math.round(curH * 0.85));
        const candidate = await renderAndEncode(curW, curH, 0.72);
        if (candidate && candidate.size < resultBlob.size) {
          resultBlob = candidate;
        }
        resizePass++;
      }

      if (resultBlob) {
        resolve(resultBlob);
      } else {
        reject(new Error('Failed creating compressed image blob'));
      }
    };

    img.onerror = () => {
      if (isObjectUrl) {
        URL.revokeObjectURL(src);
      }
      reject(new Error('Failed loading image for compression'));
    };

    img.src = src;
  });
}
