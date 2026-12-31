import React from 'react';

export function ProfileOverviewSkeleton() {
  return (
    <div className="-mx-2 min-[360px]:-mx-3 -mt-2.5 sm:mx-0 sm:mt-0 bg-[#fafaf9] dark:bg-[#09090b] sm:rounded-xl px-3 pt-3 pb-6 sm:p-5 space-y-4 max-w-3xl sm:mx-auto">
      {/* Identity Card Skeleton */}
      <div className="h-44 sm:h-48 rounded-xl bg-zinc-200 dark:bg-zinc-800" />

      {/* Nav Cards Skeleton */}
      <div className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 divide-y divide-zinc-200 dark:divide-zinc-800">
        {[1, 2, 3, 4, 5, 6].map((i) => (
          <div key={i} className="h-16 p-4 flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-[8px] bg-zinc-200 dark:bg-zinc-800 shrink-0" />
            <div className="space-y-1.5 flex-1">
              <div className="w-32 h-3.5 bg-zinc-200 dark:bg-zinc-800 rounded" />
              <div className="w-48 h-2.5 bg-zinc-100 dark:bg-zinc-800/70 rounded" />
            </div>
          </div>
        ))}
      </div>

      {/* Secondary Actions Skeleton */}
      <div className="h-28 rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800" />
    </div>
  );
}

export function ProfileDetailSkeleton() {
  return (
    <div className="space-y-4 max-w-3xl mx-auto">
      <div className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 p-5 space-y-4">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-2 border-b border-zinc-200 dark:border-zinc-800/60 last:border-0"
          >
            <div className="w-28 h-4 bg-zinc-200 dark:bg-zinc-800 rounded" />
            <div className="w-full sm:w-64 h-10 bg-zinc-100 dark:bg-zinc-900 rounded-[10px]" />
          </div>
        ))}
      </div>
    </div>
  );
}
