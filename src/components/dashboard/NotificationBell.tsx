import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Bell,
  CheckCheck,
  Package,
  MessageSquare,
  Wallet,
  Briefcase,
  Megaphone,
  AlertTriangle,
  Gift,
  ShieldCheck,
  ChevronRight,
  X,
  BellRing,
  Smartphone,
  Info,
  Settings,
  Copy,
  Check,
  RefreshCw,
  Clock,
  ExternalLink,
} from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { toBengaliNumber } from '../../data/categoryCatalog';
import {
  UserNotification,
  fetchUserNotifications,
  markUserNotificationRead,
  markAllUserNotificationsRead,
  normalizeUserNotificationRow,
  formatRelativeTimeBn,
} from '../../lib/notificationsApi';
import {
  isWebPushSupported,
  isIosDevice,
  isStandalonePwa,
  getPushPermissionState,
  wasPushPromptRecentlyDismissed,
  dismissPushPromptForCooldown,
  consumePendingPushPromptOpportunity,
  subscribePushPromptOpportunity,
  subscribeToWebPush,
  syncWebPushSubscription,
} from '../../lib/webPushService';
import { isAuthorizedAdminEmail } from '../../lib/authUtils';
import { GlassButton } from '../liquid-glass';

const MAX_ITEMS = 30;

function getNotificationVisual(notif: UserNotification) {
  const entity = (notif.entity_type || '').toLowerCase();
  const severity = (notif.severity || 'info').toLowerCase();

  if (entity === 'order' || entity === 'order_payment') {
    return {
      icon: Package,
      iconWrap: 'bg-blue-50 text-[#104b98] dark:bg-blue-950/60 dark:text-blue-300',
    };
  }
  if (entity === 'support_ticket') {
    return {
      icon: MessageSquare,
      iconWrap: 'bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-300',
    };
  }
  if (
    entity === 'withdrawal' ||
    entity === 'add_balance' ||
    entity === 'mobile_recharge' ||
    entity === 'wifi_bill'
  ) {
    return {
      icon: Wallet,
      iconWrap:
        severity === 'error'
          ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-300'
          : 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300',
    };
  }
  if (
    entity === 'video_request' ||
    entity === 'course_request' ||
    entity === 'freelance_order' ||
    entity === 'ecommerce_request'
  ) {
    return {
      icon: Briefcase,
      iconWrap: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
    };
  }
  if (severity === 'offer') {
    return {
      icon: Gift,
      iconWrap: 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-300',
    };
  }
  if (severity === 'alert' || severity === 'error') {
    return {
      icon: AlertTriangle,
      iconWrap: 'bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-300',
    };
  }
  if (severity === 'important' || severity === 'success') {
    return {
      icon: ShieldCheck,
      iconWrap: 'bg-orange-50 text-[#c2410c] dark:bg-orange-950/60 dark:text-orange-400',
    };
  }

  return {
    icon: Megaphone,
    iconWrap: 'bg-blue-50 text-[#104b98] dark:bg-blue-950/60 dark:text-blue-300',
  };
}

function resolveCustomerNotificationUrl(rawUrl: string): string | null {
  const clean = (rawUrl || '').trim();
  if (!clean || clean === '/' || clean === '/dashboard') return null;

  if (clean.startsWith('http://') || clean.startsWith('https://')) {
    try {
      if (typeof window !== 'undefined') {
        const parsed = new URL(clean);
        if (parsed.origin === window.location.origin) {
          const internal = `${parsed.pathname}${parsed.search}${parsed.hash}` || '/';
          return internal === '/' || internal === '/dashboard' ? null : internal;
        }
      }
    } catch {
      return null;
    }
    return clean;
  }

  const normalized = clean.startsWith('/') ? clean : `/${clean}`;
  if (normalized === '/' || normalized === '/dashboard') return null;
  return normalized;
}

function getBrowserSettingsGuide() {
  if (typeof navigator === 'undefined') {
    return {
      isMobile: false,
      settingsUrl: 'chrome://settings/content/notifications',
      browserLabel: 'ব্রাউজার',
    };
  }
  const ua = navigator.userAgent || '';
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  const isEdge = /Edg\//i.test(ua);
  const isFirefox = /Firefox\//i.test(ua);
  const isSafari = /Safari\//i.test(ua) && !/Chrome|Chromium|Edg/i.test(ua);

  if (isEdge) {
    return {
      isMobile,
      settingsUrl: isMobile ? null : 'edge://settings/content/notifications',
      browserLabel: 'Edge',
    };
  }
  if (isFirefox) {
    return {
      isMobile,
      settingsUrl: isMobile ? null : 'about:preferences#privacy',
      browserLabel: 'Firefox',
    };
  }
  if (isSafari) {
    return {
      isMobile,
      settingsUrl: null,
      browserLabel: 'Safari',
    };
  }
  return {
    isMobile,
    settingsUrl: isMobile ? null : 'chrome://settings/content/notifications',
    browserLabel: 'Chrome',
  };
}

export default function NotificationBell() {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const activeUserId = user?.id || profile?.id || '';
  const isAdminUser =
    profile?.role === 'admin' || isAuthorizedAdminEmail(user?.email || profile?.email || '');

  const [isOpen, setIsOpen] = useState(false);
  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [markingAll, setMarkingAll] = useState(false);
  const [liveToast, setLiveToast] = useState<UserNotification | null>(null);
  const [detailNotification, setDetailNotification] = useState<UserNotification | null>(null);
  const [announcementText, setAnnouncementText] = useState('');

  // Push opt-in UI state
  const [pushSupported] = useState(() => isWebPushSupported());
  const [pushPermission, setPushPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    getPushPermissionState()
  );
  const [showPushPromptCard, setShowPushPromptCard] = useState(false);
  const [subscribingPush, setSubscribingPush] = useState(false);
  const [pushFeedback, setPushFeedback] = useState<string | null>(null);
  const [hasPushSubscription, setHasPushSubscription] = useState<boolean | null>(null);
  const [showDeniedHelp, setShowDeniedHelp] = useState(false);
  const [checkingPerm, setCheckingPerm] = useState(false);
  const [copiedSettingsUrl, setCopiedSettingsUrl] = useState(false);
  const [deniedCheckNote, setDeniedCheckNote] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pushPermissionRef = useRef(pushPermission);
  pushPermissionRef.current = pushPermission;

  const loadNotifications = useCallback(async () => {
    if (!activeUserId) {
      setNotifications([]);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    try {
      const items = await fetchUserNotifications(activeUserId, MAX_ITEMS);
      setNotifications(items);
    } catch (err) {
      console.error('Failed to load user notifications:', err);
    } finally {
      setIsLoading(false);
    }
  }, [activeUserId]);

  const checkPushSubscription = useCallback(async () => {
    if (!activeUserId) {
      setHasPushSubscription(null);
      return;
    }
    try {
      const { data, error } = await supabase
        .from('push_subscriptions')
        .select('id')
        .eq('user_id', activeUserId)
        .limit(1);
      if (error) {
        setHasPushSubscription(null);
        return;
      }
      setHasPushSubscription((data?.length || 0) > 0);
    } catch {
      setHasPushSubscription(null);
    }
  }, [activeUserId]);

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  const syncWhenGranted = useCallback(async () => {
    setPushPermission('granted');
    setShowDeniedHelp(false);
    setShowPushPromptCard(false);
    setDeniedCheckNote(null);
    if (!activeUserId) return;
    const res = await syncWebPushSubscription(activeUserId, isAdminUser);
    void checkPushSubscription();
    if (res.ok) {
      setPushFeedback('পুশ নোটিফিকেশন সফলভাবে চালু হয়েছে।');
      setTimeout(() => setPushFeedback(null), 4000);
    }
  }, [activeUserId, isAdminUser, checkPushSubscription]);

  // Keep push subscription synced if user already granted permission
  useEffect(() => {
    if (!activeUserId) return;
    if (getPushPermissionState() === 'granted') {
      void syncWebPushSubscription(activeUserId, isAdminUser).then((res) => {
        console.info('[BexoBD push] bell sync:', res);
        void checkPushSubscription();
      });
    } else {
      void checkPushSubscription();
    }
  }, [activeUserId, isAdminUser, checkPushSubscription]);

  // Auto-detect browser notification permission changes (e.g. when allowed from browser settings)
  useEffect(() => {
    if (typeof window === 'undefined' || !pushSupported) return;
    let active = true;
    let permStatus: PermissionStatus | null = null;

    const handlePermissionCheck = () => {
      if (!active) return;
      const latest = getPushPermissionState();
      const prev = pushPermissionRef.current;
      if (latest !== prev) {
        setPushPermission(latest);
        if (latest === 'granted') {
          void syncWhenGranted();
        } else if (latest === 'default') {
          setShowDeniedHelp(false);
          setDeniedCheckNote(null);
        }
      }
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        handlePermissionCheck();
      }
    };

    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'notifications' as PermissionName })
        .then((status) => {
          if (!active) return;
          permStatus = status;
          status.onchange = () => {
            handlePermissionCheck();
          };
        })
        .catch(() => {
          // Safari/older browsers may reject notifications permission query
        });
    }

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      active = false;
      if (permStatus) {
        permStatus.onchange = null;
      }
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [pushSupported, syncWhenGranted]);

  // Action-triggered pre-prompt opportunity listener + post-navigation pending flag check
  useEffect(() => {
    const maybeOpenPrompt = () => {
      if (wasPushPromptRecentlyDismissed()) return;
      const perm = getPushPermissionState();
      setPushPermission(perm);
      if (perm === 'default' || (isIosDevice() && !isStandalonePwa() && perm !== 'granted')) {
        setShowPushPromptCard(true);
      }
    };

    if (consumePendingPushPromptOpportunity()) {
      maybeOpenPrompt();
    }

    const unsubscribe = subscribePushPromptOpportunity(() => {
      clearTimeoutIfNeeded();
      maybeOpenPrompt();
    });

    function clearTimeoutIfNeeded() {
      // no-op placeholder for clean hook symmetry
    }

    return unsubscribe;
  }, []);

  // Single filtered Supabase Realtime channel for this user (zero polling)
  useEffect(() => {
    if (!activeUserId) return;

    const channel = supabase
      .channel(`user_notifications:${activeUserId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'user_notifications',
          filter: `user_id=eq.${activeUserId}`,
        },
        (payload) => {
          const item = normalizeUserNotificationRow(payload.new);
          setNotifications((prev) => {
            const next = [item, ...prev.filter((p) => p.id !== item.id)];
            return next.slice(0, MAX_ITEMS);
          });
          setAnnouncementText(`${item.title}. ${item.body}`);

          if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
            setLiveToast(item);
            if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
            toastTimerRef.current = setTimeout(() => {
              setLiveToast(null);
            }, 5000);
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'user_notifications',
          filter: `user_id=eq.${activeUserId}`,
        },
        (payload) => {
          const updated = normalizeUserNotificationRow(payload.new);
          setNotifications((prev) =>
            prev.map((n) => (n.id === updated.id ? { ...n, is_read: updated.is_read } : n))
          );
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'user_notifications',
          filter: `user_id=eq.${activeUserId}`,
        },
        (payload) => {
          const deletedId = String((payload.old as any)?.id || '');
          if (!deletedId) return;
          setNotifications((prev) => prev.filter((n) => n.id !== deletedId));
        }
      )
      .subscribe();

    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      supabase.removeChannel(channel);
    };
  }, [activeUserId]);

  // Outside click & Esc key close
  useEffect(() => {
    if (!isOpen && !detailNotification) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (isOpen && containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (detailNotification) {
          setDetailNotification(null);
        } else if (isOpen) {
          setIsOpen(false);
        }
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, detailNotification]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.is_read).length,
    [notifications]
  );

  const grouped = useMemo(() => {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

    const today: UserNotification[] = [];
    const earlier: UserNotification[] = [];

    for (const item of notifications) {
      const ts = new Date(item.created_at).getTime();
      if (Number.isFinite(ts) && ts >= todayStart) {
        today.push(item);
      } else {
        earlier.push(item);
      }
    }

    return { today, earlier };
  }, [notifications]);

  const markNotificationReadOptimistic = (notif: UserNotification) => {
    if (!notif.is_read && activeUserId) {
      setNotifications((prev) =>
        prev.map((n) => (n.id === notif.id ? { ...n, is_read: true } : n))
      );
      void markUserNotificationRead(notif.id, activeUserId).catch((err) => {
        console.error('Error marking notification read:', err);
      });
    }
  };

  const navigateToNotificationUrl = (targetUrl: string) => {
    if (targetUrl.startsWith('http://') || targetUrl.startsWith('https://')) {
      window.location.href = targetUrl;
    } else {
      navigate(targetUrl);
    }
  };

  const handleOpenNotification = (notif: UserNotification) => {
    markNotificationReadOptimistic(notif);
    setIsOpen(false);
    setLiveToast(null);

    const targetUrl = resolveCustomerNotificationUrl(notif.url);
    const currentFullPath = `${location.pathname}${location.search}${location.hash}`;
    const isAdminOnlyTarget = Boolean(targetUrl && targetUrl.startsWith('/admin') && !isAdminUser);

    if (!targetUrl || targetUrl === currentFullPath || isAdminOnlyTarget) {
      setDetailNotification(notif);
      return;
    }

    navigateToNotificationUrl(targetUrl);
  };

  const handleMarkAllRead = async () => {
    if (!activeUserId || unreadCount === 0 || markingAll) return;
    setMarkingAll(true);
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    try {
      await markAllUserNotificationsRead(activeUserId);
    } catch (err) {
      console.error('Failed to mark all notifications read:', err);
      void loadNotifications();
    } finally {
      setMarkingAll(false);
    }
  };

  const handleBellToggle = () => {
    const opening = !isOpen;
    setPushPermission(getPushPermissionState());
    setIsOpen((prev) => !prev);
    if (!opening || !activeUserId) return;
    // Repair a missing registration every time the bell is opened.
    if (getPushPermissionState() === 'granted') {
      void syncWebPushSubscription(activeUserId, isAdminUser).then((res) => {
        console.info('[BexoBD push] bell-open sync:', res);
        void checkPushSubscription();
      });
    } else {
      void checkPushSubscription();
      // Show the prompt card when push is off (do not wait for an "opportunity").
      if (!wasPushPromptRecentlyDismissed()) {
        setShowPushPromptCard(true);
      }
    }
  };

  const handleEnablePush = async () => {
    if (!activeUserId || subscribingPush) return;
    setSubscribingPush(true);
    setPushFeedback(null);
    try {
      const res = await subscribeToWebPush(activeUserId, isAdminUser);
      setPushPermission(res.permission);
      void checkPushSubscription();
      if (res.ok) {
        setShowPushPromptCard(false);
        setPushFeedback('পুশ নোটিফিকেশন সফলভাবে চালু হয়েছে।');
        setTimeout(() => setPushFeedback(null), 4000);
      } else if (res.reason === 'denied') {
        setPushFeedback('ব্রাউজারে নোটিফিকেশন ব্লক করা আছে। ব্রাউজার সেটিংস থেকে Allow করুন।');
      } else if (res.reason === 'missing_vapid') {
        setPushFeedback('পুশ কী কনফিগার করা হয়নি। শুধু ইন-অ্যাপ নোটিফিকেশন চালু আছে।');
      }
    } finally {
      setSubscribingPush(false);
    }
  };

  const handleDismissPushPrompt = () => {
    dismissPushPromptForCooldown();
    setShowPushPromptCard(false);
  };

  const handleDeniedWarningClick = async (fromRecheck = false) => {
    if (checkingPerm) return;
    setCheckingPerm(true);
    setDeniedCheckNote(null);
    try {
      let current = getPushPermissionState();
      if (current === 'granted') {
        await syncWhenGranted();
        return;
      }
      if (current === 'default') {
        await handleEnablePush();
        return;
      }
      if (typeof Notification !== 'undefined' && Notification.requestPermission) {
        try {
          current = await Notification.requestPermission();
        } catch {
          // Browsers keep 'denied' without showing a prompt until changed in site settings
        }
      }
      setPushPermission(current);
      if (current === 'granted') {
        await syncWhenGranted();
        return;
      }
      if (current === 'default') {
        await handleEnablePush();
        return;
      }
      if (fromRecheck) {
        setDeniedCheckNote('এখনো ব্লক করা আছে — ব্রাউজার সেটিংস থেকে Allow করে আবার দেখুন।');
        setTimeout(() => setDeniedCheckNote(null), 4000);
        setShowDeniedHelp(true);
      } else {
        setShowDeniedHelp((prev) => !prev);
      }
    } finally {
      setCheckingPerm(false);
    }
  };

  const handleCopyBrowserSettingsUrl = (url: string) => {
    if (!navigator.clipboard?.writeText) return;
    void navigator.clipboard.writeText(url).then(() => {
      setCopiedSettingsUrl(true);
      setTimeout(() => setCopiedSettingsUrl(false), 2500);
    });
  };

  const showIosInstallHint = isIosDevice() && !isStandalonePwa();

  const renderRow = (notif: UserNotification) => {
    const visual = getNotificationVisual(notif);
    const IconComp = visual.icon;

    return (
      <GlassButton
        key={notif.id}
        type="button"
        onClick={() => handleOpenNotification(notif)}
        className={`group w-full text-left px-3.5 py-3 flex items-start gap-3 transition-colors cursor-pointer border-b border-zinc-200/80 dark:border-zinc-800 last:border-b-0 ${
          !notif.is_read
            ? 'bg-orange-50/70 dark:bg-orange-950/20 hover:bg-orange-50 dark:hover:bg-orange-950/30'
            : 'bg-white dark:bg-[#111113] hover:bg-zinc-50 dark:hover:bg-zinc-900'
        }`}
       material="tinted" tint={0.5}>
        <div
          className={`w-9 h-9 rounded-[10px] flex items-center justify-center shrink-0 mt-0.5 ${visual.iconWrap}`}
        >
          <IconComp className="w-4 h-4" strokeWidth={1.5} />
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <p
              className={`text-xs sm:text-[13px] leading-snug ${
                !notif.is_read
                  ? 'font-bold text-zinc-900 dark:text-white'
                  : 'font-semibold text-zinc-700 dark:text-zinc-200'
              }`}
            >
              {notif.title}
            </p>
            {!notif.is_read && (
              <span
                className="w-2 h-2 rounded-full bg-[#c2410c] shrink-0 mt-1.5"
                aria-label="অপঠিত"
              />
            )}
          </div>

          {notif.body && (
            <p className="text-[11px] text-zinc-600 dark:text-zinc-400 mt-0.5 line-clamp-2 leading-relaxed">
              {notif.body}
            </p>
          )}

          <div className="flex items-center justify-between gap-2 mt-1.5">
            <span className="text-[10px] font-medium text-zinc-400 dark:text-zinc-500">
              {formatRelativeTimeBn(notif.created_at)}
            </span>
            <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#c2410c] dark:text-orange-400 group-hover:underline">
              <span>বিস্তারিত</span>
              <ChevronRight className="w-3 h-3 transition-transform group-hover:translate-x-0.5" strokeWidth={1.5} />
            </span>
          </div>
        </div>
      </GlassButton>
    );
  };

  return (
    <div ref={containerRef} className="relative">
      {/* Screen-reader live region for incoming notifications */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcementText}
      </div>

      {/* Bell Icon Trigger Button */}
      <GlassButton
        type="button"
        onClick={handleBellToggle}
        className={`notif-btn ${unreadCount > 0 ? 'has-unread' : ''}`}
        aria-label="নোটিফিকেশন"
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        title="নোটিফিকেশন"
        size="sm"
        material="tinted"
        pull={false}
       tint={0.5}>
        <Bell className="w-[18px] h-[18px] sm:w-5 sm:h-5" strokeWidth={1.5} />
        {unreadCount > 0 && (
          <span className="notif-badge tabular-nums">
            {unreadCount > 99 ? '৯৯+' : toBengaliNumber(unreadCount)}
          </span>
        )}
      </GlassButton>

      {/* Live Foreground Toast (ONLY shown when tab is visible) */}
      {liveToast && !isOpen && (
        <div
          role="status"
          className="fixed top-16 right-3 sm:right-5 z-[90] w-[calc(100vw-24px)] max-w-sm bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-xl p-3.5 flex items-start gap-3 animate-in fade-in slide-in-from-top-3"
        >
          {(() => {
            const visual = getNotificationVisual(liveToast);
            const ToastIcon = visual.icon;
            return (
              <div
                className={`w-9 h-9 rounded-[10px] flex items-center justify-center shrink-0 ${visual.iconWrap}`}
              >
                <ToastIcon className="w-4 h-4" strokeWidth={1.5} />
              </div>
            );
          })()}

          <GlassButton
            type="button"
            onClick={() => handleOpenNotification(liveToast)}
            className="flex-1 min-w-0 text-left cursor-pointer"
           tint={0.5}>
            <p className="text-xs font-bold text-zinc-900 dark:text-white leading-snug line-clamp-1">
              {liveToast.title}
            </p>
            {liveToast.body && (
              <p className="text-[11px] text-zinc-600 dark:text-zinc-300 mt-0.5 line-clamp-2">
                {liveToast.body}
              </p>
            )}
          </GlassButton>

          <GlassButton
            type="button"
            onClick={() => setLiveToast(null)}
            className="p-1 rounded-[8px] text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer shrink-0"
            aria-label="বন্ধ করুন"
           tint={0.5}>
            <X className="w-4 h-4" strokeWidth={1.5} />
          </GlassButton>
        </div>
      )}

      {/* Action-Triggered Custom Bangla Web Push Pre-Prompt Card */}
      {showPushPromptCard && (
        <div
          role="dialog"
          aria-label="নোটিফিকেশন চালু করার প্রস্তাব"
          className="fixed bottom-20 sm:bottom-5 right-3 sm:right-5 z-[95] w-[calc(100vw-24px)] max-w-sm bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-xl p-4 space-y-3"
        >
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-[10px] bg-blue-50 dark:bg-blue-950/60 text-[#104b98] dark:text-sky-400 flex items-center justify-center shrink-0">
              {showIosInstallHint ? (
                <Smartphone className="w-5 h-5" strokeWidth={1.5} />
              ) : (
                <BellRing className="w-5 h-5" strokeWidth={1.5} />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-white leading-snug">
                অর্ডার ও সাপোর্ট আপডেট পেতে নোটিফিকেশন চালু করুন
              </h4>
              {showIosInstallHint ? (
                <p className="text-[11px] text-zinc-600 dark:text-zinc-300 mt-1 leading-relaxed">
                  iPhone/iPad-এ ব্রাউজার পুশ পেতে Share বাটন থেকে &ldquo;Add to Home Screen&rdquo;
                  করে অ্যাপটি ওপেন করুন।
                </p>
              ) : !pushSupported ? (
                <p className="text-[11px] text-zinc-600 dark:text-zinc-300 mt-1 leading-relaxed">
                  এই ব্রাউজারে ব্যাকগ্রাউন্ড পুশ সমর্থিত নয়, তবে ইন-অ্যাপ বেল থেকে সব আপডেট পাবেন।
                </p>
              ) : pushPermission === 'denied' ? (
                <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-1 leading-relaxed">
                  ব্রাউজারে নোটিফিকেশন ব্লক করা আছে। অ্যাড্রেস বারের লক আইকন থেকে অনুমতি দিন।
                </p>
              ) : (
                <p className="text-[11px] text-zinc-600 dark:text-zinc-300 mt-1 leading-relaxed">
                  ট্যাব বন্ধ থাকলেও অর্ডার স্ট্যাটাস, সাপোর্ট উত্তর ও উইথড্রয়াল আপডেট সাথে সাথে পাবেন।
                </p>
              )}
            </div>
            <GlassButton
              type="button"
              onClick={handleDismissPushPrompt}
              className="p-1 rounded-[8px] text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer shrink-0"
              aria-label="বন্ধ করুন"
             tint={0.5}>
              <X className="w-4 h-4" strokeWidth={1.5} />
            </GlassButton>
          </div>

          <div className="flex items-center justify-end gap-2">
            <GlassButton
              type="button"
              onClick={handleDismissPushPrompt}
              className="px-3 py-1.5 rounded-[10px] text-xs font-semibold text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
             tint={0.5}>
              এখন না
            </GlassButton>
            {pushSupported && !showIosInstallHint && pushPermission === 'default' && (
              <GlassButton
                type="button"
                disabled={subscribingPush}
                onClick={() => void handleEnablePush()}
                className="px-3.5 py-1.5 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
               material="tinted" tint={0.5}>
                {subscribingPush ? 'চালু হচ্ছে...' : 'চালু করুন'}
              </GlassButton>
            )}
          </div>
        </div>
      )}

      {/* Notification Dropdown Panel */}
      {isOpen && (
        <div
          role="dialog"
          aria-label="নোটিফিকেশন তালিকা"
          className="fixed sm:absolute right-3 sm:right-0 top-[62px] sm:top-full sm:mt-2.5 w-[calc(100vw-24px)] sm:w-[400px] bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-xl z-[80] overflow-hidden flex flex-col max-h-[80vh]"
        >
          {/* Header */}
          <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2 bg-[#fafaf9] dark:bg-zinc-900/60 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-white truncate">
                নোটিফিকেশন
              </h3>
              {unreadCount > 0 && (
                <span className="px-2 py-0.5 rounded-md bg-orange-50 dark:bg-orange-950/60 border border-orange-200 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-400 text-[10px] font-semibold tabular-nums">
                  {toBengaliNumber(unreadCount)} নতুন
                </span>
              )}
            </div>

            {unreadCount > 0 && (
              <GlassButton
                type="button"
                onClick={() => void handleMarkAllRead()}
                disabled={markingAll}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#c2410c] dark:text-orange-400 hover:underline cursor-pointer disabled:opacity-50 shrink-0"
               tint={0.5}>
                <CheckCheck className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>সব পঠিত করুন</span>
              </GlassButton>
            )}
          </div>

          {/* Notification List */}
          <div className="flex-1 overflow-y-auto custom-scrollbar">
            {isLoading ? (
              <div className="p-4 space-y-3" aria-busy="true">
                {[0, 1, 2].map((idx) => (
                  <div key={idx} className="flex items-start gap-3">
                    <div className="w-9 h-9 rounded-xl bg-zinc-200 dark:bg-zinc-800 shrink-0" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3 w-3/4 rounded bg-zinc-200 dark:bg-zinc-800" />
                      <div className="h-2.5 w-full rounded bg-zinc-100 dark:bg-zinc-800/70" />
                      <div className="h-2 w-1/3 rounded bg-zinc-100 dark:bg-zinc-800/70" />
                    </div>
                  </div>
                ))}
              </div>
            ) : notifications.length === 0 ? (
              <div className="py-12 px-6 text-center">
                <div className="w-12 h-12 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-400 flex items-center justify-center mx-auto mb-3">
                  <Bell className="w-6 h-6" strokeWidth={1.5} />
                </div>
                <p className="text-xs sm:text-sm font-semibold text-zinc-700 dark:text-zinc-200">
                  এখনও কোনো নোটিফিকেশন নেই
                </p>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
                  অর্ডার আপডেট, সাপোর্ট উত্তর বা ওয়ালেট লেনদেন হলে এখানে দেখতে পাবেন।
                </p>
              </div>
            ) : (
              <div>
                {grouped.today.length > 0 && (
                  <div>
                    <div className="px-3.5 py-1.5 bg-[#fafaf9] dark:bg-zinc-900/70 border-b border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 tabular-nums">
                      আজ ({toBengaliNumber(grouped.today.length)})
                    </div>
                    <div>{grouped.today.map(renderRow)}</div>
                  </div>
                )}

                {grouped.earlier.length > 0 && (
                  <div>
                    <div className="px-3.5 py-1.5 bg-[#fafaf9] dark:bg-zinc-900/70 border-y border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 tabular-nums">
                      পূর্ববর্তী ({toBengaliNumber(grouped.earlier.length)})
                    </div>
                    <div>{grouped.earlier.map(renderRow)}</div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Subtle Push Status / Inline Opt-in Footer */}
          <div className="px-3.5 py-2.5 bg-[#fafaf9] dark:bg-zinc-900/70 border-t border-zinc-200 dark:border-zinc-800 shrink-0">
            {pushFeedback ? (
              <p className="text-[11px] font-semibold text-[#104b98] dark:text-sky-400 flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                <span>{pushFeedback}</span>
              </p>
            ) : showIosInstallHint && pushPermission !== 'granted' ? (
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
                <Smartphone className="w-3.5 h-3.5 shrink-0 text-[#104b98] dark:text-sky-400" strokeWidth={1.5} />
                <span>iOS পুশ পেতে Share &rarr; Add to Home Screen ব্যবহার করুন।</span>
              </p>
            ) : !pushSupported ? (
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                <span>ইন-অ্যাপ নোটিফিকেশন সক্রিয় রয়েছে।</span>
              </p>
            ) : pushPermission === 'denied' ? (() => {
              const guide = getBrowserSettingsGuide();
              return (
                <div className="space-y-2">
                  <GlassButton
                    type="button"
                    onClick={() => void handleDeniedWarningClick(false)}
                    disabled={checkingPerm}
                    className="w-full text-left text-[11px] text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300 flex items-center justify-between gap-2 cursor-pointer group transition-colors disabled:opacity-60"
                   tint={0.5}>
                    <span className="flex items-center gap-1.5 font-semibold min-w-0">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                      <span className="underline decoration-rose-400/70 underline-offset-2">
                        ব্রাউজার সেটিংস থেকে নোটিফিকেশন অনুমতি Allow করুন।
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-rose-100/90 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 shrink-0 group-hover:bg-rose-200/80 dark:group-hover:bg-rose-900/70 transition-colors">
                      <Settings className="w-3 h-3" strokeWidth={1.5} />
                      <span>সেটিংস</span>
                    </span>
                  </GlassButton>

                  {showDeniedHelp && (
                    <div className="rounded-xl bg-rose-50/90 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-900/70 p-2.5 text-[11px] text-zinc-700 dark:text-zinc-200 space-y-2">
                      <p className="font-bold text-rose-700 dark:text-rose-300 leading-snug">
                        {guide.browserLabel} থেকে অনুমতি চালু করার নিয়ম:
                      </p>
                      <ol className="list-decimal list-inside space-y-1 text-[11px] text-zinc-600 dark:text-zinc-300 leading-relaxed">
                        <li>
                          অ্যাড্রেস বারের বাম পাশের আইকনে (<strong>🔒 / টিউন আইকন</strong>) চাপ দিন।
                        </li>
                        <li>
                          <strong>Permissions / Site settings → Notifications → Allow</strong> সিলেক্ট করুন।
                        </li>
                        <li>
                          Allow করার সাথে সাথেই এখান থেকে অটোমেটিক চালু হয়ে যাবে।
                        </li>
                      </ol>

                      {deniedCheckNote && (
                        <p className="text-[10px] font-semibold text-rose-600 dark:text-rose-400">
                          {deniedCheckNote}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {guide.settingsUrl && (
                          <GlassButton
                            type="button"
                            onClick={() => handleCopyBrowserSettingsUrl(guide.settingsUrl!)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-[10px] font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer transition-colors"
                           material="tinted" tint={0.5}>
                            {copiedSettingsUrl ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-600" strokeWidth={1.5} />
                                <span>লিংক কপি হয়েছে (নতুন ট্যাবে পেস্ট করুন)</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" strokeWidth={1.5} />
                                <span>সেটিংস লিংক কপি করুন</span>
                              </>
                            )}
                          </GlassButton>
                        )}
                        <GlassButton
                          type="button"
                          disabled={checkingPerm}
                          onClick={() => void handleDeniedWarningClick(true)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-[10px] font-semibold cursor-pointer transition-colors disabled:opacity-60"
                         material="tinted" tint={0.5}>
                          <RefreshCw className={`w-3 h-3 ${checkingPerm ? 'animate-spin' : ''}`} strokeWidth={1.5} />
                          <span>{checkingPerm ? 'যাচাই হচ্ছে...' : 'এলাও করেছি, চেক করুন'}</span>
                        </GlassButton>
                      </div>
                    </div>
                  )}
                </div>
              );
            })() : pushPermission === 'default' ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-zinc-600 dark:text-zinc-300 truncate">
                  ট্যাব বন্ধ থাকলেও আপডেট পেতে পুশ চালু করুন
                </span>
                <GlassButton
                  type="button"
                  disabled={subscribingPush}
                  onClick={() => void handleEnablePush()}
                  className="px-2.5 py-1 rounded-[8px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-[11px] font-semibold transition-colors cursor-pointer shrink-0 disabled:opacity-60"
                 material="tinted" tint={0.5}>
                  {subscribingPush ? 'চালু হচ্ছে...' : 'পুশ চালু করুন'}
                </GlassButton>
              </div>
            ) : hasPushSubscription === true ? (
              <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                <BellRing className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                <span>লাইভ ও ব্যাকগ্রাউন্ড পুশ নোটিফিকেশন চালু আছে</span>
              </p>
            ) : hasPushSubscription === false ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400 truncate">
                  ফোনে পুশ চালু করা যায়নি — আবার চেষ্টা করুন
                </span>
                <GlassButton
                  type="button"
                  disabled={subscribingPush}
                  onClick={() => void handleEnablePush()}
                  className="px-2.5 py-1 rounded-[8px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-[11px] font-semibold transition-colors cursor-pointer shrink-0 disabled:opacity-60"
                 material="tinted" tint={0.5}>
                  {subscribingPush ? 'চালু হচ্ছে...' : 'আবার চেষ্টা করুন'}
                </GlassButton>
              </div>
            ) : (
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                <span>পুশ অবস্থা যাচাই করা হচ্ছে…</span>
              </p>
            )}
          </div>
        </div>
      )}

      {/* Notification Details Modal */}
      {detailNotification &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="notif-detail-title"
            className="fixed inset-0 z-[110] bg-zinc-950/60 flex items-center justify-center p-4"
            onClick={() => setDetailNotification(null)}
          >
            <div
              className="w-full max-w-md bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              {(() => {
                const visual = getNotificationVisual(detailNotification);
                const DetailIcon = visual.icon;
                const detailTargetUrl = resolveCustomerNotificationUrl(detailNotification.url);
                const currentFullPath = `${location.pathname}${location.search}${location.hash}`;
                const hasSeparateTarget = Boolean(
                  detailTargetUrl &&
                    detailTargetUrl !== currentFullPath &&
                    !(detailTargetUrl.startsWith('/admin') && !isAdminUser)
                );

                return (
                  <>
                    <div className="px-4 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex items-start justify-between gap-3 bg-[#fafaf9] dark:bg-zinc-900/70">
                      <div className="flex items-start gap-3 min-w-0">
                        <div
                          className={`w-10 h-10 rounded-[10px] flex items-center justify-center shrink-0 ${visual.iconWrap}`}
                        >
                          <DetailIcon className="w-5 h-5" strokeWidth={1.5} />
                        </div>
                        <div className="min-w-0">
                          <h3
                            id="notif-detail-title"
                            className="text-sm sm:text-base font-bold text-zinc-900 dark:text-white leading-snug break-words"
                          >
                            {detailNotification.title}
                          </h3>
                          <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                            <Clock className="w-3 h-3 shrink-0" strokeWidth={1.5} />
                            <span>{formatRelativeTimeBn(detailNotification.created_at)}</span>
                          </p>
                        </div>
                      </div>
                      <GlassButton
                        type="button"
                        onClick={() => setDetailNotification(null)}
                        className="p-1.5 rounded-[8px] text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
                        aria-label="বন্ধ করুন"
                       tint={0.5}>
                        <X className="w-4 h-4" strokeWidth={1.5} />
                      </GlassButton>
                    </div>

                    <div className="px-4 py-4 max-h-[60vh] overflow-y-auto custom-scrollbar">
                      <p className="text-xs sm:text-sm text-zinc-700 dark:text-zinc-200 leading-relaxed whitespace-pre-line break-words">
                        {detailNotification.body || 'বিস্তারিত বার্তা উপলব্ধ নেই।'}
                      </p>
                    </div>

                    <div className="px-4 py-3 border-t border-zinc-200 dark:border-zinc-800 bg-[#fafaf9] dark:bg-zinc-900/60 flex items-center justify-end gap-2">
                      {hasSeparateTarget && detailTargetUrl && (
                        <GlassButton
                          type="button"
                          onClick={() => {
                            setDetailNotification(null);
                            navigateToNotificationUrl(detailTargetUrl);
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs font-semibold transition-colors cursor-pointer"
                         material="tinted" tint={0.5}>
                          <span>সংশ্লিষ্ট পেজে যান</span>
                          <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.5} />
                        </GlassButton>
                      )}
                      <GlassButton
                        type="button"
                        onClick={() => setDetailNotification(null)}
                        className="px-4 py-2 rounded-[10px] bg-zinc-200/80 dark:bg-zinc-800 hover:bg-zinc-300/80 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 text-xs font-semibold transition-colors cursor-pointer"
                       material="tinted" tint={0.5}>
                        বন্ধ করুন
                      </GlassButton>
                    </div>
                  </>
                );
              })()}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
