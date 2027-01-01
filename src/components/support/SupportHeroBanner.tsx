import React from 'react';
import { HelpCircle, Headphones, Mail, MessageCircle, RefreshCw } from 'lucide-react';
import { SiteSocialSettings } from '../../lib/siteSettingsService';
import { toBengaliNumber } from '../../data/categoryCatalog';
import { safeOpenExternal, safeOpenMailto, sanitizeExternalUrl } from '../../lib/urlSafety';
import { GlassButton } from '@/components/liquid-glass';

interface SupportHeroBannerProps {
  siteSettings: SiteSocialSettings;
  unreadCount?: number;
  totalTickets?: number;
  loading?: boolean;
  onRefresh?: () => void;
  onLiveSupportClick: () => void;
  onFaqClick: () => void;
}

export default function SupportHeroBanner({
  siteSettings,
  unreadCount = 0,
  totalTickets = 0,
  loading = false,
  onRefresh,
  onLiveSupportClick,
  onFaqClick,
}: SupportHeroBannerProps) {
  const facebookUrl = sanitizeExternalUrl(siteSettings.facebook_url, '');
  const rawWhatsApp = siteSettings.call_center_whatsapp.trim();
  const supportEmail = siteSettings.call_center_email.trim();

  const handleFacebook = () => {
    if (!facebookUrl) return;
    safeOpenExternal(facebookUrl);
  };

  const handleWhatsApp = () => {
    if (!rawWhatsApp) return;
    if (rawWhatsApp.startsWith('http')) {
      safeOpenExternal(rawWhatsApp);
    } else {
      const cleanNumber = rawWhatsApp.replace(/\D/g, '');
      if (!cleanNumber) return;
      const fullNumber = cleanNumber.startsWith('88') ? cleanNumber : `88${cleanNumber}`;
      safeOpenExternal(
        `https://wa.me/${fullNumber}?text=${encodeURIComponent('Hello BexoBD Support, আমি একটি বিষয়ে সহায়তা চাই।')}`
      );
    }
  };

  const handleEmail = () => {
    if (!supportEmail) return;
    safeOpenMailto(supportEmail, 'BexoBD Support Request');
  };

  return (
    <section className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113]">
      <div className="px-4 pt-4 pb-4 sm:px-6 sm:pt-5 sm:pb-5 space-y-4">
        {/* Top Row */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 sm:gap-4 min-w-0 flex-1">
            <div className="relative w-12 h-12 sm:w-14 sm:h-14 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center shrink-0">
              <Headphones className="w-6 h-6 sm:w-7 sm:h-7 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
              <span className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-md bg-[#c2410c] text-white flex items-center justify-center">
                <MessageCircle className="w-3 h-3" strokeWidth={1.5} />
              </span>
            </div>

            <div className="min-w-0 flex-1">
              <h1 className="text-lg sm:text-2xl font-bold text-zinc-900 dark:text-white tracking-tight leading-tight">
                সাপোর্ট টিকেট হেল্পডেস্ক
              </h1>
              <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-0.5 leading-snug">
                আপনার যেকোনো সমস্যার সমাধান পেতে আমাদের সাথে যোগাযোগ করুন
              </p>
            </div>
          </div>

          {onRefresh && (
            <GlassButton
              type="button"
              onClick={onRefresh}
              disabled={loading}
              title="টিকেট তথ্য রিফ্রেশ করুন"
              aria-label="রিফ্রেশ করুন"
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0 flex items-center justify-center"
             material="tinted" tint={0.5}>
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-[#c2410c]' : ''}`} strokeWidth={1.5} />
            </GlassButton>
          )}
        </div>

        {/* Dynamic Quick Support Channel Strip */}
        <div className="bg-zinc-50/70 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 rounded-xl p-2">
          <div className="grid grid-flow-col auto-cols-fr gap-1 sm:gap-2">
            {facebookUrl && (
              <GlassButton
                type="button"
                onClick={handleFacebook}
                className="group flex flex-col items-center justify-center gap-1.5 py-2 px-1 rounded-[10px] hover:bg-white dark:hover:bg-zinc-800 transition-colors cursor-pointer min-h-[60px]"
               tint={0.5}>
                <span className="w-9 h-9 sm:w-10 sm:h-10 rounded-[10px] bg-[#1877F2] text-white flex items-center justify-center">
                  <svg className="w-4.5 h-4.5 fill-white" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
                  </svg>
                </span>
                <span className="text-[11px] sm:text-xs font-semibold text-zinc-700 dark:text-zinc-200 whitespace-nowrap">
                  Facebook
                </span>
              </GlassButton>
            )}

            {rawWhatsApp && (
              <GlassButton
                type="button"
                onClick={handleWhatsApp}
                className="group flex flex-col items-center justify-center gap-1.5 py-2 px-1 rounded-[10px] hover:bg-white dark:hover:bg-zinc-800 transition-colors cursor-pointer min-h-[60px]"
               tint={0.5}>
                <span className="w-9 h-9 sm:w-10 sm:h-10 rounded-[10px] bg-[#16A34A] text-white flex items-center justify-center">
                  <svg className="w-4.5 h-4.5 fill-white" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981z" />
                  </svg>
                </span>
                <span className="text-[11px] sm:text-xs font-semibold text-zinc-700 dark:text-zinc-200 whitespace-nowrap">
                  WhatsApp
                </span>
              </GlassButton>
            )}

            {supportEmail && (
              <GlassButton
                type="button"
                onClick={handleEmail}
                className="group flex flex-col items-center justify-center gap-1.5 py-2 px-1 rounded-[10px] hover:bg-white dark:hover:bg-zinc-800 transition-colors cursor-pointer min-h-[60px]"
               tint={0.5}>
                <span className="w-9 h-9 sm:w-10 sm:h-10 rounded-[10px] bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-[#c2410c] dark:text-orange-400 flex items-center justify-center">
                  <Mail className="w-4.5 h-4.5" strokeWidth={1.5} />
                </span>
                <span className="text-[11px] sm:text-xs font-semibold text-zinc-700 dark:text-zinc-200 whitespace-nowrap">
                  Email
                </span>
              </GlassButton>
            )}

            <GlassButton
              type="button"
              onClick={onLiveSupportClick}
              className="group relative flex flex-col items-center justify-center gap-1.5 py-2 px-1 rounded-[10px] hover:bg-white dark:hover:bg-zinc-800 transition-colors cursor-pointer min-h-[60px]"
             tint={0.5}>
              <span className="relative w-9 h-9 sm:w-10 sm:h-10 rounded-[10px] bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-400 flex items-center justify-center">
                <Headphones className="w-4.5 h-4.5" strokeWidth={1.5} />
                {(unreadCount > 0 || totalTickets > 0) && (
                  <span
                    className={`absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-md text-[10px] font-bold text-white flex items-center justify-center tabular-nums ${
                      unreadCount > 0 ? 'bg-[#e51b23]' : 'bg-[#c2410c]'
                    }`}
                  >
                    {toBengaliNumber(unreadCount > 0 ? unreadCount : totalTickets)}
                  </span>
                )}
              </span>
              <span className="text-[11px] sm:text-xs font-semibold text-zinc-700 dark:text-zinc-200 whitespace-nowrap">
                Live Support
              </span>
            </GlassButton>

            <GlassButton
              type="button"
              onClick={onFaqClick}
              className="group flex flex-col items-center justify-center gap-1.5 py-2 px-1 rounded-[10px] hover:bg-white dark:hover:bg-zinc-800 transition-colors cursor-pointer min-h-[60px]"
             tint={0.5}>
              <span className="w-9 h-9 sm:w-10 sm:h-10 rounded-[10px] bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 flex items-center justify-center">
                <HelpCircle className="w-4.5 h-4.5" strokeWidth={1.5} />
              </span>
              <span className="text-[11px] sm:text-xs font-semibold text-zinc-700 dark:text-zinc-200 whitespace-nowrap">
                FAQ
              </span>
            </GlassButton>
          </div>
        </div>
      </div>
    </section>
  );
}
