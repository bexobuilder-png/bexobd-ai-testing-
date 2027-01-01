import type React from 'react';
import { Lock } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';

interface LockedPriceTagProps {
  size?: 'compact' | 'grid' | 'detail' | 'detail-row';
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  title?: string;
}

export default function LockedPriceTag({
  size = 'compact',
  onClick,
  title = 'পাইকারি দাম দেখতে ক্লিক করুন',
}: LockedPriceTagProps) {
  const isGrid = size === 'grid';
  const isDetail = size === 'detail';
  const isDetailRow = size === 'detail-row';

  const content = (
    <>
      {!isDetail && !isDetailRow && (
        <span
          className="inline-flex items-center gap-0.5 text-[10px] sm:text-[11px] font-semibold text-zinc-400/90 dark:text-zinc-500 line-through decoration-zinc-400/80 select-none"
          aria-hidden="true"
        >
          <span>৳</span>
          <span
            className={`inline-block rounded-sm bg-zinc-300/85 dark:bg-zinc-600/75 blur-[1.5px] ${
              isGrid ? 'w-7 h-2.5' : 'w-5 sm:w-6 h-2'
            }`}
          />
        </span>
      )}

      <span
        className={`inline-flex items-center gap-1 rounded-lg bg-[#ef233c]/[0.07] dark:bg-rose-500/15 border border-[#ef233c]/25 dark:border-rose-400/30 transition-colors ${
          onClick
            ? 'group-hover/price:bg-[#ef233c]/12 group-hover/price:border-[#ef233c]/50'
            : ''
        } ${
          isGrid
            ? 'px-2.5 py-0.5'
            : isDetail || isDetailRow
            ? 'px-2 py-0.5'
            : 'px-1.5 sm:px-2 py-0.5'
        }`}
      >
        <span
          className={`font-bold text-[#ef233c] dark:text-rose-400 leading-none select-none ${
            isGrid || isDetailRow ? 'text-xs sm:text-sm' : 'text-[11px] sm:text-xs'
          }`}
        >
          ৳
        </span>
        <span className="inline-flex items-center gap-[2px] blur-[2px] select-none" aria-hidden="true">
          <span
            className={`rounded-[2px] bg-[#ef233c]/85 dark:bg-rose-400/85 ${
              isGrid || isDetailRow ? 'w-3 h-3' : 'w-2.5 h-2.5'
            }`}
          />
          <span
            className={`rounded-[2px] bg-[#ef233c]/70 dark:bg-rose-400/70 ${
              isGrid || isDetailRow ? 'w-4 h-3' : 'w-3.5 h-2.5'
            }`}
          />
        </span>
        <Lock
          className={`text-[#ef233c] dark:text-rose-400 shrink-0 stroke-[1.75] ${
            isGrid || isDetailRow ? 'w-3 h-3' : 'w-2.5 h-2.5 sm:w-3 sm:h-3'
          }`}
        />
      </span>
    </>
  );

  if (onClick) {
    return (
      <GlassButton
        type="button"
        onClick={onClick}
        title={title}
        aria-label="পাইকারি দাম আনলক করতে লগইন বা রেজিস্ট্রেশন করুন"
        className={`group/price inline-flex items-center justify-center cursor-pointer select-none touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ef233c]/40 rounded-lg ${
          isGrid ? 'gap-2 mb-1 mt-0.5' : isDetail || isDetailRow ? 'gap-1.5' : 'w-full gap-1.5 mt-1'
        }`}
       tint={0.5}>
        {content}
      </GlassButton>
    );
  }

  return (
    <span
      className={`inline-flex items-center justify-center select-none ${
        isGrid ? 'gap-2 mb-1 mt-0.5' : isDetail || isDetailRow ? 'gap-1.5' : 'w-full gap-1.5 mt-1'
      }`}
      aria-label="দাম লুকানো রয়েছে"
    >
      {content}
    </span>
  );
}
