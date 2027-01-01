import { useState, useEffect } from 'react';
import { Megaphone, Pause, Play } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getSiteAnnouncement,
  getCachedAnnouncement,
} from '../../lib/siteAnnouncementService';
import { QUERY_KEYS } from '../../lib/queryClient';
import { GlassButton } from '@/components/liquid-glass';

export default function AnnouncementTicker() {
  const queryClient = useQueryClient();
  const { data: config = getCachedAnnouncement() } = useQuery({
    queryKey: QUERY_KEYS.siteAnnouncement,
    queryFn: () => getSiteAnnouncement(false),
    placeholderData: () => getCachedAnnouncement(),
  });
  const [isPaused, setIsPaused] = useState(false);

  useEffect(() => {
    const handleUpdate = () => {
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.siteAnnouncement });
    };

    window.addEventListener('bexo_announcement_updated', handleUpdate);
    return () => {
      window.removeEventListener('bexo_announcement_updated', handleUpdate);
    };
  }, [queryClient]);

  if (!config.is_active || !config.text.trim()) {
    return null;
  }

  const durationSeconds = config.speed_seconds || 38;

  return (
    <div className="sticky top-0 z-20 mx-3.5 sm:mx-4 mt-1.5 mb-1 select-none">
      <div className="relative bg-zinc-900 dark:bg-zinc-900 text-white rounded-xl border border-zinc-800 overflow-hidden flex items-center px-2.5 sm:px-3 py-2 transition-colors">
        {/* Left Side Announcement Label */}
        <div className="flex items-center gap-1.5 bg-zinc-800 px-2.5 py-1 rounded-[8px] text-xs font-semibold shrink-0 border border-zinc-700 mr-2 sm:mr-3 z-10">
          <span className="inline-flex rounded-full h-1.5 w-1.5 bg-[#c2410c]" />
          <Megaphone className="w-3.5 h-3.5 text-orange-400 shrink-0" strokeWidth={1.5} />
          <span className="text-zinc-100 text-[11px] sm:text-xs font-semibold">
            {config.badge_text || 'ঘোষণা'}
          </span>
        </div>

        {/* Marquee Ticker Container */}
        <div 
          className="overflow-hidden relative flex-1 whitespace-nowrap cursor-pointer py-0.5"
          onClick={() => setIsPaused(!isPaused)}
          title="ক্লিক করে বা মাউস রেখে টেক্সট থামাতে পারেন"
        >
          <div 
            className="animate-marquee-seamless hover:[animation-play-state:paused]"
            style={{ 
              animationDuration: `${durationSeconds}s`,
              animationPlayState: isPaused ? 'paused' : undefined 
            }}
          >
            <div className="flex items-center text-xs sm:text-sm font-medium text-zinc-100">
              <span>{config.text}</span>
              <span className="mx-6 text-zinc-400 font-semibold text-xs">
                · BexoBD
              </span>
            </div>

            <div className="flex items-center text-xs sm:text-sm font-medium text-zinc-100">
              <span>{config.text}</span>
              <span className="mx-6 text-zinc-400 font-semibold text-xs">
                · BexoBD
              </span>
            </div>
          </div>
        </div>

        {/* Right Pause/Play Control Button */}
        <GlassButton
          type="button"
          onClick={() => setIsPaused(!isPaused)}
          className="ml-2 p-1 rounded-[8px] bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white transition-colors shrink-0 z-10 hidden sm:flex items-center gap-1 text-[10px] font-semibold px-2 border border-zinc-700 cursor-pointer"
          title={isPaused ? 'লেখা চালু করুন' : 'লেখা সাময়িক থামান'}
         material="tinted" tint={0.5}>
          {isPaused ? (
            <>
              <Play className="w-3 h-3" strokeWidth={1.5} />
              <span>প্লে</span>
            </>
          ) : (
            <>
              <Pause className="w-3 h-3" strokeWidth={1.5} />
              <span>পজ</span>
            </>
          )}
        </GlassButton>
      </div>
    </div>
  );
}
