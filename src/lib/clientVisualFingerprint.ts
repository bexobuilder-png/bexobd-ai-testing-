export interface SerializedClientVisualFingerprint {
  dhash_b64: string;
  center_dhash_b64: string;
  grid_rgb_b64: string;
  center_rgb_b64: string;
  hue_hist: number[];
}

export interface DecodedVisualFingerprint {
  dhash: Uint8Array;
  centerDhash: Uint8Array;
  gridRgb: Uint8Array;
  centerRgb: Uint8Array;
  hueHist: Float32Array;
}

const POPCOUNT_TABLE = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  let c = 0;
  let v = i;
  while (v) {
    c += v & 1;
    v >>= 1;
  }
  POPCOUNT_TABLE[i] = c;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function rgbaToGray9x8(rgba: Uint8ClampedArray): Uint8Array {
  const gray = new Uint8Array(72);
  for (let i = 0; i < 72; i++) {
    const r = rgba[i * 4];
    const g = rgba[i * 4 + 1];
    const b = rgba[i * 4 + 2];
    gray[i] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
  }
  return gray;
}

function rgbaToRgb(rgba: Uint8ClampedArray, count: number): Uint8Array {
  const rgb = new Uint8Array(count * 3);
  for (let i = 0; i < count; i++) {
    rgb[i * 3] = rgba[i * 4];
    rgb[i * 3 + 1] = rgba[i * 4 + 1];
    rgb[i * 3 + 2] = rgba[i * 4 + 2];
  }
  return rgb;
}

function computeDhashFrom9x8Gray(pixels: Uint8Array): Uint8Array {
  const hash = new Uint8Array(8);
  for (let y = 0; y < 8; y++) {
    let byte = 0;
    const rowOffset = y * 9;
    for (let x = 0; x < 8; x++) {
      if (pixels[rowOffset + x] > pixels[rowOffset + x + 1]) {
        byte |= 1 << (7 - x);
      }
    }
    hash[y] = byte;
  }
  return hash;
}

function computeHueHistogram(rgbPixels: Uint8Array): Float32Array {
  const hist = new Float32Array(13);
  const pixelCount = Math.floor(rgbPixels.length / 3);
  for (let i = 0; i < pixelCount; i++) {
    const r = rgbPixels[i * 3] / 255;
    const g = rgbPixels[i * 3 + 1] / 255;
    const b = rgbPixels[i * 3 + 2] / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    const l = (max + min) / 2;
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));

    if (s < 0.16) {
      hist[12] += 1;
    } else {
      let h = 0;
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
      else if (max === g) h = ((b - r) / d + 2) / 6;
      else h = ((r - g) / d + 4) / 6;
      const bin = Math.min(11, Math.max(0, Math.floor(h * 12)));
      hist[bin] += 1 + s;
    }
  }
  let norm = 0;
  for (let i = 0; i < hist.length; i++) norm += hist[i] * hist[i];
  const mag = Math.sqrt(norm) || 1;
  for (let i = 0; i < hist.length; i++) hist[i] /= mag;
  return hist;
}

function sampleRegion(
  img: HTMLImageElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  dw: number,
  dh: number
): Uint8ClampedArray {
  const canvas = document.createElement('canvas');
  canvas.width = dw;
  canvas.height = dh;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, dw, dh);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);
  return ctx.getImageData(0, 0, dw, dh).data;
}

/**
 * Compute the exact same perceptual fingerprint in the browser via <canvas>
 * as server-side sharp (dHash, center dHash, 8x8 RGB grid, 4x4 center RGB, 13-bin hue histogram).
 */
export async function computeClientVisualFingerprint(
  imageDataUrl: string
): Promise<SerializedClientVisualFingerprint | null> {
  if (!imageDataUrl || typeof document === 'undefined') return null;

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width || 0;
        const h = img.naturalHeight || img.height || 0;
        if (w < 8 || h < 8) {
          resolve(null);
          return;
        }

        const cropW = Math.max(8, Math.floor(w * 0.7));
        const cropH = Math.max(8, Math.floor(h * 0.7));
        const cropLeft = Math.max(0, Math.floor((w - cropW) / 2));
        const cropTop = Math.max(0, Math.floor((h - cropH) / 2));

        const fullGray = rgbaToGray9x8(sampleRegion(img, 0, 0, w, h, 9, 8));
        const centerGray = rgbaToGray9x8(sampleRegion(img, cropLeft, cropTop, cropW, cropH, 9, 8));
        const gridRgb = rgbaToRgb(sampleRegion(img, 0, 0, w, h, 8, 8), 64);
        const centerRgb = rgbaToRgb(sampleRegion(img, cropLeft, cropTop, cropW, cropH, 4, 4), 16);

        const dhash = computeDhashFrom9x8Gray(fullGray);
        const centerDhash = computeDhashFrom9x8Gray(centerGray);
        const hueHist = computeHueHistogram(centerRgb);

        resolve({
          dhash_b64: bytesToBase64(dhash),
          center_dhash_b64: bytesToBase64(centerDhash),
          grid_rgb_b64: bytesToBase64(gridRgb),
          center_rgb_b64: bytesToBase64(centerRgb),
          hue_hist: Array.from(hueHist, (v) => Math.round(v * 10000) / 10000),
        });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = imageDataUrl;
  });
}

export function decodeClientVisualFingerprint(row: any): DecodedVisualFingerprint | null {
  try {
    if (!row?.dhash_b64 || !row?.center_dhash_b64 || !row?.grid_rgb_b64 || !row?.center_rgb_b64) {
      return null;
    }
    const dhash = base64ToBytes(String(row.dhash_b64));
    const centerDhash = base64ToBytes(String(row.center_dhash_b64));
    const gridRgb = base64ToBytes(String(row.grid_rgb_b64));
    const centerRgb = base64ToBytes(String(row.center_rgb_b64));
    const hueArr = Array.isArray(row.hue_hist) ? row.hue_hist : [];
    const hueHist = new Float32Array(13);
    for (let i = 0; i < 13; i++) {
      hueHist[i] = Number(hueArr[i]) || 0;
    }
    if (dhash.length < 8 || centerDhash.length < 8) return null;
    return { dhash, centerDhash, gridRgb, centerRgb, hueHist };
  } catch {
    return null;
  }
}

export function dhashSimilarityBrowser(a: Uint8Array, b: Uint8Array): number {
  let diffBits = 0;
  for (let i = 0; i < 8; i++) {
    diffBits += POPCOUNT_TABLE[a[i] ^ b[i]];
  }
  return 1 - diffBits / 64;
}

export function rgbGridSimilarityBrowser(a: Uint8Array, b: Uint8Array): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let totalDiff = 0;
  for (let i = 0; i < len; i++) {
    totalDiff += Math.abs(a[i] - b[i]);
  }
  return 1 - totalDiff / (len * 255);
}

export function cosineSimBrowser(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) dot += a[i] * b[i];
  return Math.max(0, Math.min(1, dot));
}

export function scoreVisualMatchBrowser(
  query: DecodedVisualFingerprint,
  candidate: DecodedVisualFingerprint
): { score: number; dhashMatch: number } {
  const fullDhash = dhashSimilarityBrowser(query.dhash, candidate.dhash);
  const centerDhash = Math.max(
    dhashSimilarityBrowser(query.centerDhash, candidate.centerDhash),
    dhashSimilarityBrowser(query.dhash, candidate.centerDhash),
    dhashSimilarityBrowser(query.centerDhash, candidate.dhash)
  );
  const bestDhash = Math.max(fullDhash, centerDhash);
  const rgbFull = rgbGridSimilarityBrowser(query.gridRgb, candidate.gridRgb);
  const rgbCenter = rgbGridSimilarityBrowser(query.centerRgb, candidate.centerRgb);
  const hue = cosineSimBrowser(query.hueHist, candidate.hueHist);
  const score = bestDhash * 40 + rgbCenter * 24 + rgbFull * 18 + hue * 18;
  return {
    score: Math.round(score * 10) / 10,
    dhashMatch: Math.round(bestDhash * 100),
  };
}
