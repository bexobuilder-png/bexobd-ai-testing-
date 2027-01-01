import React, { useState, useEffect, useRef, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Clock,
  Delete,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck
} from 'lucide-react';
import { supabase, getFriendlyAuthErrorMessage } from '../../lib/supabase';
import type { PayoutAccount } from '../../lib/payoutAccountService';
import { notifyChangeEvent } from '../../lib/changeNotificationService';
import MethodEmblem from '../payout/MethodEmblem';
import { GlassButton } from '@/components/liquid-glass';

interface MethodDisplayMeta {
  key: string;
  title: string;
  shortName: string;
  iconKey?: string;
  logoUrl?: string;
  brandColor?: string;
}

interface WithdrawSecurityStepProps {
  userId: string;
  userEmail: string;
  storedPinHash: string;
  selectedAccount: PayoutAccount;
  methodMeta: MethodDisplayMeta;
  amount: number;
  hasActivePasskeys: boolean;
  passkeyBusy?: boolean;
  passkeyOptionsReady?: boolean;
  isBiometricAvailable: boolean;
  hashPin: (userId: string, pin: string) => Promise<string>;
  onSuccess: () => void;
  onPinUpdated: (newHash: string) => void;
  onOpenBiometric: () => void;
  onBack: () => void;
  onError: (msg: string) => void;
}

type SecurityMode =
  | 'setup_pin'
  | 'verify_pin'
  | 'forgot_send_otp'
  | 'forgot_verify_otp'
  | 'forgot_new_pin'
  | 'forgot_password_reset';

function maskEmail(email: string): string {
  const parts = email.split('@');
  if (parts.length !== 2) return email;
  const local = parts[0];
  const domain = parts[1];
  if (local.length <= 2) return `${local[0] || '*'}***@${domain}`;
  return `${local.slice(0, 2)}${'*'.repeat(Math.min(5, local.length - 2))}@${domain}`;
}

export default function WithdrawSecurityStep({
  userId,
  userEmail,
  storedPinHash,
  selectedAccount,
  methodMeta,
  amount,
  hasActivePasskeys,
  passkeyBusy = false,
  passkeyOptionsReady = false,
  isBiometricAvailable,
  hashPin,
  onSuccess,
  onPinUpdated,
  onOpenBiometric,
  onBack,
  onError
}: WithdrawSecurityStepProps) {
  const [mode, setMode] = useState<SecurityMode>(() =>
    storedPinHash ? 'verify_pin' : 'setup_pin'
  );

  // PIN states
  const [pinInput, setPinInput] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [activeField, setActiveField] = useState<'new' | 'confirm'>('new');
  const [showText, setShowText] = useState(false);
  const [busy, setBusy] = useState(false);

  // Gmail OTP Forgot PIN states
  const [otpDigits, setOtpDigits] = useState(['', '', '', '', '', '']);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [infoNotice, setInfoNotice] = useState('');
  const otpRefs = useRef<(HTMLInputElement | null)[]>([]);

  // Account Password Reset fallback state
  const [accountPassword, setAccountPassword] = useState('');

  // Sync initial mode if storedPinHash changes dynamically
  useEffect(() => {
    if (
      !storedPinHash &&
      mode === 'verify_pin'
    ) {
      setMode('setup_pin');
    }
  }, [storedPinHash]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setTimeout(() => setResendCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [resendCooldown]);

  useEffect(() => {
    if (mode === 'forgot_verify_otp') {
      setTimeout(() => otpRefs.current[0]?.focus(), 100);
    }
  }, [mode]);

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  // Keypad press helper (supports verify_pin, setup_pin, forgot_new_pin)
  const handleKeypadDigit = (digit: string) => {
    onError('');
    if (mode === 'verify_pin') {
      if (pinInput.length < 16) setPinInput((p) => p + digit);
      return;
    }
    if (mode === 'setup_pin' || mode === 'forgot_new_pin') {
      if (activeField === 'new') {
        if (newPin.length < 6) {
          const next = newPin + digit;
          setNewPin(next);
          if (next.length === 4 && confirmPin.length === 0) {
            // Let user add up to 6 or tap confirm field directly
          }
        }
      } else if (confirmPin.length < 6) {
        setConfirmPin((p) => p + digit);
      }
    }
  };

  const handleKeypadBackspace = () => {
    onError('');
    if (mode === 'verify_pin') {
      setPinInput((p) => p.slice(0, -1));
      return;
    }
    if (mode === 'setup_pin' || mode === 'forgot_new_pin') {
      if (activeField === 'new') {
        setNewPin((p) => p.slice(0, -1));
      } else {
        setConfirmPin((p) => p.slice(0, -1));
      }
    }
  };

  const handleKeypadClear = () => {
    onError('');
    if (mode === 'verify_pin') {
      setPinInput('');
      return;
    }
    if (mode === 'setup_pin' || mode === 'forgot_new_pin') {
      if (activeField === 'new') setNewPin('');
      else setConfirmPin('');
    }
  };

  // Save newly created / reset 4-6 digit Withdraw PIN to Supabase user_metadata
  const saveWithdrawPin = async (pinToSave: string) => {
    const hash = await hashPin(userId, pinToSave);
    const { error } = await supabase.auth.updateUser({
      data: { withdraw_pin_hash: hash }
    });
    if (error) throw error;
    const action = !storedPinHash ? 'set' : mode === 'forgot_new_pin' ? 'reset' : 'changed';
    void notifyChangeEvent({
      eventType: 'withdraw_pin_changed',
      metadata: { action },
    });
    onPinUpdated(hash);
    onSuccess();
  };

  // Mode A: First-time PIN Setup
  const handleSetupPinSubmit = async (e: FormEvent) => {
    e.preventDefault();
    onError('');
    const p1 = newPin.trim();
    const p2 = confirmPin.trim();

    if (!/^\d{4,6}$/.test(p1)) {
      onError('অনুগ্রহ করে ৪ থেকে ৬ ডিজিটের সংখ্যা দিয়ে পিন তৈরি করুন।');
      return;
    }
    if (p1 !== p2) {
      onError('দুইবার দেওয়া পিন মেলেনি। অনুগ্রহ করে একই পিন লিখুন।');
      return;
    }

    try {
      setBusy(true);
      await saveWithdrawPin(p1);
    } catch (err: any) {
      onError(err?.message || 'উত্তোলন পিন সংরক্ষণ করা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  // Mode B: Verify PIN or Account Password
  const handleVerifyPinSubmit = async (e: FormEvent) => {
    e.preventDefault();
    onError('');
    const val = pinInput.trim();
    if (!val) {
      onError('অনুগ্রহ করে আপনার উত্তোলন পিন লিখুন।');
      return;
    }

    try {
      setBusy(true);
      // 1. Check hashed Withdraw PIN
      if (/^\d{4,6}$/.test(val) && storedPinHash) {
        const computed = await hashPin(userId, val);
        if (computed === storedPinHash) {
          onSuccess();
          return;
        }
      }

      // 2. Also allow matching account login password if entered
      if (userEmail) {
        const { error: authErr } = await supabase.auth.signInWithPassword({
          email: userEmail,
          password: val
        });
        if (!authErr) {
          onSuccess();
          return;
        }
      }

      onError('পিন বা পাসওয়ার্ড সঠিক নয়। ভুলে গেলে নিচে "পিন ভুলে গেছেন?" বাটনে ক্লিক করুন।');
    } finally {
      setBusy(false);
    }
  };

  // Mode C1: Send Real OTP to Registered Gmail via Supabase Auth
  const handleSendGmailOtp = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    onError('');
    setInfoNotice('');

    const cleanEmail = userEmail.trim().toLowerCase();
    if (!cleanEmail) {
      onError('আপনার অ্যাকাউন্টে কোনো ইমেইল যুক্ত নেই। অনুগ্রহ করে অ্যাকাউন্ট পাসওয়ার্ড দিয়ে রিসেট করুন।');
      return;
    }

    try {
      setBusy(true);
      const { error } = await supabase.auth.signInWithOtp({
        email: cleanEmail,
        options: {
          shouldCreateUser: false
        }
      });

      if (error) {
        onError(getFriendlyAuthErrorMessage(error));
        return;
      }

      setOtpDigits(['', '', '', '', '', '']);
      setResendCooldown(90);
      setInfoNotice(`আপনার জিমেইল (${maskEmail(cleanEmail)})-এ ৬ সংখ্যার ভেরিফিকেশন কোড পাঠানো হয়েছে।`);
      setMode('forgot_verify_otp');
    } catch (err: any) {
      onError(getFriendlyAuthErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  // OTP Box handlers
  const handleOtpDigitChange = (idx: number, val: string) => {
    const clean = val.replace(/\D/g, '').slice(-1);
    const next = [...otpDigits];
    next[idx] = clean;
    setOtpDigits(next);
    onError('');
    if (clean && idx < 5) {
      otpRefs.current[idx + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (idx: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otpDigits[idx] && idx > 0) {
      otpRefs.current[idx - 1]?.focus();
    }
  };

  const handleOtpPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    const next = ['', '', '', '', '', ''];
    pasted.split('').forEach((c, i) => {
      if (i < 6) next[i] = c;
    });
    setOtpDigits(next);
    otpRefs.current[Math.min(pasted.length, 5)]?.focus();
  };

  // Mode C2: Verify 6-Digit Gmail OTP with Supabase Auth
  const handleVerifyGmailOtp = async (e: FormEvent) => {
    e.preventDefault();
    onError('');
    setInfoNotice('');

    const token = otpDigits.join('').trim();
    if (token.length < 6) {
      onError('দয়া করে ৬ সংখ্যার সম্পূর্ণ ভেরিফিকেশন কোডটি লিখুন।');
      return;
    }

    const cleanEmail = userEmail.trim().toLowerCase();
    try {
      setBusy(true);
      let { error } = await supabase.auth.verifyOtp({
        email: cleanEmail,
        token,
        type: 'email'
      });

      if (error) {
        const res2 = await supabase.auth.verifyOtp({
          email: cleanEmail,
          token,
          type: 'magiclink'
        });
        if (!res2.error) error = null;
      }

      if (error) {
        onError(getFriendlyAuthErrorMessage(error));
        return;
      }

      setNewPin('');
      setConfirmPin('');
      setActiveField('new');
      setInfoNotice('জিমেইল কোড যাচাই সম্পন্ন হয়েছে। এখন নতুন ৪–৬ সংখ্যার উত্তোলন পিন সেট করুন।');
      setMode('forgot_new_pin');
    } catch (err: any) {
      onError(getFriendlyAuthErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  // Mode C3: Set New PIN after Gmail OTP Verification
  const handleSaveResetPinSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await handleSetupPinSubmit(e);
  };

  // Mode D: Account Password Reset fallback
  const handlePasswordResetSubmit = async (e: FormEvent) => {
    e.preventDefault();
    onError('');

    if (!userEmail) {
      onError('অ্যাকাউন্ট ইমেইল পাওয়া যায়নি।');
      return;
    }
    if (!accountPassword) {
      onError('আপনার অ্যাকাউন্ট লগইন পাসওয়ার্ড লিখুন।');
      return;
    }
    if (!/^\d{4,6}$/.test(newPin.trim()) || newPin.trim() !== confirmPin.trim()) {
      onError('নতুন ৪–৬ সংখ্যার পিন দুইবার সঠিকভাবে লিখুন।');
      return;
    }

    try {
      setBusy(true);
      const { error: authErr } = await supabase.auth.signInWithPassword({
        email: userEmail,
        password: accountPassword
      });
      if (authErr) {
        onError('অ্যাকাউন্ট লগইন পাসওয়ার্ড সঠিক নয়।');
        return;
      }
      await saveWithdrawPin(newPin.trim());
    } catch (err: any) {
      onError(err?.message || 'পিন রিসেট করতে সমস্যা হয়েছে।');
    } finally {
      setBusy(false);
    }
  };

  const showNumericKeypad =
    !hasActivePasskeys &&
    (mode === 'verify_pin' || mode === 'setup_pin' || mode === 'forgot_new_pin');

  return (
    <div className="p-4 sm:p-6 space-y-4">
      {/* Security Shield Header */}
      <div className="text-center space-y-2">
        <div className="w-12 h-12 rounded-xl bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-400 flex items-center justify-center mx-auto">
          {hasActivePasskeys ? (
            <Fingerprint className="w-5 h-5" strokeWidth={1.5} />
          ) : mode.startsWith('forgot_') ? (
            <KeyRound className="w-5 h-5" strokeWidth={1.5} />
          ) : (
            <ShieldCheck className="w-5 h-5" strokeWidth={1.5} />
          )}
        </div>

        <h2 className="text-lg sm:text-xl font-bold text-zinc-900 dark:text-zinc-100">
          {hasActivePasskeys
            ? 'পাসকি দিয়ে উত্তোলন যাচাই করুন'
            : mode === 'setup_pin'
            ? 'উত্তোলন পিন সেট করুন'
            : mode === 'forgot_send_otp' || mode === 'forgot_verify_otp'
            ? 'জিমেইল ভেরিফিকেশন'
            : mode === 'forgot_new_pin' || mode === 'forgot_password_reset'
            ? 'নতুন পিন সেট করুন'
            : 'নিরাপত্তা যাচাই করুন'}
        </h2>
        <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400">
          {hasActivePasskeys
            ? 'আপনার অ্যাকাউন্টে পাসকি চালু রয়েছে। উত্তোলন সম্পন্ন করতে প্রতিটি অনুরোধে পাসকি যাচাই আবশ্যক।'
            : mode === 'setup_pin'
            ? 'প্রথমবার নিরাপদ উত্তোলনের জন্য আপনার ৪–৬ সংখ্যার পিন তৈরি করুন।'
            : mode === 'forgot_send_otp'
            ? 'পিন রিসেট করতে আপনার নিবন্ধিত জিমেইলে ভেরিফিকেশন কোড পাঠানো হবে।'
            : mode === 'forgot_verify_otp'
            ? 'আপনার জিমেইল ইনবক্স থেকে ৬ সংখ্যার কোডটি নিচে লিখুন।'
            : mode === 'forgot_new_pin'
            ? 'আপনার অ্যাকাউন্টের জন্য নতুন ৪–৬ সংখ্যার উত্তোলন পিন দিন।'
            : mode === 'forgot_password_reset'
            ? 'লগইন পাসওয়ার্ড যাচাই করে নতুন উত্তোলন পিন সেট করুন।'
            : 'আপনার টাকা উত্তোলন করতে পিন / পাসওয়ার্ড লিখুন।'}
        </p>
      </div>

      {/* Selected Method + Amount Summary Card */}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 p-3.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <MethodEmblem
            method={selectedAccount.account_type}
            iconKey={methodMeta.iconKey}
            logoUrl={methodMeta.logoUrl}
            brandColor={methodMeta.brandColor}
            size="md"
          />
          <div className="min-w-0">
            <div className="text-sm font-bold text-zinc-900 dark:text-zinc-100 truncate">
              {methodMeta.title}
            </div>
            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
              {selectedAccount.account_subtype || 'পার্সোনাল'}
            </div>
          </div>
        </div>

        <div className="text-right shrink-0 border-l border-zinc-200 dark:border-zinc-800 pl-3">
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
            উত্তোলনের পরিমাণ
          </div>
          <div className="text-base sm:text-lg font-bold text-[#c2410c] dark:text-orange-400 tabular-nums">
            ৳ {amount.toLocaleString('en-US')}
          </div>
          <div className="text-[11px] text-zinc-600 dark:text-zinc-300 font-mono tabular-nums">
            {selectedAccount.account_number}
          </div>
        </div>
      </div>

      {/* Helpful Info Banner */}
      {infoNotice && (
        <div className="p-3 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed">
          {infoNotice}
        </div>
      )}

      {/* ================================================================ */}
      {/* ACTIVE PASSKEY MODE: SERVER-VERIFIED PASSKEY REQUIRED (NO PIN)   */}
      {/* ================================================================ */}
      {hasActivePasskeys && (
        <div className="space-y-3 pt-1">
          <GlassButton
            type="button"
            disabled={passkeyBusy}
            onClick={onOpenBiometric}
            className="w-full py-3 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] disabled:opacity-50 text-white font-semibold text-sm transition-colors cursor-pointer flex items-center justify-center gap-2"
           material="tinted" tint={0.5}>
            <Fingerprint className="w-4 h-4" strokeWidth={1.5} />
            <span>
              {passkeyBusy
                ? 'পাসকি যাচাই করা হচ্ছে...'
                : passkeyOptionsReady
                ? 'পাসকি / ফিঙ্গারপ্রিন্ট দিয়ে যাচাই করুন'
                : 'পাসকি চ্যালেঞ্জ প্রস্তুত হচ্ছে...'}
            </span>
          </GlassButton>
          <p className="text-[11px] text-center text-zinc-500 dark:text-zinc-400 leading-relaxed">
            নিরাপত্তার স্বার্থে পাসকি চালু থাকলে প্রতিবার টাকা উত্তোলনে নতুন এককালীন পাসকি অনুমোদন বাধ্যতামূলক।
          </p>
        </div>
      )}

      {/* ================================================================ */}
      {/* MODE: SETUP FIRST PIN OR SET NEW RESET PIN                       */}
      {/* ================================================================ */}
      {!hasActivePasskeys && (mode === 'setup_pin' || mode === 'forgot_new_pin') && (
        <form
          onSubmit={mode === 'setup_pin' ? handleSetupPinSubmit : handleSaveResetPinSubmit}
          className="space-y-3"
        >
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                নতুন পিন লিখুন (৪–৬ সংখ্যা)
              </label>
              <GlassButton
                type="button"
                onClick={() => setShowText((s) => !s)}
                className="text-[11px] font-semibold text-[#c2410c] dark:text-orange-400 flex items-center gap-1 cursor-pointer"
               tint={0.5}>
                {showText ? <EyeOff className="w-3.5 h-3.5" strokeWidth={1.5} /> : <Eye className="w-3.5 h-3.5" strokeWidth={1.5} />}
                <span>{showText ? 'লুকান' : 'দেখুন'}</span>
              </GlassButton>
            </div>
            <div className="relative">
              <Lock className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" strokeWidth={1.5} />
              <input
                type={showText ? 'text' : 'password'}
                inputMode="numeric"
                maxLength={6}
                required
                placeholder="••••"
                value={newPin}
                onFocus={() => setActiveField('new')}
                onChange={(e) => {
                  setActiveField('new');
                  setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6));
                  onError('');
                }}
                className={`w-full pl-10 pr-4 py-2.5 rounded-[10px] border bg-white dark:bg-[#111113] text-base font-bold tracking-[0.3em] text-zinc-900 dark:text-zinc-100 focus:outline-none tabular-nums ${
                  activeField === 'new'
                    ? 'border-[#c2410c] ring-2 ring-[#c2410c]/15'
                    : 'border-zinc-200 dark:border-zinc-800'
                }`}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
              পিন নিশ্চিত করুন
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" strokeWidth={1.5} />
              <input
                type={showText ? 'text' : 'password'}
                inputMode="numeric"
                maxLength={6}
                required
                placeholder="••••"
                value={confirmPin}
                onFocus={() => setActiveField('confirm')}
                onChange={(e) => {
                  setActiveField('confirm');
                  setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 6));
                  onError('');
                }}
                className={`w-full pl-10 pr-4 py-2.5 rounded-[10px] border bg-white dark:bg-[#111113] text-base font-bold tracking-[0.3em] text-zinc-900 dark:text-zinc-100 focus:outline-none tabular-nums ${
                  activeField === 'confirm'
                    ? 'border-[#c2410c] ring-2 ring-[#c2410c]/15'
                    : 'border-zinc-200 dark:border-zinc-800'
                }`}
              />
            </div>
          </div>

          <GlassButton
            type="submit"
            disabled={busy || newPin.length < 4 || confirmPin.length < 4}
            className="w-full py-2.5 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] disabled:opacity-45 disabled:cursor-not-allowed text-white font-semibold text-sm transition-colors cursor-pointer flex items-center justify-center gap-2"
           material="tinted" tint={0.5}>
            <span>{busy ? 'সংরক্ষণ হচ্ছে...' : 'পিন সেভ করুন ও এগিয়ে যান'}</span>
            <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
          </GlassButton>
        </form>
      )}

      {/* ================================================================ */}
      {/* MODE: VERIFY EXISTING PIN / PASSWORD                             */}
      {/* ================================================================ */}
      {!hasActivePasskeys && mode === 'verify_pin' && (
        <form onSubmit={handleVerifyPinSubmit} className="space-y-3">
          <div>
            <div className="relative">
              <Lock className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" strokeWidth={1.5} />
              <input
                type={showText ? 'text' : 'password'}
                required
                autoFocus
                placeholder="পাসওয়ার্ড / পিন লিখুন (৪–৬ সংখ্যা)"
                value={pinInput}
                onChange={(e) => {
                  setPinInput(e.target.value);
                  onError('');
                }}
                className="w-full pl-10 pr-11 py-2.5 rounded-[10px] border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-[#111113] text-base font-bold tracking-[0.2em] text-zinc-900 dark:text-zinc-100 placeholder:tracking-normal placeholder:font-normal placeholder:text-sm focus:outline-none focus:border-[#c2410c] focus:ring-2 focus:ring-[#c2410c]/15 tabular-nums"
              />
              <GlassButton
                type="button"
                onClick={() => setShowText((s) => !s)}
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 cursor-pointer"
                aria-label="পিন দেখুন বা লুকান"
               tint={0.5}>
                {showText ? <EyeOff className="w-4 h-4" strokeWidth={1.5} /> : <Eye className="w-4 h-4" strokeWidth={1.5} />}
              </GlassButton>
            </div>

            <div className="flex items-center justify-between gap-2 mt-1.5">
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                উত্তোলন পিন অথবা অ্যাকাউন্ট পাসওয়ার্ড দিন
              </span>
              <GlassButton
                type="button"
                onClick={() => {
                  onError('');
                  setInfoNotice('');
                  setMode('forgot_send_otp');
                }}
                className="text-xs font-semibold text-[#c2410c] dark:text-orange-400 hover:underline cursor-pointer shrink-0"
               tint={0.5}>
                পিন ভুলে গেছেন?
              </GlassButton>
            </div>
          </div>

          <GlassButton
            type="submit"
            disabled={busy || !pinInput.trim()}
            className="w-full py-2.5 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] disabled:opacity-45 disabled:cursor-not-allowed text-white font-semibold text-sm transition-colors cursor-pointer flex items-center justify-center gap-2"
           material="tinted" tint={0.5}>
            <span>{busy ? 'যাচাই হচ্ছে...' : 'যাচাই করুন'}</span>
            <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
          </GlassButton>
        </form>
      )}

      {/* ================================================================ */}
      {/* ON-SCREEN NUMERIC KEYPAD                                         */}
      {/* ================================================================ */}
      {showNumericKeypad && (
        <div className="grid grid-cols-3 gap-2 pt-1">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
            <GlassButton
              key={digit}
              type="button"
              onClick={() => handleKeypadDigit(digit)}
              className="h-11 rounded-[10px] border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 active:scale-[0.98] text-lg font-bold text-zinc-900 dark:text-zinc-100 transition-colors cursor-pointer tabular-nums"
             size="lg" material="tinted" tint={0.5}>
              {digit}
            </GlassButton>
          ))}
          <GlassButton
            type="button"
            onClick={handleKeypadBackspace}
            className="h-11 rounded-[10px] border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 active:scale-[0.98] flex items-center justify-center text-zinc-700 dark:text-zinc-200 transition-colors cursor-pointer"
            aria-label="মুছুন"
           size="lg" material="tinted" tint={0.5}>
            <Delete className="w-5 h-5" strokeWidth={1.5} />
          </GlassButton>
          <GlassButton
            type="button"
            onClick={() => handleKeypadDigit('0')}
            className="h-11 rounded-[10px] border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 active:scale-[0.98] text-lg font-bold text-zinc-900 dark:text-zinc-100 transition-colors cursor-pointer tabular-nums"
           size="lg" material="tinted" tint={0.5}>
            0
          </GlassButton>
          <GlassButton
            type="button"
            onClick={handleKeypadClear}
            className="h-11 rounded-[10px] border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 active:scale-[0.98] text-xs font-semibold text-zinc-700 dark:text-zinc-300 transition-colors cursor-pointer"
           size="lg" material="tinted" tint={0.5}>
            ক্লিয়ার
          </GlassButton>
        </div>
      )}

      {/* ================================================================ */}
      {/* MODE: FORGOT PIN STEP 1 -> SEND GMAIL OTP                        */}
      {/* ================================================================ */}
      {!hasActivePasskeys && mode === 'forgot_send_otp' && (
        <form onSubmit={handleSendGmailOtp} className="space-y-3.5">
          <div className="p-3.5 rounded-[10px] border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 flex items-center gap-3">
            <div className="w-10 h-10 rounded-[10px] bg-orange-50 dark:bg-orange-950/40 text-[#c2410c] flex items-center justify-center shrink-0">
              <Mail className="w-5 h-5" strokeWidth={1.5} />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                নিবন্ধিত জিমেইল ঠিকানা
              </div>
              <div className="text-sm font-bold text-zinc-900 dark:text-zinc-100 truncate">
                {userEmail ? maskEmail(userEmail) : 'ইমেইল যুক্ত নেই'}
              </div>
            </div>
          </div>

          <GlassButton
            type="submit"
            disabled={busy || !userEmail}
            className="w-full py-2.5 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] disabled:opacity-45 text-white font-semibold text-sm transition-colors cursor-pointer flex items-center justify-center gap-2"
           material="tinted" tint={0.5}>
            <span>{busy ? 'কোড পাঠানো হচ্ছে...' : 'জিমেইলে ভেরিফিকেশন কোড পাঠান'}</span>
            <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
          </GlassButton>

          <div className="flex items-center justify-between gap-2 text-xs pt-1">
            <GlassButton
              type="button"
              onClick={() => {
                onError('');
                setMode('verify_pin');
              }}
              className="text-zinc-600 dark:text-zinc-400 font-semibold hover:underline cursor-pointer"
             tint={0.5}>
              পিন মনে আছে? ফিরে যান
            </GlassButton>
            <GlassButton
              type="button"
              onClick={() => {
                onError('');
                setNewPin('');
                setConfirmPin('');
                setAccountPassword('');
                setMode('forgot_password_reset');
              }}
              className="text-[#c2410c] dark:text-orange-400 font-semibold hover:underline cursor-pointer"
             tint={0.5}>
              লগইন পাসওয়ার্ড দিয়ে রিসেট
            </GlassButton>
          </div>
        </form>
      )}

      {/* ================================================================ */}
      {/* MODE: FORGOT PIN STEP 2 -> VERIFY 6-DIGIT GMAIL OTP              */}
      {/* ================================================================ */}
      {!hasActivePasskeys && mode === 'forgot_verify_otp' && (
        <form onSubmit={handleVerifyGmailOtp} className="space-y-4">
          <div className="flex justify-center gap-2" onPaste={handleOtpPaste}>
            {otpDigits.map((d, idx) => (
              <input
                key={idx}
                ref={(el) => {
                  otpRefs.current[idx] = el;
                }}
                type="text"
                inputMode="numeric"
                maxLength={1}
                value={d}
                placeholder="0"
                onChange={(e) => handleOtpDigitChange(idx, e.target.value)}
                onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                className="w-11 h-12 text-center text-lg font-bold rounded-[10px] border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-[#111113] text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c] focus:ring-2 focus:ring-[#c2410c]/15 tabular-nums"
                autoComplete="one-time-code"
              />
            ))}
          </div>

          <div className="flex items-center justify-center gap-2 text-xs text-zinc-600 dark:text-zinc-400">
            <Clock className="w-3.5 h-3.5 text-[#c2410c]" strokeWidth={1.5} />
            {resendCooldown > 0 ? (
              <span className="tabular-nums">
                পুনরায় কোড পাঠাতে <strong className="text-[#c2410c]">{formatTimer(resendCooldown)}</strong> অপেক্ষা করুন
              </span>
            ) : (
              <GlassButton
                type="button"
                disabled={busy}
                onClick={() => handleSendGmailOtp()}
                className="text-[#c2410c] dark:text-orange-400 font-semibold hover:underline cursor-pointer"
               tint={0.5}>
                পুনরায় কোড পাঠান
              </GlassButton>
            )}
          </div>

          <GlassButton
            type="submit"
            disabled={busy || otpDigits.join('').length < 6}
            className="w-full py-2.5 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] disabled:opacity-45 text-white font-semibold text-sm transition-colors cursor-pointer flex items-center justify-center gap-2"
           material="tinted" tint={0.5}>
            <span>{busy ? 'যাচাই হচ্ছে...' : 'কোড যাচাই করুন'}</span>
            <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
          </GlassButton>

          <GlassButton
            type="button"
            onClick={() => {
              onError('');
              setMode('forgot_send_otp');
            }}
            className="w-full text-center text-xs font-semibold text-zinc-500 dark:text-zinc-400 hover:underline cursor-pointer"
           tint={0.5}>
            পেছনে যান
          </GlassButton>
        </form>
      )}

      {/* ================================================================ */}
      {/* MODE: ACCOUNT PASSWORD FALLBACK RESET                            */}
      {/* ================================================================ */}
      {!hasActivePasskeys && mode === 'forgot_password_reset' && (
        <form onSubmit={handlePasswordResetSubmit} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
              অ্যাকাউন্ট লগইন পাসওয়ার্ড দিন
            </label>
            <input
              type="password"
              required
              placeholder="আপনার BexoBD লগইন পাসওয়ার্ড"
              value={accountPassword}
              onChange={(e) => setAccountPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-[10px] border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113] text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
            />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              required
              placeholder="নতুন পিন (৪–৬)"
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              className="w-full px-3.5 py-2.5 rounded-[10px] border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113] text-sm font-bold text-zinc-900 dark:text-zinc-100 tabular-nums focus:outline-none focus:border-[#c2410c]"
            />
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              required
              placeholder="পুনরায় পিন"
              value={confirmPin}
              onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              className="w-full px-3.5 py-2.5 rounded-[10px] border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113] text-sm font-bold text-zinc-900 dark:text-zinc-100 tabular-nums focus:outline-none focus:border-[#c2410c]"
            />
          </div>
          <div className="flex gap-2">
            <GlassButton
              type="button"
              onClick={() => {
                onError('');
                setMode('forgot_send_otp');
              }}
              className="px-4 py-2.5 rounded-[10px] border border-zinc-200 dark:border-zinc-800 text-xs font-semibold text-zinc-700 dark:text-zinc-200 cursor-pointer hover:bg-zinc-50 dark:hover:bg-zinc-900"
             tint={0.5}>
              ফিরে যান
            </GlassButton>
            <GlassButton
              type="submit"
              disabled={busy}
              className="flex-1 py-2.5 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs font-semibold cursor-pointer transition-colors"
             material="tinted" tint={0.5}>
              {busy ? 'যাচাই হচ্ছে...' : 'পিন রিসেট ও নিশ্চিত করুন'}
            </GlassButton>
          </div>
        </form>
      )}

      {/* Bottom Back Link */}
      <GlassButton
        type="button"
        onClick={onBack}
        className="w-full py-2 text-xs font-semibold text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 inline-flex items-center justify-center gap-1.5 cursor-pointer"
       tint={0.5}>
        <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
        <span>পূর্ববর্তী ধাপে ফিরে যান</span>
      </GlassButton>
    </div>
  );
}
