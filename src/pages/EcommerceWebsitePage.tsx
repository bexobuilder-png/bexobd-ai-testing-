import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Globe2,
  Smartphone,
  ShieldCheck,
  Headphones,
  Check,
  CheckCircle2,
  ShoppingCart,
  Play,
  ArrowRight,
  MessageCircle,
  Phone,
  Send,
  X,
  BellRing,
  PenLine,
  Clock,
  Loader2,
  Copy,
  MessageSquare,
  PackageOpen,
  XCircle,
  ShoppingBag
} from 'lucide-react';
import DashboardLayout from '../components/dashboard/DashboardLayout';
import { useAuth } from '../contexts/AuthContext';
import { toBengaliNumber } from '../data/categoryCatalog';
import bexoSupportAvatar from '../assets/images/bexo_support_avatar_1794866745235.jpg';
import { sanitizeExternalUrl, safeOpenExternal } from '../lib/urlSafety';
import {
  EcommercePackage,
  EcommercePageConfig,
  EcommerceWebsiteRequest,
  DEFAULT_ECOMMERCE_PAGE_CONFIG,
  getEcommercePackages,
  getEcommercePageConfig,
  getCachedEcommercePackages,
  getCachedEcommerceConfig,
  getMyEcommerceRequests,
  submitEcommerceOrderOrInquiry
} from '../lib/ecommerceWebsiteService';
import { getSiteSocialSettings, getSupportHours, SiteSocialSettings, DEFAULT_SITE_SETTINGS } from '../lib/siteSettingsService';
import { getPaymentMethods, PaymentMethod } from '../lib/videoPaymentService';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { GlassButton } from '@/components/liquid-glass';
import { GlassLayer } from '@/components/liquid-glass';

export default function EcommerceWebsitePage() {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const activeUserId = user?.id || profile?.id || '';
  const packagesSectionRef = useRef<HTMLDivElement | null>(null);

  const [packages, setPackages] = useState<EcommercePackage[]>(() => getCachedEcommercePackages());
  const [pageConfig, setPageConfig] = useState<EcommercePageConfig>(() => getCachedEcommerceConfig());
  const [siteSettings, setSiteSettings] = useState<SiteSocialSettings>(DEFAULT_SITE_SETTINGS);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [myRequests, setMyRequests] = useState<EcommerceWebsiteRequest[]>([]);
  const [loading, setLoading] = useState(true);

  // Order / Consultation Modal State
  const [modalMode, setModalMode] = useState<'order' | 'inquiry' | null>(null);
  const [selectedPackage, setSelectedPackage] = useState<EcommercePackage | null>(null);

  // Form State
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [shopName, setShopName] = useState('');
  const [preferredDomain, setPreferredDomain] = useState('');
  const [messageText, setMessageText] = useState('');
  const [paymentOption, setPaymentOption] = useState<'talk_later' | 'pay_now'>('talk_later');
  const [selectedMethodId, setSelectedMethodId] = useState('');
  const [senderNumber, setSenderNumber] = useState('');
  const [trxId, setTrxId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const showToast = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4500);
  };

  // Pre-fill profile details
  useEffect(() => {
    if (profile || user) {
      setCustomerName((prev) => prev || profile?.personal_name || '');
      setCustomerPhone((prev) => prev || profile?.whatsapp_number || profile?.mobile_number || '');
      setShopName((prev) => prev || profile?.business_name || '');
    }
  }, [profile, user]);

  const loadAllData = async (showSpinner = true) => {
    if (showSpinner) setLoading(true);
    try {
      const [pkgs, cfg, social, methods, reqs] = await Promise.all([
        getEcommercePackages(false),
        getEcommercePageConfig(false),
        getSiteSocialSettings(),
        getPaymentMethods().catch(() => []),
        activeUserId ? getMyEcommerceRequests(activeUserId) : Promise.resolve([])
      ]);
      setPackages(pkgs);
      setPageConfig(cfg);
      setSiteSettings(social);
      const activeMethods = (methods || []).filter((m) => m.is_active);
      setPaymentMethods(activeMethods);
      if (activeMethods.length > 0 && !selectedMethodId) {
        setSelectedMethodId(activeMethods[0].id);
      }
      setMyRequests(reqs);
    } catch (err) {
      console.error('Error loading ecommerce website page data:', err);
    } finally {
      if (showSpinner) setLoading(false);
    }
  };

  useEffect(() => {
    void loadAllData(true);

    const handleRefresh = () => void loadAllData(false);
    window.addEventListener('bexo_ecommerce_packages_updated', handleRefresh);
    window.addEventListener('bexo_ecommerce_config_updated', handleRefresh);
    window.addEventListener('bexo_ecommerce_requests_updated', handleRefresh);

    const channel = isSupabaseConfigured() && activeUserId
      ? supabase
          .channel(`user_ecommerce_requests_${activeUserId}`)
          .on(
            'postgres_changes',
            {
              event: '*',
              schema: 'public',
              table: 'premium_video_requests',
              filter: `user_id=eq.${activeUserId}`
            },
            () => {
              void getMyEcommerceRequests(activeUserId).then(setMyRequests);
            }
          )
          .subscribe()
      : null;

    return () => {
      window.removeEventListener('bexo_ecommerce_packages_updated', handleRefresh);
      window.removeEventListener('bexo_ecommerce_config_updated', handleRefresh);
      window.removeEventListener('bexo_ecommerce_requests_updated', handleRefresh);
      if (channel) supabase.removeChannel(channel);
    };
  }, [activeUserId]);

  const activePackages = useMemo(
    () => packages.filter((p) => p.is_active).sort((a, b) => a.sort_order - b.sort_order),
    [packages]
  );

  const startingPrice = useMemo(() => {
    if (pageConfig.hero_starting_price_override && pageConfig.hero_starting_price_override > 0) {
      return pageConfig.hero_starting_price_override;
    }
    if (activePackages.length > 0) {
      return Math.min(...activePackages.map((p) => p.price));
    }
    return 0;
  }, [activePackages, pageConfig.hero_starting_price_override]);

  // Contact links (Admin page override falls back to site social settings)
  const rawWhatsapp = pageConfig.whatsapp_number || siteSettings.call_center_whatsapp || siteSettings.call_center_phone || '';
  const whatsappUrl = rawWhatsapp
    ? sanitizeExternalUrl(
        rawWhatsapp.startsWith('http') ? rawWhatsapp : `https://wa.me/${rawWhatsapp.replace(/\D/g, '')}`,
        ''
      )
    : '';
  const messengerUrl = sanitizeExternalUrl(pageConfig.messenger_url || siteSettings.facebook_url, '');
  const callPhone = pageConfig.phone_number || siteSettings.call_center_phone || '';

  const selectedMethod = paymentMethods.find((m) => m.id === selectedMethodId) || paymentMethods[0];

  const openOrderModal = (pkg?: EcommercePackage) => {
    setSelectedPackage(pkg || activePackages[0] || null);
    setPaymentOption('talk_later');
    setSenderNumber('');
    setTrxId('');
    setMessageText('');
    setModalMode(pkg || activePackages.length > 0 ? 'order' : 'inquiry');
  };

  const openInquiryModal = () => {
    setSelectedPackage(null);
    setMessageText('');
    setModalMode('inquiry');
  };

  const handleHeroOrderClick = () => {
    if (activePackages.length > 0 && packagesSectionRef.current) {
      packagesSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      openInquiryModal();
    }
  };

  const handleDemoClick = () => {
    const safeDemo = sanitizeExternalUrl(pageConfig.demo_url, '');
    if (safeDemo) {
      safeOpenExternal(safeDemo);
    } else {
      openInquiryModal();
    }
  };

  const handleCopyNumber = (num: string, id: string) => {
    navigator.clipboard?.writeText(num);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerName.trim() || !customerPhone.trim()) {
      showToast('error', 'দয়া করে আপনার নাম এবং মোবাইল/হোয়াটসঅ্যাপ নম্বর দিন।');
      return;
    }
    if (modalMode === 'order' && paymentOption === 'pay_now') {
      if (!selectedMethod) {
        showToast('error', 'একটি পেমেন্ট মেথড নির্বাচন করুন।');
        return;
      }
      if (!senderNumber.trim() || !trxId.trim()) {
        showToast('error', 'সেন্ডার নম্বর এবং TrxID প্রদান করুন।');
        return;
      }
    }

    setSubmitting(true);
    try {
      const isOrder = modalMode === 'order' && selectedPackage;
      await submitEcommerceOrderOrInquiry({
        request_type: isOrder ? 'order' : 'inquiry',
        user_name: customerName,
        user_phone: customerPhone,
        user_email: profile?.email || user?.email || '',
        shop_name: shopName || profile?.business_name || 'BexoBD Reseller',
        package_id: selectedPackage?.id || '',
        package_name: selectedPackage?.name || 'ওয়েবসাইট বিষয়ে কথা বলার অনুরোধ',
        package_price: selectedPackage?.price || 0,
        preferred_domain: preferredDomain,
        message: messageText,
        payment_method:
          isOrder && paymentOption === 'pay_now' && selectedMethod
            ? selectedMethod.name
            : isOrder
            ? 'কথা বলে পেমেন্ট'
            : 'পরামর্শ / কলব্যাক',
        payment_number: isOrder && paymentOption === 'pay_now' && selectedMethod ? selectedMethod.number : 'N/A',
        sender_number: isOrder && paymentOption === 'pay_now' ? senderNumber : 'N/A',
        trx_id: isOrder && paymentOption === 'pay_now' ? trxId : 'N/A'
      });

      setModalMode(null);
      showToast(
        'success',
        isOrder
          ? 'আপনার ই-কমার্স ওয়েবসাইট অর্ডার সফলভাবে জমা হয়েছে! অ্যাডমিন শীঘ্রই যোগাযোগ করবেন।'
          : 'আপনার কথা বলার অনুরোধ সফলভাবে পাঠানো হয়েছে! অ্যাডমিন শীঘ্রই যোগাযোগ করবেন।'
      );
      if (activeUserId) {
        const updated = await getMyEcommerceRequests(activeUserId);
        setMyRequests(updated);
      }
    } catch (err: any) {
      showToast('error', err?.message || 'অনুরোধ জমা দিতে সমস্যা হয়েছে।');
    } finally {
      setSubmitting(false);
    }
  };

  const getPackageThemeClasses = (pkg: EcommercePackage) => {
    if (pkg.is_popular || pkg.color_theme === 'red') {
      return {
        card: 'border-2 border-[#c2410c] z-10',
        headerBg: 'bg-[#c2410c]',
        priceColor: 'text-[#c2410c] dark:text-orange-400',
        checkColor: 'text-emerald-600 dark:text-emerald-400',
        btnBg: 'bg-[#c2410c] hover:bg-[#9a3412]'
      };
    }
    if (pkg.color_theme === 'emerald') {
      return {
        card: 'border border-zinc-200 dark:border-zinc-800',
        headerBg: 'bg-emerald-700',
        priceColor: 'text-emerald-700 dark:text-emerald-400',
        checkColor: 'text-emerald-600 dark:text-emerald-400',
        btnBg: 'bg-emerald-700 hover:bg-emerald-800'
      };
    }
    if (pkg.color_theme === 'purple') {
      return {
        card: 'border border-zinc-200 dark:border-zinc-800',
        headerBg: 'bg-zinc-900 dark:bg-zinc-800',
        priceColor: 'text-zinc-900 dark:text-white',
        checkColor: 'text-emerald-600 dark:text-emerald-400',
        btnBg: 'bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-800 dark:hover:bg-zinc-700'
      };
    }
    return {
      card: 'border border-zinc-200 dark:border-zinc-800',
      headerBg: 'bg-[#104b98]',
      priceColor: 'text-[#104b98] dark:text-sky-400',
      checkColor: 'text-emerald-600 dark:text-emerald-400',
      btnBg: 'bg-[#104b98] hover:bg-[#0c3a78]'
    };
  };

  const stepIcons = [MessageCircle, PenLine, Check, Check];
  const stepStyles = [
    'bg-[#104b98] text-white',
    'bg-zinc-100 text-[#104b98] border border-zinc-200 dark:bg-zinc-900 dark:text-sky-400 dark:border-zinc-800',
    'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
    'bg-emerald-700 text-white'
  ];

  const packageGridClass =
    activePackages.length === 1
      ? 'grid grid-cols-1 max-w-xs mx-auto gap-3'
      : activePackages.length === 2
      ? 'grid grid-cols-2 max-w-2xl mx-auto gap-2.5 sm:gap-5 items-stretch'
      : 'grid grid-cols-3 gap-1.5 min-[380px]:gap-2 sm:gap-4 items-stretch';

  return (
    <DashboardLayout>
      <div className="w-full max-w-[1040px] mx-auto space-y-3 sm:space-y-5 pb-8">
        {/* Toast Notification */}
        {toast && (
          <div
            className={`fixed bottom-20 lg:bottom-6 right-4 sm:right-6 z-50 px-4 py-3 rounded-2xl shadow-xl border flex items-center gap-2.5 text-xs sm:text-sm font-bold animate-in fade-in slide-in-from-bottom-2 ${
              toast.type === 'success'
                ? 'bg-emerald-900 text-white border-emerald-700'
                : 'bg-rose-900 text-white border-rose-700'
            }`}
          >
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
            ) : (
              <XCircle className="w-4 h-4 text-rose-300 shrink-0" />
            )}
            <span>{toast.text}</span>
          </div>
        )}

        {/* ================================================================= */}
        {/* 1. COMPACT HERO BANNER + TWO ACTION BUTTONS                       */}
        {/* ================================================================= */}
        <section className="space-y-3">
          <div className="rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 px-3.5 py-4 sm:p-6 md:p-7">
            <div className="mb-2">
              <span className="inline-flex items-center px-2.5 sm:px-3 py-0.5 sm:py-1 rounded-md bg-[#c2410c] text-white text-[10px] sm:text-xs font-bold">
                {pageConfig.hero_badge || DEFAULT_ECOMMERCE_PAGE_CONFIG.hero_badge}
              </span>
            </div>

            <div className="grid grid-cols-12 gap-2 sm:gap-6 items-center">
              <div className="col-span-6 sm:col-span-7 min-w-0">
                <h1 className="text-[15px] min-[360px]:text-[16px] min-[400px]:text-[18px] sm:text-3xl lg:text-[34px] font-bold text-zinc-900 dark:text-white leading-[1.2] tracking-tight">
                  {pageConfig.hero_title_prefix}{' '}
                  <span className="text-[#c2410c]">{pageConfig.hero_title_highlight}</span>
                  <br />
                  <span className="text-[#c2410c]">{pageConfig.hero_subtitle_line1}</span>
                  <br />
                  <span className="text-[#c2410c]">{pageConfig.hero_subtitle_highlight}</span>
                  <br />
                  {startingPrice > 0 ? (
                    <span className="inline-flex flex-wrap items-center gap-1.5 mt-1">
                      <span>মাত্র</span>
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#c2410c] text-white text-[13px] min-[380px]:text-[14px] sm:text-2xl font-bold leading-none tabular-nums">
                        ৳{toBengaliNumber(startingPrice.toLocaleString('en-US'))}
                      </span>
                      <span>টাকায় তৈরি করুন</span>
                    </span>
                  ) : (
                    <span className="inline-block mt-1 text-[#104b98] dark:text-sky-400">
                      নিজের ব্র্যান্ডে তৈরি করুন
                    </span>
                  )}
                </h1>

                <p className="text-[10px] sm:text-sm text-zinc-600 dark:text-zinc-400 leading-[1.45] mt-2 font-medium">
                  {pageConfig.hero_description}
                </p>
              </div>

              {/* Right Compact Laptop + Smartphone Store Visual */}
              <div className="col-span-6 sm:col-span-5 flex items-center justify-end">
                <div className="relative w-full max-w-[170px] min-[380px]:max-w-[195px] sm:max-w-[300px] pt-2 pb-1">
                  {/* Laptop Frame */}
                  <div className="bg-zinc-900 rounded-t-lg sm:rounded-t-xl p-[3px] sm:p-1.5 border border-zinc-700 mr-5 min-[380px]:mr-6 sm:mr-10 ml-2">
                    <div className="bg-white dark:bg-zinc-950 rounded-md sm:rounded-lg overflow-hidden border border-zinc-200 dark:border-zinc-800">
                      <div className="flex items-center justify-between px-1.5 py-0.5 sm:px-2 sm:py-1 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800">
                        <div className="flex items-center gap-1 min-w-0">
                          <ShoppingCart className="w-2 h-2 sm:w-3 sm:h-3 text-[#c2410c] shrink-0" strokeWidth={1.5} />
                          <span className="text-[6.5px] sm:text-[9px] font-bold text-zinc-800 dark:text-zinc-200 truncate">
                            {profile?.business_name || 'Your Store'}
                          </span>
                        </div>
                        <div className="flex gap-0.5 shrink-0">
                          <span className="w-1 h-1 sm:w-1.5 sm:h-1.5 rounded-full bg-zinc-300 dark:bg-zinc-600" />
                          <span className="w-1 h-1 sm:w-1.5 sm:h-1.5 rounded-full bg-zinc-300 dark:bg-zinc-600" />
                          <span className="w-1 h-1 sm:w-1.5 sm:h-1.5 rounded-full bg-zinc-300 dark:bg-zinc-600" />
                        </div>
                      </div>

                      <div className="bg-[#104b98] px-1.5 py-1.5 sm:p-2.5 text-white flex items-center justify-between gap-1">
                        <div className="min-w-0">
                          <p className="text-[7px] sm:text-[10px] font-bold leading-tight">Best Products</p>
                          <p className="text-[6px] sm:text-[9px] text-sky-100 font-medium leading-tight">Best Price</p>
                          <span className="inline-block mt-0.5 sm:mt-1 px-1.5 py-[1px] rounded bg-[#c2410c] text-[5.5px] sm:text-[7.5px] font-bold">
                            Shop Now
                          </span>
                        </div>
                        <div className="w-7 h-7 sm:w-11 sm:h-10 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
                          <ShoppingCart className="w-4 h-4 sm:w-6 sm:h-6 text-white" strokeWidth={1.5} />
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-1 p-1 sm:p-1.5 bg-zinc-50 dark:bg-zinc-900">
                        <div className="bg-white dark:bg-zinc-800 rounded p-0.5 sm:p-1 flex items-center justify-center border border-zinc-200 dark:border-zinc-700 h-5 sm:h-8">
                          <Headphones className="w-2.5 h-2.5 sm:w-4 sm:h-4 text-zinc-700 dark:text-zinc-300" strokeWidth={1.5} />
                        </div>
                        <div className="bg-white dark:bg-zinc-800 rounded p-0.5 sm:p-1 flex items-center justify-center border border-zinc-200 dark:border-zinc-700 h-5 sm:h-8">
                          <PackageOpen className="w-2.5 h-2.5 sm:w-4 sm:h-4 text-[#c2410c]" strokeWidth={1.5} />
                        </div>
                        <div className="bg-white dark:bg-zinc-800 rounded p-0.5 sm:p-1 flex items-center justify-center border border-zinc-200 dark:border-zinc-700 h-5 sm:h-8">
                          <ShoppingBag className="w-2.5 h-2.5 sm:w-4 sm:h-4 text-emerald-600" strokeWidth={1.5} />
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="h-1.5 sm:h-2 bg-zinc-300 dark:bg-zinc-700 rounded-b-lg mr-2 sm:mr-5" />

                  {/* Overlapping Compact Mobile App Frame */}
                  <div className="absolute right-0 -bottom-0.5 w-[50px] min-[380px]:w-[58px] sm:w-[96px] bg-zinc-900 rounded-lg sm:rounded-xl p-[2.5px] sm:p-1 border border-zinc-700">
                    <div className="bg-white dark:bg-zinc-950 rounded-md sm:rounded-lg overflow-hidden">
                      <div className="px-1 py-0.5 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex items-center gap-0.5">
                        <ShoppingCart className="w-1.5 h-1.5 sm:w-2.5 sm:h-2.5 text-[#c2410c]" strokeWidth={1.5} />
                        <span className="text-[5px] sm:text-[7.5px] font-bold text-zinc-700 dark:text-zinc-200 truncate">Your Store</span>
                      </div>
                      <div className="bg-[#104b98] p-1 sm:p-1.5 text-white">
                        <p className="text-[5.5px] sm:text-[8px] font-bold leading-tight">Best Products</p>
                        <span className="inline-block mt-0.5 px-1 py-[1px] rounded bg-[#c2410c] text-[4.5px] sm:text-[6.5px] font-bold">
                          Shop Now
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-0.5 p-0.5 sm:p-1 bg-zinc-50 dark:bg-zinc-900">
                        <div className="h-4 sm:h-6 rounded bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center">
                          <Headphones className="w-2 h-2 sm:w-3 sm:h-3 text-zinc-600 dark:text-zinc-300" strokeWidth={1.5} />
                        </div>
                        <div className="h-4 sm:h-6 rounded bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center">
                          <ShoppingBag className="w-2 h-2 sm:w-3 sm:h-3 text-[#c2410c]" strokeWidth={1.5} />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Centered Side-by-Side CTA Buttons Below Hero */}
          <div className="grid grid-cols-2 gap-2.5 sm:gap-4 max-w-[330px] sm:max-w-md mx-auto">
            <GlassButton
              type="button"
              onClick={handleHeroOrderClick}
              className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 sm:px-5 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white font-bold text-[11px] min-[380px]:text-xs sm:text-sm transition-colors cursor-pointer"
             material="tinted" tint={0.5}>
              <ShoppingCart className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" strokeWidth={1.5} />
              <span className="truncate">এখনই অর্ডার করুন</span>
            </GlassButton>
            <GlassButton
              type="button"
              onClick={handleDemoClick}
              className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 sm:px-5 rounded-[10px] bg-white dark:bg-[#111113] hover:bg-zinc-50 dark:hover:bg-zinc-900 text-[#104b98] dark:text-sky-400 border border-zinc-200 dark:border-zinc-800 font-bold text-[11px] min-[380px]:text-xs sm:text-sm transition-colors cursor-pointer"
             material="tinted" tint={0.5}>
              <span className="w-4 h-4 rounded-md bg-[#104b98] text-white flex items-center justify-center shrink-0">
                <Play className="w-2 h-2 fill-current ml-0.5" />
              </span>
              <span className="truncate">{pageConfig.demo_url ? 'ডেমো দেখুন' : 'বিস্তারিত জানুন'}</span>
            </GlassButton>
          </div>
        </section>

        {/* ================================================================= */}
        {/* 2. 4-COLUMN TRUST FEATURE STRIP                                   */}
        {/* ================================================================= */}
        <section className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl py-3 px-1.5 sm:p-4" data-glass-host="">
          <GlassLayer tint={0.5} swell={false} />
          <div className="grid grid-cols-4 divide-x divide-zinc-200 dark:divide-zinc-800">
            <div className="flex flex-col items-center text-center gap-1.5 px-1 sm:px-2">
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-[8px] bg-zinc-100 dark:bg-zinc-900 text-[#104b98] dark:text-sky-400 flex items-center justify-center shrink-0">
                <Globe2 className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={1.5} />
              </div>
              <span className="text-[9.5px] sm:text-xs font-bold text-zinc-800 dark:text-zinc-100 leading-tight">
                আধুনিক ওয়েবসাইট
              </span>
            </div>
            <div className="flex flex-col items-center text-center gap-1.5 px-1 sm:px-2">
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-[8px] bg-zinc-100 dark:bg-zinc-900 text-[#104b98] dark:text-sky-400 flex items-center justify-center shrink-0">
                <Smartphone className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={1.5} />
              </div>
              <span className="text-[9.5px] sm:text-xs font-bold text-zinc-800 dark:text-zinc-100 leading-tight">
                মোবাইল অ্যাপ সাপোর্ট
              </span>
            </div>
            <div className="flex flex-col items-center text-center gap-1.5 px-1 sm:px-2">
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-[8px] bg-zinc-100 dark:bg-zinc-900 text-[#104b98] dark:text-sky-400 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={1.5} />
              </div>
              <span className="text-[9.5px] sm:text-xs font-bold text-zinc-800 dark:text-zinc-100 leading-tight">
                নিরাপদ ও বিশ্বস্ত সেবা
              </span>
            </div>
            <div className="flex flex-col items-center text-center gap-1.5 px-1 sm:px-2">
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-[8px] bg-zinc-100 dark:bg-zinc-900 text-[#104b98] dark:text-sky-400 flex items-center justify-center shrink-0">
                <Headphones className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={1.5} />
              </div>
              <span className="text-[9.5px] sm:text-xs font-bold text-zinc-800 dark:text-zinc-100 leading-tight">
                {getSupportHours(siteSettings)}
              </span>
            </div>
          </div>
        </section>

        {/* ================================================================= */}
        {/* 3. WHY MOBILE APP MATTERS                                         */}
        {/* ================================================================= */}
        <section className="space-y-2.5 pt-2">
          <div className="px-1">
            <span className="inline-flex items-center px-3 py-1 rounded-md bg-[#104b98] text-white text-xs sm:text-sm font-bold">
              {pageConfig.why_app_title}
            </span>
          </div>

          <div className="rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-3.5 sm:p-6">
            <div className="grid grid-cols-12 gap-3 sm:gap-6 items-center">
              <div className="col-span-5 flex justify-center">
                <div className="relative w-full max-w-[140px] sm:max-w-[230px] bg-[#104b98] rounded-xl p-2 sm:p-3.5 border-2 border-zinc-900 dark:border-zinc-700">
                  <div className="w-8 sm:w-12 h-1 bg-white/30 rounded-full mx-auto mb-2 sm:mb-3" />

                  <div className="bg-white dark:bg-zinc-900 rounded-lg p-2 sm:p-3 border border-zinc-200 dark:border-zinc-800 my-1.5 sm:my-2.5">
                    <div className="flex items-center gap-1 sm:gap-1.5 mb-0.5">
                      <BellRing className="w-3 h-3 sm:w-4 sm:h-4 text-[#c2410c] shrink-0" strokeWidth={1.5} />
                      <p className="text-[9.5px] min-[380px]:text-[10.5px] sm:text-sm font-bold text-zinc-900 dark:text-white truncate">
                        নতুন প্রোডাক্ট
                      </p>
                    </div>
                    <p className="text-[8px] min-[380px]:text-[9px] sm:text-xs font-medium text-zinc-600 dark:text-zinc-400 leading-tight">
                      আপনার পছন্দের পণ্য এখন ২০% ছাড়
                    </p>
                  </div>
                </div>
              </div>

              <div className="col-span-7 space-y-2 sm:space-y-3">
                {pageConfig.why_app_points.map((point, idx) => (
                  <div key={`why-pt-${idx}`} className="flex items-start gap-2 sm:gap-2.5">
                    <div className="w-4 h-4 sm:w-5 sm:h-5 rounded-md bg-[#104b98] text-white flex items-center justify-center shrink-0 mt-0.5">
                      <Check className="w-2.5 h-2.5 sm:w-3 sm:h-3" strokeWidth={2.2} />
                    </div>
                    <p className="text-[10px] sm:text-sm font-medium text-zinc-800 dark:text-zinc-200 leading-snug">
                      {point}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* ================================================================= */}
        {/* 4. PACKAGES SECTION                                               */}
        {/* ================================================================= */}
        <section ref={packagesSectionRef} className="pt-2 space-y-3 sm:space-y-4">
          <div className="text-center">
            <h2 className="inline-flex items-center px-4 sm:px-6 py-1.5 rounded-md bg-[#104b98] text-white text-xs sm:text-base font-bold">
              {pageConfig.packages_section_title}
            </h2>
          </div>

          {loading ? (
            <div className="grid grid-cols-3 gap-2 sm:gap-4">
              {Array.from({ length: 3 }).map((_, idx) => (
                <div
                  key={`pkg-skel-${idx}`}
                  className="h-44 sm:h-72 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              ))}
            </div>
          ) : activePackages.length === 0 ? (
            <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-6 sm:p-10 text-center space-y-3">
              <div className="w-12 h-12 rounded-[10px] bg-zinc-100 dark:bg-zinc-900 text-[#104b98] dark:text-sky-400 flex items-center justify-center mx-auto">
                <PackageOpen className="w-6 h-6" strokeWidth={1.5} />
              </div>
              <h3 className="text-sm sm:text-lg font-bold text-zinc-900 dark:text-white">
                এখনো কোনো ওয়েবসাইট প্যাকেজ প্রকাশ করা হয়নি
              </h3>
              <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 max-w-md mx-auto">
                অ্যাডমিন প্যানেল থেকে প্যাকেজ আপলোড করার সাথে সাথে এখানে প্রদর্শিত হবে। কাস্টম ওয়েবসাইট বা অ্যাপের জন্য কথা বলুন।
              </p>
              <GlassButton
                type="button"
                onClick={openInquiryModal}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs sm:text-sm font-bold cursor-pointer transition-colors"
               material="tinted" tint={0.5}>
                <MessageSquare className="w-4 h-4" strokeWidth={1.5} />
                <span>ওয়েবসাইটের বিষয়ে কথা বলুন</span>
              </GlassButton>
            </div>
          ) : (
            <div className={packageGridClass}>
              {activePackages.map((pkg) => {
                const theme = getPackageThemeClasses(pkg);
                const ribbonText = pkg.badge_text || (pkg.is_popular ? 'সবচেয়ে জনপ্রিয়' : '');
                const nameParts = pkg.name.includes('—')
                  ? pkg.name.split('—').map((s) => s.trim())
                  : null;

                return (
                  <div
                    key={pkg.id}
                    className={`relative bg-white dark:bg-[#111113] rounded-xl overflow-hidden flex flex-col transition-colors ${theme.card}`}
                  >
                    {ribbonText && (
                      <div className="px-2 py-0.5 bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[9px] sm:text-[10px] font-bold text-center border-b border-amber-200 dark:border-amber-900/50">
                        {ribbonText}
                      </div>
                    )}

                    <div className={`${theme.headerBg} text-white py-2 sm:py-2.5 px-2 sm:px-4 text-center min-h-[38px] sm:min-h-[54px] flex flex-col items-center justify-center`}>
                      {nameParts && nameParts.length >= 2 ? (
                        <>
                          <span className="text-[7px] sm:text-[10px] font-bold uppercase tracking-wider opacity-90 leading-tight">
                            {nameParts[0]}
                          </span>
                          <h3 className="text-[10px] sm:text-base font-bold tracking-tight leading-tight">
                            {nameParts.slice(1).join(' — ')}
                          </h3>
                        </>
                      ) : (
                        <h3 className="text-[10px] sm:text-base font-bold tracking-tight leading-tight">
                          {pkg.name}
                        </h3>
                      )}
                    </div>

                    <div className="px-2 py-2.5 sm:p-4 flex-1 flex flex-col">
                      <div className="text-center pb-2 sm:pb-2.5 mb-2 sm:mb-2.5 border-b border-zinc-100 dark:border-zinc-800">
                        <div className={`text-sm min-[380px]:text-base sm:text-3xl font-bold leading-none tabular-nums ${theme.priceColor}`}>
                          ৳ {toBengaliNumber(pkg.price.toLocaleString('en-US'))}
                        </div>
                        {pkg.original_price && pkg.original_price > pkg.price && (
                          <div className="text-[9px] sm:text-xs text-zinc-400 line-through font-medium mt-1 tabular-nums">
                            ৳ {toBengaliNumber(pkg.original_price.toLocaleString('en-US'))}
                          </div>
                        )}
                      </div>

                      <ul className="space-y-1.5 sm:space-y-2 mb-3 sm:mb-4 flex-1">
                        {pkg.features.map((feat, fIdx) => (
                          <li
                            key={`${pkg.id}-feat-${fIdx}`}
                            className="flex items-start gap-1 sm:gap-1.5 text-[8.5px] sm:text-xs font-medium text-zinc-700 dark:text-zinc-200 leading-tight"
                          >
                            <Check className={`w-2.5 h-2.5 sm:w-3.5 sm:h-3.5 shrink-0 mt-[1px] ${theme.checkColor}`} strokeWidth={2} />
                            <span>{feat}</span>
                          </li>
                        ))}
                      </ul>

                      <GlassButton
                        type="button"
                        onClick={() => navigate(`/dashboard/ecommerce-website/package/${pkg.id}`)}
                        className={`w-full py-2 sm:py-2.5 px-2 sm:px-4 rounded-[10px] text-white font-bold text-[9px] sm:text-sm flex items-center justify-center gap-1 transition-colors cursor-pointer ${theme.btnBg}`}
                       tint={0.5}>
                        <span className="truncate">{pkg.button_text || 'অর্ডার করুন'}</span>
                        <ArrowRight className="w-3 h-3 sm:w-4 sm:h-4 shrink-0" strokeWidth={1.5} />
                      </GlassButton>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* ================================================================= */}
        {/* 5. HOW TO ORDER — 4-STEP BAR                                      */}
        {/* ================================================================= */}
        <section className="space-y-2.5 pt-2">
          <div className="px-1">
            <span className="inline-flex items-center px-3 py-1 rounded-md bg-[#104b98] text-white text-xs sm:text-sm font-bold">
              {pageConfig.steps_section_title}
            </span>
          </div>

          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3 sm:p-5">
            <div className="flex items-start justify-between gap-1 sm:gap-2">
              {pageConfig.steps.map((stepText, idx) => {
                const StepIcon = stepIcons[idx % stepIcons.length];
                return (
                  <React.Fragment key={`step-${idx}`}>
                    <div className="flex-1 min-w-0 flex flex-col items-center text-center px-0.5">
                      <div className="flex items-center justify-center gap-1 mb-1">
                        <span className="text-[11px] sm:text-sm font-bold text-zinc-900 dark:text-white tabular-nums">
                          {toBengaliNumber(idx + 1)}.
                        </span>
                        <div
                          className={`w-6 h-6 sm:w-7 sm:h-7 rounded-[8px] flex items-center justify-center shrink-0 ${stepStyles[idx % stepStyles.length]}`}
                        >
                          <StepIcon className="w-3 h-3 sm:w-3.5 sm:h-3.5" strokeWidth={1.5} />
                        </div>
                      </div>
                      <p className="text-[8.5px] sm:text-xs font-medium text-zinc-700 dark:text-zinc-200 leading-tight">
                        {stepText}
                      </p>
                    </div>
                    {idx < pageConfig.steps.length - 1 && (
                      <ArrowRight className="w-3 h-3 sm:w-4 sm:h-4 text-zinc-400 shrink-0 mt-1.5 sm:mt-2" strokeWidth={1.5} />
                    )}
                  </React.Fragment>
                );
              })}
            </div>
          </div>
        </section>

        {/* ================================================================= */}
        {/* 6. BOTTOM SUPPORT BANNER                                          */}
        {/* ================================================================= */}
        <section className="rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-3.5 sm:p-5" data-glass-host="">
          <GlassLayer tint={0.5} swell={false} />
          <div className="grid grid-cols-12 gap-3 sm:gap-5 items-center">
            <div className="col-span-4 sm:col-span-3 flex items-center justify-center">
              <div className="w-20 h-20 sm:w-28 sm:h-28 rounded-xl overflow-hidden border border-zinc-200 dark:border-zinc-800 bg-zinc-100 shrink-0">
                <img
                  src={bexoSupportAvatar}
                  alt="BexoBD Support Executive"
                  className="w-full h-full object-cover object-top"
                />
              </div>
            </div>

            <div className="col-span-8 sm:col-span-9 space-y-2 text-left min-w-0">
              <div>
                <h2 className="text-sm sm:text-xl font-bold text-zinc-900 dark:text-white leading-tight">
                  {pageConfig.contact_title}
                </h2>
                <p className="text-[10.5px] sm:text-sm font-medium text-zinc-600 dark:text-zinc-400 mt-0.5 leading-snug">
                  {pageConfig.contact_subtitle}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                {whatsappUrl && (
                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[10px] bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[10px] sm:text-xs transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                    <span>WhatsApp-এ কথা বলুন</span>
                  </a>
                )}

                {messengerUrl && (
                  <a
                    href={messengerUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[10px] bg-[#104b98] hover:bg-[#0c3a78] text-white font-bold text-[10px] sm:text-xs transition-colors"
                  >
                    <Send className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                    <span>Messenger-এ কথা বলুন</span>
                  </a>
                )}

                {callPhone && (
                  <a
                    href={`tel:${callPhone.replace(/\s+/g, '')}`}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-900 dark:text-white border border-zinc-200 dark:border-zinc-700 font-bold text-[10px] sm:text-xs transition-colors"
                  >
                    <Phone className="w-3.5 h-3.5 text-[#104b98] dark:text-sky-400 shrink-0" strokeWidth={1.5} />
                    <span>কল করুন</span>
                  </a>
                )}

                <GlassButton
                  type="button"
                  onClick={openInquiryModal}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white font-bold text-[10px] sm:text-xs transition-colors cursor-pointer"
                 material="tinted" tint={0.5}>
                  <MessageSquare className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                  <span>কথা বলার অনুরোধ পাঠান</span>
                </GlassButton>
              </div>
            </div>
          </div>
          <p className="text-center text-xs font-medium text-zinc-500 dark:text-zinc-400 mt-3 pt-2.5 border-t border-zinc-100 dark:border-zinc-800">
            Bexo BD — আপনার ব্যবসার ডিজিটাল সঙ্গী।
          </p>
        </section>

        {/* ================================================================= */}
        {/* 7. USER'S SUBMITTED WEBSITE ORDERS & INQUIRIES                    */}
        {/* ================================================================= */}
        {myRequests.length > 0 && (
          <section className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 sm:p-5 space-y-3" data-glass-host="">
            <GlassLayer tint={0.5} swell={false} />
            <div className="flex items-center justify-between">
              <h3 className="text-xs sm:text-base font-bold text-zinc-900 dark:text-white flex items-center gap-2">
                <Globe2 className="w-4 h-4 text-[#104b98] dark:text-sky-400" strokeWidth={1.5} />
                <span>আমার ওয়েবসাইট অর্ডার ও কথা বলার অনুরোধ ({toBengaliNumber(myRequests.length)})</span>
              </h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {myRequests.map((req) => (
                <div
                  key={req.id}
                  className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span
                        className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold mb-1 ${
                          req.request_type === 'order'
                            ? 'bg-sky-50 text-[#104b98] dark:bg-sky-950/60 dark:text-sky-300'
                            : 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
                        }`}
                      >
                        {req.request_type === 'order' ? 'প্যাকেজ অর্ডার' : 'কথা বলার অনুরোধ'}
                      </span>
                      <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-white">
                        {req.package_name || 'ওয়েবসাইট কনসালটেশন'}
                      </h4>
                    </div>

                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border ${
                        req.status === 'approved'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-900'
                          : req.status === 'rejected'
                          ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-900'
                          : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-900'
                      }`}
                    >
                      {req.status === 'approved'
                        ? 'গৃহীত / প্রসেসিং'
                        : req.status === 'rejected'
                        ? 'বাতিল'
                        : 'অপেক্ষমাণ'}
                    </span>
                  </div>

                  <div className="text-[11px] text-zinc-600 dark:text-zinc-400 space-y-0.5">
                    {req.package_price > 0 && (
                      <p>
                        প্যাকেজ মূল্য: <strong className="text-zinc-900 dark:text-zinc-200 tabular-nums">৳{toBengaliNumber(req.package_price)}</strong> ({req.payment_method})
                      </p>
                    )}
                    {req.preferred_domain && <p>পছন্দের ডোমেইন: {req.preferred_domain}</p>}
                    {req.message && <p className="italic">“{req.message}”</p>}
                    {req.admin_reply && (
                      <div className="mt-1.5 p-2 rounded-[10px] bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900/50 text-emerald-800 dark:text-emerald-300 font-medium">
                        অ্যাডমিন নোট: {req.admin_reply}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* ================================================================= */}
        {/* 8. ORDER OR CONSULTATION MODAL                                    */}
        {/* ================================================================= */}
        {modalMode && (
          <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
            <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl w-full max-w-lg p-5 sm:p-6 my-auto max-h-[92vh] overflow-y-auto">
              {/* Modal Header */}
              <div className="flex items-center justify-between pb-3 mb-4 border-b border-zinc-200 dark:border-zinc-800">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-[10px] bg-zinc-100 dark:bg-zinc-900 text-[#104b98] dark:text-sky-400 flex items-center justify-center">
                    {modalMode === 'order' ? <ShoppingCart className="w-5 h-5" strokeWidth={1.5} /> : <MessageSquare className="w-5 h-5" strokeWidth={1.5} />}
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-zinc-900 dark:text-white">
                      {modalMode === 'order' ? 'ওয়েবসাইট প্যাকেজ অর্ডার' : 'ওয়েবসাইট বিষয়ে কথা বলুন'}
                    </h3>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {modalMode === 'order' && selectedPackage
                        ? `${selectedPackage.name} — ৳${toBengaliNumber(selectedPackage.price.toLocaleString('en-US'))}`
                        : 'আপনার তথ্য দিন, আমাদের টিম শীঘ্রই কল বা মেসেজ করবে'}
                    </p>
                  </div>
                </div>
                <GlassButton
                  type="button"
                  onClick={() => setModalMode(null)}
                  className="p-1.5 rounded-[8px] text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
                 tint={0.5}>
                  <X className="w-5 h-5" strokeWidth={1.5} />
                </GlassButton>
              </div>

              {/* Form */}
              <form onSubmit={handleSubmitForm} className="space-y-3.5 text-xs">
                {modalMode === 'order' && activePackages.length > 0 && (
                  <div>
                    <label className="block font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                      নির্বাচিত প্যাকেজ *
                    </label>
                    <select
                      value={selectedPackage?.id || ''}
                      onChange={(e) => {
                        const found = activePackages.find((p) => p.id === e.target.value) || null;
                        setSelectedPackage(found);
                      }}
                      className="w-full px-3 py-2.5 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-white font-bold"
                    >
                      {activePackages.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} (৳{toBengaliNumber(p.price.toLocaleString('en-US'))})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                      আপনার নাম *
                    </label>
                    <input
                      type="text"
                      required
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="আপনার পূর্ণ নাম"
                      className="w-full px-3 py-2.5 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                      মোবাইল / WhatsApp নম্বর *
                    </label>
                    <input
                      type="tel"
                      required
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="01XXXXXXXXX"
                      className="w-full px-3 py-2.5 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-white font-mono tabular-nums"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                      শপ বা ব্যবসার নাম
                    </label>
                    <input
                      type="text"
                      value={shopName}
                      onChange={(e) => setShopName(e.target.value)}
                      placeholder="আপনার শপের নাম"
                      className="w-full px-3 py-2.5 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                      পছন্দের ডোমেইন / পেজ লিংক
                    </label>
                    <input
                      type="text"
                      value={preferredDomain}
                      onChange={(e) => setPreferredDomain(e.target.value)}
                      placeholder="যেমন: myshop.com"
                      className="w-full px-3 py-2.5 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                    {modalMode === 'order' ? 'অতিরিক্ত নির্দেশনা বা চাহিদা' : 'আপনি কি বিষয়ে জানতে বা কথা বলতে চান?'}
                  </label>
                  <textarea
                    rows={3}
                    value={messageText}
                    onChange={(e) => setMessageText(e.target.value)}
                    placeholder="আপনার ওয়েবসাইট বা অ্যাপ সংক্রান্ত চাহিদা বিস্তারিত লিখুন..."
                    className="w-full px-3 py-2.5 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-white"
                  />
                </div>

                {/* Payment Choice for Package Order */}
                {modalMode === 'order' && (
                  <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
                    <label className="block font-bold text-zinc-800 dark:text-zinc-200">
                      পেমেন্ট পদ্ধতি নির্বাচন করুন
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <GlassButton
                        type="button"
                        onClick={() => setPaymentOption('talk_later')}
                        className={`py-2.5 px-3 rounded-[10px] border text-left font-bold transition-colors cursor-pointer ${
                          paymentOption === 'talk_later'
                            ? 'bg-sky-50 dark:bg-sky-950/40 border-[#104b98] text-[#104b98] dark:text-sky-300'
                            : 'bg-white dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300'
                        }`}
                       material="tinted" tint={0.5}>
                        কথা বলে পেমেন্ট করব (বুকিং)
                      </GlassButton>
                      {paymentMethods.length > 0 && (
                        <GlassButton
                          type="button"
                          onClick={() => setPaymentOption('pay_now')}
                          className={`py-2.5 px-3 rounded-[10px] border text-left font-bold transition-colors cursor-pointer ${
                            paymentOption === 'pay_now'
                              ? 'bg-orange-50 dark:bg-orange-950/40 border-[#c2410c] text-[#c2410c] dark:text-orange-300'
                              : 'bg-white dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300'
                          }`}
                         material="tinted" tint={0.5}>
                          এখনই পেমেন্ট করব (bKash/Nagad)
                        </GlassButton>
                      )}
                    </div>

                    {paymentOption === 'pay_now' && selectedMethod && (
                      <div className="space-y-3 pt-1">
                        <div className="flex flex-wrap gap-2">
                          {paymentMethods.map((m) => (
                            <GlassButton
                              key={m.id}
                              type="button"
                              onClick={() => setSelectedMethodId(m.id)}
                              className={`px-3 py-1.5 rounded-[8px] border font-bold cursor-pointer ${
                                selectedMethod.id === m.id
                                  ? 'bg-[#c2410c] text-white border-[#c2410c]'
                                  : 'bg-white dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700'
                              }`}
                             material="tinted" tint={0.5}>
                              {m.name}
                            </GlassButton>
                          ))}
                        </div>

                        <div className="p-3 rounded-[10px] bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-between gap-2">
                          <div>
                            <p className="text-[11px] text-zinc-500">
                              {selectedMethod.name} ({selectedMethod.type}) নম্বর:
                            </p>
                            <p className="text-sm font-bold font-mono text-zinc-900 dark:text-white tabular-nums">
                              {selectedMethod.number}
                            </p>
                            {selectedMethod.instruction && (
                              <p className="text-[11px] text-zinc-500 mt-0.5">{selectedMethod.instruction}</p>
                            )}
                          </div>
                          <GlassButton
                            type="button"
                            onClick={() => handleCopyNumber(selectedMethod.number, selectedMethod.id)}
                            className="px-2.5 py-1.5 rounded-[8px] bg-zinc-100 dark:bg-zinc-700 text-zinc-700 dark:text-zinc-200 font-bold flex items-center gap-1 cursor-pointer shrink-0"
                           material="tinted" tint={0.5}>
                            <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />
                            <span>{copiedId === selectedMethod.id ? 'কপি হয়েছে' : 'কপি'}</span>
                          </GlassButton>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="block font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                              যে নম্বর থেকে পাঠিয়েছেন *
                            </label>
                            <input
                              type="tel"
                              required
                              value={senderNumber}
                              onChange={(e) => setSenderNumber(e.target.value)}
                              placeholder="01XXXXXXXXX"
                              className="w-full px-3 py-2 rounded-[10px] bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 font-mono"
                            />
                          </div>
                          <div>
                            <label className="block font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                              ট্রানজেকশন আইডি (TrxID) *
                            </label>
                            <input
                              type="text"
                              required
                              value={trxId}
                              onChange={(e) => setTrxId(e.target.value)}
                              placeholder="ABC123XYZ"
                              className="w-full px-3 py-2 rounded-[10px] bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 font-mono uppercase"
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex gap-2.5 pt-2">
                  <GlassButton
                    type="button"
                    onClick={() => setModalMode(null)}
                    className="px-4 py-2.5 rounded-[10px] bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 font-bold cursor-pointer"
                   material="tinted" tint={0.5}>
                    বাতিল
                  </GlassButton>
                  <GlassButton
                    type="submit"
                    disabled={submitting}
                    className="flex-1 py-2.5 px-4 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                   material="tinted" tint={0.5}>
                    {submitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>জমা হচ্ছে...</span>
                      </>
                    ) : (
                      <span>{modalMode === 'order' ? 'অর্ডার নিশ্চিত করুন' : 'অনুরোধ পাঠান'}</span>
                    )}
                  </GlassButton>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
