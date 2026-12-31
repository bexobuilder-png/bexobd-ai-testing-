import { toPng, toJpeg } from 'html-to-image';

const FALLBACK_PRODUCT_SVG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="m9 21 3-6 3 6"/></svg>`
  );

const imageDataUrlCache = new Map<string, string>();

function blobToDataUrl(blob: Blob): Promise<string | null> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      resolve(typeof reader.result === 'string' && reader.result.startsWith('data:image/') ? reader.result : null);
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
}

async function tryFetchBlobAsDataUrl(url: string, timeoutMs = 6000): Promise<string | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const response = await fetch(url, {
      mode: 'cors',
      credentials: 'omit',
      signal: controller.signal
    });
    clearTimeout(timer);

    if (!response.ok) return null;
    const blob = await response.blob();
    if (!blob || blob.size === 0 || (blob.type && !blob.type.startsWith('image/'))) {
      return null;
    }
    return await blobToDataUrl(blob);
  } catch {
    return null;
  }
}

function buildCandidateFetchUrls(rawSrc: string): string[] {
  const trimmed = rawSrc.trim();
  if (!trimmed) return [];

  const candidates: string[] = [];
  const addCandidate = (u: string) => {
    if (u && !candidates.includes(u)) candidates.push(u);
  };

  const toCfMedia = (u: string) => {
    const clean = u.trim();
    if (!clean) return '';
    if (clean.startsWith('/api/media/')) return clean;
    if (clean.includes('supabase.co/storage/v1/object/public/')) {
      try {
        const parsed = new URL(clean);
        const marker = '/storage/v1/object/public/';
        const idx = parsed.pathname.indexOf(marker);
        if (idx !== -1) {
          return `/api/media/product/sb/${parsed.pathname.slice(idx + marker.length)}`;
        }
      } catch {}
    }
    return `/api/media/product?url=${encodeURIComponent(clean)}`;
  };

  if (trimmed.includes('bexobd.com') || trimmed.includes('shopbasebd.com') || trimmed.includes('merrono.com')) {
    addCandidate(toCfMedia(trimmed));
    if (trimmed.includes('_L_')) {
      if (trimmed.endsWith('.jpeg')) {
        const jpgVariant = trimmed.replace(/\.jpeg$/i, '.jpg');
        addCandidate(toCfMedia(jpgVariant));
        addCandidate(toCfMedia(jpgVariant.replace('_L_', '_S_')));
      } else if (trimmed.endsWith('.jpg')) {
        addCandidate(toCfMedia(trimmed.replace('_L_', '_S_')));
      }
      addCandidate(toCfMedia(trimmed.replace('_L_', '_S_')));
    }
    addCandidate(trimmed);
  } else if (trimmed.includes('/api/media/')) {
    addCandidate(trimmed);
  } else {
    addCandidate(toCfMedia(trimmed));
    addCandidate(trimmed);
  }

  return candidates;
}

export async function fetchImageAsDataUrl(src: string, returnNullOnFail = false): Promise<string> {
  if (!src) return returnNullOnFail ? '' : FALLBACK_PRODUCT_SVG;
  const trimmed = src.trim();
  if (!trimmed) return returnNullOnFail ? '' : FALLBACK_PRODUCT_SVG;
  if (trimmed.startsWith('data:')) return trimmed;

  const cached = imageDataUrlCache.get(trimmed);
  if (cached) return cached;

  const candidates = buildCandidateFetchUrls(trimmed);
  for (const candidateUrl of candidates) {
    const dataUrl = await tryFetchBlobAsDataUrl(candidateUrl, 6000);
    if (dataUrl) {
      imageDataUrlCache.set(trimmed, dataUrl);
      return dataUrl;
    }
  }

  return returnNullOnFail ? '' : FALLBACK_PRODUCT_SVG;
}

/**
 * Preloads and caches invoice product/store images as base64 data URLs
 * so both on-screen rendering and HD image download display crisp images with zero CORS delay.
 */
export async function preloadInvoiceImagesAsDataUrls(
  urls: (string | undefined | null)[]
): Promise<Record<string, string>> {
  const uniqueUrls = Array.from(
    new Set(
      urls
        .map((u) => (typeof u === 'string' ? u.trim() : ''))
        .filter((u) => Boolean(u) && !u.startsWith('data:'))
    )
  );

  const resultMap: Record<string, string> = {};
  await Promise.all(
    uniqueUrls.map(async (url) => {
      const dataUrl = await fetchImageAsDataUrl(url, true);
      if (dataUrl && dataUrl.startsWith('data:image/')) {
        resultMap[url] = dataUrl;
      }
    })
  );
  return resultMap;
}

async function inlineAllImages(root: HTMLElement): Promise<void> {
  const images = Array.from(root.querySelectorAll('img'));
  await Promise.all(
    images.map(async (img) => {
      img.removeAttribute('crossorigin');
      img.removeAttribute('srcset');
      img.removeAttribute('loading');
      img.setAttribute('decoding', 'sync');

      const src = img.getAttribute('src') || '';
      if (!src) return;

      if (!src.startsWith('data:')) {
        const dataUrl = await fetchImageAsDataUrl(src, false);
        if (dataUrl) {
          img.setAttribute('src', dataUrl);
        }
      }

      try {
        if (typeof img.decode === 'function') {
          await img.decode();
        }
      } catch {
        // ignore decode error
      }
    })
  );
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64Data] = dataUrl.split(',');
  const mimeMatch = header.match(/data:([^;]+);base64/);
  const mimeType = mimeMatch ? mimeMatch[1] : 'image/png';
  const binary = atob(base64Data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

function prepareCleanInvoiceImageClone(sourceElement: HTMLElement, exportWidthPx = 820): HTMLElement {
  const clone = sourceElement.cloneNode(true) as HTMLElement;
  clone.removeAttribute('id');
  clone.classList.add('invoice-export-mode');

  clone.querySelectorAll('.no-print').forEach((node) => node.remove());

  clone.style.width = `${exportWidthPx}px`;
  clone.style.maxWidth = `${exportWidthPx}px`;
  clone.style.minWidth = `${exportWidthPx}px`;
  clone.style.margin = '0';
  clone.style.boxSizing = 'border-box';
  clone.style.backgroundColor = '#ffffff';
  clone.style.color = '#0f172a';
  clone.style.overflow = 'visible';
  clone.style.height = 'auto';

  return clone;
}

export type InvoiceImageFormat = 'png' | 'jpg';

let cachedFontEmbedCss: string | null = null;
let fontEmbedPromise: Promise<string | null> | null = null;

/**
 * Safely fetches & embeds Google Fonts CSS with base64 woff2 fonts for self-contained SVG/canvas export,
 * preventing html-to-image from reading cross-origin `document.styleSheets[i].cssRules` (SecurityError).
 */
async function getEmbeddedInvoiceFontCss(): Promise<string | null> {
  if (cachedFontEmbedCss !== null) return cachedFontEmbedCss;
  if (fontEmbedPromise) return fontEmbedPromise;

  fontEmbedPromise = (async () => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      const cssUrl =
        'https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@500;600;700;800;900&display=swap';
      const resp = await fetch(cssUrl, {
        mode: 'cors',
        credentials: 'omit',
        signal: controller.signal
      });
      clearTimeout(timer);
      if (!resp.ok) return null;

      let cssText = await resp.text();
      const urlMatches = Array.from(cssText.matchAll(/url\((['"]?)(https:\/\/[^)'"]+)\1\)/g));

      await Promise.all(
        urlMatches.map(async (match) => {
          const fullMatch = match[0];
          const fontUrl = match[2];
          try {
            const fController = new AbortController();
            const fTimer = setTimeout(() => fController.abort(), 2500);
            const fontResp = await fetch(fontUrl, {
              mode: 'cors',
              credentials: 'omit',
              signal: fController.signal
            });
            clearTimeout(fTimer);
            if (!fontResp.ok) return;
            const blob = await fontResp.blob();
            const dataUrl = await new Promise<string | null>((resolve) => {
              const reader = new FileReader();
              reader.onloadend = () =>
                resolve(typeof reader.result === 'string' ? reader.result : null);
              reader.onerror = () => resolve(null);
              reader.readAsDataURL(blob);
            });
            if (dataUrl) {
              cssText = cssText.split(fullMatch).join(`url(${dataUrl})`);
            }
          } catch {
            // ignore individual font subset fetch error
          }
        })
      );

      // Remove any un-inlined remote @font-face rules so SVG foreignObject stays 100% self-contained
      cssText = cssText.replace(/@font-face\s*\{[^}]*https?:\/\/[^}]*\}/gi, '').trim();
      cachedFontEmbedCss = cssText.includes('@font-face') ? cssText : '';
      return cachedFontEmbedCss;
    } catch {
      return null;
    }
  })();

  return fontEmbedPromise;
}

/**
 * Renders the invoice DOM into a crisp, high-resolution (2.5x pixelRatio) PNG or JPG Blob
 * at a fixed 820px reference-matched layout so nothing is ever clipped or blurry on mobile or desktop.
 */
export async function captureInvoiceImageBlob(
  sourceElement: HTMLElement,
  format: InvoiceImageFormat = 'png'
): Promise<{ blob: Blob; dataUrl: string; fileExt: InvoiceImageFormat; mimeType: string }> {
  const EXPORT_WIDTH = 820;

  const offscreenHost = document.createElement('div');
  offscreenHost.style.position = 'fixed';
  offscreenHost.style.left = '-12000px';
  offscreenHost.style.top = '0';
  offscreenHost.style.width = `${EXPORT_WIDTH}px`;
  offscreenHost.style.backgroundColor = '#ffffff';
  offscreenHost.style.color = '#0f172a';
  offscreenHost.style.zIndex = '-9999';
  offscreenHost.style.pointerEvents = 'none';
  offscreenHost.style.padding = '0';
  offscreenHost.style.margin = '0';

  const clone = prepareCleanInvoiceImageClone(sourceElement, EXPORT_WIDTH);
  offscreenHost.appendChild(clone);
  document.body.appendChild(offscreenHost);

  const htmlEl = document.documentElement;
  const wasDark = htmlEl.classList.contains('dark');

  try {
    if (wasDark) {
      htmlEl.classList.remove('dark');
    }

    const [, embeddedFontCss] = await Promise.all([
      inlineAllImages(clone),
      getEmbeddedInvoiceFontCss()
    ]);

    try {
      if ((document as any).fonts?.ready) {
        await Promise.race([
          (document as any).fonts.ready,
          new Promise((resolve) => setTimeout(resolve, 1500))
        ]);
      }
    } catch {
      // ignore font wait errors
    }

    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

    const rectHeight = Math.ceil(clone.getBoundingClientRect().height);
    const height = Math.max(clone.scrollHeight, clone.offsetHeight, rectHeight, 600);

    // Always supply either pre-embedded fontEmbedCSS OR skipFonts: true so html-to-image
    // NEVER scans document.styleSheets[].cssRules on cross-origin Google Fonts links.
    const fontOptions =
      embeddedFontCss && embeddedFontCss.length > 0
        ? { fontEmbedCSS: embeddedFontCss }
        : { skipFonts: true };

    const commonOptions = {
      width: EXPORT_WIDTH,
      height,
      pixelRatio: 2.5,
      backgroundColor: '#ffffff',
      cacheBust: true,
      ...fontOptions,
      style: {
        margin: '0',
        transform: 'none'
      }
    };

    const captureFn =
      format === 'jpg'
        ? (opts: any) => toJpeg(clone, { ...opts, quality: 0.96 })
        : (opts: any) => toPng(clone, opts);

    let dataUrl: string;
    try {
      dataUrl = await captureFn(commonOptions);
    } catch {
      dataUrl = await captureFn({
        width: EXPORT_WIDTH,
        height,
        pixelRatio: 2.5,
        backgroundColor: '#ffffff',
        skipFonts: true,
        style: { margin: '0', transform: 'none' }
      });
    }

    const blob = dataUrlToBlob(dataUrl);
    const mimeType = format === 'jpg' ? 'image/jpeg' : 'image/png';

    return {
      blob,
      dataUrl,
      fileExt: format,
      mimeType
    };
  } finally {
    if (wasDark && !htmlEl.classList.contains('dark')) {
      htmlEl.classList.add('dark');
    }
    if (offscreenHost.parentNode) {
      offscreenHost.parentNode.removeChild(offscreenHost);
    }
  }
}

/**
 * Directly downloads the full invoice as a High-Resolution HD PNG or JPG image.
 */
export async function downloadInvoiceImage(
  sourceElement: HTMLElement,
  invoiceNumber: string,
  format: InvoiceImageFormat = 'png'
): Promise<void> {
  const { blob, fileExt } = await captureInvoiceImageBlob(sourceElement, format);
  const safeName = String(invoiceNumber || 'Invoice').replace(/[^a-zA-Z0-9_-]/g, '');
  const fileName = `Invoice-${safeName}.${fileExt}`;

  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = fileName;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();

  setTimeout(() => {
    if (link.parentNode) {
      link.parentNode.removeChild(link);
    }
    URL.revokeObjectURL(blobUrl);
  }, 2000);
}

/**
 * Downloads the HD PNG invoice and invokes Web Share API (sharing the actual image file if supported, or verification link).
 */
export async function shareInvoiceImage(
  sourceElement: HTMLElement,
  invoiceNumber: string,
  customerName: string,
  verificationUrl: string
): Promise<'shared' | 'downloaded'> {
  const { blob, fileExt, mimeType } = await captureInvoiceImageBlob(sourceElement, 'png');
  const safeName = String(invoiceNumber || 'Invoice').replace(/[^a-zA-Z0-9_-]/g, '');
  const fileName = `Invoice-${safeName}.${fileExt}`;

  // Always download first so the user gets the image saved on device/gallery
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = fileName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    if (link.parentNode) link.parentNode.removeChild(link);
    URL.revokeObjectURL(blobUrl);
  }, 2000);

  if (typeof navigator !== 'undefined' && navigator.share) {
    try {
      const file = new File([blob], fileName, { type: mimeType });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: `ইনভয়েস ${invoiceNumber}`,
          text: `${customerName} - ইনভয়েস ${invoiceNumber}`,
          files: [file]
        });
        return 'shared';
      } else {
        await navigator.share({
          title: `ইনভয়েস ${invoiceNumber}`,
          text: `${customerName} - ইনভয়েস ${invoiceNumber}`,
          url: verificationUrl
        });
        return 'shared';
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        console.warn('Share fallback:', err);
      }
    }
  }

  return 'downloaded';
}
