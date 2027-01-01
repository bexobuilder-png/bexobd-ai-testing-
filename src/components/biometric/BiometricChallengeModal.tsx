import React, { useEffect, useState, useCallback } from 'react';
import { Fingerprint, ShieldAlert, AlertCircle, RefreshCw, X, CheckCircle2 } from 'lucide-react';
import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import { biometricAuthService } from '../../lib/biometricAuthService';
import { toBengaliNumber } from '../../data/categoryCatalog';
import { GlassButton } from '@/components/liquid-glass';

interface BiometricChallengeModalProps {
  isOpen: boolean;
  onClose: () => void;
  payoutAccountId: string;
  amount: number;
  accountType: string;
  accountNumber: string;
  prefetchedOptions?: PublicKeyCredentialRequestOptionsJSON | null;
  onVerified: (authorizationId: string) => void;
}

export default function BiometricChallengeModal({
  isOpen,
  onClose,
  payoutAccountId,
  amount,
  accountType,
  accountNumber,
  prefetchedOptions,
  onVerified
}: BiometricChallengeModalProps) {
  const [verifying, setVerifying] = useState(false);
  const [loadingOpts, setLoadingOpts] = useState(false);
  const [localOptions, setLocalOptions] =
    useState<PublicKeyCredentialRequestOptionsJSON | null>(prefetchedOptions ?? null);
  const [errorMsg, setErrorMsg] = useState('');
  const [isSuccess, setIsSuccess] = useState(false);

  const loadFreshOptions = useCallback(async () => {
    if (!payoutAccountId || !amount || !accountType) return;
    setLoadingOpts(true);
    try {
      const opts = await biometricAuthService.fetchAuthenticationOptions('withdrawal', {
        payoutAccountId,
        amount,
        method: accountType,
      });
      setLocalOptions(opts);
    } catch (err: any) {
      setLocalOptions(null);
      setErrorMsg(err?.message || 'পাসকি চ্যালেঞ্জ প্রস্তুত করা যায়নি।');
    } finally {
      setLoadingOpts(false);
    }
  }, [payoutAccountId, amount, accountType]);

  useEffect(() => {
    if (!isOpen) {
      setIsSuccess(false);
      setErrorMsg('');
      return;
    }
    if (prefetchedOptions) {
      setLocalOptions(prefetchedOptions);
    } else {
      void loadFreshOptions();
    }
  }, [isOpen, prefetchedOptions, loadFreshOptions]);

  if (!isOpen) return null;

  const handleVerifyBiometrics = async () => {
    if (verifying || loadingOpts) return;
    setVerifying(true);
    setErrorMsg('');

    try {
      const ctx = {
        payoutAccountId,
        amount,
        method: accountType,
      };
      const result = localOptions
        ? await biometricAuthService.authenticateWithOptions(localOptions, 'withdrawal', ctx)
        : await biometricAuthService.authenticatePasskey('withdrawal', ctx);

      if (!result?.authorizationId) {
        throw new Error('সার্ভার থেকে উত্তোলন অনুমোদন টোকেন পাওয়া যায়নি।');
      }

      setIsSuccess(true);
      const authId = result.authorizationId;
      setTimeout(() => {
        onVerified(authId);
      }, 500);
    } catch (err: any) {
      console.warn('Biometric withdrawal challenge note:', err?.message || err);
      setErrorMsg(err?.message || 'পাসকি যাচাই সম্পন্ন করা যায়নি।');
      // Refresh single-use challenge after failed/cancelled attempt
      setLocalOptions(null);
      void loadFreshOptions();
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-zinc-950/60">
      <div className="w-full max-w-md bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-xl overflow-hidden text-zinc-900 dark:text-zinc-100">

        {/* Top Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900">
          <div className="flex items-center gap-2 text-[#104b98] dark:text-sky-400 font-bold text-base">
            <ShieldAlert className="w-5 h-5" strokeWidth={1.5} />
            <span>উত্তোলন সিকিউরিটি ভেরিফিকেশন (Passkey Auth)</span>
          </div>
          <GlassButton
            onClick={onClose}
            disabled={verifying}
            className="p-1.5 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 rounded-[8px] transition-colors cursor-pointer"
           tint={0.5}>
            <X className="w-5 h-5" strokeWidth={1.5} />
          </GlassButton>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-5 text-center">

          {/* Summary Box */}
          <div className="p-4 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] space-y-2 text-left">
            <div className="flex items-center justify-between">
              <span className="text-xs text-zinc-500 dark:text-zinc-400">উত্তোলনের পরিমাণ (Cashout Amount):</span>
              <span className="text-lg font-bold text-[#c2410c] dark:text-orange-400 font-mono tabular-nums">
                ৳{toBengaliNumber(amount)} BDT
              </span>
            </div>
            <div className="flex items-center justify-between pt-1.5 border-t border-zinc-200 dark:border-zinc-800 text-xs">
              <span className="text-zinc-600 dark:text-zinc-300">প্রাপক অ্যাকাউন্ট:</span>
              <span className="font-semibold text-zinc-900 dark:text-white tabular-nums">
                {accountType} ({accountNumber})
              </span>
            </div>
          </div>

          {!isSuccess ? (
            <div className="space-y-4">
              <div className="w-16 h-16 mx-auto rounded-xl bg-blue-50 dark:bg-sky-950/50 border border-blue-200 dark:border-sky-800 flex items-center justify-center text-[#104b98] dark:text-sky-400">
                <Fingerprint className={`w-9 h-9 ${verifying ? 'text-[#c2410c]' : ''}`} strokeWidth={1.5} />
              </div>

              <div className="space-y-1">
                <h3 className="text-base font-bold text-zinc-900 dark:text-white">
                  ক্যাশআউটের জন্য পাসকি / ফিঙ্গারপ্রিন্ট দিন
                </h3>
                <p className="text-xs text-zinc-600 dark:text-zinc-300">
                  এই অ্যাকাউন্ট ও নির্দিষ্ট টাকার উত্তোলন অনুমোদনের জন্য সার্ভার-ভেরিফাইড পাসকি যাচাই সম্পন্ন করা আবশ্যক।
                </p>
              </div>

              {errorMsg && (
                <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-[10px] flex items-center gap-2 text-left text-xs text-rose-600 dark:text-rose-300">
                  <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="pt-2 flex flex-col sm:flex-row gap-2">
                <GlassButton
                  type="button"
                  onClick={onClose}
                  disabled={verifying}
                  className="w-full sm:w-1/3 py-2.5 px-3 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 font-semibold text-xs rounded-[10px] transition-colors cursor-pointer"
                 material="tinted" tint={0.5}>
                  বাতিল করুন
                </GlassButton>
                <GlassButton
                  type="button"
                  onClick={handleVerifyBiometrics}
                  disabled={verifying || loadingOpts}
                  className="w-full sm:w-2/3 py-2.5 px-4 bg-[#c2410c] hover:bg-[#9a3412] disabled:opacity-50 text-white font-semibold text-xs sm:text-sm rounded-[10px] transition-colors flex items-center justify-center gap-2 cursor-pointer"
                 material="tinted" tint={0.5}>
                  {verifying ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                      <span>সার্ভার যাচাই করছে...</span>
                    </>
                  ) : loadingOpts ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                      <span>প্রস্তুত হচ্ছে...</span>
                    </>
                  ) : (
                    <>
                      <Fingerprint className="w-4 h-4" strokeWidth={1.5} />
                      <span>পাসকি দিয়ে কনফার্ম করুন</span>
                    </>
                  )}
                </GlassButton>
              </div>
            </div>
          ) : (
            <div className="py-4 space-y-3">
              <div className="w-16 h-16 mx-auto rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-500 flex items-center justify-center text-[#059669] dark:text-emerald-400">
                <CheckCircle2 className="w-9 h-9" strokeWidth={1.5} />
              </div>
              <h3 className="text-base font-bold text-[#059669] dark:text-emerald-400">
                পাসকি অনুমোদন সম্পন্ন!
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                পরবর্তী ধাপে নিয়ে যাওয়া হচ্ছে...
              </p>
            </div>
          )}

        </div>

      </div>
    </div>
  );
}
