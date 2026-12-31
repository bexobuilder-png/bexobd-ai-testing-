import React from 'react';

interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  key?: React.Key;
  className?: string;
  variant?: 'rectangular' | 'circular' | 'rounded' | 'text';
  shimmer?: boolean;
}

export function Skeleton({
  className = '',
  variant = 'rounded',
  shimmer: _shimmer = false,
  ...props
}: SkeletonProps) {
  const variantStyles = {
    rectangular: 'rounded-none',
    circular: 'rounded-full',
    rounded: 'rounded-xl',
    text: 'rounded-md h-4',
  };

  return (
    <div
      className={`bg-zinc-200 dark:bg-zinc-800/80 ${variantStyles[variant]} ${className}`}
      {...props}
    />
  );
}

/**
 * Product Card Skeleton
 */
export function ProductCardSkeleton({ count = 1 }: { count?: number }) {
  return (
    <>
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={`prod-skel-${idx}`}
          className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden flex flex-col h-full"
        >
          {/* Image skeleton */}
          <div className="relative w-full pt-[100%] bg-zinc-100 dark:bg-zinc-800/70">
            <div className="absolute top-2.5 left-2.5 right-2.5 flex justify-between items-center">
              <Skeleton className="w-16 h-5 rounded-md" />
              <Skeleton className="w-7 h-7 rounded-full" />
            </div>
          </div>

          {/* Details */}
          <div className="p-3.5 sm:p-4 flex-1 flex flex-col justify-between space-y-3">
            <div className="space-y-2">
              <Skeleton className="w-3/4 h-4 rounded-md" />
              <Skeleton className="w-1/2 h-3 rounded-md" />
            </div>

            {/* Price Box */}
            <div className="p-2.5 bg-zinc-50 dark:bg-zinc-900/60 rounded-[10px] space-y-1.5 border border-zinc-200/70 dark:border-zinc-800">
              <div className="flex justify-between items-center">
                <Skeleton className="w-14 h-3 rounded" />
                <Skeleton className="w-16 h-4 rounded" />
              </div>
              <div className="flex justify-between items-center">
                <Skeleton className="w-14 h-3 rounded" />
                <Skeleton className="w-16 h-4 rounded" />
              </div>
            </div>

            {/* Action Buttons */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <Skeleton className="h-9 rounded-[10px] w-full" />
              <Skeleton className="h-9 rounded-[10px] w-full" />
            </div>
          </div>
        </div>
      ))}
    </>
  );
}

/**
 * Top Slider / Banner Skeleton
 */
export function SliderSkeleton() {
  return (
    <div className="w-full relative rounded-xl overflow-hidden bg-zinc-200 dark:bg-zinc-800/80 aspect-[21/9] sm:aspect-[24/9] md:aspect-[3/1] max-h-[360px] flex items-center justify-between p-6 border border-zinc-200 dark:border-zinc-800">
      <div className="space-y-3 max-w-md hidden sm:block">
        <Skeleton className="h-7 w-48 rounded-[8px] bg-zinc-300 dark:bg-zinc-700" />
        <Skeleton className="h-4 w-72 rounded-md bg-zinc-300 dark:bg-zinc-700" />
        <Skeleton className="h-9 w-32 rounded-[10px] bg-zinc-300 dark:bg-zinc-700 mt-2" />
      </div>
      <div className="flex gap-2 absolute bottom-3 left-1/2 -translate-x-1/2">
        <Skeleton className="w-2.5 h-2.5 rounded-full" />
        <Skeleton className="w-6 h-2.5 rounded-full" />
        <Skeleton className="w-2.5 h-2.5 rounded-full" />
      </div>
    </div>
  );
}

/**
 * Overview Cards Skeleton (Top 4 Stat cards in Dashboard)
 */
export function OverviewCardsSkeleton() {
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
      {Array.from({ length: 4 }).map((_, idx) => (
        <div
          key={`stat-skel-${idx}`}
          className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 p-4 sm:p-5 flex items-center justify-between"
        >
          <div className="space-y-2 flex-1">
            <Skeleton className="w-20 h-3 rounded" />
            <Skeleton className="w-24 h-6 rounded-md" />
            <Skeleton className="w-16 h-2.5 rounded" />
          </div>
          <Skeleton className="w-11 h-11 rounded-[10px] shrink-0 ml-3" />
        </div>
      ))}
    </div>
  );
}

/**
 * Table Row Skeleton for Orders, Statement, Recharges, Payouts, Admin Tables
 */
export function TableSkeleton({
  rows = 5,
  cols = 5,
  showHeader = true,
}: {
  rows?: number;
  cols?: number;
  showHeader?: boolean;
}) {
  return (
    <div className="w-full bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
      {showHeader && (
        <div className="p-4 bg-zinc-50 dark:bg-zinc-900/60 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-4">
          <Skeleton className="h-5 w-36 rounded-md" />
          <div className="flex gap-2">
            <Skeleton className="h-8 w-24 rounded-[8px]" />
            <Skeleton className="h-8 w-8 rounded-[8px]" />
          </div>
        </div>
      )}
      <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
        {Array.from({ length: rows }).map((_, rIdx) => (
          <div
            key={`row-skel-${rIdx}`}
            className="p-4 flex items-center justify-between gap-4"
          >
            <div className="flex items-center gap-3 flex-1">
              <Skeleton className="w-9 h-9 rounded-[10px] shrink-0" />
              <div className="space-y-1.5 flex-1">
                <Skeleton className="h-4 w-40 rounded" />
                <Skeleton className="h-3 w-24 rounded" />
              </div>
            </div>
            {Array.from({ length: Math.max(1, cols - 2) }).map((_, cIdx) => (
              <Skeleton
                key={`cell-skel-${cIdx}`}
                className="h-4 w-20 rounded hidden sm:block"
              />
            ))}
            <Skeleton className="h-7 w-20 rounded-[8px] shrink-0" />
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Learning Video Card Skeleton
 */
export function VideoCardSkeleton({ count = 3 }: { count?: number }) {
  return (
    <>
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={`vid-skel-${idx}`}
          className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden flex flex-col"
        >
          <div className="relative pt-[56.25%] bg-zinc-200 dark:bg-zinc-800">
            <div className="absolute inset-0 flex items-center justify-center">
              <Skeleton className="w-12 h-12 rounded-full" />
            </div>
          </div>
          <div className="p-4 space-y-2 flex-1 flex flex-col justify-between">
            <div className="space-y-1.5">
              <Skeleton className="h-4 w-3/4 rounded" />
              <Skeleton className="h-3 w-full rounded" />
            </div>
            <div className="flex justify-between items-center pt-2">
              <Skeleton className="h-3 w-16 rounded" />
              <Skeleton className="h-8 w-24 rounded-[8px]" />
            </div>
          </div>
        </div>
      ))}
    </>
  );
}

/**
 * Category Horizontal Chip Skeleton
 */
export function CategoryPillSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar py-1">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={`cat-pill-${idx}`}
          className="flex items-center gap-2 px-3.5 py-2 rounded-[10px] bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 shrink-0"
        >
          <Skeleton className="w-5 h-5 rounded-md shrink-0" />
          <Skeleton className="w-16 h-3.5 rounded" />
        </div>
      ))}
    </div>
  );
}

/**
 * Support Ticket / Notification Item Skeleton
 */
export function ListItemSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={`list-skel-${idx}`}
          className="p-4 bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <Skeleton className="w-10 h-10 rounded-[10px] shrink-0" />
            <div className="space-y-1.5 min-w-0 flex-1">
              <Skeleton className="h-4 w-48 rounded" />
              <Skeleton className="h-3 w-32 rounded" />
            </div>
          </div>
          <Skeleton className="h-6 w-16 rounded-md shrink-0" />
        </div>
      ))}
    </div>
  );
}

/**
 * Product Details Page Full Skeleton
 */
export function ProductDetailSkeleton() {
  return (
    <div className="max-w-6xl mx-auto py-6 px-4">
      <div className="mb-4">
        <Skeleton className="h-9 w-28 rounded-[10px]" />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Gallery */}
        <div className="lg:col-span-6 space-y-4">
          <div className="aspect-square w-full rounded-xl bg-zinc-200 dark:bg-zinc-800" />
          <div className="flex gap-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={`thumb-${i}`} className="w-16 h-16 rounded-[10px] shrink-0" />
            ))}
          </div>
        </div>
        {/* Info Module */}
        <div className="lg:col-span-6 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-6 space-y-5">
          <div className="space-y-2">
            <Skeleton className="h-4 w-24 rounded" />
            <Skeleton className="h-7 w-3/4 rounded-[8px]" />
            <Skeleton className="h-4 w-32 rounded" />
          </div>

          <div className="p-4 bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200/70 dark:border-zinc-800 rounded-[10px] space-y-2">
            <Skeleton className="h-6 w-32 rounded" />
            <Skeleton className="h-4 w-48 rounded" />
          </div>

          {/* Size & Color options */}
          <div className="space-y-2">
            <Skeleton className="h-4 w-20 rounded" />
            <div className="flex gap-2">
              <Skeleton className="h-9 w-12 rounded-[8px]" />
              <Skeleton className="h-9 w-12 rounded-[8px]" />
              <Skeleton className="h-9 w-12 rounded-[8px]" />
            </div>
          </div>

          {/* Quantity & CTA */}
          <div className="space-y-3 pt-3">
            <Skeleton className="h-12 w-full rounded-[10px]" />
            <Skeleton className="h-12 w-full rounded-[10px]" />
          </div>
        </div>
      </div>
    </div>
  );
}
