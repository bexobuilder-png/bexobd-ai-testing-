import React, { useState, useEffect } from 'react';
import { 
  X, 
  Copy, 
  Check, 
  ShieldCheck, 
  AlertCircle, 
  CreditCard,
  Send,
  Loader2
} from 'lucide-react';
import { 
  PaymentMethod, 
  getPaymentMethods, 
  getVideoSettings, 
  submitPremiumVideoRequest, 
  VideoSettings 
} from '../../lib/videoPaymentService';
import { useAuth } from '../../contexts/AuthContext';
import { toBengaliNumber } from '../../data/categoryCatalog';
import { GlassButton } from '@/components/liquid-glass';

interface PremiumVideoPaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export default function PremiumVideoPaymentModal({
  isOpen,
  onClose,
  onSuccess
}: PremiumVideoPaymentModalProps) {
  const { user, profile } = useAuth();
  const [methods, setMethods] = useState<PaymentMethod[]>([]);
  const [settings, setSettings] = useState<VideoSettings | null>(null);
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethod | null>(null);

  const [senderNumber, setSenderNumber] = useState('');
  const [trxId, setTrxId] = useState('');
  const [copied, setCopied] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (isOpen) {
      loadData();
      setErrorMsg('');
      setSenderNumber('');
      setTrxId('');
      setCopied(false);
    }
  }, [isOpen]);

  const loadData = async () => {
    try {
      const [fetchedMethods, fetchedSettings] = await Promise.all([
        getPaymentMethods(),
        getVideoSettings()
      ]);
      const activeMethods = fetchedMethods.filter(m => m.is_active);
      setMethods(activeMethods);
      setSettings(fetchedSettings);
      if (activeMethods.length > 0) {
        setSelectedMethod(activeMethods[0]);
      }
    } catch (e: any) {
      console.error(e);
      setErrorMsg('পেমেন্ট মেথড লোড করতে সমস্যা হয়েছে। দয়া করে পেজটি রিফ্রেশ করুন।');
    }
  };

  if (!isOpen) return null;

  const handleCopyNumber = () => {
    if (!selectedMethod) return;
    navigator.clipboard.writeText(selectedMethod.number);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!user?.id) {
      setErrorMsg('পেমেন্ট রিকোয়েস্ট জমা দেওয়ার জন্য আপনাকে লগইন করতে হবে।');
      return;
    }

    if (!selectedMethod) {
      setErrorMsg('অনুগ্রহ করে একটি পেমেন্ট মেথড নির্বাচন করুন');
      return;
    }

    if (!senderNumber.trim()) {
      setErrorMsg('যে নাম্বার থেকে টাকা পাঠিয়েছেন তা লিখুন');
      return;
    }

    if (!trxId.trim()) {
      setErrorMsg('ট্রানজেকশন আইডি (TrxID) দিন');
      return;
    }

    try {
      setIsSubmitting(true);
      await submitPremiumVideoRequest({
        user_id: user.id,
        user_name: profile?.personal_name || profile?.business_name || 'রিসেলার',
        user_phone: profile?.mobile_number || senderNumber,
        user_email: profile?.email || user?.email || '',
        payment_method: selectedMethod.name,
        payment_number: selectedMethod.number,
        sender_number: senderNumber.trim(),
        trx_id: trxId.trim().toUpperCase(),
        amount: settings?.premium_price || 500
      });
      onSuccess();
    } catch (err: any) {
      console.error(err);
      setErrorMsg(err.message || 'পেমেন্ট রিকোয়েস্ট জমা দিতে সমস্যা হয়েছে। আবার চেষ্টা করুন।');
    } finally {
      setIsSubmitting(false);
    }
  };

  const getMethodBadgeColor = (name: string) => {
    const n = name.toLowerCase();
    if (n.includes('bkash') || n.includes('বিকাশ')) return 'bg-pink-600 text-white';
    if (n.includes('nagad') || n.includes('নগদ')) return 'bg-orange-600 text-white';
    if (n.includes('mcash') || n.includes('এমক্যাশ')) return 'bg-emerald-600 text-white';
    if (n.includes('rocket') || n.includes('রকেট')) return 'bg-purple-600 text-white';
    return 'bg-blue-600 text-white';
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-zinc-950/70">
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl w-full max-w-lg overflow-hidden shadow-xl flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="relative bg-zinc-900 dark:bg-[#09090b] border-b border-zinc-800 text-white p-6 pb-5">
          <GlassButton
            onClick={onClose}
            className="absolute top-4 right-4 text-zinc-400 hover:text-white p-2 rounded-[8px] hover:bg-zinc-800 transition-colors cursor-pointer"
            aria-label="বন্ধ করুন"
           tint={0.5}>
            <X className="w-5 h-5" strokeWidth={1.5} />
          </GlassButton>
          <div className="flex items-center gap-2 mb-2">
            <span className="px-2.5 py-0.5 rounded-md text-xs font-semibold bg-[#c2410c] text-white">
              VIP Access
            </span>
          </div>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight">প্রিমিয়াম ভিডিও গ্রুপ অ্যাক্সেস</h2>
          <p className="text-xs sm:text-sm text-zinc-400 mt-1">
            কপিরাইট মুক্ত আনলিমিটেড মার্কেটিং ভিডিও পেতে পেমেন্ট সম্পন্ন করুন
          </p>

          <div className="mt-4 inline-flex items-center gap-3 bg-zinc-800/80 border border-zinc-700 rounded-[10px] px-4 py-2">
            <span className="text-xs text-zinc-300">সাবস্ক্রিপশন ফি:</span>
            <span className="text-lg font-bold text-white tabular-nums">
              ৳ {toBengaliNumber(settings?.premium_price || 500)}
            </span>
            <span className="text-[11px] bg-emerald-600/20 text-emerald-300 border border-emerald-500/30 px-2 py-0.5 rounded-md font-semibold">
              এককালীন / ফুল অ্যাক্সেস
            </span>
          </div>
        </div>

        {/* Form Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          {errorMsg && (
            <div className="p-3.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 rounded-xl flex items-center gap-2.5 text-rose-700 dark:text-rose-300 text-xs font-semibold">
              <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Payment Method Selector */}
          <div>
            <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-2">
              ১. পেমেন্ট মেথড নির্বাচন করুন:
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {methods.map((method) => {
                const isSelected = selectedMethod?.id === method.id;
                return (
                  <GlassButton
                    key={method.id}
                    type="button"
                    onClick={() => {
                      setSelectedMethod(method);
                      setCopied(false);
                    }}
                    className={`p-3 rounded-xl border text-left transition-colors flex flex-col justify-between cursor-pointer ${
                      isSelected
                        ? 'border-[#c2410c] bg-orange-50/60 dark:bg-orange-950/30'
                        : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
                    }`}
                   material="tinted" tint={0.5}>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className={`text-xs font-bold px-2 py-0.5 rounded-md ${getMethodBadgeColor(method.name)}`}>
                        {method.name}
                      </span>
                      {isSelected && <ShieldCheck className="w-4 h-4 text-[#c2410c]" strokeWidth={1.5} />}
                    </div>
                    <span className="text-[11px] text-zinc-500 dark:text-zinc-400 font-medium">
                      {method.type}
                    </span>
                  </GlassButton>
                );
              })}
            </div>
          </div>

          {/* Selected Method Details & Copy */}
          {selectedMethod && (
            <div className="p-4 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400 font-medium">
                    {selectedMethod.name} ({selectedMethod.type}) নাম্বার:
                  </div>
                  <div className="text-lg sm:text-xl font-mono font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
                    {selectedMethod.number}
                  </div>
                </div>
                <GlassButton
                  type="button"
                  onClick={handleCopyNumber}
                  className={`px-3.5 py-2 rounded-[10px] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                    copied
                      ? 'bg-emerald-600 text-white'
                      : 'bg-[#c2410c] hover:bg-[#9a3412] text-white'
                  }`}
                 material="tinted" tint={0.5}>
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5" strokeWidth={1.5} />
                      <span>কপি হয়েছে</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />
                      <span>নাম্বার কপি</span>
                    </>
                  )}
                </GlassButton>
              </div>

              {selectedMethod.instruction && (
                <div className="text-[11px] text-zinc-600 dark:text-zinc-400 bg-white dark:bg-[#111113] p-2.5 rounded-[8px] border border-zinc-200 dark:border-zinc-800 leading-relaxed">
                  {selectedMethod.instruction}
                </div>
              )}
            </div>
          )}

          {/* Submission Fields */}
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                ২. প্রেরকের মোবাইল নাম্বার (যে নাম্বার থেকে পাঠিয়েছেন):
              </label>
              <input
                type="tel"
                value={senderNumber}
                onChange={(e) => setSenderNumber(e.target.value)}
                placeholder="যেমন: 01XXXXXXXXX"
                className="w-full px-4 py-2.5 text-sm bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] focus:border-[#c2410c] focus:outline-none font-medium text-zinc-900 dark:text-zinc-100 tabular-nums"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                ৩. ট্রানজেকশন আইডি (TrxID):
              </label>
              <input
                type="text"
                value={trxId}
                onChange={(e) => setTrxId(e.target.value.toUpperCase())}
                placeholder="যেমন: 9J2K7L1M"
                className="w-full px-4 py-2.5 text-sm bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] focus:border-[#c2410c] focus:outline-none font-mono font-bold text-zinc-900 dark:text-zinc-100 tabular-nums"
                required
              />
            </div>

            <div className="p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/40 rounded-[10px] text-[11px] text-amber-800 dark:text-amber-300 leading-relaxed">
              পেমেন্ট সম্পন্ন করে সাবমিট করুন। অ্যাডমিন প্যানেল থেকে ট্রানজেকশন ভেরিফাই করে এপ্রুভ করলেই আপনার অ্যাকাউন্টে স্বয়ংক্রিয়ভাবে ভিডিও গ্রুপের লিংক আনলক হয়ে যাবে।
            </div>

            <div className="pt-2 flex items-center justify-end gap-3">
              <GlassButton
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="px-4 py-2.5 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors cursor-pointer"
               tint={0.5}>
                বাতিল করুন
              </GlassButton>
              <GlassButton
                type="submit"
                disabled={isSubmitting}
                className="px-6 py-2.5 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs sm:text-sm font-semibold flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
               material="tinted" tint={0.5}>
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                    <span>যাচাই করা হচ্ছে...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4" strokeWidth={1.5} />
                    <span>পেমেন্ট নিশ্চিত করুন</span>
                  </>
                )}
              </GlassButton>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
