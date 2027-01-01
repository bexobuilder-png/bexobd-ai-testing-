import React, { useState, useEffect, useRef, ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import { 
  Image as ImageIcon, Plus, Trash2, X, Upload, 
  Sparkles, Save, CheckCircle2, AlertCircle, RefreshCw,
  Megaphone, Gauge, PanelTop
} from 'lucide-react';
import { getSliders, saveAllSliders, SliderItem } from '../../lib/sliderService';
import { compressImageToBlob } from '../../lib/imageOptimizer';
import { uploadToSiteAssets } from '../../lib/storageService';
import { 
  getSiteAnnouncement, 
  saveSiteAnnouncement, 
  DEFAULT_ANNOUNCEMENT_CONFIG
} from '../../lib/siteAnnouncementService';
import { GlassButton } from '@/components/liquid-glass';

export default function AdminSlidersPage() {
  const [sliders, setSliders] = useState<SliderItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteSliderId, setDeleteSliderId] = useState<string | null>(null);
  const [deletingSlider, setDeletingSlider] = useState(false);
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  // Announcement Ticker State
  const [announcementText, setAnnouncementText] = useState('');
  const [announcementSpeed, setAnnouncementSpeed] = useState<string>('38');
  const [announcementIsActive, setAnnouncementIsActive] = useState(true);
  const [announcementBadge, setAnnouncementBadge] = useState('ঘোষণা');
  const [savingAnnouncement, setSavingAnnouncement] = useState(false);

  // Form State
  const [formTitle, setFormTitle] = useState('');
  const [formSubtitle, setFormSubtitle] = useState('');
  const [formBadge, setFormBadge] = useState('BEXO BD');
  const [formImageUrl, setFormImageUrl] = useState('');
  const [formLinkUrl, setFormLinkUrl] = useState('/dashboard/products');
  const [formOrder, setFormOrder] = useState<string>('1');
  const [formIsActive, setFormIsActive] = useState(true);
  const [uploadingImage, setUploadingImage] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    void loadData(false);
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isModalOpen && !deleteSliderId) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (deleteSliderId && !deletingSlider) {
          setDeleteSliderId(null);
        } else if (isModalOpen && !saving) {
          setIsModalOpen(false);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isModalOpen, deleteSliderId, deletingSlider, saving]);

  const loadData = async (forceRefresh = false) => {
    try {
      setLoading(true);
      const [slidersData, annConfig] = await Promise.all([
        getSliders(forceRefresh),
        getSiteAnnouncement(forceRefresh)
      ]);
      setSliders(slidersData);
      setAnnouncementText(annConfig.text || DEFAULT_ANNOUNCEMENT_CONFIG.text);
      setAnnouncementSpeed(String(annConfig.speed_seconds || 38));
      setAnnouncementIsActive(annConfig.is_active ?? true);
      setAnnouncementBadge(annConfig.badge_text || 'ঘোষণা');
    } catch (err) {
      console.error(err);
      showToast('ডাটা লোড করতে সমস্যা হয়েছে', 'error');
    } finally {
      setLoading(false);
    }
  };

  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToastMessage({ text, type });
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 3500);
  };

  const getClampedAnnouncementSpeed = () =>
    Math.max(10, Math.min(120, Number(announcementSpeed) || 38));

  const handleSaveAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!announcementText.trim()) {
      showToast('দয়া করে ঘোষণা টেক্সট প্রদান করুন', 'error');
      return;
    }

    const clampedSpeed = getClampedAnnouncementSpeed();
    setAnnouncementSpeed(String(clampedSpeed));

    try {
      setSavingAnnouncement(true);
      await saveSiteAnnouncement({
        text: announcementText.trim(),
        speed_seconds: clampedSpeed,
        is_active: announcementIsActive,
        badge_text: announcementBadge.trim() || 'ঘোষণা'
      });
      showToast('হেডলাইন ঘোষণা সফলভাবে সেভ ও লাইভ করা হয়েছে!');
    } catch (err: any) {
      console.error(err);
      showToast(err?.message || 'ঘোষণা আপডেট করতে ব্যর্থ হয়েছে', 'error');
    } finally {
      setSavingAnnouncement(false);
    }
  };

  const handleSetDefaultMessage = () => {
    setAnnouncementText('বেক্সো বিডিতে আপনাকে স্বাগতম। আপনার ড্রপশিপিং এবং রিসেলিং যাত্রা শুরু করুন বেক্সো বিডির সাথে। দেশ সেরা পাইকারি মূল্যে পণ্য সংগ্রহ করে আজই শুরু করুন আপনার ব্যবসা।');
    showToast('ডিফল্ট এসএমএস মেসেজ বসানো হয়েছে! "সেভ করুন" এ ক্লিক করুন।');
  };

  const openAddModal = () => {
    setEditingId(null);
    setFormTitle('');
    setFormSubtitle('');
    setFormBadge('BEXO BD');
    setFormImageUrl('');
    setFormLinkUrl('/dashboard/products');
    setFormOrder(String(sliders.length + 1));
    setFormIsActive(true);
    setIsModalOpen(true);
  };

  const openEditModal = (item: SliderItem) => {
    setEditingId(item.id);
    setFormTitle(item.title || '');
    setFormSubtitle(item.subtitle || '');
    setFormBadge(item.badge || '');
    setFormImageUrl(item.image_url || '');
    setFormLinkUrl(item.link_url || '');
    setFormOrder(String(item.order_index ?? 1));
    setFormIsActive(item.is_active ?? true);
    setIsModalOpen(true);
  };

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setUploadingImage(true);
      // Compress and resize: WebP, max 1280px wide for sharp desktop banners
      const webpBlob = await compressImageToBlob(file, 1280, 1280, 0.82, 180 * 1024);
      
      // Upload to public Supabase Storage bucket 'site-assets'
      const uploadRes = await uploadToSiteAssets(webpBlob, 'sliders');
      if (uploadRes.url) {
        setFormImageUrl(uploadRes.url);
        showToast('ছবি সফলভাবে স্টোরেজে আপলোড হয়েছে!');
      } else {
        showToast(uploadRes.error || 'স্টোরেজে ছবি আপলোড ব্যর্থ হয়েছে! সরাসরি ইমেজ URL ব্যবহার করুন।', 'error');
      }
    } catch (err) {
      console.error('File compression & upload error:', err);
      showToast('ছবি আপলোড করতে ব্যর্থ হয়েছে', 'error');
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  };

  const handleSaveSlider = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formImageUrl.trim()) {
      showToast('দয়া করে একটি ছবি সিলেক্ট অথবা লিংক দিন', 'error');
      return;
    }

    const parsedOrder = Math.max(1, Number(formOrder) || (editingId ? 1 : sliders.length + 1));

    try {
      setSaving(true);
      let updated: SliderItem[];

      if (editingId) {
        updated = sliders.map(s => {
          if (s.id === editingId) {
            return {
              ...s,
              title: formTitle.trim(),
              subtitle: formSubtitle.trim(),
              badge: formBadge.trim(),
              image_url: formImageUrl.trim(),
              link_url: formLinkUrl.trim(),
              order_index: parsedOrder,
              is_active: formIsActive
            };
          }
          return s;
        });
      } else {
        const newSlider: SliderItem = {
          id: 'slide-' + Date.now(),
          title: formTitle.trim(),
          subtitle: formSubtitle.trim(),
          badge: formBadge.trim(),
          image_url: formImageUrl.trim(),
          link_url: formLinkUrl.trim(),
          order_index: parsedOrder,
          is_active: formIsActive,
          created_at: new Date().toISOString()
        };
        updated = [...sliders, newSlider];
      }

      updated.sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));
      await saveAllSliders(updated);
      setSliders(updated);
      setIsModalOpen(false);
      showToast(editingId ? 'স্লাইডার সফলভাবে আপডেট হয়েছে!' : 'নতুন স্লাইডার সফলভাবে ডেটাবেজে যুক্ত হয়েছে!');
    } catch (err: any) {
      console.error(err);
      showToast(err.message || 'স্লাইডার সেভ করতে সমস্যা হয়েছে', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSlider = (id: string) => {
    setDeleteSliderId(id);
  };

  const confirmDeleteSlider = async () => {
    if (!deleteSliderId) return;
    setDeletingSlider(true);
    try {
      const updated = sliders.filter(s => s.id !== deleteSliderId);
      await saveAllSliders(updated);
      setSliders(updated);
      setDeleteSliderId(null);
      showToast('স্লাইডার মুছে ফেলা হয়েছে');
    } catch (err) {
      showToast('স্লাইডার মুছতে ব্যর্থ হয়েছে', 'error');
    } finally {
      setDeletingSlider(false);
    }
  };

  const handleToggleActive = async (id: string, currentStatus: boolean) => {
    try {
      const updated = sliders.map(s => s.id === id ? { ...s, is_active: !currentStatus } : s);
      await saveAllSliders(updated);
      setSliders(updated);
      showToast(!currentStatus ? 'স্লাইডারটি সক্রিয় করা হয়েছে' : 'স্লাইডারটি নিষ্ক্রিয় করা হয়েছে');
    } catch (err) {
      showToast('স্ট্যাটাস পরিবর্তনে সমস্যা হয়েছে', 'error');
    }
  };

  return (
    <div className="space-y-5 pb-16 text-xs">
      {/* Toast Alert */}
      {toastMessage && (
        <div className={`fixed top-16 right-6 z-50 px-4 py-3 rounded-[10px] shadow-sm flex items-center gap-2 text-xs font-semibold border ${
          toastMessage.type === 'success'
            ? 'bg-emerald-50 dark:bg-emerald-950/90 border-emerald-200 dark:border-emerald-900/60 text-emerald-800 dark:text-emerald-300'
            : 'bg-rose-50 dark:bg-rose-950/90 border-rose-200 dark:border-rose-900/60 text-rose-800 dark:text-rose-300'
        }`}>
          {toastMessage.type === 'success' ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" strokeWidth={1.5} /> : <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" strokeWidth={1.5} />}
          <span>{toastMessage.text}</span>
        </div>
      )}

      {/* PAGE HEADER */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-5 rounded-xl">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-[8px] bg-orange-50 dark:bg-orange-950/40 text-[#c2410c] dark:text-orange-400 border border-orange-200 dark:border-orange-900/50 flex items-center justify-center shrink-0">
            <ImageIcon className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <div>
            <h1 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-zinc-100">স্লাইডার ও হেডলাইন নোটিশ ম্যানেজমেন্ট</h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              ইউজার হোমপেজের স্লাইডার ব্যানার এবং স্লাইডারের নিচের স্ক্রলিং ঘোষণা হেডলাইন নিয়ন্ত্রণ
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/admin/entry-popup"
            className="h-9 px-3.5 bg-zinc-900 dark:bg-zinc-800 hover:bg-zinc-800 dark:hover:bg-zinc-700 text-white rounded-[10px] text-xs font-semibold transition-colors flex items-center gap-1.5 shrink-0"
          >
            <PanelTop className="w-3.5 h-3.5 text-orange-400" strokeWidth={1.5} />
            <span>এন্ট্রি পপআপ কন্ট্রোল</span>
          </Link>
          <GlassButton
            type="button"
            onClick={() => void loadData(true)}
            disabled={loading}
            className="h-9 px-3.5 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-semibold transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
           material="tinted" tint={0.5}>
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#c2410c]' : ''}`} strokeWidth={1.5} />
            <span>রিফ্রেশ</span>
          </GlassButton>
          <GlassButton
            onClick={openAddModal}
            className="h-9 px-4 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer"
           material="tinted" tint={0.5}>
            <Plus className="w-4 h-4" strokeWidth={1.5} />
            <span>নতুন স্লাইডার</span>
          </GlassButton>
        </div>
      </div>

      {/* SECTION 1: HEADLINE MARQUEE ANNOUNCEMENT CONTROL */}
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-[8px] bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-900/50 flex items-center justify-center shrink-0">
              <Megaphone className="w-4 h-4" strokeWidth={1.5} />
            </div>
            <div>
              <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">স্লাইডারের নিচের স্ক্রলিং নোটিশ (Headline Ticker)</h2>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">হোমপেজে সকল প্রোডাক্টের উপরে দৃশ্যমান স্ক্রলিং ঘোষণার টেক্সট এবং গতি পরিচালনা করুন</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <GlassButton
              type="button"
              onClick={() => setAnnouncementIsActive(!announcementIsActive)}
              className={`h-8 px-3 rounded-[8px] text-xs font-semibold border flex items-center gap-1.5 cursor-pointer transition-colors ${
                announcementIsActive
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900/50'
                  : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 border-zinc-200 dark:border-zinc-800'
              }`}
             size="sm" material="tinted" tint={0.5}>
              {announcementIsActive ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" strokeWidth={1.5} />
                  <span>সক্রিয় (Active)</span>
                </>
              ) : (
                <>
                  <X className="w-3.5 h-3.5 text-zinc-400" strokeWidth={1.5} />
                  <span>বন্ধ (Inactive)</span>
                </>
              )}
            </GlassButton>
          </div>
        </div>

        <form onSubmit={handleSaveAnnouncement} className="space-y-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                নোটিশ মেসেজ টেক্সট (SMS / Announcement Text) *
              </label>
              <GlassButton
                type="button"
                onClick={handleSetDefaultMessage}
                className="text-[11px] font-semibold text-[#c2410c] dark:text-orange-400 hover:underline cursor-pointer"
               tint={0.5}>
                ডিফল্ট এসএমএস সেট করুন
              </GlassButton>
            </div>
            <textarea
              required
              rows={3}
              value={announcementText}
              onChange={(e) => setAnnouncementText(e.target.value)}
              placeholder="এখানে আপনার ঘোষণা মেসেজ লিখুন..."
              className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 py-2.5 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c] leading-relaxed"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {/* Scroll Speed Option */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1">
                <Gauge className="w-3.5 h-3.5 text-zinc-500" strokeWidth={1.5} />
                <span>স্ক্রলিং গতি (সেকেন্ড)</span>
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={10}
                  max={120}
                  value={announcementSpeed}
                  onChange={(e) => setAnnouncementSpeed(e.target.value)}
                  onBlur={() => setAnnouncementSpeed(String(getClampedAnnouncementSpeed()))}
                  className="w-24 h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                />
                <span className="text-[11px] text-zinc-500 dark:text-zinc-400">সেকেন্ড (কম = দ্রুত, বেশি = ধীর)</span>
              </div>
              <div className="flex items-center gap-1.5 pt-1">
                {[
                  { label: 'ধীর (45s)', val: 45 },
                  { label: 'সাধারণ (38s)', val: 38 },
                  { label: 'দ্রুত (25s)', val: 25 }
                ].map((preset) => (
                  <GlassButton
                    key={preset.val}
                    type="button"
                    onClick={() => setAnnouncementSpeed(String(preset.val))}
                    className={`px-2 py-1 rounded-[8px] text-[10px] font-semibold border cursor-pointer transition-colors ${
                      Number(announcementSpeed) === preset.val
                        ? 'bg-[#c2410c] text-white border-[#c2410c]'
                        : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                    }`}
                   material="tinted" tint={0.5}>
                    {preset.label}
                  </GlassButton>
                ))}
              </div>
            </div>

            {/* Badge Text */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                ব্যাজ টাইটেল (Badge Text)
              </label>
              <input
                type="text"
                value={announcementBadge}
                onChange={(e) => setAnnouncementBadge(e.target.value)}
                placeholder="ঘোষণা"
                className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs font-semibold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
              />
              <p className="text-[10px] text-zinc-400">বামপাশের ট্যাগে যা দেখাবে (যেমন: ঘোষণা / নোটিশ / অফার)</p>
            </div>

            {/* Submit Action */}
            <div className="flex items-end justify-end">
              <GlassButton
                type="submit"
                disabled={savingAnnouncement}
                className="w-full sm:w-auto h-9 px-5 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
               material="tinted" tint={0.5}>
                <Save className="w-4 h-4" strokeWidth={1.5} />
                <span>{savingAnnouncement ? 'সেভ হচ্ছে...' : 'সেভ ও আপডেট করুন'}</span>
              </GlassButton>
            </div>
          </div>

          {/* LIVE PREVIEW BOX */}
          <div className="pt-2">
            <p className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 mb-1.5 flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5 text-amber-500" strokeWidth={1.5} />
              <span>লাইভ প্রিভিউ (Live Marquee Preview):</span>
            </p>
            <div className="relative bg-gradient-to-r from-amber-600 via-orange-500 to-amber-600 text-white rounded-[10px] p-2.5 overflow-hidden flex items-center text-xs font-bold">
              <div className="flex items-center gap-1.5 bg-zinc-950/25 px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 mr-2 border border-white/20">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-300" />
                <span>{announcementBadge || 'ঘোষণা'}</span>
              </div>
              <div className="overflow-hidden relative flex-1 whitespace-nowrap">
                <div 
                  className="animate-marquee-seamless hover:[animation-play-state:paused]" 
                  style={{ animationDuration: `${getClampedAnnouncementSpeed()}s` }}
                >
                  <span className="mr-8">{announcementText || 'আপনার ঘোষণা টেক্সট এখানে দেখাবে...'}</span>
                  <span className="mr-8">{announcementText || 'আপনার ঘোষণা টেক্সট এখানে দেখাবে...'}</span>
                </div>
              </div>
            </div>
          </div>
        </form>
      </div>

      {/* SECTION 2: SLIDERS CARDS GRID */}
      <div className="space-y-3">
        <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">হোমপেজ স্লাইডার ব্যানারসমূহ</h3>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={`skel-${idx}`} className="h-44 bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl" />
            ))}
          </div>
        ) : sliders.length === 0 ? (
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-12 text-center space-y-3">
            <div className="w-11 h-11 rounded-[10px] bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-900/60 text-[#c2410c] flex items-center justify-center mx-auto">
              <ImageIcon className="w-5 h-5" strokeWidth={1.5} />
            </div>
            <div>
              <h3 className="font-bold text-zinc-900 dark:text-zinc-100 text-sm">কোনো স্লাইডার ব্যানার নেই</h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">হোমপেজে প্রদর্শনের জন্য নতুন স্লাইডার ব্যানার যুক্ত করুন</p>
            </div>
            <GlassButton
              onClick={openAddModal}
              className="h-9 px-4 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 transition-colors"
             material="tinted" tint={0.5}>
              <Plus className="w-4 h-4" strokeWidth={1.5} />
              <span>নতুন স্লাইডার যুক্ত করুন</span>
            </GlassButton>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {sliders.map((item, idx) => (
              <div key={item.id || idx} className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 space-y-3 flex flex-col justify-between">
                <div className="space-y-2.5">
                  <div className="aspect-[8/3] w-full bg-zinc-100 dark:bg-zinc-900 rounded-[10px] overflow-hidden border border-zinc-200 dark:border-zinc-800 relative">
                    <img
                      src={item.image_url}
                      alt={item.title || 'Slider'}
                      width={400}
                      height={150}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        const target = e.currentTarget;
                        const fallback = idx % 2 === 0 ? '/assets/aistudio/slider_1.webp' : '/assets/aistudio/slider_2.webp';
                        if (!target.src.endsWith(fallback)) {
                          target.src = fallback;
                        }
                      }}
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute top-2 right-2">
                      <GlassButton
                        onClick={() => handleToggleActive(item.id, item.is_active)}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border cursor-pointer ${
                          item.is_active
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/60'
                            : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 border-zinc-200 dark:border-zinc-800'
                        }`}
                       material="tinted" tint={0.5}>
                        {item.is_active ? 'Active' : 'Inactive'}
                      </GlassButton>
                    </div>
                  </div>

                  <div className="space-y-0.5">
                    <h4 className="font-bold text-zinc-900 dark:text-zinc-100 text-xs truncate">{item.title || 'Slider Banner'}</h4>
                    {item.subtitle && <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">{item.subtitle}</p>}
                  </div>
                </div>

                <div className="flex items-center justify-end gap-1.5 pt-2.5 border-t border-zinc-100 dark:border-zinc-800">
                  <GlassButton
                    onClick={() => openEditModal(item)}
                    className="h-8 px-3 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 rounded-[8px] text-xs font-semibold cursor-pointer transition-colors"
                   size="sm" material="tinted" tint={0.5}>
                    এডিট
                  </GlassButton>
                  <GlassButton
                    onClick={() => handleDeleteSlider(item.id)}
                    className="h-8 px-3 bg-white dark:bg-zinc-950 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 rounded-[8px] text-xs font-semibold cursor-pointer transition-colors"
                   size="sm" material="tinted" tint={0.5}>
                    ডিলিট
                  </GlassButton>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 bg-zinc-950/50 z-50 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !saving) {
              setIsModalOpen(false);
            }
          }}
        >
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl max-w-lg w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-sm">
            <div className="px-5 py-4 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between shrink-0">
              <h3 className="font-bold text-sm text-zinc-900 dark:text-zinc-100">{editingId ? 'স্লাইডার এডিট' : 'নতুন স্লাইডার'}</h3>
              <GlassButton type="button" onClick={() => setIsModalOpen(false)} className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 p-1 cursor-pointer" tint={0.5}>
                <X className="w-4 h-4" strokeWidth={1.5} />
              </GlassButton>
            </div>

            <form onSubmit={handleSaveSlider} className="p-5 space-y-3.5 text-xs overflow-y-auto">
              <div>
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">ব্যানার ছবি আপলোড বা ইমেজ URL *</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    value={formImageUrl}
                    onChange={e => setFormImageUrl(e.target.value)}
                    placeholder="https://... অথবা /assets/..."
                    className="flex-1 h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 font-mono focus:outline-none focus:border-[#c2410c]"
                  />
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                  <GlassButton
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploadingImage}
                    className="h-9 px-3 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-800 rounded-[10px] font-semibold flex items-center gap-1.5 shrink-0 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                   material="tinted" tint={0.5}>
                    <Upload className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>{uploadingImage ? 'আপলোড হচ্ছে...' : 'আপলোড'}</span>
                  </GlassButton>
                </div>
                {formImageUrl && (
                  <div className="mt-2 rounded-[10px] overflow-hidden border border-zinc-200 dark:border-zinc-800 h-24 bg-zinc-50 dark:bg-zinc-900">
                    <img
                      src={formImageUrl}
                      alt="Slider preview"
                      width={400}
                      height={150}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        const target = e.currentTarget;
                        if (!target.src.endsWith('/assets/aistudio/slider_1.webp')) {
                          target.src = '/assets/aistudio/slider_1.webp';
                        }
                      }}
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">ব্যাজ (Badge)</label>
                  <input type="text" value={formBadge} onChange={e => setFormBadge(e.target.value)} placeholder="BEXO BD" className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]" />
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">ক্রম নম্বর (Order)</label>
                  <input
                    type="number"
                    min={1}
                    value={formOrder}
                    onChange={e => setFormOrder(e.target.value)}
                    onBlur={() => setFormOrder(String(Math.max(1, Number(formOrder) || 1)))}
                    className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 font-mono tabular-nums focus:outline-none focus:border-[#c2410c]"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">টাইটেল (Title)</label>
                <input type="text" value={formTitle} onChange={e => setFormTitle(e.target.value)} placeholder="ব্যানার টাইটেল" className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]" />
              </div>

              <div>
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">সাবটাইটেল (Subtitle)</label>
                <input type="text" value={formSubtitle} onChange={e => setFormSubtitle(e.target.value)} placeholder="সংক্ষিপ্ত বিবরণ" className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]" />
              </div>

              <div>
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">লিঙ্ক URL (ক্লিক করলে যেখানে যাবে)</label>
                <input type="text" value={formLinkUrl} onChange={e => setFormLinkUrl(e.target.value)} placeholder="/dashboard/products" className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 font-mono focus:outline-none focus:border-[#c2410c]" />
              </div>

              <label className="flex items-center gap-2 pt-1 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={formIsActive}
                  onChange={e => setFormIsActive(e.target.checked)}
                  className="w-4 h-4 accent-[#c2410c] rounded"
                />
                <span className="font-semibold text-zinc-700 dark:text-zinc-300">স্লাইডারটি সক্রিয় (Active) রাখুন</span>
              </label>

              <div className="flex justify-end gap-2 pt-3 border-t border-zinc-200 dark:border-zinc-800">
                <GlassButton type="button" onClick={() => setIsModalOpen(false)} className="h-9 px-4 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-[10px] font-semibold cursor-pointer" material="tinted" tint={0.5}>
                  বাতিল
                </GlassButton>
                <GlassButton type="submit" disabled={saving || uploadingImage} className="h-9 px-4 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] font-semibold disabled:opacity-50 cursor-pointer transition-colors" material="tinted" tint={0.5}>
                  {saving ? 'সংরক্ষণ হচ্ছে...' : 'সেভ করুন'}
                </GlassButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteSliderId && (
        <div
          className="fixed inset-0 bg-zinc-950/50 z-[60] flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !deletingSlider) {
              setDeleteSliderId(null);
            }
          }}
        >
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl max-w-sm w-full overflow-hidden shadow-sm">
            <div className="px-5 py-4 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex items-center gap-3">
              <div className="w-8 h-8 rounded-[8px] bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 flex items-center justify-center text-rose-600 dark:text-rose-400 shrink-0">
                <Trash2 className="w-4 h-4" strokeWidth={1.5} />
              </div>
              <h3 className="font-bold text-sm text-zinc-900 dark:text-zinc-100">স্লাইডার মুছে ফেলুন</h3>
            </div>
            <div className="p-5">
              <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">আপনি কি নিশ্চিত যে এই স্লাইডার ব্যানারটি মুছে ফেলতে চান?</p>
            </div>
            <div className="px-5 py-3 bg-zinc-50 dark:bg-zinc-900 border-t border-zinc-200 dark:border-zinc-800 flex justify-end gap-2">
              <GlassButton
                type="button"
                disabled={deletingSlider}
                onClick={() => setDeleteSliderId(null)}
                className="h-9 px-4 bg-white dark:bg-zinc-950 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-semibold cursor-pointer disabled:opacity-50"
               material="tinted" tint={0.5}>
                বাতিল
              </GlassButton>
              <GlassButton
                type="button"
                disabled={deletingSlider}
                onClick={confirmDeleteSlider}
                className="h-9 px-4 bg-rose-600 hover:bg-rose-700 text-white rounded-[10px] text-xs font-semibold cursor-pointer disabled:opacity-50"
               material="tinted" tint={0.5}>
                {deletingSlider ? 'মুছে ফেলা হচ্ছে...' : 'মুছে ফেলুন'}
              </GlassButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
