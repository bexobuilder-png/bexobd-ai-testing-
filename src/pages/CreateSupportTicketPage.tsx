import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import {
  SupportTicket,
  LinkedOrderSummary,
  fetchUserOrdersForSupport,
  fetchUserTickets,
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
import SupportFaqSection from '../components/support/SupportFaqSection';
import { ArrowLeft, Inbox } from 'lucide-react';
import { toBengaliNumber } from '../data/categoryCatalog';
import { triggerPushPromptOpportunity } from '../lib/webPushService';
import { GlassButton } from '@/components/liquid-glass';

export default function CreateSupportTicketPage() {
  const { profile, user } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const activeUserId = profile?.id || user?.id || '';
  const activeUserName =
    profile?.personal_name ||
    profile?.business_name ||
    user?.email?.split('@')[0] ||
    'রিসেলার';

  const catParam = searchParams.get('category');

  const [orders, setOrders] = useState<LinkedOrderSummary[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [siteSettings, setSiteSettings] = useState<SiteSocialSettings>(DEFAULT_SITE_SETTINGS);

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
      .catch((err) => console.warn('Could not load orders:', err));

    fetchUserTickets(activeUserId)
      .then((list) => setTickets(list))
      .catch((err) => console.warn('Could not load ticket count:', err));
  }, [activeUserId]);

  const handleTicketCreated = (newTicket: SupportTicket) => {
    triggerPushPromptOpportunity();
    navigate(`/dashboard/support/tickets/${newTicket.id}`, {
      state: { created: true, message: 'টিকেট সফলভাবে জমা দেওয়া হয়েছে!' },
    });
  };

  const handleScrollToFaq = () => {
    const el = document.getElementById('support-faq-section');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const unreadCount = tickets.filter((t) => t.unread_by_user).length;

  return (
    <DashboardLayout>
      <SEO
        title="নতুন টিকেট জমা দিন | BexoBD Support"
        description="Submit a new support ticket to BexoBD reseller helpdesk."
        path="/dashboard/support/tickets/new"
        noindex
      />
      <div className="w-full max-w-[1040px] mx-auto space-y-4 sm:space-y-5">
        {/* Top Quick Nav Row */}
        <div className="flex items-center justify-between gap-3">
          <GlassButton
            type="button"
            onClick={() => navigate('/dashboard/support/tickets?view=list')}
            className="min-h-[42px] px-3.5 py-2 rounded-[10px] bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-xs sm:text-sm font-semibold transition-colors cursor-pointer inline-flex items-center gap-2"
           material="tinted" tint={0.5}>
            <ArrowLeft className="w-4 h-4" strokeWidth={1.5} />
            <span>হেল্পডেস্কে ফিরুন</span>
          </GlassButton>

          <GlassButton
            type="button"
            onClick={() => navigate('/dashboard/support/tickets?view=list')}
            className="min-h-[42px] px-4 py-2 rounded-[10px] bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-900/60 text-[#104b98] dark:text-sky-400 hover:bg-sky-100/80 dark:hover:bg-sky-950 text-xs sm:text-sm font-bold transition-colors cursor-pointer inline-flex items-center gap-2 tabular-nums"
           material="tinted" tint={0.5}>
            <Inbox className="w-4 h-4" strokeWidth={1.5} />
            <span>আমার প্রেরিত টিকেট ({toBengaliNumber(tickets.length)})</span>
          </GlassButton>
        </div>

        {/* Hero Banner */}
        <SupportHeroBanner
          siteSettings={siteSettings}
          unreadCount={unreadCount}
          totalTickets={tickets.length}
          onLiveSupportClick={() => navigate('/dashboard/support/tickets?view=list')}
          onFaqClick={handleScrollToFaq}
        />

        {/* Create New Ticket Card */}
        <CreateSupportTicketCard
          userId={activeUserId}
          userName={activeUserName}
          orders={orders}
          initialCategoryId={catParam}
          totalTicketsCount={tickets.length}
          onViewMyTickets={() => navigate('/dashboard/support/tickets?view=list')}
          onTicketCreated={handleTicketCreated}
        />

        {/* FAQ Anchor */}
        <div id="support-faq-section">
          <SupportFaqSection
            callCenterPhone={siteSettings.call_center_phone}
            callCenterPhoneSecondary={siteSettings.call_center_phone_secondary}
            callCenterHours={siteSettings.call_center_hours}
            onOpenCreateTicket={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          />
        </div>
      </div>
    </DashboardLayout>
  );
}
