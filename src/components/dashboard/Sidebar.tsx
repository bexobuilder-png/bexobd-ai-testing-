import React, { useState, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { 
  Home, 
  User, 
  Package, 
  PackageX,
  Heart, 
  ClipboardList, 
  Truck, 
  ShoppingCart, 
  BarChart3, 
  CreditCard, 
  Landmark, 
  Coins, 
  History, 
  ArrowUpRight, 
  Headphones, 
  Settings as SettingsIcon, 
  LogOut, 
  X, 
  ChevronRight, 
  PackagePlus, 
  Wallet, 
  Phone,
  Globe
} from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../contexts/AuthContext';
import { toBengaliNumber } from '../../data/categoryCatalog';
import { fetchUserFavoriteIds, getInitialFavoriteState } from '../../lib/favoriteProductsService';
import { walletLedgerService } from '../../lib/walletLedgerService';
import { getSiteSocialSettings, DEFAULT_SITE_SETTINGS } from '../../lib/siteSettingsService';
import { QUERY_KEYS } from '../../lib/queryClient';
import { sanitizeExternalUrl } from '../../lib/urlSafety';
import ThemeToggle from '../ThemeToggle';

interface SidebarProps {
  open: boolean;
  setOpen: (open: boolean) => void;
  collapsed?: boolean;
}

export default function Sidebar({ open, setOpen, collapsed = false }: SidebarProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, profile, signOut } = useAuth();
  const activeUserId = user?.id || profile?.id || '';

  const [cartCount, setCartCount] = useState(0);
  const [showBalance, setShowBalance] = useState(false);
  const showBalanceRef = React.useRef(false);
  const [showLogoutModal, setShowLogoutModal] = useState(false);

  // Expandable submenu state for টাকা উত্তোলন
  const isCurrentlyOnWithdraw = location.pathname.startsWith('/dashboard/withdraw');
  const [isWithdrawOpen, setIsWithdrawOpen] = useState(isCurrentlyOnWithdraw);

  // Shared cached queries across route transitions & header/dashboard siblings
  const { data: siteSettings = DEFAULT_SITE_SETTINGS } = useQuery({
    queryKey: QUERY_KEYS.siteSocialSettings,
    queryFn: getSiteSocialSettings,
    placeholderData: DEFAULT_SITE_SETTINGS,
  });

  const { data: favoriteIds = [] } = useQuery({
    queryKey: QUERY_KEYS.favoriteIds(activeUserId || 'guest'),
    queryFn: () => fetchUserFavoriteIds(activeUserId),
    enabled: Boolean(activeUserId),
    placeholderData: () => getInitialFavoriteState(activeUserId).favoriteIds,
  });
  const favCount = activeUserId ? favoriteIds.length : 0;

  const balanceQueryKey = QUERY_KEYS.walletBalance(activeUserId || 'guest');
  const {
    data: walletBalance = 0,
    isLoading: isSidebarBalanceLoading,
    isFetched: isSidebarBalanceFetched,
    refetch: refetchSidebarBalance,
  } = useQuery({
    queryKey: balanceQueryKey,
    queryFn: () => walletLedgerService.getUserBalance(activeUserId),
    enabled: Boolean(activeUserId),
  });

  // Update withdraw accordion if location changes
  useEffect(() => {
    if (location.pathname.startsWith('/dashboard/withdraw')) {
      setIsWithdrawOpen(true);
    }
  }, [location.pathname]);

  // Keep live wallet balance in sync after user reveals it
  useEffect(() => {
    showBalanceRef.current = false;
    setShowBalance(false);

    const handleSync = () => {
      if (!activeUserId) return;
      void refetchSidebarBalance();
    };
    window.addEventListener('bexo_wallet_updated', handleSync);
    window.addEventListener('bexo_add_balance_updated', handleSync);
    window.addEventListener('bexo_orders_updated', handleSync);

    return () => {
      window.removeEventListener('bexo_wallet_updated', handleSync);
      window.removeEventListener('bexo_add_balance_updated', handleSync);
      window.removeEventListener('bexo_orders_updated', handleSync);
    };
  }, [activeUserId, refetchSidebarBalance]);

  // Listen for live site settings updates
  useEffect(() => {
    const handleSettingsUpdate = () => {
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.siteSocialSettings });
    };
    window.addEventListener('bexo_site_settings_updated', handleSettingsUpdate);
    return () => {
      window.removeEventListener('bexo_site_settings_updated', handleSettingsUpdate);
    };
  }, [queryClient]);

  // Cart count
  useEffect(() => {
    const updateCount = () => {
      try {
        const stored = localStorage.getItem('dropship_user_cart');
        if (stored) {
          const items = JSON.parse(stored);
          if (Array.isArray(items)) {
            setCartCount(items.reduce((sum: number, it: any) => sum + (it.quantity || 1), 0));
            return;
          }
        }
        setCartCount(0);
      } catch (e) {
        setCartCount(0);
      }
    };

    updateCount();
    window.addEventListener('storage', updateCount);
    window.addEventListener('bexo_cart_updated', updateCount);
    return () => {
      window.removeEventListener('storage', updateCount);
      window.removeEventListener('bexo_cart_updated', updateCount);
    };
  }, []);

  // Favorites sync listener
  useEffect(() => {
    const handleFavSync = (e: Event) => {
      if (!activeUserId) return;
      const customEvent = e as CustomEvent;
      if (customEvent.detail?.favoriteIds && Array.isArray(customEvent.detail.favoriteIds)) {
        queryClient.setQueryData(QUERY_KEYS.favoriteIds(activeUserId), customEvent.detail.favoriteIds);
      } else {
        void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.favoriteIds(activeUserId) });
      }
    };

    const handleProductsUpdated = () => {
      if (!activeUserId) return;
      void fetchUserFavoriteIds(activeUserId, true);
    };

    window.addEventListener('bexo_favorites_updated', handleFavSync);
    window.addEventListener('bexo_products_updated', handleProductsUpdated);
    return () => {
      window.removeEventListener('bexo_favorites_updated', handleFavSync);
      window.removeEventListener('bexo_products_updated', handleProductsUpdated);
    };
  }, [activeUserId, queryClient]);

  // Accessibility: Close drawer on Escape key and lock background scroll on mobile
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && open) {
        setOpen(false);
      }
    };

    if (open && typeof window !== 'undefined' && window.innerWidth < 1024) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = '';
    };
  }, [open, setOpen]);

  const handleLogout = async () => {
    try {
      setShowLogoutModal(false);
      setOpen(false);
      await signOut();
    } catch (e) {
      console.error('Logout error:', e);
    }
    navigate('/login', { replace: true });
  };

  const handleNavClick = (href: string) => {
    setOpen(false);
    window.dispatchEvent(
      new CustomEvent('bexo_sidebar_nav', {
        detail: { href }
      })
    );
  };

  // User display name & avatar
  const userName = (
    profile?.personal_name ||
    profile?.business_name ||
    user?.email?.split('@')[0] ||
    'রিসেলার'
  ).trim();
  const avatarSource = profile?.avatar_url || '/assets/aistudio/bexo_reference_avatar.png';

  // Helper to determine active state precisely
  const isItemActive = (href: string) => {
    const [path, query] = href.split('?');
    if (path === '/dashboard/orders' && query === 'filter=active') {
      return (
        location.pathname === '/dashboard/orders' &&
        (location.search.includes('filter=active') ||
          location.search.includes('tab=active') ||
          location.search.includes('status=active'))
      );
    }
    if (query) {
      return location.pathname === path && location.search.includes(query);
    }
    // When no query is specified, only active if location.search is empty or not matching specific filters
    if (path === '/dashboard/products') {
      return location.pathname === '/dashboard/products' && (!location.search || location.search === '?filter=all');
    }
    if (path === '/dashboard/orders') {
      return (
        location.pathname === '/dashboard/orders' &&
        !location.search.includes('filter=active') &&
        !location.search.includes('tab=active') &&
        !location.search.includes('status=active')
      );
    }
    if (path === '/dashboard/settings' || path === '/dashboard/settings/profile') {
      return location.pathname.startsWith('/dashboard/settings') || location.pathname.startsWith('/profile');
    }
    return location.pathname === path && !location.search;
  };

  /**
   * The 14 Required Menu Items in Strict Sequence:
   * 1. 🏠 হোম
   * 2. 👤 প্রোফাইল
   * 3. 🆕 নতুন পোস্ট
   * 4. 📦 সকল প্রোডাক্ট
   * 5. ❤️ ফেভারিট প্রোডাক্ট
   * 6. 📦 স্টক আউট প্রোডাক্ট
   * 7. 📋 অর্ডার লিস্ট
   * 8. 🚚 অ্যাক্টিভ অর্ডার
   * 9. 🛒 কার্ট লিস্ট
   * 10. 📊 সেলস & প্রফিট
   * 11. 💳 ব্যালেন্স স্টেটমেন্ট
   * 12. 🏦 অ্যাড একাউন্ট
   * 13. 💰 টাকা উত্তোলন (Expandable Submenu)
   * 14. 🎫 সাপোর্ট টিকিট
   */

  return (
    <>
      {/* ======================================================== */}
      {/* 1. MOBILE BACKDROP OVERLAY                                */}
      {/* ======================================================== */}
      <div 
        className={`
          fixed inset-0 bg-black/50 z-[70] lg:hidden
          transition-opacity duration-200 ease-in-out
          ${open ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'}
        `}
        onClick={() => setOpen(false)}
        aria-hidden="true"
      />

      {/* ======================================================== */}
      {/* 2. MAIN SIDEBAR / MOBILE NAVIGATION DRAWER                */}
      {/* ======================================================== */}
      <aside 
        className={`
          fixed lg:static inset-y-0 left-0 z-[75]
          w-[76vw] max-w-[280px] sm:max-w-[295px]
          ${collapsed ? 'lg:w-20' : 'lg:w-60'}
          bg-white dark:bg-[#111113]
          border-r border-zinc-200 dark:border-zinc-800
          shadow-xl lg:shadow-none
          transform transition-all duration-200 ease-in-out
          flex flex-col h-dvh lg:h-screen shrink-0
          ${open ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}
        `}
      >
        {/* ======================================================== */}
        {/* HEADER / PROFILE SECTION                                 */}
        {/* ======================================================== */}
        <div className="relative shrink-0 bg-[#fafaf9] dark:bg-zinc-900/60 px-3.5 py-3 sm:px-4 sm:py-3.5 border-b border-zinc-200 dark:border-zinc-800">
          {/* Top Row: BexoBd Logo + Close Button (X) */}
          <div className="flex items-center justify-between">
            <Link 
              to="/dashboard" 
              onClick={() => setOpen(false)} 
              className={`flex flex-col select-none group ${collapsed ? 'lg:hidden' : ''}`}
            >
              <div className="flex items-center gap-2">
                <img 
                  src="/assets/aistudio/bexo_logo_exact.png" 
                  onError={(e) => { (e.currentTarget as HTMLImageElement).src = '/logo.png'; }}
                  alt="BexoBD Logo" 
                  className="w-7 h-7 rounded-lg object-contain" 
                />
                <div className="flex items-baseline leading-none">
                  <span className="font-bold italic text-[18px] sm:text-[20px] text-[#e51b23] tracking-tight">
                    Bexo
                  </span>
                  <span className="font-bold text-[18px] sm:text-[20px] text-[#104b98] dark:text-blue-400 tracking-tight">
                    BD
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1 mt-0.5">
                <span className="h-[1.5px] w-3 bg-[#e51b23] shrink-0" />
                <span className="text-[7.5px] sm:text-[8px] font-semibold text-zinc-600 dark:text-zinc-400 tracking-tight leading-none whitespace-nowrap">
                  Dropshipping &amp; Reselling
                </span>
                <span className="h-[1.5px] w-3 bg-[#104b98] shrink-0" />
              </div>
            </Link>

            {/* Desktop Collapsed Mini Logo */}
            {collapsed && (
              <div className="hidden lg:flex w-9 h-9 bg-[#c2410c] rounded-[10px] items-center justify-center font-bold text-white text-base mx-auto">
                B
              </div>
            )}

            {/* Mobile Close Button (X) */}
            <button 
              type="button"
              onClick={() => setOpen(false)}
              className="lg:hidden w-8 h-8 rounded-[10px] bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 flex items-center justify-center transition-colors cursor-pointer shrink-0"
              aria-label="Close Navigation Drawer"
            >
              <X className="w-4 h-4" strokeWidth={1.5} />
            </button>
          </div>

          {/* User Profile Summary */}
          <div className={`flex items-center gap-2.5 mt-3 ${collapsed ? 'lg:hidden' : ''}`}>
            <div className="relative shrink-0">
              <div className="w-11 h-11 rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 overflow-hidden flex items-center justify-center">
                <img 
                  src={avatarSource} 
                  alt={userName}
                  className="w-full h-full object-cover rounded-full"
                  onError={(e) => {
                    (e.target as HTMLImageElement).src = '/assets/aistudio/bexo_reference_avatar.png';
                  }}
                />
              </div>
            </div>

            <div className="flex-1 min-w-0">
              <h2 className="text-[13.5px] sm:text-[14px] font-semibold text-zinc-900 dark:text-white truncate leading-tight">
                {userName}
              </h2>
              <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 mt-0.5">
                ভেরিফায়েড রিসেলার
              </p>

              {/* Balance Reveal Button */}
              <div className="mt-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const next = !showBalance;
                    setShowBalance(next);
                    showBalanceRef.current = next;
                    if (next && activeUserId && queryClient.getQueryState(QUERY_KEYS.walletBalance(activeUserId))?.isInvalidated) {
                      void refetchSidebarBalance();
                    }
                  }}
                  className="inline-flex items-center justify-between gap-1.5 px-2.5 py-1 bg-white dark:bg-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-700 border border-zinc-200 dark:border-zinc-700 rounded-[8px] transition-colors text-[11px] font-semibold text-zinc-800 dark:text-zinc-100 cursor-pointer max-w-full"
                  title="ব্যালেন্স দেখতে ক্লিক করুন"
                >
                  <div className="flex items-center gap-1.5 text-[#c2410c] dark:text-orange-400 shrink-0">
                    <Wallet className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span className="whitespace-nowrap tabular-nums">
                      {showBalance
                        ? isSidebarBalanceLoading && !isSidebarBalanceFetched && walletBalance === 0
                          ? 'লোড হচ্ছে...'
                          : `৳ ${toBengaliNumber(walletBalance.toFixed(2))}`
                        : 'ব্যালেন্স দেখুন'}
                    </span>
                  </div>
                  <ChevronRight className="w-3 h-3 text-zinc-400 shrink-0" strokeWidth={1.5} />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* ======================================================== */}
        {/* MAIN NAVIGATION MENU LIST                                 */}
        {/* ======================================================== */}
        <div className="flex-1 overflow-y-auto custom-scrollbar divide-y divide-zinc-100 dark:divide-zinc-800/80 bg-white dark:bg-[#111113]">
          {/* 1. হোম */}
          <NavItem
            label="হোম"
            href="/dashboard"
            isActive={isItemActive('/dashboard')}
            onClick={() => handleNavClick('/dashboard')}
            collapsed={collapsed}
            icon={
              <Home className={`w-[18px] h-[18px] ${isItemActive('/dashboard') ? 'text-[#c2410c]' : 'text-zinc-500 dark:text-zinc-400'}`} strokeWidth={1.5} />
            }
          />

          {/* 2. প্রোফাইল */}
          <NavItem
            label="প্রোফাইল"
            href="/dashboard/settings/profile"
            isActive={isItemActive('/dashboard/settings/profile')}
            onClick={() => handleNavClick('/dashboard/settings/profile')}
            collapsed={collapsed}
            icon={
              <User className={`w-[18px] h-[18px] ${isItemActive('/dashboard/settings/profile') ? 'text-[#c2410c]' : 'text-zinc-500 dark:text-zinc-400'}`} strokeWidth={1.5} />
            }
          />

          {/* 3. নতুন পোস্ট */}
          <NavItem
            label="নতুন পোস্ট"
            href="/dashboard/products?filter=new"
            isActive={isItemActive('/dashboard/products?filter=new')}
            onClick={() => handleNavClick('/dashboard/products?filter=new')}
            collapsed={collapsed}
            icon={
              <PackagePlus className={`w-[18px] h-[18px] ${isItemActive('/dashboard/products?filter=new') ? 'text-[#c2410c]' : 'text-zinc-500 dark:text-zinc-400'}`} strokeWidth={1.5} />
            }
          />

          {/* 4. সকল প্রোডাক্ট */}
          <NavItem
            label="সকল প্রোডাক্ট"
            href="/dashboard/products"
            isActive={isItemActive('/dashboard/products')}
            onClick={() => handleNavClick('/dashboard/products')}
            collapsed={collapsed}
            icon={
              <Package className={`w-[18px] h-[18px] ${isItemActive('/dashboard/products') ? 'text-[#c2410c]' : 'text-zinc-500 dark:text-zinc-400'}`} strokeWidth={1.5} />
            }
          />

          {/* 5. ফেভারিট প্রোডাক্ট */}
          <NavItem
            label={favCount > 0 ? `ফেভারিট প্রোডাক্ট (${toBengaliNumber(favCount)})` : 'ফেভারিট প্রোডাক্ট'}
            href="/dashboard/products?filter=favorites"
            isActive={isItemActive('/dashboard/products?filter=favorites')}
            onClick={() => handleNavClick('/dashboard/products?filter=favorites')}
            collapsed={collapsed}
            badgeCount={favCount > 0 ? toBengaliNumber(favCount) : undefined}
            icon={
              <Heart className={`w-[18px] h-[18px] ${isItemActive('/dashboard/products?filter=favorites') ? 'text-[#c2410c]' : 'text-zinc-500 dark:text-zinc-400'}`} strokeWidth={1.5} />
            }
          />

          {/* 6. স্টক আউট প্রোডাক্ট */}
          <NavItem
            label="স্টক আউট প্রোডাক্ট"
            href="/dashboard/products?filter=stockout"
            isActive={isItemActive('/dashboard/products?filter=stockout')}
            onClick={() => handleNavClick('/dashboard/products?filter=stockout')}
            collapsed={collapsed}
            icon={
              <PackageX className={`w-[18px] h-[18px] ${isItemActive('/dashboard/products?filter=stockout') ? 'text-[#c2410c]' : 'text-zinc-500 dark:text-zinc-400'}`} strokeWidth={1.5} />
            }
          />

          {/* 7. অর্ডার লিস্ট */}
          <NavItem
            label="অর্ডার লিস্ট"
            href="/dashboard/orders"
            isActive={isItemActive('/dashboard/orders')}
            onClick={() => handleNavClick('/dashboard/orders')}
            collapsed={collapsed}
            icon={
              <ClipboardList className={`w-[18px] h-[18px] ${isItemActive('/dashboard/orders') ? 'text-[#c2410c]' : 'text-zinc-500 dark:text-zinc-400'}`} strokeWidth={1.5} />
            }
          />

          {/* 8. অ্যাক্টিভ অর্ডার */}
          <NavItem
            label="অ্যাক্টিভ অর্ডার"
            href="/dashboard/orders?filter=active"
            isActive={isItemActive('/dashboard/orders?filter=active')}
            onClick={() => handleNavClick('/dashboard/orders?filter=active')}
            collapsed={collapsed}
            icon={
              <Truck className={`w-[18px] h-[18px] ${isItemActive('/dashboard/orders?filter=active') ? 'text-[#c2410c]' : 'text-zinc-500 dark:text-zinc-400'}`} strokeWidth={1.5} />
            }
          />

          {/* 9. কার্ট লিস্ট */}
          <NavItem
            label={`কার্ট লিস্ট ${cartCount > 0 ? `(${toBengaliNumber(cartCount)})` : ''}`}
            href="/dashboard/cart"
            isActive={isItemActive('/dashboard/cart')}
            onClick={() => handleNavClick('/dashboard/cart')}
            collapsed={collapsed}
            badgeCount={cartCount > 0 ? toBengaliNumber(cartCount) : undefined}
            badgeColor="bg-[#c2410c]"
            icon={
              <ShoppingCart className={`w-[18px] h-[18px] ${isItemActive('/dashboard/cart') ? 'text-[#c2410c]' : 'text-zinc-500 dark:text-zinc-400'}`} strokeWidth={1.5} />
            }
          />

          {/* 10. সেলস & প্রফিট */}
          <NavItem
            label="সেলস & প্রফিট"
            href="/dashboard/reports/sales"
            isActive={location.pathname === '/dashboard/reports/sales' || location.pathname === '/dashboard/sales'}
            onClick={() => handleNavClick('/dashboard/reports/sales')}
            collapsed={collapsed}
            icon={
              <BarChart3 className={`w-[18px] h-[18px] ${location.pathname === '/dashboard/reports/sales' || location.pathname === '/dashboard/sales' ? 'text-[#c2410c]' : 'text-zinc-500 dark:text-zinc-400'}`} strokeWidth={1.5} />
            }
          />

          {/* 11. ব্যালেন্স স্টেটমেন্ট */}
          <NavItem
            label="ব্যালেন্স স্টেটমেন্ট"
            href="/dashboard/reports/balance"
            isActive={location.pathname === '/dashboard/reports/balance' || location.pathname === '/dashboard/balance-statement'}
            onClick={() => handleNavClick('/dashboard/reports/balance')}
            collapsed={collapsed}
            icon={
              <CreditCard className={`w-[18px] h-[18px] ${location.pathname === '/dashboard/reports/balance' || location.pathname === '/dashboard/balance-statement' ? 'text-[#c2410c]' : 'text-zinc-500 dark:text-zinc-400'}`} strokeWidth={1.5} />
            }
          />

          {/* 12. অ্যাড একাউন্ট */}
          <NavItem
            label="অ্যাড একাউন্ট"
            href="/dashboard/ad-account"
            isActive={isItemActive('/dashboard/ad-account')}
            onClick={() => handleNavClick('/dashboard/ad-account')}
            collapsed={collapsed}
            icon={
              <Landmark className={`w-[18px] h-[18px] ${isItemActive('/dashboard/ad-account') ? 'text-[#c2410c]' : 'text-zinc-500 dark:text-zinc-400'}`} strokeWidth={1.5} />
            }
          />

          {/* 13. টাকা উত্তোলন */}
          <div>
            <button
              type="button"
              onClick={() => setIsWithdrawOpen(prev => !prev)}
              className={`
                w-full flex items-center justify-between px-3.5 py-2.5 sm:py-3 lg:py-2.5 text-left text-[13.5px] lg:text-[13px] font-medium transition-colors group cursor-pointer
                ${isCurrentlyOnWithdraw 
                  ? 'bg-orange-50/70 dark:bg-orange-950/25 text-[#c2410c] dark:text-orange-400 font-semibold' 
                  : 'text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800/50'}
              `}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="shrink-0">
                  <Coins className={`w-[18px] h-[18px] ${isCurrentlyOnWithdraw ? 'text-[#c2410c]' : 'text-zinc-500 dark:text-zinc-400'}`} strokeWidth={1.5} />
                </span>
                <span className={`truncate ${collapsed ? 'lg:hidden' : ''}`}>
                  টাকা উত্তোলন
                </span>
              </div>
              <ChevronRight 
                className={`
                  w-3.5 h-3.5 text-zinc-400 group-hover:text-zinc-600 transition-transform duration-200 shrink-0
                  ${isWithdrawOpen ? 'rotate-90' : ''}
                  ${collapsed ? 'lg:hidden' : ''}
                `} 
                strokeWidth={1.5}
              />
            </button>

            {isWithdrawOpen && !collapsed && (
              <div className="bg-[#fafaf9] dark:bg-zinc-900/40 pl-9 pr-3 py-1 space-y-0.5 border-l border-zinc-200 dark:border-zinc-700 ml-4">
                <Link
                  to="/dashboard/withdraw"
                  onClick={() => handleNavClick('/dashboard/withdraw')}
                  className={`
                    flex items-center justify-between px-3 py-2 rounded-[8px] text-xs sm:text-[13px] font-medium transition-colors
                    ${location.pathname === '/dashboard/withdraw' && location.hash !== '#history'
                      ? 'text-[#c2410c] dark:text-orange-400 font-semibold bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700'
                      : 'text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 hover:bg-white dark:hover:bg-zinc-800/40'}
                  `}
                >
                  <div className="flex items-center gap-2">
                    <ArrowUpRight className="w-3.5 h-3.5 text-[#c2410c] shrink-0" strokeWidth={1.5} />
                    <span>উত্তোলন করুন</span>
                  </div>
                  <ChevronRight className="w-3 h-3 text-zinc-300" strokeWidth={1.5} />
                </Link>

                <Link
                  to="/dashboard/withdraw#history"
                  onClick={() => handleNavClick('/dashboard/withdraw#history')}
                  className={`
                    flex items-center justify-between px-3 py-2 rounded-[8px] text-xs sm:text-[13px] font-medium transition-colors
                    ${location.pathname === '/dashboard/withdraw' && location.hash === '#history'
                      ? 'text-[#c2410c] dark:text-orange-400 font-semibold bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700'
                      : 'text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 hover:bg-white dark:hover:bg-zinc-800/40'}
                  `}
                >
                  <div className="flex items-center gap-2">
                    <History className="w-3.5 h-3.5 text-[#c2410c] shrink-0" strokeWidth={1.5} />
                    <span>উত্তোলনের হিস্টরি</span>
                  </div>
                  <ChevronRight className="w-3 h-3 text-zinc-300" strokeWidth={1.5} />
                </Link>
              </div>
            )}
          </div>

          {/* 14. সাপোর্ট টিকিট */}
          <NavItem
            label="সাপোর্ট টিকিট"
            href="/dashboard/support/tickets"
            isActive={isItemActive('/dashboard/support/tickets')}
            onClick={() => handleNavClick('/dashboard/support/tickets')}
            collapsed={collapsed}
            icon={
              <Headphones className={`w-[18px] h-[18px] ${isItemActive('/dashboard/support/tickets') ? 'text-[#c2410c]' : 'text-zinc-500 dark:text-zinc-400'}`} strokeWidth={1.5} />
            }
          />

          <NavItem
            label="সেটিংস"
            href="/dashboard/settings"
            isActive={location.pathname === '/dashboard/settings'}
            onClick={() => handleNavClick('/dashboard/settings')}
            collapsed={collapsed}
            icon={
              <SettingsIcon className={`w-[18px] h-[18px] ${location.pathname === '/dashboard/settings' ? 'text-[#c2410c]' : 'text-zinc-500 dark:text-zinc-400'}`} strokeWidth={1.5} />
            }
          />

          <NavItem
            label="হোমপেজ / ভিজিট ওয়েবসাইট"
            href="/?public=1"
            isActive={false}
            onClick={() => handleNavClick('/?public=1')}
            collapsed={collapsed}
            icon={
              <Globe className="w-[18px] h-[18px] text-zinc-500 dark:text-zinc-400" strokeWidth={1.5} />
            }
          />

          <button
            type="button"
            onClick={() => setShowLogoutModal(true)}
            className="w-full flex items-center justify-between px-3.5 py-3 sm:py-3 lg:py-2.5 text-left text-[13.5px] lg:text-[13px] font-medium text-red-600 dark:text-red-400 hover:bg-red-50/70 dark:hover:bg-red-950/30 transition-colors group cursor-pointer"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="shrink-0">
                <LogOut className="w-[18px] h-[18px] text-red-500" strokeWidth={1.5} />
              </span>
              <span className={`truncate ${collapsed ? 'lg:hidden' : ''}`}>
                লগআউট
              </span>
            </div>
            <ChevronRight className={`w-3.5 h-3.5 text-red-300 group-hover:text-red-500 ${collapsed ? 'lg:hidden' : ''}`} strokeWidth={1.5} />
          </button>
        </div>

        {/* ======================================================== */}
        {/* BOTTOM DISPLAY MODE & CONTACT SECTION                    */}
        {/* ======================================================== */}
        <div className={`p-2.5 sm:p-3 shrink-0 bg-white dark:bg-[#111113] border-t border-zinc-200 dark:border-zinc-800 pb-[max(env(safe-area-inset-bottom,0px),8px)] space-y-2 ${collapsed ? 'lg:hidden' : ''}`}>
          <div className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-[10px] bg-[#fafaf9] dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
            <ThemeToggle variant="compact" showLabel />
          </div>
          {(() => {
            const phone = siteSettings.call_center_phone.trim();
            const fbUrl = sanitizeExternalUrl(siteSettings.facebook_url, '');
            const ytUrl = sanitizeExternalUrl(siteSettings.youtube_url, '');
            const tgUrl = sanitizeExternalUrl(siteSettings.telegram_group_url, '');
            const hasAnyChannel = Boolean(phone || fbUrl || ytUrl || tgUrl);

            return (
              <div className="bg-[#fafaf9] dark:bg-zinc-900 rounded-xl p-2.5 border border-zinc-200 dark:border-zinc-800">
                <div className="flex items-center justify-center gap-1.5 text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 mb-2">
                  <Headphones className="w-3.5 h-3.5 text-[#c2410c] shrink-0" strokeWidth={1.5} />
                  <span>আমাদের সাথে যোগাযোগ করুন</span>
                </div>

                {hasAnyChannel ? (
                  <div className="grid grid-flow-col auto-cols-fr gap-1.5 text-center">
                    {phone && (
                      <a
                        href={`tel:${phone.replace(/[^+\d-]/g, '')}`}
                        className="flex flex-col items-center gap-1 group py-1 rounded-[8px] hover:bg-white dark:hover:bg-zinc-800 transition-colors"
                        title={`কল করুন: ${phone}`}
                      >
                        <div className="w-8 h-8 rounded-[8px] bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                          <Phone className="w-4 h-4" strokeWidth={1.5} />
                        </div>
                        <span className="text-[10px] font-medium text-zinc-700 dark:text-zinc-300">কল</span>
                      </a>
                    )}

                    {fbUrl && (
                      <a
                        href={fbUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex flex-col items-center gap-1 group py-1 rounded-[8px] hover:bg-white dark:hover:bg-zinc-800 transition-colors"
                        title="ফেসবুক পেজ"
                      >
                        <div className="w-8 h-8 rounded-[8px] bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-[#1877f2] flex items-center justify-center">
                          <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                            <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
                          </svg>
                        </div>
                        <span className="text-[10px] font-medium text-zinc-700 dark:text-zinc-300">ফেসবুক</span>
                      </a>
                    )}

                    {ytUrl && (
                      <a
                        href={ytUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex flex-col items-center gap-1 group py-1 rounded-[8px] hover:bg-white dark:hover:bg-zinc-800 transition-colors"
                        title="ইউটিউব চ্যানেল"
                      >
                        <div className="w-8 h-8 rounded-[8px] bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-[#ff0000] flex items-center justify-center">
                          <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                            <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
                          </svg>
                        </div>
                        <span className="text-[10px] font-medium text-zinc-700 dark:text-zinc-300">ইউটিউব</span>
                      </a>
                    )}

                    {tgUrl && (
                      <a
                        href={tgUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex flex-col items-center gap-1 group py-1 rounded-[8px] hover:bg-white dark:hover:bg-zinc-800 transition-colors"
                        title="টেলিগ্রাম গ্রুপ"
                      >
                        <div className="w-8 h-8 rounded-[8px] bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-[#0088cc] flex items-center justify-center">
                          <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                            <path d="M12 0C5.373 0 0 5.373 0 12s5.373 12 12 12 12-5.373 12-12S18.627 0 12 0zm5.894 8.221l-1.97 9.28c-.145.658-.537.818-1.084.508l-3-2.21-1.446 1.394c-.14.18-.357.295-.6.295-.002 0-.003 0-.005 0l.213-3.054 5.56-5.022c.24-.213-.054-.334-.373-.121l-6.869 4.326-2.96-.924c-.643-.204-.657-.643.136-.953l11.57-4.461c.537-.196 1.006.128.832.921z" />
                          </svg>
                        </div>
                        <span className="text-[10px] font-medium text-zinc-700 dark:text-zinc-300">টেলিগ্রাম</span>
                      </a>
                    )}
                  </div>
                ) : (
                  <Link
                    to="/dashboard/support/tickets"
                    onClick={() => setOpen(false)}
                    className="w-full py-2 px-3 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Headphones className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>সাপোর্ট টিকেট খুলুন</span>
                  </Link>
                )}
              </div>
            );
          })()}
        </div>
      </aside>

      {/* ======================================================== */}
      {/* 3. LOGOUT CONFIRMATION MODAL                             */}
      {/* ======================================================== */}
      {showLogoutModal && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl w-full max-w-sm p-6 shadow-xl">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 rounded-xl flex items-center justify-center shrink-0">
                <LogOut className="w-5 h-5 text-red-600 dark:text-red-400" strokeWidth={1.5} />
              </div>
              <div>
                <h3 className="font-semibold text-base sm:text-lg text-zinc-900 dark:text-zinc-100">লগআউট নিশ্চিত করুন</h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">আপনি কি লগআউট করতে চান?</p>
              </div>
            </div>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 mb-5 leading-relaxed">
              লগআউট করলে বর্তমান সেশন বন্ধ হবে এবং পুনরায় অ্যাকাউন্ট ব্যবহার করতে লগইন করতে হবে।
            </p>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setShowLogoutModal(false)}
                className="w-full py-2.5 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 font-semibold rounded-[10px] text-xs cursor-pointer transition-colors"
              >
                বাতিল (Cancel)
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full py-2.5 bg-red-600 hover:bg-red-700 text-white font-semibold rounded-[10px] text-xs cursor-pointer transition-colors"
              >
                হ্যাঁ, লগআউট
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/**
 * Reusable NavItem Component supporting Active Indicator and Right Chevron
 */
function NavItem({
  label,
  href,
  icon,
  isActive,
  onClick,
  collapsed = false,
  badgeCount,
  badgeColor = 'bg-[#c2410c]'
}: {
  label: string;
  href: string;
  icon: React.ReactNode;
  isActive: boolean;
  onClick: () => void;
  collapsed?: boolean;
  badgeCount?: string | number;
  badgeColor?: string;
}) {
  return (
    <Link
      to={href}
      onClick={onClick}
      className={`
        relative flex items-center justify-between px-3.5 py-2.5 sm:py-3 lg:py-2.5 text-left text-[13.5px] lg:text-[13px] transition-colors group cursor-pointer
        ${isActive 
          ? 'bg-orange-50/70 dark:bg-orange-950/25 text-[#c2410c] dark:text-orange-400 font-semibold' 
          : 'text-zinc-800 dark:text-zinc-200 font-medium hover:bg-zinc-50 dark:hover:bg-zinc-800/50'}
        ${collapsed ? 'lg:justify-center lg:px-2' : ''}
      `}
    >
      {isActive && (
        <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 bg-[#c2410c]" />
      )}

      <div className="flex items-center gap-3 min-w-0">
        <span className="shrink-0 flex items-center justify-center">
          {icon}
        </span>
        <span className={`truncate ${collapsed ? 'lg:hidden' : ''}`}>
          {label}
        </span>
      </div>

      <div className={`flex items-center gap-2 shrink-0 ${collapsed ? 'lg:hidden' : ''}`}>
        {badgeCount !== undefined ? (
          <span className={`px-1.5 py-0.5 rounded-md text-white text-[10px] font-semibold tabular-nums ${badgeColor}`}>
            {badgeCount}
          </span>
        ) : (
          <ChevronRight 
            className={`
              w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5
              ${isActive ? 'text-[#c2410c] dark:text-orange-400' : 'text-zinc-400 group-hover:text-zinc-600'}
            `} 
            strokeWidth={1.5}
          />
        )}
      </div>
    </Link>
  );
}
