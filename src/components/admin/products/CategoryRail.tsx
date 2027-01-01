import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  LayoutGrid,
  Layers,
  Plus,
  Rows3,
} from 'lucide-react';
import { MainCategorySection, toBengaliNumber } from '../../../data/categoryCatalog';
import { getCategoryMediaUrl, getThumbnailProductImageUrl, handleHdImageError } from '../../../lib/imageOptimizer';
import { GlassButton } from '@/components/liquid-glass';
import { GlassLayer } from '@/components/liquid-glass';

export interface CategoryRailProps {
  categories: MainCategorySection[];
  uncategorizedCount: number;
  selectedCategory: string;
  checkedCategoryIds: string[];
  loading?: boolean;
  expanded: boolean;
  onToggleExpanded: () => void;
  onSelectCategory: (catId: string) => void;
  onToggleCheckCategory: (catId: string) => void;
  onOpenCreateMainCat: () => void;
  fallbackProductImagesByCatId: Record<string, string>;
}

function getMainCategoryCoverUrl(
  cat: MainCategorySection,
  fallbackMap: Record<string, string>
): string {
  // Derive cover without DB change: first non-empty subcategory image -> first product image -> empty
  for (const sub of cat.subcategories || []) {
    if (sub.image && sub.image.trim()) {
      return getCategoryMediaUrl(sub.image, 280);
    }
  }
  const prodImg = fallbackMap[cat.id];
  if (prodImg && prodImg.trim()) {
    return getThumbnailProductImageUrl(prodImg, 280);
  }
  return '';
}

function CategoryTileCard({
  id,
  name,
  count,
  imageUrl,
  isActive = true,
  isSelected,
  isChecked,
  isUncategorized = false,
  expanded,
  onSelect,
  onToggleCheck,
}: {
  id: string;
  name: string;
  count: number;
  imageUrl: string;
  isActive?: boolean;
  isSelected: boolean;
  isChecked: boolean;
  isUncategorized?: boolean;
  expanded: boolean;
  onSelect: () => void;
  onToggleCheck: () => void;
}) {
  return (
    <div
      data-cat-tile-id={id}
      data-active-cat-tile={isSelected ? 'true' : undefined}
      onClick={onSelect}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
      className={`group relative shrink-0 snap-start rounded-xl border p-2 text-left transition-all cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] ${
        expanded ? 'w-full min-w-0' : 'w-[126px] sm:w-[138px]'
      } ${
        isSelected
          ? isUncategorized
            ? 'border-amber-500 bg-amber-50/80 dark:bg-amber-950/35 ring-1 ring-amber-500/40'
            : 'border-[#c2410c] bg-orange-50/80 dark:bg-orange-950/35 ring-1 ring-[#c2410c]/40'
          : isChecked
          ? 'border-[#104b98] bg-blue-50/50 dark:bg-blue-950/25'
          : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113] hover:border-zinc-300 dark:hover:border-zinc-700'
      }`}
    >
      {/* Separate multi-select checkbox (top-left) */}
      <GlassButton
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onToggleCheck();
        }}
        aria-label={`${name} সব প্রোডাক্ট সিলেক্ট করুন`}
        aria-pressed={isChecked}
        className={`absolute top-2.5 left-2.5 z-10 w-6 h-6 rounded-md border flex items-center justify-center transition-colors cursor-pointer ${
          isChecked
            ? 'bg-[#104b98] border-[#104b98] text-white'
            : 'bg-white/95 dark:bg-zinc-900/95 border-zinc-300 dark:border-zinc-600 text-transparent hover:border-[#104b98]'
        }`}
       material="tinted" tint={0.5}>
        <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
      </GlassButton>

      {/* Active/Inactive status dot (top-right) */}
      {!isUncategorized && (
        <span
          title={isActive ? 'সক্রিয় (দৃশ্যমান)' : 'লুকানো (Hidden)'}
          className={`absolute top-3 right-3 z-10 w-2.5 h-2.5 rounded-full ring-2 ring-white dark:ring-zinc-900 ${
            isActive ? 'bg-emerald-500' : 'bg-zinc-400 dark:bg-zinc-600'
          }`}
        />
      )}

      {/* Cover Image */}
      <div
        className={`w-full aspect-[4/3] rounded-lg overflow-hidden border flex items-center justify-center mb-1.5 ${
          isUncategorized
            ? 'bg-amber-100/70 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900/50 text-amber-700 dark:text-amber-400'
            : 'bg-zinc-100 dark:bg-zinc-900 border-zinc-200/70 dark:border-zinc-800 text-zinc-400'
        }`}
      >
        {isUncategorized ? (
          <HelpCircle className="w-7 h-7" strokeWidth={1.6} />
        ) : imageUrl ? (
          <img
            src={imageUrl}
            alt={name}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={handleHdImageError}
            className={`w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.03] ${
              !isActive ? 'grayscale opacity-60' : ''
            }`}
          />
        ) : (
          <Layers className="w-6 h-6" strokeWidth={1.5} />
        )}
      </div>

      {/* Name + Count */}
      <div className="space-y-1 min-w-0">
        <p
          className={`text-xs font-semibold truncate leading-snug ${
            isSelected
              ? isUncategorized
                ? 'text-amber-900 dark:text-amber-200'
                : 'text-[#c2410c] dark:text-orange-300'
              : 'text-zinc-800 dark:text-zinc-100'
          }`}
          title={name}
        >
          {name}
        </p>
        <div className="flex items-center justify-between gap-1">
          <span
            className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums font-semibold ${
              isSelected
                ? isUncategorized
                  ? 'bg-amber-600 text-white'
                  : 'bg-[#c2410c] text-white'
                : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300'
            }`}
          >
            {toBengaliNumber(count)} টি
          </span>
          {!isActive && !isUncategorized && (
            <span className="text-[10px] font-semibold text-zinc-500 dark:text-zinc-400">
              লুকানো
            </span>
          )}
          {isChecked && (
            <span className="text-[10px] font-semibold text-[#104b98] dark:text-blue-400">
              ✓
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

export default function CategoryRail({
  categories,
  uncategorizedCount,
  selectedCategory,
  checkedCategoryIds,
  loading = false,
  expanded,
  onToggleExpanded,
  onSelectCategory,
  onToggleCheckCategory,
  onOpenCreateMainCat,
  fallbackProductImagesByCatId,
}: CategoryRailProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef({ active: false, startX: 0, scrollLeft: 0, moved: false });
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollArrows = () => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  };

  useEffect(() => {
    if (expanded) return;
    updateScrollArrows();
    const el = scrollRef.current;
    if (!el) return;
    const onResize = () => updateScrollArrows();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [categories.length, expanded]);

  // Auto-scroll active category tile into view
  useEffect(() => {
    if (expanded) return;
    const el = scrollRef.current;
    if (!el) return;
    const raf = requestAnimationFrame(() => {
      const activeTile = el.querySelector('[data-active-cat-tile="true"]') as HTMLElement | null;
      if (activeTile) {
        activeTile.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      }
      updateScrollArrows();
    });
    return () => cancelAnimationFrame(raf);
  }, [selectedCategory, categories.length, expanded]);

  // Convert vertical mouse wheel to horizontal scroll inside rail
  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (expanded) return;
    const el = scrollRef.current;
    if (!el) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && el.scrollWidth > el.clientWidth) {
      el.scrollLeft += e.deltaY;
      updateScrollArrows();
    }
  };

  // Drag-to-scroll for mouse users
  const handlePointerDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (expanded) return;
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
    if (!st.active || expanded) return;
    const el = scrollRef.current;
    if (!el) return;
    const x = e.pageX - el.offsetLeft;
    const walk = x - st.startX;
    if (Math.abs(walk) > 6) {
      st.moved = true;
    }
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
    const el = scrollRef.current;
    if (!el) return;
    el.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const checkedSet = new Set(checkedCategoryIds);

  return (
    <section
      aria-label="ক্যাটাগরি নেভিগেশন"
      className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3 sm:p-4 space-y-3"
     data-glass-host="">
      <GlassLayer tint={0.5} swell={false} />
      {/* Rail Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-900/60 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
            <Layers className="w-4 h-4" strokeWidth={1.6} />
          </div>
          <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 truncate">
            মূল ক্যাটাগরি
          </h2>
          <span className="px-1.5 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 text-[11px] font-mono tabular-nums font-semibold">
            {toBengaliNumber(categories.length)}
          </span>
          {checkedCategoryIds.length > 0 && (
            <span className="px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/40 text-[#104b98] dark:text-blue-300 border border-blue-200 dark:border-blue-900/60 text-[11px] font-semibold tabular-nums">
              {toBengaliNumber(checkedCategoryIds.length)}টি চেক করা
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <GlassButton
            type="button"
            onClick={onToggleExpanded}
            className={`min-h-[38px] px-3 rounded-[10px] border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              expanded
                ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 border-zinc-900 dark:border-zinc-100'
                : 'bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200 dark:border-zinc-700'
            }`}
           material="tinted" tint={0.5}>
            {expanded ? (
              <>
                <Rows3 className="w-3.5 h-3.5" strokeWidth={1.6} />
                <span>রেল ভিউ</span>
              </>
            ) : (
              <>
                <LayoutGrid className="w-3.5 h-3.5" strokeWidth={1.6} />
                <span>সব দেখুন</span>
              </>
            )}
          </GlassButton>

          <GlassButton
            type="button"
            onClick={onOpenCreateMainCat}
            className="min-h-[38px] px-3 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
           material="tinted" tint={0.5}>
            <Plus className="w-3.5 h-3.5" strokeWidth={2} />
            <span>নতুন ক্যাটাগরি</span>
          </GlassButton>
        </div>
      </div>

      {/* Loading Skeleton Rail */}
      {loading && categories.length === 0 ? (
        <div className="flex items-stretch gap-2.5 overflow-hidden">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div
              key={idx}
              className="w-[126px] sm:w-[138px] shrink-0 rounded-xl border border-zinc-200 dark:border-zinc-800 p-2 space-y-2 animate-pulse"
            >
              <div className="w-full aspect-[4/3] rounded-lg bg-zinc-200 dark:bg-zinc-800" />
              <div className="h-3 w-4/5 rounded bg-zinc-200 dark:bg-zinc-800" />
              <div className="h-4 w-10 rounded bg-zinc-200 dark:bg-zinc-800" />
            </div>
          ))}
        </div>
      ) : expanded ? (
        /* EXPANDED MULTI-ROW GRID VIEW (all categories side by side) */
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-7 gap-2.5">
          {categories.map((cat) => (
            <CategoryTileCard
              key={cat.id}
              id={cat.id}
              name={cat.nameBn || cat.name}
              count={cat.totalCount}
              imageUrl={getMainCategoryCoverUrl(cat, fallbackProductImagesByCatId)}
              isActive={cat.isActive !== false}
              isSelected={selectedCategory === cat.id}
              isChecked={checkedSet.has(cat.id)}
              expanded={true}
              onSelect={() => onSelectCategory(cat.id)}
              onToggleCheck={() => onToggleCheckCategory(cat.id)}
            />
          ))}

          {/* Uncategorized tile at end */}
          <CategoryTileCard
            id="uncategorized"
            name="অশ্রেণীভুক্ত"
            count={uncategorizedCount}
            imageUrl=""
            isSelected={selectedCategory === 'uncategorized'}
            isChecked={checkedSet.has('uncategorized')}
            isUncategorized={true}
            expanded={true}
            onSelect={() => onSelectCategory('uncategorized')}
            onToggleCheck={() => onToggleCheckCategory('uncategorized')}
          />
        </div>
      ) : (
        /* HORIZONTAL SCROLLABLE RAIL */
        <div className="relative flex items-center gap-1.5">
          <GlassButton
            type="button"
            onClick={() => scrollByAmount(-320)}
            disabled={!canScrollLeft}
            aria-label="বামে স্ক্রল করুন"
            className="hidden sm:inline-flex items-center justify-center w-9 h-9 rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 shrink-0 transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
           material="tinted" tint={0.5}>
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
            className="flex items-stretch gap-2.5 overflow-x-auto no-scrollbar snap-x snap-mandatory py-1 flex-1 min-w-0 cursor-grab active:cursor-grabbing"
          >
            {categories.map((cat) => (
              <CategoryTileCard
                key={cat.id}
                id={cat.id}
                name={cat.nameBn || cat.name}
                count={cat.totalCount}
                imageUrl={getMainCategoryCoverUrl(cat, fallbackProductImagesByCatId)}
                isActive={cat.isActive !== false}
                isSelected={selectedCategory === cat.id}
                isChecked={checkedSet.has(cat.id)}
                expanded={false}
                onSelect={() => {
                  if (dragStateRef.current.moved) return;
                  onSelectCategory(cat.id);
                }}
                onToggleCheck={() => onToggleCheckCategory(cat.id)}
              />
            ))}

            {/* Uncategorized tile at end (no All Products tile) */}
            <CategoryTileCard
              id="uncategorized"
              name="অশ্রেণীভুক্ত"
              count={uncategorizedCount}
              imageUrl=""
              isSelected={selectedCategory === 'uncategorized'}
              isChecked={checkedSet.has('uncategorized')}
              isUncategorized={true}
              expanded={false}
              onSelect={() => {
                if (dragStateRef.current.moved) return;
                onSelectCategory('uncategorized');
              }}
              onToggleCheck={() => onToggleCheckCategory('uncategorized')}
            />
          </div>

          <GlassButton
            type="button"
            onClick={() => scrollByAmount(320)}
            disabled={!canScrollRight}
            aria-label="ডানে স্ক্রল করুন"
            className="hidden sm:inline-flex items-center justify-center w-9 h-9 rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 shrink-0 transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
           material="tinted" tint={0.5}>
            <ChevronRight className="w-4 h-4" />
          </GlassButton>
        </div>
      )}
    </section>
  );
}
