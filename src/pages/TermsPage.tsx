import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import SEO from '../components/SEO';
import { useInPublicLayout } from '../components/PublicLayout';
import { ROUTE_META_MAP, buildLegalSchemas } from '../data/seoRoutes';
import {
  getCachedSiteSocialSettings,
  getDeliveryChargesSummary,
  getSiteSocialSettings,
  SiteSocialSettings,
  getFormattedOfficeAddress,
  getSupportHours,
  getWithdrawalPolicySummary,
} from '../lib/siteSettingsService';
import { Scale, Truck, Wallet, RotateCcw, ArrowRight } from 'lucide-react';

export default function TermsPage() {
  const meta = ROUTE_META_MAP['/terms'];
  const inPublicLayout = useInPublicLayout();
  const ContentTag = inPublicLayout ? 'div' : 'main';
  const [siteSettings, setSiteSettings] = useState<SiteSocialSettings>(() => getCachedSiteSocialSettings());

  useEffect(() => {
    let active = true;
    const load = () => {
      getSiteSocialSettings()
        .then((data) => {
          if (active && data) setSiteSettings(data);
        })
        .catch(() => {});
    };
    load();
    window.addEventListener('bexo_site_settings_updated', load);
    window.addEventListener('bexo_delivery_settings_updated', load);
    return () => {
      active = false;
      window.removeEventListener('bexo_site_settings_updated', load);
      window.removeEventListener('bexo_delivery_settings_updated', load);
    };
  }, []);

  const phone = siteSettings.call_center_phone.trim();
  const email = siteSettings.call_center_email.trim();
  const officeAddress = getFormattedOfficeAddress(siteSettings);
  const supportHours = getSupportHours(siteSettings);
  const deliveryCharges = getDeliveryChargesSummary(siteSettings);
  const withdrawPolicy = getWithdrawalPolicySummary(siteSettings);
  const directContactText = [phone ? `${phone} নম্বরে` : '', email ? `${email} ঠিকানায়` : '']
    .filter(Boolean)
    .join(' অথবা ');

  const pageBody = (
    <>
      <SEO
        title={meta.title}
        description={meta.description}
        path={meta.path}
        lang={meta.lang}
        schema={buildLegalSchemas('/terms')}
      />
      <ContentTag className="flex-grow w-full max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14 pb-20">
        <article className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-6 sm:p-10 space-y-8">
          <header className="border-b border-zinc-200 dark:border-zinc-800 pb-6 space-y-3">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-[8px] bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-400 text-xs font-semibold">
              <Scale className="w-4 h-4 shrink-0" strokeWidth={1.5} />
              <span>প্ল্যাটফর্ম ব্যবহারের শর্তাবলী</span>
            </div>
            <h1 className="text-2xl sm:text-4xl font-bold text-zinc-900 dark:text-white tracking-tight">
              ব্যবহারের শর্তাবলী — BexoBD Dropshipping
            </h1>
            <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-300 leading-relaxed">
              বেক্সো বিডি (BexoBD Dropshipping) প্ল্যাটফর্মে রিসেলার, ড্রপশিপার বা ভেন্ডর হিসেবে নিবন্ধন ও ব্যবসা পরিচালনার পূর্বে নিচের নীতিমালা ও শর্তাবলী মনোযোগ সহকারে পড়ে নেওয়ার অনুরোধ করা হলো।
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
              সর্বশেষ আপডেট: ৩০ নভেম্বর ২০২৬ | অফিস: {officeAddress} | সাপোর্ট: {supportHours}
            </p>
          </header>

          <section className="space-y-3">
            <h2 className="text-xl sm:text-2xl font-bold text-zinc-900 dark:text-white flex items-center gap-2">
              <Truck className="w-5 h-5 text-[#c2410c] dark:text-orange-400 shrink-0" strokeWidth={1.5} />
              <span>১. অর্ডার প্রসেসিং ও ক্যাশ অন ডেলিভারি (COD) নীতিমালা</span>
            </h2>
            <p className="text-sm sm:text-base text-zinc-700 dark:text-zinc-300 leading-relaxed">
              BexoBD বাংলাদেশের ৬৪ জেলায় ক্যাশ অন ডেলিভারি (COD) সুবিধা প্রদান করে। একজন রিসেলার হিসেবে আপনি পণ্য আগে থেকে স্টক না করেই আমাদের হোলসেল রেটে অর্ডার প্লেস করতে পারেন:
            </p>
            <ul className="list-disc pl-6 space-y-2 text-sm sm:text-base text-zinc-700 dark:text-zinc-300 leading-relaxed">
              <li>
                <strong>ডেলিভারি চার্জ ও সময়:</strong> ঢাকা সিটির মধ্যে ক্যাশ অন ডেলিভারি চার্জ {deliveryCharges.dhakaBn} টাকা (সময় ২৪-৪৮ ঘণ্টা), সাব-ঢাকা / ঢাকার আশেপাশে {deliveryCharges.subDhakaBn} টাকা এবং ঢাকার বাইরে {deliveryCharges.outsideBn} টাকা (সময় ৪৮-৭২ ঘণ্টা)। একই ঠিকানায় একাধিক প্রোডাক্ট একটি ডেলিভারি চার্জেই পাঠানো যায়।
              </li>
              <li>
                <strong>নতুন রিসেলার ভেরিফিকেশন:</strong> নতুন রিসেলারদের ট্রাস্ট ভেরিফিকেশনের জন্য প্রথম ২টি অর্ডারের ডেলিভারি চার্জ অগ্রিম প্রদান করতে হয়। ২টি সফল ডেলিভারির পর আর কোনো ডেলিভারি চার্জ অগ্রিম দিতে হয় না।
              </li>
              <li>
                <strong>প্রতিদিন কুরিয়ার বুকিং:</strong> প্রতিদিন বিকেল ৩টার মধ্যে কনফার্ম হওয়া অর্ডারগুলো একই দিনে কুরিয়ারে বুকিং দেওয়া হয়; বিকেল ৩টার পরের অর্ডার পরবর্তী কার্যদিবসে প্রসেস হয়।
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl sm:text-2xl font-bold text-zinc-900 dark:text-white flex items-center gap-2">
              <RotateCcw className="w-5 h-5 text-[#104b98] dark:text-sky-400 shrink-0" strokeWidth={1.5} />
              <span>২. অর্ডার বাতিল, রিটার্ন নীতিমালা ও প্রোডাক্ট চেকিং নিয়ম</span>
            </h2>
            <p className="text-sm sm:text-base text-zinc-700 dark:text-zinc-300 leading-relaxed">
              প্রোডাক্ট ডেলিভারির সময় কাস্টমারকে অবশ্যই ডেলিভারি ম্যানের সামনে পণ্যটি দেখে বুঝে নিতে হবে; কুরিয়ারের সামনে চেক করে পণ্য না নিলে আলাদা কোনো রিটার্ন চার্জ কাটা হয় না। ডেলিভারি ম্যান চলে যাওয়ার পর এক্সচেঞ্জ করতে চাইলে পুনরায় ডেলিভারি চার্জ প্রযোজ্য হবে। পাশাপাশি অর্ডার বাতিল বা রিটার্নের ক্ষেত্রে: পণ্য ত্রুটিপূর্ণ বা ভুল হলে সম্পূর্ণ অগ্রিম ডেলিভারি চার্জ ওয়ালেটে ফেরত দেওয়া হয় (কোম্পানি বহন করে); আর পণ্য ঠিক থাকা সত্ত্বেও কোনো কারণ ছাড়া বাতিল বা রিটার্ন হলে ডেলিভারি চার্জ কর্তন হবে (রিসেলার/কাস্টমার বহন করবে)।
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl sm:text-2xl font-bold text-zinc-900 dark:text-white flex items-center gap-2">
              <Wallet className="w-5 h-5 text-[#c2410c] dark:text-orange-400 shrink-0" strokeWidth={1.5} />
              <span>৩. প্রফিট নির্ধারণ ও পেমেন্ট ওয়ালেট নীতিমালা</span>
            </h2>
            <h3 className="text-lg font-bold text-zinc-900 dark:text-white">
              বিক্রয়মূল্য ও প্রফিট ওয়ালেট
            </h3>
            <p className="text-sm sm:text-base text-zinc-700 dark:text-zinc-300 leading-relaxed">
              প্রতিটি অর্ডারে নিট প্রফিট = বিক্রয়মূল্য − হোলসেল মূল্য − ডেলিভারি চার্জ; তাই বিক্রয়মূল্য অবশ্যই (হোলসেল মূল্য + ডেলিভারি চার্জ)-এর চেয়ে বেশি হতে হবে। কাস্টমার পার্সেল রিসিভ ও পেমেন্ট সম্পন্ন করার পর আপনার প্রফিট BexoBD ওয়ালেটে যুক্ত হয় এবং সর্বনিম্ন {withdrawPolicy.minAmount} হলেই (উইথড্র ফি: {withdrawPolicy.feeText}) ড্যাশবোর্ড থেকে বিকাশ, নগদ, রকেট বা ব্যাংক অ্যাকাউন্টের মাধ্যমে উত্তোলন করা যায়।
            </p>
            <h3 className="text-lg font-bold text-zinc-900 dark:text-white pt-1">
              সঠিক অর্ডার তথ্য ও অ্যাকাউন্ট ব্যবহার
            </h3>
            <p className="text-sm sm:text-base text-zinc-700 dark:text-zinc-300 leading-relaxed">
              ভুয়া কাস্টমার নম্বর বা মিথ্যা অর্ডার সাবমিট করে সিস্টেমের অপব্যবহার করলে BexoBD কর্তৃপক্ষ সংশ্লিষ্ট অ্যাকাউন্ট স্থগিত বা বাতিল করার অধিকার সংরক্ষণ করে। যেকোনো সহায়তার জন্য{' '}
              {directContactText ? (
                <>{directContactText} ({supportHours}) অথবা </>
              ) : null}
              <Link
                to="/contact"
                className="text-[#c2410c] dark:text-orange-400 font-semibold hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] rounded"
              >
                যোগাযোগ পাতার
              </Link>{' '}
              মাধ্যমে যোগাযোগ করুন।
            </p>
          </section>

          <footer className="pt-4 border-t border-zinc-200 dark:border-zinc-800 flex flex-wrap gap-4 items-center">
            <Link
              to="/privacy-policy"
              className="text-sm font-semibold text-[#c2410c] dark:text-orange-400 hover:underline inline-flex items-center gap-1 min-h-[44px] px-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
            >
              <span>গোপনীয়তা নীতিমালা</span>
              <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
            </Link>
            <Link
              to="/faq"
              className="text-sm font-semibold text-[#104b98] dark:text-sky-400 hover:underline inline-flex items-center gap-1 min-h-[44px] px-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#104b98]"
            >
              <span>সাধারণ জিজ্ঞাসা</span>
              <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
            </Link>
            <Link
              to="/services"
              className="text-sm font-semibold text-[#104b98] dark:text-sky-400 hover:underline inline-flex items-center gap-1 min-h-[44px] px-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#104b98]"
            >
              <span>সার্ভিস সমূহ</span>
              <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
            </Link>
            <Link
              to="/contact"
              className="text-sm font-semibold text-[#c2410c] dark:text-orange-400 hover:underline inline-flex items-center gap-1 min-h-[44px] px-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
            >
              <span>যোগাযোগ</span>
              <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
            </Link>
          </footer>
        </article>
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

