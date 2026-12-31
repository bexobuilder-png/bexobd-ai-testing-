import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import SEO from '../components/SEO';
import { useInPublicLayout } from '../components/PublicLayout';
import { ROUTE_META_MAP, buildLegalSchemas } from '../data/seoRoutes';
import {
  getSiteSocialSettings,
  DEFAULT_SITE_SETTINGS,
  SiteSocialSettings,
  getFormattedOfficeAddress,
  getSupportHours,
} from '../lib/siteSettingsService';
import { ShieldCheck, Lock, FileText, Phone, Mail, MessageSquare, ArrowRight } from 'lucide-react';

export default function PrivacyPolicyPage() {
  const meta = ROUTE_META_MAP['/privacy-policy'];
  const inPublicLayout = useInPublicLayout();
  const ContentTag = inPublicLayout ? 'div' : 'main';
  const [siteSettings, setSiteSettings] = useState<SiteSocialSettings>(DEFAULT_SITE_SETTINGS);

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
    return () => {
      active = false;
      window.removeEventListener('bexo_site_settings_updated', load);
    };
  }, []);

  const phone = siteSettings.call_center_phone.trim();
  const email = siteSettings.call_center_email.trim();
  const officeAddress = getFormattedOfficeAddress(siteSettings);
  const supportHours = getSupportHours(siteSettings);

  const pageBody = (
    <>
      <SEO
        title={meta.title}
        description={meta.description}
        path={meta.path}
        lang={meta.lang}
        schema={buildLegalSchemas('/privacy-policy')}
      />
      <ContentTag className="flex-grow w-full max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14 pb-20">
        <article className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-6 sm:p-10 space-y-8">
          <header className="border-b border-zinc-200 dark:border-zinc-800 pb-6 space-y-3">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-[8px] bg-blue-50 dark:bg-sky-950/40 border border-blue-200 dark:border-sky-900/50 text-[#104b98] dark:text-sky-400 text-xs font-semibold">
              <ShieldCheck className="w-4 h-4 shrink-0" strokeWidth={1.5} />
              <span>গোপনীয়তা নীতিমালা</span>
            </div>
            <h1 className="text-2xl sm:text-4xl font-bold text-zinc-900 dark:text-white tracking-tight">
              গোপনীয়তা নীতিমালা — BexoBD Dropshipping
            </h1>
            <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-300 leading-relaxed">
              বেক্সো বিডি (BexoBD Dropshipping) বাংলাদেশের সকল রিসেলার, ড্রপশিপার ও ভেন্ডরদের ব্যক্তিগত তথ্য এবং কাস্টমারের ক্যাশ অন ডেলিভারি (COD) অর্ডারের তথ্য সর্বোচ্চ গোপনীয়তা ও নিরাপত্তার সাথে সংরক্ষণ করে।
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
              সর্বশেষ আপডেট: ৩০ নভেম্বর ২০২৬ | অফিস: {officeAddress} | সাপোর্ট: {supportHours}
            </p>
          </header>

          <section className="space-y-3">
            <h2 className="text-xl sm:text-2xl font-bold text-zinc-900 dark:text-white flex items-center gap-2">
              <FileText className="w-5 h-5 text-[#c2410c] dark:text-orange-400 shrink-0" strokeWidth={1.5} />
              <span>১. আমরা কোন কোন তথ্য সংগ্রহ করি</span>
            </h2>
            <p className="text-sm sm:text-base text-zinc-700 dark:text-zinc-300 leading-relaxed">
              বাংলাদেশে ড্রপশিপিং ও রিসেলিং সেবা নির্বিঘ্নে পরিচালনা করার জন্য BexoBD অ্যাকাউন্ট তৈরি এবং অর্ডার প্রসেসিংয়ের সময় প্রয়োজনীয় তথ্য সংগ্রহ করে থাকে। এর মধ্যে রয়েছে:
            </p>
            <ul className="list-disc pl-6 space-y-2 text-sm sm:text-base text-zinc-700 dark:text-zinc-300 leading-relaxed">
              <li>
                <strong>রিসেলার প্রোফাইল তথ্য:</strong> আপনার নাম, ইমেইল ঠিকানা, সচল মোবাইল নম্বর, ফেসবুক পেজ বা অনলাইন শপের নাম, জেলা, থানা এবং ঠিকানা।
              </li>
              <li>
                <strong>কাস্টমার ও COD ডেলিভারি তথ্য:</strong> অর্ডার বুকিংয়ের সময় কাস্টমারের নাম, ডেলিভারি ঠিকানা এবং ফোন নম্বর শুধুমাত্র কুরিয়ার সার্ভিসের মাধ্যমে সারাদেশে ক্যাশ অন ডেলিভারি (COD) পৌঁছে দেওয়ার উদ্দেশ্যে ব্যবহৃত হয়।
              </li>
              <li>
                <strong>পেমেন্ট ও প্রফিট উত্তোলন তথ্য:</strong> আপনার অর্জিত প্রফিট বিকাশ (bKash), নগদ (Nagad), রকেট (Rocket) বা ব্যাংক অ্যাকাউন্টে পাঠানোর জন্য প্রদত্ত পেমেন্ট অ্যাকাউন্ট নম্বর ও লেনদেন বিবরণী।
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl sm:text-2xl font-bold text-zinc-900 dark:text-white flex items-center gap-2">
              <Lock className="w-5 h-5 text-[#104b98] dark:text-sky-400 shrink-0" strokeWidth={1.5} />
              <span>২. তথ্যের ব্যবহার ও নিরাপত্তা ব্যবস্থা</span>
            </h2>
            <p className="text-sm sm:text-base text-zinc-700 dark:text-zinc-300 leading-relaxed">
              আমাদের ওয়্যারহাউস থেকে সরাসরি আপনার শপের ইনভয়েসে পার্সেল প্যাকিং, কুরিয়ার বুকিং (প্রতিদিন বিকেল ৩টার মধ্যে কনফার্ম হওয়া অর্ডার একই দিনে বুকিং), অর্ডার ট্র্যাকিং এবং কাস্টমার সাপোর্ট দেওয়ার জন্য আপনার প্রদত্ত তথ্য ব্যবহার করা হয়। বেক্সো বিডি কখনোই কোনো রিসেলারের বা গ্রাহকের ব্যক্তিগত ডাটা তৃতীয় পক্ষের বিজ্ঞাপনদাতা বা অননুমোদিত প্রতিষ্ঠানের কাছে বিক্রি বা শেয়ার করে না।
            </p>
            <h3 className="text-lg font-bold text-zinc-900 dark:text-white pt-2">
              সেশন, কুকিজ ও ইনভয়েস সুরক্ষা
            </h3>
            <p className="text-sm sm:text-base text-zinc-700 dark:text-zinc-300 leading-relaxed">
              আপনার ড্যাশবোর্ড লগইন সেশন নিরাপদ রাখতে এনক্রিপ্টেড অথেনটিকেশন টোকেন এবং প্রয়োজনীয় লোকাল ব্রাউজার স্টোরেজ (যেমন থিম পছন্দ ও কার্ট আইটেম) ব্যবহৃত হয়। পাশাপাশি অফিসিয়াল ইনভয়েস ভেরিফিকেশন সিস্টেমে গ্রাহকের সংবেদনশীল তথ্য সর্বসাধারণের কাছ থেকে সুরক্ষিত রাখা হয়।
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl sm:text-2xl font-bold text-zinc-900 dark:text-white">
              ৩. রিসেলারদের অধিকার ও যোগাযোগ
            </h2>
            <p className="text-sm sm:text-base text-zinc-700 dark:text-zinc-300 leading-relaxed">
              আপনি যেকোনো সময় আপনার ড্যাশবোর্ডের প্রোফাইল সেটিংস থেকে ব্যক্তিগত বা শপের তথ্য হালনাগাদ করতে পারবেন। তথ্য সুরক্ষা বা অ্যাকাউন্ট সম্পর্কিত যেকোনো প্রশ্নে আমাদের হেল্পলাইন ({supportHours}) অথবা ইমেইলে যোগাযোগ করতে পারেন।
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              {phone && (
                <a
                  href={`tel:${phone.replace(/[^\d+]/g, '')}`}
                  className="flex items-center gap-3 p-4 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c] transition-colors min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
                >
                  <Phone className="w-5 h-5 text-[#c2410c] dark:text-orange-400 shrink-0" strokeWidth={1.5} />
                  <div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400">হেল্পলাইন / WhatsApp</div>
                    <div className="text-sm font-bold text-zinc-900 dark:text-white tabular-nums">{phone}</div>
                  </div>
                </a>
              )}
              {email && (
                <a
                  href={`mailto:${email}`}
                  className="flex items-center gap-3 p-4 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:border-[#104b98] transition-colors min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#104b98]"
                >
                  <Mail className="w-5 h-5 text-[#104b98] dark:text-sky-400 shrink-0" strokeWidth={1.5} />
                  <div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400">অফিসিয়াল ইমেইল</div>
                    <div className="text-sm font-bold text-zinc-900 dark:text-white">{email}</div>
                  </div>
                </a>
              )}
              {!phone && !email && (
                <Link
                  to="/contact"
                  className="flex items-center gap-3 p-4 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c] transition-colors min-h-[44px] sm:col-span-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
                >
                  <MessageSquare className="w-5 h-5 text-[#c2410c] dark:text-orange-400 shrink-0" strokeWidth={1.5} />
                  <div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400">যোগাযোগ ও সাপোর্ট</div>
                    <div className="text-sm font-bold text-zinc-900 dark:text-white">যোগাযোগ পাতায় সরাসরি বার্তা পাঠান</div>
                  </div>
                </Link>
              )}
            </div>
          </section>

          <footer className="pt-4 border-t border-zinc-200 dark:border-zinc-800 flex flex-wrap gap-4 items-center justify-between">
            <div className="flex flex-wrap gap-4 text-sm font-semibold">
              <Link
                to="/terms"
                className="text-[#c2410c] dark:text-orange-400 hover:underline inline-flex items-center gap-1 min-h-[44px] px-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
              >
                <span>ব্যবহারের শর্তাবলী</span>
                <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
              </Link>
              <Link
                to="/faq"
                className="text-[#104b98] dark:text-sky-400 hover:underline inline-flex items-center gap-1 min-h-[44px] px-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#104b98]"
              >
                <span>সাধারণ জিজ্ঞাসা</span>
                <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
              </Link>
              <Link
                to="/products"
                className="text-[#104b98] dark:text-sky-400 hover:underline inline-flex items-center gap-1 min-h-[44px] px-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#104b98]"
              >
                <span>পণ্যসমূহ</span>
                <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
              </Link>
            </div>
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

