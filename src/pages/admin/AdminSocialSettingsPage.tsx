import React, { useState, useEffect } from 'react';
import { 
  Share2, 
  Headphones, 
  Phone, 
  Mail, 
  MessageCircle, 
  Youtube, 
  Send, 
  Save, 
  CheckCircle2, 
  AlertCircle, 
  ExternalLink,
  Clock,
  MapPin,
  Users,
  Wallet,
  MessageSquareQuote,
  ReceiptText,
  Plus,
  Trash2,
  Truck,
  FileBadge2,
  Sliders,
  DatabaseZap
} from 'lucide-react';
import { toBengaliNumber } from '../../data/categoryCatalog';
import { supabase } from '../../lib/supabase';
import { 
  getSiteSocialSettings, 
  saveSiteSocialSettings, 
  SiteSocialSettings, 
  DEFAULT_SITE_SETTINGS,
  DEFAULT_REGISTRATION_SUPPORT_WHATSAPP,
  DEFAULT_REGISTRATION_SUPPORT_MESSAGE,
  buildRegistrationWhatsappSupportUrl
} from '../../lib/siteSettingsService';
import { GlassButton } from '@/components/liquid-glass';

export default function AdminSocialSettingsPage() {
  const [settings, setSettings] = useState<SiteSocialSettings>(DEFAULT_SITE_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const [showDemoCleanupConfirm, setShowDemoCleanupConfirm] = useState(false);
  const [cleaningDemo, setCleaningDemo] = useState(false);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      setLoading(true);
      const data = await getSiteSocialSettings();
      setSettings(data);
    } catch (err) {
      console.error(err);
      showToast('সেটিংস লোড করতে সমস্যা হয়েছে', 'error');
    } finally {
      setLoading(false);
    }
  };

  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    setToastMessage({ text, type });
    setTimeout(() => setToastMessage(null), 3500);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      const saved = await saveSiteSocialSettings(settings);
      setSettings(saved);
      showToast('সব সেটিংস সফলভাবে সেভ হয়েছে এবং পুরো সাইটে আপডেট হয়েছে!');
    } catch (err: any) {
      console.error(err);
      showToast(err.message || 'সেটিংস সেভ করতে ব্যর্থ হয়েছে', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCleanupDemoData = async () => {
    try {
      setCleaningDemo(true);
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;
      const resp = await fetch('/api/admin/cleanup-demo-data', {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data?.success) {
        showToast(
          `ডেমো ডেটা পরিষ্কার হয়েছে (${toBengaliNumber(data.deletedOrders || 0)}টি টেস্ট অর্ডার, ${toBengaliNumber(data.deletedTickets || 0)}টি টেস্ট টিকেট)।`
        );
        setShowDemoCleanupConfirm(false);
        return;
      }
      throw new Error(data?.error || 'ডেমো ডেটা পরিষ্কার করা যায়নি');
    } catch (err: any) {
      showToast(err?.message || 'ডেমো ডেটা পরিষ্কার করতে ব্যর্থ হয়েছে', 'error');
    } finally {
      setCleaningDemo(false);
    }
  };

  return (
    <div className="space-y-5 pb-16 text-xs">
      
      {/* Toast Notification */}
      {toastMessage && (
        <div className={`fixed top-5 right-5 z-50 px-4 py-3 rounded-[10px] border shadow-sm flex items-center gap-2 text-xs font-semibold ${
          toastMessage.type === 'success'
            ? 'bg-emerald-600 border-emerald-700 text-white'
            : 'bg-rose-600 border-rose-700 text-white'
        }`}>
          {toastMessage.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" strokeWidth={1.5} /> : <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />}
          <span>{toastMessage.text}</span>
        </div>
      )}

      {/* Header */}
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-5 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-[10px] bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-900/60 flex items-center justify-center text-[#c2410c] shrink-0">
            <Share2 className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <div>
            <p className="text-[11px] font-semibold text-[#c2410c] mb-0.5">
              সকল সংখ্যা ও তথ্যের একক উৎস (Single Source of Truth)
            </p>
            <h1 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-zinc-100">
              সাইট, ডেলিভারি, উইথড্র ও সাপোর্ট সেটিংস
            </h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              ডেলিভারি চার্জ, উইথড্র মিনিমাম ও ফি, হটলাইন, লাইসেন্স, রিভিউ ও সার্ভিস টগল এখান থেকে নিয়ন্ত্রণ করলে সব পেজে স্বয়ংক্রিয়ভাবে আপডেট হবে
            </p>
          </div>
        </div>

        <GlassButton
          type="button"
          onClick={handleSubmit}
          disabled={saving}
          className="h-9 flex items-center gap-2 px-4 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] text-xs transition-colors cursor-pointer disabled:opacity-50 self-start sm:self-auto whitespace-nowrap shrink-0"
         material="tinted" tint={0.5}>
          <Save className="w-4 h-4" strokeWidth={1.5} />
          <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সেভ করুন'}</span>
        </GlassButton>
      </div>

      {loading ? (
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl py-16 text-center text-zinc-500 dark:text-zinc-400">
          <div className="w-7 h-7 border-2 border-[#c2410c] border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-xs font-medium">সেটিংস লোড হচ্ছে...</p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-5">

          {/* SECTION 0: DELIVERY CHARGES & WITHDRAWAL RULES (SINGLE SOURCE OF TRUTH) */}
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
            <div className="border-b border-zinc-200 dark:border-zinc-800 pb-3">
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                <Truck className="w-4 h-4 text-[#c2410c]" strokeWidth={1.5} />
                <span>ডেলিভারি চার্জ ও উইথড্র নিয়মাবলী (সব পেজের একক উৎস)</span>
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                এখানে কোনো মান পরিবর্তন করলে হোমপেজ, FAQ, প্রোডাক্ট পেজ, অর্ডার ফর্ম ও উইথড্র পেজে স্বয়ংক্রিয়ভাবে আপডেট হবে
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block">ঢাকা সিটি ডেলিভারি চার্জ (৳)</label>
                <input
                  type="number"
                  min={0}
                  value={settings.delivery_dhaka ?? 70}
                  onChange={(e) =>
                    setSettings({ ...settings, delivery_dhaka: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs font-bold text-zinc-900 dark:text-zinc-100 font-mono tabular-nums focus:outline-none focus:border-[#c2410c]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block">সাব-ঢাকা / ঢাকার আশেপাশে (৳)</label>
                <input
                  type="number"
                  min={0}
                  value={settings.delivery_sub_dhaka ?? 100}
                  onChange={(e) =>
                    setSettings({ ...settings, delivery_sub_dhaka: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs font-bold text-zinc-900 dark:text-zinc-100 font-mono tabular-nums focus:outline-none focus:border-[#c2410c]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block">ঢাকার বাইরে ডেলিভারি চার্জ (৳)</label>
                <input
                  type="number"
                  min={0}
                  value={settings.delivery_outside ?? 130}
                  onChange={(e) =>
                    setSettings({ ...settings, delivery_outside: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs font-bold text-zinc-900 dark:text-zinc-100 font-mono tabular-nums focus:outline-none focus:border-[#c2410c]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-zinc-200 dark:border-zinc-800">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                  <Wallet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" strokeWidth={1.5} />
                  <span>সর্বনিম্ন উইথড্র (৳)</span>
                </label>
                <input
                  type="number"
                  min={1}
                  value={settings.withdraw_min_amount_numeric ?? 50}
                  onChange={(e) => {
                    const num = Math.max(0, Number(e.target.value) || 0);
                    setSettings({
                      ...settings,
                      withdraw_min_amount_numeric: num,
                      withdraw_min_amount: `৳${toBengaliNumber(num)}`,
                    });
                  }}
                  className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs font-bold text-zinc-900 dark:text-zinc-100 font-mono tabular-nums focus:outline-none focus:border-[#c2410c]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block">উইথড্র ফি / Send Money চার্জ (৳)</label>
                <input
                  type="number"
                  min={0}
                  value={settings.withdraw_fee_numeric ?? 5}
                  onChange={(e) => {
                    const num = Math.max(0, Number(e.target.value) || 0);
                    setSettings({
                      ...settings,
                      withdraw_fee_numeric: num,
                      withdraw_fee_text: `৳${toBengaliNumber(num)} (Send Money / বিকাশ চার্জ)`,
                    });
                  }}
                  className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs font-bold text-zinc-900 dark:text-zinc-100 font-mono tabular-nums focus:outline-none focus:border-[#c2410c]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block">পেমেন্ট সময় (ঐচ্ছিক)</label>
                <input
                  type="text"
                  value={settings.withdraw_payout_time || ''}
                  onChange={(e) => setSettings({ ...settings, withdraw_payout_time: e.target.value })}
                  placeholder="যেমন: ১–৩০ মিনিট / ২৪ কর্মঘণ্টা"
                  className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#c2410c]"
                />
              </div>
            </div>
          </div>

          {/* SECTION 1: 4 SOCIAL MEDIA & PUBLIC GROUPS */}
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
            <div className="border-b border-zinc-200 dark:border-zinc-800 pb-3">
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                <Share2 className="w-4 h-4 text-[#c2410c]" strokeWidth={1.5} />
                <span>সোশ্যাল মিডিয়া ও পাবলিক গ্রুপ লিংকস</span>
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                ইউজার হোম পেজের ফেসবুক, ইউটিউব ও টেলিগ্রাম বাটনে ক্লিক করলে এই লিংকগুলোতে প্রবেশ করবে
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1">
              
              {/* Facebook Page Link */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <span className="w-4 h-4 rounded bg-[#1877F2] text-white inline-flex items-center justify-center text-[10px] font-bold">f</span>
                    <span>ফেসবুক পেজ লিংক</span>
                  </span>
                  {settings.facebook_url && (
                    <a href={settings.facebook_url} target="_blank" rel="noreferrer" className="text-[#104b98] dark:text-blue-400 hover:underline flex items-center gap-1 text-[11px]">
                      <span>পরীক্ষা করুন</span>
                      <ExternalLink className="w-3 h-3" strokeWidth={1.5} />
                    </a>
                  )}
                </label>
                <input 
                  type="url"
                  value={settings.facebook_url}
                  onChange={(e) => setSettings({ ...settings, facebook_url: e.target.value })}
                  placeholder="https://facebook.com/yourpage"
                  className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#c2410c] font-mono"
                />
              </div>

              {/* YouTube Channel Link */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Youtube className="w-4 h-4 text-rose-500" strokeWidth={1.5} />
                    <span>ইউটিউব চ্যানেল লিংক</span>
                  </span>
                  {settings.youtube_url && (
                    <a href={settings.youtube_url} target="_blank" rel="noreferrer" className="text-[#104b98] dark:text-blue-400 hover:underline flex items-center gap-1 text-[11px]">
                      <span>পরীক্ষা করুন</span>
                      <ExternalLink className="w-3 h-3" strokeWidth={1.5} />
                    </a>
                  )}
                </label>
                <input 
                  type="url"
                  value={settings.youtube_url}
                  onChange={(e) => setSettings({ ...settings, youtube_url: e.target.value })}
                  placeholder="https://youtube.com/@yourchannel"
                  className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#c2410c] font-mono"
                />
              </div>

              {/* Telegram Public Group Link */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Send className="w-4 h-4 text-[#229ED9]" strokeWidth={1.5} />
                    <span>টেলিগ্রাম পাবলিক গ্রুপ লিংক</span>
                  </span>
                  {settings.telegram_group_url && (
                    <a href={settings.telegram_group_url} target="_blank" rel="noreferrer" className="text-[#104b98] dark:text-blue-400 hover:underline flex items-center gap-1 text-[11px]">
                      <span>পরীক্ষা করুন</span>
                      <ExternalLink className="w-3 h-3" strokeWidth={1.5} />
                    </a>
                  )}
                </label>
                <input 
                  type="url"
                  value={settings.telegram_group_url}
                  onChange={(e) => setSettings({ ...settings, telegram_group_url: e.target.value })}
                  placeholder="https://t.me/yourgroup"
                  className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#c2410c] font-mono"
                />
              </div>

            </div>
          </div>

          {/* SECTION 2: CALL CENTER & SUPPORT CHANNELS */}
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
            <div className="border-b border-zinc-200 dark:border-zinc-800 pb-3">
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                <Headphones className="w-4 h-4 text-[#c2410c]" strokeWidth={1.5} />
                <span>কল সেন্টার তথ্য ও হেল্পলাইন নাম্বার</span>
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                ইউজাররা হোম পেজের 'কল সেন্টার' বাটনে চাপ দিলে এই ফোন নাম্বার ও তথ্যগুলোর পপআপ উইন্ডো দেখতে পাবে
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              
              {/* Primary Phone */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-[#c2410c]" strokeWidth={1.5} />
                  <span>কল সেন্টার হটলাইন নম্বর (প্রধান)</span>
                </label>
                <input 
                  type="text"
                  value={settings.call_center_phone}
                  onChange={(e) => setSettings({ ...settings, call_center_phone: e.target.value })}
                  placeholder="01XXXXXXXXX"
                  className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#c2410c] font-mono tabular-nums"
                />
              </div>

              {/* Secondary Phone */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" strokeWidth={1.5} />
                  <span>বিকল্প হটলাইন নম্বর (ঐচ্ছিক)</span>
                </label>
                <input 
                  type="text"
                  value={settings.call_center_phone_secondary}
                  onChange={(e) => setSettings({ ...settings, call_center_phone_secondary: e.target.value })}
                  placeholder="01XXXXXXXXX (ঐচ্ছিক)"
                  className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#c2410c] font-mono tabular-nums"
                />
              </div>

              {/* Email Support */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-[#104b98] dark:text-blue-400" strokeWidth={1.5} />
                  <span>কাস্টমার সাপোর্ট ইমেইল</span>
                </label>
                <input 
                  type="email"
                  value={settings.call_center_email}
                  onChange={(e) => setSettings({ ...settings, call_center_email: e.target.value })}
                  placeholder="support@example.com"
                  className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#c2410c] font-mono"
                />
              </div>

              {/* WhatsApp Number */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                  <MessageCircle className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" strokeWidth={1.5} />
                  <span>হোয়াটসঅ্যাপ সাপোর্ট নম্বর / চ্যাট লিংক</span>
                </label>
                <input 
                  type="text"
                  value={settings.call_center_whatsapp}
                  onChange={(e) => setSettings({ ...settings, call_center_whatsapp: e.target.value })}
                  placeholder="01XXXXXXXXX অথবা https://wa.me/..."
                  className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#c2410c] font-mono"
                />
              </div>

              {/* Working Hours */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" strokeWidth={1.5} />
                  <span>সাপোর্ট সময় / অফিস টাইম</span>
                </label>
                <input 
                  type="text"
                  value={settings.call_center_hours}
                  onChange={(e) => setSettings({ ...settings, call_center_hours: e.target.value })}
                  placeholder="সকাল ৯:০০ টা - রাত ১১:০০ টা (প্রতিদিন)"
                  className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#c2410c]"
                />
              </div>

              {/* Live Chat URL */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                  <MessageCircle className="w-3.5 h-3.5 text-zinc-500" strokeWidth={1.5} />
                  <span>লাইভ চ্যাট লিংক (সাপোর্ট সেন্টার)</span>
                </label>
                <input 
                  type="text"
                  value={settings.call_center_chat_url}
                  onChange={(e) => setSettings({ ...settings, call_center_chat_url: e.target.value })}
                  placeholder="/dashboard/support/tickets"
                  className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#c2410c] font-mono"
                />
              </div>

            </div>
          </div>

          {/* SECTION 3: OFFICE ADDRESS, FOUNDER/TEAM & WITHDRAWAL POLICY */}
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 sm:p-6 space-y-4">
            <div className="border-b border-zinc-200 dark:border-zinc-800 pb-3">
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                <MapPin className="w-4 h-4 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
                <span>অফিসের ঠিকানা, টিম ও উইথড্র নীতিমালা</span>
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                খালি রাখলে সাইটে কোনো কৃত্রিম বা ভুয়া তথ্য দেখানো হবে না; এখানে প্রকৃত তথ্য সেভ করলে তা হোমপেজ, অ্যাবাউট, কন্টাক্ট ও উইথড্র পেজে দেখাবে।
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
                  <span>পূর্ণ অফিস ও ওয়্যারহাউস ঠিকানা</span>
                </label>
                <input
                  type="text"
                  value={settings.office_address || ''}
                  onChange={(e) => setSettings({ ...settings, office_address: e.target.value })}
                  placeholder="যেমন: বাজার রোড, ঝিকরগাছা, যশোর, বাংলাদেশ"
                  className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                  <ExternalLink className="w-4 h-4 text-[#104b98] dark:text-blue-400" strokeWidth={1.5} />
                  <span>Google Maps লোকেশন লিংক</span>
                </label>
                <input
                  type="url"
                  value={settings.office_map_url || ''}
                  onChange={(e) => setSettings({ ...settings, office_map_url: e.target.value })}
                  placeholder="https://maps.google.com/..."
                  className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c] font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-indigo-600 dark:text-indigo-400" strokeWidth={1.5} />
                  <span>প্রতিষ্ঠাতা / প্রধানের নাম</span>
                </label>
                <input
                  type="text"
                  value={settings.founder_name || ''}
                  onChange={(e) => setSettings({ ...settings, founder_name: e.target.value })}
                  placeholder="প্রকৃত নাম লিখুন (খালি থাকলে হাইড থাকবে)"
                  className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">পদবি ও ভূমিকা</label>
                <input
                  type="text"
                  value={settings.founder_role || ''}
                  onChange={(e) => setSettings({ ...settings, founder_role: e.target.value })}
                  placeholder="যেমন: Founder & Operations Lead"
                  className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">প্রতিষ্ঠাতার ছবির URL (ঐচ্ছিক)</label>
                <input
                  type="url"
                  value={settings.founder_photo_url || ''}
                  onChange={(e) => setSettings({ ...settings, founder_photo_url: e.target.value })}
                  placeholder="https://..."
                  className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c] font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">সংক্ষিপ্ত টিম/অপারেশন পরিচয়</label>
                <input
                  type="text"
                  value={settings.founder_bio || ''}
                  onChange={(e) => setSettings({ ...settings, founder_bio: e.target.value })}
                  placeholder="অপারেশন ও কাস্টমার সাপোর্ট টিমের সংক্ষিপ্ত বিবরণ"
                  className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c]"
                />
              </div>
            </div>

            <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                  <FileBadge2 className="w-4 h-4 text-[#104b98] dark:text-blue-400" strokeWidth={1.5} />
                  <span>ট্রেড লাইসেন্স নম্বর (Trade Licence — খালি রাখলে হাইড থাকবে)</span>
                </label>
                <input
                  type="text"
                  value={settings.trade_licence_number || ''}
                  onChange={(e) => setSettings({ ...settings, trade_licence_number: e.target.value })}
                  placeholder="খালি রাখলে ওয়েবসাইটে প্রদর্শিত হবে না"
                  className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c] font-mono tabular-nums"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                  <FileBadge2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" strokeWidth={1.5} />
                  <span>DBID নম্বর (খালি রাখলে হাইড থাকবে)</span>
                </label>
                <input
                  type="text"
                  value={settings.dbid_number || ''}
                  onChange={(e) => setSettings({ ...settings, dbid_number: e.target.value })}
                  placeholder="খালি রাখলে ওয়েবসাইটে প্রদর্শিত হবে না"
                  className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c] font-mono tabular-nums"
                />
              </div>
            </div>
          </div>

          {/* SECTION 3B: SERVICE MODULE VISIBILITY TOGGLES */}
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 sm:p-6 space-y-4">
            <div className="border-b border-zinc-200 dark:border-zinc-800 pb-3">
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                <Sliders className="w-4 h-4 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
                <span>সার্ভিস ও ফিচার কন্ট্রোল (বন্ধ থাকলে টাইল/পেজ লুকানো থাকবে)</span>
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                যে সেবাগুলো বর্তমানে বন্ধ বা কনটেন্ট খালি রয়েছে সেগুলো এখান থেকে বন্ধ রাখলে ড্যাশবোর্ড ও মেনুতে দেখাবে না
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <label className="flex items-center justify-between gap-3 p-3.5 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 cursor-pointer hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors">
                <div>
                  <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100 block">কাস্টমাইজ প্রিন্ট চালু</span>
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block mt-0.5">সার্ভিস চালু হলে টাইল ও বাটন দেখাবে</span>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(settings.customize_print_enabled)}
                  onChange={(e) => setSettings({ ...settings, customize_print_enabled: e.target.checked })}
                  className="w-4 h-4 accent-[#c2410c] rounded cursor-pointer shrink-0"
                />
              </label>

              <label className="flex items-center justify-between gap-3 p-3.5 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 cursor-pointer hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors">
                <div>
                  <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100 block">ফ্রিল্যান্সিং মার্কেটপ্লেস চালু</span>
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block mt-0.5">বন্ধ থাকলে "শীঘ্রই আসছে" বা লুকানো থাকবে</span>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(settings.freelance_marketplace_enabled)}
                  onChange={(e) => setSettings({ ...settings, freelance_marketplace_enabled: e.target.checked })}
                  className="w-4 h-4 accent-[#c2410c] rounded cursor-pointer shrink-0"
                />
              </label>

              <label className="flex items-center justify-between gap-3 p-3.5 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 cursor-pointer hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors">
                <div>
                  <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100 block">লার্নিং ভিডিও চালু</span>
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block mt-0.5">ভিডিও যোগ না হওয়া পর্যন্ত বন্ধ রাখুন</span>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(settings.learning_videos_enabled)}
                  onChange={(e) => setSettings({ ...settings, learning_videos_enabled: e.target.checked })}
                  className="w-4 h-4 accent-[#c2410c] rounded cursor-pointer shrink-0"
                />
              </label>
            </div>
          </div>

          {/* SECTION 4: VERIFIED RESELLER REVIEWS & PAYOUT PROOFS */}
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 sm:p-6 space-y-5">
            <div className="border-b border-zinc-200 dark:border-zinc-800 pb-3 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                  <MessageSquareQuote className="w-4 h-4 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
                  <span>যাচাইকৃত রিসেলার রিভিউ ও পেআউট প্রুফ</span>
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  খালি থাকলে হোমপেজে কোনো প্লেসহোল্ডার দেখাবে না; কেবল এখানে যুক্ত করা বাস্তব রিভিউ ও প্রুফ দেখাবে।
                </p>
              </div>
            </div>

            {/* Verified Reviews */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 tabular-nums">ভেরিফাইড রিসেলার রিভিউ ({(settings.verified_reviews || []).length})</span>
                <GlassButton
                  type="button"
                  onClick={() =>
                    setSettings({
                      ...settings,
                      verified_reviews: [
                        ...(settings.verified_reviews || []),
                        { name: '', shop_name: '', date: '', text: '' },
                      ],
                    })
                  }
                  className="inline-flex items-center gap-1 px-3 h-8 rounded-[8px] bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/60 text-[#c2410c] dark:text-orange-400 hover:bg-orange-100 dark:hover:bg-orange-950/50 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                 size="sm" material="tinted" tint={0.5}>
                  <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>রিভিউ যোগ করুন</span>
                </GlassButton>
              </div>

              {(settings.verified_reviews || []).map((rev, idx) => (
                <div key={idx} className="p-3.5 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 grid grid-cols-1 sm:grid-cols-3 gap-3 relative">
                  <input
                    type="text"
                    value={rev.name}
                    onChange={(e) => {
                      const next = [...(settings.verified_reviews || [])];
                      next[idx] = { ...rev, name: e.target.value };
                      setSettings({ ...settings, verified_reviews: next });
                    }}
                    placeholder="রিসেলারের নাম"
                    className="h-9 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[8px] px-3 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c]"
                  />
                  <input
                    type="text"
                    value={rev.shop_name || ''}
                    onChange={(e) => {
                      const next = [...(settings.verified_reviews || [])];
                      next[idx] = { ...rev, shop_name: e.target.value };
                      setSettings({ ...settings, verified_reviews: next });
                    }}
                    placeholder="শপের নাম / পেজ (ঐচ্ছিক)"
                    className="h-9 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[8px] px-3 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c]"
                  />
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={rev.date}
                      onChange={(e) => {
                        const next = [...(settings.verified_reviews || [])];
                        next[idx] = { ...rev, date: e.target.value };
                        setSettings({ ...settings, verified_reviews: next });
                      }}
                      placeholder="তারিখ (যেমন: ১৫ নভেম্বর ২০২৬)"
                      className="flex-1 h-9 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[8px] px-3 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c]"
                    />
                    <GlassButton
                      type="button"
                      onClick={() => {
                        const next = (settings.verified_reviews || []).filter((_, i) => i !== idx);
                        setSettings({ ...settings, verified_reviews: next });
                      }}
                      className="w-9 h-9 flex items-center justify-center text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-[8px] cursor-pointer transition-colors shrink-0"
                      aria-label="রিভিউ মুছুন"
                     tint={0.5}>
                      <Trash2 className="w-4 h-4" strokeWidth={1.5} />
                    </GlassButton>
                  </div>
                  <textarea
                    rows={2}
                    value={rev.text}
                    onChange={(e) => {
                      const next = [...(settings.verified_reviews || [])];
                      next[idx] = { ...rev, text: e.target.value };
                      setSettings({ ...settings, verified_reviews: next });
                    }}
                    placeholder="বাস্তব রিভিউয়ের লেখা..."
                    className="sm:col-span-3 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[8px] px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c]"
                  />
                </div>
              ))}
            </div>

            {/* Payout Proofs */}
            <div className="space-y-3 pt-3 border-t border-zinc-200 dark:border-zinc-800">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5 tabular-nums">
                  <ReceiptText className="w-4 h-4 text-[#104b98] dark:text-blue-400" strokeWidth={1.5} />
                  <span>পেআউট প্রুফ স্ক্রিনশট ({(settings.payout_proofs || []).length})</span>
                </span>
                <GlassButton
                  type="button"
                  onClick={() =>
                    setSettings({
                      ...settings,
                      payout_proofs: [
                        ...(settings.payout_proofs || []),
                        { title: '', method: '', date: '', image_url: '' },
                      ],
                    })
                  }
                  className="inline-flex items-center gap-1 px-3 h-8 rounded-[8px] bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/60 text-[#104b98] dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-950/50 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                 size="sm" material="tinted" tint={0.5}>
                  <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>পেআউট প্রুফ যোগ করুন</span>
                </GlassButton>
              </div>

              {(settings.payout_proofs || []).map((proof, idx) => (
                <div key={idx} className="p-3.5 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={proof.title}
                    onChange={(e) => {
                      const next = [...(settings.payout_proofs || [])];
                      next[idx] = { ...proof, title: e.target.value };
                      setSettings({ ...settings, payout_proofs: next });
                    }}
                    placeholder="শিরোনাম (যেমন: bKash পেআউট — ঝিনাইদহ রিসেলার)"
                    className="h-9 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[8px] px-3 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c]"
                  />
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={proof.date || ''}
                      onChange={(e) => {
                        const next = [...(settings.payout_proofs || [])];
                        next[idx] = { ...proof, date: e.target.value };
                        setSettings({ ...settings, payout_proofs: next });
                      }}
                      placeholder="তারিখ ও মাধ্যম (ঐচ্ছিক)"
                      className="flex-1 h-9 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[8px] px-3 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c]"
                    />
                    <GlassButton
                      type="button"
                      onClick={() => {
                        const next = (settings.payout_proofs || []).filter((_, i) => i !== idx);
                        setSettings({ ...settings, payout_proofs: next });
                      }}
                      className="w-9 h-9 flex items-center justify-center text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-[8px] cursor-pointer transition-colors shrink-0"
                      aria-label="প্রুফ মুছুন"
                     tint={0.5}>
                      <Trash2 className="w-4 h-4" strokeWidth={1.5} />
                    </GlassButton>
                  </div>
                  <input
                    type="url"
                    value={proof.image_url}
                    onChange={(e) => {
                      const next = [...(settings.payout_proofs || [])];
                      next[idx] = { ...proof, image_url: e.target.value };
                      setSettings({ ...settings, payout_proofs: next });
                    }}
                    placeholder="স্ক্রিনশট ইমেজ URL (ব্যক্তিগত তথ্য ব্লার করা)"
                    className="sm:col-span-2 h-9 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[8px] px-3 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c] font-mono"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* SECTION 5: REGISTRATION WHATSAPP SUPPORT */}
          <div id="registration-support" className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 sm:p-6 space-y-5 scroll-mt-6">
            <div className="border-b border-zinc-200 dark:border-zinc-800 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                  <MessageCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400" strokeWidth={1.5} />
                  <span>রেজিস্ট্রেশন WhatsApp সাপোর্ট</span>
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  রেজিস্ট্রেশন বা লগইনে সহায়তার জন্য বাংলা WhatsApp সাপোর্ট নম্বর ও ডিফল্ট মেসেজ কনফিগার করুন
                </p>
              </div>
              <a
                href={buildRegistrationWhatsappSupportUrl({
                  whatsappNumber: settings.registration_support_whatsapp || DEFAULT_REGISTRATION_SUPPORT_WHATSAPP,
                  customMessage: settings.registration_support_whatsapp_message,
                })}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 h-8 rounded-[8px] bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/60 hover:bg-emerald-100 dark:hover:bg-emerald-950/50 text-xs font-semibold self-start sm:self-auto whitespace-nowrap shrink-0 transition-colors"
              >
                <MessageCircle className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>WhatsApp লিংক টেস্ট</span>
                <ExternalLink className="w-3 h-3" strokeWidth={1.5} />
              </a>
            </div>

            {/* WhatsApp Registration Support Config */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                  <MessageCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400" strokeWidth={1.5} />
                  <span>রেজিস্ট্রেশন WhatsApp সাপোর্ট নম্বর</span>
                </label>
                <input
                  type="text"
                  value={settings.registration_support_whatsapp ?? DEFAULT_REGISTRATION_SUPPORT_WHATSAPP}
                  onChange={(e) =>
                    setSettings({ ...settings, registration_support_whatsapp: e.target.value })
                  }
                  placeholder={DEFAULT_REGISTRATION_SUPPORT_WHATSAPP}
                  className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c] font-mono tabular-nums"
                />
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">দেশের কোডসহ নম্বর দিন (যেমন: 8801804462724)</p>
              </div>

              <div className="space-y-1.5 md:col-span-2">
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block">
                  WhatsApp-এ পাঠানো নির্ধারিত বাংলা মেসেজ (Default Message)
                </label>
                <textarea
                  rows={2}
                  value={settings.registration_support_whatsapp_message ?? DEFAULT_REGISTRATION_SUPPORT_MESSAGE}
                  onChange={(e) =>
                    setSettings({ ...settings, registration_support_whatsapp_message: e.target.value })
                  }
                  placeholder={DEFAULT_REGISTRATION_SUPPORT_MESSAGE}
                  className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 py-2 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c]"
                />
              </div>
            </div>
          </div>

          {/* SECTION 6: SAFE DEMO DATA CLEANUP */}
          <div className="bg-white dark:bg-[#111113] border border-rose-200 dark:border-rose-900/60 rounded-xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                <DatabaseZap className="w-4 h-4 text-rose-600 dark:text-rose-400" strokeWidth={1.5} />
                <span>অপ্রয়োজনীয় ডেমো ও টেস্ট ডেটা পরিষ্কার করুন</span>
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                শুধুমাত্র অবাস্তব টেস্ট অর্ডার ও টেস্ট টিকেট মুছে ফেলবে — কোনো প্রকৃত কাস্টমার অর্ডার বা হিসাব মুছে যাবে না।
              </p>
            </div>
            <GlassButton
              type="button"
              onClick={() => setShowDemoCleanupConfirm(true)}
              className="px-4 h-9 rounded-[10px] bg-rose-50 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-950/50 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-900/60 text-xs font-semibold cursor-pointer shrink-0 self-start sm:self-auto whitespace-nowrap transition-colors"
             material="tinted" tint={0.5}>
              ডেমো ডেটা পরিষ্কার করুন
            </GlassButton>
          </div>

          {/* Submit Button */}
          <div className="flex justify-end gap-3 pt-2">
            <GlassButton
              type="submit"
              disabled={saving}
              className="flex items-center gap-2 px-7 h-10 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] text-xs sm:text-sm transition-colors cursor-pointer disabled:opacity-50"
             material="tinted" tint={0.5}>
              <Save className="w-4 h-4" strokeWidth={1.5} />
              <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সেটিংস সেভ করুন'}</span>
            </GlassButton>
          </div>

        </form>
      )}

      {/* Confirmation Modal for Demo Cleanup */}
      {showDemoCleanupConfirm && (
        <div className="fixed inset-0 z-50 bg-zinc-950/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 max-w-md w-full overflow-hidden shadow-sm">
            <div className="px-5 py-4 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800">
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">ডেমো / টেস্ট ডেটা পরিষ্কার নিশ্চিত করুন</h3>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                এটি টেস্ট নম্বর বা টেস্ট চিহ্নযুক্ত ডেমো অর্ডার ও গারবেজ টেস্ট সাপোর্ট টিকেট ডাটাবেজ থেকে অপসারণ করবে। প্রকৃত সব অর্ডার সম্পূর্ণ নিরাপদ থাকবে।
              </p>
              <div className="flex items-center justify-end gap-2.5 pt-1">
                <GlassButton
                  type="button"
                  onClick={() => setShowDemoCleanupConfirm(false)}
                  disabled={cleaningDemo}
                  className="px-4 h-9 rounded-[10px] bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 text-xs font-semibold cursor-pointer transition-colors"
                 material="tinted" tint={0.5}>
                  বাতিল
                </GlassButton>
                <GlassButton
                  type="button"
                  onClick={handleCleanupDemoData}
                  disabled={cleaningDemo}
                  className="px-4 h-9 rounded-[10px] bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 transition-colors"
                 material="tinted" tint={0.5}>
                  {cleaningDemo ? 'পরিষ্কার হচ্ছে...' : 'নিশ্চিত করুন ও পরিষ্কার করুন'}
                </GlassButton>
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
