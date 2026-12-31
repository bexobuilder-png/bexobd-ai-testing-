import React, { Suspense, useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { 
  MoreVertical, Bell, BellRing, Info, LogOut, Users, Package, LayoutDashboard, 
  MessageSquareCode, ListOrdered, CreditCard, Video, HandCoins, GraduationCap, 
  Briefcase, Smartphone, WalletCards, Image as ImageIcon, Share2, Truck, 
  KeyRound, X, Check, VolumeX, ShieldCheck, ChevronDown, ChevronRight, Menu, AlertCircle,
  ExternalLink, CheckCircle2, ShieldAlert, Search, ArrowLeft, Filter, Clock, Landmark, Send, Mail, PanelTop, Globe2, TrendingUp, RefreshCw, Database, Bot
} from 'lucide-react';
import AdminAiChat from '../../components/admin/AdminAiChat';
import { useAuth } from '../../contexts/AuthContext';
import { useNavigate, Outlet, useLocation, Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import {
  supabase,
  subscribeDevSupabaseRequestStats,
  resetDevSupabaseRequestStats,
  type DevSupabaseRequestStats,
} from '../../lib/supabase';
import { checkIsAdmin } from '../../lib/authUtils';
import { AdminPreferencesProvider, useAdminPreferences } from '../../contexts/AdminPreferencesContext';
import { useTheme } from '../../contexts/ThemeContext';
import ThemeToggle from '../../components/ThemeToggle';
import AdminForceSyncButton from '../../components/admin/AdminForceSyncButton';
import { CorbelMesh, CorbelPalettePicker, useCorbelPalette } from '../../components/ui/corbel-primitives';
import { useRealtimeCache } from '../../lib/realtimeCache';
import { queryClient, QUERY_KEYS, ADMIN_STATIC_STALE_TIME_MS } from '../../lib/queryClient';
import { isRealtimeSyncPaused } from '../../lib/versionedCache';
import {
  isWebPushSupported,
  getPushPermissionState,
  subscribeToWebPush,
  syncWebPushSubscription,
} from '../../lib/webPushService';

export interface AdminNotificationItem {
  id: string;
  actor_id: string | null;
  actor_name: string | null;
  type: string;
  tag: string; // ORDER, PAYOUT, MESSAGE, USER, PRODUCT, WALLET, SERVICE, DELIVERY, SECURITY, SYSTEM
  title: string;
  body: string;
  entity_type: string | null;
  entity_id: string | null;
  url: string;
  icon: string | null;
  severity: string;
  is_read: boolean;
  created_at: string;
}

export interface AdminSubMenuItem {
  id: string;
  label: string;
  route: string;
}

export interface AdminMenuItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  route: string;
  tagKey?: string;
  children?: AdminSubMenuItem[];
}

export interface AdminMenuGroup {
  id: string;
  title: string;
  groupIcon: React.ComponentType<{ className?: string }>;
  items: AdminMenuItem[];
}

// Bengali number converter helper
function toBengaliNum(num: number | string | undefined | null): string {
  if (num === undefined || num === null) return '০';
  const str = String(num);
  const bnDigits: Record<string, string> = {
    '0': '০', '1': '১', '2': '২', '3': '৩', '4': '৪',
    '5': '৫', '6': '৬', '7': '৭', '8': '৮', '9': '৯'
  };
  return str.replace(/[0-9]/g, w => bnDigits[w] || w);
}

export function getTagMeta(tag: string) {
  switch ((tag || '').toUpperCase()) {
    case 'ORDER':
      return { label: 'ORDER', bnLabel: 'অর্ডার', icon: ListOrdered, badgeColor: 'bg-orange-50 dark:bg-orange-950/40 text-[#c2410c] dark:text-orange-400 border-orange-200 dark:border-orange-900/60' };
    case 'PAYOUT':
      return { label: 'PAYOUT', bnLabel: 'উইথড্রয়াল', icon: HandCoins, badgeColor: 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-900/60' };
    case 'MESSAGE':
      return { label: 'MESSAGE', bnLabel: 'সাপোর্ট', icon: MessageSquareCode, badgeColor: 'bg-blue-50 dark:bg-blue-950/40 text-[#104b98] dark:text-blue-400 border-blue-200 dark:border-blue-900/60' };
    case 'USER':
      return { label: 'USER', bnLabel: 'ইউজার', icon: Users, badgeColor: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/60' };
    case 'PRODUCT':
      return { label: 'PRODUCT', bnLabel: 'প্রোডাক্ট', icon: Package, badgeColor: 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-400 border-blue-200 dark:border-blue-900/60' };
    case 'WALLET':
      return { label: 'WALLET', bnLabel: 'ওয়ালেট', icon: WalletCards, badgeColor: 'bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-400 border-teal-200 dark:border-teal-900/60' };
    case 'SERVICE':
      return { label: 'SERVICE', bnLabel: 'সার্ভিস', icon: Briefcase, badgeColor: 'bg-orange-50 dark:bg-orange-950/40 text-[#c2410c] dark:text-orange-400 border-orange-200 dark:border-orange-900/60' };
    case 'DELIVERY':
      return { label: 'DELIVERY', bnLabel: 'ডেলিভারি', icon: Truck, badgeColor: 'bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-400 border-sky-200 dark:border-sky-900/60' };
    case 'SECURITY':
      return { label: 'SECURITY', bnLabel: 'সিকিউরিটি', icon: ShieldAlert, badgeColor: 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 border-rose-200 dark:border-rose-900/60' };
    default:
      return { label: 'SYSTEM', bnLabel: 'সিস্টেম', icon: Bell, badgeColor: 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700' };
  }
}

// Route sanitizer to prevent broken 404 pages on notification click
const VALID_ADMIN_ROUTES = [
  '/admin',
  '/admin/orders',
  '/admin/users',
  '/admin/users/activity',
  '/admin/products',
  '/admin/manager',
  '/admin/freelance-marketplace',
  '/admin/ecommerce-website',
  '/admin/withdrawals',
  '/admin/add-balance',
  '/admin/mobile-recharge',
  '/admin/passive-income',
  '/admin/payment-methods',
  '/admin/add-account-options',
  '/admin/video-settings',
  '/admin/sliders',
  '/admin/entry-popup',
  '/admin/course-settings',
  '/admin/learning-videos',
  '/admin/support',
  '/admin/send-notifications',
  '/admin/send-email',
  '/admin/delivery-settings',
  '/admin/social-settings',
  '/admin/api-management',
  '/admin/sync-logs',
  '/admin/ai'
];

function sanitizeAdminActionUrl(rawUrl: string): { targetUrl: string; isFallback: boolean } {
  if (!rawUrl) return { targetUrl: '/admin', isFallback: true };
  
  let cleanUrl = rawUrl.trim();
  if (!cleanUrl.startsWith('/admin')) {
    cleanUrl = '/admin/' + cleanUrl.replace(/^\/+/, '');
  }

  const pathOnly = cleanUrl.split('?')[0].split('#')[0];
  const isValid = VALID_ADMIN_ROUTES.some(r => r === pathOnly);
  if (isValid) {
    return { targetUrl: cleanUrl, isFallback: false };
  }

  if (pathOnly.startsWith('/admin/ai')) return { targetUrl: '/admin/ai', isFallback: false };
  if (pathOnly.startsWith('/admin/order')) return { targetUrl: '/admin/orders', isFallback: true };
  if (pathOnly.startsWith('/admin/user')) return { targetUrl: '/admin/users', isFallback: true };
  if (pathOnly.startsWith('/admin/product')) return { targetUrl: '/admin/products', isFallback: true };
  if (pathOnly.startsWith('/admin/withdraw')) return { targetUrl: '/admin/withdrawals', isFallback: true };
  if (pathOnly.startsWith('/admin/balance')) return { targetUrl: '/admin/add-balance', isFallback: true };
  if (pathOnly.startsWith('/admin/ticket') || pathOnly.startsWith('/admin/support')) return { targetUrl: '/admin/support', isFallback: true };

  return { targetUrl: '/admin', isFallback: true };
}

// Single Declarative Navigation Configuration Array
export const ADMIN_NAV_GROUPS: AdminMenuGroup[] = [
  {
    id: 'overview',
    title: 'ওভারভিউ',
    groupIcon: LayoutDashboard,
    items: [
      { id: 'dashboard', label: 'ড্যাশবোর্ড', icon: LayoutDashboard, route: '/admin', tagKey: 'SYSTEM' }
    ]
  },
  {
    id: 'core_management',
    title: 'মূল ম্যানেজমেন্ট',
    groupIcon: Package,
    items: [
      {
        id: 'orders',
        label: 'অর্ডার সমূহ',
        icon: ListOrdered,
        route: '/admin/orders',
        tagKey: 'ORDER',
        children: [
          { id: 'orders_all', label: 'সকল অর্ডার', route: '/admin/orders' },
          { id: 'orders_pending', label: 'পেন্ডিং অর্ডার', route: '/admin/orders?status=pending' },
          { id: 'orders_processing', label: 'প্রসেসিং অর্ডার', route: '/admin/orders?status=processing' },
          { id: 'orders_delivered', label: 'ডেলিভার্ড অর্ডার', route: '/admin/orders?status=delivered' },
          { id: 'orders_cancelled', label: 'ক্যান্সেলড অর্ডার', route: '/admin/orders?status=cancelled' }
        ]
      },
      {
        id: 'users',
        label: 'ইউজার ৩৬০° প্রোফাইল',
        icon: Users,
        route: '/admin/users',
        tagKey: 'USER',
        children: [
          { id: 'users_all', label: 'সকল ইউজার', route: '/admin/users' },
          { id: 'users_activity', label: 'অ্যাক্টিভিটি ও লাস্ট লগইন', route: '/admin/users/activity' },
          { id: 'users_sub_admins', label: 'সাব অ্যাডমিন তালিকা', route: '/admin/users?role=sub_admin' },
          { id: 'users_admins', label: 'অ্যাডমিন ও ম্যানেজার', route: '/admin/users?role=admin' },
          { id: 'users_resellers', label: 'এক্টিভ রিসেলার', route: '/admin/users?status=active' }
        ]
      },
      {
        id: 'products',
        label: 'প্রোডাক্ট ক্যাটালগ',
        icon: Package,
        route: '/admin/products',
        tagKey: 'PRODUCT',
        children: [
          { id: 'products_all', label: 'সকল প্রোডাক্ট', route: '/admin/products' },
          { id: 'products_active', label: 'এক্টিভ প্রোডাক্ট', route: '/admin/products?status=active' },
          { id: 'products_inactive', label: 'ইন-এক্টিভ প্রোডাক্ট', route: '/admin/products?status=inactive' }
        ]
      },
      { id: 'manager', label: 'ম্যানেজার পয়েন্ট', icon: ShieldCheck, route: '/admin/manager', tagKey: 'SERVICE' },
      { id: 'freelance', label: 'ফ্রিল্যান্স মার্কেটপ্লেস', icon: Briefcase, route: '/admin/freelance-marketplace', tagKey: 'SERVICE' },
      { id: 'ecommerce_website', label: 'ই-কমার্স ওয়েবসাইট', icon: Globe2, route: '/admin/ecommerce-website', tagKey: 'SERVICE' }
    ]
  },
  {
    id: 'finance',
    title: 'অর্থ ও লেনদেন',
    groupIcon: WalletCards,
    items: [
      {
        id: 'withdrawals',
        label: 'পেমেন্ট উত্তোলন',
        icon: HandCoins,
        route: '/admin/withdrawals',
        tagKey: 'PAYOUT',
        children: [
          { id: 'withdrawals_all', label: 'সকল উত্তোলন', route: '/admin/withdrawals' },
          { id: 'withdrawals_pending', label: 'পেন্ডিং পেআউট', route: '/admin/withdrawals?status=pending' },
          { id: 'withdrawals_approved', label: 'অনুমোদিত পেআউট', route: '/admin/withdrawals?status=approved' }
        ]
      },
      {
        id: 'add_balance',
        label: 'ব্যালেন্স রিকোয়েস্ট',
        icon: WalletCards,
        route: '/admin/add-balance',
        tagKey: 'WALLET',
        children: [
          { id: 'add_balance_all', label: 'সকল রিকোয়েস্ট', route: '/admin/add-balance' },
          { id: 'add_balance_pending', label: 'পেন্ডিং ডিপোজিট', route: '/admin/add-balance?status=pending' }
        ]
      },
      { id: 'mobile_recharge', label: 'মোবাইল রিচার্জ ও বিল', icon: Smartphone, route: '/admin/mobile-recharge', tagKey: 'WALLET' },
      { id: 'passive_income', label: 'প্যাসিভ ইনকাম সেটিংস', icon: TrendingUp, route: '/admin/passive-income', tagKey: 'PAYOUT' },
      { id: 'add_account_options', label: 'অ্যাড অ্যাকাউন্ট অপশন', icon: Landmark, route: '/admin/add-account-options', tagKey: 'PAYOUT' },
      { id: 'payment_methods', label: 'পেমেন্ট মেথডস', icon: CreditCard, route: '/admin/payment-methods', tagKey: 'SYSTEM' }
    ]
  },
  {
    id: 'media',
    title: 'মিডিয়া ও ভিডিও',
    groupIcon: Video,
    items: [
      { id: 'video_settings', label: 'মিডিয়া ও ভিডিও হাব', icon: Video, route: '/admin/video-settings', tagKey: 'SYSTEM' },
      { id: 'sliders', label: 'হোম ব্যানার ও স্লাইডার', icon: ImageIcon, route: '/admin/sliders', tagKey: 'SYSTEM' },
      { id: 'entry_popup', label: 'এন্ট্রি পপআপ ও সাইনবোর্ড', icon: PanelTop, route: '/admin/entry-popup', tagKey: 'SYSTEM' },
      { id: 'course_settings', label: 'কোর্স সেটিংস', icon: GraduationCap, route: '/admin/course-settings', tagKey: 'SYSTEM' },
      { id: 'learning_videos', label: 'লার্নিং ভিডিও', icon: Video, route: '/admin/learning-videos', tagKey: 'SERVICE' }
    ]
  },
  {
    id: 'system',
    title: 'সিস্টেম ও সাপোর্ট',
    groupIcon: MessageSquareCode,
    items: [
      {
        id: 'support',
        label: 'সাপোর্ট টিকিট',
        icon: MessageSquareCode,
        route: '/admin/support',
        tagKey: 'MESSAGE',
        children: [
          { id: 'support_all', label: 'সকল টিকিট', route: '/admin/support' },
          { id: 'support_open', label: 'ওপেন টিকিট', route: '/admin/support?status=open' },
          { id: 'support_pending', label: 'অপেক্ষমাণ উত্তর', route: '/admin/support?status=pending' }
        ]
      },
      { id: 'send_notifications', label: 'ইউজার নোটিফিকেশন', icon: Send, route: '/admin/send-notifications', tagKey: 'SYSTEM' },
      { id: 'send_email', label: 'ইমেইল পাঠান (Send Email)', icon: Mail, route: '/admin/send-email', tagKey: 'SYSTEM' },
      { id: 'delivery_settings', label: 'ডেলিভারি চার্জ', icon: Truck, route: '/admin/delivery-settings', tagKey: 'DELIVERY' },
      { id: 'social_settings', label: 'সোশ্যাল ও হেল্পলাইন', icon: Share2, route: '/admin/social-settings', tagKey: 'SYSTEM' },
      { id: 'api_management', label: 'API ক্রেডেনশিয়ালস', icon: KeyRound, route: '/admin/api-management', tagKey: 'SECURITY' },
      { id: 'sync_logs', label: 'সিঙ্ক লগস (Sync Logs)', icon: RefreshCw, route: '/admin/sync-logs', tagKey: 'SYSTEM' }
    ]
  },
  {
    id: 'ai_assistant',
    title: 'AI',
    groupIcon: Bot,
    items: [
      { id: 'ai_settings', label: 'AI অ্যাসিস্ট্যান্ট', icon: Bot, route: '/admin/ai', tagKey: 'SYSTEM' },
    ],
  }
];

function groupNotificationsByDate(items: AdminNotificationItem[]) {
  const today: AdminNotificationItem[] = [];
  const yesterday: AdminNotificationItem[] = [];
  const earlier: AdminNotificationItem[] = [];

  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const yesterdayStart = todayStart - 86400000;

  items.forEach(item => {
    const itemTime = new Date(item.created_at).getTime();
    if (itemTime >= todayStart) {
      today.push(item);
    } else if (itemTime >= yesterdayStart) {
      yesterday.push(item);
    } else {
      earlier.push(item);
    }
  });

  return { today, yesterday, earlier };
}

function AdminLayoutInner() {
  const { user, profile, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const activeAdminUserId = user?.id || profile?.id || '';

  const { 
    isAudioBlocked, 
    unlockAudio, 
    playBeep, 
    sendDesktopNotification 
  } = useAdminPreferences();
  const { theme } = useTheme();
  const { palette, setPalette } = useCorbelPalette();

  // Navigation Drawer & Panel State
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isNotificationPanelOpen, setIsNotificationPanelOpen] = useState(false);
  const [isAiChatOpen, setIsAiChatOpen] = useState(false);
  const [openedFromDrawer, setOpenedFromDrawer] = useState(false);
  const [drawerSearchTerm, setDrawerSearchTerm] = useState('');
  const [logoFailed, setLogoFailed] = useState(false);

  // Accordion State
  const [expandedGroupId, setExpandedGroupId] = useState<string | null>(() => {
    try {
      return localStorage.getItem('bexo_admin_last_expanded_group') || null;
    } catch {
      return null;
    }
  });
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);

  // Notifications State
  const [notifications, setNotifications] = useState<AdminNotificationItem[]>([]);
  const [unreadTagCountsAll, setUnreadTagCountsAll] = useState<Record<string, number>>({});
  const [totalUnreadAll, setTotalUnreadAll] = useState<number>(0);
  const [toasts, setToasts] = useState<AdminNotificationItem[]>([]);
  const [bellPulse, setBellPulse] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [activeTagFilter, setActiveTagFilter] = useState<string>('ALL');
  const [userToast, setUserToast] = useState<string | null>(null);
  const [userToastType, setUserToastType] = useState<'success' | 'error'>('success');
  const userToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Admin Web Push real state
  const [adminPushSupported] = useState(() => isWebPushSupported());
  const [adminPushPermission, setAdminPushPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    getPushPermissionState()
  );
  const [hasAdminPushSubscription, setHasAdminPushSubscription] = useState<boolean | null>(null);
  const [subscribingAdminPush, setSubscribingAdminPush] = useState(false);
  const [adminPushFeedback, setAdminPushFeedback] = useState<string | null>(null);

  const checkAdminPushSubscription = useCallback(async () => {
    if (!activeAdminUserId) {
      setHasAdminPushSubscription(null);
      return;
    }
    try {
      const { data, error } = await supabase
        .from('push_subscriptions')
        .select('id')
        .eq('user_id', activeAdminUserId)
        .eq('is_admin', true)
        .limit(1);
      if (error) {
        setHasAdminPushSubscription(null);
        return;
      }
      setHasAdminPushSubscription((data?.length || 0) > 0);
    } catch {
      setHasAdminPushSubscription(null);
    }
  }, [activeAdminUserId]);

  useEffect(() => {
    if (!activeAdminUserId) return;
    if (getPushPermissionState() === 'granted') {
      void syncWebPushSubscription(activeAdminUserId, true).then((res) => {
        console.info('[BexoBD push] admin layout sync:', res);
        void checkAdminPushSubscription();
      });
    } else {
      void checkAdminPushSubscription();
    }
  }, [activeAdminUserId, checkAdminPushSubscription]);

  const handleOpenNotificationPanel = (fromDrawer: boolean) => {
    setOpenedFromDrawer(fromDrawer);
    setAdminPushPermission(getPushPermissionState());
    setIsNotificationPanelOpen(true);
    if (!activeAdminUserId) return;
    if (getPushPermissionState() === 'granted') {
      void syncWebPushSubscription(activeAdminUserId, true).then((res) => {
        console.info('[BexoBD push] admin panel-open sync:', res);
        void checkAdminPushSubscription();
      });
    } else {
      void checkAdminPushSubscription();
    }
  };

  const handleEnableAdminPush = async () => {
    if (!activeAdminUserId || subscribingAdminPush) return;
    setSubscribingAdminPush(true);
    setAdminPushFeedback(null);
    try {
      const res = await subscribeToWebPush(activeAdminUserId, true);
      setAdminPushPermission(res.permission);
      void checkAdminPushSubscription();
      if (res.ok) {
        setAdminPushFeedback('অ্যাডমিন পুশ নোটিফিকেশন সফলভাবে চালু হয়েছে!');
        setTimeout(() => setAdminPushFeedback(null), 4000);
      } else if (res.reason === 'denied') {
        setAdminPushFeedback('ব্রাউজারে নোটিফিকেশন ব্লক করা আছে। ব্রাউজার সেটিংস থেকে Allow করুন।');
      } else if (res.reason === 'missing_vapid') {
        setAdminPushFeedback('পুশ কী কনফিগার করা হয়নি। শুধু ইন-অ্যাপ নোটিফিকেশন চালু আছে।');
      } else {
        setAdminPushFeedback('ফোনে পুশ চালু করা যায়নি — আবার চেষ্টা করুন।');
      }
    } finally {
      setSubscribingAdminPush(false);
    }
  };

  // Global cache_versions sync status (from CacheProvider — never queries nonexistent app_config)
  const { cacheVersion: realtimeCacheVersion } = useRealtimeCache();
  const [manualCacheVersion, setManualCacheVersion] = useState<number | null>(null);
  const [cacheVersionUpdatedAt, setCacheVersionUpdatedAt] = useState<string | null>(null);
  const [syncPulse, setSyncPulse] = useState(false);

  const effectiveCacheVersion = manualCacheVersion ?? realtimeCacheVersion;

  // Dev-only request counter so idle traffic (0) can be verified visually
  const [devReqStats, setDevReqStats] = useState<DevSupabaseRequestStats | null>(null);
  const [devIdleSeconds, setDevIdleSeconds] = useState(0);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const unsubscribe = subscribeDevSupabaseRequestStats((stats) => {
      setDevReqStats(stats);
      setDevIdleSeconds(0);
    });
    const idleTicker = setInterval(() => {
      setDevIdleSeconds((prev) => prev + 1);
    }, 1000);
    return () => {
      unsubscribe();
      clearInterval(idleTicker);
    };
  }, []);

  useEffect(() => {
    if (realtimeCacheVersion) {
      setSyncPulse(true);
      const timer = setTimeout(() => setSyncPulse(false), 1800);
      return () => clearTimeout(timer);
    }
  }, [realtimeCacheVersion]);

  const navContainerRef = useRef<HTMLDivElement>(null);

  const showHeaderToast = (message: string, type: 'success' | 'error' = 'success') => {
    setUserToast(message);
    setUserToastType(type);
    if (userToastTimerRef.current) clearTimeout(userToastTimerRef.current);
    userToastTimerRef.current = setTimeout(() => {
      setUserToast(null);
    }, 4500);
  };

  // Defense-in-depth admin check
  useEffect(() => {
    if (user && !checkIsAdmin(user, profile)) {
      navigate('/dashboard', { replace: true });
    }
  }, [user, profile, navigate]);

  const handleLogout = async () => {
    await signOut();
    navigate('/login', { replace: true });
  };

  const inferNotificationTag = (raw: any): string => {
    if (raw?.tag) return String(raw.tag).toUpperCase();
    const t = String(raw?.type || '').toLowerCase();
    if (t.includes('order')) return 'ORDER';
    if (t.includes('payout') || t.includes('withdraw')) return 'PAYOUT';
    if (t.includes('support') || t.includes('message') || t.includes('contact')) return 'MESSAGE';
    if (t.includes('user')) return 'USER';
    if (t.includes('product')) return 'PRODUCT';
    if (t.includes('balance') || t.includes('recharge') || t.includes('wifi')) return 'WALLET';
    if (t.includes('freelance') || t.includes('course') || t.includes('video') || t.includes('ecommerce')) return 'SERVICE';
    return 'SYSTEM';
  };

  const normalizeNotificationRow = (raw: any): AdminNotificationItem => ({
    id: String(raw.id),
    actor_id: raw.actor_id ? String(raw.actor_id) : null,
    actor_name: raw.actor_name ? String(raw.actor_name) : null,
    type: String(raw.type || 'general'),
    tag: inferNotificationTag(raw),
    title: String(raw.title || 'নোটিফিকেশন'),
    body: String(raw.body || ''),
    entity_type: raw.entity_type ? String(raw.entity_type) : null,
    entity_id: raw.entity_id ? String(raw.entity_id) : null,
    url: String(raw.url || '/admin'),
    icon: raw.icon ? String(raw.icon) : null,
    severity: String(raw.severity || 'info'),
    is_read: Boolean(raw.is_read),
    created_at: String(raw.created_at || new Date().toISOString()),
  });

  const unreadRpcAvailableRef = useRef<boolean | null>(null);

  const fetchUnreadCounts = async (forceRefresh = false) => {
    try {
      const fetchCounts = async () => {
        if (unreadRpcAvailableRef.current !== false) {
          const { data: rpcData, error: rpcErr } = await supabase.rpc('get_admin_unread_notification_counts');
          if (!rpcErr && rpcData && typeof rpcData === 'object') {
            unreadRpcAvailableRef.current = true;
            const raw = rpcData as { counts?: Record<string, unknown>; total?: unknown };
            const counts: Record<string, number> = {};
            if (raw.counts && typeof raw.counts === 'object') {
              for (const [k, v] of Object.entries(raw.counts)) {
                const n = Number(v) || 0;
                if (n > 0) counts[k.toUpperCase()] = n;
              }
            }
            return { counts, total: Number(raw.total) || 0 };
          }
          if (rpcErr?.code === 'PGRST202' || rpcErr?.code === '42883') {
            unreadRpcAvailableRef.current = false;
          }
        }

        const tagKeys = ['ORDER', 'PAYOUT', 'MESSAGE', 'USER', 'PRODUCT', 'WALLET', 'SERVICE', 'SYSTEM'];
        const [totalRes, ...tagResults] = await Promise.all([
          supabase
            .from('admin_notifications')
            .select('id', { count: 'exact', head: true })
            .eq('is_read', false),
          ...tagKeys.map((tk) =>
            supabase
              .from('admin_notifications')
              .select('id', { count: 'exact', head: true })
              .eq('is_read', false)
              .eq('tag', tk)
          ),
        ]);

        if (totalRes.error) return null;

        const counts: Record<string, number> = {};
        tagKeys.forEach((tk, idx) => {
          const c = tagResults[idx]?.count || 0;
          if (c > 0) counts[tk] = c;
        });
        return { counts, total: totalRes.count || 0 };
      };

      const result = await queryClient.fetchQuery({
        queryKey: QUERY_KEYS.adminUnreadCounts,
        queryFn: fetchCounts,
        staleTime: forceRefresh ? 0 : ADMIN_STATIC_STALE_TIME_MS,
      });

      if (result) {
        setUnreadTagCountsAll(result.counts);
        setTotalUnreadAll(result.total);
      }
    } catch (err) {
      console.warn('Failed to fetch unread notification counts:', err);
    }
  };

  // Fetch Notifications
  const fetchNotifications = async (loadMore = false, targetPage = 1, forceRefresh = false) => {
    try {
      const pageSize = 20;
      const from = (targetPage - 1) * pageSize;
      const to = from + pageSize - 1;

      const fetchPage = async () => {
        const { data, error } = await supabase
          .from('admin_notifications')
          .select('id, actor_id, actor_name, type, tag, title, body, entity_type, entity_id, url, icon, severity, is_read, created_at')
          .order('created_at', { ascending: false })
          .range(from, to);

        if (error) {
          console.warn('admin_notifications fetch note:', error.message);
          return null;
        }
        return (data || []).map(normalizeNotificationRow);
      };

      const normalized =
        !loadMore && targetPage === 1
          ? await queryClient.fetchQuery({
              queryKey: QUERY_KEYS.adminNotifications,
              queryFn: fetchPage,
              staleTime: forceRefresh ? 0 : ADMIN_STATIC_STALE_TIME_MS,
            })
          : await fetchPage();

      if (normalized) {
        if (loadMore) {
          setNotifications(prev => {
            const existingIds = new Set(prev.map(p => p.id));
            const newItems = normalized.filter(d => !existingIds.has(d.id));
            return [...prev, ...newItems];
          });
        } else {
          setNotifications(normalized);
        }
        setHasMore(normalized.length === pageSize);
      }

      if (!loadMore) {
        void fetchUnreadCounts(forceRefresh);
      }
    } catch (err) {
      console.warn('Failed to fetch admin notifications:', err);
    }
  };

  // Realtime subscription (ONE channel, debounced 2s, no polling, no app_config queries)
  useEffect(() => {
    void fetchNotifications(false, 1);

    let unreadDebounceTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleUnreadRefresh = () => {
      if (isRealtimeSyncPaused()) return;
      if (unreadDebounceTimer) clearTimeout(unreadDebounceTimer);
      unreadDebounceTimer = setTimeout(() => {
        unreadDebounceTimer = null;
        if (!isRealtimeSyncPaused()) {
          void fetchUnreadCounts(true);
        }
      }, 2000);
    };

    const channel = supabase.channel('admin_notifications_global_channel')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'admin_notifications' },
        (payload) => {
          if (isRealtimeSyncPaused()) return;
          const newNotif = normalizeNotificationRow(payload.new);

          setNotifications(prev => {
            const next = [newNotif, ...prev.filter(p => p.id !== newNotif.id)];
            queryClient.setQueryData(QUERY_KEYS.adminNotifications, next.slice(0, 20));
            return next;
          });
          if (!newNotif.is_read) {
            const tagKey = (newNotif.tag || 'SYSTEM').toUpperCase();
            setUnreadTagCountsAll(prev => ({ ...prev, [tagKey]: (prev[tagKey] || 0) + 1 }));
            setTotalUnreadAll(prev => prev + 1);
          }

          const isOwnAction = Boolean(newNotif.actor_id && user?.id && newNotif.actor_id === user.id);
          if (isOwnAction) return;

          setBellPulse(true);
          setTimeout(() => setBellPulse(false), 1200);

          if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
            setToasts(prev => [newNotif, ...prev.slice(0, 4)]);
            playBeep();
            setTimeout(() => {
              setToasts(prev => prev.filter(t => t.id !== newNotif.id));
            }, 6000);
          } else {
            sendDesktopNotification(
              `BexoBD Admin: ${newNotif.title}`,
              newNotif.body,
              newNotif.url
            );
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'admin_notifications' },
        (payload) => {
          if (isRealtimeSyncPaused()) return;
          const updated = payload.new as any;
          setNotifications(prev => prev.map(n => n.id === updated.id ? { ...n, is_read: !!updated.is_read } : n));
          scheduleUnreadRefresh();
        }
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'admin_notifications' },
        (payload) => {
          if (isRealtimeSyncPaused()) return;
          const deleted = payload.old as any;
          setNotifications(prev => prev.filter(n => n.id !== deleted.id));
          scheduleUnreadRefresh();
        }
      )
      .subscribe();

    return () => {
      if (unreadDebounceTimer) clearTimeout(unreadDebounceTimer);
      supabase.removeChannel(channel);
    };
  }, []);

  // Compute Unread Badges per Tag (uses full DB unread count when available)
  const tagUnreadCounts = useMemo(() => {
    if (Object.keys(unreadTagCountsAll).length > 0 || totalUnreadAll === 0) {
      return unreadTagCountsAll;
    }
    return notifications.reduce((acc, n) => {
      if (!n.is_read && n.tag) {
        const key = n.tag.toUpperCase();
        acc[key] = (acc[key] || 0) + 1;
      }
      return acc;
    }, {} as Record<string, number>);
  }, [notifications, unreadTagCountsAll, totalUnreadAll]);

  const totalUnreadCount = useMemo(() => {
    return Math.max(totalUnreadAll, notifications.filter(n => !n.is_read).length);
  }, [notifications, totalUnreadAll]);

  const adminTitle =
    totalUnreadCount > 0
      ? `(${totalUnreadCount > 99 ? '99+' : totalUnreadCount}) BexoBD Admin`
      : 'BexoBD Admin Control Center';

  // Compute Unread Counts for Menu Items & Groups
  const getItemUnreadCount = (item: AdminMenuItem): number => {
    if (!item.tagKey) return 0;
    return tagUnreadCounts[item.tagKey] || 0;
  };

  const getGroupUnreadCount = (group: AdminMenuGroup): number => {
    return group.items.reduce((sum, item) => sum + getItemUnreadCount(item), 0);
  };

  // Lock body scroll when drawer or notification panel is open
  useEffect(() => {
    if (isDrawerOpen || isNotificationPanelOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isDrawerOpen, isNotificationPanelOpen]);

  // Keyboard Esc listener
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isNotificationPanelOpen) {
          setIsNotificationPanelOpen(false);
        } else if (isDrawerOpen) {
          setIsDrawerOpen(false);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isDrawerOpen, isNotificationPanelOpen]);

  // Save expanded group to localStorage
  const handleToggleGroup = (groupId: string) => {
    setExpandedGroupId(prev => {
      const next = prev === groupId ? null : groupId;
      try {
        if (next) {
          localStorage.setItem('bexo_admin_last_expanded_group', next);
        } else {
          localStorage.removeItem('bexo_admin_last_expanded_group');
        }
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  // Route Change Listener: close mobile drawer/overlays, expand matching group, scroll active item into view
  useEffect(() => {
    setIsDrawerOpen(false);
    setIsNotificationPanelOpen(false);
    const fullCurrentPath = location.pathname + location.search;

    let matchedGroup: AdminMenuGroup | null = null;
    let matchedItem: AdminMenuItem | null = null;

    for (const group of ADMIN_NAV_GROUPS) {
      for (const item of group.items) {
        if (item.children) {
          const hasChildMatch = item.children.some(child => child.route === fullCurrentPath || location.pathname === child.route.split('?')[0]);
          if (hasChildMatch) {
            matchedGroup = group;
            matchedItem = item;
            break;
          }
        }
        if (item.route === fullCurrentPath || location.pathname === item.route.split('?')[0]) {
          matchedGroup = group;
          matchedItem = item;
          break;
        }
      }
      if (matchedGroup) break;
    }

    if (matchedGroup) {
      setExpandedGroupId(matchedGroup.id);
      try {
        localStorage.setItem('bexo_admin_last_expanded_group', matchedGroup.id);
      } catch {}
    }

    if (matchedItem && matchedItem.children) {
      setExpandedItemId(matchedItem.id);
    }

    // Scroll active item into view smoothly
    setTimeout(() => {
      const activeEl = document.querySelector('.admin-nav-item-active');
      if (activeEl) {
        activeEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    }, 150);
  }, [location.pathname, location.search]);

  // Handle Mark All as Read
  const handleMarkAllAsRead = async () => {
    try {
      await supabase
        .from('admin_notifications')
        .update({ is_read: true })
        .eq('is_read', false);

      setNotifications(prev => prev.map(n => ({ ...n, is_read: true })));
      setUnreadTagCountsAll({});
      setTotalUnreadAll(0);
    } catch (err) {
      console.error('Error marking all as read:', err);
    }
  };

  // Handle Notification Item Click
  const handleNotificationClick = async (notif: AdminNotificationItem) => {
    if (!notif.is_read) {
      try {
        await supabase
          .from('admin_notifications')
          .update({ is_read: true })
          .eq('id', notif.id);

        setNotifications(prev =>
          prev.map(n => (n.id === notif.id ? { ...n, is_read: true } : n))
        );
        const tagKey = (notif.tag || 'SYSTEM').toUpperCase();
        setUnreadTagCountsAll(prev => ({
          ...prev,
          [tagKey]: Math.max(0, (prev[tagKey] || 1) - 1)
        }));
        setTotalUnreadAll(prev => Math.max(0, prev - 1));
      } catch (err) {
        console.error('Error marking notification as read:', err);
      }
    }

    setIsNotificationPanelOpen(false);
    setIsDrawerOpen(false);

    const { targetUrl, isFallback } = sanitizeAdminActionUrl(notif.url);

    if (isFallback) {
      setUserToast('নোটিফিকেশন সেকশনে রিডাইরেক্ট করা হয়েছে।');
      setTimeout(() => setUserToast(null), 4000);
    }

    const currentFull = location.pathname + location.search;
    if (currentFull !== targetUrl) {
      navigate(targetUrl);
    }
  };

  // Search Filter in Drawer
  const filteredNavGroups = useMemo(() => {
    const q = drawerSearchTerm.trim().toLowerCase();
    if (!q) return ADMIN_NAV_GROUPS;

    return ADMIN_NAV_GROUPS.map(group => {
      const matchingItems = group.items.filter(item => {
        const itemLabelMatch = item.label.toLowerCase().includes(q);
        const childrenMatch = item.children?.some(c => c.label.toLowerCase().includes(q));
        return itemLabelMatch || childrenMatch;
      });

      if (matchingItems.length > 0) {
        return {
          ...group,
          items: matchingItems
        };
      }
      return null;
    }).filter(Boolean) as AdminMenuGroup[];
  }, [drawerSearchTerm]);

  // Auto-expand groups when search term is typed
  useEffect(() => {
    if (drawerSearchTerm.trim()) {
      if (filteredNavGroups.length > 0) {
        setExpandedGroupId(filteredNavGroups[0].id);
      }
    }
  }, [drawerSearchTerm, filteredNavGroups]);

  // Filtered Notifications List by Tag
  const filteredNotifications = useMemo(() => {
    if (activeTagFilter === 'ALL') return notifications;
    return notifications.filter(n => (n.tag || '').toUpperCase() === activeTagFilter);
  }, [notifications, activeTagFilter]);

  const groupedNotifications = useMemo(() => {
    return groupNotificationsByDate(filteredNotifications);
  }, [filteredNotifications]);

  const activeNavInfo = useMemo(() => {
    const fullPath = location.pathname + location.search;
    for (const group of ADMIN_NAV_GROUPS) {
      for (const item of group.items) {
        if (item.children) {
          const exactChild = item.children.find(c => c.route === fullPath);
          if (exactChild) {
            return {
              groupTitle: group.title,
              groupRoute: group.items[0]?.route || '/admin',
              itemLabel: exactChild.label,
              itemRoute: exactChild.route,
            };
          }
        }
        if (location.pathname === item.route.split('?')[0]) {
          return {
            groupTitle: group.title,
            groupRoute: group.items[0]?.route || '/admin',
            itemLabel: item.label,
            itemRoute: item.route,
          };
        }
      }
    }
    return { groupTitle: 'ওভারভিউ', groupRoute: '/admin', itemLabel: 'ড্যাশবোর্ড', itemRoute: '/admin' };
  }, [location.pathname, location.search]);

  // Render Navigation Items Component (used in both Drawer and Sidebar)
  const renderNavGroupList = (isMobileView: boolean) => {
    if (filteredNavGroups.length === 0) {
      return (
        <div className="p-6 text-center text-zinc-500 dark:text-zinc-400 text-xs">
          কোনো মেনু আইটেম পাওয়া যায়নি।
        </div>
      );
    }

    return (
      <div className="space-y-3 select-none">
        {filteredNavGroups.map((group, groupIdx) => {
          const GroupIcon = group.groupIcon;
          const isGroupExpanded = expandedGroupId === group.id || drawerSearchTerm.trim().length > 0;
          const groupUnread = getGroupUnreadCount(group);

          return (
            <div
              key={group.id}
              className={groupIdx > 0 ? 'pt-3 border-t border-zinc-200/80 dark:border-zinc-800/80' : ''}
            >
              {/* Collapsible Section Header */}
              <button
                type="button"
                onClick={() => handleToggleGroup(group.id)}
                className={`w-full flex items-center justify-between px-2 py-1.5 rounded-[8px] transition-colors cursor-pointer min-h-[36px] text-left ${
                  isGroupExpanded
                    ? 'text-zinc-900 dark:text-zinc-100 font-semibold'
                    : 'text-zinc-500 dark:text-zinc-400 font-medium hover:text-zinc-900 dark:hover:text-zinc-200 hover:bg-zinc-100/70 dark:hover:bg-zinc-800/50'
                }`}
                aria-expanded={isGroupExpanded}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <GroupIcon
                    className={`w-3.5 h-3.5 shrink-0 ${
                      isGroupExpanded ? 'text-[#c2410c] dark:text-orange-400' : 'text-zinc-400 dark:text-zinc-500'
                    }`}
                  />
                  <span className="text-[11px] uppercase tracking-wider font-semibold truncate">{group.title}</span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {groupUnread > 0 && (
                    <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold tabular-nums bg-[#c2410c] text-white">
                      {toBengaliNum(groupUnread)}
                    </span>
                  )}
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-150 ${
                      isGroupExpanded ? 'rotate-180 text-[#c2410c] dark:text-orange-400' : 'text-zinc-400'
                    }`}
                  />
                </div>
              </button>

              {/* Accordion Group Items Container */}
              <div
                className={`grid transition-all duration-150 ease-out ${
                  isGroupExpanded ? 'grid-rows-[1fr] opacity-100 mt-1' : 'grid-rows-[0fr] opacity-0 pointer-events-none'
                }`}
              >
                <div className="overflow-hidden space-y-0.5">
                  {group.items.map(item => {
                    const ItemIcon = item.icon;
                    const itemUnread = getItemUnreadCount(item);
                    const isItemActive = location.pathname === item.route.split('?')[0];
                    const hasChildren = item.children && item.children.length > 0;
                    const isSubOpen = expandedItemId === item.id;
                    const navItemClass = `w-full flex items-center justify-between px-2.5 py-1.5 rounded-[8px] text-xs transition-colors text-left cursor-pointer min-h-[38px] ${
                      isItemActive && !hasChildren
                        ? 'admin-nav-item-active bg-[#c2410c]/10 text-[#c2410c] dark:text-orange-400 font-semibold'
                        : isItemActive && hasChildren
                          ? 'bg-zinc-100 dark:bg-zinc-800/80 text-zinc-900 dark:text-zinc-100 font-semibold'
                          : 'text-zinc-700 dark:text-zinc-300 font-medium hover:bg-zinc-100/80 dark:hover:bg-zinc-800/60'
                    }`;

                    return (
                      <div key={item.id} className="space-y-0.5">
                        {hasChildren ? (
                          <button
                            type="button"
                            onClick={() => {
                              setExpandedItemId(prev => prev === item.id ? null : item.id);
                            }}
                            aria-expanded={isSubOpen}
                            className={navItemClass}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <ItemIcon
                                className={`w-4 h-4 shrink-0 ${
                                  isItemActive ? 'text-[#c2410c] dark:text-orange-400' : 'text-zinc-400 dark:text-zinc-500'
                                }`}
                              />
                              <span className="truncate leading-normal">{item.label}</span>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {itemUnread > 0 && (
                                <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold tabular-nums bg-[#c2410c] text-white">
                                  {toBengaliNum(itemUnread)}
                                </span>
                              )}
                              <ChevronDown
                                className={`w-3.5 h-3.5 text-zinc-400 transition-transform duration-150 ${
                                  isSubOpen ? 'rotate-180 text-[#c2410c] dark:text-orange-400' : ''
                                }`}
                              />
                            </div>
                          </button>
                        ) : (
                          <Link
                            to={item.route}
                            onClick={() => {
                              if (isMobileView) setIsDrawerOpen(false);
                            }}
                            className={navItemClass}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <ItemIcon
                                className={`w-4 h-4 shrink-0 ${
                                  isItemActive ? 'text-[#c2410c] dark:text-orange-400' : 'text-zinc-400 dark:text-zinc-500'
                                }`}
                              />
                              <span className="truncate leading-normal">{item.label}</span>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {itemUnread > 0 && (
                                <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold tabular-nums bg-[#c2410c] text-white">
                                  {toBengaliNum(itemUnread)}
                                </span>
                              )}
                            </div>
                          </Link>
                        )}

                        {/* Sub-items Level 2 */}
                        {hasChildren && (
                          <div
                            className={`grid transition-all duration-150 ease-out pl-3.5 ${
                              isSubOpen ? 'grid-rows-[1fr] opacity-100 py-0.5' : 'grid-rows-[0fr] opacity-0 pointer-events-none'
                            }`}
                          >
                            <div className="overflow-hidden space-y-0.5 border-l border-zinc-200 dark:border-zinc-800 pl-2.5">
                              {item.children!.map(child => {
                                const isChildActive =
                                  (location.pathname + location.search) === child.route ||
                                  (child.route === item.route && location.pathname === item.route && !location.search);

                                return (
                                  <Link
                                    key={child.id}
                                    to={child.route}
                                    onClick={() => {
                                      if (isMobileView) setIsDrawerOpen(false);
                                    }}
                                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-[8px] text-[11px] transition-colors text-left cursor-pointer min-h-[34px] ${
                                      isChildActive
                                        ? 'admin-nav-item-active bg-[#c2410c]/10 text-[#c2410c] dark:text-orange-400 font-semibold'
                                        : 'text-zinc-600 dark:text-zinc-400 font-medium hover:bg-zinc-100/80 dark:hover:bg-zinc-800/60 hover:text-zinc-900 dark:hover:text-zinc-200'
                                    }`}
                                  >
                                    <span className="truncate leading-snug">{child.label}</span>
                                  </Link>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div
      className="admin-panel-root cb min-h-screen flex flex-col font-sans select-none antialiased relative overflow-x-clip"
      data-theme={theme}
      data-palette={palette}
    >
      <CorbelMesh />
      <Helmet>
        <title>{adminTitle}</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>

      {/* STICKY HEADER: 64px Corbel Glass Bar */}
      <header className="h-14 bg-white dark:bg-[#111113] border-b border-zinc-200 dark:border-zinc-800 px-3 sm:px-5 flex items-center justify-between shrink-0 sticky top-0 z-40">
        <div className="flex items-center gap-2.5 sm:gap-3 shrink-0 min-w-0">
          {/* MOBILE DRAWER TOGGLE BUTTON */}
          <button
            type="button"
            onClick={() => setIsDrawerOpen(!isDrawerOpen)}
            className="lg:hidden relative p-2 rounded-[8px] bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-800 transition-colors cursor-pointer flex items-center justify-center min-h-[40px] min-w-[40px]"
            title="অ্যাডমিন নেভিগেশন ড্রয়ার"
            aria-label="Toggle Navigation Drawer"
          >
            <Menu className="w-5 h-5" strokeWidth={1.5} />
            {totalUnreadCount > 0 && (
              <span className="absolute -top-1 -right-1 px-1.5 py-0.2 rounded-md bg-[#c2410c] text-white text-[10px] font-semibold tabular-nums border border-white dark:border-zinc-950">
                {toBengaliNum(totalUnreadCount > 99 ? '99+' : totalUnreadCount)}
              </span>
            )}
          </button>

          {/* Logo & Admin Title */}
          <Link to="/admin" className="flex items-center gap-2.5 group shrink-0">
            {logoFailed ? (
              <div className="h-8 w-8 rounded-[8px] bg-[#c2410c] text-white font-bold text-sm flex items-center justify-center shrink-0">
                B
              </div>
            ) : (
              <img
                src="/assets/aistudio/bexo_logo_exact.png"
                alt="BexoBD Logo"
                className="h-8 w-auto object-contain shrink-0 rounded-[8px]"
                onError={(e) => {
                  const target = e.currentTarget as HTMLImageElement;
                  if (target.src.includes('bexo_logo_exact.png')) {
                    target.src = '/logo.png';
                  } else {
                    setLogoFailed(true);
                  }
                }}
              />
            )}
            <div className="flex flex-col justify-center leading-none">
              <span className="text-sm sm:text-[15px] font-bold text-zinc-900 dark:text-zinc-100 group-hover:text-[#c2410c] transition-colors tracking-tight">
                <span className="sm:hidden">Admin</span>
                <span className="hidden sm:inline">BexoBD Admin</span>
              </span>
              <span className="hidden sm:block text-[10px] text-zinc-500 dark:text-zinc-400 font-medium mt-0.5">
                Operations Console
              </span>
            </div>
          </Link>

          {/* Contextual Breadcrumb */}
          <nav aria-label="Breadcrumb" className="hidden lg:flex items-center gap-2 pl-3 ml-1 border-l border-zinc-200 dark:border-zinc-800 text-xs min-w-0">
            <Link
              to={activeNavInfo.groupRoute}
              className="text-zinc-400 dark:text-zinc-500 hover:text-[#c2410c] dark:hover:text-orange-400 font-medium transition-colors"
            >
              {activeNavInfo.groupTitle}
            </Link>
            <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" strokeWidth={1.5} />
            <Link
              to={activeNavInfo.itemRoute}
              className="font-semibold text-zinc-900 dark:text-zinc-100 hover:text-[#c2410c] dark:hover:text-orange-400 truncate transition-colors"
            >
              {activeNavInfo.itemLabel}
            </Link>
          </nav>
        </div>

        {/* Right Header Section */}
        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          {isAudioBlocked && (
            <button
              type="button"
              onClick={unlockAudio}
              className="px-2.5 py-1.5 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-900/60 rounded-[8px] text-[11px] font-semibold flex items-center gap-1.5 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors cursor-pointer min-h-[36px]"
              title="সাউন্ড সক্রিয় করুন"
            >
              <VolumeX className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" strokeWidth={1.5} />
              <span className="hidden sm:inline">সাউন্ড চালু করুন</span>
            </button>
          )}

          {/* DEV-ONLY SUPABASE REQUEST COUNTER */}
          {import.meta.env.DEV && devReqStats && (
            <button
              type="button"
              onClick={() => {
                resetDevSupabaseRequestStats();
                setDevIdleSeconds(0);
              }}
              title={`Dev Supabase Request Counter — Last caller: ${devReqStats.lastCaller || 'none'} (click to reset)`}
              className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-[11px] font-mono font-semibold text-zinc-700 dark:text-zinc-300 tabular-nums cursor-pointer min-h-[36px]"
            >
              <span>Req: {devReqStats.totalRequests}</span>
              <span className="text-zinc-400">·</span>
              <span className={devIdleSeconds >= 5 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                Idle: {devIdleSeconds}s
              </span>
            </button>
          )}

          {/* GLOBAL CACHE_VERSION SYNC STATUS BADGE (Desktop/tablet only) */}
          <Link
            to="/admin/sync-logs"
            className={`hidden md:flex px-2.5 py-1.5 rounded-[8px] border text-xs font-semibold items-center gap-1.5 transition-colors min-h-[36px] shrink-0 ${
              effectiveCacheVersion !== null
                ? syncPulse
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-400 dark:border-emerald-700'
                  : 'bg-emerald-50/70 dark:bg-emerald-950/30 hover:bg-emerald-100/70 dark:hover:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/60'
                : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-500 dark:text-zinc-400 border-zinc-200 dark:border-zinc-800'
            }`}
            title={
              effectiveCacheVersion !== null
                ? `লাইভ সিঙ্ক স্ট্যাটাস (cache_versions: v${effectiveCacheVersion})${
                    cacheVersionUpdatedAt
                      ? ` • সর্বশেষ আপডেট: ${new Date(cacheVersionUpdatedAt).toLocaleString('bn-BD')}`
                      : ''
                  } • ক্লিক করে Sync Logs দেখুন`
                : 'সিঙ্ক ভার্সন চেক হচ্ছে...'
            }
            aria-label="Global Cache Version Sync Status"
          >
            {effectiveCacheVersion !== null ? (
              <>
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                <Database className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 hidden sm:block shrink-0" strokeWidth={1.5} />
                <span className="tabular-nums font-semibold">v{effectiveCacheVersion}</span>
                <span className="hidden md:inline text-[11px] font-medium text-emerald-700 dark:text-emerald-400">সিঙ্কড</span>
              </>
            ) : (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-zinc-400 shrink-0" strokeWidth={1.5} />
                <span className="tabular-nums">v...</span>
              </>
            )}
          </Link>

          {/* FORCE SYNC BUTTON (Calls RPC to bump cache_versions - Desktop/tablet only) */}
          <div className="hidden md:inline-flex shrink-0">
            <AdminForceSyncButton
              actorEmail={user?.email || profile?.email}
              onSyncSuccess={(newVersion, updatedAt) => {
                setManualCacheVersion(newVersion);
                setCacheVersionUpdatedAt(updatedAt || new Date().toISOString());
                setSyncPulse(true);
                setTimeout(() => setSyncPulse(false), 1800);
                showHeaderToast(
                  `সফল! গ্লোবাল ক্যাশ ভার্সন v${newVersion} এ আপডেট হয়েছে — সকল ইউজার ডিভাইসে নতুন ডেটা লোড হচ্ছে।`,
                  'success'
                );
              }}
              onSyncError={(errMsg) => {
                showHeaderToast(errMsg, 'error');
              }}
            />
          </div>

          <ThemeToggle variant="compact" className="w-[38px] h-[38px] min-w-[38px] min-h-[38px] shrink-0" />

          {/* HEADER BELL BUTTON (Opens Notification Panel directly) */}
          <button
            type="button"
            onClick={() => handleOpenNotificationPanel(false)}
            className={`relative p-2 rounded-[8px] border transition-colors cursor-pointer w-[38px] h-[38px] min-h-[38px] min-w-[38px] flex items-center justify-center shrink-0 ${
              bellPulse
                ? 'bg-orange-100 dark:bg-orange-950/60 text-[#c2410c] dark:text-orange-300 border-orange-300 dark:border-orange-700'
                : totalUnreadCount > 0
                  ? 'bg-orange-50 dark:bg-orange-950/30 text-[#c2410c] dark:text-orange-400 border-orange-200 dark:border-orange-900/60 hover:bg-orange-100 dark:hover:bg-orange-950/50'
                  : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800'
            }`}
            title="নোটিফিকেশন সেন্টার"
            aria-label="Open Notifications"
          >
            <Bell className="w-4 h-4" strokeWidth={1.5} />
            {totalUnreadCount > 0 && (
              <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-[#c2410c] rounded-full border-2 border-white dark:border-zinc-950" />
            )}
          </button>

          {/* AI ASSISTANT BUTTON (Opens AI Assistant Panel) */}
          <button
            type="button"
            onClick={() => setIsAiChatOpen(true)}
            className="relative p-2 rounded-[8px] border transition-all cursor-pointer w-[38px] h-[38px] min-h-[38px] min-w-[38px] flex items-center justify-center shrink-0 bg-orange-50 dark:bg-orange-950/40 text-[#c2410c] dark:text-orange-400 border-orange-200 dark:border-orange-900/60 hover:bg-orange-100 dark:hover:bg-orange-950/60 active:scale-95 shadow-xs"
            title="অ্যাডমিন এআই অ্যাসিস্ট্যান্ট (AI Assistant)"
            aria-label="Open AI assistant"
          >
            <Bot className="w-4 h-4" strokeWidth={1.75} />
            <span className="absolute -top-0.5 -right-0.5 flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-orange-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-[#c2410c]"></span>
            </span>
          </button>

          <div className="hidden md:flex flex-col text-right pl-2.5 border-l border-zinc-200 dark:border-zinc-800">
            <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate max-w-[140px]">
              {profile?.personal_name || profile?.email || 'Admin'}
            </span>
            <span className="text-[10px] text-[#c2410c] dark:text-orange-400 font-semibold leading-none">Super Admin</span>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-rose-50 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-950/50 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-900/60 rounded-[8px] text-xs font-semibold transition-colors cursor-pointer min-h-[36px]"
            title="লগআউট"
          >
            <LogOut className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span className="hidden sm:inline">লগআউট</span>
          </button>
        </div>
      </header>

      {/* FLOATING REALTIME TOAST BANNERS */}
      <div className="fixed top-16 right-3 sm:right-5 z-50 space-y-2 pointer-events-none max-w-xs sm:max-w-sm w-full">
        {toasts.map(toast => {
          const tagMeta = getTagMeta(toast.tag);
          const IconComponent = tagMeta.icon;
          return (
            <div
              key={toast.id}
              onClick={() => handleNotificationClick(toast)}
              className="pointer-events-auto bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 shadow-sm rounded-xl p-3 flex items-start gap-2.5 cursor-pointer hover:border-[#c2410c] transition-colors"
            >
              <div className={`w-8 h-8 rounded-[8px] border ${tagMeta.badgeColor} flex items-center justify-center font-semibold text-xs shrink-0 mt-0.5`}>
                <IconComponent className="w-4 h-4" strokeWidth={1.5} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300">{toast.tag}</span>
                  <p className="font-semibold text-xs text-zinc-900 dark:text-zinc-100 truncate">{toast.title}</p>
                </div>
                <p className="text-[11px] text-zinc-600 dark:text-zinc-400 truncate mt-0.5">{toast.body}</p>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setToasts(prev => prev.filter(t => t.id !== toast.id));
                }}
                className="text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>
          );
        })}
      </div>

      {/* USER TOAST FEEDBACK */}
      {userToast && (
        <div
          className={`fixed bottom-6 right-6 z-50 text-white text-xs font-medium px-4 py-3 rounded-xl shadow-sm flex items-center gap-2 border max-w-sm ${
            userToastType === 'error'
              ? 'bg-rose-950 border-rose-800'
              : 'bg-zinc-900 border-zinc-800'
          }`}
        >
          {userToastType === 'error' ? (
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" strokeWidth={1.5} />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" strokeWidth={1.5} />
          )}
          <span>{userToast}</span>
        </div>
      )}

      {/* MAIN CONTAINER LAYOUT */}
      <div className="flex flex-1 overflow-x-clip relative">

        {/* MOBILE DRAWER OVERLAY (SCRIM & 88% DRAWER MAX 340PX) */}
        {isDrawerOpen && (
          <div className="lg:hidden fixed inset-0 z-50 flex">
            {/* Scrim Overlay */}
            <div
              onClick={() => setIsDrawerOpen(false)}
              className="fixed inset-0 bg-zinc-950/50 transition-opacity duration-200"
              aria-hidden="true"
            />

            {/* Mobile Drawer Container */}
            <div className="relative w-[88%] max-w-[340px] bg-white dark:bg-[#111113] h-full z-10 flex flex-col border-r border-zinc-200 dark:border-zinc-800 overflow-hidden">

              {/* Drawer Header */}
              <div className="p-3.5 bg-white dark:bg-[#111113] border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2.5">
                  <img src="/assets/aistudio/bexo_logo_exact.png" onError={(e) => { (e.currentTarget as HTMLImageElement).src = '/logo.png'; }} alt="Logo" className="w-7 h-7 object-contain rounded-[6px]" />
                  <h3 className="font-bold text-xs text-zinc-900 dark:text-zinc-100">অ্যাডমিন নেভিগেশন</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsDrawerOpen(false)}
                  className="p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-[8px] text-zinc-500 dark:text-zinc-400 transition-colors cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center"
                  aria-label="Close Drawer"
                >
                  <X className="w-5 h-5" strokeWidth={1.5} />
                </button>
              </div>

              {/* Drawer Scrollable Content */}
              <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">

                {/* PINNED NOTIFICATIONS ROW AT THE VERY TOP */}
                <button
                  type="button"
                  onClick={() => handleOpenNotificationPanel(true)}
                  className="w-full flex items-center justify-between p-2.5 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c]/50 hover:bg-orange-50/40 dark:hover:bg-orange-950/20 transition-colors cursor-pointer min-h-[46px]"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-[8px] bg-[#c2410c] text-white flex items-center justify-center shrink-0">
                      <Bell className="w-4 h-4" strokeWidth={1.5} />
                    </div>
                    <div className="flex flex-col text-left min-w-0">
                      <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 tracking-tight">নোটিফিকেশন সেন্টার</span>
                      <span className="text-[10px] text-zinc-500 dark:text-zinc-400 font-medium">রিয়েলটাইম অ্যালার্ট আপডেট</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {totalUnreadCount > 0 ? (
                      <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold tabular-nums bg-[#c2410c] text-white">
                        {toBengaliNum(totalUnreadCount)}
                      </span>
                    ) : (
                      <span className="text-[10px] font-medium text-zinc-400">০টি অপঠিত</span>
                    )}
                    <ChevronRight className="w-4 h-4 text-zinc-400" strokeWidth={1.5} />
                  </div>
                </button>

                {/* SEARCH BOX IN DRAWER */}
                <div className="relative">
                  <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
                  <input
                    type="text"
                    value={drawerSearchTerm}
                    onChange={(e) => setDrawerSearchTerm(e.target.value)}
                    placeholder="মেনু খুঁজুন..."
                    className="w-full pl-9 pr-8 py-2 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-medium text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#c2410c] transition-colors min-h-[38px]"
                  />
                  {drawerSearchTerm && (
                    <button
                      type="button"
                      onClick={() => setDrawerSearchTerm('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </button>
                  )}
                </div>

                {/* ACCORDION NAVIGATION GROUPS */}
                {renderNavGroupList(true)}

              </div>

              {/* Drawer Footer */}
              <div className="p-3 bg-white dark:bg-[#111113] border-t border-zinc-200 dark:border-zinc-800 shrink-0 space-y-2.5">
                <div className="flex items-center justify-between gap-2 px-1">
                  <span className="text-[11px] font-semibold cb-faint">থিম প্যালেট</span>
                  <CorbelPalettePicker palette={palette} onChange={setPalette} compact />
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full flex items-center justify-center gap-2 py-2.5 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-950/50 rounded-[10px] font-semibold text-xs border border-rose-200 dark:border-rose-900/60 transition-colors cursor-pointer min-h-[40px]"
                >
                  <LogOut className="w-4 h-4" strokeWidth={1.5} />
                  <span>লগআউট করুন</span>
                </button>
              </div>

            </div>
          </div>
        )}

        {/* DESKTOP PERSISTENT ACCORDION SIDEBAR (>= 1024px) */}
        <aside className="w-68 xl:w-72 bg-white dark:bg-[#111113] border-r border-zinc-200 dark:border-zinc-800 hidden lg:flex flex-col shrink-0 overflow-hidden">
          <div className="p-3.5 space-y-3 flex-1 overflow-y-auto" ref={navContainerRef}>

            {/* PINNED NOTIFICATIONS ROW AT THE VERY TOP OF SIDEBAR */}
            <button
              type="button"
              onClick={() => handleOpenNotificationPanel(false)}
              className="w-full flex items-center justify-between p-2.5 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c]/50 hover:bg-orange-50/40 dark:hover:bg-orange-950/20 transition-colors cursor-pointer min-h-[46px]"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-[8px] bg-[#c2410c] text-white flex items-center justify-center shrink-0">
                  <Bell className="w-4 h-4" strokeWidth={1.5} />
                </div>
                <div className="flex flex-col text-left min-w-0">
                  <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 tracking-tight">নোটিফিকেশন সেন্টার</span>
                  <span className="text-[10px] text-zinc-500 dark:text-zinc-400 font-medium">অ্যালার্ট নোটিশ সমূহ</span>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {totalUnreadCount > 0 ? (
                  <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold tabular-nums bg-[#c2410c] text-white">
                    {toBengaliNum(totalUnreadCount)}
                  </span>
                ) : (
                  <span className="text-[10px] font-medium text-zinc-400">০টি</span>
                )}
                <ChevronRight className="w-4 h-4 text-zinc-400" strokeWidth={1.5} />
              </div>
            </button>

            {/* SEARCH BOX IN SIDEBAR */}
            <div className="relative">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
              <input
                type="text"
                value={drawerSearchTerm}
                onChange={(e) => setDrawerSearchTerm(e.target.value)}
                placeholder="মেনু খুঁজুন..."
                className="w-full pl-9 pr-8 py-2 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-medium text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:bg-white dark:focus:bg-zinc-950 focus:border-[#c2410c] transition-colors min-h-[38px]"
              />
              {drawerSearchTerm && (
                <button
                  type="button"
                  onClick={() => setDrawerSearchTerm('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
              )}
            </div>

            {/* DESKTOP ACCORDION GROUPS */}
            {renderNavGroupList(false)}

          </div>
          <div className="p-3 border-t border-[var(--cb-line)] shrink-0 xl:hidden">
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="text-[11px] font-semibold cb-faint">প্যালেট</span>
              <CorbelPalettePicker palette={palette} onChange={setPalette} compact />
            </div>
          </div>
        </aside>

        {/* NOTIFICATION PANEL SHEET */}
        {isNotificationPanelOpen && (
          <div className="fixed inset-0 z-[70] flex justify-end">
            {/* Scrim Overlay */}
            <div
              onClick={() => setIsNotificationPanelOpen(false)}
              className="fixed inset-0 bg-zinc-950/50 transition-opacity duration-200"
              aria-hidden="true"
            />

            {/* Notification Panel Sheet */}
            <div className="relative w-full sm:w-96 md:w-[420px] bg-white dark:bg-[#111113] h-full z-10 flex flex-col border-l border-zinc-200 dark:border-zinc-800 overflow-hidden">

              {/* Panel Header */}
              <div className="p-3.5 bg-zinc-900 dark:bg-zinc-950 text-white border-b border-zinc-800 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  {openedFromDrawer ? (
                    <button
                      type="button"
                      onClick={() => {
                        setIsNotificationPanelOpen(false);
                        setIsDrawerOpen(true);
                      }}
                      className="p-1.5 rounded-[8px] bg-zinc-800 hover:bg-zinc-700 text-zinc-200 flex items-center gap-1 text-xs font-semibold transition-colors cursor-pointer mr-1"
                    >
                      <ArrowLeft className="w-4 h-4" strokeWidth={1.5} />
                      <span>মেনু</span>
                    </button>
                  ) : (
                    <div className="w-8 h-8 rounded-[8px] bg-[#c2410c] text-white flex items-center justify-center shrink-0">
                      <Bell className="w-4 h-4" strokeWidth={1.5} />
                    </div>
                  )}

                  <div className="flex flex-col min-w-0 leading-tight">
                    <h3 className="font-bold text-xs sm:text-sm text-white tracking-tight truncate">
                      নোটিফিকেশন সেন্টার
                    </h3>
                    <span className="text-[10px] text-zinc-400 tabular-nums">
                      {totalUnreadCount > 0 ? `${toBengaliNum(totalUnreadCount)}টি অপঠিত নোটিফিকেশন` : 'সকল নোটিফিকেশন পঠিত'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleMarkAllAsRead}
                    className="text-[11px] font-semibold text-orange-400 hover:text-orange-300 cursor-pointer bg-zinc-800 px-2.5 py-1.5 rounded-[8px] border border-zinc-700"
                  >
                    সব পঠিত করুন
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsNotificationPanelOpen(false)}
                    className="p-1.5 rounded-[8px] text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer min-h-[36px] min-w-[36px] flex items-center justify-center"
                  >
                    <X className="w-5 h-5" strokeWidth={1.5} />
                  </button>
                </div>
              </div>

              {/* Real Admin Web Push Status & One-Tap Opt-in / Repair Bar */}
              <div className="px-3.5 py-2.5 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 shrink-0">
                {adminPushFeedback ? (
                  <p className="text-[11px] font-semibold text-[#104b98] dark:text-blue-400 flex items-center gap-1.5">
                    <Info className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                    <span>{adminPushFeedback}</span>
                  </p>
                ) : !adminPushSupported ? (
                  <p className="text-[11px] text-zinc-600 dark:text-zinc-400 flex items-center gap-1.5">
                    <Info className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                    <span>এই ব্রাউজারে ব্যাকগ্রাউন্ড পুশ সমর্থিত নয়; ইন-অ্যাপ অ্যালার্ট চালু আছে।</span>
                  </p>
                ) : adminPushPermission === 'denied' ? (
                  <p className="text-[11px] text-rose-600 dark:text-rose-400 flex items-center gap-1.5 font-medium">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                    <span>ব্রাউজারে পুশ ব্লক করা আছে — অ্যাড্রেস বার থেকে Allow করুন।</span>
                  </p>
                ) : adminPushPermission === 'default' ? (
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-zinc-700 dark:text-zinc-300 font-medium leading-snug">
                      ট্যাব বন্ধ থাকলেও অর্ডার ও সাপোর্ট অ্যালার্ট পেতে পুশ চালু করুন।
                    </span>
                    <button
                      type="button"
                      disabled={subscribingAdminPush}
                      onClick={() => void handleEnableAdminPush()}
                      className="px-2.5 py-1 rounded-[8px] bg-[#104b98] hover:bg-[#0d3d7d] text-white font-semibold shrink-0 cursor-pointer disabled:opacity-60"
                    >
                      {subscribingAdminPush ? 'চালু হচ্ছে...' : 'পুশ চালু করুন'}
                    </button>
                  </div>
                ) : hasAdminPushSubscription === true ? (
                  <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                    <BellRing className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                    <span>লাইভ ও ব্যাকগ্রাউন্ড অ্যাডমিন পুশ চালু আছে</span>
                  </p>
                ) : hasAdminPushSubscription === false ? (
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-amber-700 dark:text-amber-400 font-medium leading-snug">
                      ফোনে অ্যাডমিন পুশ চালু করা যায়নি — আবার চেষ্টা করুন
                    </span>
                    <button
                      type="button"
                      disabled={subscribingAdminPush}
                      onClick={() => void handleEnableAdminPush()}
                      className="px-2.5 py-1 rounded-[8px] bg-[#104b98] hover:bg-[#0d3d7d] text-white font-semibold shrink-0 cursor-pointer disabled:opacity-60"
                    >
                      {subscribingAdminPush ? 'চালু হচ্ছে...' : 'আবার চেষ্টা করুন'}
                    </button>
                  </div>
                ) : (
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
                    <Info className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                    <span>পুশ অবস্থা যাচাই করা হচ্ছে…</span>
                  </p>
                )}
              </div>

              {/* Tag Filter Chips */}
              <div className="p-2.5 bg-zinc-50 dark:bg-zinc-900/60 border-b border-zinc-200 dark:border-zinc-800 flex items-center gap-1.5 overflow-x-auto text-[11px] font-semibold shrink-0">
                {[
                  { tag: 'ALL', label: 'সব' },
                  { tag: 'ORDER', label: 'অর্ডার' },
                  { tag: 'PAYOUT', label: 'উইথড্রয়াল' },
                  { tag: 'MESSAGE', label: 'সাপোর্ট' },
                  { tag: 'USER', label: 'ইউজার' },
                  { tag: 'PRODUCT', label: 'প্রোডাক্ট' },
                  { tag: 'WALLET', label: 'ওয়ালেট' },
                  { tag: 'SERVICE', label: 'সার্ভিস' },
                  { tag: 'SECURITY', label: 'সিকিউরিটি' }
                ].map(chip => (
                  <button
                    key={chip.tag}
                    type="button"
                    onClick={() => setActiveTagFilter(chip.tag)}
                    className={`px-2.5 py-1 rounded-[8px] transition-colors cursor-pointer whitespace-nowrap min-h-[32px] ${
                      activeTagFilter === chip.tag
                        ? 'bg-[#c2410c] text-white font-semibold'
                        : 'bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800'
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>

              {/* Scrollable Notification List Grouped by Date */}
              <div className="flex-1 overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-800/80 bg-[#fafaf9] dark:bg-[#09090b]">
                {filteredNotifications.length === 0 ? (
                  <div className="p-12 text-center text-zinc-400 text-xs flex flex-col items-center justify-center">
                    <Bell className="w-10 h-10 text-zinc-300 dark:text-zinc-700 mb-2" strokeWidth={1.5} />
                    <p className="font-semibold text-zinc-600 dark:text-zinc-300">কোনো নোটিফিকেশন পাওয়া যায়নি</p>
                    <p className="text-[11px] text-zinc-400 dark:text-zinc-500 mt-1">নতুন কোনো ঘটনা ঘটলে এখানে আপডেট দেখতে পাবেন</p>
                  </div>
                ) : (
                  <>
                    {/* Today Section */}
                    {groupedNotifications.today.length > 0 && (
                      <div>
                        <div className="px-4 py-2 bg-zinc-100 dark:bg-zinc-900 border-y border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold uppercase text-zinc-600 dark:text-zinc-400 tracking-wider flex items-center gap-1.5 tabular-nums">
                          <Clock className="w-3.5 h-3.5 text-[#c2410c]" strokeWidth={1.5} />
                          <span>আজ ({toBengaliNum(groupedNotifications.today.length)})</span>
                        </div>
                        {groupedNotifications.today.map(notif => renderNotificationRow(notif, handleNotificationClick))}
                      </div>
                    )}

                    {/* Yesterday Section */}
                    {groupedNotifications.yesterday.length > 0 && (
                      <div>
                        <div className="px-4 py-2 bg-zinc-100 dark:bg-zinc-900 border-y border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold uppercase text-zinc-600 dark:text-zinc-400 tracking-wider flex items-center gap-1.5 tabular-nums">
                          <Clock className="w-3.5 h-3.5 text-amber-600" strokeWidth={1.5} />
                          <span>গতকাল ({toBengaliNum(groupedNotifications.yesterday.length)})</span>
                        </div>
                        {groupedNotifications.yesterday.map(notif => renderNotificationRow(notif, handleNotificationClick))}
                      </div>
                    )}

                    {/* Earlier Section */}
                    {groupedNotifications.earlier.length > 0 && (
                      <div>
                        <div className="px-4 py-2 bg-zinc-100 dark:bg-zinc-900 border-y border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold uppercase text-zinc-600 dark:text-zinc-400 tracking-wider flex items-center gap-1.5 tabular-nums">
                          <Clock className="w-3.5 h-3.5 text-zinc-500" strokeWidth={1.5} />
                          <span>পূর্ববর্তী ({toBengaliNum(groupedNotifications.earlier.length)})</span>
                        </div>
                        {groupedNotifications.earlier.map(notif => renderNotificationRow(notif, handleNotificationClick))}
                      </div>
                    )}

                    {/* Load More Button */}
                    {hasMore && (
                      <div className="p-4 text-center bg-white dark:bg-[#111113] border-t border-zinc-200 dark:border-zinc-800">
                        <button
                          type="button"
                          onClick={() => {
                            const next = page + 1;
                            setPage(next);
                            fetchNotifications(true, next);
                          }}
                          className="w-full py-2 px-4 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-[#c2410c] dark:text-orange-400 font-semibold text-xs rounded-[10px] border border-zinc-200 dark:border-zinc-800 transition-colors cursor-pointer min-h-[38px]"
                        >
                          আরও পুরোনো নোটিফিকেশন লোড করুন...
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>

            </div>
          </div>
        )}

        {/* MAIN VIEWPORT */}
        <main className="bexo-admin-main flex-1 min-w-0 bg-[#fafaf9] dark:bg-[#09090b] p-3.5 sm:p-5 md:p-6" data-screen={location.pathname}>
          <div className="w-full max-w-7xl mx-auto space-y-6">
            <Suspense
              fallback={
                <div className="min-h-[50vh] flex flex-col items-center justify-center gap-3 text-zinc-500 dark:text-zinc-400">
                  <div className="w-7 h-7 border-2 border-[#c2410c] border-t-transparent rounded-full animate-spin" />
                  <span className="text-xs font-medium">অ্যাডমিন পেজ লোড হচ্ছে...</span>
                </div>
              }
            >
              <Outlet />
            </Suspense>
          </div>
        </main>

        <AdminAiChat
          isOpen={isAiChatOpen}
          onClose={() => setIsAiChatOpen(false)}
          currentPath={location.pathname}
        />

        {/* Floating Quick AI Button on Mobile (visible on mobile only, when chat panel is closed) */}
        {!isAiChatOpen && (
          <button
            type="button"
            onClick={() => setIsAiChatOpen(true)}
            className="sm:hidden fixed bottom-6 right-5 z-40 flex items-center gap-2 px-4 py-3 rounded-full bg-gradient-to-r from-[#c2410c] to-[#ea580c] text-white shadow-xl hover:shadow-2xl active:scale-95 transition-all border-2 border-white dark:border-zinc-900 cursor-pointer"
            aria-label="Open AI assistant"
          >
            <Bot className="w-5 h-5 animate-pulse" />
            <span className="text-xs font-bold tracking-tight">AI Assistant</span>
          </button>
        )}
      </div>
    </div>
  );
}

// Single Notification Row Renderer Helper
function renderNotificationRow(
  notif: AdminNotificationItem,
  onClickHandler: (n: AdminNotificationItem) => void
) {
  const tagMeta = getTagMeta(notif.tag);
  const IconComponent = tagMeta.icon;

  return (
    <div
      key={notif.id}
      onClick={() => onClickHandler(notif)}
      className={`p-3.5 hover:bg-zinc-50 dark:hover:bg-zinc-900/60 transition-colors cursor-pointer flex items-start gap-3 border-b border-zinc-100 dark:border-zinc-800/80 ${
        !notif.is_read ? 'bg-orange-50/50 dark:bg-orange-950/20' : 'bg-white dark:bg-[#111113]'
      }`}
    >
      <div className={`w-8 h-8 rounded-[8px] border ${tagMeta.badgeColor} flex items-center justify-center shrink-0 mt-0.5`}>
        <IconComponent className="w-4 h-4" strokeWidth={1.5} />
      </div>

      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300">
            {tagMeta.bnLabel} ({notif.tag})
          </span>
          {!notif.is_read && (
            <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-[#c2410c] text-white">
              নতুন
            </span>
          )}
        </div>

        <p className="font-semibold text-xs text-zinc-900 dark:text-zinc-100 mt-1.5 leading-snug">{notif.title}</p>
        {notif.body && (
          <p className="text-[11px] text-zinc-600 dark:text-zinc-400 mt-0.5 line-clamp-2 leading-relaxed">{notif.body}</p>
        )}

        <div className="flex items-center justify-between mt-2 pt-1.5 border-t border-zinc-100 dark:border-zinc-800/70">
          <span className="text-[10px] text-zinc-400 dark:text-zinc-500 font-medium tabular-nums">
            {new Date(notif.created_at).toLocaleDateString([], { month: 'short', day: 'numeric' })} at {new Date(notif.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </span>
          <span className="text-[10px] font-semibold text-[#c2410c] dark:text-orange-400 flex items-center gap-1">
            বিস্তারিত দেখুন <ExternalLink className="w-3 h-3" strokeWidth={1.5} />
          </span>
        </div>
      </div>
    </div>
  );
}

export default function AdminLayout() {
  return (
    <AdminPreferencesProvider>
      <AdminLayoutInner />
    </AdminPreferencesProvider>
  );
}
