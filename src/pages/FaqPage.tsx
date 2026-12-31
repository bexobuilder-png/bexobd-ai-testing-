import React, { useEffect, useMemo, useState } from 'react';
import SEO from '../components/SEO';
import { buildDynamicFaqData } from '../data/faqData';
import { ROUTE_META_MAP, buildFaqSchemas, getFaqMetaDescription } from '../data/seoRoutes';
import DashboardLayout from '../components/dashboard/DashboardLayout';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import { useInPublicLayout } from '../components/PublicLayout';
import {
  Check,
  ChevronDown,
  Coins,
  Compass,
  CreditCard,
  HelpCircle,
  LayoutGrid,
  Mail,
  PackageCheck,
  Search,
  ShoppingBag,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  getCachedSiteSocialSettings,
  getDeliveryChargesSummary,
  getFormattedOfficeAddress,
  getSiteSocialSettings,
  getSupportHours,
  getWithdrawalPolicySummary,
  type SiteSocialSettings,
} from '../lib/siteSettingsService';
import bexoSupportAvatar from '../assets/images/bexo_support_avatar_1794866745235.jpg';
import { sanitizeExternalUrl, sanitizeHref } from '../lib/urlSafety';

function WhatsAppLogo({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M12 2.5C6.75 2.5 2.5 6.66 2.5 11.8C2.5 13.72 3.09 15.5 4.1 16.98L3.05 20.8L7.02 19.77C8.45 20.66 10.17 21.17 12 21.17C17.25 21.17 21.5 17 21.5 11.83C21.5 6.66 17.25 2.5 12 2.5Z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path
        d="M9.35 8.5C9.13 8.03 8.9 8.02 8.68 8.01H8.1C7.9 8.01 7.58 8.09 7.31 8.38C7.04 8.67 6.28 9.38 6.28 10.82C6.28 12.26 7.33 13.65 7.48 13.85C7.63 14.05 9.51 17.07 12.48 18.24C14.95 19.22 15.45 19.02 15.99 18.97C16.53 18.92 17.73 18.26 17.98 17.57C18.23 16.88 18.23 16.29 18.15 16.17C18.08 16.05 17.88 15.98 17.58 15.83C17.28 15.68 15.81 14.96 15.54 14.86C15.27 14.76 15.07 14.71 14.87 15.01C14.67 15.31 14.1 15.98 13.92 16.18C13.75 16.38 13.57 16.4 13.27 16.25C12.97 16.1 12.01 15.79 10.87 14.77C9.98 13.98 9.38 13 9.21 12.7C9.04 12.4 9.19 12.24 9.34 12.09C9.48 11.95 9.64 11.74 9.79 11.57C9.94 11.4 9.99 11.27 10.09 11.07C10.19 10.87 10.14 10.7 10.06 10.55C9.99 10.4 9.45 8.97 9.35 8.5Z"
        fill="currentColor"
      />
    </svg>
  );
}

const FAQ_ROW_ICONS = [
  LayoutGrid,
  CreditCard,
  Users,
  Coins,
  PackageCheck,
  Check,
  HelpCircle,
  ShoppingBag,
];

function renderFaqRowBadge(index: number) {
  const IconComp = FAQ_ROW_ICONS[index % FAQ_ROW_ICONS.length];
  return (
    <span className="w-9 h-9 rounded-[10px] bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
      <IconComp className="w-[18px] h-[18px]" strokeWidth={1.5} />
    </span>
  );
}

function formatWhatsAppUrl(rawPhone: string): string {
  const trimmed = rawPhone.trim();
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

export default function FaqPage() {
  const location = useLocation();
  const inPublicLayout = useInPublicLayout();
  const isDashboardRoute = location.pathname.startsWith('/dashboard');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [siteSettings, setSiteSettings] = useState<SiteSocialSettings>(() => getCachedSiteSocialSettings());
  const faqList = useMemo(() => buildDynamicFaqData(siteSettings), [siteSettings]);
  const [activeQuestionKey, setActiveQuestionKey] = useState<string | null>(() => faqList[0]?.q ?? null);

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
    window.addEventListener('bexo_site_settings_updated', loadSettings);
    window.addEventListener('bexo_delivery_settings_updated', loadSettings);
    return () => {
      active = false;
      window.removeEventListener('bexo_site_settings_updated', loadSettings);
      window.removeEventListener('bexo_delivery_settings_updated', loadSettings);
    };
  }, []);

  const deliveryCharges = getDeliveryChargesSummary(siteSettings);

  const filteredFaqs = faqList
    .map((faq, originalIndex) => ({
      ...faq,
      originalIndex,
    }))
    .filter((faq) => {
      const normalizedQuery = searchQuery.trim().toLowerCase();
      const matchesSearch =
        !normalizedQuery ||
        faq.q.toLowerCase().includes(normalizedQuery) ||
        faq.a.toLowerCase().includes(normalizedQuery);
      const matchesCategory =
        activeCategory === 'all' ||
        (activeCategory === 'delivery_orders'
          ? faq.category === 'delivery' || faq.category === 'products' || faq.category === 'orders'
          : faq.category === activeCategory);
      return matchesSearch && matchesCategory;
    });

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (filteredFaqs.length > 0) {
      const hasVisibleActive = filteredFaqs.some((item) => item.q === activeQuestionKey);
      if (!hasVisibleActive) {
        setActiveQuestionKey(filteredFaqs[0].q);
      }
    }
  };

  const categories = [
    { id: 'all', label: 'সকল প্রশ্ন', Icon: LayoutGrid },
    { id: 'general', label: 'সাধারণ তথ্য', Icon: Compass },
    { id: 'delivery_orders', label: 'অর্ডার ও ডেলিভারি', Icon: ShoppingBag },
    { id: 'payout', label: 'পেমেন্ট ও উইথড্র', Icon: Wallet },
  ];

  const whatsappHref = siteSettings.call_center_whatsapp
    ? sanitizeExternalUrl(formatWhatsAppUrl(siteSettings.call_center_whatsapp), '')
    : '';
  const emailHref = siteSettings.call_center_email ? sanitizeHref(`mailto:${siteSettings.call_center_email.trim()}`, '') : '';
  const supportTicketPath = isDashboardRoute
    ? sanitizeHref(siteSettings.call_center_chat_url, '/dashboard/support/tickets')
    : '/contact';

  const faqMeta = ROUTE_META_MAP['/faq'];

  const faqContent = (
    <>
      <SEO
        title={faqMeta.title}
        description={getFaqMetaDescription({
          deliveryDhaka: siteSettings.delivery_dhaka,
          deliverySubDhaka: siteSettings.delivery_sub_dhaka,
          deliveryOutside: siteSettings.delivery_outside,
        })}
        path={isDashboardRoute ? '/dashboard/faq' : '/faq'}
        lang={faqMeta.lang}
        noindex={isDashboardRoute}
        schema={isDashboardRoute ? undefined : buildFaqSchemas(faqList)}
      />

      <div className="max-w-3xl mx-auto space-y-5 font-sans">
        {/* Clean Editorial Header */}
        <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-5 py-5 sm:px-6 sm:py-6">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-[10px] bg-orange-50 dark:bg-orange-950/30 border border-orange-200/70 dark:border-orange-900/40 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
              <HelpCircle className="w-5 h-5" strokeWidth={1.5} />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <h1 className="text-xl sm:text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50 leading-tight">
                সাধারণ জিজ্ঞাসা
              </h1>
              <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                BexoBD সম্পর্কে আপনার যেকোনো প্রশ্নের উত্তর এখানে খুঁজে নিন।
              </p>
            </div>
          </div>
        </section>

        {/* Search Bar + Solid Terracotta Submit */}
        <form onSubmit={handleSearchSubmit} className="flex items-center gap-2">
          <div className="relative flex-1">
            <label htmlFor="faq-search-input" className="sr-only">
              আপনার প্রশ্নটি সার্চ করুন
            </label>
            <Search
              className="w-4 h-4 text-zinc-400 dark:text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              strokeWidth={1.5}
            />
            <input
              id="faq-search-input"
              type="text"
              placeholder="আপনার প্রশ্নটি সার্চ করুন..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-11 pl-10 pr-11 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs sm:text-sm font-medium focus:outline-none focus:border-[#c2410c] transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="সার্চ মুছুন"
                className="absolute right-0.5 top-1/2 -translate-y-1/2 w-11 h-11 rounded-[10px] text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-100 flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            )}
          </div>

          <button
            type="submit"
            className="h-11 px-5 sm:px-6 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold text-xs sm:text-sm transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
          >
            খুঁজুন
          </button>
        </form>

        {/* 4 Category Filter Tiles */}
        <div
          role="tablist"
          aria-label="সাধারণ জিজ্ঞাসার বিভাগ"
          className="grid grid-cols-2 sm:grid-cols-4 gap-2.5"
        >
          {categories.map(({ id, label, Icon }) => {
            const isActive = activeCategory === id;

            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveCategory(id)}
                className={`flex items-center sm:flex-col justify-start sm:justify-center gap-2 sm:gap-1.5 px-3 py-2.5 sm:py-3 min-h-[44px] rounded-[10px] border text-left sm:text-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] ${
                  isActive
                    ? 'bg-[#c2410c] text-white border-[#c2410c]'
                    : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 hover:border-zinc-300 dark:hover:border-zinc-700'
                }`}
              >
                <Icon
                  className={`w-4 h-4 sm:w-[18px] sm:h-[18px] shrink-0 ${
                    isActive ? 'text-white' : 'text-[#c2410c] dark:text-orange-400'
                  }`}
                  strokeWidth={1.5}
                />
                <span className="text-xs font-semibold leading-tight">{label}</span>
              </button>
            );
          })}
        </div>

        {/* FAQ Accordion Cards */}
        <div className="space-y-2.5">
          {filteredFaqs.length === 0 ? (
            <div className="p-8 text-center bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 text-xs sm:text-sm flex flex-col items-center justify-center gap-3">
              <div className="w-10 h-10 rounded-[10px] bg-zinc-100 dark:bg-zinc-800 text-[#c2410c] dark:text-orange-400 flex items-center justify-center">
                <HelpCircle className="w-5 h-5" strokeWidth={1.5} />
              </div>
              <span>আপনার সার্চ অনুযায়ী কোনো উত্তর পাওয়া যায়নি।</span>
              {searchQuery || activeCategory !== 'all' ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setActiveCategory('all');
                  }}
                  className="px-4 py-2 min-h-[44px] rounded-[10px] bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 font-semibold text-xs hover:border-[#c2410c] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
                >
                  সকল প্রশ্ন দেখুন
                </button>
              ) : null}
            </div>
          ) : (
            filteredFaqs.map((faq) => {
              const isOpen = activeQuestionKey === faq.q;

              return (
                <div
                  key={faq.q}
                  className={`bg-white dark:bg-zinc-900 border rounded-2xl overflow-hidden transition-colors ${
                    isOpen
                      ? 'border-zinc-300 dark:border-zinc-700'
                      : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
                  }`}
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setActiveQuestionKey(isOpen ? null : faq.q)}
                    className="w-full min-h-[44px] flex items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#c2410c]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {renderFaqRowBadge(faq.originalIndex)}
                      <span className="font-semibold text-zinc-900 dark:text-zinc-100 text-[13px] sm:text-[15px] leading-snug">
                        {faq.q}
                      </span>
                    </div>
                    <ChevronDown
                      className={`w-4 h-4 text-zinc-500 dark:text-zinc-400 transition-transform duration-200 shrink-0 ${
                        isOpen ? 'rotate-180 text-[#c2410c]' : ''
                      }`}
                      strokeWidth={1.5}
                    />
                  </button>

                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.2, ease: 'easeOut' }}
                        className="overflow-hidden"
                      >
                        <div className="mx-4 mb-4 p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200/80 dark:border-zinc-700/80 text-zinc-700 dark:text-zinc-300 text-xs sm:text-sm leading-relaxed">
                          {faq.a}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })
          )}
        </div>

        {/* Bottom Support Strip */}
        <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-4 py-4 sm:px-5 sm:py-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
            <div className="flex items-center gap-3.5 min-w-0">
              <img
                src={bexoSupportAvatar}
                alt="BexoBD Support"
                width={48}
                height={48}
                loading="lazy"
                className="w-12 h-12 rounded-xl object-cover border border-zinc-200 dark:border-zinc-700 shrink-0 bg-zinc-100"
              />
              <div className="min-w-0">
                <h2 className="font-bold text-sm text-zinc-900 dark:text-zinc-50 leading-snug">
                  আরও কোনো প্রশ্ন আছে?
                </h2>
                <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-snug">
                  আমাদের সাথে যোগাযোগ করুন
                </p>
                {supportTicketPath.startsWith('http') ? (
                  <a
                    href={supportTicketPath}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center min-h-[36px] text-xs font-semibold text-[#c2410c] dark:text-orange-400 hover:underline"
                  >
                    সাপোর্ট টিকেট খুলুন →
                  </a>
                ) : (
                  <Link
                    to={supportTicketPath}
                    className="inline-flex items-center min-h-[36px] text-xs font-semibold text-[#c2410c] dark:text-orange-400 hover:underline"
                  >
                    সাপোর্ট টিকেট খুলুন →
                  </Link>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end sm:justify-start gap-2 shrink-0">
              {whatsappHref && (
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 h-10 rounded-[10px] bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors"
                >
                  <WhatsAppLogo className="w-4 h-4" />
                  <span>WhatsApp</span>
                </a>
              )}

              {emailHref && (
                <a
                  href={emailHref}
                  className="inline-flex items-center gap-1.5 px-3.5 h-10 rounded-[10px] bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 hover:border-zinc-300 dark:hover:border-zinc-600 text-xs font-semibold transition-colors"
                >
                  <Mail className="w-4 h-4 text-zinc-600 dark:text-zinc-300" strokeWidth={1.5} />
                  <span>Email</span>
                </a>
              )}
            </div>
          </div>
        </section>

        {/* COD & Payout Quick Policy Overview */}
        {!isDashboardRoute && (
          <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-5 sm:p-6 space-y-4">
            <h2 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-zinc-50">
              ড্রপশিপিং, ক্যাশ অন ডেলিভারি (COD) ও প্রফিট পেমেন্টের সংক্ষিপ্ত নিয়মাবলী
            </h2>
            <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
              বেক্সো বিডি (BexoBD Dropshipping) প্ল্যাটফর্মে কোনো ইনভেস্টমেন্ট ছাড়াই অনলাইনে রিসেলিং ব্যবসা পরিচালনা করা যায়। নতুন রিসেলারের ট্রাস্ট ভেরিফিকেশনের জন্য প্রথম ২টি অর্ডারে ডেলিভারি চার্জ অগ্রিম দিতে হয় এবং ২টি সফল ডেলিভারির পর বিনা অগ্রিমে ৬৪ জেলায় COD ডেলিভারি সুবিধা চালু হয়।
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm">
              <div className="p-4 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700/80 space-y-1.5">
                <h3 className="font-semibold text-zinc-900 dark:text-zinc-100">
                  ডেলিভারি চার্জ ও একই দিনে বুকিং
                </h3>
                <p className="text-zinc-600 dark:text-zinc-300 leading-relaxed tabular-nums">
                  ঢাকা সিটিতে ডেলিভারি চার্জ {deliveryCharges.dhakaBn} টাকা (২৪-৪৮ ঘণ্টা), সাব-ঢাকা {deliveryCharges.subDhakaBn} টাকা ও ঢাকার বাইরে {deliveryCharges.outsideBn} টাকা (৪৮-৭২ ঘণ্টা)। প্রতিদিন বিকেল ৩টার মধ্যে কনফার্ম হওয়া অর্ডার একই দিনে কুরিয়ারে বুকিং হয়। পণ্য ত্রুটিপূর্ণ হলে সম্পূর্ণ অগ্রিম ডেলিভারি চার্জ ওয়ালেটে ফেরত দেওয়া হয়; পণ্য ঠিক থাকা সত্ত্বেও কারণ ছাড়া বাতিল/রিটার্ন হলে ডেলিভারি চার্জ কর্তন হবে।
                </p>
              </div>
              <div className="p-4 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700/80 space-y-1.5">
                <h3 className="font-semibold text-zinc-900 dark:text-zinc-100">
                  প্রফিট ওয়ালেট, উত্তোলন ও সাপোর্ট সময়
                </h3>
                <p className="text-zinc-600 dark:text-zinc-300 leading-relaxed tabular-nums">
                  কাস্টমার কুরিয়ারের সামনে পণ্য যাচাই করে নেওয়ার পর প্রফিট ওয়ালেটে যুক্ত হয়, যা বিকাশ, নগদ, রকেট বা ব্যাংকে উত্তোলনযোগ্য।{' '}
                  {getWithdrawalPolicySummary(siteSettings).minAmount ? `সর্বনিম্ন উইথড্র: ${getWithdrawalPolicySummary(siteSettings).minAmount}। ` : ''}
                  {getWithdrawalPolicySummary(siteSettings).feeText ? `উইথড্র ফি: ${getWithdrawalPolicySummary(siteSettings).feeText}। ` : ''}
                  {getWithdrawalPolicySummary(siteSettings).payoutTime ? `পেমেন্ট সময়: ${getWithdrawalPolicySummary(siteSettings).payoutTime}। ` : ''}
                  অফিস: {getFormattedOfficeAddress(siteSettings)} · সাপোর্ট: {getSupportHours(siteSettings)}।
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-4 text-xs sm:text-sm font-semibold pt-2 border-t border-zinc-200 dark:border-zinc-800">
              <Link
                to="/products"
                className="text-zinc-700 dark:text-zinc-300 hover:text-[#c2410c] dark:hover:text-orange-400 hover:underline inline-flex items-center min-h-[44px] px-1 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
              >
                পণ্যসমূহ দেখুন →
              </Link>
              <Link
                to="/services"
                className="text-zinc-700 dark:text-zinc-300 hover:text-[#c2410c] dark:hover:text-orange-400 hover:underline inline-flex items-center min-h-[44px] px-1 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
              >
                আমাদের সার্ভিস →
              </Link>
              <Link
                to="/terms"
                className="text-zinc-700 dark:text-zinc-300 hover:text-[#c2410c] dark:hover:text-orange-400 hover:underline inline-flex items-center min-h-[44px] px-1 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
              >
                ব্যবহারের শর্তাবলী →
              </Link>
              <Link
                to="/register"
                className="text-[#c2410c] dark:text-orange-400 hover:underline inline-flex items-center min-h-[44px] px-1 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
              >
                রেজিস্ট্রেশন করুন →
              </Link>
            </div>
          </section>
        )}
      </div>
    </>
  );

  if (isDashboardRoute) {
    return <DashboardLayout>{faqContent}</DashboardLayout>;
  }

  if (inPublicLayout) {
    return (
      <div className="w-full max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-10 pb-16">
        {faqContent}
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col font-sans w-full bg-[#fafaf9] dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 transition-colors duration-200">
      <Navbar />
      <main className="flex-grow w-full max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-10 pb-24">
        {faqContent}
      </main>
      <Footer />
    </div>
  );
}
