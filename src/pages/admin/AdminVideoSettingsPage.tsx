import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { 
  Video, 
  Youtube, 
  CheckCircle2, 
  ExternalLink, 
  Save, 
  AlertCircle, 
  Trash2, 
  Plus,
  PlayCircle,
  Share2,
  GraduationCap,
  Loader2,
  Eye
} from 'lucide-react';
import { 
  getVideoSettings, 
  saveVideoSettings, 
  getVipVideoRequests, 
  updateRequestStatus, 
  VideoSettings, 
  PremiumVideoRequest 
} from '../../lib/videoPaymentService';
import { upsertVideoSettingInBatchCache } from '../../lib/videoSettingsBatchService';
import { 
  getLearningVideos, 
  addLearningVideo, 
  deleteLearningVideo, 
  LearningVideo 
} from '../../lib/learningVideoService';
import { supabase } from '../../lib/supabase';
import { toBengaliNumber } from '../../data/categoryCatalog';
import { GlassButton } from '@/components/liquid-glass';

// Helper to extract embed url from standard youtube url
const getEmbedUrl = (url: string) => {
  if (!url) return '';
  try {
    if (url.includes('/embed/')) return url;
    const shortsMatch = url.match(/youtube\.com\/shorts\/([a-zA-Z0-9_-]+)/);
    if (shortsMatch) return `https://www.youtube.com/embed/${shortsMatch[1]}`;
    const shortMatch = url.match(/youtu\.be\/([a-zA-Z0-9_-]+)/);
    if (shortMatch) return `https://www.youtube.com/embed/${shortMatch[1]}`;
    const watchMatch = url.match(/[?&]v=([a-zA-Z0-9_-]+)/);
    if (watchMatch) return `https://www.youtube.com/embed/${watchMatch[1]}`;
    return url;
  } catch {
    return url;
  }
};

type ActiveTab = 'homepage' | 'learning' | 'courses' | 'social';

export default function AdminVideoSettingsPage() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('homepage');
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // 1. Homepage About Video
  const [homepageVideoUrl, setHomepageVideoUrl] = useState('');
  const [homepageThumbnailUrl, setHomepageThumbnailUrl] = useState('');
  const [savingHomepageVideo, setSavingHomepageVideo] = useState(false);

  // 2. Learning Videos
  const [learningVideos, setLearningVideos] = useState<LearningVideo[]>([]);
  const [newLearningTitle, setNewLearningTitle] = useState('');
  const [newLearningUrl, setNewLearningUrl] = useState('');
  const [addingLearningVideo, setAddingLearningVideo] = useState(false);

  // 3. Course Settings & Requests
  const [courseSettings, setCourseSettings] = useState<VideoSettings>({
    youtube_url: '',
    premium_group_url: '',
    telegram_support_url: '',
    whatsapp_url: '',
    premium_price: 500
  });
  const [savingCourseSettings, setSavingCourseSettings] = useState(false);
  const [courseRequests, setCourseRequests] = useState<PremiumVideoRequest[]>([]);
  const [statusFilter, setStatusFilter] = useState<'All' | 'pending' | 'approved' | 'rejected'>('All');
  const [searchTerm, setSearchTerm] = useState('');

  // General Loading
  const [loading, setLoading] = useState(true);
  const [deleteVideoTarget, setDeleteVideoTarget] = useState<LearningVideo | null>(null);
  const [deletingVideo, setDeletingVideo] = useState(false);

  const showMsg = (type: 'success' | 'error', text: string) => {
    setMessage({ type, text });
    setTimeout(() => setMessage(null), 3500);
  };

  useEffect(() => {
    loadAllMediaData(false);

    const channel = supabase.channel('admin_video_settings_realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'video_settings' }, (payload) => {
        const changedId = (payload.new as any)?.id || (payload.old as any)?.id || '';
        if (!changedId || changedId === 'default' || changedId === 'homepage_about_video' || changedId.startsWith('lv_')) {
          loadAllMediaData(true);
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'premium_video_requests' }, (payload) => {
        const pm = String((payload.new as any)?.payment_method || (payload.old as any)?.payment_method || '');
        const isOtherService =
          pm.startsWith('COURSE') ||
          pm.startsWith('FREELANCE|') ||
          pm.startsWith('ECOM_ORDER|') ||
          pm.startsWith('ECOM_INQUIRY|') ||
          pm.startsWith('ADD_BALANCE|') ||
          pm.startsWith('RECHARGE|') ||
          pm.startsWith('WIFI_BILL|') ||
          pm.startsWith('ORDER_PAY|');
        if (payload.eventType === 'DELETE' || !isOtherService) {
          loadAllMediaData(true);
        }
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const loadAllMediaData = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [hpRow, vSettings, lVideos, vipRequests] = await Promise.all([
        supabase.from('video_settings').select('youtube_url, premium_group_url').eq('id', 'homepage_about_video').maybeSingle(),
        getVideoSettings(),
        getLearningVideos(),
        getVipVideoRequests()
      ]);

      if (hpRow.data) {
        if (hpRow.data.youtube_url) setHomepageVideoUrl(hpRow.data.youtube_url);
        if (hpRow.data.premium_group_url) setHomepageThumbnailUrl(hpRow.data.premium_group_url);
      } else if (vSettings.youtube_url) {
        setHomepageVideoUrl(vSettings.youtube_url);
      }

      setCourseSettings(vSettings);
      setLearningVideos(lVideos);
      setCourseRequests(vipRequests);
    } catch (err: any) {
      console.error('Error loading media hub data:', err);
      showMsg('error', 'ডেটা লোড করতে সমস্যা হয়েছে');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  // Handler 1: Save Homepage About Video
  const handleSaveHomepageVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!homepageVideoUrl.trim()) {
      showMsg('error', 'দয়া করে একটি সঠিক ভিডিও লিংক প্রদান করুন');
      return;
    }
    try {
      setSavingHomepageVideo(true);
      const updatedAt = new Date().toISOString();
      const cleanVideoUrl = homepageVideoUrl.trim();
      const cleanThumbUrl = homepageThumbnailUrl.trim();
      const { error } = await supabase.from('video_settings').upsert({
        id: 'homepage_about_video',
        youtube_url: cleanVideoUrl,
        premium_group_url: cleanThumbUrl,
        premium_price: 0,
        updated_at: updatedAt
      });
      if (error) throw error;
      await upsertVideoSettingInBatchCache({
        id: 'homepage_about_video',
        youtube_url: cleanVideoUrl,
        premium_group_url: cleanThumbUrl,
        premium_price: 0,
        updated_at: updatedAt,
      });
      showMsg('success', 'হোমপেজ আমাদের সম্পর্কে (About) সেকশনের ভিডিও ও থাম্বনেল সফলভাবে সংরক্ষিত হয়েছে!');
    } catch (err: any) {
      console.error(err);
      showMsg('error', 'হোমপেজ ভিডিও সেভ করতে ব্যর্থ হয়েছে');
    } finally {
      setSavingHomepageVideo(false);
    }
  };

  // Handler 2: Add Learning Video
  const handleAddLearningVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLearningTitle.trim() || !newLearningUrl.trim()) {
      showMsg('error', 'শিরোনাম ও ভিডিও লিংক দুটিই আবশ্যক');
      return;
    }
    try {
      setAddingLearningVideo(true);
      const embedUrl = getEmbedUrl(newLearningUrl.trim());
      const newVid = await addLearningVideo(newLearningTitle.trim(), embedUrl);
      setLearningVideos([newVid, ...learningVideos]);
      setNewLearningTitle('');
      setNewLearningUrl('');
      showMsg('success', 'রিসেলার ড্যাশবোর্ডে নতুন লার্নিং ভিডিও যোগ হয়েছে!');
    } catch (err: any) {
      console.error(err);
      showMsg('error', 'লার্নিং ভিডিও যুক্ত করতে ব্যর্থ হয়েছে');
    } finally {
      setAddingLearningVideo(false);
    }
  };

  const handleConfirmDeleteLearningVideo = async () => {
    if (!deleteVideoTarget) return;
    try {
      setDeletingVideo(true);
      await deleteLearningVideo(deleteVideoTarget.id);
      setLearningVideos(prev => prev.filter(v => v.id !== deleteVideoTarget.id));
      setDeleteVideoTarget(null);
      showMsg('success', 'ভিডিও সফলভাবে মুছে ফেলা হয়েছে');
    } catch (err: any) {
      console.error(err);
      showMsg('error', 'মুছে ফেলতে সমস্যা হয়েছে');
    } finally {
      setDeletingVideo(false);
    }
  };

  // Handler 3: Save Course Settings
  const handleSaveCourseSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSavingCourseSettings(true);
      await saveVideoSettings({
        youtube_url: courseSettings.youtube_url.trim(),
        premium_group_url: courseSettings.premium_group_url.trim(),
        telegram_support_url: (courseSettings.telegram_support_url || '').trim(),
        whatsapp_url: (courseSettings.whatsapp_url || '').trim(),
        premium_price: Number(courseSettings.premium_price) || 500
      });
      showMsg('success', 'কোর্স ও প্রিমিয়াম ভিডিও সেটিংস সেভ হয়েছে!');
    } catch (err: any) {
      console.error(err);
      showMsg('error', 'কোর্স সেটিংস সেভ করতে সমস্যা হয়েছে');
    } finally {
      setSavingCourseSettings(false);
    }
  };

  const handleUpdateCourseRequest = async (id: string, newStatus: 'approved' | 'rejected') => {
    try {
      await updateRequestStatus(id, newStatus);
      setCourseRequests(prev => prev.map(r => r.id === id ? { ...r, status: newStatus } : r));
      showMsg('success', `রিকোয়েস্ট ${newStatus === 'approved' ? 'অনুমোদন' : 'বাতিল'} করা হয়েছে`);
    } catch (err: any) {
      showMsg('error', 'স্ট্যাটাস আপডেট করতে সমস্যা হয়েছে');
    }
  };

  const filteredCourseRequests = courseRequests.filter(req => {
    const matchesStatus = statusFilter === 'All' || req.status === statusFilter;
    const trxValue = (req.trx_id || req.transaction_id || '').toLowerCase();
    const senderValue = (req.sender_number || '').toLowerCase();
    const matchesSearch =
      senderValue.includes(searchTerm.toLowerCase()) ||
      trxValue.includes(searchTerm.toLowerCase());
    return matchesStatus && matchesSearch;
  });

  return (
    <div className="space-y-5 pb-16 text-xs">
      {/* Page Header */}
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-[8px] bg-orange-50 dark:bg-orange-950/40 text-[#c2410c] dark:text-orange-400 border border-orange-200 dark:border-orange-900/50 flex items-center justify-center shrink-0">
            <Video className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <div>
            <h1 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-zinc-100">
              মিডিয়া ও ভিডিও হাব (Media & Video Hub)
            </h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              ল্যান্ডিং পেজ ভিডিও, রিসেলার লার্নিং ভিডিও, প্রিমিয়াম কোর্স এবং সোশ্যাল মিডিয়া লিংক এক জায়গায় পরিচালনা করুন।
            </p>
          </div>
        </div>
      </div>

      {/* Global Alert */}
      {message && (
        <div className={`p-3.5 rounded-[10px] flex items-center gap-3 border ${
          message.type === 'success' 
            ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900/50' 
            : 'bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-900/50'
        }`}>
          {message.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" strokeWidth={1.5} /> : <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />}
          <span className="text-xs font-semibold">{message.text}</span>
        </div>
      )}

      {/* Modern Tab Bar */}
      <div className="flex flex-wrap gap-1.5 p-1.5 bg-zinc-100 dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 text-xs font-semibold">
        <GlassButton
          type="button"
          onClick={() => setActiveTab('homepage')}
          className={`h-8 px-3.5 rounded-[8px] transition-colors cursor-pointer flex items-center gap-2 ${
            activeTab === 'homepage'
              ? 'bg-white dark:bg-[#111113] text-[#c2410c] dark:text-orange-400 border border-zinc-200 dark:border-zinc-800'
              : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
          }`}
         size="sm" material="tinted" tint={0.5}>
          <Youtube className="w-3.5 h-3.5 text-[#c2410c]" strokeWidth={1.5} />
          <span>১. হোম পেজ ভিডিও (আমাদের সম্পর্কে)</span>
        </GlassButton>

        <GlassButton
          type="button"
          onClick={() => setActiveTab('learning')}
          className={`h-8 px-3.5 rounded-[8px] transition-colors cursor-pointer flex items-center gap-2 ${
            activeTab === 'learning'
              ? 'bg-white dark:bg-[#111113] text-[#c2410c] dark:text-orange-400 border border-zinc-200 dark:border-zinc-800'
              : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
          }`}
         size="sm" material="tinted" tint={0.5}>
          <PlayCircle className="w-3.5 h-3.5 text-[#104b98] dark:text-blue-400" strokeWidth={1.5} />
          <span className="tabular-nums">২. লার্নিং ভিডিও সমূহ ({toBengaliNumber(learningVideos.length)})</span>
        </GlassButton>

        <GlassButton
          type="button"
          onClick={() => setActiveTab('courses')}
          className={`h-8 px-3.5 rounded-[8px] transition-colors cursor-pointer flex items-center gap-2 ${
            activeTab === 'courses'
              ? 'bg-white dark:bg-[#111113] text-[#c2410c] dark:text-orange-400 border border-zinc-200 dark:border-zinc-800'
              : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
          }`}
         size="sm" material="tinted" tint={0.5}>
          <GraduationCap className="w-3.5 h-3.5 text-[#c2410c]" strokeWidth={1.5} />
          <span>৩. কোর্স সেটিংস ও রিকোয়েস্ট</span>
        </GlassButton>

        <GlassButton
          type="button"
          onClick={() => setActiveTab('social')}
          className={`h-8 px-3.5 rounded-[8px] transition-colors cursor-pointer flex items-center gap-2 ${
            activeTab === 'social'
              ? 'bg-white dark:bg-[#111113] text-[#c2410c] dark:text-orange-400 border border-zinc-200 dark:border-zinc-800'
              : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
          }`}
         size="sm" material="tinted" tint={0.5}>
          <Share2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" strokeWidth={1.5} />
          <span>৪. সোশ্যাল ও সাপোর্ট হেল্পলাইন</span>
        </GlassButton>
      </div>

      {loading ? (
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-12 text-center text-zinc-400 text-xs flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-[#c2410c]" strokeWidth={1.5} />
          <span>মিডিয়া ডেটা লোড হচ্ছে...</span>
        </div>
      ) : (
        <>
          {/* TAB 1: HOMEPAGE ABOUT VIDEO */}
          {activeTab === 'homepage' && (
            <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 sm:p-6 space-y-5">
              <div className="space-y-1 border-b border-zinc-200 dark:border-zinc-800 pb-3">
                <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                  <Youtube className="w-4 h-4 text-rose-600" strokeWidth={1.5} />
                  <span>হোম পেজ পরিচিতি ভিডিও (About Section Video)</span>
                </h2>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  ল্যান্ডিং পেজে "আমাদের সম্পর্কে" সেকশনে ডানপাশের কার্ডে প্লে বাটনে ক্লিক করলে এই ভিডিওটি পপআপে প্লে হবে।
                </p>
              </div>

              <form onSubmit={handleSaveHomepageVideo} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                    ইউটিউব ভিডিও URL বা শর্টস লিংক:
                  </label>
                  <input
                    type="url"
                    placeholder="https://www.youtube.com/watch?v=... অথবা https://youtu.be/..."
                    value={homepageVideoUrl}
                    onChange={(e) => setHomepageVideoUrl(e.target.value)}
                    required
                    className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs text-zinc-900 dark:text-zinc-100 font-mono focus:outline-none focus:border-[#c2410c]"
                  />
                  <span className="text-[11px] text-zinc-400 mt-1 inline-block">
                    সাপোর্টেড ফরম্যাট: YouTube Watch link, YouTube Shorts, YouTu.be অথবা Direct Embed link
                  </span>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                    কাস্টম থাম্বনেল ইমেজ URL (ঐচ্ছিক):
                  </label>
                  <input
                    type="url"
                    placeholder="https://example.com/thumbnail.jpg (খালি রাখলে ইউটিউব ভিডিওর অটো থাম্বনেল দেখাবে)"
                    value={homepageThumbnailUrl}
                    onChange={(e) => setHomepageThumbnailUrl(e.target.value)}
                    className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs text-zinc-900 dark:text-zinc-100 font-mono focus:outline-none focus:border-[#c2410c]"
                  />
                  <span className="text-[11px] text-zinc-400 mt-1 inline-block">
                    অ্যাডমিন প্যানেল থেকে পছন্দমতো থাম্বনেল ছবি সেট করতে পারেন। না দিলে ইউটিউব ভিডিওর অটো থাম্বনেল ব্যবহার হবে।
                  </span>
                </div>

                {/* Video Live Preview */}
                {homepageVideoUrl && (
                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                      <Eye className="w-3.5 h-3.5 text-[#c2410c]" strokeWidth={1.5} />
                      <span>লাইভ প্রিভিউ:</span>
                    </label>
                    <div className="max-w-xl aspect-video rounded-xl overflow-hidden border border-zinc-200 dark:border-zinc-800 bg-zinc-950">
                      <iframe
                        src={getEmbedUrl(homepageVideoUrl)}
                        title="Homepage Video Preview"
                        className="w-full h-full border-0"
                        allowFullScreen
                      />
                    </div>
                  </div>
                )}

                <div className="pt-1">
                  <GlassButton
                    type="submit"
                    disabled={savingHomepageVideo}
                    className="h-9 px-5 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-semibold transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-50"
                   material="tinted" tint={0.5}>
                    {savingHomepageVideo ? <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} /> : <Save className="w-4 h-4" strokeWidth={1.5} />}
                    <span>{savingHomepageVideo ? 'সংরক্ষণ হচ্ছে...' : 'হোম পেজ ভিডিও সেভ করুন'}</span>
                  </GlassButton>
                </div>
              </form>
            </div>
          )}

          {/* TAB 2: LEARNING VIDEOS */}
          {activeTab === 'learning' && (
            <div className="space-y-5">
              {/* Add New Video Form */}
              <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 sm:p-6 space-y-4">
                <div className="space-y-1 border-b border-zinc-200 dark:border-zinc-800 pb-3">
                  <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                    <Plus className="w-4 h-4 text-[#104b98] dark:text-blue-400" strokeWidth={1.5} />
                    <span>নতুন লার্নিং ভিডিও যোগ করুন</span>
                  </h2>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    রিসেলাররা লগইন করার পর ড্যাশবোর্ডের "লার্নিং" পেজে এই ভিডিওগুলো দেখে কাজ শিখতে পারবে।
                  </p>
                </div>

                <form onSubmit={handleAddLearningVideo} className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
                  <div className="md:col-span-5">
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                      ভিডিওর শিরোনাম:
                    </label>
                    <input
                      type="text"
                      placeholder="যেমন: কিভাবে ফেসবুক পেজে প্রোডাক্ট মার্কেটিং করবেন"
                      value={newLearningTitle}
                      onChange={(e) => setNewLearningTitle(e.target.value)}
                      required
                      className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>

                  <div className="md:col-span-5">
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                      ইউটিউব ভিডিও লিংক:
                    </label>
                    <input
                      type="url"
                      placeholder="https://www.youtube.com/watch?v=..."
                      value={newLearningUrl}
                      onChange={(e) => setNewLearningUrl(e.target.value)}
                      required
                      className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs text-zinc-900 dark:text-zinc-100 font-mono focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>

                  <div className="md:col-span-2 flex items-end">
                    <GlassButton
                      type="submit"
                      disabled={addingLearningVideo}
                      className="w-full h-9 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                     material="tinted" tint={0.5}>
                      {addingLearningVideo ? <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} /> : <Plus className="w-4 h-4" strokeWidth={1.5} />}
                      <span>যোগ করুন</span>
                    </GlassButton>
                  </div>
                </form>
              </div>

              {/* Existing Videos List */}
              <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 sm:p-6 space-y-4">
                <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
                  বর্তমান লার্নিং ভিডিও সমূহ ({toBengaliNumber(learningVideos.length)} টি)
                </h3>

                {learningVideos.length === 0 ? (
                  <div className="p-8 text-center text-zinc-400 text-xs bg-zinc-50 dark:bg-zinc-900 rounded-xl border border-dashed border-zinc-200 dark:border-zinc-800">
                    এখনো কোনো লার্নিং ভিডিও যোগ করা হয়নি।
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {learningVideos.map((vid) => (
                      <div key={vid.id} className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden flex flex-col justify-between">
                        <div className="aspect-video w-full bg-zinc-950">
                          <iframe
                            src={getEmbedUrl(vid.youtube_url || vid.video_url || '')}
                            title={vid.title}
                            className="w-full h-full border-0"
                            allowFullScreen
                          />
                        </div>
                        <div className="p-3.5 flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h4 className="font-semibold text-xs text-zinc-900 dark:text-zinc-100 line-clamp-2">{vid.title}</h4>
                            <span className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-1 inline-block tabular-nums">
                              {new Date(vid.created_at).toLocaleDateString('bn-BD')}
                            </span>
                          </div>
                          <GlassButton
                            type="button"
                            onClick={() => setDeleteVideoTarget(vid)}
                            className="h-7 w-7 flex items-center justify-center text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-[8px] transition-colors cursor-pointer shrink-0"
                            title="মুছে ফেলুন"
                           size="sm" tint={0.5}>
                            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                          </GlassButton>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: COURSE SETTINGS & REQUESTS */}
          {activeTab === 'courses' && (
            <div className="space-y-5">
              {/* Course Fee & Links */}
              <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
                <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                  <GraduationCap className="w-4 h-4 text-[#c2410c]" strokeWidth={1.5} />
                  <span>প্রিমিয়াম কোর্স ও ড্রপশিপিং মাস্টারক্লাস সেটিংস</span>
                </h2>

                <form onSubmit={handleSaveCourseSettings} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                      কোর্স ফি (টাকায়):
                    </label>
                    <input
                      type="number"
                      value={courseSettings.premium_price}
                      onChange={(e) => setCourseSettings({ ...courseSettings, premium_price: Number(e.target.value) })}
                      className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs text-zinc-900 dark:text-zinc-100 font-mono tabular-nums focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                      প্রিমিয়াম কোর্স ভিডিও / প্লেলিস্ট URL:
                    </label>
                    <input
                      type="url"
                      placeholder="https://www.youtube.com/playlist?list=..."
                      value={courseSettings.youtube_url}
                      onChange={(e) => setCourseSettings({ ...courseSettings, youtube_url: e.target.value })}
                      className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs text-zinc-900 dark:text-zinc-100 font-mono focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                      প্রিমিয়াম সাপোর্ট গ্রুপ লিংক (Telegram/Facebook):
                    </label>
                    <input
                      type="url"
                      placeholder="https://t.me/bexobd_premium"
                      value={courseSettings.premium_group_url}
                      onChange={(e) => setCourseSettings({ ...courseSettings, premium_group_url: e.target.value })}
                      className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs text-zinc-900 dark:text-zinc-100 font-mono focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>

                  <div className="sm:col-span-2 pt-1">
                    <GlassButton
                      type="submit"
                      disabled={savingCourseSettings}
                      className="h-9 px-5 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                     material="tinted" tint={0.5}>
                      {savingCourseSettings ? <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} /> : <Save className="w-4 h-4" strokeWidth={1.5} />}
                      <span>কোর্স সেটিংস সেভ করুন</span>
                    </GlassButton>
                  </div>
                </form>
              </div>

              {/* Student Requests */}
              <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
                    কোর্স এনরোলমেন্ট রিকোয়েস্ট ({toBengaliNumber(filteredCourseRequests.length)} টি)
                  </h3>
                  <div className="flex gap-2">
                    <select
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value as any)}
                      className="h-8 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs font-semibold text-zinc-700 dark:text-zinc-300 focus:outline-none focus:border-[#c2410c]"
                    >
                      <option value="All">সকল স্ট্যাটাস</option>
                      <option value="pending">পেন্ডিং</option>
                      <option value="approved">অনুমোদিত</option>
                      <option value="rejected">বাতিল</option>
                    </select>
                  </div>
                </div>

                {filteredCourseRequests.length === 0 ? (
                  <div className="p-10 text-center text-zinc-500 dark:text-zinc-400 text-xs bg-zinc-50/50 dark:bg-zinc-900/40">
                    কোনো এনরোলমেন্ট রিকোয়েস্ট পাওয়া যায়নি।
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="bg-zinc-50 dark:bg-zinc-900 text-zinc-500 dark:text-zinc-400 text-[11px] font-semibold border-b border-zinc-200 dark:border-zinc-800">
                          <th className="py-2.5 px-4">মেথড</th>
                          <th className="py-2.5 px-4">প্রেরক নম্বর</th>
                          <th className="py-2.5 px-4">ট্রানজেকশন ID</th>
                          <th className="py-2.5 px-4">পরিমাণ</th>
                          <th className="py-2.5 px-4">স্ট্যাটাস</th>
                          <th className="py-2.5 px-4 text-right">অ্যাকশন</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                        {filteredCourseRequests.map((req) => (
                          <tr key={req.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/60 transition-colors">
                            <td className="py-3 px-4 font-semibold text-zinc-900 dark:text-zinc-100">{req.payment_method}</td>
                            <td className="py-3 px-4 font-mono tabular-nums text-zinc-700 dark:text-zinc-300">{req.sender_number}</td>
                            <td className="py-3 px-4 font-mono text-[#104b98] dark:text-blue-400 font-semibold">{req.trx_id || req.transaction_id || '—'}</td>
                            <td className="py-3 px-4 font-mono font-bold tabular-nums text-zinc-900 dark:text-zinc-100">৳{toBengaliNumber(req.amount)}</td>
                            <td className="py-3 px-4">
                              <span className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold ${
                                req.status === 'approved'
                                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/60'
                                  : req.status === 'rejected'
                                  ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 border-rose-200 dark:border-rose-900/60'
                                  : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-900/60'
                              }`}>
                                {req.status === 'approved' ? 'অনুমোদিত' : req.status === 'rejected' ? 'বাতিল' : 'পেন্ডিং'}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-right">
                              {req.status === 'pending' && (
                                <div className="inline-flex gap-1.5">
                                  <GlassButton
                                    onClick={() => handleUpdateCourseRequest(req.id, 'approved')}
                                    className="h-7 px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-[8px] text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                                   size="sm" material="tinted" tint={0.5}>
                                    অনুমোদন
                                  </GlassButton>
                                  <GlassButton
                                    onClick={() => handleUpdateCourseRequest(req.id, 'rejected')}
                                    className="h-7 px-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-[8px] text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                                   size="sm" material="tinted" tint={0.5}>
                                    বাতিল
                                  </GlassButton>
                                </div>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: REDIRECT TO UNIFIED SOCIAL & HELPLINE SETTINGS */}
          {activeTab === 'social' && (
            <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
              <div className="space-y-1.5">
                <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                  <Share2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" strokeWidth={1.5} />
                  <span>সোশ্যাল মিডিয়া ও হেল্পলাইন সেটিংস</span>
                </h2>
                <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed max-w-2xl">
                  ওয়েবসাইটের সকল ফোন নম্বর, হোয়াটসঅ্যাপ, ইমেইল, অফিসের সময়সূচী এবং ফেসবুক/ইউটিউব/টেলিগ্রাম লিংক এখন একক নির্দিষ্ট পেজ <strong>সোশ্যাল ও হেল্পলাইন সেটিংস</strong> থেকে নিয়ন্ত্রিত হয়।
                </p>
              </div>
              <div className="pt-1">
                <Link
                  to="/admin/social-settings"
                  className="inline-flex items-center gap-2 h-9 px-4 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  <span>সোশ্যাল ও হেল্পলাইন সেটিংস খুলুন</span>
                  <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.5} />
                </Link>
              </div>
            </div>
          )}
        </>
      )}

      {/* In-App Delete Video Confirmation Modal */}
      {deleteVideoTarget && (
        <div className="fixed inset-0 bg-zinc-950/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl max-w-sm w-full overflow-hidden shadow-sm">
            <div className="px-5 py-4 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-[8px] bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4" strokeWidth={1.5} />
              </div>
              <div className="min-w-0">
                <h3 className="font-bold text-sm text-zinc-900 dark:text-zinc-100">ভিডিও মুছে ফেলুন</h3>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 line-clamp-1">{deleteVideoTarget.title}</p>
              </div>
            </div>
            <div className="p-5">
              <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                আপনি কি নিশ্চিত যে এই লার্নিং ভিডিওটি স্থায়ীভাবে মুছে ফেলতে চান?
              </p>
            </div>
            <div className="px-5 py-3 bg-zinc-50 dark:bg-zinc-900 border-t border-zinc-200 dark:border-zinc-800 flex gap-2 justify-end">
              <GlassButton
                type="button"
                onClick={() => setDeleteVideoTarget(null)}
                className="h-9 px-4 bg-white dark:bg-zinc-950 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-semibold cursor-pointer"
               material="tinted" tint={0.5}>
                বাতিল
              </GlassButton>
              <GlassButton
                type="button"
                onClick={handleConfirmDeleteLearningVideo}
                disabled={deletingVideo}
                className="h-9 px-4 bg-rose-600 hover:bg-rose-700 text-white rounded-[10px] text-xs font-semibold cursor-pointer disabled:opacity-50"
               material="tinted" tint={0.5}>
                {deletingVideo ? 'মুছে ফেলা হচ্ছে...' : 'নিশ্চিত মুছুন'}
              </GlassButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
