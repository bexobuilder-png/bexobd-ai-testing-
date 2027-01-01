import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { CatalogProduct, toBengaliNumber } from '../../data/categoryCatalog';
import {
  X,
  Check,
  Copy,
  Star,
  Plus,
  Clock,
  CheckCircle2,
  Users,
  Download,
  ShieldCheck,
  ShoppingBasket,
  ChevronLeft,
  ChevronRight,
  Images,
  Video,
  ExternalLink
} from 'lucide-react';
import {
  downloadHdProductImage,
  getHdProductImageUrl,
  getPostImageUrl,
  handleHdImageError
} from '../../lib/imageOptimizer';
import {
  INITIAL_DELIVERY_CHARGE_SETTINGS,
  type DeliveryChargeSettings
} from '../../lib/deliveryChargeService';
import {
  AdminProductItem,
  areProductsSameBatch,
  fetchProductBatchSiblings,
  fetchPublicProductByIdOrSlug,
  getCachedProducts,
} from '../../lib/productsService';
import { isSupabaseConfigured } from '../../lib/supabase';
import { buildProductPath } from '../../lib/productSlug';
import { GlassButton } from '@/components/liquid-glass';

function parseModalVideoDescription(rawDesc?: string | null): {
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

interface PostDetailsModalProps {
  product: CatalogProduct;
  initialImageIndex?: number | null;
  onClose: () => void;
  isFavorite?: boolean;
  onToggleFavorite?: (product: CatalogProduct) => void;
  deliverySettings?: DeliveryChargeSettings;
}

export default function PostDetailsModal({
  product: initialProduct,
  initialImageIndex = null,
  onClose,
  isFavorite = false,
  onToggleFavorite,
  deliverySettings = INITIAL_DELIVERY_CHARGE_SETTINGS
}: PostDetailsModalProps) {
  const navigate = useNavigate();
  const [hydratedDetail, setHydratedDetail] = useState<AdminProductItem | null>(null);
  const [copied, setCopied] = useState(false);
  const [downloadingAll, setDownloadingAll] = useState(false);
  const [downloadingIndex, setDownloadingIndex] = useState<number | null>(null);
  const [zoomedImageIndex, setZoomedImageIndex] = useState<number | null>(
    typeof initialImageIndex === 'number' && initialImageIndex >= 0 ? initialImageIndex : null
  );
  const [zoomLoaded, setZoomLoaded] = useState(false);
  const [zoomFailed, setZoomFailed] = useState(false);
  const [liveSiblings, setLiveSiblings] = useState<AdminProductItem[]>([]);
  const touchStartXRef = React.useRef<number | null>(null);

  const product = useMemo<CatalogProduct>(() => {
    if (!hydratedDetail || hydratedDetail.id !== initialProduct.id) return initialProduct;
    return {
      ...initialProduct,
      description: hydratedDetail.description || initialProduct.description,
      gallery:
        Array.isArray(hydratedDetail.gallery) && hydratedDetail.gallery.length > 0
          ? hydratedDetail.gallery
          : initialProduct.gallery,
      image_url: hydratedDetail.image_url || initialProduct.image_url,
    };
  }, [initialProduct, hydratedDetail]);

  useEffect(() => {
    let active = true;
    const needsDetail =
      !initialProduct.description ||
      !Array.isArray(initialProduct.gallery) ||
      initialProduct.gallery.length === 0;
    if (!needsDetail || !initialProduct.id) {
      setHydratedDetail(null);
      return;
    }
    fetchPublicProductByIdOrSlug(initialProduct.id)
      .then(({ product: fetched }) => {
        if (active && fetched && fetched.id === initialProduct.id) {
          setHydratedDetail(fetched);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [initialProduct.id, initialProduct.description, initialProduct.gallery]);

  const images = useMemo(() => {
    const list: string[] = [];
    if (product.image_url && typeof product.image_url === 'string' && product.image_url.trim()) {
      list.push(getHdProductImageUrl(product.image_url.trim()));
    }
    if (Array.isArray(product.gallery) && product.gallery.length > 0) {
      product.gallery.forEach((img) => {
        if (img && typeof img === 'string' && img.trim()) {
          const hd = getHdProductImageUrl(img.trim());
          if (hd && !list.includes(hd)) {
            list.push(hd);
          }
        }
      });
    }
    return list;
  }, [product]);

  // Lock background page scroll & keyboard navigation (Escape / ArrowLeft / ArrowRight)
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (zoomedImageIndex !== null) {
          setZoomedImageIndex(null);
        } else {
          onClose();
        }
      } else if (zoomedImageIndex !== null && images.length > 1) {
        if (e.key === 'ArrowLeft') {
          setZoomedImageIndex((prev) =>
            prev !== null ? (prev > 0 ? prev - 1 : images.length - 1) : 0
          );
        } else if (e.key === 'ArrowRight') {
          setZoomedImageIndex((prev) =>
            prev !== null ? (prev < images.length - 1 ? prev + 1 : 0) : 0
          );
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose, zoomedImageIndex, images.length]);

  useEffect(() => {
    if (zoomedImageIndex === null) return;
    setZoomLoaded(false);
    setZoomFailed(false);
    if (typeof Image === 'undefined' || images.length <= 1) return;
    const prevIdx = zoomedImageIndex > 0 ? zoomedImageIndex - 1 : images.length - 1;
    const nextIdx = zoomedImageIndex < images.length - 1 ? zoomedImageIndex + 1 : 0;
    [images[prevIdx], images[nextIdx]].filter(Boolean).forEach((u) => {
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.src = u;
    });
  }, [zoomedImageIndex, images]);

  // Fetch sibling variant products from Supabase if this post has multiple photos
  useEffect(() => {
    let isMounted = true;
    if (images.length <= 1 || !isSupabaseConfigured()) {
      setLiveSiblings([]);
      return;
    }

    const fetchSiblings = async () => {
      try {
        const siblings = await fetchProductBatchSiblings(product);
        if (Array.isArray(siblings) && isMounted) {
          setLiveSiblings(siblings as unknown as AdminProductItem[]);
        }
      } catch (err) {
        console.warn('Sibling variant fetch note:', err);
      }
    };

    fetchSiblings();
    return () => {
      isMounted = false;
    };
  }, [product.id, product.name, images.length]);

  // Map each photo URL in this post to its exact real product record (grouped member_products first, then sibling rows)
  const siblingByImageUrl = useMemo(() => {
    const map = new Map<string, { id: string; name: string; code?: string }>();
    if (Array.isArray(product.member_products)) {
      for (const m of product.member_products) {
        if (!m?.id || !m?.image_url) continue;
        const hdUrl = getHdProductImageUrl(m.image_url);
        if (hdUrl && !map.has(hdUrl)) {
          map.set(hdUrl, { id: m.id, name: m.name || product.name, code: m.code });
        }
      }
    }
    const candidates = [...getCachedProducts(), ...liveSiblings];
    for (const item of candidates) {
      if (!item?.id || !item?.image_url) continue;
      if (areProductsSameBatch(product, item)) {
        const hdUrl = getHdProductImageUrl(item.image_url);
        if (hdUrl && !map.has(hdUrl)) {
          map.set(hdUrl, { id: item.id, name: item.name || product.name, code: item.code });
        }
      }
    }

    return map;
  }, [product, liveSiblings]);

  const profit = Math.max(0, (product.regular_price || 0) - (product.reseller_price || 0));
  const rawRating = Number(product.rating);
  const ratingValue = !Number.isNaN(rawRating) && rawRating > 0
    ? Math.min(5, Math.max(1, Math.round(rawRating)))
    : 5;
  const availableColors = useMemo(
    () =>
      (Array.isArray(product.colors) ? product.colors : [])
        .map((c) => String(c || '').trim())
        .filter((c) => Boolean(c) && c.toLowerCase() !== 'default'),
    [product.colors]
  );

  const formattedDate = useMemo(() => {
    if (!product.created_at) return null;
    const d = new Date(product.created_at);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleDateString('bn-BD');
  }, [product.created_at]);

  const categoryLabel = product.subcategoryName || product.categoryName || '';

  const handleCopyMarketing = async (p: CatalogProduct, e: React.MouseEvent) => {
    e.stopPropagation();
    const inside = deliverySettings.dhaka_city_charge;
    const subDhaka = deliverySettings.sub_dhaka_charge;
    const outside = deliverySettings.outside_dhaka_charge;
    const cleanColors = (Array.isArray(p.colors) ? p.colors : [])
      .map((c) => String(c || '').trim())
      .filter((c) => Boolean(c) && c.toLowerCase() !== 'default');
    const variantLines = [
      p.sizes && p.sizes.length > 0 ? `📏 সাইজ এভেইলেবল: ${p.sizes.join(', ')}` : '',
      cleanColors.length > 0 ? `🎨 কালার ভ্যারিয়েন্ট: ${cleanColors.join(', ')}` : ''
    ]
      .filter(Boolean)
      .join('\n');

    const { cleanDescription } = parseModalVideoDescription(p.description);
    const text = [
      `🔥 ${p.name}${p.code ? `\n📦 প্রোডাক্ট কোড: ${p.code}` : ''}`,
      `💰 কাস্টমার অফার প্রাইজ: ৳${p.regular_price}\n(রিসেলার হোলসেল রেট: ৳${p.reseller_price} | মার্জিন: ৳${profit}, ডেলিভারি চার্জ বাদে নিট লাভ)`,
      `✨ বিবরণ ও বৈশিষ্ট্য:\n${cleanDescription || 'উন্নত মানের প্রিমিয়াম কালেকশন।'}`,
      variantLines,
      `🚚 ডেলিভারি চার্জ:\n• ঢাকা সিটি: ৳${toBengaliNumber(inside)}\n• ঢাকার আশেপাশে (সাব-ঢাকা): ৳${toBengaliNumber(subDhaka)}\n• ঢাকার বাইরে: ৳${toBengaliNumber(outside)}`,
      `🛒 অর্ডার কনফার্ম করতে কাস্টমারের নাম, সম্পূর্ণ ঠিকানা ও মোবাইল নম্বর সহ মেসেজ করুন!`
    ]
      .filter(Boolean)
      .join('\n\n');

    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadAll = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (downloadingAll || images.length === 0) return;
    setDownloadingAll(true);
    try {
      for (let i = 0; i < images.length; i++) {
        await downloadHdProductImage(images[i]);
        await new Promise((r) => setTimeout(r, 220));
      }
    } finally {
      setDownloadingAll(false);
    }
  };

  const handleDownloadSingle = async (imgUrl: string, idx: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (downloadingIndex === idx) return;
    setDownloadingIndex(idx);
    try {
      await downloadHdProductImage(imgUrl);
    } finally {
      setDownloadingIndex(null);
    }
  };

  const handleOrderCardClick = (imgUrl: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const matched = siblingByImageUrl.get(imgUrl);
    const targetProduct = matched || { id: product.id, name: product.name };
    onClose();
    navigate(buildProductPath(targetProduct, true), {
      state: { selectedImage: imgUrl }
    });
  };

  return (
    <div
      className="fixed inset-0 z-[100] overflow-y-auto bg-zinc-950/75"
      onClick={onClose}
    >
      <div className="min-h-screen p-2 sm:p-6 md:p-8 flex flex-col items-center justify-center">
        <div
          className="w-full max-w-2xl bg-white dark:bg-[#111113] rounded-2xl overflow-hidden shadow-xl border border-zinc-200 dark:border-zinc-800 flex flex-col my-auto"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="flex items-center justify-between p-4 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-full bg-white dark:bg-zinc-950 border border-[#104b98] dark:border-sky-500 flex items-center justify-center shrink-0">
                <span className="font-bold italic text-[10.5px] tracking-tighter leading-none select-none">
                  <span className="text-[#e51b23]">Bexo</span>
                  <span className="text-[#104b98] dark:text-sky-400">Bd</span>
                </span>
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-50 truncate">
                    বেক্সো বিডি রিসেলার-প্লেস
                  </h3>
                  <CheckCircle2 className="w-4 h-4 text-[#104b98] dark:text-sky-400 shrink-0" strokeWidth={1.75} />
                </div>
                <div className="flex items-center gap-2 text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 font-medium">
                  {formattedDate && (
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" strokeWidth={1.5} />
                      {formattedDate}
                    </span>
                  )}
                  {categoryLabel && (
                    <span className="inline-flex items-center gap-1 text-[#104b98] dark:text-sky-400 font-semibold truncate">
                      <Users className="w-3 h-3 shrink-0" strokeWidth={1.5} />
                      <span className="truncate">{categoryLabel}</span>
                    </span>
                  )}
                </div>
              </div>
            </div>
            <GlassButton
              type="button"
              onClick={onClose}
              className="p-2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 rounded-[10px] hover:bg-zinc-200/60 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
              aria-label="বন্ধ করুন"
             tint={0.5}>
              <X className="w-5 h-5" strokeWidth={1.5} />
            </GlassButton>
          </div>

          {/* Content */}
          <div className="p-4 sm:p-5 space-y-4">
            {/* 3-Box Meta Strip */}
            <div className="grid grid-cols-3 gap-2">
              <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] py-2 px-2.5 flex items-center justify-center text-xs sm:text-[13px] font-bold text-[#c2410c] dark:text-orange-400 tabular-nums">
                প্রাইস ৳{toBengaliNumber(product.reseller_price)}
              </div>
              <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] py-2 px-2.5 flex items-center justify-center gap-1 text-xs sm:text-[13px] font-semibold text-emerald-700 dark:text-emerald-400">
                <ShieldCheck className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                <span>ভেরিফাইড</span>
              </div>
              <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] py-2 px-2.5 flex items-center justify-center gap-0.5">
                {[1, 2, 3, 4, 5].map((starIdx) => (
                  <Star
                    key={starIdx}
                    className={`w-3.5 h-3.5 sm:w-4 sm:h-4 fill-current ${
                      starIdx <= ratingValue
                        ? 'text-amber-500'
                        : 'text-zinc-300 dark:text-zinc-700'
                    }`}
                  />
                ))}
              </div>
            </div>

            {/* Profit & Favorite Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="flex items-center justify-between px-3.5 py-2.5 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs">
                <div>
                  <span className="text-zinc-500 dark:text-zinc-400">বিক্রয় মূল্য: </span>
                  <span className="font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
                    ৳{toBengaliNumber(product.regular_price)}
                  </span>
                </div>
                <span className="font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  মার্জিন: ৳{toBengaliNumber(profit)}
                </span>
              </div>

              {onToggleFavorite && (
                <GlassButton
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleFavorite(product);
                  }}
                  className={`flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-[10px] border text-xs font-semibold transition-colors cursor-pointer ${
                    isFavorite
                      ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-400'
                      : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800'
                  }`}
                 material="tinted" tint={0.5}>
                  <span
                    className={`w-4 h-4 rounded-md flex items-center justify-center text-white ${
                      isFavorite ? 'bg-[#e51b23]' : 'bg-emerald-600'
                    }`}
                  >
                    {isFavorite ? <Check className="w-2.5 h-2.5 stroke-[2.5]" /> : <Plus className="w-2.5 h-2.5 stroke-[2.5]" />}
                  </span>
                  <span>{isFavorite ? 'ফেভারিট লিস্টে যুক্ত আছে' : 'ফেভারিট লিস্টে যুক্ত করুন'}</span>
                </GlassButton>
              )}
            </div>

            {/* Product Title & Code */}
            <div>
              <h4 className="text-[15px] sm:text-base font-bold text-zinc-900 dark:text-zinc-50 leading-snug">
                {product.name}
              </h4>
              {product.code && (
                <p className="text-[11px] font-mono font-medium text-zinc-500 dark:text-zinc-400 mt-0.5">
                  কোড: #{product.code}
                </p>
              )}
            </div>

            {/* Description */}
            {product.description && (() => {
              const { cleanDescription, videoUrl } = parseModalVideoDescription(product.description);
              if (!cleanDescription && !videoUrl) return null;
              return (
                <div className="space-y-2">
                  {cleanDescription && (
                    <div className="whitespace-pre-line leading-relaxed text-xs sm:text-[13px] text-zinc-700 dark:text-zinc-300 bg-zinc-50 dark:bg-zinc-900 p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800">
                      {cleanDescription}
                    </div>
                  )}
                  {videoUrl && (
                    <a
                      href={videoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 px-3 py-1.5 rounded-[8px] bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 text-xs font-semibold hover:bg-zinc-200 dark:hover:bg-zinc-800 transition-colors"
                    >
                      <Video className="w-3.5 h-3.5 shrink-0 text-[#c2410c]" strokeWidth={1.5} />
                      <span>প্রোডাক্ট ভিডিও দেখুন</span>
                      <ExternalLink className="w-3 h-3 shrink-0" strokeWidth={1.5} />
                    </a>
                  )}
                </div>
              );
            })()}

            {/* Available Colors & Sizes */}
            {(availableColors.length > 0 || (product.sizes && product.sizes.length > 0)) && (
              <div className="flex flex-col gap-2 bg-zinc-50 dark:bg-zinc-900 p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 text-xs">
                {availableColors.length > 0 && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-semibold text-zinc-600 dark:text-zinc-400">কালার:</span>
                    {availableColors.map((clr) => (
                      <span
                        key={clr}
                        className="px-2 py-0.5 rounded-md bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 font-medium text-[11px]"
                      >
                        {clr}
                      </span>
                    ))}
                  </div>
                )}
                {product.sizes && product.sizes.length > 0 && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-semibold text-zinc-600 dark:text-zinc-400">সাইজ:</span>
                    {product.sizes.map((sz) => (
                      <span
                        key={sz}
                        className="px-2 py-0.5 rounded-md bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 font-medium text-[11px]"
                      >
                        {sz}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Quick Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <GlassButton
                  type="button"
                  onClick={(e) => handleCopyMarketing(product, e)}
                  className="px-3 py-1.5 border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-900 hover:text-white dark:hover:bg-zinc-100 dark:hover:text-zinc-900 rounded-[8px] flex items-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer"
                 material="tinted" tint={0.5}>
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" strokeWidth={1.75} />
                      <span>কপি হয়েছে</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />
                      <span>পোস্ট কপি করুন</span>
                    </>
                  )}
                </GlassButton>

                <GlassButton
                  type="button"
                  onClick={handleDownloadAll}
                  disabled={downloadingAll || images.length === 0}
                  className="px-3 py-1.5 border border-[#0b3a75] bg-gradient-to-b from-[#1d63c4] via-[#104b98] to-[#0b3a75] hover:from-[#2270db] hover:to-[#092f61] text-white shadow-[0_2px_0_rgba(11,58,117,0.65),0_3px_8px_rgba(16,75,152,0.22)] active:translate-y-[1px] rounded-[8px] flex items-center gap-1.5 text-xs font-semibold transition-all cursor-pointer disabled:opacity-60 tabular-nums"
                 material="tinted" tint={0.5}>
                  <Download className="w-3.5 h-3.5 shrink-0 text-white" strokeWidth={2} />
                  <span>
                    {downloadingAll
                      ? 'ডাউনলোড হচ্ছে...'
                      : `সব ছবি (${toBengaliNumber(images.length)}) ডাউনলোড`}
                  </span>
                </GlassButton>
              </div>

              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 tabular-nums">
                <Images className="w-3.5 h-3.5 text-[#c2410c]" strokeWidth={1.5} />
                <span>ফোল্ডারে মোট {toBengaliNumber(images.length)}টি ছবি</span>
              </span>
            </div>

            {/* 2-Column Product Cards Grid */}
            {images.length > 0 && (
              <div className="bg-zinc-50 dark:bg-zinc-900/75 p-2.5 sm:p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800">
                <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 items-start">
                  {images.map((img, idx) => (
                    <div
                      key={`${img}-${idx}`}
                      className="bg-white dark:bg-[#111113] rounded-xl p-2 sm:p-2.5 border border-zinc-200 dark:border-zinc-800 flex flex-col justify-between"
                    >
                      <div
                        onClick={() => setZoomedImageIndex(idx)}
                        className="w-full rounded-lg overflow-hidden bg-zinc-50 dark:bg-zinc-900 cursor-pointer"
                      >
                        <img
                          src={getPostImageUrl(img) || img}
                          alt={`${product.name} - ছবি ${idx + 1}`}
                          className="w-full h-auto object-contain block"
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          onError={handleHdImageError}
                        />
                      </div>

                      <div className="flex items-center gap-1.5 sm:gap-2 mt-2.5 min-w-0">
                        <GlassButton
                          type="button"
                          onClick={(e) => handleOrderCardClick(img, e)}
                          className="flex-1 min-w-0 h-9 px-2 rounded-[8px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1 sm:gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                         material="tinted" tint={0.5}>
                          <ShoppingBasket className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                          <span className="truncate">অর্ডার</span>
                        </GlassButton>

                        <GlassButton
                          type="button"
                          onClick={(e) => handleDownloadSingle(img, idx, e)}
                          disabled={downloadingIndex === idx}
                          aria-label="ছবি ডাউনলোড করুন"
                          title="ছবি ডাউনলোড করুন"
                          className="h-9 w-9 sm:w-auto sm:px-3 shrink-0 rounded-[8px] bg-gradient-to-b from-[#1d63c4] via-[#104b98] to-[#0b3a75] hover:from-[#2270db] hover:to-[#092f61] text-white border border-[#0b3a75] shadow-[0_2px_0_rgba(11,58,117,0.65),0_3px_8px_rgba(16,75,152,0.22)] active:translate-y-[1px] text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-60 touch-manipulation"
                         material="tinted" tint={0.5}>
                          <Download className="w-4 h-4 shrink-0 text-white" strokeWidth={2} />
                          <span className="hidden sm:inline whitespace-nowrap">{downloadingIndex === idx ? 'নামছে...' : 'ডাউনলোড'}</span>
                        </GlassButton>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Inline Full-Screen Zoom Lightbox */}
      {zoomedImageIndex !== null && images[zoomedImageIndex] && (
        <div
          className="fixed inset-0 z-[110] bg-black/95 flex flex-col items-center justify-center p-4"
          onClick={(e) => {
            e.stopPropagation();
            setZoomedImageIndex(null);
          }}
        >
          <div className="w-full max-w-4xl flex items-center justify-between text-white mb-3">
            <span className="text-xs sm:text-sm font-semibold tabular-nums">
              ছবি {toBengaliNumber(zoomedImageIndex + 1)} / {toBengaliNumber(images.length)}
            </span>
            <div className="flex items-center gap-2">
              <GlassButton
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  downloadHdProductImage(images[zoomedImageIndex]);
                }}
                className="px-3 py-1.5 rounded-[8px] bg-gradient-to-b from-[#1d63c4] via-[#104b98] to-[#0b3a75] hover:from-[#2270db] hover:to-[#092f61] border border-[#0b3a75] shadow-[0_2px_0_rgba(11,58,117,0.65),0_3px_8px_rgba(16,75,152,0.22)] active:translate-y-[1px] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all"
               material="tinted" tint={0.5}>
                <Download className="w-3.5 h-3.5 shrink-0 text-white" strokeWidth={2} />
                <span>ডাউনলোড</span>
              </GlassButton>
              <GlassButton
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setZoomedImageIndex(null);
                }}
                className="p-2 rounded-[10px] bg-zinc-800 hover:bg-zinc-700 text-white cursor-pointer"
               material="tinted" tint={0.5}>
                <X className="w-5 h-5" strokeWidth={1.5} />
              </GlassButton>
            </div>
          </div>

          <div
            className="relative flex-1 w-full max-w-4xl flex items-center justify-center touch-pan-y"
            onClick={(e) => e.stopPropagation()}
            onTouchStart={(e) => {
              touchStartXRef.current = e.touches[0]?.clientX ?? null;
            }}
            onTouchEnd={(e) => {
              const startX = touchStartXRef.current;
              const endX = e.changedTouches[0]?.clientX;
              touchStartXRef.current = null;
              if (startX === null || endX === undefined || images.length <= 1) return;
              const delta = endX - startX;
              if (Math.abs(delta) > 48) {
                setZoomedImageIndex((prev) =>
                  prev !== null
                    ? delta < 0
                      ? prev < images.length - 1 ? prev + 1 : 0
                      : prev > 0 ? prev - 1 : images.length - 1
                    : 0
                );
              }
            }}
          >
            {zoomFailed ? (
              <div className="flex flex-col items-center gap-2 text-zinc-300 text-xs sm:text-sm">
                <span>ছবিটি লোড করা যায়নি।</span>
                <GlassButton
                  type="button"
                  onClick={() => {
                    setZoomFailed(false);
                    setZoomLoaded(false);
                  }}
                  className="px-3 py-1.5 rounded-[8px] bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-semibold cursor-pointer"
                 material="tinted" tint={0.5}>
                  আবার চেষ্টা করুন
                </GlassButton>
              </div>
            ) : (
              <>
                {!zoomLoaded && (
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <div className="w-8 h-8 rounded-full border-2 border-zinc-700 border-t-white animate-spin" />
                  </div>
                )}
                <img
                  key={images[zoomedImageIndex]}
                  src={images[zoomedImageIndex]}
                  alt={`${product.name} - full view`}
                  onLoad={() => {
                    setZoomLoaded(true);
                    setZoomFailed(false);
                  }}
                  onError={(e) => {
                    handleHdImageError(e);
                    if (e.currentTarget.dataset.fallbackDone === '1' || e.currentTarget.src.startsWith('data:image/svg+xml')) {
                      setZoomFailed(true);
                      setZoomLoaded(true);
                    }
                  }}
                  className={`max-h-[78vh] max-w-full object-contain rounded-xl transition-opacity duration-200 ${
                    zoomLoaded ? 'opacity-100' : 'opacity-0'
                  }`}
                  referrerPolicy="no-referrer"
                />
              </>
            )}
            {images.length > 1 && (
              <>
                <GlassButton
                  type="button"
                  onClick={() =>
                    setZoomedImageIndex((prev) =>
                      prev !== null ? (prev > 0 ? prev - 1 : images.length - 1) : 0
                    )
                  }
                  className="absolute left-2 sm:left-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-[10px] bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-700 text-white flex items-center justify-center cursor-pointer"
                 material="tinted" tint={0.5}>
                  <ChevronLeft className="w-6 h-6" strokeWidth={1.5} />
                </GlassButton>
                <GlassButton
                  type="button"
                  onClick={() =>
                    setZoomedImageIndex((prev) =>
                      prev !== null ? (prev < images.length - 1 ? prev + 1 : 0) : 0
                    )
                  }
                  className="absolute right-2 sm:right-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-[10px] bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-700 text-white flex items-center justify-center cursor-pointer"
                 material="tinted" tint={0.5}>
                  <ChevronRight className="w-6 h-6" strokeWidth={1.5} />
                </GlassButton>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
