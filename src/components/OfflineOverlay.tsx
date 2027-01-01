import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RefreshCw, WifiOff, ArrowLeft } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import RetroTvStatus from './RetroTvStatus';
import ThemeToggle from './ThemeToggle';
import { GlassButton } from '@/components/liquid-glass';

export default function OfflineOverlay() {
  const { isOnline, isChecking, checkConnection } = useOnlineStatus();
  const { i18n } = useTranslation();
  const [minimized, setMinimized] = useState(false);
  const [retryNotice, setRetryNotice] = useState<string | null>(null);

  const isBangla = i18n.language !== 'en';

  useEffect(() => {
    if (isOnline) {
      setMinimized(false);
      setRetryNotice(null);
    }
  }, [isOnline]);

  if (isOnline) {
    return null;
  }

  const handleRetry = async () => {
    setRetryNotice(null);
    const connected = await checkConnection();
    if (!connected) {
      setRetryNotice(
        isBangla
          ? 'এখনও ইন্টারনেট সংযোগ পাওয়া যায়নি। ওয়াই-ফাই বা মোবাইল ডেটা চালু করে আবার চেষ্টা করুন।'
          : 'Still offline. Please check your Wi-Fi or mobile data and try again.'
      );
    }
  };

  if (minimized) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed bottom-16 lg:bottom-4 left-4 right-4 sm:left-auto sm:right-4 sm:max-w-sm z-[95] flex items-center justify-between gap-3 rounded-xl bg-zinc-900 dark:bg-zinc-900 border border-zinc-700 px-4 py-2.5 text-xs text-white shadow-lg"
      >
        <div className="flex items-center gap-2 min-w-0">
          <WifiOff className="w-4 h-4 text-orange-400 shrink-0" strokeWidth={1.5} />
          <span className="truncate font-medium">
            {isBangla ? 'অফলাইন মোড চালু আছে' : 'Offline mode active'}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <GlassButton
            type="button"
            onClick={() => setMinimized(false)}
            className="min-h-[44px] px-3 py-1.5 rounded-[8px] bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400"
           size="lg" material="tinted" tint={0.5}>
            {isBangla ? 'বিস্তারিত' : 'Details'}
          </GlassButton>
        </div>
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="bexo-offline-heading"
      className="fixed inset-0 z-[100] overflow-y-auto bg-[#fafaf9] dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 flex flex-col transition-colors duration-200"
    >
      {/* Top Bar */}
      <header className="w-full border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <div className="flex items-center gap-2.5">
            <img
              src="/logo.png"
              width={36}
              height={36}
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = '/assets/aistudio/bexo_logo_exact.png';
              }}
              alt="BexoBD Dropshipping"
              className="w-9 h-9 rounded-[10px] object-contain bg-white dark:bg-zinc-800 p-1 border border-zinc-200 dark:border-zinc-700"
            />
            <span className="font-bold text-xl tracking-tighter uppercase whitespace-nowrap">
              <span className="text-[#e51b23]">Bexo</span>
              <span className="text-[#104b98] dark:text-sky-400">BD</span>
            </span>
          </div>

          <div className="flex items-center gap-3">
            <ThemeToggle variant="compact" />
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-grow flex flex-col items-center justify-center text-center px-4 py-10 sm:py-16">
        <div className="max-w-xl w-full flex flex-col items-center">
          <RetroTvStatus
            mode="offline"
            screenText="OFFLINE"
            backdropText="OFF"
            isBangla={isBangla}
          />

          <div className="mt-6 space-y-2.5 max-w-md">
            <h1
              id="bexo-offline-heading"
              className="text-2xl sm:text-3xl font-bold text-zinc-900 dark:text-white tracking-tight text-balance"
            >
              {isBangla ? 'ইন্টারনেট সংযোগ বিচ্ছিন্ন হয়েছে' : 'You Are Currently Offline'}
            </h1>
            <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-400 leading-relaxed">
              {isBangla
                ? 'আপনার ডিভাইসটি এখন ইন্টারনেটের সাথে সংযুক্ত নেই। সংযোগ ফিরে এলে পেজটি স্বয়ংক্রিয়ভাবে চালু হবে।'
                : 'Your device is not connected to the internet right now. Normal browsing will resume automatically once you are back online.'}
            </p>
          </div>

          {retryNotice && (
            <p className="mt-3 text-xs font-medium text-[#e51b23] dark:text-rose-400 max-w-md">
              {retryNotice}
            </p>
          )}

          <div className="mt-7 w-full max-w-md flex flex-col sm:flex-row gap-3">
            <GlassButton
              type="button"
              onClick={handleRetry}
              disabled={isChecking}
              className="flex-1 min-h-[44px] py-2.5 px-5 bg-[#c2410c] hover:bg-[#9a3412] text-white font-bold text-sm rounded-[10px] flex items-center justify-center gap-2 disabled:opacity-60 transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] focus-visible:ring-offset-2"
             size="lg" material="tinted" tint={0.5}>
              <RefreshCw className={`w-4 h-4 shrink-0 ${isChecking ? 'animate-spin' : ''}`} strokeWidth={1.5} />
              <span>
                {isChecking
                  ? isBangla
                    ? 'সংযোগ যাচাই হচ্ছে...'
                    : 'Checking...'
                  : isBangla
                  ? 'আবার চেষ্টা করুন'
                  : 'Retry Connection'}
              </span>
            </GlassButton>

            <GlassButton
              type="button"
              onClick={() => setMinimized(true)}
              className="flex-1 min-h-[44px] py-2.5 px-5 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 font-bold text-sm rounded-[10px] flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#104b98]"
             size="lg" material="tinted" tint={0.5}>
              <ArrowLeft className="w-4 h-4 shrink-0" strokeWidth={1.5} />
              <span>{isBangla ? 'ক্যাশড পেজ দেখুন' : 'View Cached Page'}</span>
            </GlassButton>
          </div>
        </div>
      </main>
    </div>
  );
}
