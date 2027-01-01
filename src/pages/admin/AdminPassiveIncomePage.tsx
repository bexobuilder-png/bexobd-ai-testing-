import React, { useState, useEffect } from 'react';
import {
  TrendingUp,
  Save,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Users,
  Award,
  Wallet,
  Settings,
  Power,
  Search
} from 'lucide-react';
import {
  passiveIncomeService,
  DEFAULT_PASSIVE_INCOME_SETTINGS,
  type PassiveIncomeSettings,
  type AdminPassiveOverview
} from '../../lib/passiveIncomeService';
import { toBengaliNumber } from '../../data/categoryCatalog';
import { GlassButton } from '@/components/liquid-glass';

export default function AdminPassiveIncomePage() {
  const [settings, setSettings] = useState<PassiveIncomeSettings>(DEFAULT_PASSIVE_INCOME_SETTINGS);
  const [overview, setOverview] = useState<AdminPassiveOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<'referrers' | 'commissions'>('referrers');
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    loadAll();
  }, []);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [cfg, ov] = await Promise.all([
        passiveIncomeService.getSettings(),
        passiveIncomeService.getAdminOverview()
      ]);
      setSettings(cfg);
      setOverview(ov);
    } catch (err: any) {
      setToast({ type: 'error', message: err?.message || 'ডাটা লোড করতে সমস্যা হয়েছে।' });
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setToast(null);
    try {
      const updated = await passiveIncomeService.saveSettings(settings);
      setSettings(updated);
      setToast({ type: 'success', message: 'প্যাসিভ ইনকাম সেটিংস সফলভাবে সংরক্ষণ করা হয়েছে!' });
      setTimeout(() => setToast(null), 4000);
    } catch (err: any) {
      setToast({ type: 'error', message: err?.message || 'সেটিংস সেভ করতে সমস্যা হয়েছে।' });
    } finally {
      setSaving(false);
    }
  };

  const filteredReferrers = (overview?.referrers || []).filter((r) => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return true;
    return (
      r.name.toLowerCase().includes(q) ||
      r.email.toLowerCase().includes(q) ||
      r.mobile_number.toLowerCase().includes(q) ||
      r.referral_code.toLowerCase().includes(q)
    );
  });

  const filteredCommissions = (overview?.recentCommissions || []).filter((c) => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return true;
    return (
      c.user_name.toLowerCase().includes(q) ||
      c.title.toLowerCase().includes(q) ||
      c.details.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5 pb-16 text-xs">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-[10px] bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
            <TrendingUp className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <div>
            <h1 className="text-lg font-bold text-zinc-900 dark:text-zinc-50">প্যাসিভ ইনকাম ও রেফারেল সেটিংস</h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              সেলার কোড আনলক শর্ত, প্রোডাক্ট প্রতি কমিশন রেট, উইথড্রয়াল সীমা ও টিম পারফরম্যান্স পরিচালনা করুন।
            </p>
          </div>
        </div>

        <GlassButton
          onClick={loadAll}
          disabled={loading}
          className="h-9 flex items-center justify-center gap-2 px-3.5 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 rounded-[10px] text-xs font-semibold border border-zinc-200 dark:border-zinc-800 cursor-pointer shrink-0 disabled:opacity-50 transition-colors"
         material="tinted" tint={0.5}>
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-[#c2410c] dark:text-orange-400' : ''}`} strokeWidth={1.5} />
          <span>রিফ্রেশ</span>
        </GlassButton>
      </div>

      {toast && (
        <div
          className={`p-3.5 rounded-xl border flex items-center gap-2.5 text-xs font-semibold ${
            toast.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/50 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/50 text-rose-800 dark:text-rose-300'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" strokeWidth={1.5} />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" strokeWidth={1.5} />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      {/* KPI Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-zinc-500 dark:text-zinc-400 text-xs font-semibold">
            <span>সেলার কোডধারী</span>
            <Award className="w-4 h-4 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-50 mt-1.5">
            {toBengaliNumber(overview?.totalReferrers || 0)}
          </p>
        </div>

        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-zinc-500 dark:text-zinc-400 text-xs font-semibold">
            <span>রেফারকৃত ইউজার</span>
            <Users className="w-4 h-4 text-[#104b98] dark:text-blue-400" strokeWidth={1.5} />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-50 mt-1.5">
            {toBengaliNumber(overview?.totalReferredUsers || 0)}
          </p>
        </div>

        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-400 text-xs font-semibold">
            <span>মোট প্রদত্ত কমিশন</span>
            <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" strokeWidth={1.5} />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1.5">
            ৳{toBengaliNumber(overview?.totalCommissionPaid || 0)}
          </p>
        </div>

        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-amber-700 dark:text-amber-400 text-xs font-semibold">
            <span>প্যাসিভ উইথড্র</span>
            <Wallet className="w-4 h-4 text-amber-600 dark:text-amber-400" strokeWidth={1.5} />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400 mt-1.5">
            ৳{toBengaliNumber(overview?.totalWithdrawn || 0)}
          </p>
        </div>
      </div>

      {/* Settings Form */}
      <form onSubmit={handleSave} className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-zinc-100 dark:border-zinc-800">
          <div className="flex items-center gap-2.5">
            <Settings className="w-4 h-4 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
            <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-50">প্যাসিভ ইনকাম কনফিগারেশন</h2>
          </div>

          <GlassButton
            type="button"
            onClick={() => setSettings((s) => ({ ...s, enabled: !s.enabled }))}
            className={`h-9 px-3.5 rounded-[10px] text-xs font-semibold flex items-center gap-2 border cursor-pointer transition-colors ${
              settings.enabled
                ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/50 text-emerald-700 dark:text-emerald-400'
                : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-400'
            }`}
           material="tinted" tint={0.5}>
            <Power className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>{settings.enabled ? 'সিস্টেম চালু আছে (Active)' : 'সিস্টেম বন্ধ আছে (Paused)'}</span>
          </GlassButton>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <div>
            <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
              সেলার কোড আনলকের ন্যূনতম ডেলিভার্ড অর্ডার *
            </label>
            <input
              type="number"
              min={1}
              max={100}
              required
              value={settings.required_orders}
              onChange={(e) => setSettings((s) => ({ ...s, required_orders: Number(e.target.value) || 1 }))}
              className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 font-mono tabular-nums font-bold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
            />
          </div>

          <div>
            <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
              প্রতি প্রোডাক্টে কমিশন (টাকা) *
            </label>
            <input
              type="number"
              min={0}
              step="0.5"
              required
              value={settings.commission_per_product}
              onChange={(e) => setSettings((s) => ({ ...s, commission_per_product: Math.max(0, Number(e.target.value)) }))}
              className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 font-mono tabular-nums font-bold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
            />
          </div>

          <div>
            <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
              সর্বনিম্ন উইথড্র অ্যামাউন্ট (৳) *
            </label>
            <input
              type="number"
              min={10}
              required
              value={settings.min_withdraw_amount}
              onChange={(e) => setSettings((s) => ({ ...s, min_withdraw_amount: Math.max(10, Number(e.target.value)) }))}
              className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 font-mono tabular-nums font-bold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
            />
          </div>

          <div>
            <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
              সর্বোচ্চ উইথড্র অ্যামাউন্ট (৳) *
            </label>
            <input
              type="number"
              min={100}
              required
              value={settings.max_withdraw_amount}
              onChange={(e) => setSettings((s) => ({ ...s, max_withdraw_amount: Math.max(100, Number(e.target.value)) }))}
              className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 font-mono tabular-nums font-bold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
            />
          </div>
        </div>

        <div className="text-xs">
          <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">সেলার ড্যাশবোর্ড নোটিশ / নির্দেশনা</label>
          <textarea
            rows={2}
            value={settings.notice_text}
            onChange={(e) => setSettings((s) => ({ ...s, notice_text: e.target.value }))}
            className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 py-2 text-zinc-800 dark:text-zinc-200 focus:outline-none focus:border-[#c2410c]"
          />
        </div>

        <div className="flex justify-end">
          <GlassButton
            type="submit"
            disabled={saving}
            className="h-9 px-4 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50 transition-colors"
           material="tinted" tint={0.5}>
            <Save className="w-4 h-4" strokeWidth={1.5} />
            <span>{saving ? 'সেভ হচ্ছে...' : 'সেটিংস সেভ করুন'}</span>
          </GlassButton>
        </div>
      </form>

      {/* Oversight Tables */}
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-zinc-50 dark:bg-zinc-900">
          <div className="flex items-center gap-2">
            <GlassButton
              type="button"
              onClick={() => setActiveTab('referrers')}
              className={`h-9 px-3.5 rounded-[10px] text-xs font-semibold cursor-pointer transition-colors border tabular-nums ${
                activeTab === 'referrers'
                  ? 'bg-[#c2410c] text-white border-[#c2410c]'
                  : 'bg-white dark:bg-[#111113] border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
              }`}
             material="tinted" tint={0.5}>
              সেলার কোড তালিকা ({overview?.referrers.length || 0})
            </GlassButton>
            <GlassButton
              type="button"
              onClick={() => setActiveTab('commissions')}
              className={`h-9 px-3.5 rounded-[10px] text-xs font-semibold cursor-pointer transition-colors border tabular-nums ${
                activeTab === 'commissions'
                  ? 'bg-[#c2410c] text-white border-[#c2410c]'
                  : 'bg-white dark:bg-[#111113] border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
              }`}
             material="tinted" tint={0.5}>
              সাম্প্রতিক কমিশন লগ ({overview?.recentCommissions.length || 0})
            </GlassButton>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="নাম, কোড বা ফোন খুঁজুন..."
              className="w-full h-9 pl-9 pr-3 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-none focus:border-[#c2410c]"
            />
          </div>
        </div>

        {activeTab === 'referrers' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-zinc-50 dark:bg-zinc-900 text-zinc-500 dark:text-zinc-400 font-semibold border-b border-zinc-200 dark:border-zinc-800">
                <tr>
                  <th className="py-3 px-4">রিসেলার</th>
                  <th className="py-3 px-4">সেলার কোড</th>
                  <th className="py-3 px-4 text-center">রেফার্ড সেলার</th>
                  <th className="py-3 px-4 text-right">মোট কমিশন</th>
                  <th className="py-3 px-4 text-right">বর্তমান প্যাসিভ ব্যালেন্স</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {filteredReferrers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-zinc-400">
                      এখনো কোনো সেলার কোড আনলক হয়নি।
                    </td>
                  </tr>
                ) : (
                  filteredReferrers.map((r) => (
                    <tr key={r.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/60">
                      <td className="py-3 px-4">
                        <div className="font-bold text-zinc-900 dark:text-zinc-50">{r.name}</div>
                        <div className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono">{r.mobile_number || r.email}</div>
                      </td>
                      <td className="py-3 px-4 font-mono font-bold text-[#c2410c] dark:text-orange-400">{r.referral_code}</td>
                      <td className="py-3 px-4 text-center font-mono tabular-nums font-bold text-zinc-800 dark:text-zinc-200">
                        {toBengaliNumber(r.referred_count)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-emerald-600 dark:text-emerald-400">
                        ৳{toBengaliNumber(r.total_commission)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-zinc-900 dark:text-zinc-50">
                        ৳{toBengaliNumber(r.passive_balance)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-zinc-50 dark:bg-zinc-900 text-zinc-500 dark:text-zinc-400 font-semibold border-b border-zinc-200 dark:border-zinc-800">
                <tr>
                  <th className="py-3 px-4">লিডার / রিসেলার</th>
                  <th className="py-3 px-4">বিবরণ</th>
                  <th className="py-3 px-4 text-right">কমিশন</th>
                  <th className="py-3 px-4 text-right">সময়</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {filteredCommissions.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-10 text-center text-zinc-400">
                      এখনো কোনো প্যাসিভ কমিশন লেনদেন নেই।
                    </td>
                  </tr>
                ) : (
                  filteredCommissions.map((c) => (
                    <tr key={c.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/60">
                      <td className="py-3 px-4 font-bold text-zinc-900 dark:text-zinc-50">{c.user_name}</td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-zinc-800 dark:text-zinc-200">{c.title}</div>
                        <div className="text-[11px] text-zinc-500 dark:text-zinc-400">{c.details}</div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-emerald-600 dark:text-emerald-400">
                        +৳{toBengaliNumber(c.amount)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                        {new Date(c.created_at).toLocaleDateString('en-GB', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric'
                        })}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
