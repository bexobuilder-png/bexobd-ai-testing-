import React, { useEffect, useState, useCallback, FormEvent } from 'react';
import { Helmet } from 'react-helmet-async';
import {
  Fingerprint,
  KeyRound,
  ShieldAlert,
  RefreshCw,
  LogOut,
  AlertCircle,
  CheckCircle2,
  Mail,
  Clock,
  Lock,
} from 'lucide-react';
import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import { useAuth } from '../../contexts/AuthContext';
import { biometricAuthService, isPasskeyGateRequired } from '../../lib/biometricAuthService';
import { GlassButton } from '@/components/liquid-glass';

type GateMode = 'passkey' | 'backup_code' | 'lost_device';

export default function PasskeyPendingGate() {
  const {
    session,
    user,
    passkeyStatus,
    passkeySnapshot,
    passkeyCheckError,
    recheckPasskeyStatus,
    signOut,
  } = useAuth();

  const [mode, setMode] = useState<GateMode>('passkey');
  const [prefetchedOptions, setPrefetchedOptions] =
    useState<PublicKeyCredentialRequestOptionsJSON | null>(null);
  const [loadingOptions, setLoadingOptions] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  // Backup code state
  const [backupCode, setBackupCode] = useState('');

  // Lost device recovery state
  const [recoveryPassword, setRecoveryPassword] = useState('');
  const [recoveryOtp, setRecoveryOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpSending, setOtpSending] = useState(false);

  const gateActive = isPasskeyGateRequired(passkeySnapshot);

  const loadLoginOptions = useCallback(async () => {
    if (!session?.access_token || passkeyStatus !== 'pending_passkey' || !gateActive) return;
    setLoadingOptions(true);
    try {
      const opts = await biometricAuthService.fetchAuthenticationOptions(
        'login',
        undefined,
        session.access_token
      );
      setPrefetchedOptions(opts);
    } catch (err: any) {
      setPrefetchedOptions(null);
      setErrorMsg(err?.message || 'পাসকি চ্যালেঞ্জ লোড করা যায়নি।');
    } finally {
      setLoadingOptions(false);
    }
  }, [session?.access_token, passkeyStatus, gateActive]);

  useEffect(() => {
    if (passkeyStatus === 'pending_passkey' && gateActive) {
      void loadLoginOptions();
    }
  }, [passkeyStatus, gateActive, loadLoginOptions]);

  const handlePasskeyVerify = async () => {
    if (!session?.access_token || busy) return;
    setErrorMsg('');
    setInfoMsg('');
    setBusy(true);
    try {
      if (prefetchedOptions) {
        // Trigger navigator.credentials.get immediately within tap gesture
        await biometricAuthService.authenticateWithOptions(
          prefetchedOptions,
          'login',
          undefined,
          session.access_token
        );
      } else {
        await biometricAuthService.authenticatePasskey('login', undefined, session.access_token);
      }
      await recheckPasskeyStatus();
    } catch (err: any) {
      setErrorMsg(err?.message || 'পাসকি যাচাই সম্পন্ন করা যায়নি।');
      // Refresh single-use challenge after failed/cancelled attempt
      setPrefetchedOptions(null);
      void loadLoginOptions();
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyBackupCode = async (e: FormEvent) => {
    e.preventDefault();
    if (!backupCode.trim() || busy || !session?.access_token) return;
    setErrorMsg('');
    setInfoMsg('');
    setBusy(true);
    try {
      await biometricAuthService.verifyBackupCode(backupCode.trim(), session.access_token);
      await recheckPasskeyStatus();
    } catch (err: any) {
      setErrorMsg(err?.message || 'ব্যাকআপ কোড যাচাই ব্যর্থ হয়েছে।');
    } finally {
      setBusy(false);
    }
  };

  const handleSendRecoveryOtp = async () => {
    setErrorMsg('');
    setInfoMsg('');
    setOtpSending(true);
    try {
      await biometricAuthService.sendReauthOtp();
      setOtpSent(true);
      setInfoMsg('আপনার নিবন্ধিত ইমেইলে ৬ সংখ্যার ভেরিফিকেশন কোড পাঠানো হয়েছে।');
    } catch (err: any) {
      setErrorMsg(err?.message || 'ইমেইলে কোড পাঠানো যায়নি।');
    } finally {
      setOtpSending(false);
    }
  };

  const handleSubmitRecovery = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');
    if (!recoveryPassword || !recoveryOtp.trim()) {
      setErrorMsg('পাসওয়ার্ড এবং ইমেইল ওটিপি উভয়ই প্রদান করুন।');
      return;
    }
    setBusy(true);
    try {
      const rec = await biometricAuthService.requestLostDeviceRecovery({
        password: recoveryPassword,
        otpCode: recoveryOtp.trim(),
      });
      setInfoMsg(
        `রিকভারি অনুরোধ গৃহীত হয়েছে (${new Date(rec.cooling_until).toLocaleString('bn-BD')})। নিরাপত্তার জন্য সকল সেশন লগআউট হচ্ছে...`
      );
      setTimeout(() => {
        void signOut();
      }, 2200);
    } catch (err: any) {
      setErrorMsg(err?.message || 'রিকভারি অনুরোধ জমা দেওয়া যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteRecovery = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');
    if (!recoveryPassword || !recoveryOtp.trim()) {
      setErrorMsg('পাসওয়ার্ড এবং ইমেইল ওটিপি উভয়ই প্রদান করুন।');
      return;
    }
    setBusy(true);
    try {
      await biometricAuthService.completeLostDeviceRecovery({
        password: recoveryPassword,
        otpCode: recoveryOtp.trim(),
      });
      await recheckPasskeyStatus();
    } catch (err: any) {
      setErrorMsg(err?.message || 'রিকভারি সম্পন্ন করা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const coolingDate = passkeySnapshot?.recoveryRequest?.cooling_until
    ? new Date(passkeySnapshot.recoveryRequest.cooling_until)
    : null;
  const coolingElapsed = coolingDate ? Date.now() >= coolingDate.getTime() : false;

  if (passkeyStatus !== 'pending_passkey' || !gateActive) {
    return null;
  }

  return (
    <div className="min-h-screen bg-[#fafaf9] dark:bg-[#09090b] flex flex-col items-center justify-center p-4 transition-colors duration-200">
      <Helmet>
        <title>পাসকি যাচাইকরণ | BexoBD Dropshipping</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>

      <div className="w-full max-w-md bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-5 text-zinc-900 dark:text-zinc-100">
        <div className="text-center space-y-2">
          <div className="w-12 h-12 mx-auto rounded-xl bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-400 flex items-center justify-center">
            {mode === 'passkey' ? (
              <Fingerprint className="w-6 h-6" strokeWidth={1.5} />
            ) : mode === 'backup_code' ? (
              <KeyRound className="w-6 h-6" strokeWidth={1.5} />
            ) : (
              <ShieldAlert className="w-6 h-6" strokeWidth={1.5} />
            )}
          </div>
          <h1 className="text-lg sm:text-xl font-bold text-zinc-900 dark:text-zinc-50">
            {mode === 'passkey'
              ? 'পাসকি দিয়ে সাইন-ইন নিশ্চিত করুন'
              : mode === 'backup_code'
              ? 'ব্যাকআপ কোড দিয়ে প্রবেশ করুন'
              : 'ডিভাইস হারানো গেলে রিকভারি'}
          </h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
            {user?.email ? `${user.email} অ্যাকাউন্টের জন্য` : 'আপনার অ্যাকাউন্টের জন্য'} পাসকি স্টেপ-আপ ভেরিফিকেশন সম্পন্ন না হওয়া পর্যন্ত ড্যাশবোর্ড লক থাকবে।
          </p>
        </div>

        {(errorMsg || passkeyCheckError) && (
          <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-[10px] flex items-start gap-2 text-xs text-rose-700 dark:text-rose-300">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.5} />
            <span>{errorMsg || passkeyCheckError}</span>
          </div>
        )}

        {infoMsg && (
          <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-[10px] flex items-start gap-2 text-xs text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.5} />
            <span>{infoMsg}</span>
          </div>
        )}

        {passkeySnapshot?.recoveryRequest && (
          <div className="p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 rounded-[10px] text-xs text-amber-800 dark:text-amber-200 space-y-1">
            <div className="flex items-center gap-1.5 font-bold">
              <Clock className="w-4 h-4 shrink-0" strokeWidth={1.5} />
              <span>লস্ট-ডিভাইস রিকভারি সক্রিয়</span>
            </div>
            <p>
              কুলিং শেষ হবে:{' '}
              <span className="font-semibold">
                {coolingDate ? coolingDate.toLocaleString('bn-BD') : ''}
              </span>
            </p>
          </div>
        )}

        {gateActive && mode === 'passkey' && (
          <div className="space-y-3">
            <GlassButton
              type="button"
              onClick={handlePasskeyVerify}
              disabled={busy || loadingOptions}
              className="w-full py-3 px-4 bg-[#c2410c] hover:bg-[#9a3412] disabled:opacity-50 text-white font-semibold text-sm rounded-[10px] flex items-center justify-center gap-2 cursor-pointer transition-colors"
             material="tinted" tint={0.5}>
              {busy ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                  <span>পাসকি যাচাই হচ্ছে...</span>
                </>
              ) : loadingOptions ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                  <span>প্রস্তুত হচ্ছে...</span>
                </>
              ) : (
                <>
                  <Fingerprint className="w-4 h-4" strokeWidth={1.5} />
                  <span>পাসকি দিয়ে যাচাই করুন</span>
                </>
              )}
            </GlassButton>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1">
              <GlassButton
                type="button"
                onClick={() => {
                  setErrorMsg('');
                  setInfoMsg('');
                  setMode('backup_code');
                }}
                className="text-[#c2410c] dark:text-orange-400 font-semibold hover:underline cursor-pointer"
               tint={0.5}>
                ব্যাকআপ কোড ব্যবহার করুন
              </GlassButton>
              <GlassButton
                type="button"
                onClick={() => {
                  setErrorMsg('');
                  setInfoMsg('');
                  setMode('lost_device');
                }}
                className="text-zinc-600 dark:text-zinc-400 font-semibold hover:underline cursor-pointer"
               tint={0.5}>
                ডিভাইস হারিয়েছে?
              </GlassButton>
            </div>
          </div>
        )}

        {gateActive && mode === 'backup_code' && (
          <form onSubmit={handleVerifyBackupCode} className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                ৮-অক্ষরের এককালীন ব্যাকআপ কোড (যেমন: ABCD-2345)
              </label>
              <input
                type="text"
                value={backupCode}
                onChange={(e) => setBackupCode(e.target.value.toUpperCase())}
                placeholder="XXXX-XXXX"
                className="w-full px-3.5 py-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] font-mono text-sm text-center tracking-widest focus:outline-none focus:border-[#c2410c]"
                required
              />
            </div>

            <GlassButton
              type="submit"
              disabled={busy || !backupCode.trim()}
              className="w-full py-2.5 px-4 bg-[#c2410c] hover:bg-[#9a3412] disabled:opacity-50 text-white font-semibold text-sm rounded-[10px] cursor-pointer transition-colors"
             material="tinted" tint={0.5}>
              {busy ? 'যাচাই হচ্ছে...' : 'ব্যাকআপ কোড যাচাই করুন'}
            </GlassButton>

            <div className="flex items-center justify-between text-xs pt-1">
              <GlassButton
                type="button"
                onClick={() => {
                  setErrorMsg('');
                  setMode('passkey');
                }}
                className="text-zinc-600 dark:text-zinc-400 font-semibold hover:underline cursor-pointer"
               tint={0.5}>
                ← পাসকিতে ফিরে যান
              </GlassButton>
              <GlassButton
                type="button"
                onClick={() => {
                  setErrorMsg('');
                  setMode('lost_device');
                }}
                className="text-[#c2410c] dark:text-orange-400 font-semibold hover:underline cursor-pointer"
               tint={0.5}>
                লস্ট-ডিভাইস রিকভারি
              </GlassButton>
            </div>
          </form>
        )}

        {gateActive && mode === 'lost_device' && (
          <form
            onSubmit={coolingElapsed ? handleCompleteRecovery : handleSubmitRecovery}
            className="space-y-3"
          >
            <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
              {coolingElapsed
                ? 'কুলিং পিরিয়ড শেষ হয়েছে। পাসওয়ার্ড ও ইমেইল ওটিপি যাচাই করে পুরনো পাসকি রিসেট করুন।'
                : 'ডিভাইস হারিয়ে গেলে অ্যাকাউন্ট পাসওয়ার্ড ও ইমেইল ওটিপি দিন। সকল সেশন লগআউট হবে এবং ২৪ ঘণ্টা কুলিংয়ের পর পাসকি রিসেট করা যাবে।'}
            </p>

            <div className="relative">
              <Lock className="w-4 h-4 text-zinc-400 absolute left-3 top-3" strokeWidth={1.5} />
              <input
                type="password"
                value={recoveryPassword}
                onChange={(e) => setRecoveryPassword(e.target.value)}
                placeholder="অ্যাকাউন্ট পাসওয়ার্ড"
                className="w-full pl-9 pr-3 py-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs sm:text-sm focus:outline-none focus:border-[#c2410c]"
                required
              />
            </div>

            <div className="flex gap-2">
              <div className="relative flex-1">
                <Mail className="w-4 h-4 text-zinc-400 absolute left-3 top-3" strokeWidth={1.5} />
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={recoveryOtp}
                  onChange={(e) => setRecoveryOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="৬ সংখ্যার ইমেইল ওটিপি"
                  className="w-full pl-9 pr-3 py-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs sm:text-sm font-mono focus:outline-none focus:border-[#c2410c]"
                  required
                />
              </div>
              <GlassButton
                type="button"
                onClick={handleSendRecoveryOtp}
                disabled={otpSending}
                className="px-3 py-2.5 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 text-xs font-semibold rounded-[10px] shrink-0 cursor-pointer"
               material="tinted" tint={0.5}>
                {otpSending ? 'পাঠানো হচ্ছে...' : otpSent ? 'পুনরায় কোড' : 'ওটিপি পাঠান'}
              </GlassButton>
            </div>

            <GlassButton
              type="submit"
              disabled={busy}
              className="w-full py-2.5 px-4 bg-[#c2410c] hover:bg-[#9a3412] disabled:opacity-50 text-white font-semibold text-sm rounded-[10px] cursor-pointer transition-colors"
             material="tinted" tint={0.5}>
              {busy
                ? 'প্রসেস হচ্ছে...'
                : coolingElapsed
                ? 'পাসকি রিসেট সম্পন্ন করুন'
                : '২৪ ঘণ্টার রিকভারি শুরু করুন'}
            </GlassButton>

            <GlassButton
              type="button"
              onClick={() => {
                setErrorMsg('');
                setMode('passkey');
              }}
              className="w-full text-center text-xs font-semibold text-zinc-500 hover:underline cursor-pointer"
             tint={0.5}>
              ← পাসকিতে ফিরে যান
            </GlassButton>
          </form>
        )}

        <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800">
          <GlassButton
            type="button"
            onClick={() => void signOut()}
            className="w-full py-2.5 px-4 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
           material="tinted" tint={0.5}>
            <LogOut className="w-4 h-4" strokeWidth={1.5} />
            <span>সাইন-আউট করুন</span>
          </GlassButton>
        </div>
      </div>
    </div>
  );
}
