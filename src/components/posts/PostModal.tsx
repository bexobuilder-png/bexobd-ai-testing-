import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Flame,
  Heart,
  ShoppingCart,
  Sparkles,
  Video,
  X,
} from 'lucide-react';
import { CatalogProduct, toBengaliNumber } from '../../data/categoryCatalog';
import {
  downloadHdProductImage,
  getHdProductImageUrl,
  getPostImageUrl,
  handleHdImageError,
} from '../../lib/imageOptimizer';
import { buildProductPath } from '../../lib/productSlug';
import {
  formatRelativeTimeBn,
  getProductPostImages,
  parsePostDescription,
  useHydratedPostProduct,
} from '../../lib/postMedia';
import { GlassButton } from '@/components/liquid-glass';

interface PostModalProps {
  product: CatalogProduct;
  initialImageIndex?: number;
  isAuthenticated?: boolean;
  isFavorite?: boolean;
  onClose: () => void;
  onToggleFavorite?: (product: CatalogProduct) => void;
  onAddToCart?: (product: CatalogProduct) => void;
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

export default function PostModal({
  product: initialProduct,
  initialImageIndex = 0,
  isAuthenticated = false,
  isFavorite = false,
  onClose,
  onToggleFavorite,
  onAddToCart,
}: PostModalProps) {
  const { product, isHydrating } = useHydratedPostProduct(initialProduct, { eager: true });

  const images = useMemo(() => {
    const raw = getProductPostImages({ image_url: product.image_url, gallery: product.gallery });
    return raw.map((url) => getHdProductImageUrl(url) || url).filter(Boolean);
  }, [product.image_url, product.gallery]);

  const [currentIndex, setCurrentIndex] = useState(() => {
    if (initialImageIndex < 0) return 0;
    return initialImageIndex;
  });
  const [imageLoaded, setImageLoaded] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const dialogRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const thumbStripRef = useRef<HTMLDivElement>(null);
  const touchStartXRef = useRef<number | null>(null);
  const touchDeltaXRef = useRef<number>(0);

  // Clamp currentIndex safely when images array hydrates or shrinks
  useEffect(() => {
    if (images.length === 0) return;
    setCurrentIndex((prev) => Math.min(Math.max(0, prev), images.length - 1));
  }, [images.length]);

  useEffect(() => {
    setImageLoaded(false);
    setImageFailed(false);
  }, [currentIndex, images[currentIndex]]);

  // Preload adjacent HD images for smooth slider transitions
  useEffect(() => {
    if (typeof Image === 'undefined' || images.length <= 1) return;
    const prevIdx = currentIndex > 0 ? currentIndex - 1 : images.length - 1;
    const nextIdx = currentIndex < images.length - 1 ? currentIndex + 1 : 0;
    const urls = Array.from(new Set([images[prevIdx], images[nextIdx]])).filter(Boolean);
    urls.forEach((u) => {
      const preloader = new Image();
      preloader.referrerPolicy = 'no-referrer';
      preloader.src = u;
    });
  }, [currentIndex, images]);

  // Scroll active thumbnail into view smoothly
  useEffect(() => {
    const strip = thumbStripRef.current;
    if (!strip) return;
    const activeThumb = strip.children[currentIndex] as HTMLElement | undefined;
    if (activeThumb) {
      activeThumb.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [currentIndex]);

  const goPrev = () => {
    if (images.length <= 1) return;
    setCurrentIndex((prev) => (prev > 0 ? prev - 1 : images.length - 1));
  };

  const goNext = () => {
    if (images.length <= 1) return;
    setCurrentIndex((prev) => (prev < images.length - 1 ? prev + 1 : 0));
  };

  // Body scroll lock, focus trap, restore focus, ESC & ArrowLeft/ArrowRight navigation
  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    // Focus the close button on mount for accessibility
    const focusTimer = window.setTimeout(() => {
      closeBtnRef.current?.focus();
    }, 0);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'ArrowLeft') {
        if (images.length > 1) {
          e.preventDefault();
          setCurrentIndex((prev) => (prev > 0 ? prev - 1 : images.length - 1));
        }
        return;
      }
      if (e.key === 'ArrowRight') {
        if (images.length > 1) {
          e.preventDefault();
          setCurrentIndex((prev) => (prev < images.length - 1 ? prev + 1 : 0));
        }
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
        ).filter((el) => el.offsetParent !== null);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === first || !dialogRef.current.contains(document.activeElement)) {
            e.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last || !dialogRef.current.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
        previouslyFocused.focus();
      }
    };
  }, [onClose, images.length]);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    touchStartXRef.current = e.touches[0].clientX;
    touchDeltaXRef.current = 0;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null || e.touches.length !== 1) return;
    touchDeltaXRef.current = e.touches[0].clientX - touchStartXRef.current;
  };

  const handleTouchEnd = () => {
    if (touchStartXRef.current === null) return;
    const delta = touchDeltaXRef.current;
    touchStartXRef.current = null;
    touchDeltaXRef.current = 0;
    if (Math.abs(delta) >= 40) {
      if (delta < 0) goNext();
      else goPrev();
    }
  };

  const { cleanDescription, videoUrl } = useMemo(
    () => parsePostDescription(product.description),
    [product.description]
  );

  const isNew = Boolean(
    product.is_new_post || (product as unknown as { is_new?: boolean }).is_new
  );
  const isBoosting = Boolean(product.is_boosting);
  const hasResellerPrice = Number(product.reseller_price) > 0;
  const resellerPrice = Number(product.reseller_price || 0);
  const regularPrice = Number(product.regular_price || 0);
  const profit = hasResellerPrice && regularPrice > resellerPrice ? regularPrice - resellerPrice : 0;
  const detailPath = buildProductPath(product, isAuthenticated);
  const availableColors = useMemo(
    () =>
      (Array.isArray(product.colors) ? product.colors : [])
        .map((c) => String(c || '').trim())
        .filter((c) => Boolean(c) && c.toLowerCase() !== 'default'),
    [product.colors]
  );

  const handleCopyPost = async () => {
    const lines = [
      product.name,
      product.code ? `কোড: #${product.code}` : '',
      regularPrice > 0 ? `মূল্য: ৳${regularPrice}` : '',
      cleanDescription,
    ].filter(Boolean);
    const text = lines.join('\n\n');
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
    window.setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadActiveImage = async () => {
    const activeUrl = images[currentIndex];
    if (!activeUrl || downloading) return;
    setDownloading(true);
    try {
      await downloadHdProductImage(activeUrl);
    } finally {
      setDownloading(false);
    }
  };

  const activeImage = images[currentIndex];

  return (
    <div
      className="fixed inset-0 z-[110] bg-zinc-950/80 backdrop-blur-[2px] flex items-center justify-center p-2 sm:p-4 md:p-6 overflow-y-auto"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={product.name}
    >
      <div
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl max-h-[92vh] bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col lg:flex-row my-auto"
      >
        {/* Left: Carousel / Image Slider */}
        <div className="relative bg-zinc-950 text-white lg:w-[58%] flex flex-col shrink-0">
          {/* Top bar over media */}
          <div className="flex items-center justify-between px-3 py-2.5 bg-zinc-900/90 border-b border-zinc-800">
            <span className="text-xs font-semibold text-zinc-200 tabular-nums">
              {images.length > 0
                ? `${toBengaliNumber(currentIndex + 1)} / ${toBengaliNumber(images.length)}`
                : '০ / ০'}
            </span>
            <div className="flex items-center gap-2">
              {isAuthenticated && activeImage && (
                <GlassButton
                  type="button"
                  onClick={handleDownloadActiveImage}
                  disabled={downloading}
                  className="px-2.5 py-1.5 rounded-[8px] bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                 material="tinted" tint={0.5}>
                  <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span className="hidden sm:inline">{downloading ? 'নামছে...' : 'ডাউনলোড'}</span>
                </GlassButton>
              )}
              <GlassButton
                ref={closeBtnRef}
                type="button"
                onClick={onClose}
                aria-label="বন্ধ করুন"
                className="lg:hidden w-8 h-8 rounded-[8px] bg-zinc-800 hover:bg-zinc-700 text-white flex items-center justify-center cursor-pointer"
               size="sm" material="tinted" tint={0.5}>
                <X className="w-4 h-4" strokeWidth={2} />
              </GlassButton>
            </div>
          </div>

          {/* Main Active Image Stage */}
          <div
            className="relative flex-1 min-h-[260px] sm:min-h-[360px] lg:min-h-[420px] max-h-[52vh] lg:max-h-[68vh] flex items-center justify-center overflow-hidden select-none touch-pan-y"
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
          >
            {activeImage ? (
              imageFailed ? (
                <div className="flex flex-col items-center justify-center gap-2 text-zinc-400 text-xs sm:text-sm px-6 text-center">
                  <span>ছবিটি লোড করা যায়নি।</span>
                  <GlassButton
                    type="button"
                    onClick={() => {
                      setImageFailed(false);
                      setImageLoaded(false);
                    }}
                    className="px-3 py-1.5 rounded-[8px] bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-semibold cursor-pointer"
                   material="tinted" tint={0.5}>
                    আবার চেষ্টা করুন
                  </GlassButton>
                </div>
              ) : (
                <>
                  {!imageLoaded && (
                    <div
                      className="absolute inset-0 flex items-center justify-center bg-zinc-950/80"
                      aria-hidden="true"
                    >
                      <div className="w-8 h-8 rounded-full border-2 border-zinc-700 border-t-white animate-spin" />
                    </div>
                  )}
                  <img
                    key={activeImage}
                    src={activeImage}
                    alt={`${product.name} — ছবি ${toBengaliNumber(currentIndex + 1)}`}
                    referrerPolicy="no-referrer"
                    onLoad={() => {
                      setImageLoaded(true);
                      setImageFailed(false);
                    }}
                    onError={(e) => {
                      handleHdImageError(e);
                      if (e.currentTarget.dataset.fallbackDone === '1' || e.currentTarget.src.startsWith('data:image/svg+xml')) {
                        setImageFailed(true);
                        setImageLoaded(true);
                      }
                    }}
                    className={`max-h-full max-w-full w-auto h-auto object-contain transition-opacity duration-200 ${
                      imageLoaded ? 'opacity-100' : 'opacity-0'
                    }`}
                  />
                </>
              )
            ) : (
              <div className="text-zinc-500 text-sm">কোনো ছবি পাওয়া যায়নি</div>
            )}

            {/* Left / Right Arrows */}
            {images.length > 1 && (
              <>
                <GlassButton
                  type="button"
                  onClick={goPrev}
                  aria-label="পূর্ববর্তী ছবি"
                  className="absolute left-2 sm:left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-zinc-900/80 hover:bg-zinc-800 border border-zinc-700 text-white flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                 material="tinted" tint={0.5}>
                  <ChevronLeft className="w-5 h-5" strokeWidth={2} />
                </GlassButton>
                <GlassButton
                  type="button"
                  onClick={goNext}
                  aria-label="পরবর্তী ছবি"
                  className="absolute right-2 sm:right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-zinc-900/80 hover:bg-zinc-800 border border-zinc-700 text-white flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                 material="tinted" tint={0.5}>
                  <ChevronRight className="w-5 h-5" strokeWidth={2} />
                </GlassButton>
              </>
            )}
          </div>

          {/* Dot Indicators */}
          {images.length > 1 && images.length <= 12 && (
            <div className="flex items-center justify-center gap-1.5 py-2 bg-zinc-950">
              {images.map((_, idx) => (
                <GlassButton
                  key={`dot-${idx}`}
                  type="button"
                  onClick={() => setCurrentIndex(idx)}
                  aria-label={`ছবি ${toBengaliNumber(idx + 1)} দেখুন`}
                  aria-current={idx === currentIndex ? 'true' : undefined}
                  className={`h-2 rounded-full transition-all cursor-pointer ${
                    idx === currentIndex
                      ? 'w-5 bg-[#c2410c]'
                      : 'w-2 bg-zinc-600 hover:bg-zinc-400'
                  }`}
                 material="tinted" tint={0.5}/>
              ))}
            </div>
          )}

          {/* Thumbnail Strip */}
          {images.length > 1 && (
            <div
              ref={thumbStripRef}
              className="flex items-center gap-2 overflow-x-auto no-scrollbar px-3 py-2.5 bg-zinc-900 border-t border-zinc-800"
            >
              {images.map((img, idx) => {
                const isActive = idx === currentIndex;
                return (
                  <GlassButton
                    key={`thumb-${idx}`}
                    type="button"
                    onClick={() => setCurrentIndex(idx)}
                    aria-label={`থাম্বনেইল ${toBengaliNumber(idx + 1)}`}
                    className={`w-14 h-14 rounded-lg overflow-hidden shrink-0 border-2 transition-all cursor-pointer ${
                      isActive
                        ? 'border-[#c2410c] opacity-100'
                        : 'border-transparent opacity-60 hover:opacity-100'
                    }`}
                   tint={0.5}>
                    <img
                      src={getPostImageUrl(img) || img}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      onError={handleHdImageError}
                      className="w-full h-full object-contain bg-zinc-950"
                    />
                  </GlassButton>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Post Details */}
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-white dark:bg-[#111113]">
          {/* Desktop Close Header */}
          <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-full bg-white dark:bg-zinc-950 border border-[#104b98] dark:border-sky-500 flex items-center justify-center shrink-0">
                <span className="font-bold italic text-[9.5px] tracking-tighter leading-none select-none">
                  <span className="text-[#e51b23]">Bexo</span>
                  <span className="text-[#104b98] dark:text-sky-400">Bd</span>
                </span>
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-bold text-zinc-900 dark:text-zinc-50 truncate">
                    বেক্সো বিডি
                  </span>
                  <CheckCircle2
                    className="w-3.5 h-3.5 text-[#104b98] dark:text-sky-400 shrink-0"
                    strokeWidth={2}
                  />
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400 flex-wrap">
                  <Clock className="w-3 h-3 shrink-0" strokeWidth={1.5} />
                  <span>{formatRelativeTimeBn(product.created_at)}</span>
                  {product.categoryName && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{product.categoryName}</span>
                    </>
                  )}
                  {product.subcategoryName && product.subcategoryName !== product.categoryName && (
                    <>
                      <span aria-hidden="true">/</span>
                      <span className="text-[#c2410c] dark:text-orange-400 font-medium truncate">
                        {product.subcategoryName}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <GlassButton
              type="button"
              onClick={onClose}
              aria-label="বন্ধ করুন"
              className="hidden lg:flex w-9 h-9 rounded-[10px] text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 items-center justify-center transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
             tint={0.5}>
              <X className="w-5 h-5" strokeWidth={1.75} />
            </GlassButton>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto custom-scrollbar p-4 sm:p-5 space-y-4">
            {/* Badges & Title */}
            <div className="space-y-1.5">
              {(isNew || isBoosting) && (
                <div className="flex items-center gap-2 text-xs font-semibold">
                  {isNew && (
                    <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                      <Sparkles className="w-3.5 h-3.5" strokeWidth={1.75} />
                      <span>নতুন কালেকশন</span>
                    </span>
                  )}
                  {isBoosting && (
                    <span className="inline-flex items-center gap-1 text-[#c2410c] dark:text-orange-400">
                      <Flame className="w-3.5 h-3.5" strokeWidth={1.75} />
                      <span>বুস্টিং পোস্ট</span>
                    </span>
                  )}
                </div>
              )}

              <h2 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-zinc-50 leading-snug">
                {product.name}
              </h2>

              {product.code && (
                <p className="text-xs font-mono text-zinc-500 dark:text-zinc-400 tabular-nums">
                  প্রোডাক্ট কোড: #{product.code}
                </p>
              )}
            </div>

            {/* Pricing Strip */}
            <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-1 tabular-nums">
              {hasResellerPrice ? (
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block">
                      রিসেলার পাইকারি দর
                    </span>
                    <span className="text-xl font-bold text-[#c2410c] dark:text-orange-400">
                      ৳{toBengaliNumber(resellerPrice)}
                    </span>
                  </div>
                  {regularPrice > 0 && (
                    <div className="text-right">
                      <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block">
                        বিক্রয় মূল্য (MRP)
                      </span>
                      <span className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                        ৳{toBengaliNumber(regularPrice)}
                      </span>
                      {profit > 0 && (
                        <span className="block text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                          মার্জিন: ৳{toBengaliNumber(profit)}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              ) : regularPrice > 0 ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-zinc-600 dark:text-zinc-400">প্রস্তাবিত খুচরা মূল্য</span>
                  <span className="text-lg font-bold text-zinc-900 dark:text-zinc-50">
                    ৳{toBengaliNumber(regularPrice)}
                  </span>
                </div>
              ) : (
                <span className="text-xs text-zinc-500 dark:text-zinc-400">
                  পাইকারি দাম দেখতে রিসেলার অ্যাকাউন্টে লগইন করুন।
                </span>
              )}
            </div>

            {/* Full Description */}
            {cleanDescription ? (
              <div className="text-xs sm:text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed whitespace-pre-line">
                {cleanDescription}
              </div>
            ) : isHydrating ? (
              <div className="space-y-2 py-1" aria-hidden="true">
                <div className="h-3.5 w-full rounded bg-zinc-200 dark:bg-zinc-800 animate-pulse" />
                <div className="h-3.5 w-5/6 rounded bg-zinc-200 dark:bg-zinc-800 animate-pulse" />
                <div className="h-3.5 w-2/3 rounded bg-zinc-200 dark:bg-zinc-800 animate-pulse" />
              </div>
            ) : (
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                এই পণ্যের বিস্তারিত বিবরণ দেওয়া হয়নি।
              </p>
            )}

            {videoUrl && (
              <a
                href={videoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-3 py-2 rounded-[10px] bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs font-semibold text-zinc-800 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-800 transition-colors"
              >
                <Video className="w-4 h-4 text-[#c2410c]" strokeWidth={1.75} />
                <span>প্রোডাক্ট ভিডিও দেখুন</span>
                <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.5} />
              </a>
            )}

            {/* Sizes & Colors */}
            {(availableColors.length > 0 || (product.sizes && product.sizes.length > 0)) && (
              <div className="space-y-2 pt-2 border-t border-zinc-100 dark:border-zinc-800 text-xs">
                {product.sizes && product.sizes.length > 0 && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-semibold text-zinc-600 dark:text-zinc-400">সাইজ:</span>
                    {product.sizes.map((sz) => (
                      <span
                        key={sz}
                        className="px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 font-medium text-[11px]"
                      >
                        {sz}
                      </span>
                    ))}
                  </div>
                )}
                {availableColors.length > 0 && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-semibold text-zinc-600 dark:text-zinc-400">কালার:</span>
                    {availableColors.map((clr) => (
                      <span
                        key={clr}
                        className="px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 font-medium text-[11px]"
                      >
                        {clr}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Sticky Footer Actions */}
          <div className="p-3.5 sm:p-4 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 flex flex-wrap items-center gap-2 shrink-0">
            {onAddToCart && (
              <GlassButton
                type="button"
                onClick={() => onAddToCart(product)}
                className="flex-1 min-w-[130px] min-h-[42px] px-4 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
               material="tinted" tint={0.5}>
                <ShoppingCart className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                <span>কার্টে যোগ করুন</span>
              </GlassButton>
            )}

            <Link
              to={detailPath}
              onClick={onClose}
              className="flex-1 min-w-[130px] min-h-[42px] px-4 rounded-[10px] bg-zinc-900 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-900 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <span>পূর্ণ বিবরণ</span>
              <ExternalLink className="w-4 h-4 shrink-0" strokeWidth={1.75} />
            </Link>

            <GlassButton
              type="button"
              onClick={handleCopyPost}
              aria-label="পোস্ট কপি করুন"
              title="পোস্ট কপি করুন"
              className="min-h-[42px] min-w-[42px] px-3 rounded-[10px] bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 inline-flex items-center justify-center cursor-pointer transition-colors"
             material="tinted" tint={0.5}>
              {copied ? (
                <Check className="w-4 h-4 text-emerald-600" strokeWidth={2} />
              ) : (
                <Copy className="w-4 h-4" strokeWidth={1.75} />
              )}
            </GlassButton>

            {onToggleFavorite && (
              <GlassButton
                type="button"
                onClick={() => onToggleFavorite(product)}
                aria-label={isFavorite ? 'ফেভারিট থেকে সরান' : 'ফেভারিটে যুক্ত করুন'}
                title={isFavorite ? 'ফেভারিট থেকে সরান' : 'ফেভারিটে যুক্ত করুন'}
                className={`min-h-[42px] min-w-[42px] rounded-[10px] border inline-flex items-center justify-center cursor-pointer transition-colors ${
                  isFavorite
                    ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-400'
                    : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:border-rose-300 hover:text-rose-600'
                }`}
               material="tinted" tint={0.5}>
                <Heart className={`w-4 h-4 ${isFavorite ? 'fill-current' : ''}`} strokeWidth={1.75} />
              </GlassButton>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
