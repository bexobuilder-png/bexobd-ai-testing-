import React, { useState, useEffect } from 'react';
import { PlayCircle, Plus, Trash2, Loader2, AlertCircle, CheckCircle2, Video } from 'lucide-react';
import { getLearningVideos, addLearningVideo, deleteLearningVideo, LearningVideo } from '../../lib/learningVideoService';
import { GlassButton } from '@/components/liquid-glass';

// Helper to extract embed url from standard youtube url or shorts
const getEmbedUrl = (url: string) => {
  if (!url) return '';
  try {
    const trimmed = url.trim();
    if (trimmed.includes('/embed/')) return trimmed;
    const shortsMatch = trimmed.match(/youtube\.com\/shorts\/([a-zA-Z0-9_-]+)/);
    if (shortsMatch) return `https://www.youtube.com/embed/${shortsMatch[1]}`;
    const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/;
    const match = trimmed.match(regExp);
    const videoId = match && match[2].length === 11 ? match[2] : null;
    return videoId ? `https://www.youtube.com/embed/${videoId}` : trimmed;
  } catch {
    return url;
  }
};

export default function AdminLearningVideosPage() {
  const [videos, setVideos] = useState<LearningVideo[]>([]);
  const [loading, setLoading] = useState(true);
  
  const [newTitle, setNewTitle] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    loadVideos();
  }, []);

  const loadVideos = async () => {
    setLoading(true);
    try {
      const data = await getLearningVideos();
      setVideos(data);
    } catch (err: any) {
      showMsg('error', err.message);
    } finally {
      setLoading(false);
    }
  };

  const showMsg = (type: 'success' | 'error', text: string) => {
    setMessage({ type, text });
    setTimeout(() => setMessage(null), 4000);
  };

  const handleAddVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newUrl.trim()) return;
    
    setIsSubmitting(true);
    try {
      const embedUrl = getEmbedUrl(newUrl);
      const newVideo = await addLearningVideo(newTitle, embedUrl);
      setVideos([newVideo, ...videos]);
      setNewTitle('');
      setNewUrl('');
      showMsg('success', 'নতুন ভিডিও সফলভাবে যুক্ত করা হয়েছে!');
    } catch (err: any) {
      showMsg('error', err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTargetId) return;
    setDeleting(true);
    try {
      await deleteLearningVideo(deleteTargetId);
      setVideos(videos.filter(v => v.id !== deleteTargetId));
      setDeleteTargetId(null);
      showMsg('success', 'ভিডিওটি মুছে ফেলা হয়েছে।');
    } catch (err: any) {
      showMsg('error', err.message);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5 pb-16 text-xs max-w-5xl mx-auto">
      {message && (
        <div className={`p-3.5 rounded-[10px] flex items-center gap-2.5 text-xs font-semibold border ${
          message.type === 'success'
            ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/60'
            : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 border-rose-200 dark:border-rose-900/60'
        }`}>
          {message.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" strokeWidth={1.5} /> : <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />}
          <span>{message.text}</span>
        </div>
      )}

      {/* Add New Video Form */}
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 flex items-center gap-3">
          <div className="w-9 h-9 rounded-[8px] bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-900/60 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
            <Plus className="w-4 h-4" strokeWidth={1.5} />
          </div>
          <div>
            <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">নতুন লার্নিং ভিডিও যোগ করুন</h2>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">রিসেলারদের জন্য গাইডলাইন ভিডিও লিংক দিন</p>
          </div>
        </div>

        <form onSubmit={handleAddVideo} className="p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">ভিডিওর টাইটেল (Title)</label>
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="যেমন: কিভাবে অর্ডার কনফার্ম করবেন"
                className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-none focus:border-[#c2410c]"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">ইউটিউব লিংক (URL)</label>
              <input
                type="url"
                value={newUrl}
                onChange={(e) => setNewUrl(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=..."
                className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-none focus:border-[#c2410c]"
                required
              />
            </div>
          </div>
          <div className="flex justify-end pt-1">
            <GlassButton
              type="submit"
              disabled={isSubmitting || !newTitle.trim() || !newUrl.trim()}
              className="h-9 px-5 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
             material="tinted" tint={0.5}>
              {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} /> : <Plus className="w-4 h-4" strokeWidth={1.5} />}
              <span>যুক্ত করুন</span>
            </GlassButton>
          </div>
        </form>
      </div>

      {/* Videos List */}
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 flex items-center gap-3">
          <div className="w-9 h-9 rounded-[8px] bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <Video className="w-4 h-4" strokeWidth={1.5} />
          </div>
          <div>
            <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">সকল লার্নিং ভিডিও সমূহ</h2>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 tabular-nums">সর্বমোট {videos.length} টি ভিডিও</p>
          </div>
        </div>

        <div className="p-5">
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {Array.from({ length: 3 }).map((_, idx) => (
                <div key={`v-skel-${idx}`} className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 space-y-3">
                  <div className="aspect-video w-full bg-zinc-200 dark:bg-zinc-800 rounded-[10px]" />
                  <div className="h-4 w-3/4 bg-zinc-200 dark:bg-zinc-800 rounded" />
                  <div className="h-7 w-20 bg-zinc-200 dark:bg-zinc-800 rounded-[8px]" />
                </div>
              ))}
            </div>
          ) : videos.length === 0 ? (
            <div className="text-center py-12 text-zinc-500">
              <PlayCircle className="w-10 h-10 mx-auto mb-2.5 text-zinc-400" strokeWidth={1.5} />
              <p className="text-xs font-medium">কোনো ভিডিও পাওয়া যায়নি। নতুন ভিডিও যুক্ত করুন।</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {videos.map(video => (
                <div key={video.id} className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden group">
                  <div className="aspect-video w-full bg-zinc-100 dark:bg-zinc-950 relative">
                    <iframe
                      src={video.youtube_url}
                      className="w-full h-full border-0"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                    ></iframe>
                  </div>
                  <div className="p-4 flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 leading-snug">{video.title}</h3>
                      <p className="text-[11px] text-zinc-500 mt-1 tabular-nums">যুক্ত করা হয়েছে: {new Date(video.created_at).toLocaleDateString()}</p>
                    </div>
                    <GlassButton
                      onClick={() => setDeleteTargetId(video.id)}
                      className="p-1.5 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-300 dark:hover:border-rose-900/60 rounded-[8px] transition-colors cursor-pointer shrink-0"
                      title="মুছে ফেলুন"
                     material="tinted" tint={0.5}>
                      <Trash2 className="w-4 h-4" strokeWidth={1.5} />
                    </GlassButton>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {deleteTargetId && (
        <div className="fixed inset-0 bg-zinc-950/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl max-w-sm w-full shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800">
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">ভিডিও ডিলিট নিশ্চিত করুন</h3>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs text-zinc-600 dark:text-zinc-400">আপনি কি সত্যিই এই লার্নিং ভিডিওটি মুছে ফেলতে চান?</p>
              <div className="flex gap-2.5">
                <GlassButton
                  type="button"
                  onClick={() => setDeleteTargetId(null)}
                  disabled={deleting}
                  className="flex-1 h-9 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 rounded-[10px] text-xs font-semibold cursor-pointer transition-colors"
                 material="tinted" tint={0.5}>
                  বাতিল
                </GlassButton>
                <GlassButton
                  type="button"
                  onClick={handleDelete}
                  disabled={deleting}
                  className="flex-1 h-9 bg-rose-600 hover:bg-rose-700 text-white rounded-[10px] text-xs font-semibold cursor-pointer disabled:opacity-50 transition-colors"
                 material="tinted" tint={0.5}>
                  {deleting ? 'মুছছে...' : 'হ্যাঁ, মুছে ফেলুন'}
                </GlassButton>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
