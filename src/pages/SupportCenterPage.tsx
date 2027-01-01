import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import DashboardLayout from '../components/dashboard/DashboardLayout';
import SEO from '../components/SEO';
import {
  Calendar,
  ChevronRight,
  Clock,
  Headphones,
  Mail,
  MessageCircle,
  Phone,
  Smartphone,
  Bot,
} from 'lucide-react';
import {
  DEFAULT_SITE_SETTINGS,
  getSiteSocialSettings,
  type SiteSocialSettings,
} from '../lib/siteSettingsService';
import { sanitizeExternalUrl, sanitizeHref } from '../lib/urlSafety';
import { triggerPushPromptOpportunity } from '../lib/webPushService';
import { GlassLayer } from '@/components/liquid-glass';

function SupportBotIllustration({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 150 116"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="sc_bot_body" x1="25" y1="20" x2="95" y2="108" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#DBEAFE" />
        </linearGradient>
        <linearGradient id="sc_bot_visor" x1="36" y1="42" x2="80" y2="70" gradientUnits="userSpaceOnUse">
          <stop stopColor="#072158" />
          <stop offset="1" stopColor="#1D4ED8" />
        </linearGradient>
      </defs>

      <path d="M104 28L111 20M112 34L121 31M110 42L118 44" stroke="#F59E0B" strokeWidth="2.8" strokeLinecap="round" />
      <path d="M27 52C27 30 41 16 58 16C75 16 89 30 89 52" stroke="#1D4ED8" strokeWidth="6" strokeLinecap="round" />
      <path
        d="M35 88C35 78 44 74 58 74C72 74 81 78 81 88V112H35V88Z"
        fill="url(#sc_bot_body)"
        stroke="#93C5FD"
        strokeWidth="2"
      />
      <circle cx="58" cy="94" r="6" fill="#2563EB" />
      <circle cx="58" cy="94" r="2.5" fill="#67E8F9" />
      <rect x="28" y="28" width="60" height="47" rx="19" fill="url(#sc_bot_body)" stroke="#93C5FD" strokeWidth="2" />
      <rect x="19" y="40" width="11" height="23" rx="5.5" fill="#1E40AF" />
      <rect x="86" y="40" width="11" height="23" rx="5.5" fill="#1E40AF" />
      <circle cx="24.5" cy="51.5" r="3" fill="#60A5FA" />
      <circle cx="91.5" cy="51.5" r="3" fill="#60A5FA" />
      <rect x="36" y="38" width="44" height="27" rx="10" fill="url(#sc_bot_visor)" />
      <path d="M46 50C47.5 47 51.5 47 53 50" stroke="#38BDF8" strokeWidth="3" strokeLinecap="round" />
      <path d="M63 50C64.5 47 68.5 47 70 50" stroke="#38BDF8" strokeWidth="3" strokeLinecap="round" />
      <path d="M52 58C55.5 61.5 60.5 61.5 64 58" stroke="#67E8F9" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M81 94C90 92 98 86 102 78" stroke="#BFDBFE" strokeWidth="8" strokeLinecap="round" />
      <rect x="97" y="64" width="16" height="16" rx="5" fill="#2563EB" stroke="#93C5FD" strokeWidth="1.5" />
      <path d="M104 64V55C104 52 109 52 109 55V64" fill="#3B82F6" stroke="#93C5FD" strokeWidth="1.5" />
    </svg>
  );
}

function TicketSupportIcon({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 56" fill="none" className={className} aria-hidden="true">
      <rect
        x="6"
        y="12"
        width="44"
        height="30"
        rx="7"
        transform="rotate(-12 6 12)"
        fill="url(#sc_ticket_grad)"
      />
      <path
        d="M22 25C22 20 26 16 31 16C36 16 40 20 40 25"
        stroke="#FFFFFF"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <rect x="20" y="24" width="3.5" height="6" rx="1.75" fill="#FFFFFF" />
      <rect x="38.5" y="24" width="3.5" height="6" rx="1.75" fill="#FFFFFF" />
      <circle cx="31" cy="27" r="3" fill="#BAE6FD" />
      <circle cx="48" cy="39" r="10" fill="#22C55E" stroke="#FFFFFF" strokeWidth="2.5" />
      <path d="M44 39L46.8 41.8L52.5 36" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      <defs>
        <linearGradient id="sc_ticket_grad" x1="6" y1="12" x2="50" y2="42" gradientUnits="userSpaceOnUse">
          <stop stopColor="#3B82F6" />
          <stop offset="1" stopColor="#104B98" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function LiveChatBubblesIcon({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 56" fill="none" className={className} aria-hidden="true">
      <rect x="6" y="10" width="32" height="22" rx="8" fill="#1D68F2" />
      <path d="M12 31L10 38L19 32" fill="#1D68F2" />
      <circle cx="16" cy="21" r="2" fill="#FFFFFF" />
      <circle cx="22" cy="21" r="2" fill="#FFFFFF" />
      <circle cx="28" cy="21" r="2" fill="#FFFFFF" />

      <rect x="24" y="22" width="32" height="22" rx="8" fill="#7C3AED" stroke="#FFFFFF" strokeWidth="2" />
      <path d="M48 43L52 49L42 44" fill="#7C3AED" />
      <circle cx="34" cy="33" r="1.8" fill="#FFFFFF" />
      <circle cx="40" cy="33" r="1.8" fill="#FFFFFF" />
      <circle cx="46" cy="33" r="1.8" fill="#FFFFFF" />

      <circle cx="53" cy="43" r="5" fill="#22C55E" stroke="#FFFFFF" strokeWidth="2" />
    </svg>
  );
}

function formatWhatsAppHref(rawValue: string): string {
  const trimmed = rawValue.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('880')) return `https://wa.me/${digits}`;
  if (digits.startsWith('01') && digits.length === 11) return `https://wa.me/88${digits}`;
  return `https://wa.me/${digits}`;
}

function formatWhatsAppDisplay(rawValue: string): string {
  const trimmed = rawValue.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    const digits = trimmed.replace(/\D/g, '');
    if (digits.startsWith('880') && digits.length >= 13) {
      return `0${digits.slice(2)}`;
    }
    return 'WhatsApp Chat';
  }
  return trimmed;
}

export default function SupportCenterPage() {
  const [siteSettings, setSiteSettings] = useState<SiteSocialSettings>(DEFAULT_SITE_SETTINGS);

  useEffect(() => {
    let active = true;

    const loadSettings = () => {
      getSiteSocialSettings()
        .then((data) => {
          if (active && data) {
            setSiteSettings(data);
          }
        })
        .catch(() => {});
    };

    loadSettings();
    triggerPushPromptOpportunity();
    window.addEventListener('bexo_site_settings_updated', loadSettings);
    return () => {
      active = false;
      window.removeEventListener('bexo_site_settings_updated', loadSettings);
    };
  }, []);

  const primaryPhone = siteSettings.call_center_phone?.trim() || '';
  const secondaryPhone = siteSettings.call_center_phone_secondary?.trim() || '';
  const whatsappRaw = siteSettings.call_center_whatsapp?.trim() || '';
  const whatsappHref = formatWhatsAppHref(whatsappRaw);
  const whatsappDisplay = formatWhatsAppDisplay(whatsappRaw);
  const supportEmail = (siteSettings.call_center_email?.trim() || '').replace(/[\r\n<>]/g, '');
  const facebookUrl = sanitizeExternalUrl(siteSettings.facebook_url, '');
  const supportHours = siteSettings.call_center_hours?.trim() || 'সকাল ৯:০০ টা - রাত ১১:০০ টা (প্রতিদিন)';
  const liveChatTarget = sanitizeHref(siteSettings.call_center_chat_url, '/dashboard/support/tickets');

  return (
    <DashboardLayout>
      <SEO
        title="সাপোর্ট সেন্টার | BexoBD Dropshipping Bangladesh"
        description="BexoBD Support Center: Hotline numbers, WhatsApp live chat, email support, Facebook page, and helpdesk tickets."
        path="/dashboard/support-center"
        noindex
      />

      <div className="max-w-3xl mx-auto space-y-3 font-sans">
        {/* Top Support Center Header */}
        <section className="rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 px-4 py-3.5 sm:px-5 sm:py-4" data-glass-host="">
          <GlassLayer tint={0.5} swell={false} />
          <div className="flex items-center gap-3 sm:gap-5">
            <div className="w-[78px] sm:w-[96px] shrink-0 flex items-center justify-center">
              <SupportBotIllustration className="w-full h-auto" />
            </div>

            <div className="min-w-0 flex-1 space-y-1">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100 leading-tight">
                Support Center
              </h1>
              <p className="text-xs sm:text-sm font-medium text-zinc-600 dark:text-zinc-400 leading-snug">
                We&apos;re Always Here to Help You
              </p>
            </div>

            <div className="hidden min-[360px]:flex items-center justify-center text-[#104b98]/30 dark:text-sky-400/30 shrink-0 pr-1">
              <Headphones className="w-11 h-11 sm:w-14 sm:h-14" strokeWidth={1.5} />
            </div>
          </div>
        </section>

        {/* Support Hours Card */}
        <section className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 sm:p-4" data-glass-host="">
          <GlassLayer tint={0.5} swell={false} />
          <div className="flex items-start gap-3">
            <span className="w-10 h-10 rounded-[8px] bg-[#104b98] text-white flex items-center justify-center shrink-0">
              <Clock className="w-5 h-5" strokeWidth={1.5} />
            </span>

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-bold text-sm sm:text-base text-zinc-900 dark:text-zinc-100">
                  সাপোর্ট সময়
                </h2>
                <span className="px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 text-[11px] font-semibold">
                  প্রতিদিন
                </span>
              </div>

              <div className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-zinc-800 dark:text-zinc-200">
                <Calendar className="w-4 h-4 text-[#104b98] dark:text-sky-400 shrink-0" strokeWidth={1.5} />
                <span>{supportHours}</span>
              </div>

              <p className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400">
                আপনার যেকোনো সমস্যা বা প্রশ্নের জন্য আমাদের সাপোর্ট টিম সবসময় প্রস্তুত।
              </p>
            </div>
          </div>
        </section>

        {/* AI Chatbot Assistant Highlight Card (New Option in Logged-In Support Box) */}
        <section className="rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-3.5 sm:p-4" data-glass-host="">
          <GlassLayer tint={0.5} swell={false} />
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-10 h-10 rounded-[8px] bg-[#c2410c] text-white flex items-center justify-center shrink-0">
                <Bot className="w-5 h-5" strokeWidth={1.5} />
              </span>
              <div className="min-w-0">
                <h3 className="font-bold text-xs sm:text-base text-zinc-900 dark:text-zinc-100 leading-snug">
                  AI চ্যাটবট অ্যাসিস্ট্যান্ট
                </h3>
                <p className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 leading-snug">
                  অর্ডার, ডেলিভারি বা রিসেলিং বিষয়ে যেকোনো প্রশ্ন করুন ২৪/৭।
                </p>
              </div>
            </div>

            <Link
              to="/ai-assistant"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 sm:px-4 sm:py-2.5 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold text-xs sm:text-sm transition-colors shrink-0"
            >
              <Headphones className="w-4 h-4 shrink-0" strokeWidth={1.5} />
              <span>এআই চ্যাট শুরু করুন</span>
              <ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
            </Link>
          </div>
        </section>

        {/* Direct Contact Channel Rows (Live Admin Settings) */}
        <div className="space-y-2.5">
          {primaryPhone && (
            <a
              href={`tel:${primaryPhone.replace(/[^\d+]/g, '')}`}
              className="flex items-center justify-between gap-2.5 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 rounded-xl px-3.5 py-3 sm:px-4 sm:py-3.5 transition-colors group"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-10 h-10 rounded-[8px] bg-[#c2410c] text-white flex items-center justify-center shrink-0">
                  <Phone className="w-[18px] h-[18px]" strokeWidth={1.5} />
                </span>
                <div className="min-w-0">
                  <div className="font-bold text-[13px] sm:text-[15px] text-zinc-900 dark:text-zinc-100 leading-snug">
                    হটলাইন নাম্বার
                  </div>
                  <div className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 truncate">
                    সরাসরি কথা বলুন আমাদের সাথে
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <span className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-[8px] bg-orange-50 dark:bg-orange-950/40 text-[#c2410c] dark:text-orange-400 font-semibold text-xs sm:text-sm tabular-nums">
                  <Phone className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                  <span>{primaryPhone}</span>
                </span>
                <ChevronRight className="w-4 h-4 text-zinc-400 group-hover:translate-x-0.5 transition-transform" strokeWidth={1.5} />
              </div>
            </a>
          )}

          {secondaryPhone && (
            <a
              href={`tel:${secondaryPhone.replace(/[^\d+]/g, '')}`}
              className="flex items-center justify-between gap-2.5 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 rounded-xl px-3.5 py-3 sm:px-4 sm:py-3.5 transition-colors group"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-10 h-10 rounded-[8px] bg-[#059669] text-white flex items-center justify-center shrink-0">
                  <Phone className="w-[18px] h-[18px]" strokeWidth={1.5} />
                </span>
                <div className="min-w-0">
                  <div className="font-bold text-[13px] sm:text-[15px] text-zinc-900 dark:text-zinc-100 leading-snug">
                    বিকল্প হটলাইন নাম্বার
                  </div>
                  <div className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 truncate">
                    প্রয়োজনে এই নাম্বারে যোগাযোগ করুন
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <span className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-[8px] bg-emerald-50 dark:bg-emerald-950/40 text-[#059669] dark:text-emerald-400 font-semibold text-xs sm:text-sm tabular-nums">
                  <Phone className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                  <span>{secondaryPhone}</span>
                </span>
                <ChevronRight className="w-4 h-4 text-zinc-400 group-hover:translate-x-0.5 transition-transform" strokeWidth={1.5} />
              </div>
            </a>
          )}

          {whatsappHref && (
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between gap-2.5 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 rounded-xl px-3.5 py-3 sm:px-4 sm:py-3.5 transition-colors group"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-10 h-10 rounded-[8px] bg-[#059669] text-white flex items-center justify-center shrink-0">
                  <MessageCircle className="w-5 h-5" strokeWidth={1.5} />
                </span>
                <div className="min-w-0">
                  <div className="font-bold text-[13px] sm:text-[15px] text-zinc-900 dark:text-zinc-100 leading-snug">
                    WhatsApp Live Chat
                  </div>
                  <div className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 truncate">
                    দ্রুত সমাধানের জন্য মেসেজ করুন
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <span className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-[8px] bg-emerald-50 dark:bg-emerald-950/40 text-[#059669] dark:text-emerald-400 font-semibold text-xs sm:text-sm tabular-nums">
                  <Smartphone className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                  <span>{whatsappDisplay}</span>
                </span>
                <ChevronRight className="w-4 h-4 text-zinc-400 group-hover:translate-x-0.5 transition-transform" strokeWidth={1.5} />
              </div>
            </a>
          )}

          {supportEmail && (
            <a
              href={`mailto:${supportEmail}`}
              className="flex items-center justify-between gap-2.5 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 rounded-xl px-3.5 py-3 sm:px-4 sm:py-3.5 transition-colors group"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-10 h-10 rounded-[8px] bg-[#104b98] text-white flex items-center justify-center shrink-0">
                  <Mail className="w-[18px] h-[18px]" strokeWidth={1.5} />
                </span>
                <div className="min-w-0">
                  <div className="font-bold text-[13px] sm:text-[15px] text-zinc-900 dark:text-zinc-100 leading-snug">
                    ইমেইল সাপোর্ট
                  </div>
                  <div className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 truncate">
                    আপনার সমস্যার বিস্তারিত লিখুন
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <span className="inline-flex items-center px-2.5 sm:px-3 py-1.5 rounded-[8px] bg-zinc-100 dark:bg-zinc-800 text-[#104b98] dark:text-sky-400 font-semibold text-[11px] sm:text-xs max-w-[155px] sm:max-w-none truncate">
                  {supportEmail}
                </span>
                <ChevronRight className="w-4 h-4 text-zinc-400 group-hover:translate-x-0.5 transition-transform" strokeWidth={1.5} />
              </div>
            </a>
          )}

          {facebookUrl && (
            <a
              href={facebookUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between gap-2.5 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 rounded-xl px-3.5 py-3 sm:px-4 sm:py-3.5 transition-colors group"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-10 h-10 rounded-[8px] bg-[#104b98] text-white flex items-center justify-center shrink-0">
                  <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M14 13.5h2.5l1-4H14v-2c0-1.03 0-2 2-2h1.5V2.14c-.326-.043-1.557-.14-2.857-.14C11.928 2 10 3.657 10 6.7v2.8H7v4h3V22h4v-8.5z" />
                  </svg>
                </span>
                <div className="min-w-0">
                  <div className="font-bold text-[13px] sm:text-[15px] text-zinc-900 dark:text-zinc-100 leading-snug">
                    অফিশিয়াল ফেসবুক পেজ
                  </div>
                  <div className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 truncate">
                    লাইক দিয়ে আমাদের সাথে থাকুন
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <span className="inline-flex items-center px-3 py-1.5 rounded-[8px] bg-zinc-100 dark:bg-zinc-800 text-[#104b98] dark:text-sky-400 font-semibold text-xs">
                  Facebook Page
                </span>
                <ChevronRight className="w-4 h-4 text-zinc-400 group-hover:translate-x-0.5 transition-transform" strokeWidth={1.5} />
              </div>
            </a>
          )}
        </div>

        {/* Support Ticket Highlight Card */}
        <section className="rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-3.5 sm:p-4" data-glass-host="">
          <GlassLayer tint={0.5} swell={false} />
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <TicketSupportIcon className="w-11 h-10 sm:w-12 sm:h-11 shrink-0" />
              <div className="min-w-0">
                <h3 className="font-bold text-xs sm:text-base text-zinc-900 dark:text-zinc-100 leading-snug">
                  সাপোর্ট টিকিট ওপেন করুন
                </h3>
                <p className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 leading-snug">
                  যে কোনো সমস্যা জানাতে ইনবক্স অ্যাপ এর মাধ্যমে টিকিট করুন।
                </p>
              </div>
            </div>

            <Link
              to="/dashboard/support/tickets?view=create"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 sm:px-4 sm:py-2.5 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold text-[11px] sm:text-xs transition-colors shrink-0"
            >
              <span>ইনবক্স অ্যাপ লাইভ</span>
              <ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
            </Link>
          </div>
        </section>

        {/* Live Chat Highlight Card */}
        <section className="rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-3.5 sm:p-4" data-glass-host="">
          <GlassLayer tint={0.5} swell={false} />
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <LiveChatBubblesIcon className="w-11 h-10 sm:w-12 sm:h-11 shrink-0" />
              <div className="min-w-0">
                <h3 className="font-bold text-xs sm:text-base text-zinc-900 dark:text-zinc-100 leading-snug">
                  লাইভ চ্যাট
                </h3>
                <p className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 leading-snug">
                  এখনই আমাদের সাথে চ্যাট করুন দ্রুত সমাধান পেতে।
                </p>
              </div>
            </div>

            {liveChatTarget.startsWith('http://') || liveChatTarget.startsWith('https://') ? (
              <a
                href={liveChatTarget}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 sm:px-4 sm:py-2.5 rounded-[10px] bg-[#104b98] hover:bg-[#0d3b7a] text-white font-semibold text-xs sm:text-sm transition-colors shrink-0"
              >
                <Headphones className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                <span>লাইভ চ্যাট</span>
                <ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
              </a>
            ) : (
              <Link
                to={liveChatTarget}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 sm:px-4 sm:py-2.5 rounded-[10px] bg-[#104b98] hover:bg-[#0d3b7a] text-white font-semibold text-xs sm:text-sm transition-colors shrink-0"
              >
                <Headphones className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                <span>লাইভ চ্যাট</span>
                <ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
              </Link>
            )}
          </div>
        </section>
      </div>
    </DashboardLayout>
  );
}
