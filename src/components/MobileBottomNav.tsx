import React, { useState, useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Layers } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../contexts/AuthContext';
import ContactSupportModal from './ContactSupportModal';
import { QUERY_KEYS } from '../lib/queryClient';
import { GlassButton } from './liquid-glass';

import { fetchUserTickets } from '../lib/supportTicketService';

export default function MobileBottomNav() {
  const { t } = useTranslation();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { session, profile, user } = useAuth();
  const [isContactModalOpen, setIsContactModalOpen] = useState(false);
  const [unreadOverride, setUnreadOverride] = useState<number | null>(null);

  const activeUserId = profile?.id || user?.id || '';
  const isAdminRoute =
    location.pathname.startsWith('/admin') || location.pathname.startsWith('/sub-admin');
  const isAiAssistantRoute = location.pathname.startsWith('/ai-assistant');
  const isAuthRoute = [
    '/login',
    '/register',
    '/complete-profile',
    '/forgot-password',
    '/reset-password',
    '/auth/callback',
  ].some((route) => location.pathname === route || location.pathname.startsWith(`${route}/`));

  // Do not show bottom nav on admin panel or full-screen ticket detail conversation page
  const isTicketDetail =
    (location.pathname.startsWith('/support/tickets/') ||
      location.pathname.startsWith('/dashboard/support/tickets/')) &&
    !location.pathname.endsWith('/tickets') &&
    !location.pathname.endsWith('/new');

  useEffect(() => {
    const handleOpenContactModal = () => setIsContactModalOpen(true);
    window.addEventListener('open_bexo_contact_modal', handleOpenContactModal);
    return () => window.removeEventListener('open_bexo_contact_modal', handleOpenContactModal);
  }, []);

  // Unread tickets check — cached across route transitions and skipped completely on auth/admin/ticket-detail routes
  const supportQueryEnabled = Boolean(activeUserId && !isAuthRoute && !isAdminRoute && !isTicketDetail && !isAiAssistantRoute);
  const { data: userTickets = [] } = useQuery({
    queryKey: QUERY_KEYS.userSupportTickets(activeUserId || 'guest'),
    queryFn: () => fetchUserTickets(activeUserId),
    enabled: supportQueryEnabled,
  });

  useEffect(() => {
    setUnreadOverride(null);
  }, [userTickets, activeUserId]);

  useEffect(() => {
    const handleSupportUpdated = () => {
      if (activeUserId) {
        void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.userSupportTickets(activeUserId) });
      }
    };

    const handleUnreadSync = (e: Event) => {
      const detail = (e as CustomEvent<{ count?: number }>).detail;
      if (typeof detail?.count === 'number') {
        setUnreadOverride(detail.count);
      }
    };

    window.addEventListener('bexo_support_updated', handleSupportUpdated);
    window.addEventListener('bexo_support_unread_count', handleUnreadSync);
    return () => {
      window.removeEventListener('bexo_support_updated', handleSupportUpdated);
      window.removeEventListener('bexo_support_unread_count', handleUnreadSync);
    };
  }, [activeUserId, queryClient]);

  const unreadCount = activeUserId
    ? (unreadOverride ?? userTickets.filter((t) => t.unread_by_user).length)
    : 0;

  if (isAdminRoute || isTicketDetail || isAiAssistantRoute) {
    return null;
  }

  const isUserLoggedIn = !!session && !!user && (profile?.profile_completed !== false || location.pathname.startsWith('/dashboard'));

  // Active state checker
  const isNavActive = (item: any) => {
    if (item.isModal) return isContactModalOpen;

    if (item.exactMatch) {
      return location.pathname === item.path && !location.search;
    }

    if (item.searchParam) {
      if (item.searchParam === 'filter=boosting') {
        return location.search.includes('filter=boosting') || location.search.includes('filter=new');
      }
      return location.search.includes(item.searchParam);
    }

    if (item.path === '/dashboard/products') {
      return location.pathname === '/dashboard/products' && !location.search.includes('new') && !location.search.includes('boosting');
    }

    if (item.path === '/dashboard') {
      return location.pathname === '/dashboard';
    }

    if (item.path === '/') {
      return location.pathname === '/';
    }

    return location.pathname.startsWith(item.path);
  };

  const publicNavItems = [
    {
      label: t('nav.home', 'হোম'),
      path: '/',
      exactMatch: true,
      icon: (props: { active: boolean }) => (
        <svg 
          className="w-5 h-5 transition-transform duration-150" 
          viewBox="0 0 24 24" 
          fill={props.active ? "currentColor" : "none"} 
          stroke="currentColor" 
          strokeWidth={props.active ? "2" : "1.8"} 
          strokeLinecap="round" 
          strokeLinejoin="round"
        >
          <path d="M3 10.5 12 3l9 7.5V20a1.5 1.5 0 0 1-1.5 1.5h-5A1.5 1.5 0 0 1 13 20v-4.5h-2V20a1.5 1.5 0 0 1-1.5 1.5h-5A1.5 1.5 0 0 1 3 20Z"/>
        </svg>
      ),
    },
    {
      label: t('nav.login', 'লগইন'),
      path: '/login',
      exactMatch: true,
      icon: (props: { active: boolean }) => (
        <svg 
          className="w-5 h-5 transition-transform duration-150" 
          viewBox="0 0 24 24" 
          fill="none" 
          stroke="currentColor" 
          strokeWidth={props.active ? "2.2" : "1.8"} 
          strokeLinecap="round" 
          strokeLinejoin="round"
        >
          <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
          <polyline points="10 17 15 12 10 7" />
          <line x1="15" y1="12" x2="3" y2="12" />
        </svg>
      ),
    },
    {
      label: t('nav.register', 'রেজিস্ট্রেশন'),
      path: '/register',
      exactMatch: true,
      icon: (props: { active: boolean }) => (
        <svg 
          className="w-5 h-5 transition-transform duration-150" 
          viewBox="0 0 24 24" 
          fill="none" 
          stroke="currentColor" 
          strokeWidth={props.active ? "2.2" : "1.8"} 
          strokeLinecap="round" 
          strokeLinejoin="round"
        >
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <line x1="19" y1="8" x2="19" y2="14" />
          <line x1="22" y1="11" x2="16" y2="11" />
        </svg>
      ),
    },
    {
      label: t('nav.contact', 'যোগাযোগ'),
      path: '/contact',
      isModal: true,
      icon: (props: { active: boolean }) => (
        <svg 
          className="w-5 h-5 transition-transform duration-150" 
          viewBox="0 0 24 24" 
          fill="none" 
          stroke="currentColor" 
          strokeWidth={props.active ? "2.2" : "1.8"} 
          strokeLinecap="round" 
          strokeLinejoin="round"
        >
          <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>
        </svg>
      ),
    },
  ];

  const loggedInNavItems = [
    {
      label: t('nav.home', 'হোম'),
      path: '/dashboard',
      exactMatch: true,
      icon: (props: { active: boolean }) => (
        <svg 
          className="w-5 h-5 transition-transform duration-150" 
          viewBox="0 0 24 24" 
          fill={props.active ? "currentColor" : "none"} 
          stroke="currentColor" 
          strokeWidth={props.active ? "2" : "1.8"} 
          strokeLinecap="round" 
          strokeLinejoin="round"
        >
          <path d="M3 10.5 12 3l9 7.5V20a1.5 1.5 0 0 1-1.5 1.5h-5A1.5 1.5 0 0 1 13 20v-4.5h-2V20a1.5 1.5 0 0 1-1.5 1.5h-5A1.5 1.5 0 0 1 3 20Z"/>
        </svg>
      ),
    },
    {
      label: t('nav.posts', 'পোস্ট'),
      path: '/dashboard/products?filter=new',
      searchParam: 'filter=boosting',
      icon: (props: { active: boolean }) => (
        <Layers className="w-5 h-5" strokeWidth={props.active ? 2 : 1.5} />
      ),
    },
    {
      label: t('nav.products', 'প্রোডাক্ট'),
      path: '/dashboard/products',
      icon: (props: { active: boolean }) => (
        <svg 
          className="w-5 h-5 transition-transform duration-150" 
          viewBox="0 0 24 24" 
          fill="none" 
          stroke="currentColor" 
          strokeWidth={props.active ? "2.2" : "1.8"} 
          strokeLinecap="round" 
          strokeLinejoin="round"
        >
          <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/>
          <path d="M3 6h18"/>
          <path d="M16 10a4 4 0 0 1-8 0"/>
        </svg>
      ),
    },
    {
      label: t('nav.inbox', 'ইনবক্স'),
      path: '/dashboard/support/tickets',
      icon: (props: { active: boolean }) => (
        <svg 
          className="w-5 h-5 transition-transform duration-150" 
          viewBox="0 0 24 24" 
          fill="none" 
          stroke="currentColor" 
          strokeWidth={props.active ? "2.2" : "1.8"} 
          strokeLinecap="round" 
          strokeLinejoin="round"
        >
          <rect width="20" height="15" x="2" y="4.5" rx="2.5" />
          <path d="m22 7.5-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7.5" />
        </svg>
      ),
    },
  ];

  const navItems = isUserLoggedIn ? loggedInNavItems : publicNavItems;

  return (
    <>
      <nav 
        aria-label="মোবাইল ন্যাভিগেশন"
        className="no-print print:hidden lg:hidden fixed bottom-0 left-0 right-0 bg-white dark:bg-[#09090b] border-t border-zinc-200 dark:border-zinc-800 z-[60] pb-[calc(env(safe-area-inset-bottom,0px)+4px)] pt-1.5"
      >
        <div className="grid grid-cols-4 h-[56px] max-w-md mx-auto px-2 items-center relative">
          {navItems.map((item) => {
            const active = isNavActive(item);
            const Icon = item.icon;
            
            return (
              <GlassButton
                key={item.label}
                asChild
                size="sm"
                material="tinted"
                pull={false}
                className="!h-full !min-h-[48px] !w-full !gap-0 !px-0 !py-1 !flex-col rounded-[10px]"
               tint={0.5}>
                <Link
                  to={item.path}
                  onClick={(e) => {
                    if (item.isModal) {
                      e.preventDefault();
                      setIsContactModalOpen(true);
                    }
                  }}
                  className={`group relative !flex !h-full !min-h-[48px] !w-full !flex-col !items-center !justify-center !gap-0 rounded-[10px] py-1 transition-colors duration-150 select-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] ${
                    active
                      ? 'text-[#c2410c] dark:text-orange-400'
                      : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-white'
                  }`}
                  aria-label={item.label}
                >
                  <div className={`relative px-3.5 py-1 rounded-[10px] flex items-center justify-center transition-colors duration-150 ${
                    active
                      ? 'bg-orange-50 dark:bg-zinc-800 text-[#c2410c] dark:text-orange-400'
                      : 'bg-transparent text-zinc-600 dark:text-zinc-300 group-hover:text-zinc-900'
                  }`}>
                    <Icon active={active} />
                    {item.path.includes('/support') && unreadCount > 0 && (
                      <span className="absolute top-0.5 right-1.5 w-2 h-2 rounded-full bg-[#c2410c]" />
                    )}
                  </div>

                  <span className={`text-[10px] min-[360px]:text-[11px] leading-tight mt-0.5 tracking-tight transition-colors duration-150 ${
                    active
                      ? 'font-semibold text-[#c2410c] dark:text-orange-400'
                      : 'font-medium text-zinc-600 dark:text-zinc-300'
                  }`}>
                    {item.label}
                  </span>
                </Link>
              </GlassButton>
            );
          })}
        </div>
      </nav>

      {/* Contact & Support Modal */}
      <ContactSupportModal 
        isOpen={isContactModalOpen} 
        onClose={() => setIsContactModalOpen(false)} 
      />
    </>
  );
}
