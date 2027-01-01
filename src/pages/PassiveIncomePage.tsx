import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import DashboardLayout from '../components/dashboard/DashboardLayout';
import { useAuth } from '../contexts/AuthContext';
import {
  passiveIncomeService,
  DEFAULT_PASSIVE_INCOME_SETTINGS,
  type PassiveIncomeSettings
} from '../lib/passiveIncomeService';
import { toBengaliNumber } from '../data/categoryCatalog';
import {
  PassiveHeroIllustration,
  WhatIsPassiveIllustration,
  HowToStartIllustration,
  SellerCodeIllustration,
  CommissionRateIllustration,
  PolicyShieldIllustration
} from '../components/passive-income/PassiveIllustrations';
import {
  TrendingUp,
  CheckCircle2,
  HelpCircle,
  Rocket,
  Settings,
  ShieldCheck,
  ChevronDown,
  Award,
  Clock,
  Copy,
  Check,
  Lock,
  KeyRound
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { GlassButton } from '@/components/liquid-glass';
import { GlassLayer } from '@/components/liquid-glass';

type AccordionKey = 'what' | 'how' | 'seller-code' | 'commission' | 'policy';

export default function PassiveIncomePage() {
  const navigate = useNavigate();
  const { user, profile, refreshProfile } = useAuth();
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<PassiveIncomeSettings>(DEFAULT_PASSIVE_INCOME_SETTINGS);
  const [liveDeliveredCount, setLiveDeliveredCount] = useState<number>(profile?.order_count || 0);
  const [activeReferralCode, setActiveReferralCode] = useState<string | null>(profile?.referral_code || null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Interactive Accordion state (open 'what' by default like reference #2)
  const [openSection, setOpenSection] = useState<AccordionKey | null>('what');

  const requiredOrders = Math.max(1, Number(settings.required_orders) || 7);
  const commissionPerProduct = Math.max(0, Number(settings.commission_per_product) || 1);
  const deliveredCount = Math.max(liveDeliveredCount, profile?.order_count || 0);
  const remainingOrders = Math.max(0, requiredOrders - deliveredCount);
  const progressPercent = Math.min(100, Math.round((deliveredCount / requiredOrders) * 100));

  useEffect(() => {
    if (profile?.referral_code) {
      setActiveReferralCode(profile.referral_code);
    }
  }, [profile?.referral_code]);

  useEffect(() => {
    if (user?.id) {
      loadData();
    } else {
      passiveIncomeService.getSettings().then(setSettings).catch(() => {});
      setLoading(false);
    }
  }, [user?.id]);

  const loadData = async () => {
    try {
      const [cfg, liveCount, existingCode] = await Promise.all([
        passiveIncomeService.getSettings(),
        passiveIncomeService.getLiveDeliveredOrderCount(user!.id, profile?.order_count || 0),
        passiveIncomeService.getUserReferralCode(user!.id)
      ]);
      setSettings(cfg);
      setLiveDeliveredCount(liveCount);

      const reqOrders = Math.max(1, Number(cfg.required_orders) || 7);
      if (existingCode) {
        setActiveReferralCode(existingCode);
      } else if (liveCount >= reqOrders) {
        const newCode = await passiveIncomeService.ensureReferralCode(user!.id, liveCount, reqOrders);
        if (newCode) {
          setActiveReferralCode(newCode);
          await refreshProfile();
        }
      }
    } catch (e) {
      console.error('Error loading passive income data:', e);
    } finally {
      setLoading(false);
    }
  };

  const handleCopyCode = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const toggleSection = (key: AccordionKey) => {
    setOpenSection(prev => (prev === key ? null : key));
  };

  if (loading) {
    return (
      <DashboardLayout>
        <div className="max-w-3xl mx-auto space-y-4 pb-20">
          <div className="h-36 w-full bg-zinc-200 dark:bg-zinc-800 rounded-xl" />
          <div className="h-12 w-full bg-zinc-200 dark:bg-zinc-800 rounded-[10px]" />
          <div className="h-24 w-full bg-zinc-200 dark:bg-zinc-800 rounded-xl" />
          <div className="h-44 bg-zinc-200 dark:bg-zinc-800 rounded-xl" />
          <div className="h-14 bg-zinc-200 dark:bg-zinc-800 rounded-xl" />
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <div className="max-w-3xl mx-auto space-y-3.5 sm:space-y-4 pb-20">

        {/* 1. HERO BANNER CARD */}
        <section className="relative overflow-hidden rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-4 sm:p-6" data-glass-host="">
          <GlassLayer tint={0.5} swell={false} />
          <div className="grid grid-cols-12 items-center gap-2 sm:gap-5">
            <div className="col-span-7 sm:col-span-7 space-y-1.5 sm:space-y-2 z-10">
              <h1 className="text-2xl min-[400px]:text-[28px] sm:text-4xl font-bold text-[#104b98] dark:text-zinc-50 tracking-tight leading-none">
                প্যাসিভ ইনকাম
              </h1>
              <p className="text-[12.5px] min-[400px]:text-sm sm:text-base font-semibold text-zinc-800 dark:text-zinc-200 leading-snug">
                “বেক্সো BD দিয়ে গড়ুন আপনার{' '}
                <span className="text-[#c2410c] dark:text-orange-400 font-bold">
                  প্যাসিভ আয়ের নতুন সুযোগ
                </span>
                ”
              </p>
              <p className="text-[11px] sm:text-xs font-medium text-zinc-600 dark:text-zinc-400 leading-snug">
                Bexo BD-এর মাধ্যমে গড়ে তুলুন অতিরিক্ত আয়ের সুযোগ
              </p>
              <div className="pt-0.5 inline-flex items-center gap-1.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-2.5 py-1 rounded-[8px]">
                <Rocket className="w-3.5 h-3.5 text-[#c2410c] shrink-0" strokeWidth={1.5} />
                <span className="text-[10.5px] sm:text-xs font-semibold text-zinc-700 dark:text-zinc-200">
                  ছোট একটি উদ্যোগ, বড় একটি সম্ভাবনা!
                </span>
              </div>
            </div>

            <div className="col-span-5 sm:col-span-5 flex items-center justify-end">
              <PassiveHeroIllustration className="w-full max-w-[165px] sm:max-w-[225px] h-auto" />
            </div>
          </div>
        </section>

        {/* Optional Admin Notice / Paused Banner */}
        {(!settings.enabled || settings.notice_text) && (
          <div className={`rounded-xl p-3.5 text-xs sm:text-sm font-semibold border ${
            !settings.enabled
              ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/50 text-rose-700 dark:text-rose-300'
              : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/50 text-amber-800 dark:text-amber-300'
          }`}>
            {!settings.enabled
              ? 'অ্যাডমিন প্যানেল থেকে প্যাসিভ ইনকাম প্রোগ্রাম আপাতত সাময়িকভাবে বন্ধ রাখা হয়েছে।'
              : settings.notice_text}
          </div>
        )}

        {/* 2. PRIMARY CTA BUTTON: "প্যাসিভ ইনকাম শুরু করুন »" */}
        <div>
          <GlassButton
            type="button"
            onClick={() => navigate('/dashboard/passive-income/dashboard')}
            className="w-full py-3.5 sm:py-4 px-6 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white font-bold text-base sm:text-lg active:scale-[0.99] transition-colors duration-150 flex items-center justify-center gap-2.5 cursor-pointer"
           material="tinted" tint={0.5}>
            <Rocket className="w-5 h-5 shrink-0" strokeWidth={1.5} />
            <span>প্যাসিভ ইনকাম শুরু করুন »</span>
          </GlassButton>
        </div>

        {/* 3. VISIBLE SELLER CODE BOX */}
        <section className="rounded-xl bg-zinc-900 dark:bg-[#111113] p-3.5 sm:p-4 text-white border border-zinc-800" data-glass-host="">
          <GlassLayer tint={0.5} swell={false} />
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <h2 className="text-xs sm:text-sm font-bold flex items-center gap-1.5">
                <KeyRound className="w-4 h-4 text-amber-400 shrink-0" strokeWidth={1.5} />
                <span>আপনার সেলার কোড</span>
              </h2>
              <p className="text-[11px] text-zinc-300 leading-snug">
                {activeReferralCode
                  ? `নতুন সেলার রেজিস্ট্রেশনের সময় এই কোডটি শেয়ার করুন — প্রতিটি ডেলিভারি প্রোডাক্টে ${toBengaliNumber(commissionPerProduct)} টাকা কমিশন পাবেন।`
                  : `${toBengaliNumber(requiredOrders)}টি অর্ডার সম্পূর্ণ ডেলিভারি হলেই আপনার নিজস্ব সেলার কোডটি এখানে আনলক হয়ে যাবে।`}
              </p>
            </div>

            {activeReferralCode ? (
              <div className="flex items-center justify-between gap-2 bg-zinc-800/80 p-1.5 pl-3 rounded-[10px] border border-zinc-700 shrink-0">
                <span className="font-mono tabular-nums text-base sm:text-lg font-bold tracking-widest text-amber-300">
                  {activeReferralCode}
                </span>
                <GlassButton
                  type="button"
                  onClick={() => handleCopyCode(activeReferralCode)}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-[8px] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                 material="tinted" tint={0.5}>
                  {copiedCode ? <Check className="w-3.5 h-3.5" strokeWidth={1.5} /> : <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />}
                  <span>{copiedCode ? 'কপি হয়েছে' : 'কপি'}</span>
                </GlassButton>
              </div>
            ) : (
              <div className="bg-zinc-800/80 px-3 py-2 rounded-[10px] border border-zinc-700 space-y-1.5 min-w-[215px] shrink-0">
                <div className="flex items-center justify-between gap-2 text-[11px] font-semibold">
                  <span className="inline-flex items-center gap-1 text-amber-200">
                    <Lock className="w-3 h-3 shrink-0" strokeWidth={1.5} />
                    <span>আর {toBengaliNumber(remainingOrders)}টি ডেলিভারি বাকি</span>
                  </span>
                  <span className="font-mono tabular-nums text-white">
                    {toBengaliNumber(deliveredCount)}/{toBengaliNumber(requiredOrders)}
                  </span>
                </div>
                <div className="w-full h-1.5 bg-zinc-700 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#c2410c] rounded-full transition-all duration-300"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        </section>

        {/* 4. INTERACTIVE ACCORDION LIST */}
        <div className="space-y-2.5">

          {/* Item 1: প্যাসিভ ইনকাম কি? */}
          <AccordionCard
            isOpen={openSection === 'what'}
            onToggle={() => toggleSection('what')}
            icon={<HelpCircle className="w-4 h-4 sm:w-5 sm:h-5 text-[#104b98] dark:text-sky-400" strokeWidth={1.5} />}
            iconBg="bg-zinc-100 dark:bg-zinc-800"
            title="প্যাসিভ ইনকাম কি?"
          >
            <div className="grid grid-cols-1 min-[400px]:grid-cols-12 items-center gap-3 sm:gap-5">
              <div className="min-[400px]:col-span-5 flex justify-center">
                <WhatIsPassiveIllustration className="w-full max-w-[165px] sm:max-w-[190px] h-auto" />
              </div>
              <div className="min-[400px]:col-span-7">
                <p className="text-xs sm:text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed font-medium">
                  আপনার তত্ত্বাবধায়নে একটা সেলস টিম তাদের নিজেদের প্রফিট অর্জনের জন্য সেল করবে, যার উপর আপনি একটা সেলস কমিশন পেতে থাকবেন। এবং আপনার অবর্তমানেও সেই ইনকাম অব্যাহত থাকবে।
                </p>
              </div>
            </div>
          </AccordionCard>

          {/* Item 2: কিভাবে প্যাসিভ ইনকাম করবেন? */}
          <AccordionCard
            isOpen={openSection === 'how'}
            onToggle={() => toggleSection('how')}
            icon={<Settings className="w-4 h-4 sm:w-5 sm:h-5 text-emerald-600 dark:text-emerald-400" strokeWidth={1.5} />}
            iconBg="bg-zinc-100 dark:bg-zinc-800"
            title="কিভাবে প্যাসিভ ইনকাম করবেন?"
          >
            <div className="grid grid-cols-1 min-[400px]:grid-cols-12 items-center gap-3 sm:gap-5">
              <div className="min-[400px]:col-span-7 space-y-2.5 order-2 min-[400px]:order-1">
                <p className="text-xs sm:text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed font-medium">
                  বিনা পুঁজিতে স্মার্ট ইনকাম হিসেবে রিসেলিং বিজনেসে সবাই আগ্রহী হচ্ছে। আপনি শুধু এই সকল আগ্রহী সেলারদের আপনার সেলার কোড ব্যবহার করিয়ে অ্যাপসে রেজিস্ট্রেশন করিয়ে, একজন লিডার হিসেবে তাদের প্রাথমিক পর্যায়ে সেলস সম্পর্কিত কিছু বিষয়ে সাপোর্ট দিবেন। শুরু হয়ে যাবে আপনার প্যাসিভ ইনকাম।
                </p>
              </div>
              <div className="min-[400px]:col-span-5 flex justify-center order-1 min-[400px]:order-2">
                <HowToStartIllustration className="w-full max-w-[145px] sm:max-w-[170px] h-auto" />
              </div>
            </div>
          </AccordionCard>

          {/* Item 3: সেলার কোড কি এবং কিভাবে পাবেন? */}
          <AccordionCard
            isOpen={openSection === 'seller-code'}
            onToggle={() => toggleSection('seller-code')}
            icon={<Award className="w-4 h-4 sm:w-5 sm:h-5 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />}
            iconBg="bg-zinc-100 dark:bg-zinc-800"
            title="সেলার কোড কি এবং কিভাবে পাবেন?"
          >
            <div className="grid grid-cols-1 min-[400px]:grid-cols-12 items-center gap-3 sm:gap-5">
              <div className="min-[400px]:col-span-5 flex justify-center">
                <SellerCodeIllustration className="w-full max-w-[155px] sm:max-w-[180px] h-auto" />
              </div>
              <div className="min-[400px]:col-span-7 space-y-2.5">
                <p className="text-xs sm:text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed font-medium">
                  আপনার একাউন্ট থেকে{' '}
                  <span className="font-bold text-[#c2410c] dark:text-orange-400">{toBengaliNumber(requiredOrders)} টি অর্ডার</span>{' '}
                  সম্পূর্ণভাবে ডেলিভারি হওয়ার পর আপনি হয়ে যাবেন বেক্সো বিডির একজন ভেরিফাইড সেলার। ভেরিফাইড সেলার হওয়ার সাথে সাথে আপনি একটা সেলার কোড পেয়ে যাবেন।
                </p>
                {activeReferralCode ? (
                  <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 rounded-xl p-2.5 flex items-center justify-between gap-2">
                    <div>
                      <p className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">আপনার সেলার কোড</p>
                      <p className="text-sm font-bold font-mono tabular-nums tracking-wider text-zinc-900 dark:text-zinc-50">
                        {activeReferralCode}
                      </p>
                    </div>
                    <GlassButton
                      type="button"
                      onClick={() => handleCopyCode(activeReferralCode)}
                      className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-[8px] text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                     material="tinted" tint={0.5}>
                      {copiedCode ? <Check className="w-3.5 h-3.5" strokeWidth={1.5} /> : <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />}
                      <span>{copiedCode ? 'কপি হয়েছে' : 'কপি'}</span>
                    </GlassButton>
                  </div>
                ) : (
                  <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-2.5">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 mb-1.5">
                      <span>{toBengaliNumber(requiredOrders)}টি অর্ডার ডেলিভারি টার্গেট</span>
                      <span className="font-mono tabular-nums text-[#104b98] dark:text-sky-400">
                        {toBengaliNumber(deliveredCount)} / {toBengaliNumber(requiredOrders)}
                      </span>
                    </div>
                    <div className="w-full h-2 bg-zinc-200 dark:bg-zinc-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#c2410c] rounded-full transition-all duration-300"
                        style={{ width: `${progressPercent}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </AccordionCard>

          {/* Item 4: সেলস কমিশন রেট */}
          <AccordionCard
            isOpen={openSection === 'commission'}
            onToggle={() => toggleSection('commission')}
            icon={<TrendingUp className="w-4 h-4 sm:w-5 sm:h-5 text-[#104b98] dark:text-sky-400" strokeWidth={1.5} />}
            iconBg="bg-zinc-100 dark:bg-zinc-800"
            title="সেলস কমিশন রেট"
          >
            <div className="grid grid-cols-1 min-[460px]:grid-cols-12 items-center gap-3 sm:gap-5">
              <div className="min-[460px]:col-span-4 flex justify-center">
                <CommissionRateIllustration className="w-full max-w-[145px] sm:max-w-[165px] h-auto" />
              </div>
              <div className="min-[460px]:col-span-8 space-y-3">
                <p className="text-xs sm:text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed font-medium">
                  আপাতত প্রতিটি প্রোডাক্ট ডেলিভারি হওয়ার পর আপনি {toBengaliNumber(commissionPerProduct)} টাকা করে ফিক্সড কমিশন পাবেন। ভবিষ্যতে এটি লেভেল অনুযায়ী আপডেট হতে পারে।
                </p>
                <div className="overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800">
                  <table className="w-full text-xs sm:text-sm">
                    <thead className="bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800">
                      <tr>
                        <th className="px-3 py-2 text-left font-bold text-zinc-800 dark:text-zinc-100">লেভেল</th>
                        <th className="px-3 py-2 text-right font-bold text-zinc-800 dark:text-zinc-100">কমিশন রেট</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800 bg-white dark:bg-[#111113]">
                      <tr>
                        <td className="px-3 py-2 font-medium text-zinc-700 dark:text-zinc-200">
                          ১ম লেভেল (সরাসরি রেফারেল)
                        </td>
                        <td className="px-3 py-2 text-right font-bold text-emerald-600 dark:text-emerald-400 font-mono tabular-nums whitespace-nowrap">
                          ৳ {toBengaliNumber(commissionPerProduct.toFixed(2))} / প্রোডাক্ট
                        </td>
                      </tr>
                      <tr>
                        <td className="px-3 py-2 text-zinc-400 italic">অন্যান্য লেভেল</td>
                        <td className="px-3 py-2 text-right text-zinc-400 italic">এখনো চালু হয়নি</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </AccordionCard>

          {/* Item 5: বেক্সো বিডির নীতি ও শর্তাবলী */}
          <AccordionCard
            isOpen={openSection === 'policy'}
            onToggle={() => toggleSection('policy')}
            icon={<ShieldCheck className="w-4 h-4 sm:w-5 sm:h-5 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />}
            iconBg="bg-zinc-100 dark:bg-zinc-800"
            title="বেক্সো বিডির নীতি ও শর্তাবলী"
          >
            <div className="grid grid-cols-1 min-[420px]:grid-cols-12 items-center gap-3 sm:gap-5">
              <div className="min-[420px]:col-span-4 flex justify-center">
                <PolicyShieldIllustration className="w-full max-w-[140px] sm:max-w-[160px] h-auto" />
              </div>
              <div className="min-[420px]:col-span-8">
                <ul className="space-y-2.5 text-xs sm:text-sm text-zinc-700 dark:text-zinc-300 font-medium">
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" strokeWidth={1.5} />
                    <span>বেক্সো বিডি সেলারদের থেকে কোনো প্রকার ফি বা ইনভেস্টমেন্ট নিয়ে থাকে না।</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" strokeWidth={1.5} />
                    <span>বেক্সো বিডি কাস্টমারের কাছ থেকে কোনো প্রকার অগ্রিম টাকা গ্রহণ করে থাকে না।</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" strokeWidth={1.5} />
                    <span>প্রোডাক্ট এর প্রফিট কম করার অনুরোধ করা হলো যেন কাস্টমার প্রোডাক্টটি হাতে পেয়ে সন্তুষ্ট হয়।</span>
                  </li>
                </ul>
              </div>
            </div>
          </AccordionCard>
        </div>

        {/* 5. BENEFITS SECTION */}
        <section className="pt-2 space-y-3">
          <div className="flex items-center gap-3">
            <div className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800" />
            <h2 className="text-sm sm:text-base font-bold text-[#104b98] dark:text-zinc-100 whitespace-nowrap">
              প্যাসিভ ইনকামের সুবিধা
            </h2>
            <div className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800" />
          </div>

          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            {/* Benefit 1 */}
            <div className="rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-3 sm:p-4 flex flex-col items-center justify-center text-center gap-2">
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-[8px] bg-zinc-100 dark:bg-zinc-800 text-[#104b98] dark:text-sky-400 flex items-center justify-center">
                <Clock className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={1.5} />
              </div>
              <p className="text-[11px] sm:text-xs font-bold text-zinc-800 dark:text-zinc-100 leading-tight">
                সময় ও পরিশ্রম কম লাগে
              </p>
            </div>

            {/* Benefit 2 */}
            <div className="rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-3 sm:p-4 flex flex-col items-center justify-center text-center gap-2">
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-[8px] bg-zinc-100 dark:bg-zinc-800 text-[#c2410c] dark:text-orange-400 flex items-center justify-center">
                <TrendingUp className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={1.5} />
              </div>
              <p className="text-[11px] sm:text-xs font-bold text-zinc-800 dark:text-zinc-100 leading-tight">
                নিয়মিত আয় হয়
              </p>
            </div>

            {/* Benefit 3 */}
            <div className="rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-3 sm:p-4 flex flex-col items-center justify-center text-center gap-2">
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-[8px] bg-zinc-100 dark:bg-zinc-800 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                <ShieldCheck className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={1.5} />
              </div>
              <p className="text-[11px] sm:text-xs font-bold text-zinc-800 dark:text-zinc-100 leading-tight">
                নিরাপদ ও বিশ্বস্ত প্ল্যাটফর্ম
              </p>
            </div>
          </div>
        </section>
      </div>
    </DashboardLayout>
  );
}

/**
 * Compact Accordion Card with crisp zinc hairline surfaces.
 */
function AccordionCard({
  isOpen,
  onToggle,
  icon,
  iconBg,
  title,
  children,
}: {
  isOpen: boolean;
  onToggle: () => void;
  icon: React.ReactNode;
  iconBg: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 overflow-hidden transition-colors">
      <GlassButton
        type="button"
        onClick={onToggle}
        aria-expanded={isOpen}
        className={`w-full px-3.5 sm:px-4 py-3 flex items-center justify-between gap-3 text-left cursor-pointer transition-colors ${
          isOpen
            ? 'bg-zinc-50 dark:bg-zinc-900'
            : 'bg-white hover:bg-zinc-50 dark:bg-[#111113] dark:hover:bg-zinc-900/60'
        }`}
       material="tinted" tint={0.5}>
        <div className="flex items-center gap-2.5 min-w-0">
          <div className={`w-7 h-7 sm:w-8 sm:h-8 rounded-[8px] flex items-center justify-center shrink-0 ${iconBg}`}>
            {icon}
          </div>
          <span className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100 truncate">
            {title}
          </span>
        </div>

        <span
          className={`w-6 h-6 rounded-[8px] flex items-center justify-center shrink-0 transition-transform duration-200 ${
            isOpen ? 'rotate-180 text-[#c2410c]' : 'text-zinc-500'
          }`}
        >
          <ChevronDown className="w-4 h-4" strokeWidth={1.5} />
        </span>
      </GlassButton>

      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden"
          >
            <div className="px-4 py-3.5 sm:px-5 sm:py-4 border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113]">
              {children}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
