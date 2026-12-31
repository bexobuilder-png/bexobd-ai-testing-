import { memo, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Truck, Wallet, ShieldCheck } from 'lucide-react';
import Icon from './ui/Icon';
import {
  getCachedSiteSocialSettings,
  getDeliveryChargesSummary,
  getSiteSocialSettings,
  getWithdrawalPolicySummary,
  type SiteSocialSettings,
} from '../lib/siteSettingsService';

function HowItWorksInner() {
  const [siteSettings, setSiteSettings] = useState<SiteSocialSettings>(() => getCachedSiteSocialSettings());

  useEffect(() => {
    let active = true;
    const load = () => {
      getSiteSocialSettings()
        .then((data) => {
          if (active && data) {
            setSiteSettings((prev) => (prev.updated_at === data.updated_at ? prev : data));
          }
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

  const withdrawPolicy = getWithdrawalPolicySummary(siteSettings);
  const deliveryCharges = getDeliveryChargesSummary(siteSettings);
  const steps = [
    {
      num: '১',
      icon: 'user-plus' as const,
      title: 'ফ্রি রেজিস্ট্রেশন করুন',
      text: 'আপনার নাম, মোবাইল নম্বর এবং ফেসবুক পেজ বা অনলাইন শপের নাম দিয়ে বিনামূল্যে রিসেলার অ্যাকাউন্ট খুলুন।',
    },
    {
      num: '২',
      icon: 'download' as const,
      title: 'ছবি ও বিবরণ শেয়ার করুন',
      text: 'ক্যাটালগ থেকে পণ্যের ছবি, বিবরণ ও পাইকারি মূল্য দেখে আপনার পেজ বা শপে নিজের নির্ধারিত বিক্রয়মূল্যে পোস্ট করুন।',
    },
    {
      num: '৩',
      icon: 'truck' as const,
      title: 'কাস্টমারের ঠিকানায় ডেলিভারি',
      text: 'কাস্টমার অর্ডার করলে ড্যাশবোর্ড থেকে অর্ডার সাবমিট করুন; আপনার শপের নামে ইনভয়েস করে কুরিয়ারের মাধ্যমে পাঠানো হবে।',
    },
    {
      num: '৪',
      icon: 'wallet' as const,
      title: 'লাভ হিসাব ও টাকা উত্তোলন',
      text: 'ডেলিভারি সম্পন্ন হওয়ার পর বিক্রয়মূল্য ও পাইকারি মূল্যের পার্থক্য (আপনার লাভ) ওয়ালেটে যুক্ত হবে এবং বিকাশ, নগদ, রকেট বা ব্যাংকে উত্তোলন করতে পারবেন।',
    },
  ];

  return (
    <section className="py-14 sm:py-18 bg-white dark:bg-[#09090b] border-b border-zinc-200 dark:border-zinc-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Header */}
        <div className="text-center max-w-2xl mx-auto mb-10">
          <h2 className="text-2xl sm:text-3xl font-bold text-zinc-900 dark:text-white tracking-tight mb-2.5">
            কীভাবে ড্রপশিপিং কাজ করে ও লাভ হিসাব হয়
          </h2>
          <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-300">
            ৪টি সহজ ধাপে কোনো আগাম পণ্য স্টক ছাড়াই আপনার অনলাইন ব্যবসা পরিচালনা করুন।
          </p>
        </div>

        {/* 4 Steps Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5 mb-8">
          {steps.map((step) => (
            <div
              key={step.num}
              className="bg-[#fafaf9] dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c]/50 p-5 sm:p-6 rounded-2xl flex flex-col gap-3 transition-colors"
            >
              <div className="flex items-center justify-between">
                <div className="w-9 h-9 rounded-[10px] bg-orange-50 dark:bg-orange-950/60 border border-orange-200 dark:border-orange-800 text-[#c2410c] dark:text-orange-400 font-semibold text-base flex items-center justify-center shrink-0 tabular-nums">
                  {step.num}
                </div>
                <div className="w-9 h-9 rounded-[10px] bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center text-zinc-600 dark:text-zinc-300">
                  <Icon name={step.icon} size={18} />
                </div>
              </div>
              <h3 className="text-base sm:text-lg font-semibold text-zinc-900 dark:text-white">
                {step.title}
              </h3>
              <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
                {step.text}
              </p>
            </div>
          ))}
        </div>

        {/* Profit, Payout & Delivery Charges Comparison */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Delivery Charges Matrix */}
          <div className="bg-[#fafaf9] dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-[10px] bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
                <Truck className="w-5 h-5 stroke-[1.5]" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-semibold text-zinc-900 dark:text-white">
                  ডেলিভারি চার্জ ও সময়সূচি (ঢাকা বনাম ঢাকার বাইরে)
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  প্রতিদিন বিকেল ৩টার মধ্যে কনফার্ম অর্ডার একই দিনে বুকিং হয়
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
                <div className="text-xs font-medium text-zinc-600 dark:text-zinc-400">ঢাকা সিটি</div>
                <div className="text-2xl font-semibold text-zinc-900 dark:text-white mt-1 tabular-nums">{deliveryCharges.dhakaBn}৳</div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">সময়: ২৪–৪৮ ঘণ্টা</div>
              </div>
              <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
                <div className="text-xs font-medium text-zinc-600 dark:text-zinc-400">সাব-ঢাকা (আশেপাশে)</div>
                <div className="text-2xl font-semibold text-zinc-900 dark:text-white mt-1 tabular-nums">{deliveryCharges.subDhakaBn}৳</div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">সময়: ২৪–৪৮ ঘণ্টা</div>
              </div>
              <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
                <div className="text-xs font-medium text-[#c2410c] dark:text-orange-400">ঢাকার বাইরে</div>
                <div className="text-2xl font-semibold text-zinc-900 dark:text-white mt-1 tabular-nums">{deliveryCharges.outsideBn}৳</div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">সময়: ৪৮–৭২ ঘণ্টা</div>
              </div>
            </div>

            <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
              একই ঠিকানায় একাধিক পণ্য একটি মাত্র ডেলিভারি চার্জেই পাঠানো যায়। নতুন রিসেলারের প্রথম ২টি অর্ডারে ডেলিভারি চার্জ অগ্রিম পরিশোধযোগ্য; এরপর আর অগ্রিম দিতে হয় না।
            </p>
          </div>

          {/* Profit & Return Policy Matrix */}
          <div className="bg-[#fafaf9] dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-[10px] bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
                <Wallet className="w-5 h-5 stroke-[1.5]" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-semibold text-zinc-900 dark:text-white">
                  প্রফিট উত্তোলন ও রিটার্ন নীতিমালা
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  স্বচ্ছ হিসাব ও নির্ধারিত রিটার্ন শর্তাবলী
                </p>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-2 text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
              <p>
                <strong className="font-semibold text-zinc-900 dark:text-white">লাভ হিসাব:</strong> নিট প্রফিট = বিক্রয়মূল্য − পাইকারি মূল্য − ডেলিভারি চার্জ। অর্ডার সফলভাবে ডেলিভারি হলে প্রফিট ওয়ালেটে যুক্ত হয়।
              </p>
              <p>
                <strong className="font-semibold text-zinc-900 dark:text-white">উত্তোলন নিয়মাবলী:</strong>{' '}
                সর্বনিম্ন উইথড্র:{' '}
                <strong className="font-semibold text-zinc-900 dark:text-white">
                  {withdrawPolicy.minAmount || 'ড্যাশবোর্ডের উইথড্র পেজে প্রদর্শিত'}
                </strong>
                {' · '}উইথড্র ফি:{' '}
                <strong className="font-semibold text-zinc-900 dark:text-white">
                  {withdrawPolicy.feeText || 'উইথড্র রিকোয়েস্টের সময় প্রদর্শিত'}
                </strong>
                {' · '}পেমেন্ট সময়:{' '}
                <strong className="font-semibold text-zinc-900 dark:text-white">
                  {withdrawPolicy.payoutTime || 'অ্যাপ্রুভালের পর নির্ধারিত সময়ে'}
                </strong>
                । বিকাশ, নগদ, রকেট বা ব্যাংকে উত্তোলনযোগ্য।
              </p>
              <p>
                <strong className="font-semibold text-zinc-900 dark:text-white">প্রথম ২ অর্ডার ও রিটার্ন নীতি:</strong> নতুন রিসেলারের প্রথম ২টি অর্ডারে ডেলিভারি চার্জ অগ্রিম পরিশোধযোগ্য। কুরিয়ারের সামনে পণ্য চেক করুন — কাস্টমার পার্সেল গ্রহণ না করলে সেলারের ওপর আলাদা রিটার্ন চার্জ নেই।
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
              <span className="inline-flex items-center gap-1.5 text-zinc-600 dark:text-zinc-400 font-medium">
                <ShieldCheck className="w-4 h-4 text-[#c2410c] dark:text-orange-400 stroke-[1.5]" />
                নীতিমালা বিস্তারিত পড়ুন:
              </span>
              <Link to="/terms" className="text-[#c2410c] dark:text-orange-400 underline min-h-[44px] inline-flex items-center">
                ব্যবহারের শর্তাবলী
              </Link>
              <Link to="/faq" className="text-zinc-800 dark:text-zinc-200 underline min-h-[44px] inline-flex items-center">
                সাধারণ জিজ্ঞাসা (FAQ)
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

const HowItWorks = memo(HowItWorksInner);
export default HowItWorks;
