import React, { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  SupportTicket,
  LinkedOrderSummary,
  fetchUserTickets,
  fetchUserOrdersForSupport,
  markTicketAsReadLocal,
} from '../lib/supportTicketService';
import {
  getSiteSocialSettings,
  SiteSocialSettings,
  DEFAULT_SITE_SETTINGS,
} from '../lib/siteSettingsService';
import DashboardLayout from '../components/dashboard/DashboardLayout';
import SEO from '../components/SEO';
import SupportHeroBanner from '../components/support/SupportHeroBanner';
import CreateSupportTicketCard from '../components/support/CreateSupportTicketCard';
import SupportTicketList from '../components/support/SupportTicketList';
import TicketConversationView from '../components/support/TicketConversationView';
import SupportFaqSection from '../components/support/SupportFaqSection';
import { toBengaliNumber } from '../data/categoryCatalog';
import {
  PlusCircle,
  Inbox,
  CheckCircle2,
  X,
  MessageSquare,
} from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';

export default function SupportTicketsListPage() {
  const { profile, user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const activeUserId = profile?.id || user?.id || '';
  const activeUserName =
    profile?.personal_name ||
    profile?.business_name ||
    user?.email?.split('@')[0] ||
    'রিসেলার';

  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [orders, setOrders] = useState<LinkedOrderSummary[]>([]);
  const [siteSettings, setSiteSettings] = useState<SiteSocialSettings>(DEFAULT_SITE_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTicket, setSelectedTicket] = useState<SupportTicket | null>(null);
  const [successToast, setSuccessToast] = useState<string | null>(null);
  const [isFaqOpen, setIsFaqOpen] = useState(false);

  const viewParam = searchParams.get('view');
  const statusParamRaw = searchParams.get('status');
  const ticketParam = searchParams.get('ticket');
  const categoryParam = searchParams.get('category');

  const statusParam = (
    statusParamRaw === 'open' || statusParamRaw === 'in_progress' || statusParamRaw === 'resolved'
      ? statusParamRaw
      : 'all'
  ) as 'all' | 'open' | 'in_progress' | 'resolved';

  const shouldStartInList = Boolean(
    viewParam === 'list' || statusParamRaw || ticketParam
  );

  const [activeTab, setActiveTab] = useState<'create' | 'list'>(
    shouldStartInList ? 'list' : 'create'
  );

  // Sync tab if URL params change externally
  useEffect(() => {
    if (viewParam === 'list' || statusParamRaw || ticketParam) {
      setActiveTab('list');
    } else if (viewParam === 'create' || categoryParam) {
      setActiveTab('create');
    } else {
      setActiveTab('create');
    }
  }, [viewParam, statusParamRaw, ticketParam, categoryParam]);

  // Sync selectedTicket when ticket URL param changes (e.g. browser Back closes ticket view)
  useEffect(() => {
    if (!ticketParam) {
      setSelectedTicket(null);
      return;
    }
    const matched = tickets.find(
      (t) =>
        t.id === ticketParam ||
        t.ticket_number.toLowerCase() === ticketParam.toLowerCase()
    );
    if (matched) {
      setSelectedTicket(matched);
    }
  }, [ticketParam, tickets]);

  useEffect(() => {
    getSiteSocialSettings()
      .then((data) => {
        if (data) setSiteSettings(data);
      })
      .catch((err) => console.warn('Could not load site settings:', err));
  }, []);

  useEffect(() => {
    if (!activeUserId) return;
    fetchUserOrdersForSupport(activeUserId)
      .then((list) => setOrders(list))
      .catch((err) => console.warn('Could not load user orders for support:', err));
  }, [activeUserId]);

  const loadTickets = useCallback(
    async (quiet = false) => {
      if (!quiet) setLoading(true);
      try {
        if (activeUserId) {
          const data = await fetchUserTickets(activeUserId);
          setTickets(data);
          setSelectedTicket((prev) => {
            if (ticketParam) {
              const matchedParam = data.find(
                (t) =>
                  t.id === ticketParam ||
                  t.ticket_number.toLowerCase() === ticketParam.toLowerCase()
              );
              if (matchedParam) return matchedParam;
            }
            if (prev) {
              const refreshed = data.find((t) => t.id === prev.id);
              if (refreshed) return refreshed;
            }
            return null;
          });
        } else {
          setTickets([]);
        }
      } catch (err) {
        console.warn('Error loading support tickets:', err);
      } finally {
        if (!quiet) setLoading(false);
      }
    },
    [activeUserId, ticketParam]
  );

  useEffect(() => {
    loadTickets();

    const handleSupportUpdated = () => {
      loadTickets(true);
    };

    window.addEventListener('bexo_support_updated', handleSupportUpdated);

    let channel: any = null;
    if (isSupabaseConfigured() && activeUserId) {
      channel = supabase
        .channel(`support_realtime_list_${activeUserId}`)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'support_tickets',
            filter: `user_id=eq.${activeUserId}`,
          },
          () => loadTickets(true)
        )
        .subscribe();
    }

    return () => {
      window.removeEventListener('bexo_support_updated', handleSupportUpdated);
      if (channel) supabase.removeChannel(channel);
    };
  }, [activeUserId, loadTickets]);

  useEffect(() => {
    if (!successToast) return;
    const timer = setTimeout(() => setSuccessToast(null), 5000);
    return () => clearTimeout(timer);
  }, [successToast]);

  const handleSwitchTab = (tab: 'create' | 'list') => {
    setActiveTab(tab);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('view', tab);
      if (tab === 'create') {
        next.delete('status');
        next.delete('ticket');
      }
      return next;
    });
  };

  const handleFilterChange = (filter: 'all' | 'open' | 'in_progress' | 'resolved') => {
    setActiveTab('list');
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('view', 'list');
      if (filter === 'all') {
        next.delete('status');
      } else {
        next.set('status', filter);
      }
      return next;
    });
  };

  const handleSelectTicket = (t: SupportTicket) => {
    if (activeUserId) {
      markTicketAsReadLocal(activeUserId, t.id);
    }
    setTickets((prev) =>
      prev.map((item) => (item.id === t.id ? { ...item, unread_by_user: false } : item))
    );
    setSelectedTicket({ ...t, unread_by_user: false });
    setActiveTab('list');
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('view', 'list');
      next.set('ticket', t.id);
      return next;
    });
  };

  const handleBackToListMobile = () => {
    setSelectedTicket(null);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('view', 'list');
      next.delete('ticket');
      return next;
    });
  };

  const handleTicketCreated = (newTicket: SupportTicket) => {
    setTickets((prev) => [newTicket, ...prev.filter((t) => t.id !== newTicket.id)]);
    setSelectedTicket(newTicket);
    setActiveTab('list');
    setSuccessToast(
      `আপনার সাপোর্ট টিকেট #${newTicket.ticket_number} সফলভাবে পাঠানো হয়েছে!`
    );
    setSearchParams({ view: 'list', ticket: newTicket.id });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const unreadCount = tickets.filter((t) => t.unread_by_user).length;

  return (
    <DashboardLayout>
      <SEO
        title="সাপোর্ট টিকেট ও হেল্পডেস্ক | BexoBD"
        description="Manage your BexoBD support tickets and track support team replies."
        path="/dashboard/support/tickets"
        noindex
      />
      <div
        className={`w-full mx-auto min-w-0 space-y-4 ${
          activeTab === 'list' ? 'max-w-[1200px]' : 'max-w-[760px]'
        }`}
      >
        {/* Success Toast Banner */}
        {successToast && (
          <div className="p-3.5 sm:p-4 rounded-xl bg-[#059669] text-white flex items-center justify-between gap-3 text-xs sm:text-sm font-semibold">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 shrink-0" strokeWidth={1.5} />
              <span>{successToast}</span>
            </div>
            <GlassButton
              type="button"
              onClick={() => setSuccessToast(null)}
              className="p-1 rounded-[8px] hover:bg-white/15 transition-colors cursor-pointer"
              aria-label="বার্তা বন্ধ করুন"
             tint={0.5}>
              <X className="w-4 h-4" strokeWidth={1.5} />
            </GlassButton>
          </div>
        )}

        {/* Top Hero + 5-Channel Support Strip */}
        <div className={activeTab === 'list' && selectedTicket ? 'hidden lg:block' : 'block'}>
          <SupportHeroBanner
            siteSettings={siteSettings}
            unreadCount={unreadCount}
            totalTickets={tickets.length}
            onLiveSupportClick={() => handleSwitchTab('list')}
            onFaqClick={() => setIsFaqOpen(true)}
          />
        </div>

        {/* Switch Between Create New Ticket & Sent Tickets/Replies */}
        <div
          className={`bg-white dark:bg-[#111113] p-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 grid-cols-2 gap-1.5 ${
            activeTab === 'list' && selectedTicket ? 'hidden lg:grid' : 'grid'
          }`}
        >
          <GlassButton
            type="button"
            onClick={() => handleSwitchTab('create')}
            className={`min-h-[42px] px-3 sm:px-4 py-2 rounded-[10px] text-xs sm:text-sm font-semibold transition-colors cursor-pointer flex items-center justify-center gap-2 ${
              activeTab === 'create'
                ? 'bg-[#104b98] text-white'
                : 'text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800/70'
            }`}
           material="tinted" tint={0.5}>
            <PlusCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
            <span className="truncate">Create New Ticket</span>
          </GlassButton>

          <GlassButton
            type="button"
            onClick={() => handleSwitchTab('list')}
            className={`min-h-[42px] px-3 sm:px-4 py-2 rounded-[10px] text-xs sm:text-sm font-semibold transition-colors cursor-pointer flex items-center justify-center gap-2 ${
              activeTab === 'list'
                ? 'bg-[#c2410c] text-white'
                : 'text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800/70'
            }`}
           material="tinted" tint={0.5}>
            <Inbox className="w-4 h-4 shrink-0" strokeWidth={1.5} />
            <span className="truncate">আমার টিকেট ও রিপ্লাই</span>
            <span
              className={`px-2 py-0.5 rounded-md text-[11px] font-bold tabular-nums ${
                activeTab === 'list'
                  ? 'bg-white/20 text-white'
                  : 'bg-zinc-100 dark:bg-zinc-800 text-[#104b98] dark:text-sky-400'
              }`}
            >
              {toBengaliNumber(tickets.length)}
            </span>
            {unreadCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-bold tabular-nums">
                {toBengaliNumber(unreadCount)} নতুন
              </span>
            )}
          </GlassButton>
        </div>

        {/* Tab 1: Create New Ticket Form */}
        {activeTab === 'create' ? (
          <CreateSupportTicketCard
            userId={activeUserId}
            userName={activeUserName}
            orders={orders}
            initialCategoryId={categoryParam}
            onTicketCreated={handleTicketCreated}
          />
        ) : (
          /* Tab 2: Sent Messages & Support Replies View */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div
              className={`lg:col-span-5 min-w-0 ${
                selectedTicket ? 'hidden lg:block' : 'block'
              }`}
            >
              <SupportTicketList
                tickets={tickets}
                loading={loading}
                selectedTicketId={selectedTicket?.id || null}
                onSelectTicket={handleSelectTicket}
                onOpenCreateModal={() => handleSwitchTab('create')}
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                statusFilter={statusParam}
                onFilterChange={handleFilterChange}
              />
            </div>

            <div
              className={`lg:col-span-7 min-w-0 ${
                selectedTicket
                  ? 'fixed lg:static inset-x-0 lg:inset-auto top-[calc(var(--bexo-header-h)+env(safe-area-inset-top,0px))] lg:top-auto bottom-[calc(var(--bexo-bottom-nav-h)+env(safe-area-inset-bottom,0px))] lg:bottom-auto z-40 lg:z-auto px-2 pt-1 pb-2 lg:p-0 bg-[#fafaf9] dark:bg-[#09090b] lg:bg-transparent dark:lg:bg-transparent flex flex-col lg:block min-h-0'
                  : 'hidden lg:block'
              }`}
            >
              {selectedTicket ? (
                <TicketConversationView
                  ticket={selectedTicket}
                  userId={activeUserId}
                  userName={activeUserName}
                  callCenterPhone={siteSettings.call_center_phone}
                  onBackToList={handleBackToListMobile}
                  onTicketUpdated={() => loadTickets(true)}
                />
              ) : (
                <div className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 h-[calc(100dvh-14rem)] min-h-[380px] lg:h-[680px] flex flex-col items-center justify-center p-6 sm:p-8 text-center space-y-4">
                  <div className="w-14 h-14 rounded-[10px] bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[#104b98] dark:text-sky-400 flex items-center justify-center">
                    <MessageSquare className="w-7 h-7" strokeWidth={1.5} />
                  </div>
                  <div className="max-w-sm space-y-1.5">
                    <h3 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-zinc-100">
                      টিকেট নির্বাচন করুন
                    </h3>
                    <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 leading-relaxed">
                      বাম পাশের তালিকা থেকে যেকোনো একটি টিকেটে ক্লিক করে আপনার পাঠানো মেসেজ এবং সাপোর্ট টিমের রিপ্লাই দেখুন।
                    </p>
                  </div>
                  <GlassButton
                    type="button"
                    onClick={() => handleSwitchTab('create')}
                    className="px-5 py-2.5 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer flex items-center gap-2"
                   material="tinted" tint={0.5}>
                    <PlusCircle className="w-4 h-4" strokeWidth={1.5} />
                    <span>নতুন টিকেট তৈরি করুন</span>
                  </GlassButton>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* FAQ & Hotline Modal */}
      {isFaqOpen && (
        <div className="fixed inset-0 z-[95] bg-black/60 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-xl relative my-auto">
            <GlassButton
              type="button"
              onClick={() => setIsFaqOpen(false)}
              aria-label="FAQ বন্ধ করুন"
              className="sticky top-3 float-right mr-3 z-20 w-9 h-9 rounded-[8px] bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-200 hover:bg-zinc-100 flex items-center justify-center cursor-pointer"
             material="tinted" tint={0.5}>
              <X className="w-4 h-4" strokeWidth={1.5} />
            </GlassButton>
            <SupportFaqSection
              callCenterPhone={siteSettings.call_center_phone}
              callCenterPhoneSecondary={siteSettings.call_center_phone_secondary}
              callCenterHours={siteSettings.call_center_hours}
              onOpenCreateTicket={() => {
                setIsFaqOpen(false);
                handleSwitchTab('create');
              }}
            />
          </div>
        </div>
      )}
    </DashboardLayout>
  );
}
