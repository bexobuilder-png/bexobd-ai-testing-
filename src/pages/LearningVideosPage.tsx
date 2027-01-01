import React, { useEffect, useState } from 'react';
import { Video, PlayCircle, RefreshCw } from 'lucide-react';
import DashboardLayout from '../components/dashboard/DashboardLayout';
import { useRealtimeCache } from '../lib/realtimeCache';
import { VideoCardSkeleton } from '../components/ui/Skeleton';
import { LearningVideo } from '../lib/learningVideoService';
import {
  getCachedSiteSocialSettings,
  getSiteSocialSettings,
  type SiteSocialSettings,
} from '../lib/siteSettingsService';
import { GlassButton } from '@/components/liquid-glass';

export default function LearningVideosPage() {
  const { useSectionData } = useRealtimeCache();
  const { data, isLoading, isUpdating, error, refetch } = useSectionData<LearningVideo[]>('video');
  const [siteSettings, setSiteSettings] = useState<SiteSocialSettings>(() => getCachedSiteSocialSettings());
  const videos = data || [];

  useEffect(() => {
    let active = true;
    const loadSettings = () => {
      getSiteSocialSettings()
        .then((res) => {
          if (active && res) setSiteSettings(res);
        })
        .catch(() => {});
    };
    loadSettings();
    window.addEventListener('bexo_site_settings_updated', loadSettings);
    return () => {
      active = false;
      window.removeEventListener('bexo_site_settings_updated', loadSettings);
    };
  }, []);

  return (
    <DashboardLayout>
      <div className="max-w-6xl mx-auto space-y-6 sm:space-y-8 pb-10">
        
        {/* Header */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white dark:bg-[#111113] p-6 rounded-xl border border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 bg-orange-50 dark:bg-orange-950/40 border border-orange-200/80 dark:border-orange-900/50 rounded-[10px] flex items-center justify-center text-[#c2410c] dark:text-orange-400">
              <Video className="w-6 h-6" strokeWidth={1.5} />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold text-zinc-900 dark:text-white">লার্নিং ভিডিও ও টিউটোরিয়াল</h1>
              <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">রিসেলিং টিপস এবং আমাদের সার্ভিসের বিস্তারিত জানতে ভিডিওগুলো দেখুন</p>
            </div>
          </div>
          {siteSettings.learning_videos_enabled && (
            <div className="flex items-center gap-3">
              {isUpdating && (
                <span className="text-xs text-[#104b98] dark:text-sky-400 bg-blue-50 dark:bg-sky-950/60 border border-blue-200/70 dark:border-sky-800/60 px-3 py-1.5 rounded-md font-medium flex items-center gap-1.5">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                  Updating...
                </span>
              )}
              <GlassButton
                onClick={refetch}
                className="px-3.5 py-2 text-xs font-semibold bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 rounded-[10px] transition-colors text-zinc-700 dark:text-zinc-200 cursor-pointer flex items-center gap-1.5 border border-zinc-200 dark:border-zinc-700"
               material="tinted" tint={0.5}>
                <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>রিফ্রেশ</span>
              </GlassButton>
            </div>
          )}
        </div>

        {/* Content */}
        {!siteSettings.learning_videos_enabled ? (
          <div className="bg-white dark:bg-[#111113] rounded-xl p-12 text-center border border-zinc-200 dark:border-zinc-800">
            <PlayCircle className="w-16 h-16 text-zinc-300 dark:text-zinc-700 mx-auto mb-4" strokeWidth={1.5} />
            <h2 className="text-xl font-bold text-zinc-800 dark:text-zinc-200 mb-2">শীঘ্রই আসছে</h2>
            <p className="text-zinc-500 dark:text-zinc-400">লার্নিং ভিডিও ও টিউটোরিয়াল প্রকাশিত হলে এখানে দেখতে পাবেন। ফ্রি ড্রপশিপিং কোর্সের জন্য সেলস গাইডলাইন পেজ থেকে আবেদন করুন।</p>
          </div>
        ) : isLoading && videos.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            <VideoCardSkeleton count={6} />
          </div>
        ) : error && videos.length === 0 ? (
          <div className="bg-red-50 dark:bg-red-900/10 text-red-600 dark:text-red-400 p-6 rounded-xl text-center border border-red-200 dark:border-red-900/50">
            {error}
          </div>
        ) : videos.length === 0 ? (
          <div className="bg-white dark:bg-[#111113] rounded-xl p-12 text-center border border-zinc-200 dark:border-zinc-800">
            <PlayCircle className="w-16 h-16 text-zinc-300 dark:text-zinc-700 mx-auto mb-4" strokeWidth={1.5} />
            <h2 className="text-xl font-bold text-zinc-800 dark:text-zinc-200 mb-2">শীঘ্রই আসছে</h2>
            <p className="text-zinc-500 dark:text-zinc-400">নতুন টিউটোরিয়াল প্রকাশিত হলে এখানে দেখতে পাবেন।</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {videos.map(video => (
              <div key={video.id} className="bg-white dark:bg-[#111113] rounded-xl overflow-hidden border border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors group">
                <div className="aspect-video w-full bg-zinc-100 dark:bg-zinc-950 relative">
                  <iframe 
                    src={video.youtube_url} 
                    className="w-full h-full border-0 absolute inset-0"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" 
                    allowFullScreen
                  ></iframe>
                </div>
                <div className="p-5">
                  <h3 className="font-bold text-zinc-900 dark:text-white leading-snug line-clamp-2">{video.title}</h3>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
