import React, { useId } from 'react';
import { Lock } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { GlassButton } from '@/components/liquid-glass';

interface PublicProductImageOverlayProps {
  size?: 'sm' | 'md' | 'lg';
  unlockTarget?: string;
  onUnlockClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
}

export default function PublicProductImageOverlay({
  size = 'sm',
  unlockTarget = '/register?from=locked_product',
  onUnlockClick,
}: PublicProductImageOverlayProps) {
  const navigate = useNavigate();
  const uid = useId().replace(/:/g, '');
  const patternId = `chain-link-${size}-${uid}`;
  const isLarge = size === 'lg';
  const isMedium = size === 'md';

  const handleLockClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (onUnlockClick) {
      onUnlockClick(e);
      return;
    }
    navigate(unlockTarget);
  };

  return (
    <div className="absolute inset-0 z-[5] pointer-events-none select-none overflow-hidden flex items-center justify-center bg-zinc-950/[0.06] dark:bg-zinc-950/20">
      {/* Subtle diagonal repeating BexoBD watermark marks */}
      <div className="absolute inset-0 flex flex-col justify-between py-[12%] px-[8%] opacity-35" aria-hidden="true">
        <div className="flex justify-between -rotate-12 text-[8px] sm:text-[10px] font-bold tracking-[0.2em] uppercase text-white/80 drop-shadow-[0_1px_2px_rgba(15,23,42,0.55)]">
          <span>BexoBD</span>
          <span>BexoBD</span>
        </div>
        <div className="flex justify-between -rotate-12 text-[8px] sm:text-[10px] font-bold tracking-[0.2em] uppercase text-white/80 drop-shadow-[0_1px_2px_rgba(15,23,42,0.55)]">
          <span>BexoBD</span>
          <span>BexoBD</span>
        </div>
      </div>

      {/* Horizontal Chain (শিকল) Watermark Strip across the middle */}
      <div className="relative w-full flex items-center justify-center">
        <svg
          className={`w-full ${isLarge ? 'h-9 sm:h-11' : isMedium ? 'h-7' : 'h-5 sm:h-6'} drop-shadow-[0_1px_3px_rgba(15,23,42,0.45)] opacity-75`}
          viewBox="0 0 240 28"
          preserveAspectRatio="xMidYMid slice"
          fill="none"
          aria-hidden="true"
        >
          <defs>
            <pattern
              id={patternId}
              width="28"
              height="28"
              patternUnits="userSpaceOnUse"
            >
              {/* Outer dark contrast edge */}
              <rect
                x="2"
                y="8"
                width="16"
                height="12"
                rx="6"
                stroke="rgba(15,23,42,0.34)"
                strokeWidth="3.6"
              />
              {/* Translucent white chain link */}
              <rect
                x="2"
                y="8"
                width="16"
                height="12"
                rx="6"
                stroke="rgba(255,255,255,0.78)"
                strokeWidth="2"
              />
              {/* Interlocking horizontal connector */}
              <line
                x1="14"
                y1="14"
                x2="28"
                y2="14"
                stroke="rgba(15,23,42,0.34)"
                strokeWidth="3.6"
                strokeLinecap="round"
              />
              <line
                x1="14"
                y1="14"
                x2="28"
                y2="14"
                stroke="rgba(255,255,255,0.82)"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </pattern>
          </defs>
          <rect width="240" height="28" fill={`url(#${patternId})`} />
        </svg>

        {/* Interactive Center Lock Seal -> navigates to Registration / Login */}
        <GlassButton
          type="button"
          onClick={handleLockClick}
          title="স্পষ্ট ছবি ও দাম দেখতে রেজিস্ট্রেশন বা লগইন করুন"
          aria-label="স্পষ্ট ছবি ও দাম দেখতে রেজিস্ট্রেশন বা লগইন করুন"
          className={`pointer-events-auto cursor-pointer absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-20 flex items-center justify-center gap-1 rounded-[8px] bg-zinc-900/85 hover:bg-[#c2410c] border border-white/65 hover:border-white text-white shadow-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
            isLarge
              ? 'px-3.5 py-1.5 text-[11px] sm:text-xs font-bold'
              : isMedium
              ? 'px-2.5 py-1 text-[10px] font-semibold'
              : 'w-7 h-7 sm:w-8 sm:h-8'
          }`}
         size="sm" material="tinted" tint={0.5}>
          <Lock className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
          {(isLarge || isMedium) && (
            <span className="tracking-wide whitespace-nowrap">
              {isLarge ? 'রেজিস্ট্রেশন / লগইন' : 'আনলক'}
            </span>
          )}
        </GlassButton>
      </div>
    </div>
  );
}
