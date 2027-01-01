import React, { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Globe2,
  Headphones,
  Layers,
  Lightbulb,
  Loader2,
  MessageCircle,
  MessageSquare,
  Package,
  Palette,
  Phone,
  Rocket,
  Send,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Star,
  TrendingUp,
  UserCheck,
  UserPlus,
  X,
  XCircle
} from 'lucide-react';
import DashboardLayout from '../components/dashboard/DashboardLayout';
import { useAuth } from '../contexts/AuthContext';
import { toBengaliNumber } from '../data/categoryCatalog';
import bexoSupportAvatar from '../assets/images/bexo_support_avatar_1794866745235.jpg';
import {
  EcommercePackage,
  EcommercePageConfig,
  getCachedEcommerceConfig,
  getCachedEcommercePackages,
  getEcommercePageConfig,
  getEcommercePackages,
  submitEcommerceOrderOrInquiry
} from '../lib/ecommerceWebsiteService';
import { getSiteSocialSettings, SiteSocialSettings, DEFAULT_SITE_SETTINGS } from '../lib/siteSettingsService';
import { getPaymentMethods, PaymentMethod } from '../lib/videoPaymentService';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { GlassButton } from '@/components/liquid-glass';
import { GlassLayer } from '@/components/liquid-glass';

function pickFeatureIcon(featureText: string) {
  const t = featureText.toLowerCase();
  if (t.includes('ওয়েবসাইট') || t.includes('ওয়েবসাইট') || t.includes('website') || t.includes('রেসপন্সিভ')) {
    return Globe2;
  }
  if (t.includes('android') || t.includes('অ্যাপ') || t.includes('app')) {
    return Smartphone;
  }
  if (t.includes('notification') || t.includes('নোটিফিকেশন')) {
    return Bell;
  }
  if (t.includes('otp') || t.includes('login') || t.includes('লগইন') || t.includes('রেজিস্ট্রেশন')) {
    return UserPlus;
  }
  if (t.includes('প্রোফাইল') || t.includes('কাস্টমার')) {
    return UserCheck;
  }
  if (t.includes('ল্যান্ডিং') || t.includes('landing') || t.includes('অফার') || t.includes('প্রমোশন')) {
    return Rocket;
  }
  if (t.includes('ডিজাইন') || t.includes('কাস্টম') || t.includes('design')) {
    return Palette;
  }
  if (t.includes('কার্ট') || t.includes('অর্ডার') || t.includes('cart')) {
    return ShoppingCart;
  }
  if (t.includes('প্রোডাক্ট') || t.includes('ক্যাটাগরি') || t.includes('পণ্য')) {
    return Layers;
  }
  if (t.includes('অ্যাডভান্সড') || t.includes('ফিচার') || t.includes('advanced')) {
    return TrendingUp;
  }
  if (t.includes('সাপোর্ট') || t.includes('support') || t.includes('লাইফটাইম')) {
    return ShieldCheck;
  }
  return Package;
}

export default function EcommercePackageDetailsPage() {
  const { packageId } = useParams<{ packageId: string }>();
  const navigate = useNavigate();
  const { user, profile } = useAuth();

  const [packages, setPackages] = useState<EcommercePackage[]>(() => getCachedEcommercePackages());
  const [pageConfig, setPageConfig] = useState<EcommercePageConfig>(() => getCachedEcommerceConfig());
  const [siteSettings, setSiteSettings] = useState<SiteSocialSettings>(DEFAULT_SITE_SETTINGS);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [loading, setLoading] = useState(true);

  // Order / Inquiry Modal
  const [modalMode, setModalMode] = useState<'order' | 'inquiry' | null>(null);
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

  useEffect(() => {
    if (profile || user) {
      setCustomerName((prev) => prev || profile?.personal_name || '');
      setCustomerPhone((prev) => prev || profile?.whatsapp_number || profile?.mobile_number || '');
      setShopName((prev) => prev || profile?.business_name || '');
    }
  }, [profile, user]);

  const loadData = async (showSpinner = true) => {
    if (showSpinner) setLoading(true);
    try {
      const [pkgs, cfg, social, methods] = await Promise.all([
        getEcommercePackages(false),
        getEcommercePageConfig(false),
        getSiteSocialSettings(),
        getPaymentMethods().catch(() => [])
      ]);
      setPackages(pkgs);
      setPageConfig(cfg);
      setSiteSettings(social);
      const activeMethods = (methods || []).filter((m) => m.is_active);
      setPaymentMethods(activeMethods);
      if (activeMethods.length > 0 && !selectedMethodId) {
        setSelectedMethodId(activeMethods[0].id);
      }
    } catch (err) {
      console.error('Error loading package details:', err);
    } finally {
      if (showSpinner) setLoading(false);
    }
  };

  useEffect(() => {
    void loadData(true);

    const handleRefresh = () => void loadData(false);
    window.addEventListener('bexo_ecommerce_packages_updated', handleRefresh);
    window.addEventListener('bexo_ecommerce_config_updated', handleRefresh);

    return () => {
      window.removeEventListener('bexo_ecommerce_packages_updated', handleRefresh);
      window.removeEventListener('bexo_ecommerce_config_updated', handleRefresh);
    };
  }, [packageId]);

  const pkg = useMemo(() => {
    const active = packages.filter((p) => p.is_active);
    return active.find((p) => p.id === packageId) || packages.find((p) => p.id === packageId) || null;
  }, [packages, packageId]);

  const displayTitle = useMemo(() => {
    if (!pkg) return '';
    if (pkg.name.includes('—')) {
      const parts = pkg.name.split('—').map((s) => s.trim());
      return parts.slice(1).join(' — ') || pkg.name;
    }
    return pkg.name;
  }, [pkg]);

  const tierLabel = useMemo(() => {
    if (!pkg) return '';
    if (pkg.name.includes('—')) {
      return pkg.name.split('—')[0].trim();
    }
    return '';
  }, [pkg]);

  const detailFeatures = useMemo(() => {
    if (!pkg) return [];
    if (pkg.detail_features && pkg.detail_features.length > 0) return pkg.detail_features;
    return pkg.features;
  }, [pkg]);

  const whyPoints = useMemo(() => {
    if (!pkg) return [];
    if (pkg.why_points && pkg.why_points.length > 0) return pkg.why_points;
    return [
      'দ্রুতগতির আধুনিক ই-কমার্স ওয়েবসাইট ও Android অ্যাপ',
      'কাস্টমারের কাছে সহজে প্রোডাক্ট ও অফার পৌঁছে দেওয়ার সুবিধা',
      'আপনার নিজের ব্র্যান্ড নামে সম্পূর্ণ প্রফেশনাল সেটআপ',
      'অর্ডার ডেলিভারির পরও Bexo BD-এর নির্ভরযোগ্য সাপোর্ট'
    ];
  }, [pkg]);

  // Contact URLs
  const rawWhatsapp =
    pageConfig.whatsapp_number || siteSettings.call_center_whatsapp || siteSettings.call_center_phone || '';
  const whatsappUrl = rawWhatsapp
    ? rawWhatsapp.startsWith('http')
      ? rawWhatsapp
      : `https://wa.me/${rawWhatsapp.replace(/\D/g, '')}`
    : '';
  const messengerUrl = pageConfig.messenger_url || siteSettings.facebook_url || '';
  const callPhone = pageConfig.phone_number || siteSettings.call_center_phone || '';
  const demoUrl = pkg?.demo_url || pageConfig.demo_url || '';
  const selectedMethod = paymentMethods.find((m) => m.id === selectedMethodId) || paymentMethods[0];

  const handleCopyNumber = (num: string, id: string) => {
    navigator.clipboard?.writeText(num);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pkg) return;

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
      const isOrder = modalMode === 'order';
      await submitEcommerceOrderOrInquiry({
        request_type: isOrder ? 'order' : 'inquiry',
        user_name: customerName,
        user_phone: customerPhone,
        user_email: profile?.email || user?.email || '',
        shop_name: shopName || profile?.business_name || 'BexoBD Reseller',
        package_id: pkg.id,
        package_name: pkg.name,
        package_price: pkg.price,
        preferred_domain: preferredDomain,
        message: messageText,
        payment_method:
          isOrder && paymentOption === 'pay_now' && selectedMethod
            ? selectedMethod.name
            : isOrder
            ? 'কথা বলে পেমেন্ট'
            : 'প্যাকেজ জিজ্ঞাসা / ডেমো অনুরোধ',
        payment_number: isOrder && paymentOption === 'pay_now' && selectedMethod ? selectedMethod.number : 'N/A',
        sender_number: isOrder && paymentOption === 'pay_now' ? senderNumber : 'N/A',
        trx_id: isOrder && paymentOption === 'pay_now' ? trxId : 'N/A'
      });

      setModalMode(null);
      showToast(
        'success',
        isOrder
          ? 'আপনার প্যাকেজ অর্ডার সফলভাবে জমা হয়েছে! অ্যাডমিন শীঘ্রই যোগাযোগ করবেন।'
          : 'আপনার কথা বলার অনুরোধ পাঠানো হয়েছে! অ্যাডমিন শীঘ্রই যোগাযোগ করবেন।'
      );
    } catch (err: any) {
      showToast('error', err?.message || 'অনুরোধ জমা দিতে সমস্যা হয়েছে।');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <DashboardLayout>
      <div className="w-full max-w-[1040px] mx-auto space-y-3 sm:space-y-4 pb-8">
        {/* Toast Alert */}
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

        {/* Top Back Navigation Strip */}
        <div className="flex items-center justify-between gap-2">
          <GlassButton
            type="button"
            onClick={() => navigate('/dashboard/ecommerce-website')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-white hover:bg-zinc-50 dark:bg-[#111113] dark:hover:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-100 text-xs font-bold transition-colors cursor-pointer"
           material="tinted" tint={0.5}>
            <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>সব প্যাকেজ দেখুন</span>
          </GlassButton>
          {tierLabel && (
            <span className="px-2.5 py-1 rounded-md bg-zinc-100 dark:bg-zinc-900 text-[#104b98] dark:text-sky-400 border border-zinc-200 dark:border-zinc-800 text-[10px] sm:text-xs font-bold uppercase tracking-wider">
              {tierLabel}
            </span>
          )}
        </div>

        {loading ? (
          <div className="space-y-3">
            <div className="h-44 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800" />
            <div className="h-52 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800" />
            <div className="h-40 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800" />
          </div>
        ) : !pkg ? (
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-8 text-center space-y-3">
            <Package className="w-10 h-10 text-zinc-400 mx-auto" strokeWidth={1.5} />
            <h2 className="text-base font-bold text-zinc-900 dark:text-white">প্যাকেজটি পাওয়া যায়নি</h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              হয়তো এই প্যাকেজটি সাময়িকভাবে বন্ধ বা পরিবর্তন করা হয়েছে।
            </p>
            <GlassButton
              type="button"
              onClick={() => navigate('/dashboard/ecommerce-website')}
              className="px-5 py-2 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs font-bold cursor-pointer"
             material="tinted" tint={0.5}>
              প্যাকেজ তালিকায় ফিরে যান
            </GlassButton>
          </div>
        ) : (
          <>
            {/* ============================================================= */}
            {/* 1. HERO SHOWCASE BANNER                                       */}
            {/* ============================================================= */}
            <section className="rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 px-3.5 py-4 sm:p-6 md:p-7" data-glass-host="">
              <GlassLayer tint={0.5} swell={false} />
              <div className="grid grid-cols-12 gap-3 sm:gap-6 items-center">
                <div className="col-span-6 sm:col-span-7 min-w-0 space-y-2 sm:space-y-3">
                  {(pkg.detail_badge || pkg.badge_text || pkg.is_popular) && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#c2410c] text-white text-[10px] sm:text-xs font-bold">
                      <Star className="w-3 h-3 fill-amber-300 text-amber-300 shrink-0" strokeWidth={1.5} />
                      <span className="truncate">
                        {pkg.detail_badge || pkg.badge_text || 'সবচেয়ে জনপ্রিয় প্যাকেজ'}
                      </span>
                    </span>
                  )}

                  <h1 className="text-[16px] sm:text-3xl lg:text-4xl font-bold text-zinc-900 dark:text-white leading-[1.18] tracking-tight">
                    {displayTitle}
                  </h1>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex items-center px-3 sm:px-4 py-1 sm:py-1.5 rounded-[10px] bg-[#c2410c] text-white text-base sm:text-2xl font-bold leading-none tabular-nums">
                      ৳ {toBengaliNumber(pkg.price.toLocaleString('en-US'))}
                    </div>
                    {pkg.highlight_note && (
                      <div className="inline-flex items-center px-2.5 py-1 rounded-md bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900/50 text-amber-800 dark:text-amber-300 text-[10px] sm:text-xs font-bold leading-tight">
                        {pkg.highlight_note}
                      </div>
                    )}
                  </div>

                  {pkg.tagline && (
                    <p className="text-[11px] sm:text-base font-medium text-zinc-700 dark:text-zinc-300 leading-snug">
                      {pkg.tagline}
                    </p>
                  )}
                </div>

                {/* Right Column: Laptop + Phone Store Mockup */}
                <div className="col-span-6 sm:col-span-5 flex items-center justify-end">
                  <div className="relative w-full max-w-[168px] min-[380px]:max-w-[192px] sm:max-w-[295px] pt-2 pb-1">
                    {/* Laptop Mockup */}
                    <div className="bg-zinc-900 rounded-t-lg sm:rounded-t-xl p-[3px] sm:p-1.5 border border-zinc-700 mr-5 min-[380px]:mr-6 sm:mr-10">
                      <div className="bg-white dark:bg-zinc-950 rounded-md sm:rounded-lg overflow-hidden border border-zinc-200 dark:border-zinc-800">
                        <div className="flex items-center justify-between px-1.5 py-0.5 sm:px-2 sm:py-1 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800">
                          <div className="flex items-center gap-1">
                            <ShoppingCart className="w-2 h-2 sm:w-3 sm:h-3 text-[#c2410c]" strokeWidth={1.5} />
                            <span className="text-[6.5px] sm:text-[9px] font-bold text-zinc-800 dark:text-zinc-200 truncate">
                              {profile?.business_name || 'Your Store'}
                            </span>
                          </div>
                          <div className="flex gap-0.5">
                            <span className="w-1 h-1 rounded-full bg-zinc-300 dark:bg-zinc-600" />
                            <span className="w-1 h-1 rounded-full bg-zinc-300 dark:bg-zinc-600" />
                            <span className="w-1 h-1 rounded-full bg-zinc-300 dark:bg-zinc-600" />
                          </div>
                        </div>

                        <div className="bg-[#104b98] px-1.5 py-1.5 sm:p-2.5 text-white flex items-center justify-between gap-1">
                          <div>
                            <p className="text-[7px] sm:text-[10px] font-bold leading-tight">Best Products</p>
                            <p className="text-[6px] sm:text-[9px] text-sky-100 font-medium leading-tight">Best Price</p>
                            <span className="inline-block mt-0.5 px-1.5 py-[1px] rounded bg-[#c2410c] text-[5.5px] sm:text-[7.5px] font-bold">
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
                            <Package className="w-2.5 h-2.5 sm:w-4 sm:h-4 text-[#c2410c]" strokeWidth={1.5} />
                          </div>
                          <div className="bg-white dark:bg-zinc-800 rounded p-0.5 sm:p-1 flex items-center justify-center border border-zinc-200 dark:border-zinc-700 h-5 sm:h-8">
                            <ShoppingBag className="w-2.5 h-2.5 sm:w-4 sm:h-4 text-emerald-600" strokeWidth={1.5} />
                          </div>
                        </div>
                      </div>
                    </div>
                    <div className="h-1.5 sm:h-2 bg-zinc-300 dark:bg-zinc-700 rounded-b-lg mr-2 sm:mr-5" />

                    {/* Floating Mobile App Frame */}
                    <div className="absolute right-0 -bottom-0.5 w-[48px] min-[380px]:w-[56px] sm:w-[92px] bg-zinc-900 rounded-lg sm:rounded-xl p-[2.5px] sm:p-1 border border-zinc-700">
                      <div className="bg-white dark:bg-zinc-950 rounded-md sm:rounded-lg overflow-hidden">
                        <div className="px-1 py-0.5 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex items-center gap-0.5">
                          <ShoppingCart className="w-1.5 h-1.5 sm:w-2.5 sm:h-2.5 text-[#c2410c]" strokeWidth={1.5} />
                          <span className="text-[5px] sm:text-[7.5px] font-bold text-zinc-700 dark:text-zinc-200 truncate">
                            Your Store
                          </span>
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

              {pkg.description && (
                <p className="mt-3 pt-3 border-t border-zinc-200 dark:border-zinc-800 text-[11px] sm:text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed font-medium">
                  {pkg.description}
                </p>
              )}
            </section>

            {/* ============================================================= */}
            {/* 2. "এই প্যাকেজে যা যা পাচ্ছেন" 4-COL ICON MATRIX CARD        */}
            {/* ============================================================= */}
            <section className="space-y-2.5 pt-2">
              <div className="text-center">
                <span className="inline-flex items-center gap-1.5 px-4 sm:px-5 py-1.5 rounded-md bg-[#104b98] text-white text-xs sm:text-base font-bold">
                  <Star className="w-3.5 h-3.5 fill-amber-300 text-amber-300 shrink-0" strokeWidth={1.5} />
                  <span>এই প্যাকেজে যা যা পাচ্ছেন</span>
                </span>
              </div>

              <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-2 sm:p-4">
                <div className="grid grid-cols-4 border-t border-l border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
                  {detailFeatures.map((feat, idx) => {
                    const IconComp = pickFeatureIcon(feat);
                    return (
                      <div
                        key={`det-feat-${idx}`}
                        className="flex flex-col items-center justify-start text-center p-2 sm:p-3.5 border-r border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113] hover:bg-zinc-50 dark:hover:bg-zinc-900/60 transition-colors"
                      >
                        <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-[8px] bg-zinc-100 dark:bg-zinc-900 text-[#104b98] dark:text-sky-400 flex items-center justify-center mb-1.5 shrink-0">
                          <IconComp className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={1.5} />
                        </div>
                        <span className="text-[9px] sm:text-xs font-medium text-zinc-800 dark:text-zinc-100 leading-tight">
                          {feat}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* ============================================================= */}
            {/* 3. SIDE-BY-SIDE: WHY THIS PACKAGE + LIVE DEMO PREVIEW         */}
            {/* ============================================================= */}
            <section className="grid grid-cols-1 min-[360px]:grid-cols-12 gap-3 sm:gap-4 items-stretch pt-1">
              {/* Left Card: Why This Package */}
              <div className="min-[360px]:col-span-6 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3 sm:p-5 flex flex-col justify-between space-y-3">
                <div className="space-y-3">
                  <div>
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#104b98] text-white text-[11px] sm:text-sm font-bold">
                      <Lightbulb className="w-3.5 h-3.5 text-amber-300 fill-amber-300 shrink-0" strokeWidth={1.5} />
                      <span>{pkg.why_title || 'কেন এই প্যাকেজটি নেবেন?'}</span>
                    </span>
                  </div>

                  <ul className="space-y-2">
                    {whyPoints.map((pt, idx) => (
                      <li key={`why-p-${idx}`} className="flex items-start gap-2">
                        <div className="w-4 h-4 rounded-md bg-[#104b98] text-white flex items-center justify-center shrink-0 mt-0.5">
                          <Check className="w-2.5 h-2.5" strokeWidth={2.2} />
                        </div>
                        <span className="text-[10px] sm:text-xs font-medium text-zinc-800 dark:text-zinc-200 leading-snug">
                          {pt}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                {pkg.why_description && (
                  <div className="p-2.5 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[10px] sm:text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed font-medium">
                    {pkg.why_description}
                  </div>
                )}
              </div>

              {/* Right Card: Demo Preview */}
              <div className="min-[360px]:col-span-6 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden flex flex-col">
                <div className="bg-[#104b98] text-white py-2 px-3 text-center">
                  <h2 className="text-xs sm:text-sm font-bold">ডেমো দেখুন</h2>
                </div>

                <div className="p-3 sm:p-4 flex-1 flex flex-col justify-between bg-zinc-50/50 dark:bg-zinc-950">
                  <div className="grid grid-cols-12 gap-1.5 items-end my-auto py-1">
                    <div className="col-span-8 bg-white dark:bg-zinc-900 rounded-lg border border-zinc-200 dark:border-zinc-800 overflow-hidden">
                      <div className="bg-[#c2410c] p-1.5 sm:p-2 text-white">
                        <p className="text-[7.5px] sm:text-[10px] font-bold leading-tight">Big Sale</p>
                        <p className="text-[6.5px] sm:text-[8.5px] font-medium opacity-95">Up To 50% OFF</p>
                        <span className="inline-block mt-1 px-1.5 py-[1px] rounded bg-amber-300 text-zinc-900 text-[5.5px] sm:text-[7px] font-bold">
                          Shop Now
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-1 p-1 sm:p-1.5 bg-zinc-50 dark:bg-zinc-950">
                        <div className="h-4 sm:h-6 rounded bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center">
                          <Headphones className="w-2.5 h-2.5 text-zinc-700 dark:text-zinc-300" strokeWidth={1.5} />
                        </div>
                        <div className="h-4 sm:h-6 rounded bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center">
                          <ShoppingBag className="w-2.5 h-2.5 text-[#c2410c]" strokeWidth={1.5} />
                        </div>
                        <div className="h-4 sm:h-6 rounded bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center">
                          <Smartphone className="w-2.5 h-2.5 text-[#104b98]" strokeWidth={1.5} />
                        </div>
                        <div className="h-4 sm:h-6 rounded bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center">
                          <Package className="w-2.5 h-2.5 text-emerald-600" strokeWidth={1.5} />
                        </div>
                      </div>
                    </div>

                    <div className="col-span-4 bg-white dark:bg-zinc-900 rounded-lg border-2 border-zinc-800 overflow-hidden">
                      <div className="bg-[#c2410c] p-1 text-white">
                        <p className="text-[6px] sm:text-[8px] font-bold leading-tight">Big Sale</p>
                        <p className="text-[5px] sm:text-[7px] opacity-90">Up To 50%</p>
                      </div>
                      <div className="grid grid-cols-2 gap-0.5 p-1 bg-zinc-50 dark:bg-zinc-950">
                        <div className="h-3.5 sm:h-5 rounded bg-white dark:bg-zinc-800 flex items-center justify-center">
                          <ShoppingCart className="w-2 h-2 text-[#c2410c]" strokeWidth={1.5} />
                        </div>
                        <div className="h-3.5 sm:h-5 rounded bg-white dark:bg-zinc-800 flex items-center justify-center">
                          <Headphones className="w-2 h-2 text-[#104b98]" strokeWidth={1.5} />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Live Demo CTA Button */}
                  <div className="pt-2 flex justify-center">
                    {demoUrl ? (
                      <a
                        href={demoUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[10px] bg-white dark:bg-[#111113] hover:bg-zinc-50 dark:hover:bg-zinc-900 text-[#104b98] dark:text-sky-400 border border-zinc-200 dark:border-zinc-800 font-bold text-[10px] sm:text-xs transition-colors"
                      >
                        <span>লাইভ ডেমো দেখুন</span>
                        <ArrowRight className="w-3 h-3" strokeWidth={1.5} />
                        <ExternalLink className="w-3 h-3" strokeWidth={1.5} />
                      </a>
                    ) : (
                      <GlassButton
                        type="button"
                        onClick={() => {
                          setMessageText(`${pkg?.name || 'ই-কমার্স ওয়েবসাইট'} প্যাকেজের লাইভ ডেমো দেখতে চাই।`);
                          setModalMode('inquiry');
                        }}
                        className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[10px] bg-white dark:bg-[#111113] hover:bg-zinc-50 dark:hover:bg-zinc-900 text-[#104b98] dark:text-sky-400 border border-zinc-200 dark:border-zinc-800 font-bold text-[10px] sm:text-xs transition-colors cursor-pointer"
                       material="tinted" tint={0.5}>
                        <span>ডেমো দেখতে কথা বলুন</span>
                        <ArrowRight className="w-3 h-3" strokeWidth={1.5} />
                        <ExternalLink className="w-3 h-3" strokeWidth={1.5} />
                      </GlassButton>
                    )}
                  </div>
                </div>
              </div>
            </section>

            {/* ============================================================= */}
            {/* 4. SUPPORT BANNER ("কোনো প্রশ্ন আছে?")                         */}
            {/* ============================================================= */}
            <section className="rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-3.5 sm:p-4" data-glass-host="">
              <GlassLayer tint={0.5} swell={false} />
              <div className="grid grid-cols-12 gap-3 sm:gap-4 items-center">
                <div className="col-span-3 sm:col-span-2 flex items-center justify-center">
                  <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl overflow-hidden border border-zinc-200 dark:border-zinc-800 bg-zinc-100 shrink-0">
                    <img
                      src={bexoSupportAvatar}
                      alt="BexoBD Support"
                      className="w-full h-full object-cover object-top"
                    />
                  </div>
                </div>

                <div className="col-span-9 sm:col-span-10 space-y-2 min-w-0">
                  <div>
                    <h3 className="text-sm sm:text-lg font-bold text-zinc-900 dark:text-white leading-tight">
                      কোনো প্রশ্ন আছে?
                    </h3>
                    <p className="text-[10.5px] sm:text-xs font-medium text-zinc-600 dark:text-zinc-400 leading-snug">
                      আমাদের সাথে কথা বলুন। বিস্তারিত জানতে আমাদের সাপোর্ট টিম আপনার পাশে আছে।
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {whatsappUrl && (
                      <a
                        href={whatsappUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[10px] sm:text-xs transition-colors"
                      >
                        <MessageCircle className="w-3 h-3 shrink-0" strokeWidth={1.5} />
                        <span>WhatsApp-এ কথা বলুন</span>
                      </a>
                    )}
                    {messengerUrl && (
                      <a
                        href={messengerUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-[#104b98] hover:bg-[#0c3a78] text-white font-bold text-[10px] sm:text-xs transition-colors"
                      >
                        <Send className="w-3 h-3 shrink-0" strokeWidth={1.5} />
                        <span>Messenger-এ কথা বলুন</span>
                      </a>
                    )}
                    {callPhone && (
                      <a
                        href={`tel:${callPhone.replace(/\s+/g, '')}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-white border border-zinc-200 dark:border-zinc-700 font-bold text-[10px] sm:text-xs"
                      >
                        <Phone className="w-3 h-3 text-[#104b98] dark:text-sky-400 shrink-0" strokeWidth={1.5} />
                        <span>কল করুন</span>
                      </a>
                    )}
                    <GlassButton
                      type="button"
                      onClick={() => {
                        setMessageText('');
                        setModalMode('inquiry');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white font-bold text-[10px] sm:text-xs cursor-pointer"
                     material="tinted" tint={0.5}>
                      <MessageSquare className="w-3 h-3 shrink-0" strokeWidth={1.5} />
                      <span>সরাসরি মেসেজ দিন</span>
                    </GlassButton>
                  </div>
                </div>
              </div>
            </section>

            {/* ============================================================= */}
            {/* 5. FULL-WIDTH PRIMARY ORDER BUTTON + TRUST FOOTER             */}
            {/* ============================================================= */}
            <section className="space-y-2.5 pt-1">
              <GlassButton
                type="button"
                onClick={() => {
                  setPaymentOption('talk_later');
                  setMessageText('');
                  setModalMode('order');
                }}
                className="w-full py-3.5 px-5 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white font-bold text-sm sm:text-base flex items-center justify-center gap-2 transition-colors cursor-pointer"
               material="tinted" tint={0.5}>
                <ShoppingCart className="w-5 h-5 shrink-0" strokeWidth={1.5} />
                <span>এই প্যাকেজটি নিতে চাই</span>
                <ArrowRight className="w-5 h-5 shrink-0" strokeWidth={1.5} />
              </GlassButton>

              <div className="flex flex-col items-center justify-center gap-1 text-center">
                <div className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-zinc-700 dark:text-zinc-300">
                  <ShieldCheck className="w-4 h-4 text-[#104b98] dark:text-sky-400" strokeWidth={1.5} />
                  <span>নিরাপদ ও বিশ্বাসযোগ্য সেবা</span>
                </div>
                <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  BEXO BD — আপনার ব্যবসার ডিজিটাল সঙ্গী।
                </p>
              </div>
            </section>
          </>
        )}

        {/* ================================================================= */}
        {/* ORDER / INQUIRY SUBMISSION MODAL                                  */}
        {/* ================================================================= */}
        {modalMode && pkg && (
          <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
            <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl w-full max-w-lg p-5 sm:p-6 my-auto max-h-[92vh] overflow-y-auto">
              <div className="flex items-center justify-between pb-3 mb-4 border-b border-zinc-200 dark:border-zinc-800">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-[10px] bg-zinc-100 dark:bg-zinc-900 text-[#c2410c] flex items-center justify-center">
                    {modalMode === 'order' ? <ShoppingCart className="w-5 h-5" strokeWidth={1.5} /> : <MessageSquare className="w-5 h-5" strokeWidth={1.5} />}
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-zinc-900 dark:text-white">
                      {modalMode === 'order' ? 'প্যাকেজ অর্ডার নিশ্চিত করুন' : 'প্যাকেজ বিষয়ে কথা বলুন'}
                    </h3>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {pkg.name} — ৳{toBengaliNumber(pkg.price.toLocaleString('en-US'))}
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

              <form onSubmit={handleSubmitForm} className="space-y-3.5 text-xs">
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
                    {modalMode === 'order' ? 'অতিরিক্ত নির্দেশনা বা চাহিদা' : 'আপনি কি বিষয়ে জানতে চান?'}
                  </label>
                  <textarea
                    rows={3}
                    value={messageText}
                    onChange={(e) => setMessageText(e.target.value)}
                    placeholder="আপনার ওয়েবসাইট বা অ্যাপ সংক্রান্ত চাহিদা বিস্তারিত লিখুন..."
                    className="w-full px-3 py-2.5 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-white"
                  />
                </div>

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
