import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import DashboardLayout from '../components/dashboard/DashboardLayout';
import { 
  Wallet, 
  Copy, 
  Check, 
  AlertCircle, 
  Clock, 
  CheckCircle2, 
  XCircle, 
  ArrowRight, 
  Smartphone, 
  ShieldCheck, 
  RefreshCw,
  HelpCircle,
  Hash
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { 
  submitAddBalanceRequest, 
  getUserAddBalanceRequestsPage, 
  getProfileShortId, 
  AddBalanceRequest 
} from '../lib/addBalanceService';
import { 
  getPaymentMethods, 
  PaymentMethod,
  getGlobalPaymentSettings,
  GlobalPaymentSettings,
  DEFAULT_GLOBAL_PAYMENT_SETTINGS 
} from '../lib/videoPaymentService';
import { walletLedgerService, type WalletCursor } from '../lib/walletLedgerService';
import { 
  QrCode, 
  X 
} from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';

export default function AddBalancePage() {
  const { profile, user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const userId = profile?.id || user?.id || '';
  const profileId = getProfileShortId(userId);

  const [activeTab, setActiveTab] = useState<'form' | 'history'>(() =>
    searchParams.get('tab') === 'history' ? 'history' : 'form'
  );
  const [methods, setMethods] = useState<PaymentMethod[]>([]);
  const [selectedMethod, setSelectedMethod] = useState<string>('bKash');
  const [currentBalance, setCurrentBalance] = useState<number>(0);
  const [settings, setSettings] = useState<GlobalPaymentSettings>(DEFAULT_GLOBAL_PAYMENT_SETTINGS);
  const [qrModalUrl, setQrModalUrl] = useState<string | null>(null);

  // Form states
  const [amount, setAmount] = useState<string>('');
  const [senderNumber, setSenderNumber] = useState<string>('');
  const [trxId, setTrxId] = useState<string>('');
  const [reference, setReference] = useState<string>(profileId);

  // Status & Feedback
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [copiedText, setCopiedText] = useState<string | null>(null);

  // History state
  const [history, setHistory] = useState<AddBalanceRequest[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [loadingMoreHistory, setLoadingMoreHistory] = useState(false);
  const [hasMoreHistory, setHasMoreHistory] = useState(false);
  const [historyCursor, setHistoryCursor] = useState<WalletCursor | null>(null);

  const quickAmounts = [100, 200, 500, 1000, 2000, 5000];

  useEffect(() => {
    const tabFromUrl = searchParams.get('tab') === 'history' ? 'history' : 'form';
    setActiveTab(tabFromUrl);
  }, [searchParams]);

  const handleTabChange = (nextTab: 'form' | 'history', replace = false) => {
    setActiveTab(nextTab);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextTab === 'form') {
          next.delete('tab');
        } else {
          next.set('tab', 'history');
        }
        return next;
      },
      { replace }
    );
  };

  useEffect(() => {
    loadMethods();
    if (userId) {
      loadBalance();
      loadHistory();
      setReference(profileId);
    }
  }, [userId, profileId]);

  useEffect(() => {
    const handleSync = () => {
      loadMethods();
      if (userId) {
        loadBalance();
        loadHistory();
      }
    };
    window.addEventListener('bexo_wallet_updated', handleSync);
    window.addEventListener('bexo_add_balance_updated', handleSync);
    window.addEventListener('bexo_video_payment_updated', handleSync);
    window.addEventListener('bexo_orders_updated', handleSync);
    return () => {
      window.removeEventListener('bexo_wallet_updated', handleSync);
      window.removeEventListener('bexo_add_balance_updated', handleSync);
      window.removeEventListener('bexo_video_payment_updated', handleSync);
      window.removeEventListener('bexo_orders_updated', handleSync);
    };
  }, [userId]);

  const loadBalance = async () => {
    if (!userId) return;
    try {
      const bal = await walletLedgerService.getUserBalance(userId);
      setCurrentBalance(bal);
    } catch (e) {
      console.warn('Error fetching balance:', e);
    }
  };

  const loadMethods = async () => {
    try {
      const [remote, settingsData] = await Promise.all([
        getPaymentMethods(),
        getGlobalPaymentSettings().catch(() => DEFAULT_GLOBAL_PAYMENT_SETTINGS)
      ]);
      const active = (remote || []).filter(m => m.is_active);
      setMethods(active);
      setSettings(settingsData);
      if (active.length > 0) {
        setSelectedMethod(prev =>
          active.some(m => m.name.toLowerCase() === prev.toLowerCase()) ? prev : active[0].name
        );
      }
    } catch (e) {
      console.error('Error loading payment methods from server:', e);
    }
  };

  const loadHistory = async (forceRefresh = false) => {
    if (!userId) return;
    setLoadingHistory(true);
    try {
      const page = await getUserAddBalanceRequestsPage(userId, { limit: 50, forceRefresh });
      setHistory(page.requests);
      setHasMoreHistory(page.hasMore);
      setHistoryCursor(page.nextCursor);
    } catch (e) {
      console.warn('Error loading history:', e);
    } finally {
      setLoadingHistory(false);
    }
  };

  const handleLoadMoreHistory = async () => {
    if (!userId || loadingMoreHistory || !hasMoreHistory || !historyCursor) return;
    setLoadingMoreHistory(true);
    try {
      const page = await getUserAddBalanceRequestsPage(userId, {
        limit: 50,
        cursor: historyCursor,
      });
      setHistory((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        const merged = [...prev];
        for (const item of page.requests) {
          if (!seen.has(item.id)) {
            seen.add(item.id);
            merged.push(item);
          }
        }
        return merged;
      });
      setHasMoreHistory(page.hasMore);
      setHistoryCursor(page.nextCursor);
    } catch (e) {
      console.warn('Error loading more history:', e);
    } finally {
      setLoadingMoreHistory(false);
    }
  };

  const activeMethodObj = methods.find(m => m.name.toLowerCase() === selectedMethod.toLowerCase()) || methods[0];

  const handleCopy = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopiedText(label);
    setTimeout(() => setCopiedText(null), 2500);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const numAmount = Number(amount);
    if (!numAmount || numAmount < 10) {
      setFeedback({ type: 'error', message: 'সর্বনিম্ন ১০ টাকা এড করতে হবে।' });
      return;
    }

    if (!senderNumber.trim() || senderNumber.trim().length < 11) {
      setFeedback({ type: 'error', message: 'সঠিক প্রেরক মোবাইল নম্বর (কমপক্ষে ১১ ডিজিট) প্রদান করুন।' });
      return;
    }

    if (!trxId.trim() || trxId.trim().length < 4) {
      setFeedback({ type: 'error', message: 'বিকাশ বা নগদের সঠিক ট্রানজেকশন আইডি (TrxID) প্রদান করুন।' });
      return;
    }

    setSubmitting(true);
    try {
      await submitAddBalanceRequest({
        userId,
        userName: profile?.personal_name || profile?.business_name || 'Reseller',
        userEmail: profile?.email || user?.email || '',
        userPhone: senderNumber.trim(),
        userProfileId: profileId,
        paymentMethod: selectedMethod,
        paymentNumber: activeMethodObj?.number || '',
        senderNumber: senderNumber.trim(),
        trxId: trxId.trim(),
        reference: reference.trim() || profileId,
        amount: numAmount
      });

      setFeedback({
        type: 'success',
        message: 'আপনার ব্যালেন্স অ্যাড রিকোয়েস্ট সফলভাবে জমা হয়েছে! অ্যাডমিন ভেরিফাই করে কনফার্ম করলে তাৎক্ষণিক আপনার ব্যালেন্সে যোগ হবে।'
      });

      setAmount('');
      setTrxId('');
      await loadHistory();

      setTimeout(() => {
        handleTabChange('history', true);
      }, 1200);

    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'রিকোয়েস্ট জমা দিতে সমস্যা হয়েছে। আবার চেষ্টা করুন।'
      });
    } finally {
      setSubmitting(false);
    }
  };

  const pendingCount = history.filter(h => h.status === 'pending').length;

  return (
    <DashboardLayout>
      <div className="w-full space-y-6">
        
        {/* Top Banner Card */}
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 sm:p-7">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
            <div className="flex items-start sm:items-center gap-4">
              <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center shrink-0">
                <Wallet className="w-6 h-6 sm:w-7 sm:h-7 text-[#104b98] dark:text-sky-400" strokeWidth={1.5} />
              </div>
              <div className="space-y-1">
                <h1 className="text-xl sm:text-2xl md:text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
                  {settings.add_balance?.title || 'অ্যাড ব্যালেন্স (Add Balance)'}
                </h1>
                <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 max-w-xl leading-relaxed">
                  {settings.add_balance?.subtitle || 'বিকাশ বা নগদের মাধ্যমে খুব সহজেই ওয়ালেটে ব্যালেন্স যোগ করুন। এই ব্যালেন্স দিয়ে মোবাইল রিচার্জ, ওয়াইফাই বিল ও রিসেলিং সেবা নির্বিঘ্নে ব্যবহার করুন।'}
                </p>
              </div>
            </div>

            <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-5 py-4 text-left shrink-0 flex flex-col justify-center min-w-[230px] sm:min-w-[260px]">
              <span className="text-xs text-zinc-500 dark:text-zinc-400 font-semibold block">
                বর্তমান অ্যাকাউন্ট ব্যালেন্স
              </span>
              <span className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-[#c2410c] dark:text-orange-400 tracking-tight mt-1">
                ৳ {currentBalance.toFixed(2)}
              </span>
              <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
                <span>মেইন ড্যাশবোর্ড</span>
                <span aria-hidden="true">·</span>
                <span>বেক্সো পে ওয়ালেট</span>
              </div>
            </div>
          </div>
        </div>

        {/* Dynamic Admin Banner if present */}
        {settings.add_balance?.banner_image_url && (
          <div className="w-full max-h-48 rounded-xl overflow-hidden border border-zinc-200 dark:border-zinc-800">
            <img 
              src={settings.add_balance.banner_image_url} 
              alt="Add Balance Promo Banner" 
              className="w-full h-full object-cover" 
            />
          </div>
        )}

        {/* QR Code Modal */}
        {qrModalUrl && (
          <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
            <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-6 max-w-sm w-full text-center space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-zinc-200 dark:border-zinc-800">
                <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-50 flex items-center gap-2">
                  <QrCode className="w-4 h-4 text-[#c2410c]" strokeWidth={1.5} />
                  <span>পেমেন্ট QR কোড স্ক্যান করুন</span>
                </h3>
                <GlassButton onClick={() => setQrModalUrl(null)} className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 p-1 rounded-[8px] cursor-pointer" tint={0.5}>
                  <X className="w-5 h-5" strokeWidth={1.5} />
                </GlassButton>
              </div>
              <div className="bg-white p-4 rounded-xl border border-zinc-200 inline-block">
                <img src={qrModalUrl} alt="QR Code" className="w-56 h-56 object-contain mx-auto" />
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                বিকাশ বা নগদ অ্যাপের &quot;Scan QR&quot; অপশন দিয়ে স্ক্যান করে পেমেন্ট সম্পন্ন করুন।
              </p>
              <GlassButton
                onClick={() => setQrModalUrl(null)}
                className="w-full py-2.5 bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-white rounded-[10px] text-xs font-semibold transition-colors cursor-pointer"
               material="tinted" tint={0.5}>
                বন্ধ করুন
              </GlassButton>
            </div>
          </div>
        )}

        {/* Tab Switcher */}
        <div className="flex items-center gap-2 border-b border-zinc-200 dark:border-zinc-800 pb-3">
          <GlassButton
            onClick={() => handleTabChange('form')}
            className={`flex items-center gap-2 px-5 py-2.5 rounded-[10px] text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
              activeTab === 'form'
                ? 'bg-[#c2410c] text-white'
                : 'bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-900'
            }`}
           material="tinted" tint={0.5}>
            <Smartphone className="w-4 h-4" strokeWidth={1.5} />
            <span>টাকা যোগ করুন (Deposit)</span>
          </GlassButton>

          <GlassButton
            onClick={() => {
              handleTabChange('history');
              loadHistory();
            }}
            className={`flex items-center gap-2 px-5 py-2.5 rounded-[10px] text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
              activeTab === 'history'
                ? 'bg-[#c2410c] text-white'
                : 'bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-900'
            }`}
           material="tinted" tint={0.5}>
            <Clock className="w-4 h-4" strokeWidth={1.5} />
            <span>রিকোয়েস্ট হিস্ট্রি</span>
            {pendingCount > 0 && (
              <span className="px-2 py-0.5 bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 font-semibold text-[10px] rounded-md tabular-nums">
                {pendingCount} পেন্ডিং
              </span>
            )}
          </GlassButton>
        </div>

        {/* TAB 1: FORM */}
        {activeTab === 'form' && (
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 sm:p-8 space-y-6">
            
            {/* Feedback Alert */}
            {feedback && (
              <div
                className={`p-4 rounded-xl text-xs sm:text-sm font-semibold flex items-start gap-3 ${
                  feedback.type === 'success'
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                    : 'bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-300'
                }`}
              >
                {feedback.type === 'success' ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" strokeWidth={1.5} />
                ) : (
                  <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" strokeWidth={1.5} />
                )}
                <span>{feedback.message}</span>
              </div>
            )}

            {/* 1. Payment Methods */}
            <div>
              <label className="block text-xs sm:text-sm font-bold text-zinc-700 dark:text-zinc-300 mb-2.5">
                ১. পেমেন্ট মেথড নির্বাচন করুন:
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {methods.map(m => {
                  const isSelected = selectedMethod.toLowerCase() === m.name.toLowerCase();
                  const isBkash = m.name.toLowerCase().includes('bkash') || m.name.includes('বিকাশ');
                  const isNagad = m.name.toLowerCase().includes('nagad') || m.name.includes('নগদ');

                  return (
                    <GlassButton
                      key={m.id}
                      type="button"
                      onClick={() => setSelectedMethod(m.name)}
                      className={`p-4 rounded-xl border transition-colors flex items-center justify-between text-left cursor-pointer ${
                        isSelected
                          ? 'border-[#c2410c] bg-orange-50/40 dark:bg-orange-950/20 ring-1 ring-[#c2410c]'
                          : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 bg-white dark:bg-[#111113]'
                      }`}
                     material="tinted" tint={0.5}>
                      <div className="flex items-center gap-3">
                        {m.image_url ? (
                          <img 
                            src={m.image_url} 
                            alt={m.name} 
                            className="w-10 h-10 rounded-[8px] object-contain bg-white p-1 border border-zinc-200 dark:border-zinc-700" 
                          />
                        ) : (
                          <div
                            className={`w-10 h-10 rounded-[8px] flex items-center justify-center font-bold text-white text-xs ${
                              isBkash ? 'bg-pink-600' : isNagad ? 'bg-[#c2410c]' : 'bg-emerald-600'
                            }`}
                          >
                            {isBkash ? 'বিকাশ' : isNagad ? 'নগদ' : m.name.slice(0, 2)}
                          </div>
                        )}
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-sm text-zinc-900 dark:text-zinc-50 block">
                              {m.name}
                            </span>
                            {m.badge_text && (
                              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                {m.badge_text}
                              </span>
                            )}
                          </div>
                          <span className="text-xs text-zinc-500">
                            {m.type === 'Personal' ? 'ব্যক্তিগত (Personal)' : m.type}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {m.qr_code_url && (
                          <span
                            onClick={(e) => {
                              e.stopPropagation();
                              setQrModalUrl(m.qr_code_url || null);
                            }}
                            className="p-1.5 bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 rounded-[8px] cursor-pointer transition-colors"
                            title="QR কোড দেখুন"
                          >
                            <QrCode className="w-4 h-4 text-[#c2410c]" strokeWidth={1.5} />
                          </span>
                        )}
                        {isSelected && (
                          <CheckCircle2 className="w-5 h-5 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
                        )}
                      </div>
                    </GlassButton>
                  );
                })}
              </div>
            </div>

            {/* 2. Official Number & Reference Guide */}
            <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 sm:p-5 space-y-4">
              
              {/* Number Row */}
              {activeMethodObj && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-3.5 rounded-xl">
                  <div>
                    <span className="text-[11px] font-semibold uppercase text-zinc-500 dark:text-zinc-400 block">
                      অফিসিয়াল {activeMethodObj.name} নম্বর ({activeMethodObj.type}):
                    </span>
                    <span className="text-xl font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-50 tracking-wider">
                      {activeMethodObj.number}
                    </span>
                  </div>
                  <GlassButton
                    type="button"
                    onClick={() => handleCopy(activeMethodObj.number, 'number')}
                    className="flex items-center justify-center gap-1.5 px-4 py-2 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-semibold transition-colors cursor-pointer shrink-0"
                   material="tinted" tint={0.5}>
                    {copiedText === 'number' ? <Check className="w-4 h-4" strokeWidth={1.5} /> : <Copy className="w-4 h-4" strokeWidth={1.5} />}
                    <span>{copiedText === 'number' ? 'কপি হয়েছে' : 'কপি নাম্বার'}</span>
                  </GlassButton>
                </div>
              )}

              {/* Reference Instruction */}
              <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-4 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-[#104b98] dark:text-sky-400">
                    <ShieldCheck className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                    <span>জরুরি রেফারেন্স (Reference) নির্দেশনা:</span>
                  </div>
                  <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
                    বিকাশ বা নগদ থেকে &apos;Send Money&apos; করার সময় <b>রেফারেন্স</b> অপশনে অবশ্যই আপনার এই <b>প্রোফাইল আইডি</b> লিখবেন:
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="px-3 py-1.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] font-mono font-bold text-sm text-[#104b98] dark:text-sky-400 tabular-nums">
                    {profileId}
                  </span>
                  <GlassButton
                    type="button"
                    onClick={() => handleCopy(profileId, 'profileId')}
                    className="px-3 py-1.5 bg-[#104b98] hover:bg-[#0d3d7d] text-white rounded-[10px] text-xs font-semibold transition-colors flex items-center gap-1 cursor-pointer"
                   material="tinted" tint={0.5}>
                    {copiedText === 'profileId' ? <Check className="w-3.5 h-3.5" strokeWidth={1.5} /> : <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />}
                    <span>{copiedText === 'profileId' ? 'কপি হয়েছে' : 'আইডি কপি'}</span>
                  </GlassButton>
                </div>
              </div>

              <div className="text-xs text-zinc-500 dark:text-zinc-400 flex items-start gap-2">
                <HelpCircle className="w-4 h-4 text-[#c2410c] shrink-0 mt-0.5" strokeWidth={1.5} />
                <span>
                  টাকা পাঠানো সম্পন্ন হলে ট্রানজেকশন আইডি (TrxID) নিচের ফর্মে দিন এবং সাবমিট বাটনে ক্লিক করুন।
                </span>
              </div>
            </div>

            {/* 3. Submission Form */}
            <form onSubmit={handleSubmit} className="space-y-4 pt-2">
              <div>
                <label className="block text-xs sm:text-sm font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  টাকার পরিমাণ (৳ Amount):
                </label>
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-lg font-bold text-zinc-400">
                    ৳
                  </span>
                  <input
                    type="number"
                    min="10"
                    step="1"
                    placeholder="টাকার পরিমাণ লিখুন (যেমন: ৫০০)"
                    value={amount}
                    onChange={e => setAmount(e.target.value)}
                    required
                    className="w-full pl-9 pr-4 py-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-base font-bold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c] font-mono tabular-nums"
                  />
                </div>

                {/* Quick Chips */}
                <div className="flex flex-wrap gap-2 mt-2.5">
                  {quickAmounts.map(val => (
                    <GlassButton
                      key={val}
                      type="button"
                      onClick={() => setAmount(String(val))}
                      className={`px-3 py-1.5 rounded-[8px] text-xs font-semibold border transition-colors cursor-pointer tabular-nums ${
                        amount === String(val)
                          ? 'bg-[#c2410c] text-white border-[#c2410c]'
                          : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-zinc-300 dark:hover:border-zinc-700'
                      }`}
                     material="tinted" tint={0.5}>
                      +৳{val}
                    </GlassButton>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs sm:text-sm font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                    যে নম্বর থেকে টাকা পাঠিয়েছেন:
                  </label>
                  <input
                    type="tel"
                    placeholder="017XXXXXXXX"
                    value={senderNumber}
                    onChange={e => setSenderNumber(e.target.value)}
                    required
                    className="w-full px-4 py-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-sm font-semibold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c] font-mono tabular-nums"
                  />
                </div>

                <div>
                  <label className="block text-xs sm:text-sm font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                    ট্রানজেকশন আইডি (TrxID):
                  </label>
                  <input
                    type="text"
                    placeholder="যেমন: BK729H1K2"
                    value={trxId}
                    onChange={e => setTrxId(e.target.value.toUpperCase())}
                    required
                    className="w-full px-4 py-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-sm font-semibold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c] font-mono uppercase"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs sm:text-sm font-bold text-zinc-700 dark:text-zinc-300 mb-1 flex items-center justify-between">
                  <span>রেফারেন্স (Reference):</span>
                  <span className="text-[11px] text-[#104b98] dark:text-sky-400 font-normal">প্রোফাইল আইডি প্রি-ফিল্ড</span>
                </label>
                <div className="relative">
                  <Hash className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-zinc-400" strokeWidth={1.5} />
                  <input
                    type="text"
                    value={reference}
                    onChange={e => setReference(e.target.value)}
                    className="w-full pl-10 pr-4 py-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-sm font-semibold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c] font-mono"
                  />
                </div>
              </div>

              <GlassButton
                type="submit"
                disabled={submitting}
                className="w-full py-3.5 bg-[#c2410c] hover:bg-[#9a3412] text-white font-bold rounded-[10px] text-sm sm:text-base transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 mt-2"
               material="tinted" tint={0.5}>
                {submitting ? (
                  <>
                    <RefreshCw className="w-5 h-5 animate-spin" strokeWidth={1.5} />
                    <span>রিকোয়েস্ট সাবমিট হচ্ছে...</span>
                  </>
                ) : (
                  <>
                    <span>ব্যালেন্স অ্যাড রিকোয়েস্ট পাঠান</span>
                    <ArrowRight className="w-5 h-5" strokeWidth={1.5} />
                  </>
                )}
              </GlassButton>
            </form>

          </div>
        )}

        {/* TAB 2: HISTORY */}
        {activeTab === 'history' && (
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 sm:p-8 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base text-zinc-900 dark:text-zinc-50 tabular-nums">
                আপনার অ্যাড ব্যালেন্স আবেদনসমূহ ({history.length})
              </h3>
              <GlassButton
                onClick={() => loadHistory(true)}
                className="text-xs text-[#c2410c] hover:text-[#9a3412] font-semibold flex items-center gap-1 cursor-pointer"
               tint={0.5}>
                <RefreshCw className={`w-3.5 h-3.5 ${loadingHistory ? 'animate-spin' : ''}`} strokeWidth={1.5} />
                <span>রিফ্রেশ</span>
              </GlassButton>
            </div>

            {loadingHistory ? (
              <div className="space-y-3">
                {Array.from({ length: 3 }).map((_, idx) => (
                  <div
                    key={`hist-skel-${idx}`}
                    className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 space-y-2.5"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className="h-6 w-16 bg-zinc-200 dark:bg-zinc-800 rounded-[8px]" />
                        <div className="h-6 w-24 bg-zinc-200 dark:bg-zinc-800 rounded-[8px]" />
                      </div>
                      <div className="h-6 w-28 bg-zinc-200 dark:bg-zinc-800 rounded-md" />
                    </div>
                    <div className="h-3 w-48 bg-zinc-200 dark:bg-zinc-800 rounded" />
                  </div>
                ))}
              </div>
            ) : history.length === 0 ? (
              <div className="text-center py-16 border border-dashed border-zinc-200 dark:border-zinc-800 rounded-xl p-6">
                <Clock className="w-10 h-10 text-zinc-300 dark:text-zinc-700 mx-auto mb-2" strokeWidth={1.5} />
                <p className="text-sm font-bold text-zinc-700 dark:text-zinc-300">কোনো রিকোয়েস্ট পাওয়া যায়নি</p>
                <p className="text-xs text-zinc-500 mt-1">
                  এখনও কোনো আবেদন জমা দেননি। ব্যালেন্স যোগ করতে ফর্মটি পূরণ করুন।
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {history.map(req => {
                  const isPending = req.status === 'pending';
                  const isApproved = req.status === 'approved';
                  const isRejected = req.status === 'rejected';

                  return (
                    <div
                      key={req.id}
                      className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 space-y-2.5"
                    >
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-2">
                          <span className="px-2.5 py-0.5 bg-zinc-200/70 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 text-xs font-semibold rounded-md">
                            {req.paymentMethod}
                          </span>
                          <span className="text-base font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-50">
                            ৳ {req.amount.toFixed(2)}
                          </span>
                        </div>

                        {isPending && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20">
                            <Clock className="w-3.5 h-3.5" strokeWidth={1.5} />
                            <span>পেন্ডিং (অ্যাডমিন ভেরিফিকেশন চলছে)</span>
                          </span>
                        )}

                        {isApproved && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                            <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                            <span>অনুমোদিত (টাকা যোগ হয়েছে)</span>
                          </span>
                        )}

                        {isRejected && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-red-500/10 text-red-700 dark:text-red-400 border border-red-500/20">
                            <XCircle className="w-3.5 h-3.5" strokeWidth={1.5} />
                            <span>বাতিল (রিজেক্টেড)</span>
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs text-zinc-600 dark:text-zinc-400 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                        <div>
                          <span className="text-zinc-400 block text-[10px]">প্রেরক নম্বর:</span>
                          <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200 tabular-nums">
                            {req.senderNumber}
                          </span>
                        </div>
                        <div>
                          <span className="text-zinc-400 block text-[10px]">TrxID:</span>
                          <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200">
                            {req.trxId}
                          </span>
                        </div>
                        <div>
                          <span className="text-zinc-400 block text-[10px]">রেফারেন্স:</span>
                          <span className="font-mono text-zinc-700 dark:text-zinc-300">
                            {req.reference}
                          </span>
                        </div>
                        <div>
                          <span className="text-zinc-400 block text-[10px]">তারিখ:</span>
                          <span className="tabular-nums">
                            {new Date(req.createdAt).toLocaleString('bn-BD', {
                              day: '2-digit',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit'
                            })}
                          </span>
                        </div>
                      </div>

                      {isApproved && (
                        <div className="text-xs p-2.5 rounded-[10px] bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                          ✓ টাকাটি আপনার ওয়ালেট ও মূল অ্যাকাউন্টে সফলভাবে যুক্ত হয়েছে।
                        </div>
                      )}

                      {isRejected && req.adminNote && (
                        <div className="text-xs p-2.5 rounded-[10px] bg-red-500/10 text-red-700 dark:text-red-400 border border-red-500/20">
                          <b>বাতিলের কারণ:</b> {req.adminNote}
                        </div>
                      )}
                    </div>
                  );
                })}
                {hasMoreHistory && (
                  <div className="flex justify-center pt-2">
                    <GlassButton
                      type="button"
                      onClick={handleLoadMoreHistory}
                      disabled={loadingMoreHistory}
                      className="px-4 py-2 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                     material="tinted" tint={0.5}>
                      {loadingMoreHistory ? 'লোড হচ্ছে...' : 'আরও ৫০টি রিকোয়েস্ট লোড করুন (Load more)'}
                    </GlassButton>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

      </div>
    </DashboardLayout>
  );
}
