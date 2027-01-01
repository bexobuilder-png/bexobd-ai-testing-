import React, { useState, useEffect, useRef, FormEvent } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { 
  Lock, 
  KeyRound, 
  CheckCircle2, 
  AlertCircle, 
  ArrowRight, 
  Eye, 
  EyeOff, 
  Clock,
  ShieldCheck,
  Check
} from 'lucide-react';
import { supabase, isSupabaseConfigured, getFriendlyAuthErrorMessage } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import Navbar from '../components/Navbar';
import SEO from '../components/SEO';
import AccountSupportCard from '../components/ui/AccountSupportCard';
import {
  buildRegistrationWhatsappSupportUrl,
  DEFAULT_REGISTRATION_SUPPORT_WHATSAPP,
  getCachedSiteSocialSettings,
  getSiteSocialSettings,
  type SiteSocialSettings,
} from '../lib/siteSettingsService';
import { getSafePasswordResetRedirectUrl, notifyPasswordChanged } from '../lib/passwordEmailNotify';
import { GlassButton } from '@/components/liquid-glass';

// Official Gmail Multi-Color Icon
function GmailIcon({ className = "w-5 h-5" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M2.5 7.25C2.5 5.73 3.73 4.5 5.25 4.5H6.5L12 9L17.5 4.5H18.75C20.27 4.5 21.5 5.73 21.5 7.25V17.25C21.5 18.77 20.27 20 18.75 20H17.5V10.5L12 15L6.5 10.5V20H5.25C3.73 20 2.5 18.77 2.5 17.25V7.25Z" fill="#EA4335" />
      <path d="M17.5 4.5H18.75C20.27 4.5 21.5 5.73 21.5 7.25V10L17.5 6.75V4.5Z" fill="#C5221F" />
      <path d="M6.5 4.5H5.25C3.73 4.5 2.5 5.73 2.5 7.25V10L6.5 6.75V4.5Z" fill="#C5221F" />
      <path d="M2.5 17.25V9.5L6.5 6.75V11L2.5 14.2V17.25Z" fill="#4285F4" />
      <path d="M21.5 17.25V9.5L17.5 6.75V11L21.5 14.2V17.25Z" fill="#34A853" />
      <path d="M6.5 10.5L12 15L17.5 10.5V20H6.5V10.5Z" fill="#FBBC04" />
    </svg>
  );
}

type ForgotStep = 'request' | 'otp' | 'new_password' | 'completed';

export default function ForgotPasswordPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { refreshProfile } = useAuth();

  const [step, setStep] = useState<ForgotStep>('request');

  // Step 1: Request
  const [email, setEmail] = useState(() => (location.state as any)?.initialEmail || '');
  const [isLoadingRequest, setIsLoadingRequest] = useState(false);

  // Step 2: OTP
  const [otpDigits, setOtpDigits] = useState(['', '', '', '', '', '']);
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [isResending, setIsResending] = useState(false);

  // Step 3: New Password
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);

  // Messages & progressive support escalation
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [siteSettings, setSiteSettings] = useState<SiteSocialSettings>(() => getCachedSiteSocialSettings());

  const recordFailure = () => {
    setFailedAttempts((c) => c + 1);
  };

  useEffect(() => {
    let active = true;
    const loadSettings = () => {
      getSiteSocialSettings()
        .then((res) => {
          if (active && res) setSiteSettings(res);
        })
        .catch(() => {});
    };
    loadSettings();
    window.addEventListener('bexo_site_settings_updated', loadSettings);
    return () => {
      active = false;
      window.removeEventListener('bexo_site_settings_updated', loadSettings);
    };
  }, []);

  const supportNumber =
    siteSettings.registration_support_whatsapp ||
    siteSettings.call_center_whatsapp ||
    DEFAULT_REGISTRATION_SUPPORT_WHATSAPP;

  const resetWhatsappSupportUrl = buildRegistrationWhatsappSupportUrl({
    whatsappNumber: supportNumber,
    email,
    flow: 'reset',
    problemText: errorMsg || 'পাসওয়ার্ড রিসেট করতে সমস্যা হচ্ছে।',
  });

  const showWhatsappEscalation = failedAttempts >= 3;

  const otpInputRefs = useRef<(HTMLInputElement | null)[]>([]);

  // Cooldown countdown
  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (resendCooldown > 0) {
      timer = setTimeout(() => setResendCooldown(c => c - 1), 1000);
    }
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  // Focus on OTP input when entering OTP step
  useEffect(() => {
    if (step === 'otp') {
      setTimeout(() => {
        otpInputRefs.current[0]?.focus();
      }, 100);
    }
  }, [step]);

  // Format seconds to mm:ss
  const formatTimer = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  // -------------------------------------------------------------
  // STEP 1: Send Reset Request (Pure Real Supabase Auth)
  // -------------------------------------------------------------
  const handleRequestOtp = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setErrorMsg('দয়া করে আপনার নিবন্ধিত ইমেইল এড্রেস লিখুন।');
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(cleanEmail)) {
      setErrorMsg('সঠিক ইমেইল এড্রেস প্রদান করুন।');
      return;
    }

    if (!isSupabaseConfigured()) {
      recordFailure();
      setErrorMsg('এই মুহূর্তে পাসওয়ার্ড রিসেট সেবা সাময়িকভাবে বন্ধ আছে। অনুগ্রহ করে পরে আবার চেষ্টা করুন।');
      return;
    }

    setIsLoadingRequest(true);

    try {
      const redirectUrl = getSafePasswordResetRedirectUrl();

      const { error: resetErr } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo: redirectUrl,
      });

      if (resetErr) {
        throw new Error(getFriendlyAuthErrorMessage(resetErr));
      }

      setIsLoadingRequest(false);
      setFailedAttempts(0);
      setSuccessMsg(`আপনার জিমেইল ঠিকানায় একটি OTP কোড পাঠানো হয়েছে।`);
      setStep('otp');
      setOtpDigits(['', '', '', '', '', '']);
      setResendCooldown(105); // 01:45
    } catch (err: any) {
      setIsLoadingRequest(false);
      recordFailure();
      setErrorMsg(getFriendlyAuthErrorMessage(err));
    }
  };

  // -------------------------------------------------------------
  // STEP 2: Verify OTP
  // -------------------------------------------------------------
  const handleOtpDigitChange = (index: number, value: string) => {
    const sanitized = value.replace(/[^0-9]/g, '').slice(-1);
    const newDigits = [...otpDigits];
    newDigits[index] = sanitized;
    setOtpDigits(newDigits);
    setErrorMsg('');

    if (sanitized && index < 5) {
      otpInputRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      otpInputRefs.current[index - 1]?.focus();
    }
  };

  const handleOtpPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pastedData = e.clipboardData.getData('text').trim().replace(/[^0-9]/g, '');
    if (!pastedData) return;

    const chars = pastedData.slice(0, 6).split('');
    const newDigits = [...otpDigits];
    chars.forEach((char, idx) => {
      if (idx < 6) newDigits[idx] = char;
    });
    setOtpDigits(newDigits);

    const nextIndex = Math.min(chars.length, 5);
    otpInputRefs.current[nextIndex]?.focus();
  };

  const handleVerifyOtp = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const token = otpDigits.join('').trim();
    if (token.length < 6) {
      setErrorMsg('দয়া করে ৬ সংখ্যার সম্পূর্ণ ওটিপি কোডটি লিখুন।');
      return;
    }

    if (!isSupabaseConfigured()) {
      recordFailure();
      setErrorMsg('এই মুহূর্তে সেবাটি সাময়িকভাবে বন্ধ আছে।');
      return;
    }

    setIsVerifyingOtp(true);
    const cleanEmail = email.trim().toLowerCase();

    try {
      let { error } = await supabase.auth.verifyOtp({
        email: cleanEmail,
        token: token,
        type: 'recovery',
      });

      if (error) {
        const res2 = await supabase.auth.verifyOtp({
          email: cleanEmail,
          token: token,
          type: 'email',
        });
        if (!res2.error) error = null;
      }

      setIsVerifyingOtp(false);

      if (error) {
        recordFailure();
        setErrorMsg(getFriendlyAuthErrorMessage(error));
      } else {
        setFailedAttempts(0);
        setSuccessMsg('ওটিপি যাচাইকরণ সফল হয়েছে। এখন আপনার নতুন পাসওয়ার্ড সেট করুন।');
        setStep('new_password');
      }
    } catch (err: any) {
      setIsVerifyingOtp(false);
      recordFailure();
      setErrorMsg(getFriendlyAuthErrorMessage(err));
    }
  };

  const handleResendOtp = async () => {
    if (resendCooldown > 0 || isResending) return;

    setErrorMsg('');
    setSuccessMsg('');
    setIsResending(true);
    const cleanEmail = email.trim().toLowerCase();
    const redirectUrl = getSafePasswordResetRedirectUrl();

    try {
      const { error: resetErr } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo: redirectUrl,
      });

      if (resetErr) {
        throw new Error(getFriendlyAuthErrorMessage(resetErr));
      }

      setIsResending(false);
      setFailedAttempts(0);
      setSuccessMsg('নতুন ওটিপি কোড সফলভাবে পুনরায় পাঠানো হয়েছে।');
      setResendCooldown(105);
    } catch (err: any) {
      setIsResending(false);
      recordFailure();
      setErrorMsg(getFriendlyAuthErrorMessage(err));
    }
  };

  // -------------------------------------------------------------
  // STEP 3: Update Password
  // -------------------------------------------------------------
  const handleUpdatePassword = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (newPassword.length < 6) {
      setErrorMsg('পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMsg('পাসওয়ার্ড দুটি মিলছে না।');
      return;
    }

    setIsUpdatingPassword(true);

    try {
      const { error } = await supabase.auth.updateUser({
        password: newPassword,
      });

      setIsUpdatingPassword(false);

      if (error) {
        recordFailure();
        setErrorMsg(getFriendlyAuthErrorMessage(error));
      } else {
        setFailedAttempts(0);
        setSuccessMsg('পাসওয়ার্ড সফলভাবে পরিবর্তন করা হয়েছে।');
        setStep('completed');
        void notifyPasswordChanged('reset');
        await refreshProfile();
      }
    } catch (err: any) {
      setIsUpdatingPassword(false);
      recordFailure();
      setErrorMsg(getFriendlyAuthErrorMessage(err));
    }
  };

  return (
    <div className="min-h-screen bg-[#fafaf9] dark:bg-[#09090b] flex flex-col transition-colors duration-200">
      <SEO
        title="পাসওয়ার্ড রিসেট | BexoBD Dropshipping"
        description="Reset your BexoBD Dropshipping account password securely with OTP email verification."
        path="/forgot-password"
        noindex
      />

      <Navbar />

      <main className="flex-1 w-full flex flex-col items-center justify-center p-4 sm:p-6 pb-24 lg:pb-8">
        {/* Top Header Branding */}
        <div className="max-w-md w-full text-center pt-2 pb-4">
        <Link to="/" className="inline-block mb-1">
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight select-none">
            <span className="text-[#e51b23]">Bexo</span>
            <span className="text-[#104b98] dark:text-blue-400">BD</span>
          </h1>
        </Link>
        <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
          DropShipping &amp; Reselling Platform
        </p>
      </div>

      {/* Main Card */}
      <div className="max-w-md w-full bg-white dark:bg-[#111113] p-6 sm:p-8 rounded-2xl border border-zinc-200 dark:border-zinc-800 text-center">
        
        {/* Global Error Banner */}
        {errorMsg && (
          <div className="mb-5 space-y-2.5">
            <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 rounded-[10px] flex items-start gap-2 text-left">
              <AlertCircle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5 stroke-[1.5]" />
              <p className="text-red-700 dark:text-red-300 text-xs sm:text-sm leading-relaxed">{errorMsg}</p>
            </div>
            {showWhatsappEscalation && (
              <AccountSupportCard
                href={resetWhatsappSupportUrl}
                description="বারবার চেষ্টা করেও পাসওয়ার্ড রিসেট হচ্ছে না। WhatsApp-এ জানালে আমাদের টিম সহায়তা করবে।"
                buttonLabel="WhatsApp সাপোর্টে মেসেজ দিন"
                supportNumber={supportNumber}
              />
            )}
          </div>
        )}

        {/* Global Success Banner */}
        {successMsg && (
          <div className="mb-5 p-3.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 rounded-[10px] flex items-start gap-2.5 text-left">
            <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5 stroke-[1.5]" />
            <p className="text-emerald-800 dark:text-emerald-300 text-xs sm:text-sm leading-relaxed">{successMsg}</p>
          </div>
        )}

        {/* ================= STEP 1: REQUEST EMAIL ================= */}
        {step === 'request' && (
          <div>
            <div className="inline-flex mx-auto mb-3.5 w-14 h-14 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 items-center justify-center text-[#c2410c]">
              <KeyRound className="w-7 h-7 stroke-[1.5]" />
            </div>

            <h2 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50 tracking-tight">
              পাসওয়ার্ড ভুলে গেছেন?
            </h2>
            <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-1.5 mb-6">
              আপনার নিবন্ধিত ইমেইল ঠিকানা লিখুন। আমরা ৬ সংখ্যার ওটিপি কোড পাঠাব।
            </p>

            <form onSubmit={handleRequestOtp} className="space-y-4 text-left">
              <div>
                <div className="relative">
                  <span className="absolute left-3.5 top-3.5 flex items-center pointer-events-none">
                    <GmailIcon className="w-5 h-5" />
                  </span>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-[10px] pl-11 pr-4 py-3 text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 dark:placeholder-zinc-500 focus:outline-none focus:border-[#c2410c] focus:ring-2 focus:ring-[#c2410c]/15 transition-colors text-sm"
                    placeholder="ইমেইল ঠিকানা *"
                    aria-label="ইমেইল ঠিকানা"
                    required
                    autoComplete="email"
                  />
                </div>
              </div>

              <GlassButton
                type="submit"
                disabled={isLoadingRequest}
                className="w-full bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] py-3 transition-colors disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
               material="tinted" tint={0.5}>
                {isLoadingRequest ? (
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <>
                    <span className="text-sm sm:text-base">ওটিপি পাঠান</span>
                    <ArrowRight className="w-4.5 h-4.5 stroke-[1.5]" />
                  </>
                )}
              </GlassButton>
            </form>
          </div>
        )}

        {/* ================= STEP 2: VERIFY OTP ================= */}
        {step === 'otp' && (
          <div>
            <div className="relative inline-block mx-auto mb-3.5">
              <div className="w-14 h-14 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center text-[#c2410c]">
                <svg className="w-7 h-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <rect width="20" height="16" x="2" y="4" rx="2" />
                  <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                </svg>
              </div>
              <div className="absolute -top-1 -right-1 w-5 h-5 bg-emerald-600 rounded-full flex items-center justify-center text-white border-2 border-white dark:border-[#111113]">
                <Check className="w-3 h-3 stroke-[2.5]" />
              </div>
            </div>

            <h3 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50 tracking-tight">
              <span className="text-[#c2410c]">OTP</span> পাঠানো হয়েছে
            </h3>
            
            <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-2 mb-6 leading-relaxed">
              আপনার জিমেইল ঠিকানায় একটি OTP পাঠানো হয়েছে।<br />
              নিচে OTP টি যুক্ত করুন।
            </p>

            <form onSubmit={handleVerifyOtp} className="space-y-5">
              <div className="flex justify-center gap-2 sm:gap-2.5" onPaste={handleOtpPaste}>
                {otpDigits.map((digit, index) => (
                  <input
                    key={index}
                    ref={(el) => {
                      otpInputRefs.current[index] = el;
                    }}
                    type="text"
                    inputMode="numeric"
                    maxLength={1}
                    value={digit}
                    placeholder={digit ? '' : '0'}
                    aria-label={`OTP digit ${index + 1}`}
                    onChange={(e) => handleOtpDigitChange(index, e.target.value)}
                    onKeyDown={(e) => handleOtpKeyDown(index, e)}
                    className="w-11 h-12 sm:w-12 sm:h-13 text-center text-lg font-semibold tabular-nums bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-zinc-900 dark:text-zinc-100 placeholder-zinc-300 dark:placeholder-zinc-600 focus:outline-none focus:border-[#c2410c] focus:ring-2 focus:ring-[#c2410c]/15 transition-colors"
                    autoComplete="one-time-code"
                  />
                ))}
              </div>

              {/* Countdown Timer Line */}
              <div className="flex items-center justify-center gap-2 text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 font-medium">
                <Clock className="w-4 h-4 text-[#c2410c] shrink-0 stroke-[1.5]" />
                {resendCooldown > 0 ? (
                  <span>
                    OTP পুনরায় পাঠাতে <span className="text-[#c2410c] font-semibold tabular-nums">{formatTimer(resendCooldown)}</span> অপেক্ষা করুন
                  </span>
                ) : (
                  <GlassButton
                    type="button"
                    onClick={handleResendOtp}
                    disabled={isResending}
                    className="text-[#c2410c] font-semibold hover:underline cursor-pointer"
                   tint={0.5}>
                    কোড পাননি? পুনরায় OTP পাঠান
                  </GlassButton>
                )}
              </div>

              <GlassButton
                type="submit"
                disabled={isVerifyingOtp || otpDigits.join('').length < 6}
                className="w-full bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] py-3 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 cursor-pointer"
               material="tinted" tint={0.5}>
                {isVerifyingOtp ? (
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <>
                    <span className="text-sm sm:text-base">যাচাই করুন</span>
                    <ArrowRight className="w-4.5 h-4.5 stroke-[1.5]" />
                  </>
                )}
              </GlassButton>
            </form>
          </div>
        )}

        {/* ================= STEP 3: SET NEW PASSWORD ================= */}
        {step === 'new_password' && (
          <div>
            <div className="inline-flex mx-auto mb-3.5 w-14 h-14 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 items-center justify-center text-[#c2410c]">
              <Lock className="w-7 h-7 stroke-[1.5]" />
            </div>

            <h2 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50 tracking-tight">
              নতুন পাসওয়ার্ড সেট করুন
            </h2>
            <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-1.5 mb-6">
              কমপক্ষে ৬ অক্ষরের একটি নতুন পাসওয়ার্ড তৈরি করুন
            </p>

            <form onSubmit={handleUpdatePassword} className="space-y-4 text-left">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  নতুন পাসওয়ার্ড
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-3.5 text-zinc-400">
                    <Lock className="w-4 h-4 stroke-[1.5]" />
                  </span>
                  <input
                    type={showNewPassword ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-[10px] pl-10 pr-11 py-3 text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-none focus:border-[#c2410c] focus:ring-2 focus:ring-[#c2410c]/15 text-sm"
                    placeholder="কমপক্ষে ৬টি অক্ষর"
                    aria-label="নতুন পাসওয়ার্ড"
                    required
                  />
                  <GlassButton
                    type="button"
                    onClick={() => setShowNewPassword(!showNewPassword)}
                    aria-label={showNewPassword ? 'নতুন পাসওয়ার্ড লুকান' : 'নতুন পাসওয়ার্ড দেখুন'}
                    className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center text-zinc-400 hover:text-zinc-600 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] rounded-lg"
                   tint={0.5}>
                    {showNewPassword ? <EyeOff className="w-4 h-4 stroke-[1.5]" /> : <Eye className="w-4 h-4 stroke-[1.5]" />}
                  </GlassButton>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  পাসওয়ার্ড নিশ্চিত করুন
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-3.5 text-zinc-400">
                    <Lock className="w-4 h-4 stroke-[1.5]" />
                  </span>
                  <input
                    type={showConfirmPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-[10px] pl-10 pr-11 py-3 text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-none focus:border-[#c2410c] focus:ring-2 focus:ring-[#c2410c]/15 text-sm"
                    placeholder="একই পাসওয়ার্ড পুনরায় লিখুন"
                    aria-label="পাসওয়ার্ড নিশ্চিত করুন"
                    required
                  />
                  <GlassButton
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    aria-label={showConfirmPassword ? 'কনফার্ম পাসওয়ার্ড লুকান' : 'কনফার্ম পাসওয়ার্ড দেখুন'}
                    className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center text-zinc-400 hover:text-zinc-600 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] rounded-lg"
                   tint={0.5}>
                    {showConfirmPassword ? <EyeOff className="w-4 h-4 stroke-[1.5]" /> : <Eye className="w-4 h-4 stroke-[1.5]" />}
                  </GlassButton>
                </div>
              </div>

              <GlassButton
                type="submit"
                disabled={isUpdatingPassword}
                className="w-full bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] py-3 transition-colors disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
               material="tinted" tint={0.5}>
                {isUpdatingPassword ? (
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <>
                    <span className="text-sm sm:text-base">পাসওয়ার্ড পরিবর্তন সম্পন্ন করুন</span>
                    <ArrowRight className="w-4.5 h-4.5 stroke-[1.5]" />
                  </>
                )}
              </GlassButton>
            </form>
          </div>
        )}

        {/* ================= STEP 4: COMPLETED ================= */}
        {step === 'completed' && (
          <div className="py-4">
            <div className="w-14 h-14 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 flex items-center justify-center mx-auto mb-4 border border-emerald-200 dark:border-emerald-800/60">
              <Check className="w-7 h-7 stroke-[1.5]" />
            </div>

            <h2 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">
              পাসওয়ার্ড সংরক্ষিত হয়েছে
            </h2>
            <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-2 mb-6">
              আপনার নতুন পাসওয়ার্ড সেট করা হয়েছে। এখন নতুন পাসওয়ার্ড দিয়ে লগইন করতে পারবেন।
            </p>

            <Link
              to="/login"
              className="w-full bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] py-3 flex items-center justify-center gap-2 transition-colors"
            >
              <span>লগইন পেজে যান</span>
              <ArrowRight className="w-4.5 h-4.5 stroke-[1.5]" />
            </Link>
          </div>
        )}

        {/* Footer Redirect to Login */}
        {step !== 'completed' && (
          <div className="mt-6 pt-4 border-t border-zinc-200 dark:border-zinc-800 text-center">
            <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400">
              পাসওয়ার্ড মনে পড়েছে?{' '}
              <Link to="/login" className="text-[#c2410c] hover:text-[#9a3412] font-semibold inline-flex items-center gap-1 hover:underline">
                <span>লগইন করুন</span>
                <ArrowRight className="w-3.5 h-3.5 stroke-[1.5]" />
              </Link>
            </p>
          </div>
        )}

      </div>

      <p className="mt-5 text-xs text-zinc-500 dark:text-zinc-400 text-center">
        নিরাপদ রিসেলার অ্যাকাউন্ট পুনরুদ্ধার · BexoBD
      </p>
      </main>

    </div>
  );
}
