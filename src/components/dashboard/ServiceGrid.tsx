import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { 
  Search, 
  Home, 
  FileText, 
  Video, 
  ClipboardCheck, 
  TrendingUp, 
  CreditCard, 
  ListOrdered, 
  Coins, 
  Laptop, 
  HelpCircle, 
  Send, 
  Headphones,
  X,
  Clock,
  Phone,
  Mail,
  MessageCircle,
  ExternalLink,
  MessageSquare,
  Store,
  Wallet,
  ShoppingBag,
  PackagePlus,
  Rocket,
  Briefcase,
  Smartphone
} from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import ProductAdvancedSearch from './ProductAdvancedSearch';
import { getSiteSocialSettings, getSupportHours, DEFAULT_SITE_SETTINGS } from '../../lib/siteSettingsService';
import { QUERY_KEYS } from '../../lib/queryClient';
import { safeOpenExternal } from '../../lib/urlSafety';
import { getRevealStaggerDelay } from '../ui/ScrollRevealObserver';
import { CatalogProduct } from '../../data/categoryCatalog';
import { emitAddedToCartToast } from '../ui/AddedToCartToastCard';
import { GlassButton } from '@/components/liquid-glass';

interface ServiceItem {
  id: string;
  title: string;
  line1: string;
  line2?: string;
  badge?: string;
  icon: React.ReactNode;
  bgLight: string;
  iconColor: string;
  href?: string;
  action?: string;
}

export default function ServiceGrid() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const [activeModal, setActiveModal] = useState<string | null>(null);

  const handleAddToCartFromSearchModal = (product: CatalogProduct) => {
    try {
      const existing = JSON.parse(localStorage.getItem('dropship_user_cart') || '[]');
      const itemIndex = existing.findIndex((item: any) => item.product_id === product.id);
      const firstValidColor =
        (Array.isArray(product.colors) ? product.colors : [])
          .map((c) => String(c || '').trim())
          .find((c) => Boolean(c) && c.toLowerCase() !== 'default') || '';
      const firstValidSize = product.sizes?.[0] || '';

      if (itemIndex > -1) {
        existing[itemIndex].quantity += 1;
        existing[itemIndex].code = product.code || existing[itemIndex].code || '';
        existing[itemIndex].color = firstValidColor || existing[itemIndex].color || '';
      } else {
        existing.push({
          id: 'cart-' + Date.now(),
          product_id: product.id,
          code: product.code || '',
          name: product.name,
          image: product.image_url,
          wholesale_price: product.reseller_price,
          customer_price: product.regular_price,
          quantity: 1,
          size: firstValidSize,
          color: firstValidColor,
        });
      }
      localStorage.setItem('dropship_user_cart', JSON.stringify(existing));
      window.dispatchEvent(new Event('bexo_cart_updated'));
      emitAddedToCartToast({
        name: product.name,
        price: Number(product.regular_price || product.reseller_price) || undefined,
        quantity: 1,
      });
    } catch (err) {
      console.error('Failed adding to cart from search modal:', err);
    }
  };
  const { data: siteSettings = DEFAULT_SITE_SETTINGS } = useQuery({
    queryKey: QUERY_KEYS.siteSocialSettings,
    queryFn: getSiteSocialSettings,
    placeholderData: DEFAULT_SITE_SETTINGS,
  });

  useEffect(() => {
    if (searchParams.get('modal') === 'vendor-zone') {
      setActiveModal('vendor-zone');
    }
  }, [searchParams]);

  useEffect(() => {
    const handleUpdate = () => {
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.siteSocialSettings });
    };
    window.addEventListener('bexo_site_settings_updated', handleUpdate);
    return () => window.removeEventListener('bexo_site_settings_updated', handleUpdate);
  }, [queryClient]);

  // ---------------------------------------------------------------------------
  // SECTION 1: PRODUCTS & RESOURCES
  // ---------------------------------------------------------------------------
  const productsSectionItems: ServiceItem[] = [
    {
      id: 'all-products',
      title: 'সকল পণ্য',
      line1: 'সকল পণ্য',
      icon: <ShoppingBag className="w-5 h-5 sm:w-5.5 sm:h-5.5 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />,
      bgLight: 'bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800',
      iconColor: 'text-[#c2410c]',
      href: '/dashboard/products'
    },
    {
      id: 'new-products',
      title: 'নতুন পণ্য',
      line1: 'নতুন পণ্য',
      icon: <PackagePlus className="w-5 h-5 sm:w-5.5 sm:h-5.5 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />,
      bgLight: 'bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800',
      iconColor: 'text-[#c2410c]',
      href: '/dashboard/products?filter=new'
    },
    {
      id: 'boosting-products',
      title: 'বুস্টিং প্রোডাক্টস',
      line1: 'বুস্টিং',
      line2: 'প্রোডাক্টস',
      icon: <Rocket className="w-5 h-5 sm:w-5.5 sm:h-5.5 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />,
      bgLight: 'bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800',
      iconColor: 'text-[#c2410c]',
      href: '/dashboard/products?filter=boosting'
    },
    {
      id: 'search-products',
      title: 'সার্চ প্রোডাক্টস',
      line1: 'সার্চ',
      line2: 'প্রোডাক্টস',
      icon: <Search className="w-5 h-5 sm:w-5.5 sm:h-5.5 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />,
      bgLight: 'bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800',
      iconColor: 'text-[#c2410c]',
      action: 'open-search'
    },
    {
      id: 'top-selling',
      title: 'টপ সেলিং প্রোডাক্ট',
      line1: 'টপ সেলিং',
      line2: 'প্রোডাক্ট',
      icon: <TrendingUp className="w-5 h-5 sm:w-5.5 sm:h-5.5 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />,
      bgLight: 'bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800',
      iconColor: 'text-[#c2410c]',
      href: '/dashboard/products?filter=top-selling'
    },
    {
      id: 'customize-print',
      title: 'কাস্টমাইজ প্রিন্ট',
      line1: 'কাস্টমাইজ',
      line2: 'প্রিন্ট',
      icon: <Home className="w-5 h-5 sm:w-5.5 sm:h-5.5 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />,
      bgLight: 'bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800',
      iconColor: 'text-[#c2410c]',
      action: 'customize-print'
    },
    {
      id: 'sales-guideline',
      title: 'সেলস গাইডলাইন',
      line1: 'সেলস',
      line2: 'গাইডলাইন',
      icon: <FileText className="w-5 h-5 sm:w-5.5 sm:h-5.5 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />,
      bgLight: 'bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800',
      iconColor: 'text-[#c2410c]',
      href: '/dashboard/sales-guideline'
    },
    {
      id: 'learning-video',
      title: 'লার্নিং ভিডিও',
      line1: 'লার্নিং',
      line2: 'ভিডিও',
      icon: <Video className="w-5 h-5 sm:w-5.5 sm:h-5.5 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />,
      bgLight: 'bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800',
      iconColor: 'text-[#c2410c]',
      href: '/dashboard/learning-videos'
    }
  ];

  // ---------------------------------------------------------------------------
  // SECTION 2: DIGITAL SERVICES & GROWTH
  // ---------------------------------------------------------------------------
  const ordersSectionItems: ServiceItem[] = [
    {
      id: 'freelance-marketplace',
      title: 'ফ্রিল্যান্সিং মার্কেটপ্লেস',
      line1: 'ফ্রিল্যান্সিং',
      line2: 'মার্কেটপ্লেস',
      icon: <Briefcase className="w-5 h-5 sm:w-5.5 sm:h-5.5 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />,
      bgLight: 'bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800',
      iconColor: 'text-[#c2410c]',
      href: '/dashboard/freelance'
    },
    {
      id: 'mobile-recharge',
      title: 'bexo Pay',
      line1: 'bexo',
      line2: 'Pay',
      icon: <Smartphone className="w-5 h-5 sm:w-5.5 sm:h-5.5 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />,
      bgLight: 'bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800',
      iconColor: 'text-[#c2410c]',
      href: '/dashboard/mobile-recharge'
    },
    {
      id: 'ecommerce-website',
      title: 'ই-কমার্স ওয়েবসাইট',
      line1: 'ই-কমার্স',
      line2: 'ওয়েবসাইট',
      icon: <Laptop className="w-5 h-5 sm:w-5.5 sm:h-5.5 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />,
      bgLight: 'bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800',
      iconColor: 'text-[#c2410c]',
      href: '/dashboard/ecommerce-website'
    },
    {
      id: 'offer-news',
      title: 'প্যাসিভ ইনকাম',
      line1: 'প্যাসিভ',
      line2: 'ইনকাম',
      icon: <Coins className="w-5 h-5 sm:w-5.5 sm:h-5.5 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />,
      bgLight: 'bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800',
      iconColor: 'text-[#c2410c]',
      href: '/dashboard/passive-income'
    }
  ];

  // ---------------------------------------------------------------------------
  // SECTION 3: ORDERS, ACCOUNTS & SUPPORT
  // ---------------------------------------------------------------------------
  const servicesSectionItems: ServiceItem[] = [
    {
      id: 'order-list',
      title: 'অর্ডার তালিকা',
      line1: 'অর্ডার',
      line2: 'তালিকা',
      icon: <ListOrdered className="w-5 h-5 sm:w-5.5 sm:h-5.5 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />,
      bgLight: 'bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800',
      iconColor: 'text-[#c2410c]',
      href: '/dashboard/orders'
    },
    {
      id: 'active-orders',
      title: 'অ্যাক্টিভ অর্ডারস',
      line1: 'অ্যাক্টিভ',
      line2: 'অর্ডারস',
      icon: <ClipboardCheck className="w-5 h-5 sm:w-5.5 sm:h-5.5 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />,
      bgLight: 'bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800',
      iconColor: 'text-[#c2410c]',
      href: '/dashboard/orders?filter=active'
    },
    {
      id: 'sales-dashboard',
      title: 'সেলস ড্যাশবোর্ড',
      line1: 'সেলস',
      line2: 'ড্যাশবোর্ড',
      icon: <TrendingUp className="w-5 h-5 sm:w-5.5 sm:h-5.5 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />,
      bgLight: 'bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800',
      iconColor: 'text-[#c2410c]',
      href: '/dashboard/reports/sales'
    },
    {
      id: 'balance-statement',
      title: 'ব্যালেন্স স্টেটমেন্ট',
      line1: 'ব্যালেন্স',
      line2: 'স্টেটমেন্ট',
      icon: <CreditCard className="w-5 h-5 sm:w-5.5 sm:h-5.5 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />,
      bgLight: 'bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800',
      iconColor: 'text-[#c2410c]',
      href: '/dashboard/reports/balance'
    },
    {
      id: 'faq',
      title: 'সাধারণ জিজ্ঞাসা',
      line1: 'সাধারণ',
      line2: 'জিজ্ঞাসা',
      icon: <HelpCircle className="w-5 h-5 sm:w-5.5 sm:h-5.5 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />,
      bgLight: 'bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800',
      iconColor: 'text-[#c2410c]',
      href: '/dashboard/faq'
    },
    {
      id: 'add-balance',
      title: 'এড ব্যালেন্স',
      line1: 'এড',
      line2: 'ব্যালেন্স',
      icon: <Wallet className="w-5 h-5 sm:w-5.5 sm:h-5.5 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />,
      bgLight: 'bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800',
      iconColor: 'text-[#c2410c]',
      href: '/dashboard/add-balance'
    },
    {
      id: 'telegram-group',
      title: 'টেলিগ্রাম সাপোর্ট গ্রুপ',
      line1: 'টেলিগ্রাম',
      line2: 'সাপোর্ট গ্রুপ',
      icon: <Send className="w-5 h-5 sm:w-5.5 sm:h-5.5 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />,
      bgLight: 'bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800',
      iconColor: 'text-[#c2410c]',
      action: 'telegram'
    },
    {
      id: 'support-center',
      title: 'সাপোর্ট সেন্টার',
      line1: 'সাপোর্ট',
      line2: 'সেন্টার',
      icon: <Headphones className="w-5 h-5 sm:w-5.5 sm:h-5.5 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />,
      bgLight: 'bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800',
      iconColor: 'text-[#c2410c]',
      href: '/dashboard/support-center'
    }
  ];

  const handleCardClick = (item: ServiceItem) => {
    if (item.href) {
      navigate(item.href);
    } else if (item.action === 'youtube') {
      safeOpenExternal(siteSettings.youtube_url, 'https://youtube.com/@bexobd');
    } else if (item.action === 'telegram') {
      safeOpenExternal(siteSettings.telegram_group_url, 'https://t.me/bexobd');
    } else if (item.action === 'facebook') {
      safeOpenExternal(siteSettings.facebook_url, 'https://facebook.com/bexobd');
    } else if (item.action) {
      setActiveModal(item.action);
    }
  };

  const renderServiceCard = (item: ServiceItem, idx: number) => (
    <GlassButton
      key={item.id}
      type="button"
      onClick={() => handleCardClick(item)}
      style={getRevealStaggerDelay(idx, 4)}
      className="reveal relative flex flex-col items-center justify-center text-center p-2 min-[360px]:p-2.5 sm:p-3 rounded-xl bg-[#fafaf9] dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c]/50 hover:bg-white dark:hover:bg-zinc-900 transition-colors cursor-pointer group w-full min-h-[90px] min-[360px]:min-h-[96px] sm:min-h-[102px] lg:min-h-[92px]"
     material="tinted" tint={0.5}>
      {item.badge && (
        <span className="absolute -top-1.5 -right-1 bg-[#c2410c] text-white text-[9px] min-[360px]:text-[10px] font-semibold px-1.5 py-0.5 rounded-md z-10">
          {item.badge}
        </span>
      )}

      <div className={`w-10 h-10 min-[360px]:w-11 sm:w-11 sm:h-11 rounded-xl flex items-center justify-center mb-1.5 min-[360px]:mb-2 shrink-0 transition-colors group-hover:border-[#c2410c]/40 ${item.bgLight}`}>
        {item.icon}
      </div>

      <div className="leading-tight text-[10.5px] min-[360px]:text-[11.5px] sm:text-xs font-semibold text-zinc-800 dark:text-zinc-100 group-hover:text-[#c2410c] dark:group-hover:text-orange-400 transition-colors">
        <div>{item.line1}</div>
        {item.line2 && <div>{item.line2}</div>}
      </div>
    </GlassButton>
  );

  return (
    <div className="space-y-3 sm:space-y-3.5 mb-6 select-none w-full max-w-[1320px] mx-auto">
      {/* SECTION 1: PRODUCTS & RESOURCES */}
      <div className="reveal p-2 min-[360px]:p-2.5 sm:p-3.5 rounded-2xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 w-full">
        <div className="grid grid-cols-4 gap-1.5 min-[360px]:gap-2 sm:gap-3">
          {productsSectionItems.map((item, idx) => renderServiceCard(item, idx))}
        </div>
      </div>

      {/* SECTION 2: DIGITAL SERVICES */}
      <div className="reveal p-2 min-[360px]:p-2.5 sm:p-3.5 rounded-2xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 w-full">
        <div className="grid grid-cols-4 gap-1.5 min-[360px]:gap-2 sm:gap-3">
          {ordersSectionItems.map((item, idx) => renderServiceCard(item, idx))}
        </div>
      </div>

      {/* SECTION 3: ORDERS, ACCOUNTS & SUPPORT */}
      <div className="reveal p-2 min-[360px]:p-2.5 sm:p-3.5 rounded-2xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 w-full">
        <div className="grid grid-cols-4 gap-1.5 min-[360px]:gap-2 sm:gap-3">
          {servicesSectionItems.map((item, idx) => renderServiceCard(item, idx))}
        </div>
      </div>

      {/* ========================================================================= */}
      {/* MODALS: CALL CENTER, ADVANCED SEARCH, ECOMMERCE BUILDER, CUSTOMIZE PRINT  */}
      {/* ========================================================================= */}

      {/* 1. CALL CENTER MODAL */}
      {activeModal === 'call-center' && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl w-full max-w-lg p-5 sm:p-6 shadow-xl text-left relative max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 mb-4 border-b border-zinc-200 dark:border-zinc-800">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-900/50 text-[#c2410c] flex items-center justify-center">
                  <Headphones className="w-5 h-5" strokeWidth={1.5} />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-semibold text-zinc-900 dark:text-white">
                    কল সেন্টার ও কাস্টমার সাপোর্ট
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    আমাদের সাপোর্ট এক্সিকিউটিভদের সাথে সরাসরি কথা বলুন
                  </p>
                </div>
              </div>
              <GlassButton 
                type="button"
                onClick={() => setActiveModal(null)} 
                className="p-1.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 rounded-lg cursor-pointer"
               tint={0.5}>
                <X className="w-5 h-5" strokeWidth={1.5} />
              </GlassButton>
            </div>

            <div className="p-3 bg-[#fafaf9] dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl text-xs flex items-center gap-2 mb-4 text-zinc-700 dark:text-zinc-300">
              <Clock className="w-4 h-4 text-[#c2410c] shrink-0" strokeWidth={1.5} />
              <span>সাপোর্ট সময়: <strong>{getSupportHours(siteSettings)}</strong></span>
            </div>

            <div className="space-y-2.5">
              {siteSettings.call_center_phone && (
                <a
                  href={`tel:${siteSettings.call_center_phone.replace(/\s+/g, '')}`}
                  className="flex items-center justify-between p-3.5 bg-[#fafaf9] dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl hover:border-[#c2410c]/50 transition-colors group"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-[10px] bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-[#c2410c] flex items-center justify-center">
                      <Phone className="w-4 h-4" strokeWidth={1.5} />
                    </div>
                    <div>
                      <p className="text-xs text-zinc-500 font-medium">হটলাইন নম্বর (প্রধান)</p>
                      <p className="text-sm font-semibold text-zinc-900 dark:text-white font-mono tabular-nums group-hover:text-[#c2410c]">
                        {siteSettings.call_center_phone}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-[#c2410c] bg-orange-50 dark:bg-orange-950/40 px-3 py-1 rounded-[8px]">
                    কল করুন
                  </span>
                </a>
              )}

              {siteSettings.call_center_phone_secondary && (
                <a
                  href={`tel:${siteSettings.call_center_phone_secondary.replace(/\s+/g, '')}`}
                  className="flex items-center justify-between p-3.5 bg-[#fafaf9] dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl hover:border-[#c2410c]/50 transition-colors group"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-[10px] bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-[#c2410c] flex items-center justify-center">
                      <Phone className="w-4 h-4" strokeWidth={1.5} />
                    </div>
                    <div>
                      <p className="text-xs text-zinc-500 font-medium">বিকল্প হটলাইন নম্বর</p>
                      <p className="text-sm font-semibold text-zinc-900 dark:text-white font-mono tabular-nums group-hover:text-[#c2410c]">
                        {siteSettings.call_center_phone_secondary}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-[#c2410c] bg-orange-50 dark:bg-orange-950/40 px-3 py-1 rounded-[8px]">
                    কল করুন
                  </span>
                </a>
              )}

              {siteSettings.call_center_whatsapp && (
                <a
                  href={siteSettings.call_center_whatsapp.startsWith('http') ? siteSettings.call_center_whatsapp : `https://wa.me/${siteSettings.call_center_whatsapp.replace(/\D/g, '')}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-between p-3.5 bg-[#fafaf9] dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl hover:border-emerald-500/50 transition-colors group"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-[10px] bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/50 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
                      <MessageCircle className="w-4 h-4" strokeWidth={1.5} />
                    </div>
                    <div>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 font-medium">হোয়াটসঅ্যাপ লাইভ চ্যাট</p>
                      <p className="text-sm font-semibold text-zinc-900 dark:text-white font-mono tabular-nums">
                        {siteSettings.call_center_whatsapp}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 px-3 py-1 rounded-[8px]">
                    চ্যাট শুরু করুন
                  </span>
                </a>
              )}

              {siteSettings.call_center_email && (
                <a
                  href={`mailto:${siteSettings.call_center_email}`}
                  className="flex items-center justify-between p-3.5 bg-[#fafaf9] dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl hover:border-zinc-400 transition-colors group"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-[10px] bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 flex items-center justify-center">
                      <Mail className="w-4 h-4" strokeWidth={1.5} />
                    </div>
                    <div>
                      <p className="text-xs text-zinc-500 font-medium">ইমেইল সাপোর্ট</p>
                      <p className="text-sm font-semibold text-zinc-900 dark:text-white font-mono group-hover:text-[#c2410c] truncate max-w-[200px] sm:max-w-[260px]">
                        {siteSettings.call_center_email}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-200 bg-zinc-200/70 dark:bg-zinc-800 px-3 py-1 rounded-[8px]">
                    ইমেইল পাঠান
                  </span>
                </a>
              )}

              {siteSettings.facebook_url && (
                <a
                  href={siteSettings.facebook_url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-between p-3.5 bg-[#fafaf9] dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl hover:border-zinc-400 transition-colors group"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-[10px] bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-[#1877F2] flex items-center justify-center">
                      <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                        <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
                      </svg>
                    </div>
                    <div>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 font-medium">অফিসিয়াল ফেসবুক পেজ</p>
                      <p className="text-sm font-semibold text-zinc-900 dark:text-white truncate max-w-[180px] sm:max-w-[240px]">
                        ফেসবুক সাপোর্ট পেজ
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-[#1877F2] bg-blue-50 dark:bg-blue-950/40 px-3 py-1 rounded-[8px] flex items-center gap-1">
                    <span>পেজে যান</span>
                    <ExternalLink className="w-3 h-3" strokeWidth={1.5} />
                  </span>
                </a>
              )}

              <GlassButton
                type="button"
                onClick={() => {
                  setActiveModal(null);
                  navigate('/dashboard/support/tickets');
                }}
                className="w-full flex items-center justify-between p-3.5 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] transition-colors cursor-pointer font-semibold text-sm"
               material="tinted" tint={0.5}>
                <div className="flex items-center gap-2.5">
                  <MessageSquare className="w-5 h-5" strokeWidth={1.5} />
                  <span>সাপোর্ট টিকিট ওপেন করুন (ইন-অ্যাপ লাইভ চ্যাট)</span>
                </div>
                <ExternalLink className="w-4 h-4" strokeWidth={1.5} />
              </GlassButton>
            </div>
          </div>
        </div>
      )}

      {/* 2. SEARCH PRODUCTS MODAL */}
      {activeModal === 'open-search' && (
        <div className="fixed inset-0 bg-black/55 z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl w-full max-w-4xl p-4 sm:p-6 shadow-xl my-auto max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-3 pb-2 border-b border-zinc-200 dark:border-zinc-800">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-zinc-100 dark:bg-zinc-800 text-[#c2410c] rounded-[10px]">
                  <Search className="w-5 h-5" strokeWidth={1.5} />
                </div>
                <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">প্রোডাক্ট অনুসন্ধান</h3>
              </div>
              <GlassButton 
                onClick={() => setActiveModal(null)}
                className="p-1.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 rounded-lg cursor-pointer"
               tint={0.5}>
                <X className="w-5 h-5" strokeWidth={1.5} />
              </GlassButton>
            </div>
            <ProductAdvancedSearch
              onAddToCart={handleAddToCartFromSearchModal}
              onProductNavigate={() => setActiveModal(null)}
            />
          </div>
        </div>
      )}

      {/* 3. CUSTOMIZE PRINT MODAL */}
      {activeModal === 'customize-print' && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl w-full max-w-lg p-6 sm:p-8 shadow-xl text-center">
            <div className="flex justify-end">
              <GlassButton onClick={() => setActiveModal(null)} className="p-1.5 text-zinc-400 hover:text-zinc-700 rounded-lg cursor-pointer" tint={0.5}>
                <X className="w-5 h-5" strokeWidth={1.5} />
              </GlassButton>
            </div>
            
            <div className="py-4">
              <div className="w-14 h-14 rounded-xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center mx-auto mb-4 text-zinc-500">
                <Clock className="w-7 h-7" strokeWidth={1.5} />
              </div>
              <h3 className="text-xl font-semibold text-zinc-900 dark:text-white">
                আমাদের এই সার্ভিসটি আপাতত বন্ধ আছে।
              </h3>
              <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-2">
                কাস্টমাইজ প্রিন্ট সার্ভিসটি সাময়িকভাবে বন্ধ রয়েছে।
              </p>
            </div>

            <div className="pt-4">
              <GlassButton 
                onClick={() => setActiveModal(null)}
                className="w-full py-2.5 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] text-center cursor-pointer transition-colors"
               material="tinted" tint={0.5}>
                ঠিক আছে
              </GlassButton>
            </div>
          </div>
        </div>
      )}

      {/* 4. VENDOR ZONE MODAL */}
      {activeModal === 'vendor-zone' && (
        <div className="fixed inset-0 bg-black/55 z-50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl w-full max-w-4xl p-5 sm:p-6 shadow-xl text-center relative max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center pb-3 mb-4 border-b border-zinc-200 dark:border-zinc-800">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-900/50 text-[#c2410c] flex items-center justify-center">
                  <Store className="w-5 h-5" strokeWidth={1.5} />
                </div>
                <div className="text-left">
                  <h3 className="text-lg font-semibold text-zinc-900 dark:text-white">ভেন্ডর ও ভলান্টিয়ার জোন (4K)</h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">অথরাইজড ভেন্ডর এবং স্পেশাল অফারসমূহ</p>
                </div>
              </div>
              <GlassButton 
                type="button"
                onClick={() => setActiveModal(null)} 
                className="p-2 text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 rounded-[10px] bg-zinc-100 dark:bg-zinc-800 cursor-pointer"
               material="tinted" tint={0.5}>
                <X className="w-5 h-5" strokeWidth={1.5} />
              </GlassButton>
            </div>

            <div className="rounded-xl overflow-hidden mb-5 border border-zinc-200 dark:border-zinc-800">
              <img 
                src="/bexo_vendor_zone_4k.png" 
                alt="BexoBD Vendor Zone 4K Banner" 
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).src = '/assets/aistudio/vendor_banner_extracted.png';
                }}
                className="w-full h-auto block"
              />
            </div>

            <div className="bg-[#fafaf9] dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 text-left mb-5">
              <h4 className="font-semibold text-zinc-900 dark:text-white text-sm mb-1">ভেন্ডর জোনের সুবিধা</h4>
              <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                আপনার দেওয়া ৪কে (4K) ভেন্ডর জোন ফাইলটি সফলভাবে ইনটিগ্রেট করা হয়েছে। এখান থেকে আপনি সেরা মানের পণ্য, হোলসেল রেট এবং ভেন্ডর পার্টনারশিপের সকল আপডেট পাবেন।
              </p>
            </div>

            <GlassButton 
              type="button"
              onClick={() => setActiveModal(null)}
              className="w-full py-3 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] text-xs sm:text-sm transition-colors cursor-pointer"
             material="tinted" tint={0.5}>
              বন্ধ করুন
            </GlassButton>
          </div>
        </div>
      )}

    </div>
  );
}
