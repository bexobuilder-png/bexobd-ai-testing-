import React, { useState, useEffect, useRef, ChangeEvent } from 'react';
import {
  PanelTop,
  Image as ImageIcon,
  Type,
  Layers,
  Upload,
  Link2,
  Save,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Eye,
  Trash2,
  Loader2,
  Power,
  Clock,
  Sparkles,
  X,
} from 'lucide-react';
import {
  EntryPopupConfig,
  EntryPopupDisplayMode,
  EntryPopupFrequency,
  DEFAULT_ENTRY_POPUP_CONFIG,
  getEntryPopupConfigForAdmin,
  saveEntryPopupConfig,
  hasPopupRenderableContent,
} from '../../lib/entryPopupService';
import { EntryPopupCard } from '../../components/AnnouncementPopup';
import { compressImageToBlob } from '../../lib/imageOptimizer';
import { uploadToSiteAssets } from '../../lib/storageService';
import { sanitizeHref } from '../../lib/urlSafety';
import { GlassButton } from '@/components/liquid-glass';

const QUICK_LINKS = [
  { label: 'কোনো লিংক নেই', url: '' },
  { label: 'প্রোডাক্ট ক্যাটালগ', url: '/dashboard/products' },
  { label: 'পাবলিক প্রোডাক্টস', url: '/products' },
  { label: 'অ্যাড ব্যালেন্স', url: '/dashboard/add-balance' },
  { label: 'রেজিস্ট্রেশন পেজ', url: '/register' },
];

export default function AdminEntryPopupPage() {
  const [config, setConfig] = useState<EntryPopupConfig>({ ...DEFAULT_ENTRY_POPUP_CONFIG });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [togglingStatus, setTogglingStatus] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [previewNonce, setPreviewNonce] = useState(0);
  const [toast, setToast] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<number | null>(null);
  const togglingRef = useRef(false);

  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ text, type });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 4000);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const loadConfig = async () => {
    try {
      setLoading(true);
      const data = await getEntryPopupConfigForAdmin();
      setConfig(data);
    } catch (err) {
      console.error('Error loading entry popup config:', err);
      showToast('পপআপ সেটিংস লোড করতে সমস্যা হয়েছে', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadConfig();
  }, []);

  const handleQuickToggle = async () => {
    if (togglingRef.current || loading || saving) return;
    togglingRef.current = true;

    const prevConfig = config;
    const nextActive = !prevConfig.is_active;
    const optimistic = { ...prevConfig, is_active: nextActive };
    setConfig(optimistic);

    try {
      setTogglingStatus(true);
      const saved = await saveEntryPopupConfig(
        { is_active: nextActive },
        prevConfig
      );
      setConfig(saved);
      if (nextActive) {
        if (hasPopupRenderableContent(saved)) {
          showToast('এন্ট্রি পপআপ চালু (ON) করা হয়েছে!');
        } else {
          showToast('পপআপ চালু হয়েছে! এখন নিচ থেকে সাইনবোর্ড ইমেজ অথবা টেক্সট যুক্ত করে সেভ করুন।');
        }
      } else {
        showToast('এন্ট্রি পপআপ বন্ধ (OFF) করা হয়েছে!');
      }
    } catch (err: any) {
      console.error(err);
      setConfig(prevConfig);
      showToast(err?.message || 'স্ট্যাটাস পরিবর্তন করতে ব্যর্থ হয়েছে', 'error');
    } finally {
      setTogglingStatus(false);
      togglingRef.current = false;
    }
  };

  const handleImageUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setUploadingImage(true);
      const webpBlob = await compressImageToBlob(file, 1200, 1200, 0.82, 180 * 1024);
      const uploadRes = await uploadToSiteAssets(webpBlob, 'popups');

      if (uploadRes.url) {
        setConfig((prev) => ({ ...prev, image_url: uploadRes.url }));
        showToast('সাইনবোর্ড ইমেজ সফলভাবে আপলোড হয়েছে! সেভ বাটনে ক্লিক করুন।');
      } else {
        showToast(
          uploadRes.error || 'স্টোরেজে ইমেজ আপলোড ব্যর্থ হয়েছে! অনুগ্রহ করে সরাসরি ইমেজ URL ব্যবহার করুন।',
          'error'
        );
      }
    } catch (err) {
      console.error('Popup image upload error:', err);
      showToast('ইমেজ আপলোড করতে ব্যর্থ হয়েছে! অনুগ্রহ করে সরাসরি ইমেজ URL ব্যবহার করুন।', 'error');
    } finally {
      setUploadingImage(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();

    if (config.link_url.trim() && !sanitizeHref(config.link_url.trim(), '')) {
      showToast('অবৈধ ক্লিক লিংক দেওয়া হয়েছে! অনুগ্রহ করে সঠিক /path বা https:// লিংক দিন।', 'error');
      return;
    }

    if (config.is_active) {
      const hasImg = Boolean(config.image_url.trim());
      const hasTxt = Boolean(
        config.title.trim() ||
          config.subtitle.trim() ||
          config.description.trim() ||
          config.highlight_title.trim() ||
          config.highlight_text.trim()
      );

      if (config.display_mode === 'image' && !hasImg) {
        showToast('সাইনবোর্ড ইমেজ মোড চালু রাখতে একটি ইমেজ আপলোড বা URL দিন', 'error');
        return;
      }
      if (config.display_mode === 'text' && !hasTxt) {
        showToast('টেক্সট মোড চালু রাখতে কমপক্ষে শিরোনাম বা বিবরণ লিখুন', 'error');
        return;
      }
      if (config.display_mode === 'both' && !hasImg && !hasTxt) {
        showToast('পপআপ দেখাতে ইমেজ অথবা টেক্সট যুক্ত করুন', 'error');
        return;
      }
    }

    try {
      setSaving(true);
      const saved = await saveEntryPopupConfig(config, config);
      setConfig(saved);
      showToast(
        saved.is_active
          ? 'এন্ট্রি পপআপ সেটিংস সেভ ও লাইভ করা হয়েছে!'
          : 'সেটিংস সেভ হয়েছে (বর্তমানে পপআপ বন্ধ আছে)।'
      );
    } catch (err: any) {
      console.error(err);
      showToast(err?.message || 'সেটিংস সেভ করতে সমস্যা হয়েছে', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleResetAndDisable = async () => {
    const emptyConfig: EntryPopupConfig = {
      is_active: false,
      emergency: false,
      display_mode: 'both',
      image_url: '',
      link_url: '',
      badge_text: '',
      title: '',
      subtitle: '',
      description: '',
      highlight_title: '',
      highlight_text: '',
      button_text: '',
      footer_text: '',
      frequency: 'once_per_session',
      updated_at: new Date().toISOString(),
    };
    try {
      setSaving(true);
      const saved = await saveEntryPopupConfig(emptyConfig, emptyConfig);
      setConfig(saved);
      showToast('পপআপের সব কন্টেন্ট মুছে ফেলা হয়েছে এবং পপআপ বন্ধ করা হয়েছে।');
    } catch (err: any) {
      console.error(err);
      showToast(err?.message || 'রিসেট করতে সমস্যা হয়েছে', 'error');
    } finally {
      setSaving(false);
    }
  };

  const showImageInputs = config.display_mode === 'image' || config.display_mode === 'both';
  const showTextInputs = config.display_mode === 'text' || config.display_mode === 'both';
  const isRenderable = hasPopupRenderableContent({ ...config, is_active: true });

  return (
    <div className="space-y-5 pb-16 text-xs">
      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-6 left-4 right-4 sm:left-auto sm:right-6 sm:bottom-6 sm:max-w-sm z-50 px-4 py-3 rounded-[10px] shadow-md flex items-center gap-2 text-xs font-semibold border ${
            toast.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/90 border-emerald-200 dark:border-emerald-900/60 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/90 border-rose-200 dark:border-rose-900/60 text-rose-800 dark:text-rose-300'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" strokeWidth={1.5} />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" strokeWidth={1.5} />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {/* PAGE HEADER */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-5 rounded-xl">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-[8px] bg-orange-50 dark:bg-orange-950/40 text-[#c2410c] dark:text-orange-400 border border-orange-200 dark:border-orange-900/50 flex items-center justify-center shrink-0">
            <PanelTop className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <div>
            <h1 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-zinc-100">
              এন্ট্রি পপআপ ও সাইনবোর্ড কন্ট্রোল
            </h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              ওয়েবসাইটে প্রবেশের পর যে পপআপ সামনে আসে, সেটি এখান থেকে অন/অফ এবং সাইনবোর্ড ইমেজ বা কাস্টম নোটিশ নিয়ন্ত্রণ করুন।
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <GlassButton
            type="button"
            onClick={loadConfig}
            disabled={loading}
            className="h-9 px-3.5 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
           material="tinted" tint={0.5}>
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#c2410c]' : ''}`} strokeWidth={1.5} />
            <span>রিফ্রেশ</span>
          </GlassButton>

          <GlassButton
            type="button"
            onClick={handleQuickToggle}
            disabled={loading || togglingStatus}
            className={`h-9 px-4 rounded-[10px] text-xs font-semibold border flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50 ${
              config.is_active
                ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600'
                : 'bg-zinc-900 dark:bg-zinc-800 hover:bg-zinc-800 dark:hover:bg-zinc-700 text-white border-zinc-900 dark:border-zinc-700'
            }`}
           material="tinted" tint={0.5}>
            {togglingStatus ? (
              <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
            ) : (
              <Power className="w-4 h-4" strokeWidth={1.5} />
            )}
            <span>{config.is_active ? 'পপআপ চালু আছে (ON)' : 'পপআপ বন্ধ আছে (OFF)'}</span>
          </GlassButton>
        </div>
      </div>

      {/* STATUS BANNER */}
      <div
        className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
          config.is_active
            ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/50 text-emerald-900 dark:text-emerald-200'
            : 'bg-zinc-100/80 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300'
        }`}
      >
        <div className="flex items-center gap-3">
          <span
            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
              config.is_active ? 'bg-emerald-500' : 'bg-zinc-400'
            }`}
          />
          <div className="text-xs">
            <p className="font-bold">
              {config.is_active
                ? 'বর্তমানে ভিজিটরদের জন্য এন্ট্রি পপআপ সক্রিয় (ON) রয়েছে'
                : 'বর্তমানে এন্ট্রি পপআপ বন্ধ (OFF) রাখা হয়েছে — ভিজিটরদের সামনে কোনো পপআপ আসবে না'}
            </p>
            <p className="text-[11px] opacity-80 mt-0.5">
              কোনো ডেমো টেক্সট নেই — শুধুমাত্র আপনি যা সেট করবেন, সেটিই ওয়েবসাইটে প্রদর্শিত হবে।
            </p>
          </div>
        </div>

        <div className="inline-flex items-center gap-2.5 shrink-0 select-none">
          <span className="text-xs font-semibold">{config.is_active ? 'চালু (ON)' : 'বন্ধ (OFF)'}</span>
          <GlassButton
            type="button"
            role="switch"
            aria-checked={config.is_active}
            aria-label={config.is_active ? 'পপআপ বন্ধ করুন' : 'পপআপ চালু করুন'}
            disabled={loading || togglingStatus}
            onClick={handleQuickToggle}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 ${
              config.is_active ? 'bg-emerald-600' : 'bg-zinc-300 dark:bg-zinc-700'
            }`}
           material="tinted" tint={0.5}>
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                config.is_active ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </GlassButton>
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 h-96 bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl" />
          <div className="lg:col-span-5 h-96 bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl" />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* LEFT: CONFIGURATION FORM */}
          <form onSubmit={handleSave} className="lg:col-span-7 space-y-5">
            {/* 1. DISPLAY MODE SELECTOR */}
            <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-3">
              <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#c2410c]" strokeWidth={1.5} />
                <span>১. পপআপের ধরন নির্বাচন করুন</span>
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {(
                  [
                    {
                      id: 'image',
                      title: 'সাইনবোর্ড ইমেজ',
                      desc: 'সরাসরি ইমেজ / পোস্টার',
                      icon: ImageIcon,
                    },
                    {
                      id: 'both',
                      title: 'ইমেজ + লেখা',
                      desc: 'ছবির নিচে কাস্টম নোটিশ',
                      icon: Layers,
                    },
                    {
                      id: 'text',
                      title: 'শুধু টেক্সট',
                      desc: 'কাস্টম লেখা ও বাটন',
                      icon: Type,
                    },
                  ] as Array<{
                    id: EntryPopupDisplayMode;
                    title: string;
                    desc: string;
                    icon: React.ComponentType<{ className?: string }>;
                  }>
                ).map((mode) => {
                  const IconComp = mode.icon;
                  const active = config.display_mode === mode.id;
                  return (
                    <GlassButton
                      key={mode.id}
                      type="button"
                      onClick={() => setConfig((prev) => ({ ...prev, display_mode: mode.id }))}
                      className={`p-3 rounded-[10px] border text-left transition-colors cursor-pointer flex items-start gap-2.5 ${
                        active
                          ? 'bg-orange-50/70 dark:bg-orange-950/30 border-[#c2410c]'
                          : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                      }`}
                     material="tinted" tint={0.5}>
                      <div
                        className={`w-8 h-8 rounded-[8px] flex items-center justify-center shrink-0 ${
                          active
                            ? 'bg-[#c2410c] text-white'
                            : 'bg-white dark:bg-zinc-950 text-zinc-500 dark:text-zinc-400 border border-zinc-200 dark:border-zinc-800'
                        }`}
                      >
                        <IconComp className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-zinc-900 dark:text-zinc-100">{mode.title}</p>
                        <p className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-0.5 leading-snug">{mode.desc}</p>
                      </div>
                    </GlassButton>
                  );
                })}
              </div>
            </div>

            {/* 2. SIGNBOARD IMAGE UPLOAD & LINK */}
            {showImageInputs && (
              <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                    <ImageIcon className="w-4 h-4 text-[#c2410c]" strokeWidth={1.5} />
                    <span>২. সাইনবোর্ড ইমেজ যোগ করুন</span>
                  </h2>
                  {config.image_url && (
                    <GlassButton
                      type="button"
                      onClick={() => setConfig((prev) => ({ ...prev, image_url: '' }))}
                      className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline flex items-center gap-1 cursor-pointer"
                     tint={0.5}>
                      <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                      <span>ছবি সরান</span>
                    </GlassButton>
                  )}
                </div>

                {/* Upload Box */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleImageUpload}
                    className="hidden"
                    id="entryPopupImageUpload"
                  />
                  <label
                    htmlFor="entryPopupImageUpload"
                    className={`flex-1 border-2 border-dashed rounded-xl p-4 text-center cursor-pointer transition-colors flex flex-col items-center justify-center gap-1.5 ${
                      uploadingImage
                        ? 'bg-orange-50/50 dark:bg-orange-950/20 border-orange-300 dark:border-orange-800'
                        : 'bg-zinc-50 dark:bg-zinc-900 hover:bg-orange-50/40 dark:hover:bg-orange-950/20 border-zinc-300 dark:border-zinc-700 hover:border-[#c2410c]'
                    }`}
                  >
                    {uploadingImage ? (
                      <>
                        <Loader2 className="w-5 h-5 text-[#c2410c] animate-spin" strokeWidth={1.5} />
                        <span className="text-xs font-semibold text-[#c2410c] dark:text-orange-400">ইমেজ প্রসেস ও আপলোড হচ্ছে...</span>
                      </>
                    ) : (
                      <>
                        <Upload className="w-5 h-5 text-[#c2410c]" strokeWidth={1.5} />
                        <span className="text-xs font-bold text-zinc-800 dark:text-zinc-200">
                          ডিভাইস থেকে সাইনবোর্ড ইমেজ আপলোড করুন
                        </span>
                        <span className="text-[10px] text-zinc-500 dark:text-zinc-400">
                          JPG, PNG বা WebP (যেকোনো সাইজের সাইনবোর্ড পোস্টার)
                        </span>
                      </>
                    )}
                  </label>
                </div>

                {/* Direct Image URL */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                    অথবা সরাসরি ইমেজ লিংক (Image URL) দিন
                  </label>
                  <input
                    type="text"
                    value={config.image_url}
                    onChange={(e) => setConfig((prev) => ({ ...prev, image_url: e.target.value }))}
                    placeholder="https://example.com/signboard-poster.jpg"
                    className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs text-zinc-900 dark:text-zinc-100 font-mono focus:outline-none focus:border-[#c2410c]"
                  />
                </div>

                {/* Optional Click Link */}
                <div className="space-y-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5 text-zinc-500" strokeWidth={1.5} />
                    <span>সাইনবোর্ডে ক্লিক করলে কোথায় যাবে? (ঐচ্ছিক লিংক)</span>
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_LINKS.map((item) => (
                      <GlassButton
                        key={item.label}
                        type="button"
                        onClick={() => setConfig((prev) => ({ ...prev, link_url: item.url }))}
                        className={`px-2.5 py-1 rounded-[8px] text-[11px] font-semibold border transition-colors cursor-pointer ${
                          config.link_url === item.url
                            ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 border-zinc-900 dark:border-zinc-100'
                            : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                        }`}
                       material="tinted" tint={0.5}>
                        {item.label}
                      </GlassButton>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={config.link_url}
                    onChange={(e) => setConfig((prev) => ({ ...prev, link_url: e.target.value }))}
                    placeholder="/dashboard/products অথবা https://..."
                    className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs text-zinc-900 dark:text-zinc-100 font-mono focus:outline-none focus:border-[#c2410c]"
                  />
                </div>
              </div>
            )}

            {/* 3. CUSTOM TEXT FIELDS (FOR TEXT OR BOTH MODE) */}
            {showTextInputs && (
              <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
                <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                  <Type className="w-4 h-4 text-[#c2410c]" strokeWidth={1.5} />
                  <span>{showImageInputs ? '৩. অতিরিক্ত টেক্সট কন্টেন্ট (ঐচ্ছিক)' : '২. কাস্টম নোটিশ টেক্সট'}</span>
                </h2>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                      উপরের ট্যাগ / ব্যাজ (ঐচ্ছিক)
                    </label>
                    <input
                      type="text"
                      value={config.badge_text}
                      onChange={(e) => setConfig((prev) => ({ ...prev, badge_text: e.target.value }))}
                      placeholder="যেমন: জরুরি ঘোষণা / বিশেষ অফার"
                      className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs text-zinc-900 dark:text-zinc-100 focus:bg-white dark:focus:bg-zinc-950 focus:border-[#c2410c] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                      শিরোনাম (Title)
                    </label>
                    <input
                      type="text"
                      value={config.title}
                      onChange={(e) => setConfig((prev) => ({ ...prev, title: e.target.value }))}
                      placeholder="পপআপের মূল শিরোনাম লিখুন"
                      className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs text-zinc-900 dark:text-zinc-100 focus:bg-white dark:focus:bg-zinc-950 focus:border-[#c2410c] focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                      সাব-টাইটেল (ঐচ্ছিক)
                    </label>
                    <input
                      type="text"
                      value={config.subtitle}
                      onChange={(e) => setConfig((prev) => ({ ...prev, subtitle: e.target.value }))}
                      placeholder="যেমন: প্রিয় রিসেলারবৃন্দ,"
                      className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs text-zinc-900 dark:text-zinc-100 focus:bg-white dark:focus:bg-zinc-950 focus:border-[#c2410c] focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                      মূল বার্তা (Description)
                    </label>
                    <textarea
                      rows={3}
                      value={config.description}
                      onChange={(e) => setConfig((prev) => ({ ...prev, description: e.target.value }))}
                      placeholder="ইউজাররা পপআপে যে বিস্তারিত বার্তা দেখতে পাবেন..."
                      className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 focus:bg-white dark:focus:bg-zinc-950 focus:border-[#c2410c] focus:outline-none resize-y"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                      হাইলাইট বক্স শিরোনাম (ঐচ্ছিক)
                    </label>
                    <input
                      type="text"
                      value={config.highlight_title}
                      onChange={(e) => setConfig((prev) => ({ ...prev, highlight_title: e.target.value }))}
                      placeholder="বিশেষ নির্দেশনা"
                      className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs text-zinc-900 dark:text-zinc-100 focus:bg-white dark:focus:bg-zinc-950 focus:border-[#c2410c] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                      হাইলাইট বক্স বিবরণ (ঐচ্ছিক)
                    </label>
                    <input
                      type="text"
                      value={config.highlight_text}
                      onChange={(e) => setConfig((prev) => ({ ...prev, highlight_text: e.target.value }))}
                      placeholder="সংক্ষিপ্ত গুরুত্বপূর্ণ নোট"
                      className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs text-zinc-900 dark:text-zinc-100 focus:bg-white dark:focus:bg-zinc-950 focus:border-[#c2410c] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                      বাটন টেক্সট (ঐচ্ছিক)
                    </label>
                    <input
                      type="text"
                      value={config.button_text}
                      onChange={(e) => setConfig((prev) => ({ ...prev, button_text: e.target.value }))}
                      placeholder="যেমন: বুঝেছি / বিস্তারিত দেখুন"
                      className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs text-zinc-900 dark:text-zinc-100 focus:bg-white dark:focus:bg-zinc-950 focus:border-[#c2410c] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                      নিচের স্বাক্ষর / ফুটার (ঐচ্ছিক)
                    </label>
                    <input
                      type="text"
                      value={config.footer_text}
                      onChange={(e) => setConfig((prev) => ({ ...prev, footer_text: e.target.value }))}
                      placeholder="যেমন: Bexo BD"
                      className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs text-zinc-900 dark:text-zinc-100 focus:bg-white dark:focus:bg-zinc-950 focus:border-[#c2410c] focus:outline-none"
                    />
                  </div>

                  {!showImageInputs && (
                    <div className="sm:col-span-2 space-y-1.5 pt-2 border-t border-zinc-100 dark:border-zinc-800">
                      <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                        <Link2 className="w-3.5 h-3.5 text-zinc-500" strokeWidth={1.5} />
                        <span>বাটনে ক্লিক করলে কোথায় যাবে? (ঐচ্ছিক লিংক)</span>
                      </label>
                      <input
                        type="text"
                        value={config.link_url}
                        onChange={(e) => setConfig((prev) => ({ ...prev, link_url: e.target.value }))}
                        placeholder="/dashboard/products অথবা https://..."
                        className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs text-zinc-900 dark:text-zinc-100 font-mono focus:bg-white dark:focus:bg-zinc-950 focus:border-[#c2410c] focus:outline-none"
                      />
                    </div>
                  )}
                </div>
              </div>
            )}

            <label className="flex items-start gap-2.5 cursor-pointer select-none bg-white dark:bg-[#111113] border border-red-200 dark:border-red-900/60 rounded-xl p-4">
              <input
                type="checkbox"
                checked={Boolean(config.emergency)}
                onChange={(e) => setConfig((prev) => ({ ...prev, emergency: e.target.checked }))}
                className="w-4 h-4 mt-0.5 accent-red-600 rounded shrink-0"
              />
              <div className="space-y-0.5">
                <p className="text-xs font-bold text-red-600 dark:text-red-400">
                  ইমার্জেন্সি মোড (তাৎক্ষণিক প্রদর্শন)
                </p>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  চালু থাকলে ভিজিটর ওয়েবসাইটে প্রবেশের সাথে সাথেই পপআপটি দেখতে পাবেন (১০ সেকেন্ড অপেক্ষা করবে না)।
                </p>
              </div>
            </label>

            {/* 4. FREQUENCY & SAVE ACTIONS */}
            <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
              <div className="space-y-2">
                <label className="block text-xs font-bold text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#c2410c]" strokeWidth={1.5} />
                  <span>ভিজিটর কতবার পপআপটি দেখতে পাবে?</span>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'once_per_session', label: 'প্রতি ভিজিটে ১ বার' },
                      { id: 'once_per_day', label: 'দিনে ১ বার' },
                      { id: 'every_visit', label: 'প্রতিবার রিলোডে' },
                    ] as Array<{ id: EntryPopupFrequency; label: string }>
                  ).map((freq) => (
                    <GlassButton
                      key={freq.id}
                      type="button"
                      onClick={() => setConfig((prev) => ({ ...prev, frequency: freq.id }))}
                      className={`h-9 px-3 rounded-[10px] text-xs font-semibold border transition-colors cursor-pointer ${
                        config.frequency === freq.id
                          ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 border-zinc-900 dark:border-zinc-100'
                          : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                      }`}
                     material="tinted" tint={0.5}>
                      {freq.label}
                    </GlassButton>
                  ))}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-3 border-t border-zinc-100 dark:border-zinc-800">
                <GlassButton
                  type="button"
                  onClick={handleResetAndDisable}
                  disabled={saving}
                  className="h-9 px-4 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/70 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-900/60 rounded-[10px] text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                 material="tinted" tint={0.5}>
                  <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>সব মুছে পপআপ বন্ধ করুন</span>
                </GlassButton>

                <GlassButton
                  type="submit"
                  disabled={saving}
                  className="h-9 px-5 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
                 material="tinted" tint={0.5}>
                  {saving ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                      <span>সেভ হচ্ছে...</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-4 h-4" strokeWidth={1.5} />
                      <span>সেটিংস সেভ ও প্রকাশ করুন</span>
                    </>
                  )}
                </GlassButton>
              </div>
            </div>
          </form>

          {/* RIGHT: LIVE WYSIWYG PREVIEW */}
          <div className="lg:col-span-5 lg:sticky lg:top-20 space-y-3">
            <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5">
                  <Eye className="w-4 h-4 text-[#c2410c]" strokeWidth={1.5} />
                  <span>লাইভ প্রিভিউ (ভিজিটর যেমন দেখবে)</span>
                </h3>
                <span
                  className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                    config.is_active
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/60'
                      : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 border-zinc-200 dark:border-zinc-800'
                  }`}
                >
                  {config.is_active ? 'LIVE ON' : 'OFF'}
                </span>
              </div>

              <div className="relative rounded-xl bg-zinc-950 border border-zinc-800 p-4 sm:p-6 min-h-[380px] flex items-center justify-center overflow-hidden">
                {!isRenderable ? (
                  <div className="text-center text-zinc-300 space-y-2 max-w-[240px]">
                    <div className="w-11 h-11 rounded-[10px] bg-zinc-900 border border-zinc-800 text-zinc-400 flex items-center justify-center mx-auto">
                      <ImageIcon className="w-5 h-5" strokeWidth={1.5} />
                    </div>
                    <p className="text-xs font-semibold text-white">এখনো কোনো ইমেজ বা টেক্সট দেওয়া হয়নি</p>
                    <p className="text-[11px] text-zinc-400 leading-relaxed">
                      বাম পাশ থেকে একটি সাইনবোর্ড ইমেজ আপলোড করুন অথবা কাস্টম টেক্সট লিখুন — এখানে সাথে সাথে প্রিভিউ দেখাবে।
                    </p>
                  </div>
                ) : (
                  <div key={previewNonce} className="w-full flex justify-center">
                    <EntryPopupCard
                      config={config}
                      isPreview
                      onClose={() => {
                        setPreviewNonce((n) => n + 1);
                        showToast('প্রিভিউ ক্লোজ বাটন কাজ করছে!');
                      }}
                    />
                  </div>
                )}
              </div>

              {!config.is_active && isRenderable && (
                <p className="text-[11px] text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 rounded-[10px] px-3 py-2 font-medium">
                  নোট: বর্তমানে পপআপটি <strong>বন্ধ (OFF)</strong> অবস্থায় আছে। উপরে <strong>"পপআপ বন্ধ আছে (OFF)"</strong> বাটনে ক্লিক করে চালু করলে এটি ভিজিটরদের সামনে দেখাবে।
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
