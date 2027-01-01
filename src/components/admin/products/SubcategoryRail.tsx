import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  Plus,
} from 'lucide-react';
import { MainCategorySection, SubCategoryItem, toBengaliNumber } from '../../../data/categoryCatalog';
import { getCategoryMediaUrl, handleHdImageError } from '../../../lib/imageOptimizer';
import { GlassButton } from '@/components/liquid-glass';
import { GlassLayer } from '@/components/liquid-glass';

export interface SubcategoryRailProps {
  mainCategory: MainCategorySection;
  selectedSubcategory?: string;
  checkedSubcategoryIds: string[];
  onSelectSubcategory: (subId?: string) => void;
  onToggleCheckSubcategory: (sub: SubCategoryItem) => void;
  onOpenCreateSubCat: (mainCatId: string) => void;
}

export default function SubcategoryRail({
  mainCategory,
  selectedSubcategory,
  checkedSubcategoryIds,
  onSelectSubcategory,
  onToggleCheckSubcategory,
  onOpenCreateSubCat,
}: SubcategoryRailProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef({ active: false, startX: 0, scrollLeft: 0, moved: false });
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const subs = mainCategory.subcategories || [];
  const checkedSet = new Set(checkedSubcategoryIds);

  const updateScrollArrows = () => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  };

  useEffect(() => {
    updateScrollArrows();
    const el = scrollRef.current;
    if (!el) return;
    const raf = requestAnimationFrame(() => {
      const activeTile = el.querySelector('[data-active-sub-tile="true"]') as HTMLElement | null;
      if (activeTile) {
        activeTile.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      }
      updateScrollArrows();
    });
    return () => cancelAnimationFrame(raf);
  }, [mainCategory.id, selectedSubcategory, subs.length]);

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = scrollRef.current;
    if (!el) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && el.scrollWidth > el.clientWidth) {
      el.scrollLeft += e.deltaY;
      updateScrollArrows();
    }
  };

  const handlePointerDown = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = scrollRef.current;
    if (!el) return;
    dragStateRef.current = {
      active: true,
      startX: e.pageX - el.offsetLeft,
      scrollLeft: el.scrollLeft,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st.active) return;
    const el = scrollRef.current;
    if (!el) return;
    const x = e.pageX - el.offsetLeft;
    const walk = x - st.startX;
    if (Math.abs(walk) > 6) st.moved = true;
    if (st.moved) {
      el.scrollLeft = st.scrollLeft - walk;
      updateScrollArrows();
    }
  };

  const handlePointerUp = () => {
    dragStateRef.current.active = false;
    window.setTimeout(() => {
      dragStateRef.current.moved = false;
    }, 0);
  };

  const scrollByAmount = (delta: number) => {
    scrollRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
  };

  return (
    <section
      aria-label={`${mainCategory.nameBn || mainCategory.name} সাব-ক্যাটাগরি`}
      className="bg-zinc-50/80 dark:bg-zinc-900/50 border border-zinc-200 dark:border-zinc-800 rounded-xl p-3 space-y-2.5"
     data-glass-host="">
      <GlassLayer tint={0.5} swell={false} />
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-bold text-zinc-800 dark:text-zinc-200 truncate">
            {mainCategory.nameBn || mainCategory.name} › সাব-ক্যাটাগরি
          </span>
          <span className="px-1.5 py-0.5 rounded-md bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 text-[10px] font-mono tabular-nums font-semibold">
            {toBengaliNumber(subs.length)}
          </span>
        </div>

        <GlassButton
          type="button"
          onClick={() => onOpenCreateSubCat(mainCategory.id)}
          className="min-h-[34px] px-2.5 rounded-lg border border-orange-200 dark:border-orange-900/60 bg-orange-50 dark:bg-orange-950/30 hover:bg-orange-100 dark:hover:bg-orange-950/50 text-[#c2410c] dark:text-orange-300 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
         material="tinted" tint={0.5}>
          <Plus className="w-3.5 h-3.5" strokeWidth={2} />
          <span>সাব-ক্যাটাগরি</span>
        </GlassButton>
      </div>

      {subs.length === 0 ? (
        <p className="text-xs text-zinc-500 dark:text-zinc-400 py-1.5">
          এই ক্যাটাগরিতে এখনো কোনো সাব-ক্যাটাগরি যুক্ত হয়নি।
        </p>
      ) : (
        <div className="relative flex items-center gap-1.5">
          <GlassButton
            type="button"
            onClick={() => scrollByAmount(-260)}
            disabled={!canScrollLeft}
            aria-label="সাব-ক্যাটাগরি বামে স্ক্রল করুন"
            className="hidden sm:inline-flex items-center justify-center w-8 h-8 rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 shrink-0 transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
           size="sm" material="tinted" tint={0.5}>
            <ChevronLeft className="w-4 h-4" />
          </GlassButton>

          <div
            ref={scrollRef}
            onScroll={updateScrollArrows}
            onWheel={handleWheel}
            onMouseDown={handlePointerDown}
            onMouseMove={handlePointerMove}
            onMouseUp={handlePointerUp}
            onMouseLeave={handlePointerUp}
            className="flex items-stretch gap-2 overflow-x-auto no-scrollbar snap-x snap-mandatory py-0.5 flex-1 min-w-0 cursor-grab active:cursor-grabbing"
          >
            {subs.map((sub) => {
              const isSelected =
                selectedSubcategory === sub.id || selectedSubcategory === sub.slug;
              const isChecked = checkedSet.has(sub.id);
              const imgUrl = sub.image ? getCategoryMediaUrl(sub.image, 160) : '';

              return (
                <div
                  key={sub.id}
                  data-active-sub-tile={isSelected ? 'true' : undefined}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    if (dragStateRef.current.moved) return;
                    // Clicking active subcategory clears back to whole category
                    onSelectSubcategory(isSelected ? undefined : sub.id);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectSubcategory(isSelected ? undefined : sub.id);
                    }
                  }}
                  className={`relative shrink-0 snap-start min-h-[56px] w-[176px] sm:w-[190px] rounded-xl border p-2 flex items-center gap-2.5 text-left transition-all cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] ${
                    isSelected
                      ? 'border-[#c2410c] bg-orange-50 dark:bg-orange-950/35 ring-1 ring-[#c2410c]/40'
                      : isChecked
                      ? 'border-[#104b98] bg-blue-50/60 dark:bg-blue-950/25'
                      : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113] hover:border-zinc-300 dark:hover:border-zinc-700'
                  }`}
                >
                  {/* Separate multi-select checkbox */}
                  <GlassButton
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleCheckSubcategory(sub);
                    }}
                    aria-label={`${sub.name} সিলেক্ট করুন`}
                    aria-pressed={isChecked}
                    className={`w-6 h-6 rounded-md border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                      isChecked
                        ? 'bg-[#104b98] border-[#104b98] text-white'
                        : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-300 dark:border-zinc-600 text-transparent hover:border-[#104b98]'
                    }`}
                   material="tinted" tint={0.5}>
                    <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
                  </GlassButton>

                  {/* Subcategory Thumbnail */}
                  <div className="w-10 h-10 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 overflow-hidden shrink-0 flex items-center justify-center">
                    {imgUrl ? (
                      <img
                        src={imgUrl}
                        alt={sub.name}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        onError={handleHdImageError}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <ImageIcon className="w-4 h-4 text-zinc-400" strokeWidth={1.5} />
                    )}
                  </div>

                  {/* Name & Count */}
                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-xs font-semibold truncate ${
                        isSelected
                          ? 'text-[#c2410c] dark:text-orange-300'
                          : 'text-zinc-800 dark:text-zinc-100'
                      }`}
                      title={sub.name}
                    >
                      {sub.name}
                    </p>
                    <span
                      className={`inline-block mt-0.5 text-[10px] font-mono tabular-nums font-semibold ${
                        isSelected
                          ? 'text-[#c2410c] dark:text-orange-300'
                          : 'text-zinc-500 dark:text-zinc-400'
                      }`}
                    >
                      {toBengaliNumber(sub.count)} টি
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          <GlassButton
            type="button"
            onClick={() => scrollByAmount(260)}
            disabled={!canScrollRight}
            aria-label="সাব-ক্যাটাগরি ডানে স্ক্রল করুন"
            className="hidden sm:inline-flex items-center justify-center w-8 h-8 rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 shrink-0 transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
           size="sm" material="tinted" tint={0.5}>
            <ChevronRight className="w-4 h-4" />
          </GlassButton>
        </div>
      )}
    </section>
  );
}
