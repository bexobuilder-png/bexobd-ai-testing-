import React, { useState, useEffect, useRef } from 'react';
import Sidebar from './Sidebar';
import Header from './Header';
import { useAuth } from '../../contexts/AuthContext';
import { ShieldAlert, LogOut } from 'lucide-react';
import { useNavigate, useLocation, useNavigationType } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { loadCategoriesFromSupabase } from '../../lib/catalogHierarchyService';
import AddedToCartToastCard from '../ui/AddedToCartToastCard';
import {
  getSavedScrollPosition,
  getStructuralRouteKey,
  saveScrollPosition,
} from '../../lib/navigationUtils';
import { GlassButton } from '@/components/liquid-glass';

function getDashboardPageTitle(pathname: string): string {
  const path = pathname.toLowerCase();
  if (path === '/dashboard') return 'ড্যাশবোর্ড | BexoBD Dropshipping';
  if (path.startsWith('/dashboard/products')) return 'প্রোডাক্ট ক্যাটালগ | BexoBD Dropshipping';
  if (path.startsWith('/dashboard/orders') || path === '/orders' || path === '/my-orders') {
    return 'অর্ডার লিস্ট | BexoBD Dropshipping';
  }
  if (path.startsWith('/dashboard/cart') || path === '/cart') {
    return 'কার্ট ও অর্ডার বুকিং | BexoBD Dropshipping';
  }
  if (
    path.startsWith('/dashboard/withdraw') ||
    path === '/withdraw' ||
    path === '/withdrawals' ||
    path === '/cashout' ||
    path === '/cash-out' ||
    path === '/cashput' ||
    path === '/payout'
  ) {
    return 'পেমেন্ট উত্তোলন | BexoBD Dropshipping';
  }
  if (
    path.startsWith('/dashboard/add-balance') ||
    path === '/add-balance' ||
    path === '/addbalance' ||
    path === '/recharge'
  ) {
    return 'ব্যালেন্স অ্যাড | BexoBD Dropshipping';
  }
  if (path.startsWith('/dashboard/bexo-pay') || path === '/bexo-pay' || path === '/bexopay') {
    return 'Bexo Pay | BexoBD Dropshipping';
  }
  if (path.startsWith('/dashboard/mobile-recharge') || path === '/mobile-recharge') {
    return 'মোবাইল রিচার্জ ও বিল | BexoBD Dropshipping';
  }
  if (path.startsWith('/dashboard/sales-guideline') || path === '/sales-guideline') {
    return 'সেলস গাইডলাইন | BexoBD Dropshipping';
  }
  if (
    path.startsWith('/dashboard/reports/sales') ||
    path === '/dashboard/sales' ||
    path.startsWith('/dashboard/sales/') ||
    path === '/sales-profit' ||
    path === '/sales'
  ) {
    return 'সেলস ও প্রফিট রিপোর্ট | BexoBD Dropshipping';
  }
  if (
    path.startsWith('/dashboard/reports/balance') ||
    path.startsWith('/dashboard/balance-statement') ||
    path === '/balance-statement'
  ) {
    return 'ব্যালেন্স স্টেটমেন্ট | BexoBD Dropshipping';
  }
  if (path.startsWith('/dashboard/passive-income') || path.startsWith('/passive-income')) {
    return 'প্যাসিভ ইনকাম | BexoBD Dropshipping';
  }
  if (path.startsWith('/dashboard/ad-account') || path === '/ad-account') {
    return 'বিজনেস অ্যাড অ্যাকাউন্ট | BexoBD Dropshipping';
  }
  if (path.startsWith('/dashboard/ecommerce-website') || path.startsWith('/ecommerce-website')) {
    return 'ই-কমার্স ওয়েবসাইট | BexoBD Dropshipping';
  }
  if (path.startsWith('/dashboard/freelance')) {
    return 'ফ্রিল্যান্স মার্কেটপ্লেস | BexoBD Dropshipping';
  }
  if (path.startsWith('/dashboard/learning-videos')) {
    return 'লার্নিং ভিডিও ও কোর্স | BexoBD Dropshipping';
  }
  if (path.startsWith('/dashboard/subscriptions') || path === '/subscriptions') {
    return 'সাবস্ক্রিপশন প্যাকেজ | BexoBD Dropshipping';
  }
  if (path.startsWith('/dashboard/settings') || path === '/settings' || path.startsWith('/profile')) {
    return 'প্রোফাইল ও সেটিংস | BexoBD Dropshipping';
  }
  return 'ড্যাশবোর্ড | BexoBD Dropshipping';
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      if (typeof window !== 'undefined') {
        return localStorage.getItem('bexo_sidebar_collapsed') === 'true';
      }
    } catch {}
    return false;
  });
  const { profile, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const navigationType = useNavigationType();
  const dashboardTitle = getDashboardPageTitle(location.pathname);
  const currentScrollKey = `${location.pathname}${location.search}`;
  const currentStructuralKey = getStructuralRouteKey(location.pathname, location.search);
  const prevStructuralKeyRef = useRef(currentStructuralKey);

  useEffect(() => {
    const path = location.pathname.toLowerCase();
    const shouldPreloadCategories =
      path.startsWith('/dashboard/products') ||
      path.startsWith('/products') ||
      path.startsWith('/dashboard/cart') ||
      path.startsWith('/cart') ||
      path.startsWith('/dashboard/orders') ||
      path === '/orders' ||
      path === '/my-orders' ||
      path.startsWith('/favorite-products') ||
      path.startsWith('/dashboard/favorites');

    if (shouldPreloadCategories) {
      loadCategoriesFromSupabase();
    }
  }, [location.pathname]);

  // Track main container scroll position per route+query key so Back (POP) can restore it
  useEffect(() => {
    const container = mainScrollRef.current;
    const handleScroll = () => {
      const top = container ? container.scrollTop : window.scrollY;
      saveScrollPosition(currentScrollKey, top);
    };
    if (container) {
      container.addEventListener('scroll', handleScroll, { passive: true });
    }
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      handleScroll();
      if (container) {
        container.removeEventListener('scroll', handleScroll);
      }
      window.removeEventListener('scroll', handleScroll);
    };
  }, [currentScrollKey]);

  // Restore saved scroll on POP (browser Back/Forward); only reset to top on structural PUSH/REPLACE changes
  useEffect(() => {
    const isSameStructuralRoute = prevStructuralKeyRef.current === currentStructuralKey;
    prevStructuralKeyRef.current = currentStructuralKey;

    if (navigationType === 'POP') {
      const savedTop = getSavedScrollPosition(currentScrollKey);
      if (savedTop !== undefined) {
        const restore = () => {
          if (mainScrollRef.current) {
            mainScrollRef.current.scrollTo({ top: savedTop, behavior: 'instant' as ScrollBehavior });
          } else {
            window.scrollTo({ top: savedTop, behavior: 'instant' as ScrollBehavior });
          }
        };
        requestAnimationFrame(restore);
        const t1 = window.setTimeout(restore, 90);
        const t2 = window.setTimeout(restore, 260);
        return () => {
          window.clearTimeout(t1);
          window.clearTimeout(t2);
        };
      }
      return;
    }

    if (!isSameStructuralRoute) {
      if (mainScrollRef.current) {
        mainScrollRef.current.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      }
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  }, [currentScrollKey, currentStructuralKey, navigationType]);

  useEffect(() => {
    const handleSidebarNav = () => {
      if (mainScrollRef.current) {
        mainScrollRef.current.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      }
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    };
    window.addEventListener('bexo_sidebar_nav', handleSidebarNav);
    return () => window.removeEventListener('bexo_sidebar_nav', handleSidebarNav);
  }, []);

  const isRestricted = profile?.account_status === 'suspended' || profile?.account_status === 'banned';

  const handleLogout = async () => {
    await signOut();
    navigate('/login', { replace: true });
  };

  const handleToggleMenu = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      // Mobile screen: toggle mobile drawer
      setMobileOpen(prev => !prev);
    } else {
      // Desktop screen: toggle collapsed mini mode vs expanded
      setCollapsed(prev => {
        const next = !prev;
        try {
          localStorage.setItem('bexo_sidebar_collapsed', String(next));
        } catch {}
        return next;
      });
    }
  };


  return (
    <div className="flex h-dvh lg:h-screen overflow-hidden bg-[#fafaf9] dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 font-sans transition-colors duration-200">
      <Helmet>
        <title>{dashboardTitle}</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>
      {!isRestricted && (
        <Sidebar 
          open={mobileOpen} 
          setOpen={setMobileOpen} 
          collapsed={collapsed} 
        />
      )}
      
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden relative pt-[env(safe-area-inset-top,0px)]">
        {!isRestricted ? (
          <Header onMenuClick={handleToggleMenu} />
        ) : (
          <header className="h-16 lg:h-20 bg-white dark:bg-[#111113] border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between px-4 lg:px-8">
            <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400">
              <ShieldAlert className="w-5 h-5" strokeWidth={1.5} />
              <h1 className="font-bold text-lg">Restricted Access</h1>
            </div>
            <GlassButton
              onClick={handleLogout}
              className="flex items-center gap-2 px-4 py-2 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 rounded-[10px] transition-colors text-sm font-bold cursor-pointer"
             material="tinted" tint={0.5}>
              <LogOut className="w-4 h-4" strokeWidth={1.5} />
              লগআউট
            </GlassButton>
          </header>
        )}
        
        <main ref={mainScrollRef} className="flex-1 overflow-y-auto custom-scrollbar relative w-full max-w-full">
          <div className="px-2 min-[360px]:px-3 sm:px-4 md:px-5 py-2.5 sm:py-3.5 w-full max-w-[1320px] mx-auto pb-[calc(env(safe-area-inset-bottom,0px)+5.5rem)] lg:pb-10">
            {children}
          </div>
        </main>
      </div>
      <AddedToCartToastCard />
    </div>
  );
}
