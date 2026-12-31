import { useEffect, useState } from 'react';
import { 
  CircleDollarSign, 
  Wallet, 
  Truck, 
  ShieldCheck, 
  Image as ImageIcon, 
  Zap, 
  Video, 
  Headphones 
} from 'lucide-react';
import {
  getCachedSiteSocialSettings,
  getDeliveryChargesSummary,
  getSiteSocialSettings,
  getSupportHours,
  getWithdrawalPolicySummary,
  type SiteSocialSettings,
} from '../lib/siteSettingsService';

export default function Features() {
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

  const supportHours = getSupportHours(siteSettings);
  const deliveryCharges = getDeliveryChargesSummary(siteSettings);
  const withdrawPolicy = getWithdrawalPolicySummary(siteSettings);

  const features = [
    {
      title: 'বিনা পুঁজিতে শুরু',
      desc: 'আগাম পণ্য ক্রয় বা গুদাম ভাড়া ছাড়াই ফ্রি রেজিস্ট্রেশন ও ফ্রি ড্রপশিপিং কোর্সের মাধ্যমে সম্পূর্ণ ক্যাশ অন ডেলিভারিতে ব্যবসা শুরু করতে পারবেন।',
      icon: CircleDollarSign,
    },
    {
      title: 'ওয়ালেট পেআউট ও উত্তোলন',
      desc: `অর্ডার ডেলিভারি সফলভাবে সম্পন্ন হলে আপনার ওয়ালেটে লাভ যুক্ত হয়; সর্বনিম্ন ${withdrawPolicy.minAmount} হলেই (ফি: ${withdrawPolicy.feeText}) বিকাশ, নগদ, রকেট বা ব্যাংকে উত্তোলন রিকোয়েস্ট করতে পারবেন।`,
      icon: Wallet,
    },
    {
      title: 'ক্যাশ অন ডেলিভারি (COD)',
      desc: `ঢাকা সিটিতে ${deliveryCharges.dhakaBn}৳, সাব-ঢাকা ${deliveryCharges.subDhakaBn}৳ ও ঢাকার বাইরে ${deliveryCharges.outsideBn}৳ চার্জে আপনার শপের নামে ইনভয়েসসহ হোম ডেলিভারি করা হয়।`,
      icon: Truck,
    },
    {
      title: 'রিটার্ন ও বাতিল নীতি',
      desc: 'কাস্টমার কুরিয়ারের সামনে পণ্য চেক করে না নিলে আলাদা রিটার্ন চার্জ নেই। পণ্য ত্রুটিপূর্ণ হলে সম্পূর্ণ অগ্রিম ডেলিভারি চার্জ ওয়ালেটে রিফান্ড করা হয়।',
      icon: ShieldCheck,
    },
    {
      title: 'ছবি দিয়ে সহজ অনুসন্ধান',
      desc: 'কাস্টমারের পাঠানো ছবি দিয়ে ক্যাটালগে দ্রুত পণ্য খুঁজে বের করে অর্ডার প্লেস করার সুবিধা রয়েছে।',
      icon: ImageIcon,
    },
    {
      title: 'নির্ধারিত সময়ে বুকিং',
      desc: 'প্রতিদিন বিকেল ৩টার মধ্যে কনফার্ম অর্ডার একই দিনে কুরিয়ারে বুকিং হয় — ঢাকায় ২৪–৪৮ ঘণ্টা ও ঢাকার বাইরে ৪৮–৭২ ঘণ্টা।',
      icon: Zap,
    },
    {
      title: 'পণ্যের ছবি ও ভিডিও',
      desc: 'প্রযোজ্য পণ্যের বাস্তব ছবি ও ভিডিও ক্যাটালগে পাওয়া যায় যেন আপনি নিজের শপে আত্মবিশ্বাসের সাথে মার্কেটিং করতে পারেন।',
      icon: Video,
    },
    {
      title: 'দৈনিক সাপোর্ট সেন্টার',
      desc: `${supportHours} পর্যন্ত কল সেন্টার, টিকিট ও সাপোর্ট চ্যানেলের মাধ্যমে অর্ডার সহায়তা পাবেন।`,
      icon: Headphones,
    },
  ];

  return (
    <section className="py-12 lg:py-18 bg-white dark:bg-[#09090b] border-b border-zinc-200 dark:border-zinc-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Section Header */}
        <div className="text-center max-w-2xl mx-auto mb-8 lg:mb-10">
          <h2 className="text-2xl sm:text-3xl font-bold text-zinc-900 dark:text-white tracking-tight mb-2">
            আমাদের প্রধান সুবিধাসমূহ
          </h2>
          <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-300">
            ড্রপশিপিং ও রিসেলিং ব্যবসা সহজে পরিচালনার জন্য প্রয়োজনীয় অর্ডার, ডেলিভারি ও হিসাব সুবিধা।
          </p>
        </div>

        {/* 8 Feature Cards Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
          {features.map((feature, idx) => {
            const FeatureIcon = feature.icon;
            return (
              <div
                key={idx}
                className="bg-[#fafaf9] dark:bg-zinc-900 rounded-2xl p-5 sm:p-6 border border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c]/60 flex flex-col justify-between group transition-colors"
              >
                <div>
                  <div className="w-11 h-11 rounded-[10px] bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center text-[#c2410c] dark:text-orange-400 mb-4 group-hover:bg-[#c2410c] group-hover:text-white group-hover:border-[#c2410c] transition-colors">
                    <FeatureIcon className="w-5 h-5 stroke-[1.5]" />
                  </div>
                  <h3 className="text-base sm:text-lg font-semibold text-zinc-900 dark:text-zinc-100 mb-2 group-hover:text-[#c2410c] dark:group-hover:text-orange-400 transition-colors">
                    {feature.title}
                  </h3>
                  <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
                    {feature.desc}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
