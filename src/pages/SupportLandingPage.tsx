import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import {
  SupportTicket,
  SupportCategoryInfo,
  STATUS_CONFIG,
  fetchUserTickets,
} from '../lib/supportTicketService';
import { getSiteSocialSettings, SiteSocialSettings, DEFAULT_SITE_SETTINGS } from '../lib/siteSettingsService';
import DashboardLayout from '../components/dashboard/DashboardLayout';
import SEO from '../components/SEO';
import SupportHeroBanner from '../components/support/SupportHeroBanner';
import SupportStatsBar from '../components/support/SupportStatsBar';
import SupportCategoryGrid from '../components/support/SupportCategoryGrid';
import SupportFaqSection from '../components/support/SupportFaqSection';
import { toBengaliNumber } from '../data/categoryCatalog';
import { Plus, MessageSquare, ArrowRight, Inbox } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';

export default function SupportLandingPage() {
  const { profile, user } = useAuth();
  const navigate = useNavigate();

  const activeUserId = profile?.id || user?.id || '';

  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [siteSettings, setSiteSettings] = useState<SiteSocialSettings>(DEFAULT_SITE_SETTINGS);

  useEffect(() => {
    getSiteSocialSettings()
      .then((data) => {
        if (data) setSiteSettings(data);
      })
      .catch((err) => console.warn('Could not load site settings:', err));
  }, []);

  const loadTickets = async () => {
    setLoading(true);
    try {
      if (activeUserId) {
        const data = await fetchUserTickets(activeUserId);
        setTickets(data);
      }
    } catch (err) {
      console.warn('Error loading support tickets for landing page:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTickets();

    const handleSupportUpdated = () => {
      loadTickets();
    };

    window.addEventListener('bexo_support_updated', handleSupportUpdated);
    return () => window.removeEventListener('bexo_support_updated', handleSupportUpdated);
  }, [activeUserId]);

  const handleStatFilterChange = (filter: 'all' | 'open' | 'in_progress' | 'resolved') => {
    navigate(`/dashboard/support/tickets?view=list&status=${filter}`);
  };

  const handleSelectCategory = (cat: SupportCategoryInfo) => {
    navigate(`/dashboard/support/tickets?view=create&category=${cat.id}`);
  };

  const handleScrollToFaq = () => {
    const el = document.getElementById('support-faq-section');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const unreadCount = tickets.filter((t) => t.unread_by_user).length;
  const recentTickets = tickets.slice(0, 3);

  return (
    <DashboardLayout>
      <SEO
        title="হেল্পডেস্ক ও কাস্টমার সাপোর্ট | BexoBD"
        description="BexoBD reseller helpdesk and customer support center."
        path="/dashboard/support"
        noindex
      />
      <div className="w-full max-w-[1320px] mx-auto space-y-4 sm:space-y-6">
        {/* Unified BexoBD Support Hero Banner */}
        <SupportHeroBanner
          siteSettings={siteSettings}
          unreadCount={unreadCount}
          totalTickets={tickets.length}
          loading={loading}
          onRefresh={loadTickets}
          onLiveSupportClick={() => navigate('/dashboard/support/tickets?view=list')}
          onFaqClick={handleScrollToFaq}
        />

        {/* Dynamic KPI Statistics Bar */}
        <SupportStatsBar
          tickets={tickets}
          activeFilter="all"
          onFilterChange={handleStatFilterChange}
        />

        {/* Quick Access Card: Create Ticket & My Sent Tickets */}
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 sm:p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-xl">
            <div className="inline-flex items-center gap-2 text-[#104b98] dark:text-sky-400 text-xs font-semibold">
              <Inbox className="w-4 h-4" strokeWidth={1.5} />
              <span>আপনার হেল্পডেস্ক ইনবক্স</span>
              {unreadCount > 0 && (
                <span className="px-2 py-0.5 rounded-md bg-rose-600 text-white text-[11px] font-bold tabular-nums">
                  {toBengaliNumber(unreadCount)}টি নতুন উত্তর
                </span>
              )}
            </div>
            <h2 className="text-lg sm:text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
              আমার টিকেট ও সহায়তার স্ট্যাটাস
            </h2>
            <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 leading-relaxed">
              আপনার প্রেরিত সকল টিকেট, প্রতিনিধির উত্তর এবং ট্র্যাকিং দেখতে অথবা নতুন টিকেট পাঠাতে নিচের বাটনে ক্লিক করুন।
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <GlassButton
              type="button"
              onClick={() => navigate('/dashboard/support/tickets?view=list')}
              className="min-h-[42px] px-4 py-2 bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-900 dark:text-zinc-100 font-semibold rounded-[10px] text-xs sm:text-sm transition-colors cursor-pointer flex items-center gap-2"
             material="tinted" tint={0.5}>
              <MessageSquare className="w-4 h-4 text-[#104b98] dark:text-sky-400" strokeWidth={1.5} />
              <span className="tabular-nums">আমার টিকেট তালিকা ({toBengaliNumber(tickets.length)})</span>
            </GlassButton>

            <GlassButton
              type="button"
              onClick={() => navigate('/dashboard/support/tickets?view=create')}
              className="min-h-[42px] px-5 py-2 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] text-xs sm:text-sm transition-colors cursor-pointer flex items-center gap-2"
             material="tinted" tint={0.5}>
              <Plus className="w-4 h-4" strokeWidth={1.5} />
              <span>নতুন টিকেট তৈরি করুন</span>
            </GlassButton>
          </div>
        </div>

        {/* Support Categories Section */}
        <SupportCategoryGrid onSelectCategory={handleSelectCategory} />

        {/* Recent Active Tickets Quick View */}
        {tickets.length > 0 && (
          <div className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 p-4 sm:p-6 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
                  <span>সাম্প্রতিক প্রেরিত টিকেটসমূহ</span>
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  আপনার সাম্প্রতিক ওপেনকৃত বা আপডেট হওয়া টিকেটের তালিকা
                </p>
              </div>

              <GlassButton
                type="button"
                onClick={() => navigate('/dashboard/support/tickets?view=list')}
                className="text-xs font-semibold text-[#104b98] dark:text-sky-400 hover:underline flex items-center gap-1 cursor-pointer"
               tint={0.5}>
                <span>সব টিকেট দেখুন</span>
                <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
              </GlassButton>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {recentTickets.map((t) => {
                const statusInfo = STATUS_CONFIG[t.status] || STATUS_CONFIG.open;
                return (
                  <GlassButton
                    key={t.id}
                    type="button"
                    onClick={() => navigate(`/dashboard/support/tickets?view=list&ticket=${t.id}`)}
                    className="w-full text-left p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 hover:bg-zinc-100 dark:hover:bg-zinc-800/60 transition-colors cursor-pointer space-y-2 relative group"
                   material="tinted" tint={0.5}>
                    {t.unread_by_user && (
                      <span className="absolute top-3 right-3 w-2 h-2 rounded-full bg-rose-600" />
                    )}
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#104b98] dark:text-sky-400 font-semibold">
                      <span>#{t.ticket_number}</span>
                      <span className="text-zinc-500 dark:text-zinc-400 font-sans font-medium text-[10px]">
                        {t.category}
                      </span>
                    </div>
                    <h4 className="font-semibold text-xs sm:text-sm text-zinc-900 dark:text-zinc-100 line-clamp-1 group-hover:text-[#c2410c] dark:group-hover:text-orange-400 transition-colors">
                      {t.subject}
                    </h4>
                    <div className="flex items-center justify-between pt-2 border-t border-zinc-200 dark:border-zinc-800 text-[10px]">
                      <span className={`px-2 py-0.5 rounded-md border font-semibold ${statusInfo.badge}`}>
                        {statusInfo.label.split(' ')[0]}
                      </span>
                      <span className="text-[#104b98] dark:text-sky-400 font-semibold flex items-center gap-0.5">
                        দেখুন <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" strokeWidth={1.5} />
                      </span>
                    </div>
                  </GlassButton>
                );
              })}
            </div>
          </div>
        )}

        {/* Searchable Help Center & FAQ Section */}
        <div id="support-faq-section">
          <SupportFaqSection
            callCenterPhone={siteSettings.call_center_phone}
            callCenterPhoneSecondary={siteSettings.call_center_phone_secondary}
            callCenterHours={siteSettings.call_center_hours}
            onOpenCreateTicket={() => navigate('/dashboard/support/tickets?view=create')}
          />
        </div>
      </div>
    </DashboardLayout>
  );
}
