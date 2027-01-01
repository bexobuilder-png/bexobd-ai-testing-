import { useState, useEffect, useRef } from 'react';
import { Check, Clock, Hand, RefreshCw } from 'lucide-react';
import { toBengaliNumber } from '../../data/categoryCatalog';
import { GlassButton } from '@/components/liquid-glass';

interface HoldToConfirmOverlayProps {
  disabled?: boolean;
  isSubmitting: boolean;
  onComplete: () => Promise<void> | void;
  onCancelHint?: (hint: string) => void;
  holdDurationMs?: number;
}

export default function HoldToConfirmOverlay({
  disabled = false,
  isSubmitting,
  onComplete,
  onCancelHint,
  holdDurationMs = 2000
}: HoldToConfirmOverlayProps) {
  const [holdProgress, setHoldProgress] = useState(0);
  const [isHolding, setIsHolding] = useState(false);

  const rafRef = useRef<number | null>(null);
  const startRef = useRef<number | null>(null);
  const completedRef = useRef(false);
  const progressRef = useRef(0);
  const isSubmittingRef = useRef(isSubmitting);

  useEffect(() => {
    isSubmittingRef.current = isSubmitting;
  }, [isSubmitting]);

  const clearAnim = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  };

  const stopHold = (completed = false) => {
    clearAnim();
    startRef.current = null;
    setIsHolding(false);

    if (!completed && !completedRef.current) {
      if (progressRef.current > 4 && progressRef.current < 100 && onCancelHint) {
        onCancelHint('উত্তোলন নিশ্চিত করতে সম্পূর্ণ হওয়া পর্যন্ত বাটনটি চেপে ধরে রাখুন।');
      }
      progressRef.current = 0;
      setHoldProgress(0);
    }
  };

  // Global window pointer release listener so the overlay appearing over the screen
  // never prematurely triggers pointerleave/cancel on the underlying button
  useEffect(() => {
    if (!isHolding) return;

    const handleWindowRelease = () => {
      stopHold(false);
    };

    window.addEventListener('pointerup', handleWindowRelease);
    window.addEventListener('pointercancel', handleWindowRelease);
    window.addEventListener('blur', handleWindowRelease);

    return () => {
      window.removeEventListener('pointerup', handleWindowRelease);
      window.removeEventListener('pointercancel', handleWindowRelease);
      window.removeEventListener('blur', handleWindowRelease);
    };
  }, [isHolding]);

  useEffect(() => {
    return () => {
      clearAnim();
    };
  }, []);

  // Reset completion flag if submission fails and user retries
  useEffect(() => {
    if (!isSubmitting && completedRef.current && holdProgress === 0) {
      completedRef.current = false;
    }
  }, [isSubmitting, holdProgress]);

  const startHold = () => {
    if (disabled || isSubmitting || isHolding) return;
    completedRef.current = false;
    progressRef.current = 0;
    setHoldProgress(0);
    if (onCancelHint) onCancelHint('');
    setIsHolding(true);
    startRef.current = performance.now();

    const tick = (now: number) => {
      if (startRef.current === null) return;
      const elapsed = now - startRef.current;
      const pct = Math.min(100, (elapsed / holdDurationMs) * 100);
      progressRef.current = pct;
      setHoldProgress(pct);

      if (pct >= 100) {
        completedRef.current = true;
        stopHold(true);
        void Promise.resolve(onComplete()).finally(() => {
          // Allow future retries if an error occurred
          setTimeout(() => {
            if (!isSubmittingRef.current) {
              progressRef.current = 0;
              setHoldProgress(0);
              completedRef.current = false;
            }
          }, 300);
        });
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
  };

  const remainingSeconds = Math.max(
    1,
    Math.ceil(((100 - holdProgress) / 100) * (holdDurationMs / 1000))
  );
  const showModal = isHolding || isSubmitting;
  const radius = 48;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - holdProgress / 100);

  return (
    <>
      {/* Primary Interactive Hold Button */}
      <div className="pt-0.5 pb-1">
        <GlassButton
          type="button"
          disabled={disabled || isSubmitting}
          onPointerDown={(e) => {
            e.preventDefault();
            startHold();
          }}
          onKeyDown={(e) => {
            if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
              e.preventDefault();
              startHold();
            }
          }}
          onKeyUp={(e) => {
            if (e.key === ' ' || e.key === 'Enter') {
              e.preventDefault();
              stopHold(false);
            }
          }}
          onContextMenu={(e) => e.preventDefault()}
          className={`relative w-full min-h-[54px] rounded-[10px] border transition-colors overflow-hidden select-none touch-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
            isHolding
              ? 'border-[#c2410c] bg-[#c2410c]/5 dark:bg-[#c2410c]/10 text-zinc-900 dark:text-zinc-100'
              : 'border-zinc-300 dark:border-zinc-700 bg-white dark:bg-[#111113] hover:border-[#c2410c]/60 text-zinc-900 dark:text-zinc-100'
          }`}
         material="tinted" tint={0.5}>
          {/* Subtle live fill bar */}
          <span
            className="absolute inset-y-0 left-0 bg-[#c2410c]/20 dark:bg-[#c2410c]/25 pointer-events-none transition-none"
            style={{ width: `${holdProgress}%` }}
          />
          <span className="relative z-10 flex items-center justify-center gap-3 px-4 py-2.5">
            <span className="w-8 h-8 rounded-[8px] bg-[#c2410c]/10 border border-[#c2410c]/20 text-[#c2410c] flex items-center justify-center shrink-0">
              {isSubmitting ? (
                <RefreshCw className="w-4 h-4 animate-spin" strokeWidth={1.5} />
              ) : (
                <Hand className="w-4 h-4" strokeWidth={1.5} />
              )}
            </span>
            <span className="text-sm sm:text-base font-bold tracking-tight">
              {isSubmitting ? 'উত্তোলন প্রসেস হচ্ছে...' : 'সেন্ড মানি করতে ট্যাপ করে ধরে রাখুন'}
            </span>
          </span>
        </GlassButton>
      </div>

      {/* Hold Progress Modal Overlay */}
      {showModal && (
        <div
          className="fixed inset-0 z-50 bg-zinc-950/65 flex items-center justify-center p-4 select-none touch-none"
          onContextMenu={(e) => e.preventDefault()}
        >
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl max-w-xs w-full p-6 shadow-xl text-center space-y-4">
            {/* Progress Ring */}
            <div className="relative w-32 h-32 mx-auto flex items-center justify-center">
              <svg
                className="w-32 h-32 -rotate-90 relative z-10"
                viewBox="0 0 112 112"
                aria-hidden="true"
              >
                <circle
                  cx="56"
                  cy="56"
                  r={radius}
                  stroke="currentColor"
                  strokeWidth="7"
                  fill="none"
                  className="text-zinc-200 dark:text-zinc-800"
                />
                <circle
                  cx="56"
                  cy="56"
                  r={radius}
                  stroke={isSubmitting || holdProgress >= 100 ? '#16a34a' : '#c2410c'}
                  strokeWidth="7"
                  strokeLinecap="round"
                  fill="none"
                  strokeDasharray={circumference}
                  strokeDashoffset={isSubmitting ? 0 : strokeDashoffset}
                />
              </svg>

              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center pointer-events-none">
                {isSubmitting || holdProgress >= 100 ? (
                  <div className="w-12 h-12 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                    {isSubmitting ? (
                      <RefreshCw className="w-6 h-6 animate-spin" strokeWidth={1.5} />
                    ) : (
                      <Check className="w-6 h-6" strokeWidth={2} />
                    )}
                  </div>
                ) : (
                  <div className="w-14 h-14 rounded-xl bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-400 flex flex-col items-center justify-center">
                    <Hand className="w-5 h-5" strokeWidth={1.5} />
                    <span className="text-[11px] font-bold tabular-nums mt-0.5">
                      {Math.round(holdProgress)}%
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-1">
              <h3 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-zinc-100">
                {isSubmitting ? 'উত্তোলন সম্পন্ন হচ্ছে...' : 'দয়া করে বাটনটি ধরে রাখুন'}
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                {isSubmitting
                  ? 'আপনার অনুরোধটি নিরাপদে যাচাই ও সংরক্ষণ করা হচ্ছে।'
                  : 'পেমেন্ট নিশ্চিত করতে কিছুক্ষণ ধরে রাখুন...'}
              </p>
            </div>

            {/* Countdown Indicator */}
            {!isSubmitting && holdProgress < 100 && (
              <div className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 text-xs font-semibold tabular-nums">
                <Clock className="w-3.5 h-3.5 text-[#c2410c] shrink-0" strokeWidth={1.5} />
                <span>আরও {toBengaliNumber(remainingSeconds)} সেকেন্ড</span>
              </div>
            )}

            {/* Linear Progress Strip */}
            <div className="w-full h-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-none ${
                  isSubmitting || holdProgress >= 100 ? 'bg-emerald-600' : 'bg-[#c2410c]'
                }`}
                style={{ width: `${isSubmitting ? 100 : holdProgress}%` }}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
