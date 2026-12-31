import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Navbar from '../components/Navbar';
import Contact from '../components/Contact';
import Footer from '../components/Footer';
import SEO from '../components/SEO';
import { useInPublicLayout } from '../components/PublicLayout';
import { ROUTE_META_MAP, buildContactSchemas } from '../data/seoRoutes';
import {
  getCachedSiteSocialSettings,
  getDeliveryChargesSummary,
  getSiteSocialSettings,
  SiteSocialSettings,
  getFormattedOfficeAddress,
  getSupportHours,
} from '../lib/siteSettingsService';
import { ArrowRight, Clock, Headphones, ShieldCheck, Truck } from 'lucide-react';

export default function ContactPage() {
  const meta = ROUTE_META_MAP['/contact'];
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
  const contactChannelsText = [
    phone ? `হেল্পলাইন ${phone} নম্বরে কল বা WhatsApp` : '',
    email ? `${email} ঠিকানায় ইমেইল` : '',
  ]
    .filter(Boolean)
    .join(' অথবা ');

  const pageBody = (
    <>
      <SEO
        title={meta.title}
        description={meta.description}
        path={meta.path}
        lang={meta.lang}
        schema={buildContactSchemas({ phone, email })}
      />
      <ContentTag className="flex-grow flex flex-col">
        <Contact headingLevel="h1" />

        <section className="py-12 lg:py-16 bg-white dark:bg-[#09090b] border-b border-zinc-200 dark:border-zinc-800">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
            <div className="max-w-3xl space-y-3">
              <h2 className="text-2xl sm:text-3xl font-bold text-zinc-900 dark:text-white tracking-tight">
                BexoBD রিসেলার ও কাস্টমার সাপোর্ট নির্দেশিকা
              </h2>
              <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-300 leading-relaxed">
                বাংলাদেশে ড্রপশিপিং ও রিসেলিং পরিচালনা করার সময় অর্ডার বুকিং, কুরিয়ার ট্র্যাকিং, ক্যাশ অন ডেলিভারি (COD) কিংবা প্রফিট উইথড্র নিয়ে যেকোনো প্রয়োজনে আমাদের সাপোর্ট টিমের সাথে সরাসরি যোগাযোগ করতে পারেন। {officeAddress} থেকে আমাদের কেন্দ্রীয় সাপোর্ট ও ওয়্যারহাউস টিম {supportHours} রিসেলারদের সহায়তা প্রদান করে।
              </p>
              <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-300 leading-relaxed">
                যেকোনো অর্ডার বা ইনভয়েস সংক্রান্ত অনুসন্ধানের ক্ষেত্রে অনুগ্রহ করে আপনার অর্ডার নম্বর (INV বা অর্ডার আইডি) এবং কাস্টমারের মোবাইল নম্বর প্রস্তুত রাখুন। কুরিয়ার পার্সেল বিলম্ব, ঠিকানা পরিবর্তন, প্রোডাক্ট রিটার্ন আপডেট কিংবা বিকাশ, নগদ, রকেট ও ব্যাংকে প্রফিট উত্তোলনের যেকোনো অনুরোধ আমাদের সাপোর্ট টিম দ্রুত যাচাই করে সমাধান দেয়।
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              <div className="p-6 rounded-xl bg-[#fafaf9] dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-2">
                <Headphones className="w-5 h-5 text-[#c2410c] dark:text-orange-400 stroke-[1.5]" />
                <h3 className="text-base sm:text-lg font-semibold text-zinc-900 dark:text-white">
                  কল সেন্টার ও WhatsApp সহায়তা
                </h3>
                <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
                  {contactChannelsText
                    ? `অর্ডার কনফার্মেশন, স্টক আপডেট বা জরুরি পার্সেল তথ্য জানতে ${supportHours} ${contactChannelsText} করতে পারেন। ড্যাশবোর্ডে লগইন করা রিসেলাররা সরাসরি সাপোর্ট টিকেটও খুলতে পারেন।`
                    : `অর্ডার কনফার্মেশন, স্টক আপডেট বা জরুরি পার্সেল তথ্য জানতে ${supportHours} উপরের মেসেজ ফর্মের মাধ্যমে বার্তা পাঠাতে পারেন। ড্যাশবোর্ডে লগইন করা রিসেলাররা সরাসরি সাপোর্ট টিকেটও খুলতে পারেন।`}
                </p>
              </div>

              <div className="p-6 rounded-xl bg-[#fafaf9] dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-2">
                <Clock className="w-5 h-5 text-[#c2410c] dark:text-orange-400 stroke-[1.5]" />
                <h3 className="text-base sm:text-lg font-semibold text-zinc-900 dark:text-white">
                  প্রতিদিন বিকেল ৩টা পর্যন্ত একই দিনে বুকিং
                </h3>
                <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
                  প্রতিদিন বিকেল ৩টার মধ্যে কনফার্ম হওয়া অর্ডারসমূহ একই দিনে কুরিয়ারে বুকিং দেওয়া হয়। ঢাকা সিটিতে ২৪-৪৮ ঘণ্টায় ({deliveryCharges.dhakaBn} টাকা), সাব-ঢাকা {deliveryCharges.subDhakaBn} টাকা ও ঢাকার বাইরে ৪৮-৭২ ঘণ্টায় ({deliveryCharges.outsideBn} টাকা) ডেলিভারি হয় এবং কুরিয়ারের সামনে পণ্য চেক করে না নিলে আলাদা রিটার্ন চার্জ লাগে না।
                </p>
              </div>

              <div className="p-6 rounded-xl bg-[#fafaf9] dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-2">
                <ShieldCheck className="w-5 h-5 text-[#c2410c] dark:text-orange-400 stroke-[1.5]" />
                <h3 className="text-base sm:text-lg font-semibold text-zinc-900 dark:text-white">
                  ভেন্ডরশিপ ও ই-কমার্স ওয়েবসাইট সহায়তা
                </h3>
                <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
                  আপনি যদি প্রোডাক্টের উৎপাদক বা আমদানিকারক হয়ে থাকেন এবং BexoBD প্ল্যাটফর্মে ভেন্ডর হিসেবে পণ্য যুক্ত করতে চান, অথবা অটোমেটিক ড্রপশিপিং ওয়েবসাইট নিতে চান, তাহলে মেসেজ ফর্মের মাধ্যমে যোগাযোগ করুন।
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-4 text-sm font-semibold pt-2">
              <Link
                to="/faq"
                className="inline-flex items-center gap-1.5 text-zinc-800 dark:text-zinc-200 hover:text-[#c2410c] dark:hover:text-orange-400 hover:underline min-h-[44px] px-2 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
              >
                <Truck className="w-4 h-4 stroke-[1.5]" />
                <span>ডেলিভারি ও রিটার্ন FAQ দেখুন</span>
                <ArrowRight className="w-4 h-4 stroke-[1.5]" />
              </Link>
              <Link
                to="/products"
                className="inline-flex items-center gap-1.5 text-[#c2410c] dark:text-orange-400 hover:underline min-h-[44px] px-2 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
              >
                <span>হোলসেল পণ্যসমূহ দেখুন</span>
                <ArrowRight className="w-4 h-4 stroke-[1.5]" />
              </Link>
              <Link
                to="/services"
                className="inline-flex items-center gap-1.5 text-zinc-800 dark:text-zinc-200 hover:text-[#c2410c] dark:hover:text-orange-400 hover:underline min-h-[44px] px-2 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
              >
                <span>আমাদের সার্ভিস সমূহ</span>
                <ArrowRight className="w-4 h-4 stroke-[1.5]" />
              </Link>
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

