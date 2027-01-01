import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import DashboardLayout from '../components/dashboard/DashboardLayout';
import { useAuth } from '../contexts/AuthContext';
import {
  passiveIncomeService,
  DEFAULT_PASSIVE_INCOME_SETTINGS,
  PassiveIncomeSettings,
  PassiveStats,
  PassiveTransaction
} from '../lib/passiveIncomeService';
import { toBengaliNumber } from '../data/categoryCatalog';
import { PassiveDashboardBannerIllustration } from '../components/passive-income/PassiveIllustrations';
import {
  Crown,
  Wallet,
  Clock,
  Users,
  ShoppingCart,
  BarChart3,
  Calendar,
  Eye,
  Lightbulb,
  TrendingUp,
  ArrowLeft,
  ArrowDownToLine,
  ArrowUpRight,
  Copy,
  Check,
  CheckCircle2,
  AlertCircle,
  Lock,
  X,
  History
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { GlassButton } from '@/components/liquid-glass';
import { GlassLayer } from '@/components/liquid-glass';

interface DailyCommissionRow {
  dateKey: string;
  displayDate: string;
  orders: number;
  commission: number;
}

export default function PassiveIncomeDashboardPage() {
  const navigate = useNavigate();
  const { user, profile, refreshProfile } = useAuth();

  const [stats, setStats] = useState<PassiveStats | null>(null);
  const [transactions, setTransactions] = useState<PassiveTransaction[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedDays, setSelectedDays] = useState<7 | 10 | 30>(10);
  const [showAllHistoryModal, setShowAllHistoryModal] = useState(false);

  // Withdraw modal state
  const [showWithdrawModal, setShowWithdrawModal] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawMethod, setWithdrawMethod] = useState('bkash');
  const [accountInfo, setAccountInfo] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [settings, setSettings] = useState<PassiveIncomeSettings>(DEFAULT_PASSIVE_INCOME_SETTINGS);
  const [copiedCode, setCopiedCode] = useState(false);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [liveDeliveredCount, setLiveDeliveredCount] = useState<number>(profile?.order_count || 0);
  const [activeReferralCode, setActiveReferralCode] = useState<string | null>(profile?.referral_code || null);

  const requiredOrders = Math.max(1, Number(settings.required_orders) || 7);
  const commissionPerProduct = Math.max(0, Number(settings.commission_per_product) || 1);
  const minWithdraw = Math.max(1, Number(settings.min_withdraw_amount) || 100);
  const maxWithdraw = Math.max(minWithdraw, Number(settings.max_withdraw_amount) || 50000);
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
      const [cfg, s, t, liveCount, existingCode] = await Promise.all([
        passiveIncomeService.getSettings(),
        passiveIncomeService.getStats(user!.id),
        passiveIncomeService.getTransactions(user!.id),
        passiveIncomeService.getLiveDeliveredOrderCount(user!.id, profile?.order_count || 0),
        passiveIncomeService.getUserReferralCode(user!.id)
      ]);
      setSettings(cfg);
      setStats(s);
      setTransactions(t);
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
      console.error('Error loading passive income dashboard data:', e);
    } finally {
      setLoading(false);
    }
  };

  // Group Level-1 commission transactions by date for the selected window
  const periodSummary = useMemo(() => {
    const cutoff = new Date();
    cutoff.setHours(0, 0, 0, 0);
    cutoff.setDate(cutoff.getDate() - (selectedDays - 1));

    const commissionTrx = transactions.filter((t) => {
      if (t.type !== 'commission') return false;
      const statusLower = (t.status || 'completed').toLowerCase();
      if (statusLower !== 'completed' && statusLower !== 'approved') return false;
      return new Date(t.created_at).getTime() >= cutoff.getTime();
    });

    const grouped = new Map<string, DailyCommissionRow>();

    for (const trx of commissionTrx) {
      const dt = new Date(trx.created_at);
      const dateKey = dt.toISOString().slice(0, 10);
      const displayDate = dt.toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric'
      });

      const prev = grouped.get(dateKey);
      if (prev) {
        prev.orders += 1;
        prev.commission += Number(trx.amount) || 0;
      } else {
        grouped.set(dateKey, {
          dateKey,
          displayDate,
          orders: 1,
          commission: Number(trx.amount) || 0
        });
      }
    }

    const rows = Array.from(grouped.values()).sort((a, b) => b.dateKey.localeCompare(a.dateKey));
    const totalOrders = rows.reduce((sum, r) => sum + r.orders, 0);
    const totalCommission = rows.reduce((sum, r) => sum + r.commission, 0);

    return { rows, totalOrders, totalCommission };
  }, [transactions, selectedDays]);

  const handleWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.id || !stats) return;

    const amount = parseFloat(withdrawAmount);
    if (isNaN(amount) || amount < minWithdraw) {
      setMsg({ type: 'error', text: `সর্বনিম্ন ${toBengaliNumber(minWithdraw)} টাকা উইথড্র করা যাবে।` });
      return;
    }
    if (amount > maxWithdraw) {
      setMsg({ type: 'error', text: `সর্বোচ্চ ${toBengaliNumber(maxWithdraw)} টাকা উইথড্র করা যাবে।` });
      return;
    }

    if (amount > stats.balance) {
      setMsg({ type: 'error', text: 'আপনার ব্যালেন্সে পর্যাপ্ত টাকা নেই।' });
      return;
    }

    setSubmitting(true);
    try {
      await passiveIncomeService.requestWithdrawal(user.id, amount, withdrawMethod, accountInfo);
      setMsg({ type: 'success', text: 'উইথড্র রিকোয়েস্ট সফলভাবে পাঠানো হয়েছে।' });
      setShowWithdrawModal(false);
      setWithdrawAmount('');
      setAccountInfo('');
      loadData();
    } catch (e: any) {
      setMsg({ type: 'error', text: e.message || 'কিছু সমস্যা হয়েছে।' });
    } finally {
      setSubmitting(false);
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedCode(true);
    setMsg({ type: 'success', text: 'সেলার কোড কপি হয়েছে!' });
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const formatTaka = (val: number) => {
    const fixed = Number.isInteger(val) ? val.toLocaleString('en-US') : val.toFixed(2);
    return `৳ ${fixed}`;
  };

  if (loading) {
    return (
      <DashboardLayout>
        <div className="max-w-3xl mx-auto space-y-4 pb-20">
          <div className="h-28 w-full bg-zinc-200 dark:bg-zinc-800 rounded-xl" />
          <div className="grid grid-cols-3 gap-2.5">
            <div className="h-28 bg-zinc-200 dark:bg-zinc-800 rounded-xl" />
            <div className="h-28 bg-zinc-200 dark:bg-zinc-800 rounded-xl" />
            <div className="h-28 bg-zinc-200 dark:bg-zinc-800 rounded-xl" />
          </div>
          <div className="h-32 bg-zinc-200 dark:bg-zinc-800 rounded-xl" />
          <div className="h-32 bg-zinc-200 dark:bg-zinc-800 rounded-xl" />
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <div className="max-w-3xl mx-auto space-y-3 sm:space-y-4 pb-20">

        {/* Back to Passive Income Policy Page */}
        <div className="flex items-center justify-between">
          <GlassButton
            type="button"
            onClick={() => navigate('/dashboard/passive-income')}
            className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#104b98] dark:text-sky-400 hover:text-[#c2410c] transition-colors cursor-pointer"
           tint={0.5}>
            <ArrowLeft className="w-4 h-4" strokeWidth={1.5} />
            <span>প্যাসিভ ইনকাম নীতিমালা ও নির্দেশনা</span>
          </GlassButton>
          <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
            লেভেল-১: ৳{toBengaliNumber(commissionPerProduct.toFixed(2))} / প্রোডাক্ট
          </span>
        </div>

        {!settings.enabled && (
          <div className="rounded-xl p-3 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/50 text-xs font-semibold text-rose-700 dark:text-rose-300">
            অ্যাডমিন প্যানেল থেকে নতুন প্যাসিভ কমিশন যোগ আপাতত সাময়িকভাবে বন্ধ রাখা হয়েছে। আপনার পূর্বের অর্জিত ব্যালেন্স উত্তোলন করতে পারবেন।
          </div>
        )}

        {/* 1. HERO BANNER: প্যাসিভ ইনকাম ড্যাশবোর্ড */}
        <section className="relative overflow-hidden rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 px-3.5 py-3 sm:px-5 sm:py-4" data-glass-host="">
          <GlassLayer tint={0.5} swell={false} />
          <div className="grid grid-cols-12 items-center gap-2">
            <div className="col-span-7 sm:col-span-8 space-y-1 z-10">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-[8px] bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center shrink-0">
                  <Crown className="w-4 h-4 sm:w-5 sm:h-5 text-[#c2410c]" strokeWidth={1.5} />
                </div>
                <h1 className="text-lg min-[380px]:text-xl sm:text-2xl font-bold text-[#104b98] dark:text-zinc-50 tracking-tight leading-tight">
                  প্যাসিভ ইনকাম ড্যাশবোর্ড
                </h1>
              </div>
              <p className="text-[11px] sm:text-xs font-medium text-zinc-600 dark:text-zinc-400 leading-snug">
                আপনার টিম ও ইনকাম সংক্রান্ত সকল তথ্য এখানে দেখুন
              </p>
            </div>

            <div className="col-span-5 sm:col-span-4 flex justify-end">
              <PassiveDashboardBannerIllustration className="w-full max-w-[140px] sm:max-w-[175px] h-auto" />
            </div>
          </div>
        </section>

        {/* 2. TOP 3 KPI SUMMARY CARDS */}
        <section className="grid grid-cols-3 gap-2 sm:gap-3">
          {/* Card 1: মোট কমিশন */}
          <div className="rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-2.5 sm:p-4 flex flex-col justify-between">
            <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2.5">
              <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-[8px] bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[#104b98] dark:text-sky-400 flex items-center justify-center shrink-0">
                <Wallet className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={1.5} />
              </div>
              <div className="min-w-0">
                <p className="text-[10.5px] sm:text-xs font-semibold text-zinc-600 dark:text-zinc-400 truncate">
                  মোট কমিশন
                </p>
                <p className="text-sm sm:text-xl font-bold text-zinc-900 dark:text-zinc-50 font-mono tabular-nums leading-tight mt-0.5">
                  {formatTaka(stats?.totalEarned || 0)}
                </p>
              </div>
            </div>
            <p className="text-[9.5px] sm:text-[11px] text-zinc-500 dark:text-zinc-400 mt-1.5 leading-tight">
              সর্বমোট অর্জিত আয়
            </p>
          </div>

          {/* Card 2: উপলব্ধ ব্যালেন্স (with active Withdraw trigger) */}
          <div className="rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-2.5 sm:p-4 flex flex-col justify-between">
            <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2.5">
              <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-[8px] bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Wallet className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={1.5} />
              </div>
              <div className="min-w-0">
                <p className="text-[10.5px] sm:text-xs font-semibold text-zinc-600 dark:text-zinc-400 truncate">
                  উপলব্ধ ব্যালেন্স
                </p>
                <p className="text-sm sm:text-xl font-bold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums leading-tight mt-0.5">
                  {formatTaka(stats?.balance || 0)}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-between gap-1 mt-1.5">
              <span className="text-[9.5px] sm:text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                উত্তোলনযোগ্য অর্থ
              </span>
              <GlassButton
                type="button"
                onClick={() => setShowWithdrawModal(true)}
                className="px-2 py-0.5 rounded-[8px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-[9.5px] sm:text-[11px] font-semibold transition-colors cursor-pointer shrink-0 whitespace-nowrap"
               material="tinted" tint={0.5}>
                উইথড্র
              </GlassButton>
            </div>
          </div>

          {/* Card 3: অপেক্ষমাণ কমিশন / প্রসেসিং */}
          <div className="rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-2.5 sm:p-4 flex flex-col justify-between">
            <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2.5">
              <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-[8px] bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
                <Clock className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={1.5} />
              </div>
              <div className="min-w-0">
                <p className="text-[10.5px] sm:text-xs font-semibold text-zinc-600 dark:text-zinc-400 truncate">
                  অপেক্ষমাণ কমিশন
                </p>
                <p className="text-sm sm:text-xl font-bold text-[#c2410c] dark:text-orange-400 font-mono tabular-nums leading-tight mt-0.5">
                  {formatTaka(stats?.pendingCommission || 0)}
                </p>
              </div>
            </div>
            <p className="text-[9.5px] sm:text-[11px] text-zinc-500 dark:text-zinc-400 mt-1.5 leading-tight">
              প্রক্রিয়াধীন রয়েছে
            </p>
          </div>
        </section>

        {/* 3. SELLER CODE & 7-ORDER POLICY BAR */}
        <section className="rounded-xl bg-zinc-900 dark:bg-[#111113] p-3.5 sm:p-4 text-white border border-zinc-800" data-glass-host="">
          <GlassLayer tint={0.5} swell={false} />
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <h2 className="text-xs sm:text-sm font-bold flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" strokeWidth={1.5} />
                <span>আপনার সেলার কোড (লেভেল-১ রেফারেল)</span>
              </h2>
              <p className="text-[11px] text-zinc-300 leading-snug">
                নতুন সেলারদের আপনার কোডে রেজিস্ট্রেশন করালে তাদের প্রতিটি ডেলিভারি প্রোডাক্টে {toBengaliNumber(commissionPerProduct)} টাকা কমিশন পাবেন।
              </p>
            </div>

            {activeReferralCode ? (
              <div className="flex items-center justify-between gap-2 bg-zinc-800/80 p-1.5 pl-3 rounded-[10px] border border-zinc-700 shrink-0">
                <span className="font-mono tabular-nums text-base sm:text-lg font-bold tracking-widest text-amber-300">
                  {activeReferralCode}
                </span>
                <GlassButton
                  type="button"
                  onClick={() => copyToClipboard(activeReferralCode)}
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
                    <span>{toBengaliNumber(requiredOrders)} অর্ডার হলে কোড পাবেন ({toBengaliNumber(remainingOrders)} বাকি)</span>
                  </span>
                  <span className="font-mono tabular-nums text-white">{toBengaliNumber(deliveredCount)}/{toBengaliNumber(requiredOrders)}</span>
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

        {/* 4. মোট টিম মেম্বার */}
        <section className="rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-3 sm:p-4 space-y-3" data-glass-host="">
          <GlassLayer tint={0.5} swell={false} />
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-zinc-100 dark:border-zinc-800">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-[8px] bg-zinc-100 dark:bg-zinc-800 text-[#104b98] dark:text-sky-400 flex items-center justify-center">
                <Users className="w-4 h-4" strokeWidth={1.5} />
              </div>
              <h2 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-50">
                মোট টিম মেম্বার
              </h2>
            </div>
            <div className="px-2.5 py-1 rounded-md bg-zinc-100 dark:bg-zinc-800 text-[#104b98] dark:text-sky-400 text-xs sm:text-sm font-bold tabular-nums">
              মোট: {toBengaliNumber(stats?.referralCount || 0)} জন
            </div>
          </div>

          <div className="grid grid-cols-4 gap-1.5 sm:gap-3">
            {/* Level 1: Active */}
            <div className="rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-[#104b98]/30 dark:border-sky-700/50 p-2 sm:p-3 text-center">
              <p className="text-[11px] sm:text-xs font-bold text-[#104b98] dark:text-sky-400">
                লেভেল-১
              </p>
              <div className="mt-1.5 flex items-center justify-center gap-1.5">
                <Users className="w-4 h-4 sm:w-5 sm:h-5 text-[#104b98] dark:text-sky-400 shrink-0" strokeWidth={1.5} />
                <span className="text-base sm:text-xl font-bold text-zinc-900 dark:text-zinc-50 font-mono tabular-nums">
                  {toBengaliNumber(stats?.referralCount || 0)}
                </span>
              </div>
              <p className="mt-1 text-[9px] sm:text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                সক্রিয়
              </p>
            </div>

            {/* Level 2, 3, 4: Muted Grayscale Watermark */}
            {[2, 3, 4].map((lvl) => (
              <div
                key={`member-lvl-${lvl}`}
                aria-disabled="true"
                className="rounded-xl bg-zinc-100/70 dark:bg-zinc-900/40 border border-dashed border-zinc-300/80 dark:border-zinc-800 p-2 sm:p-3 text-center opacity-50 select-none"
              >
                <p className="text-[11px] sm:text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                  লেভেল-{toBengaliNumber(lvl)}
                </p>
                <div className="mt-1.5 flex items-center justify-center gap-1">
                  <Users className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-zinc-400 shrink-0" strokeWidth={1.5} />
                  <span className="text-sm sm:text-lg font-bold text-zinc-400 font-mono tabular-nums">
                    ০
                  </span>
                </div>
                <p className="mt-1 text-[8.5px] sm:text-[10px] font-medium text-zinc-400 flex items-center justify-center gap-0.5">
                  <Lock className="w-2.5 h-2.5 shrink-0" strokeWidth={1.5} />
                  <span>চালু নেই</span>
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* 5. মোট টিম ডেলিভারি অর্ডার */}
        <section className="rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-3 sm:p-4 space-y-3" data-glass-host="">
          <GlassLayer tint={0.5} swell={false} />
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-zinc-100 dark:border-zinc-800">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-[8px] bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
                <ShoppingCart className="w-4 h-4" strokeWidth={1.5} />
              </div>
              <h2 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-50">
                মোট টিম ডেলিভারি অর্ডার
              </h2>
            </div>
            <div className="px-2.5 py-1 rounded-md bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 text-xs sm:text-sm font-bold tabular-nums">
              মোট: {toBengaliNumber(stats?.teamDeliveredOrders || 0)} টি
            </div>
          </div>

          <div className="grid grid-cols-4 gap-1.5 sm:gap-3">
            {/* Level 1: Active */}
            <div className="rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-emerald-500/30 dark:border-emerald-700/50 p-2 sm:p-3 text-center">
              <p className="text-[11px] sm:text-xs font-bold text-emerald-700 dark:text-emerald-400">
                লেভেল-১
              </p>
              <div className="mt-1.5 flex items-center justify-center gap-1.5">
                <ShoppingCart className="w-4 h-4 sm:w-5 sm:h-5 text-emerald-600 dark:text-emerald-400 shrink-0" strokeWidth={1.5} />
                <span className="text-base sm:text-xl font-bold text-zinc-900 dark:text-zinc-50 font-mono tabular-nums">
                  {toBengaliNumber(stats?.teamDeliveredOrders || 0)}
                </span>
              </div>
              <p className="mt-1 text-[9px] sm:text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                সক্রিয়
              </p>
            </div>

            {/* Level 2, 3, 4: Muted Grayscale Watermark */}
            {[2, 3, 4].map((lvl) => (
              <div
                key={`order-lvl-${lvl}`}
                aria-disabled="true"
                className="rounded-xl bg-zinc-100/70 dark:bg-zinc-900/40 border border-dashed border-zinc-300/80 dark:border-zinc-800 p-2 sm:p-3 text-center opacity-50 select-none"
              >
                <p className="text-[11px] sm:text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                  লেভেল-{toBengaliNumber(lvl)}
                </p>
                <div className="mt-1.5 flex items-center justify-center gap-1">
                  <ShoppingCart className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-zinc-400 shrink-0" strokeWidth={1.5} />
                  <span className="text-sm sm:text-lg font-bold text-zinc-400 font-mono tabular-nums">
                    ০
                  </span>
                </div>
                <p className="mt-1 text-[8.5px] sm:text-[10px] font-medium text-zinc-400 flex items-center justify-center gap-0.5">
                  <Lock className="w-2.5 h-2.5 shrink-0" strokeWidth={1.5} />
                  <span>চালু নেই</span>
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* 6. গত ১০ দিনের টিম সেলস কমিশন */}
        <section className="rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-3 sm:p-4 space-y-3" data-glass-host="">
          <GlassLayer tint={0.5} swell={false} />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-[8px] bg-zinc-100 dark:bg-zinc-800 text-[#104b98] dark:text-sky-400 flex items-center justify-center shrink-0">
                <BarChart3 className="w-4 h-4" strokeWidth={1.5} />
              </div>
              <h2 className="text-xs min-[380px]:text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-50 truncate">
                গত {toBengaliNumber(selectedDays)} দিনের টিম সেলস কমিশন
              </h2>
            </div>

            <div className="flex items-center gap-1 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-2.5 py-1 shrink-0">
              <Calendar className="w-3.5 h-3.5 text-[#104b98] dark:text-sky-400 shrink-0" strokeWidth={1.5} />
              <select
                value={selectedDays}
                onChange={(e) => setSelectedDays(Number(e.target.value) as 7 | 10 | 30)}
                aria-label="সময়কাল নির্বাচন করুন"
                className="bg-transparent text-[11px] sm:text-xs font-semibold text-zinc-800 dark:text-zinc-100 outline-none cursor-pointer"
              >
                <option value={7}>শেষ ৭ দিন</option>
                <option value={10}>শেষ ১০ দিন</option>
                <option value={30}>শেষ ৩০ দিন</option>
              </select>
            </div>
          </div>

          {/* 3 Mini Metric Cards */}
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            <div className="rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-2.5 flex items-center gap-2">
              <ShoppingCart className="w-5 h-5 text-[#104b98] dark:text-sky-400 shrink-0" strokeWidth={1.5} />
              <div className="min-w-0">
                <p className="text-[10px] sm:text-xs font-medium text-zinc-600 dark:text-zinc-400 truncate">
                  মোট অর্ডার
                </p>
                <p className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-50 font-mono tabular-nums">
                  {toBengaliNumber(periodSummary.totalOrders)}
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-2.5 flex items-center gap-2">
              <div className="w-6 h-6 rounded-[8px] bg-emerald-600 text-white text-xs font-bold flex items-center justify-center shrink-0">
                ৳
              </div>
              <div className="min-w-0">
                <p className="text-[10px] sm:text-xs font-medium text-zinc-600 dark:text-zinc-400 truncate">
                  মোট কমিশন
                </p>
                <p className="text-sm sm:text-base font-bold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
                  {formatTaka(periodSummary.totalCommission)}
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-2.5 flex items-center gap-2">
              <Calendar className="w-5 h-5 text-[#c2410c] dark:text-orange-400 shrink-0" strokeWidth={1.5} />
              <div className="min-w-0">
                <p className="text-[10px] sm:text-xs font-medium text-zinc-600 dark:text-zinc-400 truncate">
                  সময়কাল
                </p>
                <p className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-50 font-mono tabular-nums">
                  {toBengaliNumber(selectedDays)} দিন
                </p>
              </div>
            </div>
          </div>

          {/* Daily Commission Table */}
          <div className="overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800">
            <table className="w-full text-xs sm:text-sm">
              <thead className="bg-zinc-900 dark:bg-zinc-950 text-white">
                <tr>
                  <th className="px-3 sm:px-4 py-2.5 text-left font-semibold">তারিখ</th>
                  <th className="px-3 sm:px-4 py-2.5 text-center font-semibold">অর্ডার</th>
                  <th className="px-3 sm:px-4 py-2.5 text-right font-semibold">কমিশন</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800 bg-white dark:bg-[#111113]">
                {periodSummary.rows.length > 0 ? (
                  periodSummary.rows.slice(0, 3).map((row) => (
                    <tr key={row.dateKey} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/60 transition-colors">
                      <td className="px-3 sm:px-4 py-2.5 font-medium text-zinc-700 dark:text-zinc-200 whitespace-nowrap tabular-nums">
                        <span className="inline-flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-zinc-400 shrink-0" strokeWidth={1.5} />
                          <span>{row.displayDate}</span>
                        </span>
                      </td>
                      <td className="px-3 sm:px-4 py-2.5 text-center font-semibold text-zinc-800 dark:text-zinc-100 font-mono tabular-nums">
                        {toBengaliNumber(row.orders)}
                      </td>
                      <td className="px-3 sm:px-4 py-2.5 text-right font-bold text-emerald-600 dark:text-emerald-400 font-mono tabular-nums whitespace-nowrap">
                        {formatTaka(row.commission)}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={3} className="px-4 py-6 text-center text-xs text-zinc-500 dark:text-zinc-400">
                      গত {toBengaliNumber(selectedDays)} দিনে কোনো লেভেল-১ টিম ডেলিভারি কমিশন যোগ হয়নি।
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* View More Button */}
          <GlassButton
            type="button"
            onClick={() => setShowAllHistoryModal(true)}
            className="w-full py-2.5 px-4 rounded-[10px] border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-[#104b98] dark:text-sky-400 font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
           material="tinted" tint={0.5}>
            <Eye className="w-4 h-4" strokeWidth={1.5} />
            <span>আরও দেখুন (View More) »</span>
          </GlassButton>
        </section>

        {/* 7. BOTTOM MOTIVATIONAL TIP BANNER */}
        <section className="rounded-xl bg-zinc-50 dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 px-3.5 py-3 flex items-center justify-between gap-2" data-glass-host="">
          <GlassLayer tint={0.5} swell={false} />
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-[8px] bg-amber-100 dark:bg-amber-950/50 text-[#c2410c] dark:text-amber-400 flex items-center justify-center shrink-0">
              <Lightbulb className="w-4 h-4" strokeWidth={1.5} />
            </div>
            <p className="text-[11.5px] sm:text-xs font-semibold text-zinc-800 dark:text-zinc-200 leading-snug">
              আপনার টিম যত বড় হবে, তত বেশি হবে আপনার প্যাসিভ ইনকাম!
            </p>
          </div>
          <TrendingUp className="w-4 h-4 text-[#104b98] dark:text-sky-400 shrink-0" strokeWidth={1.5} />
        </section>

      </div>

      {/* ========================================================================= */}
      {/* FULL HISTORY MODAL                                                        */}
      {/* ========================================================================= */}
      <AnimatePresence>
        {showAllHistoryModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/65">
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 14 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 14 }}
              className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 w-full max-w-xl rounded-xl shadow-xl overflow-hidden max-h-[88vh] flex flex-col"
            >
              <div className="px-5 py-4 bg-zinc-900 dark:bg-zinc-950 text-white flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2.5">
                  <History className="w-5 h-5 text-amber-400" strokeWidth={1.5} />
                  <div>
                    <h3 className="text-sm sm:text-base font-bold">সকল টিম কমিশন ও উইথড্র হিস্ট্রি</h3>
                    <p className="text-[11px] text-zinc-300">লেভেল-১ রেফারেল কমিশন এবং উত্তোলনের তালিকা</p>
                  </div>
                </div>
                <GlassButton
                  type="button"
                  onClick={() => setShowAllHistoryModal(false)}
                  className="p-1.5 rounded-[8px] bg-white/10 hover:bg-white/20 transition-colors cursor-pointer"
                 material="tinted" tint={0.5}>
                  <X className="w-4 h-4" strokeWidth={1.5} />
                </GlassButton>
              </div>

              <div className="p-4 sm:p-5 space-y-4 overflow-y-auto custom-scrollbar">
                {/* Daily aggregated table for selected period */}
                {periodSummary.rows.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-xs font-bold text-zinc-500 uppercase">
                      তারিখ অনুযায়ী কমিশন (শেষ {toBengaliNumber(selectedDays)} দিন)
                    </h4>
                    <div className="overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800">
                      <table className="w-full text-xs sm:text-sm">
                        <thead className="bg-zinc-100 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200">
                          <tr>
                            <th className="px-3 py-2 text-left font-bold">তারিখ</th>
                            <th className="px-3 py-2 text-center font-bold">অর্ডার</th>
                            <th className="px-3 py-2 text-right font-bold">কমিশন</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                          {periodSummary.rows.map((row) => (
                            <tr key={`modal-${row.dateKey}`}>
                              <td className="px-3 py-2 font-medium text-zinc-700 dark:text-zinc-200 tabular-nums">{row.displayDate}</td>
                              <td className="px-3 py-2 text-center font-mono tabular-nums">{toBengaliNumber(row.orders)}</td>
                              <td className="px-3 py-2 text-right font-bold text-emerald-600 dark:text-emerald-400 font-mono tabular-nums">
                                {formatTaka(row.commission)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Complete Transactions List */}
                <div className="space-y-2">
                  <h4 className="text-xs font-bold text-zinc-500 uppercase">
                    সর্বশেষ লেনদেন সমূহ
                  </h4>
                  <div className="divide-y divide-zinc-100 dark:divide-zinc-800 border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
                    {transactions.length > 0 ? (
                      transactions.map((trx) => (
                        <div key={trx.id} className="p-3 flex items-center justify-between bg-white dark:bg-[#111113]">
                          <div className="flex items-center gap-3">
                            <div
                              className={`w-8 h-8 rounded-[8px] flex items-center justify-center shrink-0 ${
                                trx.type === 'commission'
                                  ? 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400'
                                  : 'bg-orange-100 dark:bg-orange-950/50 text-[#c2410c] dark:text-orange-400'
                              }`}
                            >
                              {trx.type === 'commission' ? (
                                <ArrowUpRight className="w-4 h-4" strokeWidth={1.5} />
                              ) : (
                                <ArrowDownToLine className="w-4 h-4" strokeWidth={1.5} />
                              )}
                            </div>
                            <div>
                              <p className="text-xs sm:text-sm font-semibold text-zinc-800 dark:text-zinc-100">
                                {trx.type === 'commission' ? 'সেলস কমিশন (লেভেল-১)' : 'উইথড্র রিকোয়েস্ট'}
                              </p>
                              <p className="text-[10px] text-zinc-500 tabular-nums">
                                {new Date(trx.created_at).toLocaleDateString('bn-BD')} ·{' '}
                                {trx.status === 'pending' ? 'পেন্ডিং' : 'সফল'}
                              </p>
                            </div>
                          </div>
                          <p
                            className={`text-xs sm:text-sm font-bold font-mono tabular-nums ${
                              trx.type === 'commission' ? 'text-emerald-600 dark:text-emerald-400' : 'text-[#c2410c] dark:text-orange-400'
                            }`}
                          >
                            {trx.type === 'commission' ? '+' : '-'} ৳ {trx.amount}
                          </p>
                        </div>
                      ))
                    ) : (
                      <div className="p-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
                        এখনো কোনো ট্রানজ্যাকশন নেই।
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ========================================================================= */}
      {/* WITHDRAW MODAL                                                            */}
      {/* ========================================================================= */}
      <AnimatePresence>
        {showWithdrawModal && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/65">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 w-full max-w-md rounded-xl shadow-xl overflow-hidden"
            >
              <div className="p-5 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
                <h3 className="text-lg font-bold text-zinc-900 dark:text-zinc-50">উইথড্র রিকোয়েস্ট</h3>
                <GlassButton
                  type="button"
                  onClick={() => setShowWithdrawModal(false)}
                  className="p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-[8px] transition-colors cursor-pointer"
                 tint={0.5}>
                  <X className="w-5 h-5" strokeWidth={1.5} />
                </GlassButton>
              </div>

              <form onSubmit={handleWithdraw} className="p-5 space-y-4">
                <div className="bg-emerald-50 dark:bg-emerald-950/30 p-4 rounded-xl border border-emerald-200/80 dark:border-emerald-800/50">
                  <p className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold mb-1">উপলব্ধ প্যাসিভ ব্যালেন্স</p>
                  <p className="text-2xl font-bold text-zinc-900 dark:text-zinc-50 font-mono tabular-nums">
                    ৳ {(stats?.balance || 0).toFixed(2)}
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-600 dark:text-zinc-400 mb-1.5 tabular-nums">
                    টাকার পরিমাণ (সর্বনিম্ন {toBengaliNumber(minWithdraw)}৳ — সর্বোচ্চ {toBengaliNumber(maxWithdraw)}৳)
                  </label>
                  <input
                    type="number"
                    value={withdrawAmount}
                    onChange={(e) => setWithdrawAmount(e.target.value)}
                    placeholder="উদাঃ ৫০০"
                    className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-4 py-3 focus:border-[#c2410c] outline-none font-mono tabular-nums text-base"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-600 dark:text-zinc-400 mb-1.5">পেমেন্ট মেথড</label>
                  <select
                    value={withdrawMethod}
                    onChange={(e) => setWithdrawMethod(e.target.value)}
                    className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-4 py-3 focus:border-[#c2410c] outline-none text-sm font-semibold"
                  >
                    <option value="bkash">বিকাশ (পার্সোনাল)</option>
                    <option value="nagad">নগদ (পার্সোনাল)</option>
                    <option value="rocket">রকেট</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-600 dark:text-zinc-400 mb-1.5">একাউন্ট নম্বর</label>
                  <input
                    type="text"
                    value={accountInfo}
                    onChange={(e) => setAccountInfo(e.target.value)}
                    placeholder="আপনার নম্বরটি লিখুন"
                    className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-4 py-3 focus:border-[#c2410c] outline-none font-mono tabular-nums text-sm"
                    required
                  />
                </div>

                <GlassButton
                  type="submit"
                  disabled={submitting}
                  className="w-full bg-[#c2410c] hover:bg-[#9a3412] disabled:bg-zinc-400 text-white py-3.5 rounded-[10px] font-bold transition-colors flex items-center justify-center gap-2 cursor-pointer"
                 material="tinted" tint={0.5}>
                  {submitting ? 'প্রসেসিং হচ্ছে...' : 'রিকোয়েস্ট পাঠান'}
                </GlassButton>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Toast Message */}
      {msg && (
        <div
          className={`fixed bottom-24 left-1/2 -translate-x-1/2 px-5 py-3 rounded-xl shadow-lg z-[70] text-white font-semibold text-xs sm:text-sm flex items-center gap-2.5 ${
            msg.type === 'success' ? 'bg-emerald-600' : 'bg-rose-600'
          }`}
        >
          {msg.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" strokeWidth={1.5} /> : <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />}
          <span>{msg.text}</span>
          <GlassButton type="button" onClick={() => setMsg(null)} className="ml-1 opacity-70 hover:opacity-100 cursor-pointer" tint={0.5}>
            ×
          </GlassButton>
        </div>
      )}
    </DashboardLayout>
  );
}
