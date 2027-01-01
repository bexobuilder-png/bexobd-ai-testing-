import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ShoppingCart, X } from 'lucide-react';
import { toBengaliNumber } from '../../data/categoryCatalog';
import { GlassButton, GlassCard } from '../liquid-glass';

export interface AddedToCartEventDetail {
  name: string;
  price?: number;
  quantity?: number;
}

const RECENT_CART_TOAST_KEY = 'bexo_recent_cart_toast';

export function emitAddedToCartToast(detail: AddedToCartEventDetail) {
  try {
    sessionStorage.setItem(
      RECENT_CART_TOAST_KEY,
      JSON.stringify({ ...detail, ts: Date.now() })
    );
  } catch {
    // Ignore sessionStorage restrictions
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bexo_added_to_cart', { detail }));
  }
}

export default function AddedToCartToastCard() {
  const navigate = useNavigate();
  const [toastItem, setToastItem] = useState<AddedToCartEventDetail | null>(null);

  useEffect(() => {
    let hideTimer: ReturnType<typeof setTimeout> | null = null;

    const showToast = (detail: AddedToCartEventDetail) => {
      setToastItem(detail);
      if (hideTimer) clearTimeout(hideTimer);
      hideTimer = setTimeout(() => {
        setToastItem(null);
      }, 6500);
    };

    try {
      const savedRaw = sessionStorage.getItem(RECENT_CART_TOAST_KEY);
      if (savedRaw) {
        sessionStorage.removeItem(RECENT_CART_TOAST_KEY);
        const parsed = JSON.parse(savedRaw);
        if (parsed && parsed.name && Date.now() - Number(parsed.ts || 0) < 8000) {
          showToast({
            name: String(parsed.name),
            price: Number(parsed.price) || undefined,
            quantity: Number(parsed.quantity) || 1,
          });
        }
      }
    } catch {
      // Ignore storage parse error
    }

    const handleAdded = (event: Event) => {
      const custom = event as CustomEvent<AddedToCartEventDetail>;
      if (!custom.detail?.name) return;
      try {
        sessionStorage.removeItem(RECENT_CART_TOAST_KEY);
      } catch {
        // Ignore
      }
      showToast(custom.detail);
    };

    window.addEventListener('bexo_added_to_cart', handleAdded);
    return () => {
      window.removeEventListener('bexo_added_to_cart', handleAdded);
      if (hideTimer) clearTimeout(hideTimer);
    };
  }, []);

  if (!toastItem) return null;

  return (
    <GlassCard
      material="tinted"
      surface="hybrid"
      className="fixed bottom-[calc(env(safe-area-inset-bottom,0px)+4.75rem)] lg:bottom-6 right-3 sm:right-6 z-[95] w-[calc(100vw-24px)] max-w-[380px] bg-white/75 dark:bg-[#111113]/80 border border-zinc-200/80 dark:border-zinc-800/80 rounded-xl p-3.5"
      role="status"
      aria-live="polite"
     tint={0.5}>
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-[10px] bg-orange-50 dark:bg-orange-950/50 border border-orange-200 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
          <ShoppingCart className="w-4 h-4" strokeWidth={1.5} />
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <span className="text-sm font-semibold text-zinc-900 dark:text-white leading-tight">
              কার্টে যুক্ত হয়েছে
            </span>
            <GlassButton
              type="button"
              onClick={() => setToastItem(null)}
              aria-label="নোটিফিকেশন বন্ধ করুন"
              size="sm"
              material="tinted"
              pull={false}
              className="!h-7 !w-7 !px-0 -mt-1 -mr-1 rounded-lg bg-white/30 dark:bg-white/5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
             tint={0.5}>
              <X className="w-4 h-4" strokeWidth={1.5} />
            </GlassButton>
          </div>

          <p className="text-xs text-zinc-600 dark:text-zinc-400 truncate mt-0.5">
            {toastItem.name}
          </p>

          <div className="flex items-center justify-between gap-2 mt-2.5">
            <span className="text-xs sm:text-sm font-semibold text-zinc-900 dark:text-white tabular-nums">
              {toastItem.price ? `৳${toBengaliNumber(toastItem.price)}` : 'তালিকায় যুক্ত'}
              {toastItem.quantity && toastItem.quantity > 1
                ? ` × ${toBengaliNumber(toastItem.quantity)}`
                : ''}
            </span>

            <GlassButton
              type="button"
              onClick={() => {
                setToastItem(null);
                navigate('/dashboard/cart');
              }}
              size="sm"
              material="tinted"
              pull={false}
              className="!h-8 !px-3 rounded-[10px] text-xs font-semibold text-white bg-[#c2410c] hover:bg-[#9a3412]"
             tint={0.5}>
              কার্ট দেখুন
            </GlassButton>
          </div>
        </div>
      </div>
    </GlassCard>
  );
}
