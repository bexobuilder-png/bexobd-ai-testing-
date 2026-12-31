let cachedSharpFn: any | null | undefined;

async function getSharpInstance(): Promise<any | null> {
  if (cachedSharpFn !== undefined) return cachedSharpFn;
  try {
    const mod = await import('sharp');
    const fn = mod.default || mod;
    if (fn && typeof fn.cache === 'function') {
      fn.cache(false);
    }
    if (fn && typeof fn.concurrency === 'function') {
      fn.concurrency(1);
    }
    cachedSharpFn = fn;
  } catch (err: any) {
    console.warn('[VisualFingerprint] Optional sharp module unavailable:', err?.message || err);
    cachedSharpFn = null;
  }
  return cachedSharpFn;
}

export interface VisualFingerprint {
  dhash: Uint8Array;
  centerDhash: Uint8Array;
  gridRgb: Uint8Array;
  centerRgb: Uint8Array;
  hueHist: Float32Array;
}

export interface SerializedVisualEntry {
  id: string;
  image_url: string;
  dhash_b64: string;
  center_dhash_b64: string;
  grid_rgb_b64: string;
  center_rgb_b64: string;
  hue_hist: number[];
  search_text: string;
  image_tokens: string;
}

export interface ProductVisualHashRow {
  product_id: string;
  image_url: string;
  dhash_b64: string;
  center_dhash_b64: string;
  grid_rgb_b64: string;
  center_rgb_b64: string;
  hue_hist: number[];
  search_text: string;
  image_tokens: string;
  updated_at: string;
}

export function decodeVisualFingerprintRow(row: any): VisualFingerprint | null {
  try {
    if (!row?.dhash_b64 || !row?.center_dhash_b64 || !row?.grid_rgb_b64 || !row?.center_rgb_b64) {
      return null;
    }
    const dhash = new Uint8Array(Buffer.from(String(row.dhash_b64), 'base64'));
    const centerDhash = new Uint8Array(Buffer.from(String(row.center_dhash_b64), 'base64'));
    const gridRgb = new Uint8Array(Buffer.from(String(row.grid_rgb_b64), 'base64'));
    const centerRgb = new Uint8Array(Buffer.from(String(row.center_rgb_b64), 'base64'));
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

export function serializeVisualEntry(
  productId: string,
  imageUrl: string,
  fp: VisualFingerprint,
  searchText: string,
  imageTokens: string
): SerializedVisualEntry {
  return {
    id: productId,
    image_url: imageUrl,
    dhash_b64: Buffer.from(fp.dhash).toString('base64'),
    center_dhash_b64: Buffer.from(fp.centerDhash).toString('base64'),
    grid_rgb_b64: Buffer.from(fp.gridRgb).toString('base64'),
    center_rgb_b64: Buffer.from(fp.centerRgb).toString('base64'),
    hue_hist: Array.from(fp.hueHist, (v) => Math.round(v * 10000) / 10000),
    search_text: searchText,
    image_tokens: imageTokens,
  };
}

export function buildVisualHashRecord(
  productId: string,
  imageUrl: string,
  fp: VisualFingerprint,
  searchText: string,
  imageTokens?: string
): ProductVisualHashRow {
  const serialized = serializeVisualEntry(
    productId,
    imageUrl,
    fp,
    searchText,
    imageTokens ?? imageUrl.toLowerCase()
  );
  return {
    product_id: serialized.id,
    image_url: serialized.image_url,
    dhash_b64: serialized.dhash_b64,
    center_dhash_b64: serialized.center_dhash_b64,
    grid_rgb_b64: serialized.grid_rgb_b64,
    center_rgb_b64: serialized.center_rgb_b64,
    hue_hist: serialized.hue_hist,
    search_text: serialized.search_text,
    image_tokens: serialized.image_tokens,
    updated_at: new Date().toISOString(),
  };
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
  // 12 hue bins + 1 neutral (low saturation) bin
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

export async function computeVisualFingerprintFromBuffer(buffer: Buffer): Promise<VisualFingerprint | null> {
  try {
    const sharpFn = await getSharpInstance();
    if (!sharpFn) return null;
    const base = sharpFn(buffer, { limitInputPixels: 25_000_000 }).rotate();
    const meta = await base.metadata();
    const width = meta.width || 0;
    const height = meta.height || 0;
    if (width < 8 || height < 8) return null;

    // 1. Full 9x8 grayscale for dHash
    const fullGray = await base
      .clone()
      .resize(9, 8, { fit: 'fill' })
      .grayscale()
      .raw()
      .toBuffer();

    // 2. Center 70% crop 9x8 grayscale for screenshot/cropped-photo robustness
    const cropW = Math.max(8, Math.floor(width * 0.7));
    const cropH = Math.max(8, Math.floor(height * 0.7));
    const cropLeft = Math.max(0, Math.floor((width - cropW) / 2));
    const cropTop = Math.max(0, Math.floor((height - cropH) / 2));
    const centerGray = await base
      .clone()
      .extract({ left: cropLeft, top: cropTop, width: cropW, height: cropH })
      .resize(9, 8, { fit: 'fill' })
      .grayscale()
      .raw()
      .toBuffer();

    // 3. 8x8 spatial sRGB
    const gridRgbBuf = await base
      .clone()
      .resize(8, 8, { fit: 'fill' })
      .removeAlpha()
      .toColorspace('srgb')
      .raw()
      .toBuffer();

    // 4. Center 4x4 foreground sRGB + hue distribution
    const centerRgbBuf = await base
      .clone()
      .extract({ left: cropLeft, top: cropTop, width: cropW, height: cropH })
      .resize(4, 4, { fit: 'fill' })
      .removeAlpha()
      .toColorspace('srgb')
      .raw()
      .toBuffer();

    return {
      dhash: computeDhashFrom9x8Gray(new Uint8Array(fullGray)),
      centerDhash: computeDhashFrom9x8Gray(new Uint8Array(centerGray)),
      gridRgb: new Uint8Array(gridRgbBuf),
      centerRgb: new Uint8Array(centerRgbBuf),
      hueHist: computeHueHistogram(new Uint8Array(centerRgbBuf)),
    };
  } catch {
    return null;
  }
}

export async function fetchProductVisualFingerprint(url: string): Promise<VisualFingerprint | null> {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  try {
    const resp = await fetch(url, {
      signal: AbortSignal.timeout(4500),
      headers: { 'User-Agent': 'BexoBD-VisualSearch/1.0' },
    });
    if (!resp.ok) return null;
    const arrBuf = await resp.arrayBuffer();
    return computeVisualFingerprintFromBuffer(Buffer.from(arrBuf));
  } catch {
    return null;
  }
}
