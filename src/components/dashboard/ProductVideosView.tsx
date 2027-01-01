import { useState, useEffect } from 'react';
import { 
  CheckCircle2, 
  Clock, 
  ExternalLink,
  Gem,
  Info
} from 'lucide-react';
import { 
  getVideoSettings, 
  getUserPremiumStatus, 
  VideoSettings, 
  PremiumVideoRequest 
} from '../../lib/videoPaymentService';
import { useAuth } from '../../contexts/AuthContext';
import PremiumVideoPaymentModal from './PremiumVideoPaymentModal';
import { safeOpenExternal } from '../../lib/urlSafety';
import { GlassButton } from '@/components/liquid-glass';

export default function ProductVideosView() {
  const { user, profile } = useAuth();
  const [settings, setSettings] = useState<VideoSettings>({
    youtube_url: 'https://www.youtube.com',
    premium_group_url: '',
    telegram_support_url: '',
    whatsapp_url: '',
    premium_price: 500
  });
  
  const [isApproved, setIsApproved] = useState(false);
  const [pendingRequest, setPendingRequest] = useState<PremiumVideoRequest | null>(null);
  const [rejectedRequest, setRejectedRequest] = useState<PremiumVideoRequest | null>(null);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadData = async () => {
    try {
      setIsLoading(true);
      const fetchedSettings = await getVideoSettings();
      setSettings(fetchedSettings);

      const identifier = profile?.mobile_number || user?.id || '';
      const activeUid = user?.id || profile?.id || '';
      if (!identifier && !activeUid) return;

      const status = await getUserPremiumStatus(identifier, activeUid);
      setIsApproved(status.isApproved);
      setPendingRequest(status.pendingRequest || null);
      setRejectedRequest(status.rejectedRequest || null);
    } catch (e) {
      console.error(e);
      // Securely fail closed on error
      setIsApproved(false);
      setPendingRequest(null);
      setRejectedRequest(null);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();

    // Listen to real-time updates from admin or other tabs
    const handleUpdate = () => {
      loadData();
    };

    window.addEventListener('bexo_video_payment_updated', handleUpdate);

    return () => {
      window.removeEventListener('bexo_video_payment_updated', handleUpdate);
    };
  }, [user, profile]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 4000);
  };

  // Open YouTube Link
  const handleOpenYoutube = () => {
    safeOpenExternal(settings.youtube_url, 'https://www.youtube.com');
  };

  // Handle Premium Video Action
  const handlePremiumAction = () => {
    if (isApproved) {
      const groupUrl = settings.premium_group_url?.trim();
      if (groupUrl && safeOpenExternal(groupUrl)) {
        return;
      }
      showToast('অ্যাডমিন এখনও প্রিমিয়াম গ্রুপের লিংক সেট করেননি। অতি দ্রুত যুক্ত করা হবে।');
    } else if (pendingRequest) {
      showToast('আপনার পেমেন্ট রিকোয়েস্টটি বর্তমানে এডমিন পর্যালোচনায় রয়েছে। অনুমোদন পাওয়ার সাথে সাথেই গ্রুপের লিংক পেয়ে যাবেন।');
    } else {
      setIsPaymentModalOpen(true);
    }
  };

  const handlePaymentSuccess = () => {
    setIsPaymentModalOpen(false);
    showToast('ধন্যবাদ। আপনার পেমেন্ট রিকোয়েস্টটি জমা হয়েছে। এডমিন ভেরিফাই করে দ্রুত লিংক আনলক করে দেবেন।');
    loadData();
  };

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 sm:py-12 space-y-10">
      {/* Toast Notification */}
      {toastMsg && (
        <div className="fixed bottom-20 lg:bottom-6 right-4 sm:right-6 z-50 bg-zinc-900 text-white px-5 py-3.5 rounded-xl shadow-lg flex items-center gap-2.5 text-xs sm:text-sm font-semibold border border-zinc-700 max-w-md">
          <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" strokeWidth={1.5} />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Main Page Title Header */}
      <div className="text-center space-y-2">
        <h1 className="text-2xl sm:text-3xl font-bold text-zinc-900 dark:text-zinc-100 tracking-tight">
          প্রোডাক্ট ভিডিও
        </h1>
        <p className="text-sm sm:text-base text-zinc-500 dark:text-zinc-400 font-medium">
          প্রোডাক্টের ভিডিও দেখুন এবং মার্কেটিং-এর জন্য ব্যবহার করুন
        </p>
      </div>

      {/* Two Column Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 lg:gap-8 items-stretch pt-2">
        
        {/* Card 1: অফিসিয়াল ইউটিউব */}
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-8 sm:p-10 flex flex-col items-center text-center">
          {/* YouTube Icon Container */}
          <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-900/40 flex items-center justify-center mb-6">
            {/* Authentic YouTube Play */}
            <div className="w-14 h-10 bg-[#ff0000] rounded-xl flex items-center justify-center">
              <div className="w-0 h-0 border-y-[7px] border-y-transparent border-l-[12px] border-l-white ml-0.5" />
            </div>
          </div>

          <h2 className="text-xl sm:text-2xl font-bold text-zinc-900 dark:text-zinc-100 mb-3">
            অফিসিয়াল ইউটিউব
          </h2>

          <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 leading-relaxed max-w-xs mb-8 flex-1">
            আমাদের ইউটিউব চ্যানেলে সকল প্রোডাক্টের ভিডিও টিউটোরিয়াল এবং রিভিউ পেয়ে যাবেন।
          </p>

          <GlassButton
            onClick={handleOpenYoutube}
            className="w-full sm:w-auto min-w-[170px] px-7 py-2.5 bg-[#e51b23] hover:bg-[#c8161d] text-white rounded-[10px] font-semibold text-sm sm:text-base transition-colors cursor-pointer flex items-center justify-center gap-2"
           material="tinted" tint={0.5}>
            <span>ভিডিও দেখুন</span>
            <ExternalLink className="w-4 h-4" strokeWidth={1.5} />
          </GlassButton>
        </div>

        {/* Card 2: প্রিমিয়াম ভিডিও */}
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-8 sm:p-10 flex flex-col items-center text-center relative">
          
          {/* Status Indicators */}
          {isApproved && (
            <div className="absolute top-4 right-4 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 text-xs font-semibold">
              <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>ভিআইপি সক্রিয়</span>
            </div>
          )}

          {pendingRequest && (
            <div className="absolute top-4 right-4 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60 text-xs font-semibold">
              <Clock className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>যাচাই চলছে</span>
            </div>
          )}

          {/* Gem Icon Container */}
          <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-orange-50 dark:bg-orange-950/30 border border-orange-200/70 dark:border-orange-900/40 flex items-center justify-center mb-6">
            <Gem className="w-10 h-10 sm:w-12 sm:h-12 text-[#c2410c]" strokeWidth={1.5} />
          </div>

          <h2 className="text-xl sm:text-2xl font-bold text-zinc-900 dark:text-zinc-100 mb-3">
            প্রিমিয়াম ভিডিও
          </h2>

          <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 leading-relaxed max-w-xs mb-8 flex-1">
            {isApproved 
              ? 'আপনার প্রিমিয়াম মেম্বারশিপ সক্রিয় রয়েছে। নিচের বাটনে চাপ দিয়ে সরাসরি এক্সক্লুসিভ ভিডিও গ্রুপে যুক্ত হোন।'
              : pendingRequest
              ? 'আপনার পেমেন্ট তথ্যটি এডমিনের পর্যালোচনায় আছে। এডমিন এক্সেপ্ট করলেই গ্রুপের লিংক পেয়ে যাবেন।'
              : 'রিসেলারদের জন্য বিশেষ প্রিমিয়াম ভিডিও কালেকশন। মার্কেটিং-এর জন্য কালেক্ট করুন।'}
          </p>

          {/* Conditional Button based on Approval / Pending status */}
          {isApproved ? (
            <GlassButton
              onClick={handlePremiumAction}
              className="w-full sm:w-auto min-w-[170px] px-7 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-[10px] font-semibold text-sm sm:text-base transition-colors cursor-pointer flex items-center justify-center gap-2"
             material="tinted" tint={0.5}>
              <Gem className="w-4 h-4" strokeWidth={1.5} />
              <span>গ্রুপে যুক্ত হোন</span>
              <ExternalLink className="w-4 h-4" strokeWidth={1.5} />
            </GlassButton>
          ) : pendingRequest ? (
            <div className="space-y-2 w-full sm:w-auto">
              <GlassButton
                onClick={() => showToast('আপনার পেমেন্ট রিকোয়েস্টটি এডমিন ভেরিফাই করছেন। অনুগ্রহ করে একটু অপেক্ষা করুন।')}
                className="w-full sm:w-auto min-w-[170px] px-7 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-[10px] font-semibold text-sm sm:text-base transition-colors cursor-pointer flex items-center justify-center gap-2"
               material="tinted" tint={0.5}>
                <Clock className="w-4 h-4" strokeWidth={1.5} />
                <span>পেমেন্ট পেন্ডিং রয়েছে</span>
              </GlassButton>
              <p className="text-[11px] text-amber-700 dark:text-amber-400 tabular-nums">
                TrxID: <span className="font-mono font-bold">{pendingRequest.trx_id}</span>
              </p>
            </div>
          ) : (
            <div className="space-y-2 w-full sm:w-auto">
              <GlassButton
                onClick={handlePremiumAction}
                className="w-full sm:w-auto min-w-[170px] px-7 py-2.5 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] font-semibold text-sm sm:text-base transition-colors cursor-pointer flex items-center justify-center gap-2"
               material="tinted" tint={0.5}>
                <span>কালেক্ট করুন</span>
              </GlassButton>
              {rejectedRequest && (
                <p className="text-[11px] text-rose-600 dark:text-rose-400">
                  পূর্ববর্তী রিকোয়েস্টটি বাতিল হয়েছিল। নতুন করে সঠিক তথ্যে আবেদন করুন।
                </p>
              )}
            </div>
          )}
        </div>

      </div>

      {/* Bottom Styled Notice Banner */}
      <div className="bg-amber-50 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900/40 rounded-2xl p-5 flex items-center gap-3.5">
        <div className="w-8 h-8 rounded-[10px] bg-[#c2410c] text-white flex items-center justify-center shrink-0">
          <Info className="w-4 h-4 text-white" strokeWidth={1.5} />
        </div>
        <p className="text-xs sm:text-sm font-semibold text-zinc-800 dark:text-zinc-200 leading-relaxed">
          এই ভিডিওগুলো আপনাদের সোশ্যাল মিডিয়া একাউন্টে সরাসরি আপলোড করতে পারবেন — কোনো ধরনের কপিরাইট ছাড়াই।
        </p>
      </div>

      {/* Payment Modal */}
      <PremiumVideoPaymentModal
        isOpen={isPaymentModalOpen}
        onClose={() => setIsPaymentModalOpen(false)}
        onSuccess={handlePaymentSuccess}
      />
    </div>
  );
}
