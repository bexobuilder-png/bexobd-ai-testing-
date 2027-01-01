import React, { useState, FormEvent, useEffect } from 'react';
import { Fingerprint, ShieldCheck, Lock, AlertCircle, RefreshCw, X, CheckCircle2, Mail } from 'lucide-react';
import type { PublicKeyCredentialCreationOptionsJSON } from '@simplewebauthn/browser';
import { biometricAuthService, BiometricCredential } from '../../lib/biometricAuthService';
import { GlassButton } from '@/components/liquid-glass';

interface BiometricSetupModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId?: string;
  userEmail: string;
  userName?: string;
  accountType?: string;
  accountNumber?: string;
  onSuccess: (credential: BiometricCredential) => void;
}

export default function BiometricSetupModal({
  isOpen,
  onClose,
  userEmail,
  accountType,
  accountNumber,
  onSuccess
}: BiometricSetupModalProps) {
  const [step, setStep] = useState<'reauth' | 'ready' | 'scanning' | 'success' | 'error'>('reauth');
  const [reauthMethod, setReauthMethod] = useState<'password' | 'otp'>('password');
  const [password, setPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpSending, setOtpSending] = useState(false);
  const [deviceName, setDeviceName] = useState('');
  const [creationOptions, setCreationOptions] =
    useState<PublicKeyCredentialCreationOptionsJSON | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [credential, setCredential] = useState<BiometricCredential | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen && !loading) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, loading, onClose]);

  if (!isOpen) return null;

  const handleClose = () => {
    if (loading) return;
    setStep('reauth');
    setErrorMessage('');
    setCreationOptions(null);
    setPassword('');
    setOtpCode('');
    onClose();
  };

  const handleSendOtp = async () => {
    setErrorMessage('');
    setOtpSending(true);
    try {
      await biometricAuthService.sendReauthOtp();
      setOtpSent(true);
    } catch (err: any) {
      setErrorMessage(err?.message || 'জিমেইলে ভেরিফিকেশন কোড পাঠানো যায়নি।');
    } finally {
      setOtpSending(false);
    }
  };

  const handlePrepareRegistration = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    setErrorMessage('');

    if (reauthMethod === 'password' && !password) {
      setErrorMessage('অ্যাকাউন্ট পাসওয়ার্ড প্রদান করুন।');
      return;
    }
    if (reauthMethod === 'otp' && otpCode.trim().length < 6) {
      setErrorMessage('৬ সংখ্যার ইমেইল ওটিপি কোড লিখুন।');
      return;
    }

    setLoading(true);
    try {
      const options = await biometricAuthService.fetchRegistrationOptions({
        password: reauthMethod === 'password' ? password : undefined,
        otpCode: reauthMethod === 'otp' ? otpCode.trim() : undefined,
      });
      setCreationOptions(options);
      setStep('ready');
    } catch (err: any) {
      setErrorMessage(err?.message || 'পাসকি সেশন প্রস্তুত করা যায়নি।');
    } finally {
      setLoading(false);
    }
  };

  const handleStartRegistrationTap = async () => {
    if (!creationOptions || loading) return;
    setLoading(true);
    setErrorMessage('');
    setStep('scanning');

    try {
      const cred = await biometricAuthService.registerWithOptions(creationOptions, deviceName);
      setCredential(cred);
      setStep('success');
    } catch (err: any) {
      console.warn('Biometric registration note:', err?.message || err);
      setErrorMessage(err?.message || 'পাসকি নিবন্ধন সম্পন্ন করা যায়নি।');
      setStep('error');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmSave = () => {
    if (credential) {
      const savedCred = credential;
      setStep('reauth');
      setCreationOptions(null);
      setPassword('');
      setOtpCode('');
      onSuccess(savedCred);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="পাসকি নিরাপত্তা সেটআপ (WebAuthn Passkey)"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) {
          handleClose();
        }
      }}
      className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-zinc-950/60"
    >
      <div className="w-full max-w-md max-h-[90dvh] flex flex-col bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-xl overflow-hidden text-zinc-900 dark:text-zinc-100">

        {/* Modal Top Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 shrink-0">
          <div className="flex items-center gap-2.5 text-[#104b98] dark:text-sky-400 font-bold text-base">
            <ShieldCheck className="w-5 h-5 shrink-0" strokeWidth={1.5} />
            <span>পাসকি নিরাপত্তা সেটআপ (WebAuthn Passkey)</span>
          </div>
          <GlassButton
            onClick={handleClose}
            disabled={loading}
            className="p-1.5 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 rounded-[8px] transition-colors cursor-pointer shrink-0"
           tint={0.5}>
            <X className="w-5 h-5" strokeWidth={1.5} />
          </GlassButton>
        </div>

        {/* Modal Content Body */}
        <div className="p-6 space-y-5 text-center overflow-y-auto custom-scrollbar flex-1">

          {step === 'reauth' && (
            <form onSubmit={handlePrepareRegistration} className="space-y-4 text-left">
              <div className="text-center space-y-1.5">
                <div className="w-14 h-14 mx-auto rounded-xl bg-blue-50 dark:bg-sky-950/40 border border-blue-200 dark:border-sky-800/60 flex items-center justify-center text-[#104b98] dark:text-sky-400">
                  <Fingerprint className="w-7 h-7" strokeWidth={1.5} />
                </div>
                <h3 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-white">
                  নতুন পাসকি যুক্ত করতে পরিচয় যাচাই করুন
                </h3>
                <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
                  {accountType && accountNumber
                    ? `${accountType} (${accountNumber}) ও আপনার অ্যাকাউন্টের সর্বোচ্চ নিরাপত্তার জন্য পাসওয়ার্ড বা ইমেইল ওটিপি যাচাই করে পাসকি যুক্ত করুন।`
                    : `${userEmail || 'আপনার'} অ্যাকাউন্টের লগইন ও উইথড্রয়াল সুরক্ষার জন্য সার্ভার-ভেরিফাইড পাসকি যুক্ত করুন।`}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 p-1 bg-zinc-100 dark:bg-zinc-900 rounded-[10px] border border-zinc-200 dark:border-zinc-800">
                <GlassButton
                  type="button"
                  onClick={() => {
                    setReauthMethod('password');
                    setErrorMessage('');
                  }}
                  className={`py-2 text-xs font-semibold rounded-[8px] cursor-pointer transition-colors ${
                    reauthMethod === 'password'
                      ? 'bg-white dark:bg-[#111113] text-zinc-900 dark:text-white shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                 material="tinted" tint={0.5}>
                  পাসওয়ার্ড দিয়ে
                </GlassButton>
                <GlassButton
                  type="button"
                  onClick={() => {
                    setReauthMethod('otp');
                    setErrorMessage('');
                  }}
                  className={`py-2 text-xs font-semibold rounded-[8px] cursor-pointer transition-colors ${
                    reauthMethod === 'otp'
                      ? 'bg-white dark:bg-[#111113] text-zinc-900 dark:text-white shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                 material="tinted" tint={0.5}>
                  ইমেইল ওটিপি দিয়ে
                </GlassButton>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  ডিভাইসের নাম (ঐচ্ছিক)
                </label>
                <input
                  type="text"
                  value={deviceName}
                  onChange={(e) => setDeviceName(e.target.value)}
                  placeholder="যেমন: Samsung A54 / Personal Phone"
                  maxLength={60}
                  className="w-full px-3.5 py-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs sm:text-sm focus:outline-none focus:border-[#c2410c]"
                />
              </div>

              {reauthMethod === 'password' ? (
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                    অ্যাকাউন্ট পাসওয়ার্ড
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-zinc-400 absolute left-3 top-3" strokeWidth={1.5} />
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="আপনার বর্তমান লগইন পাসওয়ার্ড"
                      className="w-full pl-9 pr-3 py-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs sm:text-sm focus:outline-none focus:border-[#c2410c]"
                      required
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                    জিমেইল ওটিপি ({userEmail})
                  </label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Mail className="w-4 h-4 text-zinc-400 absolute left-3 top-3" strokeWidth={1.5} />
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="৬ সংখ্যার কোড"
                        className="w-full pl-9 pr-3 py-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs sm:text-sm font-mono focus:outline-none focus:border-[#c2410c]"
                        required
                      />
                    </div>
                    <GlassButton
                      type="button"
                      onClick={handleSendOtp}
                      disabled={otpSending}
                      className="px-3 py-2.5 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 text-xs font-semibold rounded-[10px] shrink-0 cursor-pointer"
                     material="tinted" tint={0.5}>
                      {otpSending ? 'পাঠাচ্ছে...' : otpSent ? 'পুনরায় কোড' : 'ওটিপি পাঠান'}
                    </GlassButton>
                  </div>
                </div>
              )}

              {errorMessage && (
                <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-[10px] flex items-start gap-2 text-xs text-rose-600 dark:text-rose-300">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.5} />
                  <span>{errorMessage}</span>
                </div>
              )}

              <div className="pt-2 sticky bottom-0 bg-white dark:bg-[#111113] pb-1 flex flex-col sm:flex-row gap-2">
                <GlassButton
                  type="button"
                  onClick={handleClose}
                  className="w-full sm:w-1/2 py-2.5 px-4 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 font-semibold text-xs sm:text-sm rounded-[10px] transition-colors cursor-pointer"
                 material="tinted" tint={0.5}>
                  বাতিল করুন
                </GlassButton>
                <GlassButton
                  type="submit"
                  disabled={loading}
                  className="w-full sm:w-1/2 py-2.5 px-4 bg-[#c2410c] hover:bg-[#9a3412] disabled:opacity-50 text-white font-semibold text-xs sm:text-sm rounded-[10px] transition-colors flex items-center justify-center gap-2 cursor-pointer"
                 material="tinted" tint={0.5}>
                  {loading ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                      <span>যাচাই হচ্ছে...</span>
                    </>
                  ) : (
                    <span>পরবর্তী ধাপ (পাসকি)</span>
                  )}
                </GlassButton>
              </div>
            </form>
          )}

          {step === 'ready' && (
            <div className="space-y-4">
              <div className="w-16 h-16 mx-auto rounded-xl bg-blue-50 dark:bg-sky-950/40 border border-blue-200 dark:border-sky-800/60 flex items-center justify-center text-[#104b98] dark:text-sky-400">
                <Fingerprint className="w-8 h-8" strokeWidth={1.5} />
              </div>

              <div className="space-y-1.5">
                <h3 className="text-lg font-bold text-zinc-900 dark:text-white">
                  পাসকি তৈরি করতে প্রস্তুত
                </h3>
                <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
                  নিচের বাটনে ট্যাপ করে আপনার ফোনের ফিঙ্গারপ্রিন্ট, ফেস লক বা স্ক্রিন লক দিয়ে পাসকি যুক্ত করুন।
                </p>
              </div>

              <div className="pt-2 sticky bottom-0 bg-white dark:bg-[#111113] pb-1 flex flex-col sm:flex-row gap-2">
                <GlassButton
                  type="button"
                  onClick={handleClose}
                  className="w-full sm:w-1/2 py-2.5 px-4 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 font-semibold text-xs sm:text-sm rounded-[10px] transition-colors cursor-pointer"
                 material="tinted" tint={0.5}>
                  বাতিল করুন
                </GlassButton>
                <GlassButton
                  type="button"
                  onClick={handleStartRegistrationTap}
                  className="w-full sm:w-1/2 py-2.5 px-4 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold text-xs sm:text-sm rounded-[10px] transition-colors flex items-center justify-center gap-2 cursor-pointer"
                 material="tinted" tint={0.5}>
                  <Fingerprint className="w-4 h-4" strokeWidth={1.5} />
                  <span>বায়োমেট্রিক দিয়ে যুক্ত করুন</span>
                </GlassButton>
              </div>
            </div>
          )}

          {step === 'scanning' && (
            <div className="py-6 space-y-4">
              <div className="w-20 h-20 mx-auto rounded-xl bg-blue-50 dark:bg-sky-950/60 border-2 border-[#104b98] dark:border-sky-400 flex items-center justify-center text-[#104b98] dark:text-sky-400">
                <Fingerprint className="w-11 h-11" strokeWidth={1.5} />
              </div>
              <div className="space-y-1">
                <h4 className="text-base font-bold text-zinc-900 dark:text-white">
                  পাসকি যাচাই ও সংরক্ষণ হচ্ছে...
                </h4>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  আপনার ফোনের ফিঙ্গারপ্রিন্ট বা স্ক্রিনলক প্রম্পট নিশ্চিত করুন।
                </p>
              </div>
              <div className="flex items-center justify-center gap-2 text-xs text-[#104b98] dark:text-sky-400 font-semibold">
                <RefreshCw className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                <span>সার্ভারে ক্রিপ্টোগ্রাফিক যাচাই চলছে</span>
              </div>
            </div>
          )}

          {step === 'success' && (
            <div className="space-y-4 py-2">
              <div className="w-16 h-16 mx-auto rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-500 flex items-center justify-center text-[#059669] dark:text-emerald-400">
                <CheckCircle2 className="w-9 h-9" strokeWidth={1.5} />
              </div>

              <div className="space-y-1">
                <h4 className="text-lg font-bold text-[#059669] dark:text-emerald-400">
                  সার্ভার-ভেরিফাইড পাসকি যুক্ত হয়েছে!
                </h4>
                <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300">
                  এখন থেকে আপনার অ্যাকাউন্ট লগইন ও ব্যালেন্স উত্তোলনের সময় এই পাসকি প্রয়োজন হবে।
                </p>
              </div>

              {credential && (
                <div className="p-3 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-[10px] text-xs text-emerald-900 dark:text-emerald-200 space-y-1 text-left font-mono">
                  <div className="flex items-center justify-between">
                    <span className="font-sans font-bold text-[11px] text-[#059669] dark:text-emerald-300">ডিভাইস:</span>
                    <span className="text-[10px] text-[#059669] dark:text-emerald-400">{credential.device_name}</span>
                  </div>
                  <div className="text-[10px] truncate text-zinc-500 dark:text-zinc-400">
                    ID: {credential.credential_id.slice(0, 24)}...
                  </div>
                </div>
              )}

              <div className="sticky bottom-0 bg-white dark:bg-[#111113] pt-1">
                <GlassButton
                  type="button"
                  onClick={handleConfirmSave}
                  className="w-full py-3 px-4 bg-[#059669] hover:bg-emerald-700 text-white font-semibold text-sm rounded-[10px] transition-colors cursor-pointer"
                 material="tinted" tint={0.5}>
                  সম্পন্ন করুন
                </GlassButton>
              </div>
            </div>
          )}

          {step === 'error' && (
            <div className="space-y-4 py-2">
              <div className="w-16 h-16 mx-auto rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 flex items-center justify-center text-rose-600 dark:text-rose-400">
                <AlertCircle className="w-9 h-9" strokeWidth={1.5} />
              </div>

              <div className="space-y-1">
                <h4 className="text-lg font-bold text-rose-600 dark:text-rose-400">
                  পাসকি নিবন্ধন ব্যর্থ হয়েছে
                </h4>
                <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300">
                  {errorMessage || 'পাসকি তৈরি করা যায়নি।'}
                </p>
              </div>

              <div className="sticky bottom-0 bg-white dark:bg-[#111113] pt-1 flex flex-col sm:flex-row gap-2">
                <GlassButton
                  type="button"
                  onClick={handleClose}
                  className="w-full sm:w-1/2 py-2.5 px-4 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 font-semibold text-xs sm:text-sm rounded-[10px] transition-colors cursor-pointer"
                 material="tinted" tint={0.5}>
                  বন্ধ করুন
                </GlassButton>
                <GlassButton
                  type="button"
                  onClick={() => {
                    setErrorMessage('');
                    setStep('reauth');
                  }}
                  className="w-full sm:w-1/2 py-2.5 px-4 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold text-xs sm:text-sm rounded-[10px] transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                 material="tinted" tint={0.5}>
                  <RefreshCw className="w-4 h-4" strokeWidth={1.5} />
                  <span>পুনরায় চেষ্টা করুন</span>
                </GlassButton>
              </div>
            </div>
          )}

        </div>

      </div>
    </div>
  );
}
