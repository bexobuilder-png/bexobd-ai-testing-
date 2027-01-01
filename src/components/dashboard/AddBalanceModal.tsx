import React, { useState, useEffect } from 'react';
import { 
  X, 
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
  Hash,
  QrCode
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { 
  submitAddBalanceRequest, 
  getUserAddBalanceRequestsPage, 
  getProfileShortId, 
  AddBalanceRequest 
} from '../../lib/addBalanceService';
import { 
  getPaymentMethods, 
  PaymentMethod,
  getGlobalPaymentSettings,
  GlobalPaymentSettings,
  DEFAULT_GLOBAL_PAYMENT_SETTINGS
} from '../../lib/videoPaymentService';
import { walletLedgerService, type WalletCursor } from '../../lib/walletLedgerService';
import { GlassButton } from '@/components/liquid-glass';

interface AddBalanceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  defaultTab?: 'form' | 'history';
}

export default function AddBalanceModal({ isOpen, onClose, onSuccess, defaultTab = 'form' }: AddBalanceModalProps) {
  const { profile, user } = useAuth();
  const userId = profile?.id || user?.id || '';
  const profileId = getProfileShortId(userId);

  const [activeTab, setActiveTab] = useState<'form' | 'history'>(defaultTab);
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

  // Preset amounts
  const quickAmounts = [100, 200, 500, 1000, 2000, 5000];

  useEffect(() => {
    if (isOpen) {
      loadMethods();
      if (userId) {
        loadBalance();
        loadHistory();
        setReference(profileId);
      }
    }
  }, [isOpen, userId, profileId]);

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
    return () => {
      window.removeEventListener('bexo_wallet_updated', handleSync);
      window.removeEventListener('bexo_add_balance_updated', handleSync);
      window.removeEventListener('bexo_video_payment_updated', handleSync);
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
        message: 'আপনার ব্যালেন্স অ্যাড রিকোয়েস্ট জমা হয়েছে। অ্যাডমিন ভেরিফাই করে কনফার্ম করলে তাৎক্ষণিক আপনার ব্যালেন্সে যোগ হবে।'
      });

      // Reset form
      setAmount('');
      setTrxId('');

      // Reload history & switch to history tab after 1.5s
      await loadHistory();
      if (onSuccess) onSuccess();

      setTimeout(() => {
        setActiveTab('history');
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

  if (!isOpen) return null;

  const pendingCount = history.filter(h => h.status === 'pending').length;

  return (
    <div className="fixed inset-0 z-[100] bg-white dark:bg-[#09090b] flex flex-col">
      <div className="w-full h-full flex flex-col overflow-hidden">
        
        {/* Top Header */}
        <div className="p-4 sm:px-6 sm:py-4 border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-900/50 rounded-[10px] flex items-center justify-center shrink-0">
              <Wallet className="w-5 h-5 text-[#c2410c]" strokeWidth={1.5} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-zinc-100 tracking-tight">অ্যাড ব্যালেন্স (Add Balance)</h3>
                <span className="px-2 py-0.5 bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-md text-[10px] font-semibold text-zinc-700 dark:text-zinc-300">
                  বিকাশ ও নগদ
                </span>
              </div>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                বর্তমান ওয়ালেট ব্যালেন্স: <span className="font-bold text-zinc-900 dark:text-zinc-100 font-mono">৳ {currentBalance.toFixed(2)}</span>
              </p>
            </div>
          </div>

          <GlassButton
            onClick={onClose}
            className="w-9 h-9 border border-zinc-200 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-50 dark:hover:bg-zinc-900 rounded-[10px] flex items-center justify-center transition-colors cursor-pointer"
            aria-label="বন্ধ করুন"
           tint={0.5}>
            <X className="w-4 h-4" strokeWidth={1.5} />
          </GlassButton>
        </div>

        {/* Tab Selector */}
        <div className="flex items-center border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 px-4 pt-2.5 shrink-0">
          <GlassButton
            onClick={() => setActiveTab('form')}
            className={`flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'form'
                ? 'border-[#c2410c] text-[#c2410c] dark:text-orange-400 bg-white dark:bg-[#09090b] rounded-t-[10px]'
                : 'border-transparent text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
            }`}
           material="tinted" tint={0.5}>
            <Smartphone className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>টাকা যোগ করুন</span>
          </GlassButton>

          <GlassButton
            onClick={() => {
              setActiveTab('history');
              loadHistory();
            }}
            className={`flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'history'
                ? 'border-[#c2410c] text-[#c2410c] dark:text-orange-400 bg-white dark:bg-[#09090b] rounded-t-[10px]'
                : 'border-transparent text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
            }`}
           material="tinted" tint={0.5}>
            <Clock className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>রিকোয়েস্ট হিস্ট্রি</span>
            {pendingCount > 0 && (
              <span className="px-1.5 py-0.5 bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60 font-semibold text-[10px] rounded-md tabular-nums">
                {pendingCount} পেন্ডিং
              </span>
            )}
          </GlassButton>
        </div>

        {/* Modal Scrollable Content */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-5 custom-scrollbar max-w-3xl w-full mx-auto">

          {/* TAB 1: FORM */}
          {activeTab === 'form' && (
            <div className="space-y-4">
              
              {/* Notification Banner */}
              {feedback && (
                <div
                  className={`p-3.5 rounded-xl text-xs font-semibold flex items-start gap-2.5 ${
                    feedback.type === 'success'
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                      : 'bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {feedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" strokeWidth={1.5} />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" strokeWidth={1.5} />
                  )}
                  <span>{feedback.message}</span>
                </div>
              )}

              {/* 1. Payment Method Buttons */}
              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-2">
                  ১. পেমেন্ট মেথড নির্বাচন করুন:
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {methods.map(m => {
                    const isSelected = selectedMethod.toLowerCase() === m.name.toLowerCase();
                    const isBkash = m.name.toLowerCase().includes('bkash') || m.name.includes('বিকাশ');
                    const isNagad = m.name.toLowerCase().includes('nagad') || m.name.includes('নগদ');
                    const isMcash = m.name.toLowerCase().includes('mcash') || m.name.includes('এমক্যাশ');

                    return (
                      <GlassButton
                        key={m.id}
                        type="button"
                        onClick={() => setSelectedMethod(m.name)}
                        className={`p-3 rounded-xl border transition-colors flex items-center justify-between text-left cursor-pointer ${
                          isSelected
                            ? 'border-[#c2410c] bg-orange-50/60 dark:bg-orange-950/25'
                            : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 bg-white dark:bg-[#111113]'
                        }`}
                       material="tinted" tint={0.5}>
                        <div className="flex items-center gap-2.5">
                          {m.image_url ? (
                            <img 
                              src={m.image_url} 
                              alt={m.name} 
                              className="w-8 h-8 rounded-lg object-contain bg-white p-0.5 border border-zinc-200 dark:border-zinc-700" 
                            />
                          ) : (
                            <div
                              className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-white text-xs ${
                                isBkash ? 'bg-pink-600' : isNagad ? 'bg-[#c2410c]' : 'bg-emerald-600'
                              }`}
                            >
                              {isBkash ? 'বিকাশ' : isNagad ? 'নগদ' : isMcash ? 'MC' : m.name.slice(0, 2)}
                            </div>
                          )}
                          <div>
                            <span className="font-bold text-xs text-zinc-900 dark:text-zinc-100 block">
                              {m.name}
                            </span>
                            <span className="text-[10px] text-zinc-500 dark:text-zinc-400">
                              {m.type === 'Personal' ? 'ব্যক্তিগত' : m.type}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          {m.qr_code_url && (
                            <span
                              onClick={(e) => {
                                e.stopPropagation();
                                setQrModalUrl(m.qr_code_url || null);
                              }}
                              className="p-1 bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 rounded-md text-zinc-600 dark:text-zinc-300 cursor-pointer"
                              title="QR কোড দেখুন"
                            >
                              <QrCode className="w-3.5 h-3.5 text-[#c2410c]" strokeWidth={1.5} />
                            </span>
                          )}
                          {isSelected && (
                            <CheckCircle2 className="w-4 h-4 text-[#c2410c]" strokeWidth={1.5} />
                          )}
                        </div>
                      </GlassButton>
                    );
                  })}
                </div>
              </div>

              {/* QR Code Preview in Modal */}
              {qrModalUrl && (
                <div className="p-3 bg-zinc-900 border border-zinc-800 rounded-xl text-center space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-white">
                    <span>পেমেন্ট QR কোড স্ক্যান করুন:</span>
                    <GlassButton onClick={() => setQrModalUrl(null)} className="text-zinc-400 hover:text-white p-1 cursor-pointer" tint={0.5}>
                      <X className="w-4 h-4" strokeWidth={1.5} />
                    </GlassButton>
                  </div>
                  <div className="bg-white p-3 rounded-lg inline-block">
                    <img src={qrModalUrl} alt="QR Code" className="w-44 h-44 object-contain mx-auto" />
                  </div>
                </div>
              )}

              {/* 2. Official Number & Reference Instructions Card */}
              <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-3.5 sm:p-4 space-y-3">
                
                {/* Official Number */}
                {activeMethodObj && (
                  <div className="flex items-center justify-between gap-2 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-2.5 sm:p-3 rounded-[10px]">
                    <div>
                      <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 block">
                        অফিসিয়াল {activeMethodObj.name} নম্বর ({activeMethodObj.type}):
                      </span>
                      <span className="text-base sm:text-lg font-bold font-mono text-zinc-900 dark:text-zinc-100 tabular-nums">
                        {activeMethodObj.number}
                      </span>
                    </div>
                    <GlassButton
                      type="button"
                      onClick={() => handleCopy(activeMethodObj.number, 'number')}
                      className="flex items-center gap-1 px-3 py-1.5 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[8px] text-xs font-semibold transition-colors cursor-pointer"
                     material="tinted" tint={0.5}>
                      {copiedText === 'number' ? <Check className="w-3.5 h-3.5" strokeWidth={1.5} /> : <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />}
                      <span>{copiedText === 'number' ? 'কপি হয়েছে' : 'কপি নাম্বার'}</span>
                    </GlassButton>
                  </div>
                )}

                {/* Profile ID & Reference Instructions */}
                <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-3 rounded-[10px] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-zinc-900 dark:text-zinc-100">
                      <ShieldCheck className="w-4 h-4 text-[#c2410c]" strokeWidth={1.5} />
                      <span>জরুরি রেফারেন্স (Reference) নির্দেশনা:</span>
                    </div>
                    <p className="text-[11px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
                      টাকা পাঠানোর সময় রেফারেন্স অপশনে অবশ্যই আপনার এই <b>প্রোফাইল আইডি</b> লিখবেন:
                    </p>
                  </div>
                  
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="px-2.5 py-1 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-[8px] font-mono font-bold text-xs text-zinc-900 dark:text-zinc-100 tabular-nums">
                      {profileId}
                    </span>
                    <GlassButton
                      type="button"
                      onClick={() => handleCopy(profileId.replace('BEXO-', ''), 'profileId')}
                      className="px-2.5 py-1 bg-zinc-900 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-900 rounded-[8px] text-xs font-semibold transition-colors flex items-center gap-1 cursor-pointer"
                      title="আইডি কপি করুন (শুধু কোড)"
                     material="tinted" tint={0.5}>
                      {copiedText === 'profileId' ? <Check className="w-3.5 h-3.5" strokeWidth={1.5} /> : <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />}
                      <span>{copiedText === 'profileId' ? 'কপি হয়েছে' : 'কপি আইডি'}</span>
                    </GlassButton>
                  </div>
                </div>

                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 flex items-start gap-1.5">
                  <HelpCircle className="w-3.5 h-3.5 text-[#c2410c] shrink-0 mt-0.5" strokeWidth={1.5} />
                  <span>
                    বিকাশ বা নগদ অ্যাপের &quot;Send Money&quot; অপশন ব্যবহার করুন। টাকা সফলভাবে প্রেরিত হলে নিচে ফর্মটি পূরণ করে সাবমিট করুন।
                  </span>
                </div>
              </div>

              {/* 3. Add Balance Submission Form */}
              <form onSubmit={handleSubmit} className="space-y-3.5 pt-1">
                
                {/* Amount Field + Quick Chips */}
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                    টাকার পরিমাণ (৳ Amount):
                  </label>
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-base font-bold text-zinc-400">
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
                      className="w-full pl-8 pr-4 py-2.5 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-sm font-bold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c] font-mono tabular-nums"
                    />
                  </div>

                  {/* Quick Chips */}
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {quickAmounts.map(val => (
                      <GlassButton
                        key={val}
                        type="button"
                        onClick={() => setAmount(String(val))}
                        className={`px-2.5 py-1 rounded-[8px] text-xs font-semibold transition-colors cursor-pointer tabular-nums border ${
                          amount === String(val)
                            ? 'bg-[#c2410c] text-white border-[#c2410c]'
                            : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                        }`}
                       material="tinted" tint={0.5}>
                        +৳{val}
                      </GlassButton>
                    ))}
                  </div>
                </div>

                {/* Sender Number & TrxID Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  
                  {/* Sender Number */}
                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                      যে নম্বর থেকে টাকা পাঠিয়েছেন:
                    </label>
                    <input
                      type="tel"
                      placeholder="017XXXXXXXX"
                      value={senderNumber}
                      onChange={e => setSenderNumber(e.target.value)}
                      required
                      className="w-full px-3.5 py-2.5 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-bold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c] font-mono tabular-nums"
                    />
                  </div>

                  {/* TrxID */}
                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                      ট্রানজেকশন আইডি (TrxID):
                    </label>
                    <input
                      type="text"
                      placeholder="যেমন: BK729H1K2"
                      value={trxId}
                      onChange={e => setTrxId(e.target.value.toUpperCase())}
                      required
                      className="w-full px-3.5 py-2.5 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-bold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c] font-mono tabular-nums"
                    />
                  </div>
                </div>

                {/* Reference Field (Pre-filled with Profile ID) */}
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1 flex items-center justify-between">
                    <span>রেফারেন্স (বিকাশ/নগদে যা দিয়েছেন):</span>
                    <span className="text-[10px] text-zinc-500 dark:text-zinc-400 font-normal">প্রোফাইল আইডি স্বয়ংক্রিয়ভাবে সেট করা</span>
                  </label>
                  <div className="relative">
                    <Hash className="w-3.5 h-3.5 absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400" strokeWidth={1.5} />
                    <input
                      type="text"
                      value={reference}
                      onChange={e => setReference(e.target.value)}
                      className="w-full pl-9 pr-4 py-2.5 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-bold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c] font-mono tabular-nums"
                    />
                  </div>
                </div>

                {/* Submit Action */}
                <GlassButton
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                 material="tinted" tint={0.5}>
                  {submitting ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                      <span>রিকোয়েস্ট সাবমিট হচ্ছে...</span>
                    </>
                  ) : (
                    <>
                      <span>ব্যালেন্স অ্যাড রিকোয়েস্ট পাঠান</span>
                      <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
                    </>
                  )}
                </GlassButton>
              </form>

            </div>
          )}

          {/* TAB 2: REQUEST HISTORY */}
          {activeTab === 'history' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="font-semibold text-xs text-zinc-700 dark:text-zinc-300">
                  আপনার পূর্বে পাঠানো অ্যাড ব্যালেন্স আবেদনসমূহ:
                </h4>
                <GlassButton
                  onClick={() => loadHistory(true)}
                  className="text-xs text-[#c2410c] hover:text-[#9a3412] font-semibold flex items-center gap-1 cursor-pointer"
                 tint={0.5}>
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingHistory ? 'animate-spin' : ''}`} strokeWidth={1.5} />
                  <span>রিফ্রেশ</span>
                </GlassButton>
              </div>

              {loadingHistory ? (
                <div className="py-12 text-center text-xs text-zinc-400 flex flex-col items-center gap-2">
                  <RefreshCw className="w-6 h-6 animate-spin text-[#c2410c]" strokeWidth={1.5} />
                  <span>হিস্ট্রি লোড হচ্ছে...</span>
                </div>
              ) : history.length === 0 ? (
                <div className="text-center py-10 border border-dashed border-zinc-200 dark:border-zinc-800 rounded-2xl p-4">
                  <Clock className="w-8 h-8 text-zinc-300 dark:text-zinc-700 mx-auto mb-2" strokeWidth={1.5} />
                  <p className="text-xs font-bold text-zinc-700 dark:text-zinc-300">কোনো রিকোয়েস্ট পাওয়া যায়নি</p>
                  <p className="text-[11px] text-zinc-500 mt-0.5">
                    টাকা পাঠাতে &quot;টাকা যোগ করুন&quot; ট্যাবে গিয়ে রিকোয়েস্ট সাবমিট করুন।
                  </p>
                  <GlassButton
                    onClick={() => setActiveTab('form')}
                    className="mt-3 px-4 py-1.5 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[8px] text-xs font-semibold cursor-pointer transition-colors"
                   material="tinted" tint={0.5}>
                    নতুন রিকোয়েস্ট পাঠান
                  </GlassButton>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {history.map(req => {
                    const isPending = req.status === 'pending';
                    const isApproved = req.status === 'approved';
                    const isRejected = req.status === 'rejected';

                    return (
                      <div
                        key={req.id}
                        className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 space-y-2 transition-colors hover:border-zinc-300 dark:hover:border-zinc-700"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 bg-zinc-200/70 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 text-[10px] font-bold rounded-md">
                              {req.paymentMethod}
                            </span>
                            <span className="text-sm font-bold font-mono text-zinc-900 dark:text-zinc-100 tabular-nums">
                              ৳ {req.amount.toFixed(2)}
                            </span>
                          </div>

                          {/* Status Badge */}
                          {isPending && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/50">
                              <Clock className="w-3 h-3" strokeWidth={1.5} />
                              <span>অপেক্ষারত (পেন্ডিং)</span>
                            </span>
                          )}

                          {isApproved && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/50">
                              <CheckCircle2 className="w-3 h-3" strokeWidth={1.5} />
                              <span>অনুমোদিত (যোগ হয়েছে)</span>
                            </span>
                          )}

                          {isRejected && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/50">
                              <XCircle className="w-3 h-3" strokeWidth={1.5} />
                              <span>বাতিল (রিজেক্টেড)</span>
                            </span>
                          )}
                        </div>

                        {/* Request Details Grid */}
                        <div className="grid grid-cols-2 gap-2 text-[11px] text-zinc-600 dark:text-zinc-400 pt-1.5 border-t border-zinc-200/70 dark:border-zinc-800">
                          <div>
                            <span className="text-zinc-400 block text-[10px]">প্রেরক নম্বর:</span>
                            <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200 tabular-nums">
                              {req.senderNumber}
                            </span>
                          </div>
                          <div>
                            <span className="text-zinc-400 block text-[10px]">TrxID:</span>
                            <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200 tabular-nums">
                              {req.trxId}
                            </span>
                          </div>
                          <div>
                            <span className="text-zinc-400 block text-[10px]">রেফারেন্স / আইডি:</span>
                            <span className="font-mono text-zinc-700 dark:text-zinc-300 tabular-nums">
                              {req.reference || req.userProfileId}
                            </span>
                          </div>
                          <div>
                            <span className="text-zinc-400 block text-[10px]">তারিখ ও সময়:</span>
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

                        {/* Admin note if rejected */}
                        {isRejected && req.adminNote && (
                          <div className="text-[11px] p-2 rounded-[8px] bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/50">
                            <b>বাতিল কারণ:</b> {req.adminNote}
                          </div>
                        )}

                        {/* Admin note if approved */}
                        {isApproved && (
                          <div className="text-[11px] p-2 rounded-[8px] bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/50 flex items-center justify-between">
                            <span>✓ টাকাটি আপনার মূল ব্যালেন্স ও বেক্সো পে ওয়ালেটে যুক্ত হয়েছে।</span>
                            <span className="font-mono text-[10px] tabular-nums">
                              {req.approvedAt ? new Date(req.approvedAt).toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' }) : ''}
                            </span>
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
                        className="px-4 py-2 rounded-[10px] bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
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

      </div>
    </div>
  );
}
