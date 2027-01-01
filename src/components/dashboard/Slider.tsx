import React, { useState, useEffect, useRef, useMemo } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getSliders, getCachedSliders } from '../../lib/sliderService';
import { QUERY_KEYS } from '../../lib/queryClient';
import { safeOpenExternal, sanitizeHref } from '../../lib/urlSafety';
import { GlassButton } from '@/components/liquid-glass';

export default function Slider() {
  const queryClient = useQueryClient();
  const { data: allSlides = [] } = useQuery({
    queryKey: QUERY_KEYS.homeSliders,
    queryFn: () => getSliders(false),
    placeholderData: () => getCachedSliders(),
  });
  const slides = useMemo(() => allSlides.filter((s) => s.is_active), [allSlides]);

  const [currentSlide, setCurrentSlide] = useState(0);
  const navigate = useNavigate();

  // Touch gesture refs for mobile swipe
  const touchStartX = useRef<number | null>(null);
  const touchEndX = useRef<number | null>(null);

  useEffect(() => {
    const handleUpdate = () => {
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.homeSliders });
    };

    window.addEventListener('bexo_sliders_updated', handleUpdate);
    return () => window.removeEventListener('bexo_sliders_updated', handleUpdate);
  }, [queryClient]);

  // Preloading removed to avoid upfront banner egress; secondary slides use lazy decoding.

  // Keep currentSlide within bounds if active slides shrink or are deactivated
  useEffect(() => {
    if (slides.length === 0) {
      if (currentSlide !== 0) setCurrentSlide(0);
    } else if (currentSlide >= slides.length) {
      setCurrentSlide(0);
    }
  }, [slides.length, currentSlide]);

  // Auto-play timer for multi-slider carousel (resets after manual navigation)
  useEffect(() => {
    if (slides.length <= 1) return;
    const timer = setInterval(() => {
      setCurrentSlide((prev) => (prev + 1) % slides.length);
    }, 5000);
    return () => clearInterval(timer);
  }, [slides.length, currentSlide]);

  const next = () => setCurrentSlide((prev) => (prev + 1) % slides.length);
  const prev = () => setCurrentSlide((prev) => (prev - 1 + slides.length) % slides.length);

  // Mobile Touch Swipe Handlers
  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.targetTouches[0].clientX;
    touchEndX.current = null;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    touchEndX.current = e.targetTouches[0].clientX;
  };

  const handleTouchEnd = () => {
    if (touchStartX.current === null || touchEndX.current === null) {
      touchStartX.current = null;
      touchEndX.current = null;
      return;
    }
    const distance = touchStartX.current - touchEndX.current;
    if (distance > 45) {
      next(); // Swiped Left
    } else if (distance < -45) {
      prev(); // Swiped Right
    }
    touchStartX.current = null;
    touchEndX.current = null;
  };

  // Featured hero banner matching the reference image
  const renderFeaturedBanner = () => (
    <div 
      onClick={() => navigate('/dashboard/products')}
      className="relative rounded-2xl overflow-hidden bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 cursor-pointer group w-full max-w-full"
    >
      <img 
        src="/assets/aistudio/bexo_full_banner_exact.png" 
        alt="BexoBd - ড্রপশিপিং ও রিসেলিং প্ল্যাটফর্ম" 
        width={1200}
        height={340}
        decoding="async"
        className="w-full h-auto lg:max-h-[340px] object-contain mx-auto rounded-2xl block"
      />
    </div>
  );

  if (slides.length === 0) {
    return (
      <div className="relative mb-2.5 sm:mb-3.5 select-none w-full max-w-full overflow-hidden">
        {renderFeaturedBanner()}

        <div className="flex items-center justify-center gap-1.5 mt-2 min-[360px]:mt-2.5">
          <span className="w-4 h-1 rounded-full bg-[#c2410c]" />
          <span className="w-1 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700" />
          <span className="w-1 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700" />
        </div>
      </div>
    );
  }

  return (
    <div className="relative mb-3 sm:mb-4 group select-none">
      {/* Slider Carousel Container */}
      <div 
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        className="relative rounded-2xl overflow-hidden bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
      >
        <div className="relative w-full aspect-[21/9] sm:aspect-[8/3] lg:aspect-[21/8] min-h-[145px] max-h-[340px] overflow-hidden">
          {slides.map((slide, idx) => {
            const isActive = idx === currentSlide;
            const slideDirection = idx < currentSlide ? '-translate-x-8' : 'translate-x-8';
            const safeLink = slide.link_url ? sanitizeHref(slide.link_url, '') : '';

            return (
              <div
                key={slide.id || idx}
                aria-hidden={!isActive}
                onClick={() => {
                  if (!isActive || !safeLink) return;
                  if (/^https?:\/\//i.test(safeLink)) {
                    safeOpenExternal(safeLink);
                  } else if (safeLink.startsWith('/')) {
                    navigate(safeLink);
                  }
                }}
                className={`absolute inset-0 w-full h-full flex items-center select-none overflow-hidden transition-all duration-700 ease-out will-change-[opacity,transform] ${
                  safeLink && isActive ? 'cursor-pointer' : 'cursor-default'
                } ${
                  isActive
                    ? 'opacity-100 translate-x-0 z-10 pointer-events-auto'
                    : `opacity-0 ${slideDirection} z-0 pointer-events-none`
                }`}
              >
                {/* Image banner */}
                <img
                  src={slide.image_url}
                  alt={slide.title || 'BexoBD Banner'}
                  width={1200}
                  height={450}
                  loading={idx === 0 ? 'eager' : 'lazy'}
                  decoding="async"
                  fetchPriority={idx === 0 ? 'high' : 'auto'}
                  onError={(e) => {
                    const target = e.currentTarget;
                    const fallback =
                      idx % 2 === 0
                        ? '/assets/aistudio/slider_1.webp'
                        : '/assets/aistudio/slider_2.webp';
                    if (!target.src.endsWith(fallback)) {
                      target.src = fallback;
                    }
                  }}
                  className={`w-full h-full absolute inset-0 object-cover object-center transition-transform duration-700 ${
                    isActive ? 'scale-100 group-hover:scale-[1.015]' : 'scale-[1.03]'
                  }`}
                  referrerPolicy="no-referrer"
                />

                {/* Optional Subtle Overlay & Text ONLY if a custom non-empty title is provided */}
                {slide.title && slide.title.trim() && (
                  <div className="absolute inset-0 bg-zinc-950/55 flex items-end p-4 sm:p-7 md:p-10 pointer-events-none">
                    <div
                      className={`max-w-2xl text-white transition-all duration-500 delay-100 ${
                        isActive ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2'
                      }`}
                    >
                      {slide.badge && (
                        <span className="inline-flex items-center px-2.5 py-0.5 bg-[#c2410c] text-white rounded-md text-[11px] font-semibold mb-2">
                          {slide.badge}
                        </span>
                      )}
                      <h3 className="text-sm sm:text-xl md:text-2xl lg:text-3xl font-bold leading-snug text-white line-clamp-2">
                        {slide.title}
                      </h3>
                      {slide.subtitle && (
                        <p className="text-xs sm:text-sm text-zinc-200 mt-1 line-clamp-2 max-w-lg hidden sm:block">
                          {slide.subtitle}
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {slides.length > 1 && (
          <>
            <GlassButton
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                prev();
              }}
              className="hidden sm:flex absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-[10px] bg-black/55 hover:bg-black/75 text-white items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer z-10"
              aria-label="Previous Slide"
             material="tinted" tint={0.5}>
              <ChevronLeft className="w-5 h-5" strokeWidth={1.5} />
            </GlassButton>
            <GlassButton
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                next();
              }}
              className="hidden sm:flex absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-[10px] bg-black/55 hover:bg-black/75 text-white items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer z-10"
              aria-label="Next Slide"
             material="tinted" tint={0.5}>
              <ChevronRight className="w-5 h-5" strokeWidth={1.5} />
            </GlassButton>
          </>
        )}
      </div>

      {slides.length > 1 && (
        <div className="flex items-center justify-center gap-1.5 mt-2 sm:mt-2.5">
          {slides.map((_, dotIdx) => (
            <GlassButton
              key={dotIdx}
              type="button"
              onClick={() => setCurrentSlide(dotIdx)}
              className={`transition-all duration-200 cursor-pointer ${
                dotIdx === currentSlide 
                  ? 'w-4 h-1 rounded-full bg-[#c2410c]' 
                  : 'w-1 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700 hover:bg-zinc-400'
              }`}
              aria-label={`Go to slide ${dotIdx + 1}`}
             material="tinted" tint={0.5}/>
          ))}
        </div>
      )}
    </div>
  );
}
