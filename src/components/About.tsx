import { useState, useEffect } from 'react';
import { Play } from 'lucide-react';
import { getBatchedVideoSettingRow } from '../lib/videoSettingsBatchService';
import { getCategoryMediaUrl } from '../lib/imageOptimizer';
import { GlassButton } from '@/components/liquid-glass';

function getYoutubeVideoId(url: string): string {
  if (!url) return '';
  try {
    const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/;
    const match = url.match(regExp);
    return (match && match[2].length === 11) ? match[2] : '';
  } catch (e) {
    return '';
  }
}

function getYoutubeEmbedUrl(url: string): string {
  if (!url) return '';
  const videoId = getYoutubeVideoId(url);
  if (videoId) {
    return `https://www.youtube.com/embed/${videoId}?autoplay=1&rel=0&modestbranding=1&iv_load_policy=3`;
  }
  if (url.includes('/embed/')) {
    const sep = url.includes('?') ? '&' : '?';
    return url.includes('autoplay') ? `${url}&rel=0&modestbranding=1&iv_load_policy=3` : `${url}${sep}autoplay=1&rel=0&modestbranding=1&iv_load_policy=3`;
  }
  return url;
}

let cachedAboutVideo: { videoUrl: string; thumbnailUrl: string } | null = null;

export default function About({ headingLevel = 'h2' }: { headingLevel?: 'h1' | 'h2' }) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [videoUrl, setVideoUrl] = useState<string>(() => cachedAboutVideo?.videoUrl || '');
  const [customThumbnailUrl, setCustomThumbnailUrl] = useState<string>(() => cachedAboutVideo?.thumbnailUrl || '');

  useEffect(() => {
    if (cachedAboutVideo) return;

    const fetchVideoUrl = async () => {
      try {
        const hpRow = await getBatchedVideoSettingRow('homepage_about_video');

        const resolvedVideoUrl = hpRow?.youtube_url || '';
        const resolvedThumbnail = hpRow?.premium_group_url || '';

        setVideoUrl(resolvedVideoUrl);
        setCustomThumbnailUrl(resolvedThumbnail);
        cachedAboutVideo = { videoUrl: resolvedVideoUrl, thumbnailUrl: resolvedThumbnail };
      } catch (err) {
        console.warn('Note fetching about video:', err);
      }
    };

    fetchVideoUrl();
  }, []);

  const embedUrl = getYoutubeEmbedUrl(videoUrl);
  const videoId = getYoutubeVideoId(videoUrl);
  const defaultYoutubeThumb = videoId ? `https://img.youtube.com/vi/${videoId}/hqdefault.jpg` : '';
  const safeCustomThumb = customThumbnailUrl.trim() ? getCategoryMediaUrl(customThumbnailUrl.trim(), 960) : '';
  const hasCustomThumb = Boolean(safeCustomThumb || defaultYoutubeThumb);
  const thumbnailUrl = safeCustomThumb || defaultYoutubeThumb || '/assets/aistudio/bexo_shop_kiosk_hd.webp';
  const HeadingTag = headingLevel;

  return (
    <section id="about" className="py-12 lg:py-18 bg-white dark:bg-[#09090b] border-b border-zinc-200 dark:border-zinc-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-center">
          {/* Left Card: Text info */}
          <div className="lg:col-span-6 bg-[#fafaf9] dark:bg-zinc-900 rounded-2xl p-6 sm:p-9 border border-zinc-200 dark:border-zinc-800 flex flex-col justify-center">
            <div className="mb-4">
              <HeadingTag className="text-2xl sm:text-3xl font-bold text-zinc-900 dark:text-white tracking-tight mb-2.5">
                আমাদের সম্পর্কে
              </HeadingTag>
              <div className="w-12 h-0.5 bg-[#c2410c]" />
            </div>
            
            <p className="text-zinc-600 dark:text-zinc-300 text-base leading-relaxed">
              বেক্সো বিডি (BexoBD) বাংলাদেশের অনলাইন রিসেলার ও উদ্যোক্তাদের জন্য একটি ড্রপশিপিং ও হোলসেল প্ল্যাটফর্ম। নিজস্ব গুদাম বা আগাম স্টক বিনিয়োগ ছাড়াই নির্ধারিত পাইকারি মূল্যে পণ্য নিয়ে সারাদেশে ক্যাশ অন ডেলিভারির মাধ্যমে ব্যবসা পরিচালনা করতে পারবেন। যাচাইকৃত পণ্য তালিকা, শপের নামে ইনভয়েসিং এবং প্রতিদিন নির্ধারিত সময়ে কল সেন্টার সাপোর্টের মাধ্যমে আমরা রিসেলারদের অর্ডার প্রসেস করে থাকি।
            </p>
          </div>

          {/* Right Card: Video thumbnail or inline player */}
          <div className="lg:col-span-6 bg-[#fafaf9] dark:bg-zinc-900 rounded-2xl overflow-hidden border border-zinc-200 dark:border-zinc-800 relative group flex items-center justify-center w-full aspect-video">
            {isPlaying && embedUrl ? (
              <iframe
                src={embedUrl}
                title="BexoBD Dropshipping Bangladesh Platform Overview Video"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className="w-full h-full border-0 absolute inset-0 z-10 rounded-2xl"
              />
            ) : (
              <>
                <picture className="w-full h-full">
                  {!hasCustomThumb && (
                    <source srcSet="/assets/aistudio/bexo_shop_kiosk_hd.webp" type="image/webp" />
                  )}
                  <img
                    src={thumbnailUrl}
                    alt="BexoBD ড্রপশিপিং ও হোলসেল রিসেলিং প্ল্যাটফর্ম"
                    width={640}
                    height={360}
                    loading="lazy"
                    decoding="async"
                    onError={(e) => {
                      (e.target as HTMLImageElement).src = '/assets/aistudio/bexo_shop_kiosk_hd.png';
                    }}
                    className="w-full h-full object-cover opacity-95 dark:opacity-85"
                  />
                </picture>
                {/* Play Button Overlay (only shown when a real video URL is configured) */}
                {embedUrl && (
                  <GlassButton
                    type="button"
                    onClick={() => setIsPlaying(true)}
                    className="absolute inset-0 bg-zinc-950/20 dark:bg-zinc-950/40 flex items-center justify-center cursor-pointer group-hover:bg-zinc-950/30 transition-colors z-20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                    aria-label="পরিচিতি ভিডিও দেখুন"
                   material="tinted" tint={0.5}>
                    <span className="w-14 h-14 sm:w-16 sm:h-16 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-2xl flex items-center justify-center shadow-lg transition-colors">
                      <Play className="w-7 h-7 sm:w-8 sm:h-8 fill-white translate-x-0.5" />
                    </span>
                  </GlassButton>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
