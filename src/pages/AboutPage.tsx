import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Navbar from '../components/Navbar';
import About from '../components/About';
import Footer from '../components/Footer';
import SEO from '../components/SEO';
import { useInPublicLayout } from '../components/PublicLayout';
import { ROUTE_META_MAP, buildAboutSchemas } from '../data/seoRoutes';
import { fetchActiveProductCount, fetchCategoryProductCounts } from '../lib/productsService';
import { getAllMergedCategories, loadCategoriesFromSupabase } from '../lib/catalogHierarchyService';
import {
  getCachedSiteSocialSettings,
  getDeliveryChargesSummary,
  getSiteSocialSettings,
  getFormattedOfficeAddress,
  getSupportHours,
  getWithdrawalPolicySummary,
  type SiteSocialSettings,
} from '../lib/siteSettingsService';
import { ArrowRight, CheckCircle2, Package, ShieldCheck, Truck, Wallet } from 'lucide-react';

export default function AboutPage() {
  const meta = ROUTE_META_MAP['/about'];
  const inPublicLayout = useInPublicLayout();
  const ContentTag = inPublicLayout ? 'div' : 'main';

  const [productCount, setProductCount] = useState<number | null>(null);
  const [categoryCount, setCategoryCount] = useState<number | null>(null);
  const [siteSettings, setSiteSettings] = useState<SiteSocialSettings>(() => getCachedSiteSocialSettings());

  useEffect(() => {
    let active = true;
    fetchActiveProductCount()
      .then((count) => {
        if (active && typeof count === 'number' && count > 0) {
          setProductCount(count);
        }
      })
      .catch(() => {});

    Promise.all([loadCategoriesFromSupabase(), fetchCategoryProductCounts().catch(() => null)])
      .then(([, counts]) => {
        if (!active) return;
        const merged = getAllMergedCategories([], counts, { hideEmpty: true });
        const subCount = merged.reduce((acc, c) => acc + c.subcategories.length, 0);
        const total = subCount > 0 ? subCount : merged.length;
        if (total > 0) setCategoryCount(total);
      })
      .catch(() => {
        const merged = getAllMergedCategories([], undefined, { hideEmpty: true });
        const subCount = merged.reduce((acc, c) => acc + c.subcategories.length, 0);
        const total = subCount > 0 ? subCount : merged.length;
        if (active && total > 0) setCategoryCount(total);
      });

    const loadSettings = () => {
      getSiteSocialSettings()
        .then((data) => {
          if (active && data) setSiteSettings(data);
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

  const officeAddress = getFormattedOfficeAddress(siteSettings);
  const supportHours = getSupportHours(siteSettings);
  const deliveryCharges = getDeliveryChargesSummary(siteSettings);
  const withdrawPolicy = getWithdrawalPolicySummary(siteSettings);

  const formatBnCount = (val: number | null) =>
    val !== null ? val.toLocaleString('bn-BD') : null;

  const catalogHeading =
    productCount !== null
      ? `${formatBnCount(productCount)}টি সক্রিয় পণ্য`
      : 'যাচাইকৃত হোলসেল প্রোডাক্ট ক্যাটালগ';

  const categoryText =
    categoryCount !== null
      ? `${formatBnCount(categoryCount)}টি সাব-ক্যাটাগরির পণ্য`
      : 'একাধিক ক্যাটাগরির প্রোডাক্ট';

  const pageBody = (
    <>
      <SEO
        title={meta.title}
        description={meta.description}
        path={meta.path}
        lang={meta.lang}
        schema={buildAboutSchemas()}
      />
      <ContentTag className="flex-grow flex flex-col">
        <About headingLevel="h1" />

        <section className="py-12 lg:py-16 bg-white dark:bg-[#09090b] border-b border-zinc-200 dark:border-zinc-800">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
            <div className="max-w-3xl space-y-3">
              <h2 className="text-2xl sm:text-3xl font-bold text-zinc-900 dark:text-white tracking-tight">
                কেন বাংলাদেশে ড্রপশিপিং ও রিসেলিংয়ের জন্য BexoBD?
              </h2>
              <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-300 leading-relaxed">
                বেক্সো বিডি (BexoBD Dropshipping) বাংলাদেশে নতুন উদ্যোক্তা, শিক্ষার্থী, গৃহিণী এবং ক্ষুদ্র ব্যবসায়ীদের জন্য এমন একটি নির্ভরযোগ্য dropshipping Bangladesh ও reselling Bangladesh প্ল্যাটফর্ম তৈরি করেছে, যেখানে আগাম মূলধন বা নিজস্ব গুদাম ছাড়াই অনলাইন ব্যবসা পরিচালনা করা যায়। {officeAddress} কেন্দ্রিক আমাদের ওয়্যারহাউস ও অপারেশন টিম সরাসরি পণ্য সংগ্রহ, কোয়ালিটি চেকিং এবং সারাদেশে ক্যাশ অন ডেলিভারি (COD) পরিচালনা করে।
              </p>
              <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-300 leading-relaxed">
                প্রত্যেক রিসেলার একটি ব্যক্তিগত ড্যাশবোর্ড থেকে স্টক আপডেট, পণ্যের ছবি, হোলসেল রেট, সাজেস্টেড বিক্রয়মূল্য এবং কুরিয়ার পার্সেলের লাইভ ট্র্যাকিং দেখতে পারেন। নতুনদের জন্য প্রথম ২টি অর্ডারে ডেলিভারি চার্জ অগ্রিম দেওয়ার পর থেকে বিনা অগ্রিমে ৬৪ জেলায় কাস্টমার অর্ডার পাঠানোর সুযোগ রয়েছে।
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
              <div className="p-6 rounded-2xl bg-[#fafaf9] dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-2.5">
                <div className="w-10 h-10 rounded-[10px] bg-orange-50 dark:bg-orange-950/60 border border-orange-200 dark:border-orange-800 text-[#c2410c] dark:text-orange-400 flex items-center justify-center">
                  <Package className="w-5 h-5 stroke-[1.5]" />
                </div>
                <h3 className="text-lg font-semibold text-zinc-900 dark:text-white tabular-nums">
                  {catalogHeading}
                </h3>
                <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
                  ছেলেদের পোশাক, মেয়েদের ফ্যাশন, পাঞ্জাবি, কিডস কালেকশন, গ্যাজেট ও ঘরের প্রয়োজনীয় {categoryText} সরাসরি হোলসেল মূল্যে পাওয়া যায়।
                </p>
              </div>

              <div className="p-6 rounded-2xl bg-[#fafaf9] dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-2.5">
                <div className="w-10 h-10 rounded-[10px] bg-orange-50 dark:bg-orange-950/60 border border-orange-200 dark:border-orange-800 text-[#c2410c] dark:text-orange-400 flex items-center justify-center">
                  <Truck className="w-5 h-5 stroke-[1.5]" />
                </div>
                <h3 className="text-lg font-semibold text-zinc-900 dark:text-white">
                  ৬৪ জেলায় COD ডেলিভারি
                </h3>
                <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
                  ঢাকা সিটিতে {deliveryCharges.dhakaBn} টাকা (২৪-৪৮ ঘণ্টা), সাব-ঢাকা {deliveryCharges.subDhakaBn} টাকা ও ঢাকার বাইরে {deliveryCharges.outsideBn} টাকায় (৪৮-৭২ ঘণ্টা) আপনার নিজস্ব শপের নামে ইনভয়েসসহ হোম ডেলিভারি হয়।
                </p>
              </div>

              <div className="p-6 rounded-2xl bg-[#fafaf9] dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-2.5">
                <div className="w-10 h-10 rounded-[10px] bg-orange-50 dark:bg-orange-950/60 border border-orange-200 dark:border-orange-800 text-[#c2410c] dark:text-orange-400 flex items-center justify-center">
                  <Wallet className="w-5 h-5 stroke-[1.5]" />
                </div>
                <h3 className="text-lg font-semibold text-zinc-900 dark:text-white">
                  ডেলিভারির পর প্রফিট ওয়ালেট
                </h3>
                <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
                  পণ্য ডেলিভারি সম্পন্ন হলে আপনার প্রফিট ওয়ালেটে যুক্ত হয় এবং সর্বনিম্ন {withdrawPolicy.minAmount} হলেই (ফি: {withdrawPolicy.feeText}) বিকাশ, নগদ, রকেট বা ব্যাংক অ্যাকাউন্টে উত্তোলন করা যায়।
                </p>
              </div>

              <div className="p-6 rounded-2xl bg-[#fafaf9] dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-2.5">
                <div className="w-10 h-10 rounded-[10px] bg-orange-50 dark:bg-orange-950/60 border border-orange-200 dark:border-orange-800 text-[#c2410c] dark:text-orange-400 flex items-center justify-center">
                  <ShieldCheck className="w-5 h-5 stroke-[1.5]" />
                </div>
                <h3 className="text-lg font-semibold text-zinc-900 dark:text-white">
                  কোনো রিটার্ন চার্জ নেই
                </h3>
                <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
                  কাস্টমার পার্সেল রিসিভ না করলে সেলারের ওপর আলাদা রিটার্ন চার্জ আরোপ করা হয় না (বিস্তারিত{' '}
                  <Link to="/terms" className="text-[#c2410c] dark:text-orange-400 font-semibold underline">
                    শর্তাবলীতে
                  </Link>{' '}
                  দেখুন)।
                </p>
              </div>
            </div>

            <div className="rounded-2xl bg-[#fafaf9] dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              <div className="space-y-2 max-w-2xl">
                <h3 className="text-xl font-bold text-zinc-900 dark:text-white">
                  BexoBD দিয়ে কিভাবে শুরু করবেন?
                </h3>
                <ul className="space-y-1.5 text-sm text-zinc-600 dark:text-zinc-300">
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#c2410c] dark:text-orange-400 shrink-0 mt-0.5 stroke-[1.5]" />
                    <span>ফ্রি অ্যাকাউন্ট খুলে প্রোডাক্ট ক্যাটালগ থেকে ছবি ও বিবরণ ডাউনলোড করে আপনার ফেসবুক পেজ বা ওয়েবসাইটে পোস্ট করুন।</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#c2410c] dark:text-orange-400 shrink-0 mt-0.5 stroke-[1.5]" />
                    <span>প্রতিদিন বিকেল ৩টার মধ্যে অর্ডার কনফার্ম হলে একই দিনে কুরিয়ারে পার্সেল বুকিং সম্পন্ন হয় এবং কাস্টমার ডেলিভারি ম্যানের সামনে পণ্য দেখে নিতে পারেন।</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#c2410c] dark:text-orange-400 shrink-0 mt-0.5 stroke-[1.5]" />
                    <span>{supportHours} পর্যন্ত আমাদের সাপোর্ট টিম ও ড্যাশবোর্ড গাইডলাইন সুবিধা সক্রিয় থাকে।</span>
                  </li>
                </ul>
              </div>

              <div className="flex flex-wrap gap-3 shrink-0">
                <Link
                  to="/register"
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-sm font-semibold transition-colors min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] focus-visible:ring-offset-2"
                >
                  <span>রেজিস্ট্রেশন করুন</span>
                  <ArrowRight className="w-4 h-4 stroke-[1.5]" />
                </Link>
                <Link
                  to="/products"
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-[10px] bg-white dark:bg-zinc-800 border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 text-sm font-semibold hover:border-[#c2410c] transition-colors min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
                >
                  <span>পণ্যসমূহ দেখুন</span>
                </Link>
                <Link
                  to="/services"
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-[10px] bg-white dark:bg-zinc-800 border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 text-sm font-medium hover:border-[#c2410c] transition-colors min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
                >
                  <span>সার্ভিস সমূহ</span>
                </Link>
              </div>
            </div>
          </div>
        </section>
      </ContentTag>
    </>
  );

  if (inPublicLayout) {
    return pageBody;
  }

  return (
    <div className="min-h-screen flex flex-col font-sans w-full bg-[#fafaf9] dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 transition-colors duration-200">
      <Navbar />
      {pageBody}
      <Footer />
    </div>
  );
}

