import { useState, useEffect, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { X, ExternalLink } from 'lucide-react';
import {
  EntryPopupConfig,
  ENTRY_POPUP_DB_KEY,
  getCachedEntryPopupConfig,
  getEntryPopupConfig,
  hasPopupRenderableContent,
} from '../lib/entryPopupService';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { sanitizeHref, safeOpenExternal } from '../lib/urlSafety';
import { getBannerMediaUrl } from '../lib/imageOptimizer';
import { useAuth } from '../contexts/AuthContext';
import { GlassButton } from '@/components/liquid-glass';

const SESSION_DISMISS_PREFIX = 'bexo_entry_popup_session_';
const DAY_DISMISS_PREFIX = 'bexo_entry_popup_day_';
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

function hashDismissString(value: string): string {
  let hash = 5381;
  for (let i = 0; i < value.length; i += 1) {
    hash = ((hash << 5) + hash) ^ value.charCodeAt(i);
  }
  return (hash >>> 0).toString(36);
}

function getPopupDismissKey(config: EntryPopupConfig): string {
  const versionPart = config.updated_at || 'v1';
  const sourcePart = `${config.title || ''}|${config.image_url || ''}|${config.display_mode}`;
  return `${versionPart}_${hashDismissString(sourcePart)}`;
}

function isDismissedForConfig(config: EntryPopupConfig): boolean {
  if (typeof window === 'undefined') return false;
  if (config.frequency === 'every_visit') {
    return false;
  }

  const versionKey = getPopupDismissKey(config);

  try {
    if (config.frequency === 'once_per_day') {
      const raw = localStorage.getItem(`${DAY_DISMISS_PREFIX}${versionKey}`);
      if (raw) {
        const ts = Number(raw);
        if (!Number.isNaN(ts) && Date.now() - ts < ONE_DAY_MS) {
          return true;
        }
      }
      return false;
    }

    return sessionStorage.getItem(`${SESSION_DISMISS_PREFIX}${versionKey}`) === '1';
  } catch {
    return false;
  }
}

function markDismissedForConfig(config: EntryPopupConfig) {
  if (typeof window === 'undefined') return;
  if (config.frequency === 'every_visit') {
    return;
  }

  const versionKey = getPopupDismissKey(config);

  try {
    if (config.frequency === 'once_per_day') {
      localStorage.setItem(`${DAY_DISMISS_PREFIX}${versionKey}`, String(Date.now()));
    } else {
      sessionStorage.setItem(`${SESSION_DISMISS_PREFIX}${versionKey}`, '1');
    }
  } catch (e) {
    console.warn('Storage unavailable for popup dismissal:', e);
  }
}

interface EntryPopupCardProps {
  config: EntryPopupConfig;
  onClose: () => void;
  onAction?: (linkUrl: string) => void;
  isPreview?: boolean;
}

export function EntryPopupCard({
  config,
  onClose,
  onAction,
  isPreview = false,
}: EntryPopupCardProps) {
  const showImage =
    (config.display_mode === 'image' || config.display_mode === 'both') &&
    Boolean(config.image_url?.trim());

  const hasTextContent = Boolean(
    config.badge_text.trim() ||
      config.title.trim() ||
      config.subtitle.trim() ||
      config.description.trim() ||
      config.highlight_title.trim() ||
      config.highlight_text.trim() ||
      config.button_text.trim() ||
      config.footer_text.trim()
  );

  const showTextSection =
    (config.display_mode === 'text' || config.display_mode === 'both') &&
    hasTextContent;

  const isPureSignboard = showImage && !showTextSection;
  const rawLinkUrl = config.link_url?.trim() || '';
  const sanitizedLink = rawLinkUrl ? sanitizeHref(rawLinkUrl, '') : '';
  const linkUrl = sanitizedLink;
  const isExternalLink = /^https?:\/\//i.test(linkUrl);

  const handleImageClick = () => {
    if (!linkUrl || !onAction) return;
    onAction(linkUrl);
  };

  const rawImageUrl = config.image_url?.trim() || '';
  const popupImageUrl = rawImageUrl ? getBannerMediaUrl(rawImageUrl, 1000) : '';
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [popupImageUrl]);

  const effectiveShowImage = showImage && Boolean(popupImageUrl) && !imageFailed;
  const effectivePureSignboard = effectiveShowImage && !showTextSection;

  if (effectivePureSignboard) {
    const signboardImage = (
      <img
        src={popupImageUrl}
        alt={config.title || 'Announcement Signboard'}
        width={420}
        height={420}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setImageFailed(true)}
        className="w-full h-auto max-h-[calc(100dvh-72px)] object-contain block bg-transparent"
      />
    );

    return (
      <section
        className={`relative w-full max-w-[420px] max-h-[calc(100dvh-36px)] overflow-hidden rounded-2xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 shadow-xl select-none ${
          isPreview ? '' : 'animate-in zoom-in-95 duration-200'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <GlassButton
          type="button"
          onClick={onClose}
          aria-label="বন্ধ করুন"
          className="absolute top-2.5 right-2.5 z-20 w-10 h-10 rounded-[10px] flex items-center justify-center bg-zinc-950/85 hover:bg-zinc-900 text-white border border-white/20 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
         material="tinted" tint={0.5}>
          <X className="w-5 h-5" strokeWidth={1.75} />
        </GlassButton>

        {linkUrl ? (
          isExternalLink ? (
            <a
              href={linkUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={onClose}
              className="block group relative cursor-pointer"
            >
              {signboardImage}
              <span className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-zinc-950/85 text-white text-[11px] font-semibold border border-white/20 opacity-95 group-hover:opacity-100 transition-opacity">
                <span>বিস্তারিত দেখুন</span>
                <ExternalLink className="w-3 h-3" strokeWidth={1.5} />
              </span>
            </a>
          ) : (
            <GlassButton
              type="button"
              onClick={handleImageClick}
              className="block w-full p-0 border-0 bg-transparent group relative cursor-pointer text-left"
             material="tinted" tint={0.5}>
              {signboardImage}
            </GlassButton>
          )
        ) : (
          signboardImage
        )}
      </section>
    );
  }

  return (
    <section
      className={`relative w-full ${
        effectiveShowImage ? 'max-w-[400px]' : 'max-w-[360px]'
      } max-h-[calc(100dvh-36px)] overflow-y-auto bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-xl select-none text-left ${
        isPreview ? '' : 'animate-in zoom-in-95 duration-200'
      }`}
      onClick={(e) => e.stopPropagation()}
    >
      {effectiveShowImage ? (
        <div className="relative w-full bg-zinc-100 dark:bg-zinc-900 overflow-hidden">
          <GlassButton
            type="button"
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="absolute top-2.5 right-2.5 z-20 w-10 h-10 rounded-[10px] flex items-center justify-center bg-zinc-950/85 hover:bg-zinc-900 text-white border border-white/20 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
           material="tinted" tint={0.5}>
            <X className="w-4 h-4" strokeWidth={1.75} />
          </GlassButton>
          {linkUrl ? (
            isExternalLink ? (
              <a
                href={linkUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={onClose}
                className="block cursor-pointer"
              >
                <img
                  src={popupImageUrl}
                  alt={config.title || 'Announcement'}
                  width={400}
                  height={300}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={() => setImageFailed(true)}
                  className="w-full h-auto max-h-[320px] object-contain bg-white block"
                />
              </a>
            ) : (
              <GlassButton
                type="button"
                onClick={handleImageClick}
                className="block w-full p-0 border-0 bg-transparent cursor-pointer"
               material="tinted" tint={0.5}>
                <img
                  src={popupImageUrl}
                  alt={config.title || 'Announcement'}
                  width={400}
                  height={300}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={() => setImageFailed(true)}
                  className="w-full h-auto max-h-[320px] object-contain bg-white block"
                />
              </GlassButton>
            )
          ) : (
            <img
              src={popupImageUrl}
              alt={config.title || 'Announcement'}
              width={400}
              height={300}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setImageFailed(true)}
              className="w-full h-auto max-h-[320px] object-contain bg-white block"
            />
          )}
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3 px-[17px] pt-[15px]">
          {config.badge_text.trim() ? (
            <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-orange-100 dark:bg-orange-950/60 text-[#9a3412] dark:text-orange-300 text-[11px] font-semibold">
              {config.badge_text.trim()}
            </span>
          ) : (
            <span />
          )}
          <GlassButton
            type="button"
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="w-10 h-10 rounded-[10px] flex items-center justify-center text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
           tint={0.5}>
            <X className="w-5 h-5" strokeWidth={1.75} />
          </GlassButton>
        </div>
      )}

      {showTextSection && (
        <div className={`px-[17px] pb-[17px] ${effectiveShowImage ? 'pt-3.5' : 'pt-2'}`}>
          {!effectiveShowImage && (
            <div className="flex justify-center mb-2.5 bg-white rounded-lg py-1.5 px-3">
              <img
                src="/17981166046142459106698131758210_0_r88n.png"
                alt="BexoBD"
                className="h-10 w-auto object-contain"
              />
            </div>
          )}
          {effectiveShowImage && config.badge_text.trim() && (
            <div className="flex justify-center mb-2">
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-orange-100 dark:bg-orange-950/60 text-[#9a3412] dark:text-orange-300 text-[11px] font-semibold">
                {config.badge_text.trim()}
              </span>
            </div>
          )}

          {config.title.trim() && (
            <h2
              id={isPreview ? undefined : 'announcementTitle'}
              className="m-0 mb-2 text-center text-lg sm:text-[20px] font-bold leading-snug text-zinc-900 dark:text-zinc-100"
            >
              {config.title.trim()}
            </h2>
          )}

          {config.subtitle.trim() && (
            <p className="m-0 mb-2 text-center text-zinc-500 dark:text-zinc-400 text-xs sm:text-[13px] font-medium">
              {config.subtitle.trim()}
            </p>
          )}

          {config.description.trim() && (
            <p className="m-0 text-center text-zinc-700 dark:text-zinc-300 text-xs sm:text-[13px] leading-relaxed whitespace-pre-line">
              {config.description.trim()}
            </p>
          )}

          {(config.highlight_title.trim() || config.highlight_text.trim()) && (
            <div className="mt-3.5 p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
              {config.highlight_title.trim() && (
                <p className="m-0 mb-1 text-red-600 dark:text-red-400 text-xs font-bold leading-normal">
                  {config.highlight_title.trim()}
                </p>
              )}
              {config.highlight_text.trim() && (
                <p className="m-0 text-zinc-600 dark:text-zinc-300 text-[11px] leading-relaxed whitespace-pre-line">
                  {config.highlight_text.trim()}
                </p>
              )}
            </div>
          )}

          {config.button_text.trim() &&
            (linkUrl ? (
              isExternalLink ? (
                <a
                  href={linkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={onClose}
                  className="w-full min-h-[44px] mt-3.5 py-2.5 px-3.5 rounded-[10px] bg-red-600 hover:bg-red-700 text-white text-[13px] font-semibold transition-colors cursor-pointer flex items-center justify-center"
                >
                  {config.button_text.trim()}
                </a>
              ) : (
                <GlassButton
                  type="button"
                  onClick={handleImageClick}
                  className="w-full min-h-[44px] mt-3.5 py-2.5 px-3.5 rounded-[10px] bg-red-600 hover:bg-red-700 text-white text-[13px] font-semibold transition-colors cursor-pointer flex items-center justify-center"
                 size="lg" material="tinted" tint={0.5}>
                  {config.button_text.trim()}
                </GlassButton>
              )
            ) : (
              <GlassButton
                type="button"
                onClick={onClose}
                className="w-full min-h-[44px] mt-3.5 py-2.5 px-3.5 rounded-[10px] bg-red-600 hover:bg-red-700 text-white text-[13px] font-semibold transition-colors cursor-pointer flex items-center justify-center"
               size="lg" material="tinted" tint={0.5}>
                {config.button_text.trim()}
              </GlassButton>
            ))}

          {config.footer_text.trim() && (
            <p className="m-0 mt-2.5 text-center text-zinc-500 dark:text-zinc-400 text-[11px] font-medium">
              {config.footer_text.trim()}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

const AUTH_ROUTES = [
  '/login',
  '/register',
  '/complete-profile',
  '/forgot-password',
  '/reset-password',
  '/auth/callback',
];

const NO_POPUP_ROUTES = ['/cart', '/dashboard/cart', '/checkout'];

const PROTECTED_ROUTE_PREFIXES = [
  '/dashboard',
  '/orders',
  '/my-orders',
  '/cart',
  '/withdraw',
  '/withdrawals',
  '/cashout',
  '/cash-out',
  '/cashput',
  '/payout',
  '/add-balance',
  '/addbalance',
  '/recharge',
  '/settings',
  '/profile',
  '/passive-income',
  '/ad-account',
  '/balance-statement',
  '/sales-profit',
  '/sales',
  '/support',
  '/support-center',
  '/tickets',
  '/subscriptions',
  '/sales-guideline',
  '/ecommerce-website',
];

function matchesRoutePrefix(pathname: string, routePrefix: string): boolean {
  return pathname === routePrefix || pathname.startsWith(`${routePrefix}/`);
}

export default function AnnouncementPopup() {
  const location = useLocation();
  const navigate = useNavigate();
  const { session, user, profile, loading: authLoading } = useAuth();
  const isAdminRoute = location.pathname.startsWith('/admin');
  const isAuthRoute = AUTH_ROUTES.some((route) =>
    matchesRoutePrefix(location.pathname, route)
  );
  const isCartOrCheckoutRoute = NO_POPUP_ROUTES.some((route) =>
    matchesRoutePrefix(location.pathname, route)
  );
  const isProtectedRoute = PROTECTED_ROUTE_PREFIXES.some((prefix) =>
    matchesRoutePrefix(location.pathname, prefix)
  );
  const isProtectedAccessReady =
    !isProtectedRoute ||
    Boolean(
      !authLoading &&
        session &&
        user &&
        (!profile || profile.profile_completed !== false || profile.profile_fetch_error)
    );
  const isHiddenRoute =
    isAdminRoute || isAuthRoute || isCartOrCheckoutRoute || !isProtectedAccessReady;

  const [config, setConfig] = useState<EntryPopupConfig | null>(() =>
    getCachedEntryPopupConfig()
  );
  const [hasVerifiedFreshConfig, setHasVerifiedFreshConfig] = useState(false);
  const [hasDwelled, setHasDwelled] = useState(false);
  const [hasInteracted, setHasInteracted] = useState(false);
  const [dismissedInVisitKey, setDismissedInVisitKey] = useState<string | null>(null);
  const [isOpen, setIsOpen] = useState(false);

  // Never open promotional modal immediately on initial page load: require >=10s dwell AND user interaction
  useEffect(() => {
    if (isHiddenRoute) {
      setHasDwelled(false);
      return;
    }

    const dwellTimer = window.setTimeout(() => {
      setHasDwelled(true);
    }, 10_000);

    const markInteracted = () => {
      setHasInteracted(true);
    };

    window.addEventListener('pointerdown', markInteracted, { once: true, passive: true });
    window.addEventListener('keydown', markInteracted, { once: true, passive: true });
    window.addEventListener('scroll', markInteracted, { once: true, passive: true });

    return () => {
      window.clearTimeout(dwellTimer);
      window.removeEventListener('pointerdown', markInteracted);
      window.removeEventListener('keydown', markInteracted);
      window.removeEventListener('scroll', markInteracted);
    };
  }, [isHiddenRoute]);

  const evaluatePopupVisibility = useCallback(
    (nextConfig: EntryPopupConfig | null, isVerified: boolean) => {
      const reloadInProgress =
        typeof window !== 'undefined' && Boolean(window.__BEXO_CHUNK_RELOAD_IN_PROGRESS__);

      if (
        isHiddenRoute ||
        authLoading ||
        !isVerified ||
        (!nextConfig?.emergency && !hasDwelled) ||
        (!nextConfig?.emergency && !hasInteracted) ||
        reloadInProgress ||
        !nextConfig ||
        !hasPopupRenderableContent(nextConfig)
      ) {
        setIsOpen(false);
        return;
      }
      const currentKey = getPopupDismissKey(nextConfig);
      if (dismissedInVisitKey === currentKey || isDismissedForConfig(nextConfig)) {
        setIsOpen(false);
        return;
      }
      setIsOpen(true);
    },
    [isHiddenRoute, authLoading, hasDwelled, hasInteracted, dismissedInVisitKey]
  );

  useEffect(() => {
    if (isHiddenRoute) {
      setIsOpen(false);
      return;
    }

    let isMounted = true;

    const refresh = async (force = false) => {
      try {
        const fresh = await getEntryPopupConfig(force);
        if (!isMounted) return;
        setConfig(fresh);
        setHasVerifiedFreshConfig(true);
      } catch {
        if (!isMounted) return;
        setHasVerifiedFreshConfig(true);
      }
    };

    void refresh(false);

    const handleLocalUpdate = () => {
      setDismissedInVisitKey(null);
      void refresh(true);
    };
    window.addEventListener('bexo_entry_popup_updated', handleLocalUpdate);

    return () => {
      isMounted = false;
      window.removeEventListener('bexo_entry_popup_updated', handleLocalUpdate);
    };
  }, [isHiddenRoute]);

  useEffect(() => {
    evaluatePopupVisibility(config, hasVerifiedFreshConfig);
  }, [config, hasVerifiedFreshConfig, evaluatePopupVisibility]);

  const handleClose = useCallback(() => {
    setIsOpen(false);
    if (config) {
      setDismissedInVisitKey(getPopupDismissKey(config));
      markDismissedForConfig(config);
    }
  }, [config]);

  const handleAction = useCallback(
    (linkUrl: string) => {
      handleClose();
      const safe = sanitizeHref(linkUrl, '');
      if (!safe) return;
      if (safe.startsWith('/')) {
        navigate(safe);
      } else if (/^https?:\/\//i.test(safe)) {
        safeOpenExternal(safe);
      } else {
        window.location.href = safe;
      }
    },
    [handleClose, navigate]
  );

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, handleClose]);

  if (isHiddenRoute || !isOpen || !config || !hasPopupRenderableContent(config)) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-[100] grid place-items-center p-4 bg-zinc-950/65 animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-labelledby={
        config.display_mode !== 'image' && config.title.trim()
          ? 'announcementTitle'
          : undefined
      }
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          handleClose();
        }
      }}
    >
      <EntryPopupCard
        config={config}
        onClose={handleClose}
        onAction={handleAction}
      />
    </div>
  );
}
