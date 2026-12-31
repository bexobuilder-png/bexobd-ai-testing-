import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Search,
  Image as ImageIcon,
  Pencil,
  Upload,
  X,
  ArrowRight,
  PackageOpen,
  Loader2,
  ShoppingCart,
  AlertCircle
} from 'lucide-react';
import {
  searchProductsInDatabase,
  AdminProductItem,
  DEFAULT_PRODUCTS_PAGE_SIZE
} from '../../lib/productsService';
import { CatalogProduct, toBengaliNumber } from '../../data/categoryCatalog';
import QuickOrderModal from './QuickOrderModal';
import { getThumbnailProductImageUrl, handleHdImageError } from '../../lib/imageOptimizer';
import { buildProductPath } from '../../lib/productSlug';
import { getCachedSiteSocialSettings } from '../../lib/siteSettingsService';
import { supabase } from '../../lib/supabase';
import { hydrateProductsWithResellerPricesIfSignedIn } from '../../lib/cloudflareCatalogClient';
import {
  computeClientVisualFingerprint,
  decodeClientVisualFingerprint,
  scoreVisualMatchBrowser,
  type SerializedClientVisualFingerprint
} from '../../lib/clientVisualFingerprint';

interface ProductAdvancedSearchProps {
  initialQuery?: string;
  initialType?: 'name' | 'sku' | 'image';
  onAddToCart?: (product: CatalogProduct) => void;
  onProductNavigate?: () => void;
  syncUrl?: boolean;
}

/**
 * Extract meaningful product tokens from an uploaded image filename,
 * ignoring generic camera / WhatsApp / screenshot names.
 */
function extractMeaningfulFilenameKeyword(filename: string): string {
  const base = filename.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
  if (!base) return '';

  const genericTokens = new Set([
    'img', 'image', 'photo', 'pic', 'picture', 'screenshot', 'screen', 'shot',
    'whatsapp', 'wa', 'dsc', 'cam', 'camera', 'received', 'fb', 'download',
    'untitled', 'file', 'media', 'pxl', 'mvimg', 'vid', 'export', 'edited',
    'copy', 'new', 'final', 'snap', 'saved'
  ]);

  const tokens = base
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => {
      const lower = t.toLowerCase();
      if (!t || t.length < 2) return false;
      if (/^\d+$/.test(t)) return false; // pure timestamps/numbers
      if (/^wa\d+$/i.test(t) || /^img\d+$/i.test(t)) return false;
      if (genericTokens.has(lower)) return false;
      return true;
    });

  return tokens.join(' ').trim();
}

async function compressImageFileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      try {
        const maxDim = 280;
        let width = img.naturalWidth || img.width || maxDim;
        let height = img.naturalHeight || img.height || maxDim;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.max(16, Math.round(width * ratio));
          height = Math.max(16, Math.round(height * ratio));
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new Error('Canvas 2D context unavailable');
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        URL.revokeObjectURL(objectUrl);
        resolve(dataUrl);
      } catch {
        URL.revokeObjectURL(objectUrl);
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('ছবি পড়া যায়নি।'));
        reader.readAsDataURL(file);
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('ছবি পড়া যায়নি।'));
      reader.readAsDataURL(file);
    };

    img.src = objectUrl;
  });
}

function BarcodeIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <rect x="2" y="4" width="2" height="16" rx="0.5" />
      <rect x="6" y="4" width="1.2" height="16" rx="0.4" />
      <rect x="9" y="4" width="2.4" height="16" rx="0.5" />
      <rect x="13" y="4" width="1.2" height="16" rx="0.4" />
      <rect x="16" y="4" width="2" height="16" rx="0.5" />
      <rect x="20" y="4" width="2" height="16" rx="0.5" />
    </svg>
  );
}

function BlueCubeIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M12 2.5L20 7V17L12 21.5L4 17V7L12 2.5Z" fill="#0b57d0" />
      <path d="M12 2.5L20 7L12 11.5L4 7L12 2.5Z" fill="#4f8ef7" />
      <path d="M12 11.5L20 7V17L12 21.5V11.5Z" fill="#0842a0" />
      <path d="M12 11.5L4 7V17L12 21.5V11.5Z" fill="#1a73e8" />
    </svg>
  );
}

function BarcodeScannerIllustration() {
  return (
    <svg
      viewBox="0 0 280 175"
      className="w-56 sm:w-64 h-auto mx-auto select-none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="bexoScanOval" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#e8f0fe" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#dbeafe" stopOpacity="0.7" />
        </linearGradient>
        <linearGradient id="bexoScannerBody" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#2563eb" />
          <stop offset="60%" stopColor="#0b46b5" />
          <stop offset="100%" stopColor="#072f7d" />
        </linearGradient>
        <linearGradient id="bexoScannerTop" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#60a5fa" />
          <stop offset="100%" stopColor="#2563eb" />
        </linearGradient>
        <linearGradient id="bexoLaserBeam" x1="1" y1="0.5" x2="0" y2="0.5">
          <stop offset="0%" stopColor="#ef4444" stopOpacity="0.85" />
          <stop offset="55%" stopColor="#ef4444" stopOpacity="0.32" />
          <stop offset="100%" stopColor="#ef4444" stopOpacity="0.04" />
        </linearGradient>
      </defs>

      {/* Soft Oval Backdrop */}
      <ellipse cx="140" cy="96" rx="112" ry="62" fill="url(#bexoScanOval)" className="dark:opacity-15" />

      {/* Decorative Soft Blue Leaves (Left) */}
      <g opacity="0.72">
        <path d="M40 138 C32 118, 38 96, 52 84 C54 102, 48 122, 40 138Z" fill="#93c5fd" />
        <path d="M46 142 C46 122, 58 106, 70 100 C66 116, 58 130, 46 142Z" fill="#bfdbfe" />
        <path d="M36 140 C24 126, 22 108, 30 96 C36 108, 38 126, 36 140Z" fill="#bfdbfe" />
      </g>

      {/* Barcode Bars */}
      <g fill="#0b3d91" className="dark:fill-sky-400">
        <rect x="66" y="48" width="5" height="84" rx="1" />
        <rect x="75" y="48" width="2.5" height="84" rx="0.8" />
        <rect x="81" y="48" width="7" height="84" rx="1" />
        <rect x="92" y="48" width="3" height="84" rx="0.8" />
        <rect x="99" y="48" width="5.5" height="84" rx="1" />
        <rect x="108" y="48" width="2.5" height="84" rx="0.8" />
        <rect x="114" y="48" width="8" height="84" rx="1" />
        <rect x="126" y="48" width="3" height="84" rx="0.8" />
        <rect x="133" y="48" width="5.5" height="84" rx="1" />
        <rect x="142" y="48" width="3" height="84" rx="0.8" />
      </g>

      {/* Crimson Laser Beam Cone & Crisp Scan Line */}
      <polygon points="164,66 60,79 60,104 164,84" fill="url(#bexoLaserBeam)" />
      <line x1="60" y1="88" x2="165" y2="75" stroke="#ef4444" strokeWidth="2.8" strokeLinecap="round" />

      {/* Top-right Sparkle Motion Ticks */}
      <g stroke="#2563eb" strokeWidth="2.6" strokeLinecap="round" className="dark:stroke-sky-400">
        <line x1="216" y1="26" x2="221" y2="16" />
        <line x1="226" y1="32" x2="237" y2="26" />
        <line x1="230" y1="42" x2="241" y2="41" />
      </g>

      {/* 3D Handheld Barcode Scanner */}
      <g>
        {/* Handle */}
        <path
          d="M196 84 L217 89 L207 148 C206 153, 200 156, 194 155 L186 153 C181 152, 179 147, 180 142 L196 84 Z"
          fill="url(#bexoScannerBody)"
        />
        {/* Trigger Accent */}
        <path d="M189 96 L183 108 L188 111 L194 98 Z" fill="#1e3a8a" />
        {/* Head */}
        <path
          d="M161 52 L212 63 C221 65, 226 73, 223 82 L219 92 L162 84 L161 52 Z"
          fill="url(#bexoScannerBody)"
        />
        {/* Top Blue Highlight */}
        <path
          d="M163 50 L209 60 C216 62, 221 66, 221 71 L163 60 Z"
          fill="url(#bexoScannerTop)"
        />
        {/* Red Scanner Lens Window */}
        <rect x="157" y="55" width="7" height="30" rx="3" fill="#072f7d" />
        <rect x="159" y="61" width="3.5" height="19" rx="1.5" fill="#f87171" />
        {/* Gloss Streak */}
        <line x1="176" y1="62" x2="206" y2="69" stroke="#93c5fd" strokeWidth="2.5" strokeLinecap="round" opacity="0.65" />
      </g>
    </svg>
  );
}

function ImageSearchIllustration() {
  return (
    <svg
      viewBox="0 0 280 175"
      className="w-56 sm:w-64 h-auto mx-auto select-none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="bexoImgOval" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#e8f0fe" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#dbeafe" stopOpacity="0.7" />
        </linearGradient>
        <linearGradient id="bexoLensGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#2563eb" />
          <stop offset="100%" stopColor="#073180" />
        </linearGradient>
      </defs>

      {/* Soft Oval Backdrop */}
      <ellipse cx="140" cy="96" rx="112" ry="62" fill="url(#bexoImgOval)" className="dark:opacity-15" />

      {/* Decorative Soft Blue Leaves (Left) */}
      <g opacity="0.72">
        <path d="M40 138 C32 118, 38 96, 52 84 C54 102, 48 122, 40 138Z" fill="#93c5fd" />
        <path d="M46 142 C46 122, 58 106, 70 100 C66 116, 58 130, 46 142Z" fill="#bfdbfe" />
      </g>

      {/* Product Photo Frame Card */}
      <rect x="74" y="42" width="96" height="92" rx="12" fill="#ffffff" stroke="#0b46b5" strokeWidth="3" className="dark:fill-zinc-900 dark:stroke-sky-400" />
      {/* Corner Scan Brackets */}
      <path d="M84 56 V50 H92 M152 50 H160 V56 M84 118 V124 H92 M152 124 H160 V118" stroke="#1d4ed8" strokeWidth="2.5" strokeLinecap="round" fill="none" />
      {/* Sun & Mountain Product Image Silhouette */}
      <circle cx="102" cy="70" r="8" fill="#60a5fa" />
      <path d="M86 114 L108 86 L124 104 L138 90 L158 114 Z" fill="#0b46b5" opacity="0.88" />
      {/* Crimson Visual Scan Line */}
      <line x1="78" y1="88" x2="166" y2="88" stroke="#ef4444" strokeWidth="2.5" strokeLinecap="round" />

      {/* Top-right Sparkle Motion Ticks */}
      <g stroke="#2563eb" strokeWidth="2.6" strokeLinecap="round" className="dark:stroke-sky-400">
        <line x1="212" y1="28" x2="217" y2="18" />
        <line x1="222" y1="34" x2="233" y2="28" />
        <line x1="226" y1="44" x2="237" y2="43" />
      </g>

      {/* Magnifying Lens Overlay */}
      <g>
        <line x1="184" y1="106" x2="210" y2="136" stroke="url(#bexoLensGrad)" strokeWidth="13" strokeLinecap="round" />
        <circle cx="164" cy="82" r="29" fill="#eff6ff" fillOpacity="0.65" stroke="url(#bexoLensGrad)" strokeWidth="6" />
        <path d="M150 68 A 20 20 0 0 1 174 66" stroke="#93c5fd" strokeWidth="2.5" strokeLinecap="round" fill="none" />
      </g>
    </svg>
  );
}

export default function ProductAdvancedSearch({
  initialQuery = '',
  initialType = 'name',
  onAddToCart,
  onProductNavigate,
  syncUrl = false
}: ProductAdvancedSearchProps) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Active Tab: 'image' | 'name' | 'sku'
  const [activeTab, setActiveTab] = useState<'image' | 'name' | 'sku'>(initialType);

  // Input states
  const [nameInput, setNameInput] = useState(initialType === 'name' ? initialQuery : '');
  const [skuInput, setSkuInput] = useState(initialType === 'sku' ? initialQuery : '');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string>('');
  const [imageKeyword, setImageKeyword] = useState<string>('');
  const [isDragging, setIsDragging] = useState(false);

  // Results and loading states
  const [results, setResults] = useState<AdminProductItem[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [searchPage, setSearchPage] = useState(1);
  const [hasMoreResults, setHasMoreResults] = useState(false);
  const [totalResultCount, setTotalResultCount] = useState(0);
  const [hasSearched, setHasSearched] = useState(false);
  const [isSimilarFallback, setIsSimilarFallback] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [inputValidationMsg, setInputValidationMsg] = useState<string | null>(null);

  // Quick order modal state
  const [selectedProductForOrder, setSelectedProductForOrder] = useState<CatalogProduct | null>(null);

  // Cleanup object URL on unmount or replacement
  useEffect(() => {
    return () => {
      if (imagePreview && imagePreview.startsWith('blob:')) {
        URL.revokeObjectURL(imagePreview);
      }
    };
  }, [imagePreview]);

  // Automatically search when initialQuery or initialType changes from URL params
  useEffect(() => {
    setActiveTab(initialType);
    if (initialType === 'name') setNameInput(initialQuery);
    if (initialType === 'sku') setSkuInput(initialQuery);
    if (initialQuery.trim()) {
      executeSearch(initialType, initialQuery.trim());
    } else if (syncUrl) {
      setHasSearched(false);
      setResults([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery, initialType, syncUrl]);

  useEffect(() => {
    const handleProductsUpdated = () => {
      if (!hasSearched) return;
      if (activeTab === 'name' && nameInput.trim()) {
        executeSearch('name', nameInput.trim());
      } else if (activeTab === 'sku' && skuInput.trim()) {
        executeSearch('sku', skuInput.trim());
      }
    };
    window.addEventListener('bexo_products_updated', handleProductsUpdated);
    return () => {
      window.removeEventListener('bexo_products_updated', handleProductsUpdated);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasSearched, activeTab, nameInput, skuInput]);

  const handleTabSwitch = (nextTab: 'image' | 'name' | 'sku') => {
    setActiveTab(nextTab);
    setInputValidationMsg(null);
    setSearchError(null);
    // Reset results view when switching search modes unless keeping current tab
    if (nextTab !== activeTab) {
      setHasSearched(false);
      setResults([]);
    }
  };

  const processSelectedFile = (file: File) => {
    if (!file.type.startsWith('image/')) {
      setInputValidationMsg('অনুগ্রহ করে একটি সঠিক ছবি (JPG, PNG বা WEBP) নির্বাচন করুন।');
      return;
    }
    if (imagePreview && imagePreview.startsWith('blob:')) {
      URL.revokeObjectURL(imagePreview);
    }
    setInputValidationMsg(null);
    setImageFile(file);
    const url = URL.createObjectURL(file);
    setImagePreview(url);

    // Only prefill keyword if filename holds genuine product terms
    const meaningful = extractMeaningfulFilenameKeyword(file.name);
    setImageKeyword(meaningful);
  };

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processSelectedFile(file);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      processSelectedFile(file);
    }
  };

  const handleClearImage = () => {
    if (imagePreview && imagePreview.startsWith('blob:')) {
      URL.revokeObjectURL(imagePreview);
    }
    setImageFile(null);
    setImagePreview('');
    setImageKeyword('');
    setInputValidationMsg(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const runBrowserVisualHashFallback = async (
    clientFp: SerializedClientVisualFingerprint | null,
    cleanHint: string,
    fileName: string
  ): Promise<AdminProductItem[] | null> => {
    return null; // Egress guard: never download product hashes directly from Supabase; worker visual-search only.
    const queryFp = decodeClientVisualFingerprint(clientFp);
    if (!queryFp) return null;

    try {
      const { data: hashRows, error: hashErr } = await supabase
        .from('product_visual_hashes')
        .select('product_id, image_url, dhash_b64, center_dhash_b64, grid_rgb_b64, center_rgb_b64, hue_hist, search_text, image_tokens')
        .limit(2000);

      if (hashErr || !Array.isArray(hashRows) || hashRows.length === 0) {
        return null;
      }

      const fileBase = fileName.replace(/\.[^/.]+$/, '').toLowerCase().trim();
      const kwTokens = cleanHint.toLowerCase().split(/\s+/).filter((t) => t.length >= 2);
      const scored: Array<{ id: string; score: number; dhashMatch: number }> = [];

      for (const row of hashRows) {
        const candidateFp = decodeClientVisualFingerprint(row);
        if (!candidateFp || !row.product_id) continue;
        let { score, dhashMatch } = scoreVisualMatchBrowser(queryFp, candidateFp);
        const searchText = String(row.search_text || '').toLowerCase();
        const imageTokens = String(row.image_tokens || '').toLowerCase();
        if (fileBase.length >= 5 && imageTokens.includes(fileBase)) {
          score += 40;
        }
        const kwHits = kwTokens.filter((tk) => searchText.includes(tk)).length;
        if (kwTokens.length > 0 && kwHits > 0) {
          score += (kwHits / kwTokens.length) * 30;
        }
        if ((score >= 70 && dhashMatch >= 58) || dhashMatch >= 78 || (kwHits > 0 && score >= 62)) {
          scored.push({ id: String(row.product_id), score, dhashMatch });
        }
      }

      scored.sort((a, b) => b.score - a.score);
      const topIds = scored.slice(0, 16).map((s) => s.id);
      if (topIds.length === 0) return [];

      const { data: prodRows, error: prodErr } = await supabase
        .from('products')
        .select('id, name, slug, code, description, category_id, category_name, image_url, gallery, regular_price, unit, rating, stock_quantity, stock_status, sizes, colors, is_active, is_new, is_boosting, is_top_selling, sort_order, created_at, updated_at')
        .in('id', topIds)
        .eq('is_active', true);

      if (prodErr || !Array.isArray(prodRows)) return null;
      const hydratedRows = await hydrateProductsWithResellerPricesIfSignedIn(prodRows);
      const byId = new Map<string, any>();
      for (const p of hydratedRows) {
        byId.set(String(p.id), {
          ...p,
          reseller_price: Number(p.reseller_price || 0),
          main_category_id: p.category_id || 'general',
          main_category_name: p.category_name || 'সাধারণ',
          subcategory_id: p.category_id || 'general',
          subcategory_name: p.category_name || 'সাধারণ'
        });
      }
      return topIds.map((id) => byId.get(id)).filter(Boolean) as AdminProductItem[];
    } catch {
      return null;
    }
  };

  // Server-backed Perceptual Visual + Browser Fallback Image Search (100% live Supabase records)
  const executeVisualImageSearch = async (): Promise<{ products: AdminProductItem[]; usedSimilar: boolean }> => {
    const cleanHint = imageKeyword.trim();

    if (imageFile) {
      const imageData = await compressImageFileToDataUrl(imageFile);
      const queryFingerprint = await computeClientVisualFingerprint(imageData);
      const derivedFileHint = extractMeaningfulFilenameKeyword(imageFile.name || '');
      const fallbackKeyword = cleanHint || derivedFileHint;

      let apiPayload: any = null;
      let apiSucceeded = false;

      try {
        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), 14000);
        try {
          const response = await fetch('/api/products/visual-search', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              imageData,
              keyword: cleanHint,
              fileName: imageFile.name || '',
              queryFingerprint
            })
          });

          const contentType = (response.headers.get('content-type') || '').toLowerCase();
          if (contentType.includes('application/json')) {
            apiPayload = await response.json().catch(() => null);
            if (response.ok && apiPayload?.success && Array.isArray(apiPayload.products)) {
              apiSucceeded = true;
            }
          }
        } finally {
          window.clearTimeout(timeoutId);
        }
      } catch (fetchErr) {
        console.warn('Visual search API unreachable, trying fallback:', fetchErr);
      }

      if (apiSucceeded) {
        if (apiPayload.products.length > 0) {
          return { products: apiPayload.products as AdminProductItem[], usedSimilar: false };
        }
        if (cleanHint) {
          const { products, error } = await searchProductsInDatabase({
            type: 'image',
            query: cleanHint
          });
          if (error) throw new Error(error);
          return { products: products || [], usedSimilar: true };
        }
        return { products: [], usedSimilar: false };
      }

      // Fallback 1: Match client perceptual fingerprint directly against Supabase visual hashes
      const hashFallback = await runBrowserVisualHashFallback(
        queryFingerprint,
        cleanHint,
        imageFile.name || ''
      );
      if (hashFallback && hashFallback.length > 0) {
        return { products: hashFallback, usedSimilar: false };
      }

      // Fallback 2: Search Supabase catalog by user keyword or meaningful filename hint
      if (fallbackKeyword) {
        const { products, error } = await searchProductsInDatabase({
          type: 'image',
          query: fallbackKeyword
        });
        if (!error && Array.isArray(products) && products.length > 0) {
          return { products, usedSimilar: true };
        }
      }

      throw new Error(
        apiPayload?.error ||
          'ছবি দিয়ে সরাসরি সার্চ সার্ভিসটি এখন সাময়িকভাবে ব্যস্ত রয়েছে। প্রোডাক্টের ধরন বা নাম লিখে আবার চেষ্টা করুন।'
      );
    }

    if (cleanHint) {
      const { products, error } = await searchProductsInDatabase({
        type: 'image',
        query: cleanHint
      });
      if (error) throw new Error(error);
      return { products: products || [], usedSimilar: false };
    }

    return { products: [], usedSimilar: false };
  };

  // Execute search directly on Supabase database
  const executeSearch = async (
    type: 'image' | 'name' | 'sku',
    queryStr: string,
    pageToLoad = 1,
    append = false
  ) => {
    const trimmed = queryStr.trim();

    if (type === 'name' && !trimmed) {
      setInputValidationMsg('অনুগ্রহ করে প্রোডাক্টের নাম লিখুন।');
      return;
    }
    if (type === 'sku' && !trimmed) {
      setInputValidationMsg('অনুগ্রহ করে প্রোডাক্ট SKU কোড লিখুন।');
      return;
    }
    if (type === 'image' && !imageFile && !trimmed) {
      setInputValidationMsg('অনুগ্রহ করে প্রোডাক্টের একটি ছবি আপলোড করুন অথবা ধরন লিখুন।');
      return;
    }

    setInputValidationMsg(null);
    if (append) setIsLoadingMore(true);
    else setIsSearching(true);
    setSearchError(null);
    setHasSearched(true);

    try {
      if (type === 'image') {
        const { products: matchedProducts, usedSimilar } = await executeVisualImageSearch();
        setResults(matchedProducts);
        setSearchPage(1);
        setHasMoreResults(false);
        setTotalResultCount(matchedProducts.length);
        setIsSimilarFallback(usedSimilar);
      } else {
        const { products, totalCount, hasMore, isSimilarFallback: similarUsed, error } = await searchProductsInDatabase({
          type,
          query: trimmed,
          page: pageToLoad,
          pageSize: DEFAULT_PRODUCTS_PAGE_SIZE
        });

        if (error) {
          setSearchError(error);
          if (!append) setResults([]);
        } else {
          setResults((prev) => (append ? [...prev, ...(products || [])] : (products || [])));
          setSearchPage(pageToLoad);
          setHasMoreResults(Boolean(hasMore));
          setTotalResultCount(totalCount ?? (products || []).length);
          if (!append) setIsSimilarFallback(Boolean(similarUsed));
        }
      }
    } catch (err: any) {
      console.error('Search execution failed:', err);
      const msg = typeof err?.message === 'string' && err.message.trim()
        ? err.message.trim()
        : 'সার্চ করতে সমস্যা হয়েছে, অনুগ্রহ করে আবার চেষ্টা করুন।';
      setSearchError(msg);
      if (!append) setResults([]);
    } finally {
      setIsSearching(false);
      setIsLoadingMore(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (activeTab === 'name') {
      const trimmed = nameInput.trim();
      if (syncUrl && trimmed) {
        const curQ = (searchParams.get('search') || '').trim();
        const curT = searchParams.get('type') || 'name';
        if (curQ !== trimmed || curT !== 'name') {
          setSearchParams(prev => {
            const next = new URLSearchParams(prev);
            next.set('filter', 'search');
            next.set('type', 'name');
            next.set('search', trimmed);
            return next;
          });
        }
      }
      executeSearch('name', nameInput);
    } else if (activeTab === 'sku') {
      const trimmed = skuInput.trim();
      if (syncUrl && trimmed) {
        const curQ = (searchParams.get('search') || '').trim();
        const curT = searchParams.get('type') || 'name';
        if (curQ !== trimmed || curT !== 'sku') {
          setSearchParams(prev => {
            const next = new URLSearchParams(prev);
            next.set('filter', 'search');
            next.set('type', 'sku');
            next.set('search', trimmed);
            return next;
          });
        }
      }
      executeSearch('sku', skuInput);
    } else if (activeTab === 'image') {
      executeSearch('image', imageKeyword);
    }
  };

  // Convert AdminProductItem to CatalogProduct for Cart / QuickOrderModal
  const adaptToCatalogProduct = (p: AdminProductItem): CatalogProduct => {
    return {
      id: p.id,
      name: p.name,
      code: p.code || '',
      categoryId: p.main_category_id || 'general',
      subcategoryId: p.subcategory_id || 'general',
      subcategoryName: p.subcategory_name || 'সাধারণ',
      categoryName: p.main_category_name || 'সাধারণ',
      reseller_price: p.reseller_price,
      regular_price: p.regular_price,
      stock_status: p.stock_status as any,
      stock_count: p.stock_quantity || 100,
      image_url: p.image_url,
      gallery: Array.isArray(p.gallery) && p.gallery.length > 0 ? p.gallery : [p.image_url],
      description: p.description || '',
      sizes: Array.isArray(p.sizes) ? p.sizes : [],
      colors: Array.isArray(p.colors)
        ? p.colors.map((c) => String(c || '').trim()).filter((c) => Boolean(c) && c.toLowerCase() !== 'default')
        : [],
      is_verified: p.is_verified ?? true,
      unit: p.unit || 'পিস',
      rating: p.rating != null && Number(p.rating) > 0 ? Number(p.rating) : 0,
      delivery_inside: p.delivery_inside ?? getCachedSiteSocialSettings().delivery_dhaka,
      delivery_outside: p.delivery_outside ?? getCachedSiteSocialSettings().delivery_outside,
      created_at: p.created_at
    };
  };

  const handleProductNavigate = (product: { id: string; name: string }) => {
    onProductNavigate?.();
    navigate(buildProductPath(product, true));
  };

  const handleResetSearch = () => {
    setHasSearched(false);
    setResults([]);
    setSearchError(null);
    setInputValidationMsg(null);
    if (activeTab === 'name') setNameInput('');
    if (activeTab === 'sku') setSkuInput('');
    if (activeTab === 'image') handleClearImage();
    if (syncUrl) {
      setSearchParams(
        prev => {
          const next = new URLSearchParams(prev);
          next.set('filter', 'search');
          next.delete('search');
          return next;
        },
        { replace: true }
      );
    }
  };

  return (
    <div className="w-full max-w-4xl mx-auto space-y-5">
      {/* Main Unified Search Card (Matches BexoBD Blue/White Visual System) */}
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl overflow-hidden">
        {/* Top 3-Tab Strip */}
        <div
          role="tablist"
          aria-label="প্রোডাক্ট সার্চ অপশন"
          className="grid grid-cols-3 border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'image'}
            onClick={() => handleTabSwitch('image')}
            className={`py-3.5 px-2 text-center text-xs sm:text-sm transition-colors relative cursor-pointer ${
              activeTab === 'image'
                ? 'text-[#c2410c] dark:text-orange-400 font-semibold'
                : 'text-zinc-600 dark:text-zinc-400 font-medium hover:text-zinc-900 dark:hover:text-zinc-200'
            }`}
          >
            <span>ছবি দিয়ে সার্চ</span>
            {activeTab === 'image' && (
              <span className="absolute bottom-0 left-1/2 -translate-x-1/2 h-[2px] w-4/5 max-w-[140px] bg-[#c2410c] dark:bg-orange-400" />
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'name'}
            onClick={() => handleTabSwitch('name')}
            className={`py-3.5 px-2 text-center text-xs sm:text-sm transition-colors relative cursor-pointer ${
              activeTab === 'name'
                ? 'text-[#c2410c] dark:text-orange-400 font-semibold'
                : 'text-zinc-600 dark:text-zinc-400 font-medium hover:text-zinc-900 dark:hover:text-zinc-200'
            }`}
          >
            <span>নাম দিয়ে সার্চ</span>
            {activeTab === 'name' && (
              <span className="absolute bottom-0 left-1/2 -translate-x-1/2 h-[2px] w-4/5 max-w-[140px] bg-[#c2410c] dark:bg-orange-400" />
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'sku'}
            onClick={() => handleTabSwitch('sku')}
            className={`py-3.5 px-2 text-center text-xs sm:text-sm transition-colors relative cursor-pointer ${
              activeTab === 'sku'
                ? 'text-[#c2410c] dark:text-orange-400 font-semibold'
                : 'text-zinc-600 dark:text-zinc-400 font-medium hover:text-zinc-900 dark:hover:text-zinc-200'
            }`}
          >
            <span>SKU দিয়ে সার্চ</span>
            {activeTab === 'sku' && (
              <span className="absolute bottom-0 left-1/2 -translate-x-1/2 h-[2px] w-4/5 max-w-[140px] bg-[#c2410c] dark:bg-orange-400" />
            )}
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-4 sm:p-6">
          {/* TAB 1: ছবি দিয়ে সার্চ */}
          {activeTab === 'image' && (
            <div className="space-y-4">
              <div>
                <label className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100 mb-2.5">
                  <ImageIcon className="w-4 h-4 text-[#c2410c] dark:text-orange-400 shrink-0" strokeWidth={1.5} />
                  <span>প্রোডাক্টের ছবি</span>
                </label>

                {imagePreview ? (
                  <div className="flex items-center gap-3.5 p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                    <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-[10px] overflow-hidden border border-zinc-200 dark:border-zinc-700 shrink-0 bg-white flex items-center justify-center">
                      <img src={imagePreview} alt="Search Preview" className="w-full h-full object-contain" />
                    </div>
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                        {imageFile?.name || 'সিলেক্টেড ছবি'}
                      </p>
                      <input
                        type="text"
                        value={imageKeyword}
                        onChange={(e) => {
                          setImageKeyword(e.target.value);
                          if (inputValidationMsg) setInputValidationMsg(null);
                        }}
                        placeholder="প্রোডাক্টের নাম বা ধরন লিখুন (ঐচ্ছিক)"
                        className="w-full px-3 py-2 text-xs rounded-[10px] border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-hidden focus:border-[#c2410c]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleClearImage}
                      className="p-2 text-zinc-500 hover:text-rose-600 dark:text-zinc-400 dark:hover:text-rose-400 rounded-lg transition-colors cursor-pointer shrink-0"
                      title="ছবি বাদ দিন"
                    >
                      <X className="w-4 h-4" strokeWidth={1.5} />
                    </button>
                  </div>
                ) : (
                  <label
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDragging(true);
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={handleDrop}
                    className={`flex flex-col items-center justify-center rounded-xl p-5 sm:p-6 cursor-pointer border border-dashed transition-colors group ${
                      isDragging
                        ? 'bg-orange-50/70 dark:bg-orange-950/30 border-[#c2410c]'
                        : 'bg-zinc-50 dark:bg-zinc-900/75 border-zinc-300 dark:border-zinc-700 hover:border-[#c2410c] hover:bg-orange-50/30 dark:hover:bg-zinc-900'
                    }`}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleImageChange}
                      className="hidden"
                    />
                    <div className="w-11 h-11 rounded-[10px] bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 text-[#c2410c] dark:text-orange-400 flex items-center justify-center mb-2.5 transition-colors">
                      <Upload className="w-5 h-5" strokeWidth={1.5} />
                    </div>
                    <p className="text-xs sm:text-sm font-semibold text-zinc-900 dark:text-zinc-200 text-center">
                      ছবি আপলোড করুন অথবা এখানে ড্রপ করুন
                    </p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1 text-center">
                      JPG, PNG, WEBP ফরম্যাট সমর্থিত
                    </p>
                  </label>
                )}
              </div>

              {inputValidationMsg && (
                <p className="text-xs font-medium text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                  <span>{inputValidationMsg}</span>
                </p>
              )}

              <button
                type="submit"
                disabled={isSearching}
                className="w-full py-3 sm:py-3.5 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] transition-colors cursor-pointer text-sm inline-flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {isSearching ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                    <span>ছবি দিয়ে খোঁজা হচ্ছে...</span>
                  </>
                ) : (
                  <>
                    <Search className="w-4 h-4" strokeWidth={1.5} />
                    <span>এখনই খুঁজুন</span>
                  </>
                )}
              </button>
            </div>
          )}

          {/* TAB 2: নাম দিয়ে সার্চ */}
          {activeTab === 'name' && (
            <div className="space-y-3.5">
              <div>
                <label className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100 mb-2">
                  <Pencil className="w-4 h-4 text-[#c2410c] dark:text-orange-400 shrink-0" strokeWidth={1.5} />
                  <span>প্রোডাক্ট নাম</span>
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={nameInput}
                    onChange={(e) => {
                      setNameInput(e.target.value);
                      if (inputValidationMsg) setInputValidationMsg(null);
                    }}
                    placeholder="প্রোডাক্টের নাম লিখুন"
                    autoFocus
                    className="w-full px-4 py-3 pr-10 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 focus:border-[#c2410c] focus:bg-white dark:focus:bg-zinc-950 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-hidden text-sm transition-colors"
                  />
                  {nameInput && (
                    <button
                      type="button"
                      onClick={() => setNameInput('')}
                      aria-label="লেখা মুছুন"
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
                    >
                      <X className="w-4 h-4" strokeWidth={1.5} />
                    </button>
                  )}
                </div>
              </div>

              {inputValidationMsg && (
                <p className="text-xs font-medium text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                  <span>{inputValidationMsg}</span>
                </p>
              )}

              <button
                type="submit"
                disabled={isSearching}
                className="w-full py-3 sm:py-3.5 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] transition-colors cursor-pointer text-sm inline-flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {isSearching ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                    <span>সার্চ হচ্ছে...</span>
                  </>
                ) : (
                  <>
                    <Search className="w-4 h-4" strokeWidth={1.5} />
                    <span>এখনই খুঁজুন</span>
                  </>
                )}
              </button>
            </div>
          )}

          {/* TAB 3: SKU দিয়ে সার্চ */}
          {activeTab === 'sku' && (
            <div className="space-y-3.5">
              <div>
                <label className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100 mb-2">
                  <BarcodeIcon className="w-4 h-4 text-[#c2410c] dark:text-orange-400 shrink-0" />
                  <span>প্রোডাক্ট SKU</span>
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={skuInput}
                    onChange={(e) => {
                      setSkuInput(e.target.value);
                      if (inputValidationMsg) setInputValidationMsg(null);
                    }}
                    placeholder="SKU কোড লিখুন"
                    autoFocus
                    className="w-full px-4 py-3 pr-10 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 focus:border-[#c2410c] focus:bg-white dark:focus:bg-zinc-950 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-hidden text-sm transition-colors"
                  />
                  {skuInput && (
                    <button
                      type="button"
                      onClick={() => setSkuInput('')}
                      aria-label="SKU মুছুন"
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
                    >
                      <X className="w-4 h-4" strokeWidth={1.5} />
                    </button>
                  )}
                </div>
              </div>

              {inputValidationMsg && (
                <p className="text-xs font-medium text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                  <span>{inputValidationMsg}</span>
                </p>
              )}

              <button
                type="submit"
                disabled={isSearching}
                className="w-full py-3 sm:py-3.5 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] transition-colors cursor-pointer text-sm inline-flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {isSearching ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                    <span>SKU খোঁজা হচ্ছে...</span>
                  </>
                ) : (
                  <>
                    <Search className="w-4 h-4" strokeWidth={1.5} />
                    <span>এখনই খুঁজুন</span>
                  </>
                )}
              </button>
            </div>
          )}
        </form>

        {/* Idle Guidance Block inside Card */}
        {!hasSearched && !isSearching && (
          <div className="px-5 pt-2 pb-6 sm:pb-8 text-center">
            {activeTab === 'image' ? (
              <>
                <ImageSearchIllustration />
                <h3 className="mt-2 text-lg sm:text-xl font-bold text-zinc-900 dark:text-white tracking-tight">
                  ছবি দিয়ে সার্চ করুন
                </h3>
                <p className="mt-1 text-xs sm:text-sm font-normal text-zinc-600 dark:text-zinc-400 max-w-xs mx-auto">
                  প্রোডাক্টের ছবি আপলোড করে সহজেই খুঁজে নিন।
                </p>
              </>
            ) : activeTab === 'sku' ? (
              <>
                <BarcodeScannerIllustration />
                <h3 className="mt-2 text-lg sm:text-xl font-bold text-zinc-900 dark:text-white tracking-tight">
                  SKU দিয়ে সার্চ করুন
                </h3>
                <p className="mt-1 text-xs sm:text-sm font-normal text-zinc-600 dark:text-zinc-400 max-w-xs mx-auto">
                  সঠিক SKU দিয়ে আপনার প্রোডাক্ট খুঁজে নিন।
                </p>
              </>
            ) : (
              <>
                <BarcodeScannerIllustration />
                <h3 className="mt-2 text-lg sm:text-xl font-bold text-zinc-900 dark:text-white tracking-tight">
                  প্রোডাক্ট নাম দিয়ে খুঁজুন
                </h3>
                <p className="mt-1 text-xs sm:text-sm font-normal text-zinc-600 dark:text-zinc-400 max-w-xs mx-auto">
                  আপনার পছন্দের প্রোডাক্ট সহজেই খুঁজে নিন।
                </p>
              </>
            )}

            {/* Bottom Divider */}
            <div className="mt-5 flex items-center justify-center gap-3 max-w-xs mx-auto">
              <div className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800" />
              <BlueCubeIcon className="w-5 h-5 shrink-0" />
              <div className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800" />
            </div>
          </div>
        )}
      </div>

      {/* Real-time Database Search Results Section */}
      {(hasSearched || isSearching) && (
        <div className="space-y-4">
          {/* Results Counter Header */}
          {hasSearched && !isSearching && (
            <div className="flex items-center justify-between px-1">
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex flex-wrap items-center gap-2">
                <span>সার্চ ফলাফল</span>
                <span className="text-xs px-2.5 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 font-semibold tabular-nums">
                  {toBengaliNumber(totalResultCount || results.length)} টি প্রোডাক্ট
                </span>
                {isSimilarFallback && results.length > 0 && (
                  <span className="text-[11px] px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60 font-semibold">
                    কাছাকাছি ও অনুরূপ ফলাফল
                  </span>
                )}
              </h3>
              <button
                type="button"
                onClick={handleResetSearch}
                className="text-xs font-semibold text-[#c2410c] dark:text-orange-400 hover:underline cursor-pointer"
              >
                নতুন সার্চ করুন
              </button>
            </div>
          )}

          {/* Database Error State */}
          {!isSearching && searchError && (
            <div className="bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 rounded-xl p-4 text-xs sm:text-sm text-rose-700 dark:text-rose-300 flex items-center gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
              <span>{searchError}</span>
            </div>
          )}

          {/* Searching Loading Skeletons */}
          {isSearching && (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 sm:gap-4">
              {[1, 2, 3, 4].map((n) => (
                <div
                  key={n}
                  className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3"
                >
                  <div className="aspect-square bg-zinc-100 dark:bg-zinc-800 rounded-lg mb-3" />
                  <div className="h-4 bg-zinc-100 dark:bg-zinc-800 rounded w-3/4 mb-2" />
                  <div className="h-3 bg-zinc-100 dark:bg-zinc-800 rounded w-1/2" />
                </div>
              ))}
            </div>
          )}

          {/* Search Results Grid */}
          {!isSearching && hasSearched && results.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 sm:gap-4 items-start">
              {results.map((product) => {
                const profit = Math.max(0, product.regular_price - product.reseller_price);
                const isStockOut =
                  product.stock_status === 'out_of_stock' ||
                  (product.stock_status as any) === 'stockout' ||
                  (product.stock_quantity !== undefined && product.stock_quantity <= 0);

                return (
                  <div
                    key={product.id}
                    id={`search-item-${product.id}`}
                    onClick={() => handleProductNavigate(product)}
                    className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden hover:border-[#c2410c]/50 transition-colors flex flex-col group cursor-pointer"
                    title="এই প্রোডাক্টের বিস্তারিত দেখতে ক্লিক করুন"
                  >
                    {/* Thumbnail Image */}
                    <div className="relative overflow-hidden bg-zinc-50 dark:bg-zinc-950">
                      <img
                        src={getThumbnailProductImageUrl(product.image_url, 500)}
                        alt={product.name}
                        className="w-full h-auto block"
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        onError={handleHdImageError}
                      />

                      {/* Stock Status Tag */}
                      <div className="absolute top-2 left-2">
                        {isStockOut ? (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-zinc-900/90 text-white">
                            স্টক আউট
                          </span>
                        ) : (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-emerald-600 text-white">
                            ইন স্টক
                          </span>
                        )}
                      </div>

                      {/* SKU Code Tag */}
                      {product.code && (
                        <div className="absolute top-2 right-2">
                          <span className="text-[9.5px] font-mono font-semibold px-1.5 py-0.5 rounded-md bg-zinc-900/90 text-white tabular-nums">
                            {product.code}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Body Content */}
                    <div className="p-3 flex-1 flex flex-col justify-between">
                      <div>
                        <h4 className="text-xs sm:text-sm font-semibold text-zinc-900 dark:text-white line-clamp-2 group-hover:text-[#c2410c] dark:group-hover:text-orange-400 transition-colors">
                          {product.name}
                        </h4>
                        {(() => {
                          const validColors = (product.colors || []).filter(c => c && c.toLowerCase() !== 'default');
                          if (validColors.length === 0) return null;
                          return (
                            <div className="flex flex-wrap items-center gap-1 mt-1.5">
                              {validColors.slice(0, 3).map((clr, idx) => (
                                <span
                                  key={`${product.id}-sc-${idx}`}
                                  className="px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700 text-[9.5px] font-medium"
                                >
                                  {clr}
                                </span>
                              ))}
                              {validColors.length > 3 && (
                                <span className="text-[9.5px] text-zinc-400 font-medium tabular-nums">
                                  +{toBengaliNumber(validColors.length - 3)}
                                </span>
                              )}
                            </div>
                          );
                        })()}

                        <div className="mt-2 flex items-baseline justify-between gap-1 flex-wrap tabular-nums">
                          <div>
                            <span className="text-[10px] text-zinc-400 block">হোলসেল রেট</span>
                            <span className="text-xs sm:text-sm font-bold text-[#c2410c] dark:text-orange-400">
                              ৳{toBengaliNumber(product.reseller_price)}
                            </span>
                          </div>
                          <div className="text-right">
                            <span className="text-[10px] text-zinc-400 block">কাস্টমার প্রাইস</span>
                            <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                              ৳{toBengaliNumber(product.regular_price)}
                            </span>
                          </div>
                        </div>

                        <div className="mt-1.5 pt-1.5 border-t border-zinc-100 dark:border-zinc-800 text-[11px] text-zinc-500 dark:text-zinc-400 flex items-center justify-between tabular-nums">
                          <span>আপনার লাভ:</span>
                          <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                            +৳{toBengaliNumber(profit)}
                          </span>
                        </div>
                      </div>

                      <div className="mt-3 pt-2 flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleProductNavigate(product);
                          }}
                          className="flex-1 py-1.5 bg-zinc-100 dark:bg-zinc-800 hover:bg-[#c2410c] hover:text-white dark:hover:bg-[#c2410c] text-zinc-800 dark:text-zinc-200 font-semibold rounded-[8px] text-[11px] transition-colors flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <span>বিস্তারিত</span>
                          <ArrowRight className="w-3 h-3" strokeWidth={1.5} />
                        </button>
                        {onAddToCart && !isStockOut && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onAddToCart(adaptToCatalogProduct(product));
                            }}
                            title="কার্টে যোগ করুন"
                            className="p-1.5 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[8px] transition-colors cursor-pointer shrink-0"
                          >
                            <ShoppingCart className="w-3.5 h-3.5" strokeWidth={1.5} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {!isSearching && hasSearched && hasMoreResults && activeTab !== 'image' && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                disabled={isLoadingMore}
                onClick={() => executeSearch(activeTab, activeTab === 'name' ? nameInput : skuInput, searchPage + 1, true)}
                className="px-6 py-2.5 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold text-xs sm:text-sm cursor-pointer disabled:opacity-60 transition-colors"
              >
                {isLoadingMore ? 'লোড হচ্ছে...' : 'আরও প্রোডাক্ট দেখুন'}
              </button>
            </div>
          )}

          {/* No Results Found */}
          {!isSearching && hasSearched && !searchError && results.length === 0 && (
            <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-7 sm:p-10 text-center">
              <div className="w-12 h-12 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[#c2410c] dark:text-orange-400 flex items-center justify-center mx-auto mb-3">
                <PackageOpen className="w-6 h-6" strokeWidth={1.5} />
              </div>
              <h4 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100">
                কোনো প্রোডাক্ট পাওয়া যায়নি
              </h4>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 max-w-sm mx-auto">
                অনুগ্রহ করে সঠিক নাম, SKU কোড অথবা প্রোডাক্টের স্পষ্ট ছবি দিয়ে আবার চেষ্টা করুন।
              </p>
            </div>
          )}
        </div>
      )}

      {/* Quick Order Modal */}
      {selectedProductForOrder && (
        <QuickOrderModal
          product={selectedProductForOrder}
          isOpen={Boolean(selectedProductForOrder)}
          onClose={() => setSelectedProductForOrder(null)}
          onOrderSuccess={() => {
            setSelectedProductForOrder(null);
          }}
        />
      )}
    </div>
  );
}
