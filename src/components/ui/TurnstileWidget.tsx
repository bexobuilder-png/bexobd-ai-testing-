import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useTheme } from '../../contexts/ThemeContext';
import {
  buildRegistrationWhatsappSupportUrl,
  getCachedSiteSocialSettings,
} from '../../lib/siteSettingsService';
import AccountSupportCard from './AccountSupportCard';
import { GlassButton } from '@/components/liquid-glass';

declare global {
  interface Window {
    turnstile?: {
      render: (container: HTMLElement | string, params: Record<string, any>) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
  }
}

const TURNSTILE_SCRIPT_URL =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

let turnstileScriptPromise: Promise<void> | null = null;

function loadTurnstileScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Window unavailable'));
  }
  if (window.turnstile && typeof window.turnstile.render === 'function') {
    return Promise.resolve();
  }
  if (turnstileScriptPromise) {
    return turnstileScriptPromise;
  }

  turnstileScriptPromise = new Promise<void>((resolve, reject) => {
    let settled = false;
    const timeoutId = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        turnstileScriptPromise = null;
        reject(new Error('Turnstile script timeout'));
      }
    }, 12_000);

    const finishOk = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      resolve();
    };

    const finishErr = (err: Error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      turnstileScriptPromise = null;
      reject(err);
    };

    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-bexo-turnstile="true"]'
    );
    if (existing) {
      if (window.turnstile && typeof window.turnstile.render === 'function') {
        finishOk();
        return;
      }
      existing.addEventListener('load', () => finishOk(), { once: true });
      existing.addEventListener(
        'error',
        () => finishErr(new Error('Turnstile script failed to load')),
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = TURNSTILE_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.setAttribute('data-bexo-turnstile', 'true');
    script.onload = () => {
      if (window.turnstile && typeof window.turnstile.render === 'function') {
        finishOk();
      } else {
        finishErr(new Error('Turnstile API unavailable after script load'));
      }
    };
    script.onerror = () => {
      script.remove();
      finishErr(new Error('Turnstile script blocked or failed to load'));
    };
    document.head.appendChild(script);
  });

  return turnstileScriptPromise;
}

export function isTurnstileConfigured(): boolean {
  const siteKey = String(import.meta.env.VITE_TURNSTILE_SITE_KEY || '').trim();
  return Boolean(siteKey && siteKey !== 'YOUR_SITE_KEY');
}

export interface TurnstileWidgetProps {
  onTokenChange: (token: string) => void;
  resetKey?: number;
  enabled?: boolean;
  className?: string;
  supportWhatsappUrl?: string;
  supportPrompt?: string;
  supportLabel?: string;
  supportNumber?: string;
  onRepeatedFailure?: () => void;
}

export default function TurnstileWidget({
  onTokenChange,
  resetKey = 0,
  enabled = true,
  className = '',
  supportWhatsappUrl,
  supportPrompt,
  supportLabel,
  supportNumber,
  onRepeatedFailure,
}: TurnstileWidgetProps) {
  const { theme } = useTheme();
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onTokenChangeRef = useRef(onTokenChange);
  const onRepeatedFailureRef = useRef(onRepeatedFailure);
  onTokenChangeRef.current = onTokenChange;
  onRepeatedFailureRef.current = onRepeatedFailure;

  const siteKey = String(import.meta.env.VITE_TURNSTILE_SITE_KEY || '').trim();
  const isSiteKeyConfigured = Boolean(enabled && siteKey && siteKey !== 'YOUR_SITE_KEY');

  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadAttempt, setReloadAttempt] = useState(0);
  const [failureCount, setFailureCount] = useState(0);

  useEffect(() => {
    onTokenChangeRef.current('');

    if (!isSiteKeyConfigured) {
      setLoadFailed(false);
      return;
    }

    let cancelled = false;
    setLoadFailed(false);

    const recordLoadFailure = () => {
      if (cancelled) return;
      onTokenChangeRef.current('');
      setLoadFailed(true);
      setFailureCount((prev) => {
        const next = prev + 1;
        if (next >= 3) {
          onRepeatedFailureRef.current?.();
        }
        return next;
      });
    };

    loadTurnstileScript()
      .then(() => {
        if (cancelled || !containerRef.current || !window.turnstile) return;

        if (widgetIdRef.current) {
          try {
            window.turnstile.remove(widgetIdRef.current);
          } catch {
            // ignore removal error
          }
          widgetIdRef.current = null;
        }

        containerRef.current.innerHTML = '';
        const widgetId = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          theme: theme === 'dark' ? 'dark' : 'light',
          language: 'bn',
          callback: (token: string) => {
            if (!cancelled) {
              setLoadFailed(false);
              setFailureCount(0);
              onTokenChangeRef.current(token || '');
            }
          },
          'expired-callback': () => {
            if (!cancelled) {
              onTokenChangeRef.current('');
              if (widgetIdRef.current && window.turnstile) {
                try {
                  window.turnstile.reset(widgetIdRef.current);
                } catch {
                  // ignore
                }
              }
            }
          },
          'timeout-callback': () => {
            if (!cancelled) {
              onTokenChangeRef.current('');
              if (widgetIdRef.current && window.turnstile) {
                try {
                  window.turnstile.reset(widgetIdRef.current);
                } catch {
                  // ignore
                }
              }
            }
          },
          'error-callback': () => {
            recordLoadFailure();
          },
        });
        widgetIdRef.current = widgetId;
      })
      .catch(() => {
        recordLoadFailure();
      });

    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // ignore
        }
        widgetIdRef.current = null;
      }
    };
  }, [siteKey, isSiteKeyConfigured, theme, reloadAttempt]);

  useEffect(() => {
    if (resetKey <= 0) return;
    onTokenChangeRef.current('');
    if (widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch {
        setReloadAttempt((n) => n + 1);
      }
    }
  }, [resetKey]);

  if (!isSiteKeyConfigured) {
    return null;
  }

  const cached = getCachedSiteSocialSettings();
  const fallbackNumber =
    supportNumber || cached.registration_support_whatsapp || cached.call_center_whatsapp;
  const fallbackWhatsappUrl =
    supportWhatsappUrl ||
    buildRegistrationWhatsappSupportUrl({
      whatsappNumber: fallbackNumber,
      problemText: 'যাচাইকরণ বারবার ব্যর্থ হচ্ছে। অ্যাকাউন্টে প্রবেশ করতে সমস্যা হচ্ছে।',
    });

  return (
    <div className={`w-full flex flex-col items-center ${className}`}>
      <div
        ref={containerRef}
        className="min-h-[65px] flex items-center justify-center w-full overflow-x-auto"
      />
      {loadFailed && failureCount < 3 && (
        <div className="mt-2 flex w-full items-center justify-between gap-2 rounded-[10px] border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 text-left">
          <p className="text-[11px] font-normal text-zinc-600 dark:text-zinc-300 leading-snug">
            যাচাইকরণ লোড হয়নি। আবার চেষ্টা করুন।
          </p>
          <GlassButton
            type="button"
            onClick={() => {
              turnstileScriptPromise = null;
              setReloadAttempt((n) => n + 1);
            }}
            className="inline-flex shrink-0 items-center gap-1 rounded-[8px] border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-[11px] font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
           material="tinted" tint={0.5}>
            <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>পুনরায় চেষ্টা</span>
          </GlassButton>
        </div>
      )}
      {loadFailed && failureCount >= 3 && (
        <div className="mt-2 w-full space-y-2">
          <AccountSupportCard
            href={fallbackWhatsappUrl}
            description={
              supportPrompt ||
              'বারবার চেষ্টা করেও যাচাইকরণ সম্পন্ন হয়নি। WhatsApp-এ জানালে আমাদের টিম সহায়তা করবে।'
            }
            buttonLabel={supportLabel || 'WhatsApp সাপোর্টে মেসেজ দিন'}
            supportNumber={fallbackNumber}
          />
          <GlassButton
            type="button"
            onClick={() => {
              turnstileScriptPromise = null;
              setReloadAttempt((n) => n + 1);
            }}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 transition-colors cursor-pointer"
           tint={0.5}>
            <RefreshCw className="h-3 w-3" strokeWidth={1.5} />
            <span>আবার চেষ্টা করুন</span>
          </GlassButton>
        </div>
      )}
    </div>
  );
}
