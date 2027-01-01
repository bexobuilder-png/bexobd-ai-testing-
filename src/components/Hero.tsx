import { memo, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import HeroFlowVisual from './hero/HeroFlowVisual';
import Icon from './ui/Icon';
import {
  fetchActiveProductCount,
  fetchCategoryProductCounts,
  getCachedActiveProductCount,
} from '../lib/productsService';
import {
  getAllMergedCategories,
  getCachedSubcategoryCount,
  loadCategoriesFromSupabase,
} from '../lib/catalogHierarchyService';
import { toBengaliNumber } from '../data/categoryCatalog';
import { GlassButton } from './liquid-glass';
import {
  getCachedSiteSocialSettings,
  getDeliveryChargesSummary,
  getSiteSocialSettings,
  getSupportHours,
} from '../lib/siteSettingsService';

interface HeroStatsState {
  productCount: number;
  categoryCount: number;
  supportHours: string;
  deliverySummaryText: string;
}

function formatDeliverySummaryText(settings: ReturnType<typeof getCachedSiteSocialSettings>): string {
  const delivery = getDeliveryChargesSummary(settings);
  return `${delivery.dhakaBn}৳ / ${delivery.subDhakaBn}৳ / ${delivery.outsideBn}৳`;
}

const HeroStatsBar = memo(function HeroStatsBar() {
  const [statsState, setStatsState] = useState<HeroStatsState>(() => {
    const cachedSettings = getCachedSiteSocialSettings();
    return {
      productCount: getCachedActiveProductCount(),
      categoryCount: getCachedSubcategoryCount(),
      supportHours: getSupportHours(cachedSettings),
      deliverySummaryText: formatDeliverySummaryText(cachedSettings),
    };
  });

  useEffect(() => {
    let active = true;

    const loadStats = () => {
      Promise.all([
        fetchActiveProductCount().catch(() => 0),
        Promise.all([
          loadCategoriesFromSupabase(),
          fetchCategoryProductCounts().catch(() => null),
        ])
          .then(([, counts]) => {
            const merged = getAllMergedCategories([], counts, { hideEmpty: true });
            const subCount = merged.reduce((sum, cat) => sum + cat.subcategories.length, 0);
            return subCount > 0 ? subCount : merged.length;
          })
          .catch(() => getCachedSubcategoryCount()),
        getSiteSocialSettings().catch(() => null),
      ]).then(([nextProducts, nextCategories, nextSettings]) => {
        if (!active) return;
        const nextHours = nextSettings ? getSupportHours(nextSettings) : null;
        const nextDeliveryText = nextSettings ? formatDeliverySummaryText(nextSettings) : null;
        setStatsState((prev) => {
          const resolvedProducts = nextProducts > 0 ? nextProducts : prev.productCount;
          const resolvedCategories = nextCategories > 0 ? nextCategories : prev.categoryCount;
          const resolvedHours = nextHours || prev.supportHours;
          const resolvedDelivery = nextDeliveryText || prev.deliverySummaryText;
          if (
            resolvedProducts === prev.productCount &&
            resolvedCategories === prev.categoryCount &&
            resolvedHours === prev.supportHours &&
            resolvedDelivery === prev.deliverySummaryText
          ) {
            return prev;
          }
          return {
            productCount: resolvedProducts,
            categoryCount: resolvedCategories,
            supportHours: resolvedHours,
            deliverySummaryText: resolvedDelivery,
          };
        });
      });
    };

    const handleSettingsUpdate = () => {
      getSiteSocialSettings()
        .then((data) => {
          if (!active || !data) return;
          const nextHours = getSupportHours(data);
          const nextDelivery = formatDeliverySummaryText(data);
          setStatsState((prev) =>
            prev.supportHours === nextHours && prev.deliverySummaryText === nextDelivery
              ? prev
              : { ...prev, supportHours: nextHours, deliverySummaryText: nextDelivery }
          );
        })
        .catch(() => {});
    };

    loadStats();
    window.addEventListener('bexo_site_settings_updated', handleSettingsUpdate);
    window.addEventListener('bexo_delivery_settings_updated', handleSettingsUpdate);

    return () => {
      active = false;
      window.removeEventListener('bexo_site_settings_updated', handleSettingsUpdate);
      window.removeEventListener('bexo_delivery_settings_updated', handleSettingsUpdate);
    };
  }, []);

  const stats = [
    {
      number: statsState.productCount > 0 ? `${toBengaliNumber(statsState.productCount)}টি` : '—',
      label: 'সক্রিয় হোলসেল পণ্য',
      icon: 'box' as const,
    },
    {
      number: statsState.categoryCount > 0 ? `${toBengaliNumber(statsState.categoryCount)}টি` : '—',
      label: 'সক্রিয় পণ্য ক্যাটাগরি',
      icon: 'grid' as const,
    },
    {
      number: statsState.deliverySummaryText,
      label: 'ঢাকা · সাব-ঢাকা · সারাদেশ COD',
      icon: 'truck' as const,
    },
    {
      number: statsState.supportHours || '—',
      label: 'দৈনিক সাপোর্ট ও অর্ডার সহায়তা',
      icon: 'phone' as const,
    },
  ];

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mt-8">
      {stats.map((stat, idx) => (
        <div
          key={idx}
          className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c]/40 rounded-xl p-4 sm:p-5 text-left transition-colors"
        >
          <div className="flex items-center gap-2 text-zinc-500 dark:text-zinc-400 mb-2">
            <Icon name={stat.icon} size={16} />
            <span className="text-xs font-medium leading-snug">{stat.label}</span>
          </div>
          <div className="text-base sm:text-xl font-semibold text-zinc-900 dark:text-white tracking-tight tabular-nums leading-snug">
            {stat.number}
          </div>
        </div>
      ))}
    </div>
  );
});

function HeroInner() {
  return (
    <div className="bg-[#fafaf9] dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 pt-6 pb-10 sm:pb-12 lg:pt-14 lg:pb-18 border-b border-zinc-200 dark:border-zinc-800 relative">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        {/* Main Hero Content - Stacked on Mobile, Split on Desktop */}
        <div className="flex flex-col items-center text-center lg:text-left lg:grid lg:grid-cols-12 lg:gap-10 items-center pt-2 pb-2 sm:pb-4 lg:pt-2 lg:pb-8">
          {/* Text Content Area */}
          <div className="lg:col-span-7 space-y-4 lg:space-y-5 w-full max-w-2xl lg:max-w-none">
            <p className="text-xs sm:text-sm font-semibold text-[#c2410c] dark:text-orange-400 tracking-tight">
              রিসেলার ও ড্রপশিপিং প্ল্যাটফর্ম
            </p>

            <h1 className="text-3xl sm:text-4xl lg:text-[48px] font-bold text-zinc-900 dark:text-white leading-[1.18] tracking-tight [text-wrap:balance]">
              BexoBD: বাংলাদেশের বিশ্বস্ত{' '}
              <span className="text-[#c2410c] dark:text-orange-400">ড্রপশিপিং</span> ও রিসেলিং প্ল্যাটফর্ম
            </h1>

            <p className="text-sm sm:text-base lg:text-[17px] text-zinc-600 dark:text-zinc-300 leading-relaxed px-2 lg:px-0 mx-auto lg:mx-0 max-w-xl lg:max-w-2xl">
              নিজস্ব স্টক বা গুদাম ছাড়াই ফ্রি রেজিস্ট্রেশন করে আপনার ফেসবুক পেজ বা অনলাইন শপে পণ্য বিক্রি শুরু করুন — প্যাকিং ও ক্যাশ অন ডেলিভারি পরিচালনা করবে বেক্সো বিডি (BexoBD)।
            </p>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center lg:justify-start gap-3 pt-1 w-full max-w-md sm:max-w-none mx-auto lg:mx-0">
              <GlassButton
                asChild
                size="lg"
                material="tinted"
                className="w-full sm:w-auto rounded-[10px] bg-[#c2410c] text-white"
               tint={0.5}>
                <Link
                  to="/register"
                  className="min-h-[46px] flex items-center justify-center gap-2 rounded-[10px] px-6 py-2.5 text-sm sm:text-[15px]"
                >
                  <Icon name="user-plus" size={17} />
                  <span>রেজিস্ট্রেশন করুন</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </Link>
              </GlassButton>
              <GlassButton
                asChild
                size="lg"
                material="tinted"
                className="w-full sm:w-auto rounded-[10px] bg-white/65 dark:bg-zinc-900/65 text-zinc-900 dark:text-zinc-100"
               tint={0.5}>
                <Link
                  to="/products"
                  className="min-h-[46px] flex items-center justify-center gap-2 rounded-[10px] px-6 py-2.5 text-sm sm:text-[15px]"
                >
                  <Icon name="products" size={17} />
                  <span>পণ্যসমূহ দেখুন</span>
                </Link>
              </GlassButton>
            </div>

            <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400">
              নীতিমালা: প্রথম ২টি অর্ডারে ডেলিভারি চার্জ অগ্রিম ও রিটার্নে কোনো রিটার্ন চার্জ নেই —{' '}
              <Link to="/terms" className="font-semibold text-[#c2410c] dark:text-orange-400 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] rounded">
                শর্তাবলী
              </Link>{' '}
              ও{' '}
              <Link to="/faq" className="font-semibold text-zinc-800 dark:text-zinc-200 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] rounded">
                FAQ দেখুন
              </Link>
              ।
            </p>
          </div>

          {/* Right Visual: Interactive Dropshipping SVG Visual */}
          <div className="lg:col-span-5 flex flex-col justify-center items-center w-full mt-6 lg:mt-0">
            <div className="w-full max-w-[460px] lg:max-w-none">
              <HeroFlowVisual />
            </div>
          </div>
        </div>

        {/* Live Metrics & Policy Summary 4-Card Bar */}
        <HeroStatsBar />
      </div>
    </div>
  );
}

const Hero = memo(HeroInner);
export default Hero;
