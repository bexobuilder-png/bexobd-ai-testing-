import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  Heart,
  Images,
  ShoppingCart,
  Flame,
  Sparkles,
} from 'lucide-react';
import { CatalogProduct, toBengaliNumber } from '../../data/categoryCatalog';
import {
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
import { GlassButton, GlassLayer } from '@/components/liquid-glass';

interface PostCardProps {
  product: CatalogProduct;
  isAuthenticated?: boolean;
  isFavorite?: boolean;
  onOpenModal: (product: CatalogProduct, initialImageIndex?: number) => void;
  onToggleFavorite?: (product: CatalogProduct) => void;
  onAddToCart?: (product: CatalogProduct) => void;
}

function CollageImageTile({
  src,
  alt,
  className = '',
  overlayCount = 0,
  isSingle = false,
  onClick,
}: {
  src: string;
  alt: string;
  className?: string;
  overlayCount?: number;
  isSingle?: boolean;
  onClick: (e: React.MouseEvent) => void;
}) {
  const [loaded, setLoaded] = useState(false);
  const resolvedSrc = getPostImageUrl(src) || src;

  useEffect(() => {
    setLoaded(false);
  }, [resolvedSrc]);

  return (
    <GlassButton
      type="button"
      onClick={onClick}
      className={`relative block w-full overflow-hidden rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 cursor-pointer group/tile focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] ${
        isSingle ? 'min-h-[180px] flex items-center justify-center' : 'aspect-square flex items-center justify-center'
      } ${className}`}
      aria-label={overlayCount > 0 ? `${alt} — আরও ${toBengaliNumber(overlayCount)}টি ছবি দেখুন` : alt}
     material="tinted" tint={0.5}>
      {!loaded && (
        <div
          className="absolute inset-0 bg-zinc-200/70 dark:bg-zinc-800/70 animate-pulse"
          aria-hidden="true"
        />
      )}
      <img
        key={resolvedSrc}
        src={resolvedSrc}
        alt={alt}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onLoad={() => setLoaded(true)}
        onError={(e) => {
          setLoaded(true);
          handleHdImageError(e);
        }}
        className={`${
          isSingle ? 'w-full h-auto max-h-[520px] object-contain block' : 'w-full h-full object-contain'
        } transition-transform duration-300 group-hover/tile:scale-[1.02] ${
          loaded ? 'opacity-100' : 'opacity-0'
        } ${overlayCount > 0 ? 'brightness-75' : ''}`}
      />
      {overlayCount > 0 && (
        <div className="absolute inset-0 bg-zinc-950/65 flex flex-col items-center justify-center text-white select-none transition-colors group-hover/tile:bg-zinc-950/75">
          <span className="text-2xl sm:text-3xl font-bold tracking-tight leading-none tabular-nums">
            +{toBengaliNumber(overlayCount)}
          </span>
          <span className="text-[11px] sm:text-xs font-semibold text-zinc-100 mt-1">
            আরও ছবি
          </span>
        </div>
      )}
    </GlassButton>
  );
}

export default function PostCard({
  product: baseProduct,
  isAuthenticated = false,
  isFavorite = false,
  onOpenModal,
  onToggleFavorite,
  onAddToCart,
}: PostCardProps) {
  const { product, isHydrating, observeRef } = useHydratedPostProduct(baseProduct, {
    eager: false,
  });

  const images = useMemo(
    () => getProductPostImages({ image_url: product.image_url, gallery: product.gallery }),
    [product.image_url, product.gallery]
  );

  const { cleanDescription } = useMemo(
    () => parsePostDescription(product.description),
    [product.description]
  );

  const descRef = useRef<HTMLParagraphElement>(null);
  const [isDescTruncated, setIsDescTruncated] = useState(false);

  useLayoutEffect(() => {
    const el = descRef.current;
    if (!el || !cleanDescription) {
      setIsDescTruncated(false);
      return;
    }

    const measure = () => {
      const target = descRef.current;
      if (!target) return;
      setIsDescTruncated(target.scrollHeight > target.clientHeight + 1);
    };

    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [cleanDescription]);

  const isNew = Boolean(
    product.is_new_post || (product as unknown as { is_new?: boolean }).is_new
  );
  const isBoosting = Boolean(product.is_boosting);
  const hasResellerPrice = Number(product.reseller_price) > 0;
  const regularPrice = Number(product.regular_price || 0);
  const resellerPrice = Number(product.reseller_price || 0);
  const profit = hasResellerPrice && regularPrice > resellerPrice ? regularPrice - resellerPrice : 0;

  const photoCount = images.length;
  const displayImages = images.slice(0, 6);
  const extraCount = photoCount > 6 ? photoCount - 6 : 0;
  const detailPath = buildProductPath(product, isAuthenticated);

  const openAt = (index = 0) => (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    onOpenModal(product, index);
  };

  return (
    <article
      data-glass-host=""
      ref={observeRef as React.RefObject<HTMLElement>}
      onClick={openAt(0)}
      className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 rounded-2xl overflow-hidden transition-colors cursor-pointer flex flex-col"
    >
      <GlassLayer tint={0.5} swell={false} />
      {/* Header */}
      <div className="p-4 sm:p-5 pb-3 space-y-2.5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-white dark:bg-zinc-950 border border-[#104b98] dark:border-sky-500 flex items-center justify-center shrink-0">
              <span className="font-bold italic text-[10px] tracking-tighter leading-none select-none">
                <span className="text-[#e51b23]">Bexo</span>
                <span className="text-[#104b98] dark:text-sky-400">Bd</span>
              </span>
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs sm:text-[13px] font-bold text-zinc-900 dark:text-zinc-50 truncate">
                  বেক্সো বিডি
                </span>
                <CheckCircle2
                  className="w-3.5 h-3.5 text-[#104b98] dark:text-sky-400 shrink-0"
                  strokeWidth={2}
                />
                {isNew && (
                  <span className="inline-flex items-center gap-0.5 text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-400">
                    <Sparkles className="w-3 h-3" strokeWidth={1.75} />
                    <span>নতুন</span>
                  </span>
                )}
                {isBoosting && (
                  <span className="inline-flex items-center gap-0.5 text-[10.5px] font-semibold text-[#c2410c] dark:text-orange-400">
                    <Flame className="w-3 h-3" strokeWidth={1.75} />
                    <span>বুস্টিং</span>
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 flex-wrap">
                <span className="inline-flex items-center gap-1 whitespace-nowrap">
                  <Clock className="w-3 h-3 shrink-0" strokeWidth={1.5} />
                  {formatRelativeTimeBn(product.created_at)}
                </span>
                {product.categoryName && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-zinc-700 dark:text-zinc-300 truncate max-w-[140px]">
                      {product.categoryName}
                    </span>
                  </>
                )}
                {product.subcategoryName && product.subcategoryName !== product.categoryName && (
                  <>
                    <span aria-hidden="true">/</span>
                    <span className="text-[#c2410c] dark:text-orange-400 font-medium truncate max-w-[140px]">
                      {product.subcategoryName}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {photoCount > 1 && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500 dark:text-zinc-400 shrink-0 tabular-nums pt-0.5">
              <Images className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
              <span>{toBengaliNumber(photoCount)}</span>
            </span>
          )}
        </div>

        {/* Product Name & Code */}
        <div>
          <h3 className="text-[15px] sm:text-base font-bold text-zinc-900 dark:text-zinc-50 leading-snug line-clamp-2 hover:text-[#c2410c] dark:hover:text-orange-400 transition-colors">
            {product.name}
          </h3>
          {product.code && (
            <p className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 mt-0.5 tabular-nums">
              কোড: #{product.code}
            </p>
          )}
        </div>

        {/* Caption clipped to 3 lines + See more */}
        {cleanDescription ? (
          <div className="space-y-1">
            <p
              ref={descRef}
              className="text-xs sm:text-[13.5px] text-zinc-700 dark:text-zinc-300 leading-relaxed whitespace-pre-line line-clamp-3"
            >
              {cleanDescription}
            </p>
            {isDescTruncated && (
              <GlassButton
                type="button"
                onClick={openAt(0)}
                className="text-xs font-semibold text-[#c2410c] dark:text-orange-400 hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] rounded"
               tint={0.5}>
                আরও দেখুন
              </GlassButton>
            )}
          </div>
        ) : isHydrating ? (
          <div className="space-y-1.5 py-0.5" aria-hidden="true">
            <div className="h-3 w-11/12 rounded bg-zinc-200/70 dark:bg-zinc-800 animate-pulse" />
            <div className="h-3 w-2/3 rounded bg-zinc-200/70 dark:bg-zinc-800 animate-pulse" />
          </div>
        ) : null}
      </div>

      {/* ShopBase-style Responsive Collage (1 full / 2 col / 3+ col square, max 6 tiles, +N on 6th) */}
      {photoCount > 0 && (
        <div className="px-3 sm:px-4 pb-3">
          {photoCount === 1 && (
            <CollageImageTile
              src={displayImages[0]}
              alt={`${product.name} — ছবি ১`}
              isSingle
              onClick={openAt(0)}
            />
          )}

          {photoCount === 2 && (
            <div className="grid grid-cols-2 gap-1.5 sm:gap-2">
              {displayImages.map((img, idx) => (
                <CollageImageTile
                  key={`${product.id}-collage-${idx}`}
                  src={img}
                  alt={`${product.name} — ছবি ${toBengaliNumber(idx + 1)}`}
                  onClick={openAt(idx)}
                />
              ))}
            </div>
          )}

          {photoCount >= 3 && (
            <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
              {displayImages.map((img, idx) => (
                <CollageImageTile
                  key={`${product.id}-collage-${idx}`}
                  src={img}
                  alt={`${product.name} — ছবি ${toBengaliNumber(idx + 1)}`}
                  overlayCount={idx === 5 ? extraCount : 0}
                  onClick={openAt(idx)}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Footer Actions */}
      <div className="mt-auto px-4 sm:px-5 py-3 border-t border-zinc-100 dark:border-zinc-800/80 bg-zinc-50/70 dark:bg-zinc-900/50 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-col min-w-0">
          {hasResellerPrice ? (
            <div className="flex items-baseline gap-2 flex-wrap tabular-nums">
              <span className="text-sm sm:text-base font-bold text-[#c2410c] dark:text-orange-400">
                ৳{toBengaliNumber(resellerPrice)}
              </span>
              {regularPrice > resellerPrice && (
                <span className="text-xs text-zinc-500 dark:text-zinc-400 line-through">
                  ৳{toBengaliNumber(regularPrice)}
                </span>
              )}
              {profit > 0 && (
                <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                  লাভ ৳{toBengaliNumber(profit)}
                </span>
              )}
            </div>
          ) : regularPrice > 0 ? (
            <div className="flex items-baseline gap-1.5 tabular-nums">
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">খুচরা মূল্য</span>
              <span className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100">
                ৳{toBengaliNumber(regularPrice)}
              </span>
            </div>
          ) : (
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              মূল্য জানতে বিস্তারিত দেখুন
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onToggleFavorite && (
            <GlassButton
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleFavorite(product);
              }}
              aria-label={isFavorite ? 'ফেভারিট থেকে সরান' : 'ফেভারিটে যুক্ত করুন'}
              title={isFavorite ? 'ফেভারিট থেকে সরান' : 'ফেভারিটে যুক্ত করুন'}
              className={`min-h-[38px] min-w-[38px] rounded-[9px] border flex items-center justify-center transition-colors cursor-pointer ${
                isFavorite
                  ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-400'
                  : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:border-rose-300 hover:text-rose-600'
              }`}
             material="tinted" tint={0.5}>
              <Heart className={`w-4 h-4 ${isFavorite ? 'fill-current' : ''}`} strokeWidth={1.75} />
            </GlassButton>
          )}

          {onAddToCart && (
            <GlassButton
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAddToCart(product);
              }}
              aria-label="কার্টে যোগ করুন"
              title="কার্টে যোগ করুন"
              className="min-h-[38px] px-3 rounded-[9px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
             material="tinted" tint={0.5}>
              <ShoppingCart className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
              <span className="hidden sm:inline">কার্টে যোগ</span>
            </GlassButton>
          )}

          <Link
            to={detailPath}
            onClick={(e) => e.stopPropagation()}
            className="min-h-[38px] px-3 rounded-[9px] bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 hover:border-[#c2410c] text-zinc-800 dark:text-zinc-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <span>বিস্তারিত</span>
            <ExternalLink className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
          </Link>
        </div>
      </div>
    </article>
  );
}
