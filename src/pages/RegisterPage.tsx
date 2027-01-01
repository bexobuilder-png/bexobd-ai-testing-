import React, { useState, useEffect, useRef, FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { 
  CheckCircle2, 
  AlertCircle, 
  ArrowRight, 
  Clock, 
  X,
  KeyRound
} from 'lucide-react';
import { supabase, isSupabaseConfigured, getFriendlyAuthErrorMessage, extractOAuthErrorFromUrl } from '../lib/supabase';
import { useAuth, ensureUserProfile } from '../contexts/AuthContext';
import { checkIsAdmin, checkIsSubAdmin } from '../lib/authUtils';
import SocialAuthButtons from '../components/SocialAuthButtons';
import Navbar from '../components/Navbar';
import SEO from '../components/SEO';
import TurnstileWidget, { isTurnstileConfigured } from '../components/ui/TurnstileWidget';
import AccountSupportCard from '../components/ui/AccountSupportCard';
import {
  buildAuthPathWithUnlockRedirect,
  clearPendingUnlockRedirect,
  readPendingUnlockRedirect,
  savePendingUnlockRedirect,
} from '../lib/unlockRedirect';
import {
  getCachedSiteSocialSettings,
  getDeliveryChargesSummary,
  getSiteSocialSettings,
  getWithdrawalPolicySummary,
  DEFAULT_REGISTRATION_SUPPORT_WHATSAPP,
  DEFAULT_REGISTRATION_SUPPORT_MESSAGE,
  buildRegistrationWhatsappSupportUrl,
  type SiteSocialSettings
} from '../lib/siteSettingsService';
import { GlassButton } from '@/components/liquid-glass';

interface RegistrationIpStatus {
  registrationEnabled: boolean;
  ipLimitEnabled: boolean;
  otpAttemptsUsed: number;
  maxOtpPerIp: number;
  remainingOtpAttempts: number;
  accountsCreated: number;
  maxAccountsPerIp: number;
  limitExceeded: boolean;
  limitReason: 'registration_closed' | 'otp_limit' | 'account_limit' | null;
  whatsappNumber: string;
  whatsappMessage: string;
  turnstileRequired?: boolean;
}

const OTP_COOLDOWN_UNTIL_KEY = 'bexo_reg_otp_cooldown_until';
const OTP_PENDING_EMAIL_KEY = 'bexo_reg_otp_email';

function readRemainingOtpCooldown(): number {
  try {
    const raw = sessionStorage.getItem(OTP_COOLDOWN_UNTIL_KEY);
    if (!raw) return 0;
    const diffSec = Math.ceil((Number(raw) - Date.now()) / 1000);
    return diffSec > 0 ? diffSec : 0;
  } catch {
    return 0;
  }
}

function saveOtpCooldown(seconds: number, emailValue: string) {
  try {
    sessionStorage.setItem(OTP_COOLDOWN_UNTIL_KEY, String(Date.now() + seconds * 1000));
    if (emailValue) sessionStorage.setItem(OTP_PENDING_EMAIL_KEY, emailValue);
  } catch {
    // ignore storage errors
  }
}

// Official Gmail Multi-Color Icon (Matching Screenshot image_068f36c2.png)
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

export default function RegisterPage() {
  const { session, profile, loading } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isFromLockedProduct = searchParams.get('from') === 'locked_product';
  const unlockRedirectTarget = readPendingUnlockRedirect(
    typeof window !== 'undefined' ? window.location.search : ''
  );

  useEffect(() => {
    if (unlockRedirectTarget) {
      savePendingUnlockRedirect(unlockRedirectTarget);
    }
  }, [unlockRedirectTarget]);

  // Registration input
  const [email, setEmail] = useState(() => {
    try {
      return sessionStorage.getItem(OTP_PENDING_EMAIL_KEY) || '';
    } catch {
      return '';
    }
  });
  const [siteSettings, setSiteSettings] = useState<SiteSocialSettings>(() => getCachedSiteSocialSettings());
  const [regStatus, setRegStatus] = useState<RegistrationIpStatus | null>(null);

  // States
  const [errorMsg, setErrorMsg] = useState(() => extractOAuthErrorFromUrl() || '');
  const [existingAccountError, setExistingAccountError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  
  // OTP in-card view states (Exact image_8a5e8123.png)
  const [otpSent, setOtpSent] = useState(() => readRemainingOtpCooldown() > 0);
  const [otpDigits, setOtpDigits] = useState(['', '', '', '', '', '']);
  const [activeDigitIndex, setActiveDigitIndex] = useState(0);
  const [otpError, setOtpError] = useState('');
  const [otpSuccess, setOtpSuccess] = useState('');
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(() => readRemainingOtpCooldown());
  const [isResending, setIsResending] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [failedAttempts, setFailedAttempts] = useState(0);

  const recordFailure = () => {
    setFailedAttempts((c) => c + 1);
  };

  const resetTurnstile = () => {
    setTurnstileToken('');
    setTurnstileResetKey((k) => k + 1);
  };

  const otpInputRefs = useRef<(HTMLInputElement | null)[]>([]);

  const applyServerStatusPayload = (payload: any) => {
    if (!payload || typeof payload !== 'object') return;
    if (typeof payload.maxOtpPerIp === 'number') {
      setRegStatus({
        registrationEnabled: payload.registrationEnabled !== false,
        ipLimitEnabled: Boolean(payload.ipLimitEnabled),
        otpAttemptsUsed: Number(payload.otpAttemptsUsed) || 0,
        maxOtpPerIp: Number(payload.maxOtpPerIp) || 3,
        remainingOtpAttempts: Number(payload.remainingOtpAttempts) || 0,
        accountsCreated: Number(payload.accountsCreated) || 0,
        maxAccountsPerIp: Number(payload.maxAccountsPerIp) || 3,
        limitExceeded: false,
        limitReason: null,
        whatsappNumber: payload.whatsappNumber || DEFAULT_REGISTRATION_SUPPORT_WHATSAPP,
        whatsappMessage: payload.whatsappMessage || DEFAULT_REGISTRATION_SUPPORT_MESSAGE,
        turnstileRequired:
          typeof payload.turnstileRequired === 'boolean' ? payload.turnstileRequired : undefined,
      });
    } else if (typeof payload.turnstileRequired === 'boolean') {
      setRegStatus((prev) =>
        prev ? { ...prev, turnstileRequired: payload.turnstileRequired } : prev
      );
    }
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
    window.addEventListener('bexo_delivery_settings_updated', loadSettings);

    fetch('/api/auth/registration-status')
      .then((r) => r.json())
      .then((data) => {
        if (active && data?.success) applyServerStatusPayload(data);
      })
      .catch(() => {});

    return () => {
      active = false;
      window.removeEventListener('bexo_site_settings_updated', loadSettings);
      window.removeEventListener('bexo_delivery_settings_updated', loadSettings);
    };
  }, []);

  // If already authenticated and profile complete, send to dashboard; if profile incomplete, send to complete-profile
  useEffect(() => {
    if (loading) return;
    if (session) {
      if (session.user && checkIsAdmin(session.user, profile)) {
        navigate('/admin', { replace: true });
        return;
      }
      if (session.user && checkIsSubAdmin(session.user, profile)) {
        navigate('/sub-admin', { replace: true });
        return;
      }

      if (profile?.profile_completed) {
        const pendingRedirect = readPendingUnlockRedirect();
        clearPendingUnlockRedirect();
        navigate(pendingRedirect || '/dashboard', { replace: true });
      } else if (profile !== null) {
        navigate('/complete-profile', { replace: true });
      }
    }
  }, [session, profile, loading, navigate]);

  // Resend countdown timer (synced with sessionStorage timestamp)
  useEffect(() => {
    if (resendCooldown <= 0) {
      try {
        sessionStorage.removeItem(OTP_COOLDOWN_UNTIL_KEY);
      } catch {
        // ignore
      }
      return;
    }
    const timer = setTimeout(() => {
      const rem = readRemainingOtpCooldown();
      setResendCooldown(rem > 0 ? rem : Math.max(0, resendCooldown - 1));
    }, 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  // Focus first OTP input when OTP screen opens
  useEffect(() => {
    if (otpSent) {
      setTimeout(() => {
        otpInputRefs.current[0]?.focus();
        setActiveDigitIndex(0);
      }, 100);
    }
  }, [otpSent]);

  // Format seconds to mm:ss (e.g., 105 -> 01:45)
  const formatTimer = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const whatsappSupportNumber =
    regStatus?.whatsappNumber ||
    siteSettings.registration_support_whatsapp ||
    DEFAULT_REGISTRATION_SUPPORT_WHATSAPP;

  const isIpLimitBlocked = false;
  const requiresTurnstile = isTurnstileConfigured() && regStatus?.turnstileRequired !== false;

  const activeSupportProblem =
    errorMsg ||
    otpError ||
    (existingAccountError ? 'এই ইমেইল দিয়ে ইতিপূর্বেই অ্যাকাউন্ট খোলা আছে।' : '');

  const showWhatsappEscalation = failedAttempts >= 3;

  const whatsappSupportUrl = buildRegistrationWhatsappSupportUrl({
    whatsappNumber: whatsappSupportNumber,
    email,
    limitExceeded: false,
    limitReason: null,
    customMessage: regStatus?.whatsappMessage || siteSettings.registration_support_whatsapp_message,
    problemText: activeSupportProblem || undefined,
  });

  const handleSendOtp = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setExistingAccountError(null);

    const cleanEmail = email.trim().toLowerCase();

    if (!cleanEmail) {
      setErrorMsg('দয়া করে আপনার ইমেইল ঠিকানা প্রদান করুন।');
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(cleanEmail)) {
      setErrorMsg('সঠিক ইমেইল এড্রেস প্রদান করুন।');
      return;
    }

    if (!isSupabaseConfigured()) {
      setErrorMsg('এই মুহূর্তে অ্যাকাউন্ট খোলা সাময়িকভাবে বন্ধ আছে। অনুগ্রহ করে WhatsApp সাপোর্টে যোগাযোগ করুন।');
      return;
    }

    if (requiresTurnstile && !turnstileToken) {
      setErrorMsg('অনুগ্রহ করে নিরাপত্তা যাচাই সম্পন্ন করুন।');
      return;
    }

    setIsLoading(true);

    try {
      const resp = await fetch('/api/auth/register-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'signup',
          email: cleanEmail,
          redirectTo: `${window.location.origin}/complete-profile`,
          turnstileToken,
        }),
      });
      const data = await resp.json().catch(() => ({} as any));
      applyServerStatusPayload(data);
      resetTurnstile();

      if (!resp.ok || !data?.success) {
        setIsLoading(false);
        recordFailure();
        setErrorMsg(
          data?.limitExceeded
            ? data.error
            : getFriendlyAuthErrorMessage({ message: data?.error || 'OTP পাঠানো যায়নি।' })
        );
        return;
      }

      if (data.existingAccount) {
        setIsLoading(false);
        recordFailure();
        setExistingAccountError(cleanEmail);
        return;
      }

      // User is brand new! OTP confirmation code was sent by Supabase
      setIsLoading(false);
      setFailedAttempts(0);
      setExistingAccountError(null);
      setOtpSent(true);
      setOtpDigits(['', '', '', '', '', '']);
      setActiveDigitIndex(0);
      setOtpError('');
      setOtpSuccess(`আপনার জিমেইল ঠিকানায় একটি OTP পাঠানো হয়েছে।`);
      saveOtpCooldown(105, cleanEmail);
      setResendCooldown(105); // 01:45 countdown matching image_8a5e8123.png
    } catch (err: any) {
      resetTurnstile();
      setIsLoading(false);
      recordFailure();
      setErrorMsg(getFriendlyAuthErrorMessage(err));
    }
  };

  const handleRecoverUnverifiedSignup = async () => {
    if (!existingAccountError || isResending) return;
    setErrorMsg('');

    if (requiresTurnstile && !turnstileToken) {
      setErrorMsg('অনুগ্রহ করে নিরাপত্তা যাচাই সম্পন্ন করুন।');
      return;
    }
    setIsResending(true);
    try {
      const resp = await fetch('/api/auth/register-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'recover',
          email: existingAccountError,
          redirectTo: `${window.location.origin}/complete-profile`,
          turnstileToken,
        }),
      });
      const data = await resp.json().catch(() => ({} as any));
      applyServerStatusPayload(data);
      resetTurnstile();
      setIsResending(false);
      if (!resp.ok || !data?.success) {
        recordFailure();
        setErrorMsg(
          data?.limitExceeded
            ? data.error
            : getFriendlyAuthErrorMessage({ message: data?.error || 'OTP পাঠানো যায়নি।' })
        );
        return;
      }
      setEmail(existingAccountError);
      setFailedAttempts(0);
      setExistingAccountError(null);
      setOtpSent(true);
      setOtpDigits(['', '', '', '', '', '']);
      setActiveDigitIndex(0);
      setOtpError('');
      setOtpSuccess('অ্যাকাউন্ট ভেরিফিকেশন বাকি থাকলে আপনার ইমেইলে নতুন OTP পাঠানো হয়েছে।');
      saveOtpCooldown(105, existingAccountError);
      setResendCooldown(105);
    } catch (err: any) {
      resetTurnstile();
      setIsResending(false);
      recordFailure();
      setErrorMsg(getFriendlyAuthErrorMessage(err));
    }
  };

  const handleOtpDigitChange = (index: number, value: string) => {
    const sanitized = value.replace(/[^0-9]/g, '').slice(-1);
    const newDigits = [...otpDigits];
    newDigits[index] = sanitized;
    setOtpDigits(newDigits);
    setOtpError('');

    if (sanitized && index < 5) {
      otpInputRefs.current[index + 1]?.focus();
      setActiveDigitIndex(index + 1);
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      if (!otpDigits[index] && index > 0) {
        otpInputRefs.current[index - 1]?.focus();
        setActiveDigitIndex(index - 1);
      } else {
        const newDigits = [...otpDigits];
        newDigits[index] = '';
        setOtpDigits(newDigits);
      }
    } else if (e.key === 'ArrowLeft' && index > 0) {
      otpInputRefs.current[index - 1]?.focus();
      setActiveDigitIndex(index - 1);
    } else if (e.key === 'ArrowRight' && index < 5) {
      otpInputRefs.current[index + 1]?.focus();
      setActiveDigitIndex(index + 1);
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
    setActiveDigitIndex(nextIndex);
  };

  const handleVerifyOtp = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    setOtpError('');
    setOtpSuccess('');

    const token = otpDigits.join('').trim();
    if (token.length < 6) {
      setOtpError('দয়া করে ৬ সংখ্যার সম্পূর্ণ ওটিপি কোডটি যুক্ত করুন।');
      return;
    }

    if (!isSupabaseConfigured()) {
      setOtpError('এই মুহূর্তে সেবাটি সাময়িকভাবে বন্ধ আছে।');
      recordFailure();
      return;
    }

    setIsVerifyingOtp(true);
    const cleanEmail = email.trim().toLowerCase();

    try {
      // First try signup verification
      let { data, error } = await supabase.auth.verifyOtp({
        email: cleanEmail,
        token: token,
        type: 'signup',
      });

      // Fallback to email verification
      if (error) {
        const res2 = await supabase.auth.verifyOtp({
          email: cleanEmail,
          token: token,
          type: 'email',
        });
        if (!res2.error) {
          data = res2.data;
          error = null;
        }
      }

      setIsVerifyingOtp(false);

      if (error) {
        recordFailure();
        setOtpError(getFriendlyAuthErrorMessage(error));
      } else if (data?.session || data?.user) {
        setFailedAttempts(0);
        const verifiedUser = data?.session?.user || data?.user;
        if (verifiedUser) {
          await ensureUserProfile(verifiedUser);
        }
        try {
          sessionStorage.removeItem(OTP_COOLDOWN_UNTIL_KEY);
          sessionStorage.removeItem(OTP_PENDING_EMAIL_KEY);
        } catch {
          // ignore
        }
        navigate('/complete-profile', { replace: true, state: { email: cleanEmail } });
      }
    } catch (err: any) {
      setIsVerifyingOtp(false);
      recordFailure();
      setOtpError(getFriendlyAuthErrorMessage(err));
    }
  };

  const handleResendOtp = async () => {
    if (resendCooldown > 0 || isResending) return;

    setOtpError('');
    setOtpSuccess('');

    if (!isSupabaseConfigured()) {
      setOtpError('এই মুহূর্তে সেবাটি সাময়িকভাবে বন্ধ আছে।');
      recordFailure();
      return;
    }

    if (requiresTurnstile && !turnstileToken) {
      setOtpError('অনুগ্রহ করে নিরাপত্তা যাচাই সম্পন্ন করুন।');
      return;
    }

    setIsResending(true);
    const cleanEmail = email.trim().toLowerCase();

    try {
      const resp = await fetch('/api/auth/register-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'resend',
          email: cleanEmail,
          redirectTo: `${window.location.origin}/complete-profile`,
          turnstileToken,
        }),
      });
      const data = await resp.json().catch(() => ({} as any));
      applyServerStatusPayload(data);
      resetTurnstile();

      setIsResending(false);

      if (!resp.ok || !data?.success) {
        recordFailure();
        setOtpError(
          data?.limitExceeded
            ? data.error
            : getFriendlyAuthErrorMessage({ message: data?.error || 'OTP পাঠানো যায়নি।' })
        );
      } else {
        setFailedAttempts(0);
        setOtpSuccess('আপনার ইমেইলে নতুন ওটিপি কোড পাঠানো হয়েছে।');
        saveOtpCooldown(105, cleanEmail);
        setResendCooldown(105); // 01:45
      }
    } catch (err: any) {
      resetTurnstile();
      setIsResending(false);
      recordFailure();
      setOtpError(getFriendlyAuthErrorMessage(err));
    }
  };

  return (
    <div className="min-h-screen bg-[#fafaf9] dark:bg-[#09090b] flex flex-col transition-colors duration-200">
      <SEO
        title="রেজিস্ট্রেশন করুন | BexoBD Dropshipping"
        description="Create a free reseller account on BexoBD Dropshipping in Bangladesh and start selling without capital."
        path="/register"
        noindex
      />

      <Navbar />

      <main className="flex-1 w-full flex flex-col items-center p-4 sm:p-6 pb-24 lg:pb-8">
        {/* Main Content Column */}
        <div className="w-full max-w-[420px] flex flex-col items-center pt-2 pb-4">
        
        {/* Top Header Branding */}
        <div className="text-center w-full mb-3">
          <Link to="/" className="inline-flex flex-col items-center">
            <img 
              src="/assets/aistudio/bexo_logo_exact.png" 
              onError={(e) => { (e.currentTarget as HTMLImageElement).src = '/logo.png'; }}
              alt="BexoBD Logo" 
              className="w-10 h-10 object-contain rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-1 mb-1.5" 
            />
            <h1 className="text-3xl font-semibold tracking-tight select-none">
              <span className="text-[#e51b23]">Bexo</span>
              <span className="text-[#104b98] dark:text-blue-400">BD</span>
            </h1>
          </Link>

          <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mt-1">
            DropShipping &amp; Reselling Platform
          </p>
        </div>

        {/* Hero Illustration */}
        <div className="w-full max-w-[260px] mb-3 select-none flex justify-center">
          <img 
            src={otpSent ? "/assets/aistudio/bexo_otp_hero_illustration.png" : "/assets/aistudio/bexo_login_hero_illustration.png"} 
            onError={(e) => { (e.currentTarget as HTMLImageElement).src = '/assets/aistudio/register_hero_illustration.png'; }}
            alt="Bexo Hero Illustration"
            className="w-full h-auto max-h-[140px] object-contain"
            loading="eager"
          />
        </div>

        {/* Main Card */}
        <div className="w-full bg-white dark:bg-[#111113] rounded-2xl border border-zinc-200 dark:border-zinc-800 px-5 py-6 sm:px-6 text-center">
          {/* 2-Step Registration Progress Stepper */}
          <div className="mb-4 flex items-center justify-center gap-2 text-[11px] font-semibold">
            <span className="px-2.5 py-1 rounded-[8px] bg-orange-50 dark:bg-orange-950/30 text-[#c2410c] dark:text-orange-300 border border-orange-200 dark:border-orange-900/50">
              {otpSent ? 'ধাপ ১/২: OTP যাচাই' : 'ধাপ ১/২: ইমেইল OTP'}
            </span>
            <ArrowRight className="w-3 h-3 text-zinc-400 shrink-0 stroke-[1.5]" />
            <span className="px-2.5 py-1 rounded-[8px] bg-zinc-100 dark:bg-zinc-900 text-zinc-500 dark:text-zinc-400 border border-zinc-200 dark:border-zinc-800">
              ধাপ ২/২: প্রোফাইল
            </span>
          </div>
          
          {/* ================= VIEW 1: OTP VERIFICATION ================= */}
          {otpSent ? (
            <div className="relative">
              <GlassButton
                type="button"
                onClick={() => {
                  setOtpSent(false);
                  setOtpError('');
                  setOtpSuccess('');
                }}
                className="absolute -top-2 -right-2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 w-9 h-9 flex items-center justify-center rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                title="ইমেইল পরিবর্তন করুন"
                aria-label="ইমেইল পরিবর্তন করুন"
               tint={0.5}>
                <X className="w-4 h-4 stroke-[1.5]" />
              </GlassButton>

              <div className="w-full flex justify-center mb-2.5 select-none">
                <img 
                  src="/assets/aistudio/bexo_otp_mail_icon.png" 
                  onError={(e) => { (e.currentTarget as HTMLImageElement).src = '/assets/aistudio/bexo_otp_mail_badge.png'; }}
                  alt="OTP Mail Sent Badge" 
                  className="w-11 h-11 object-contain"
                />
              </div>

              <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-center mb-1 text-zinc-900 dark:text-zinc-50">
                <span className="text-[#c2410c]">OTP</span> পাঠানো হয়েছে
              </h2>

              <p className="text-xs sm:text-[13px] text-zinc-500 dark:text-zinc-400 text-center leading-relaxed mb-3.5">
                আপনার জিমেইল ঠিকানায় একটি OTP পাঠানো হয়েছে।<br />
                নিচে OTP টি যুক্ত করুন।
              </p>

              {/* Alert Feedback */}
              {otpError && (
                <div className="mb-3 p-2.5 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 rounded-[10px] flex items-start gap-2 text-left">
                  <AlertCircle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5 stroke-[1.5]" />
                  <p className="text-red-700 dark:text-red-300 text-xs leading-relaxed">{otpError}</p>
                </div>
              )}

              {otpSuccess && (
                <div className="mb-3 p-2.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 rounded-[10px] flex items-start gap-2 text-left">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5 stroke-[1.5]" />
                  <p className="text-emerald-700 dark:text-emerald-300 text-xs leading-relaxed">{otpSuccess}</p>
                </div>
              )}

              {/* 6 Digits OTP Form */}
              <form onSubmit={handleVerifyOtp} className="space-y-3.5">
                <div className="grid grid-cols-6 gap-1.5 sm:gap-2" onPaste={handleOtpPaste}>
                  {otpDigits.map((digit, idx) => {
                    const isActive = idx === activeDigitIndex;
                    return (
                      <input
                        key={idx}
                        ref={(el) => {
                          otpInputRefs.current[idx] = el;
                        }}
                        type="text"
                        inputMode="numeric"
                        maxLength={1}
                        value={digit}
                        placeholder={digit ? '' : '0'}
                        onFocus={() => setActiveDigitIndex(idx)}
                        onChange={(e) => handleOtpDigitChange(idx, e.target.value)}
                        onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                        className={`w-full h-12 text-center text-lg font-semibold tabular-nums bg-white dark:bg-zinc-950 rounded-[10px] transition-colors outline-none ${
                          isActive 
                            ? 'border-2 border-[#c2410c] ring-2 ring-[#c2410c]/15 text-zinc-900 dark:text-white' 
                            : 'border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-white placeholder:text-zinc-400 dark:placeholder:text-zinc-500'
                        }`}
                        autoComplete="one-time-code"
                      />
                    );
                  })}
                </div>

                {/* Resend Cooldown Timer Line */}
                <div className="flex items-center justify-center gap-1.5 text-xs sm:text-[13px] text-zinc-600 dark:text-zinc-400 font-medium pt-0.5">
                  <Clock className="w-4 h-4 text-[#c2410c] shrink-0 stroke-[1.5]" />
                  {resendCooldown > 0 ? (
                    <span>
                      OTP পুনরায় পাঠাতে <span className="text-[#c2410c] font-semibold tabular-nums">{formatTimer(resendCooldown)}</span> অপেক্ষা করুন
                    </span>
                  ) : (
                    <GlassButton
                      type="button"
                      onClick={handleResendOtp}
                      disabled={isResending || (requiresTurnstile && !turnstileToken)}
                      className="text-[#c2410c] font-semibold hover:underline cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                     tint={0.5}>
                      {isResending ? 'OTP পাঠানো হচ্ছে...' : 'কোড পাননি? পুনরায় OTP পাঠান'}
                    </GlassButton>
                  )}
                </div>

                {resendCooldown <= 0 && !isIpLimitBlocked && requiresTurnstile && (
                  <TurnstileWidget
                    onTokenChange={setTurnstileToken}
                    resetKey={turnstileResetKey}
                    enabled={requiresTurnstile}
                    supportWhatsappUrl={whatsappSupportUrl}
                    supportPrompt="বারবার চেষ্টা করেও OTP যাচাই হচ্ছে না। WhatsApp-এ জানালে আমাদের টিম সহায়তা করবে।"
                    supportLabel="WhatsApp সাপোর্টে মেসেজ দিন"
                    supportNumber={whatsappSupportNumber}
                    onRepeatedFailure={recordFailure}
                  />
                )}

                {/* Verify Button */}
                <GlassButton
                  type="submit"
                  disabled={isVerifyingOtp || otpDigits.join('').length < 6}
                  className="w-full bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] py-3 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-1.5 cursor-pointer text-sm sm:text-base"
                 material="tinted" tint={0.5}>
                  {isVerifyingOtp ? (
                    <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <>
                      <span>যাচাই করুন</span>
                      <ArrowRight className="w-4 h-4 stroke-[1.5]" />
                    </>
                  )}
                </GlassButton>
              </form>

              {/* Escalated WhatsApp Support (only after repeated failures or hard block) */}
              {(showWhatsappEscalation || isIpLimitBlocked) && (
                <AccountSupportCard
                  href={whatsappSupportUrl}
                  description="OTP পেতে বা অ্যাকাউন্ট খুলতে বারবার সমস্যা হলে সরাসরি WhatsApp-এ মেসেজ দিন।"
                  buttonLabel="WhatsApp সাপোর্টে মেসেজ দিন"
                  supportNumber={whatsappSupportNumber}
                  className="mt-4"
                />
              )}

              {/* Footer Redirect to Login */}
              <div className="pt-4 text-center">
                <p className="text-xs sm:text-[13px] text-zinc-600 dark:text-zinc-400 font-medium">
                  ইতিমধ্যে অ্যাকাউন্ট আছে?{' '}
                  <Link to="/login" className="text-[#c2410c] hover:text-[#9a3412] font-semibold inline-flex items-center gap-0.5 hover:underline ml-0.5">
                    <span>লগইন করুন</span>
                    <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </Link>
                </p>
              </div>
            </div>
          ) : (
            /* ================= VIEW 2: INITIAL REGISTRATION (Email Input) ================= */
            <div>
              <div className="mb-3.5">
                <h2 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50 tracking-tight">
                  নতুন অ্যাকাউন্ট খুলুন
                </h2>
                <p className="text-xs sm:text-[13px] font-medium text-zinc-500 dark:text-zinc-400 mt-0.5">
                  আপনার ফ্রি রিসেলার অ্যাকাউন্ট তৈরি করুন
                </p>
              </div>

              {isFromLockedProduct && (
                <div className="mb-3.5 p-3 rounded-[10px] bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-left">
                  <div className="flex items-start gap-2.5">
                    <div className="w-7 h-7 rounded-lg bg-[#c2410c] text-white flex items-center justify-center shrink-0 mt-0.5">
                      <KeyRound className="w-3.5 h-3.5 stroke-[1.5]" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-semibold text-amber-900 dark:text-amber-200 leading-snug">
                        প্রোডাক্টের পরিষ্কার ছবি ও দাম দেখতে ফ্রি রেজিস্ট্রেশন করুন
                      </p>
                      <p className="text-[11px] text-amber-800/90 dark:text-amber-300/90 mt-0.5 leading-relaxed">
                        নতুন অ্যাকাউন্ট তৈরি করলেই সব প্রোডাক্ট আনলক হবে।{' '}
                        <Link
                          to={buildAuthPathWithUnlockRedirect('/login', unlockRedirectTarget, true)}
                          onClick={() => savePendingUnlockRedirect(unlockRedirectTarget)}
                          className="font-semibold text-[#c2410c] dark:text-amber-300 underline hover:opacity-80"
                        >
                          ইতিমধ্যে অ্যাকাউন্ট থাকলে লগইন করুন
                        </Link>
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Existing Account Alert */}
              {existingAccountError && (
                <div className="mb-4 p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/80 rounded-[10px] text-left">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 stroke-[1.5]" />
                    <div className="flex-1">
                      <h3 className="text-xs font-semibold text-amber-950 dark:text-amber-200">
                        ইতিপূর্বেই অ্যাকাউন্ট খোলা আছে
                      </h3>
                      <p className="text-[11px] text-amber-800 dark:text-amber-300 mt-0.5 leading-relaxed">
                        <span className="font-semibold text-zinc-900 dark:text-zinc-100">{existingAccountError}</span> দিয়ে ইতোমধ্যে একটি অ্যাকাউন্ট আছে।
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 mt-2.5 pt-2 border-t border-amber-200/80 dark:border-amber-800/60">
                    <Link
                      to="/forgot-password"
                      state={{ initialEmail: existingAccountError }}
                      className="flex items-center justify-center gap-1 px-2 py-1.5 bg-[#c2410c] hover:bg-[#9a3412] text-white text-[11px] font-semibold rounded-[8px] transition-colors"
                    >
                      <KeyRound className="w-3 h-3 stroke-[1.5]" />
                      <span>পাসওয়ার্ড রিসেট</span>
                    </Link>
                    <Link
                      to="/login"
                      state={{ initialEmail: existingAccountError }}
                      className="flex items-center justify-center gap-1 px-2 py-1.5 bg-white dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200 border border-zinc-300 dark:border-zinc-700 text-[11px] font-semibold rounded-[8px]"
                    >
                      <ArrowRight className="w-3 h-3 stroke-[1.5]" />
                      <span>লগইন করুন</span>
                    </Link>
                  </div>
                  <GlassButton
                    type="button"
                    onClick={handleRecoverUnverifiedSignup}
                    disabled={isResending || isIpLimitBlocked || (requiresTurnstile && !turnstileToken)}
                    className="mt-2 w-full py-1.5 px-2 bg-amber-100/80 hover:bg-amber-200/80 dark:bg-amber-900/40 dark:hover:bg-amber-900/60 text-amber-900 dark:text-amber-200 border border-amber-300/80 dark:border-amber-700/60 rounded-[8px] text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                   material="tinted" tint={0.5}>
                    {isResending ? 'OTP পাঠানো হচ্ছে...' : 'ভেরিফিকেশন বাকি থাকলে নতুন OTP পাঠান'}
                  </GlassButton>
                </div>
              )}

              {/* Global Error */}
              {errorMsg && (
                <div className="mb-3.5 p-2.5 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 rounded-[10px] flex items-start gap-2 text-left">
                  <AlertCircle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5 stroke-[1.5]" />
                  <p className="text-red-700 dark:text-red-300 text-xs leading-relaxed font-medium">{errorMsg}</p>
                </div>
              )}

              {/* Registration Form */}
              <form onSubmit={handleSendOtp} className="space-y-3.5 text-left">
                <div>
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 flex items-center pointer-events-none">
                      <GmailIcon className="w-4.5 h-4.5" />
                    </span>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (existingAccountError) setExistingAccountError(null);
                      }}
                      disabled={isIpLimitBlocked}
                      className="w-full bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-[10px] pl-10 pr-3.5 py-2.5 sm:py-3 text-zinc-900 dark:text-white placeholder-zinc-400 dark:placeholder-zinc-500 focus:outline-none focus:border-[#c2410c] focus:ring-2 focus:ring-[#c2410c]/15 transition-colors text-sm disabled:opacity-60"
                      placeholder="ইমেইল ঠিকানা *"
                      aria-label="ইমেইল ঠিকানা"
                      required
                      autoComplete="email"
                    />
                  </div>
                </div>

                {!isIpLimitBlocked && requiresTurnstile && (
                  <TurnstileWidget
                    onTokenChange={setTurnstileToken}
                    resetKey={turnstileResetKey}
                    enabled={requiresTurnstile}
                    supportWhatsappUrl={whatsappSupportUrl}
                    supportPrompt="বারবার চেষ্টা করেও যাচাইকরণ সম্পন্ন হয়নি। WhatsApp-এ জানালে আমাদের টিম সহায়তা করবে।"
                    supportLabel="WhatsApp সাপোর্টে মেসেজ দিন"
                    supportNumber={whatsappSupportNumber}
                    onRepeatedFailure={recordFailure}
                  />
                )}

                {/* Submit Button */}
                <GlassButton
                  type="submit"
                  disabled={isLoading || isIpLimitBlocked || (requiresTurnstile && !turnstileToken)}
                  className="w-full bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] py-2.5 sm:py-3 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-1.5 cursor-pointer text-sm sm:text-base"
                 material="tinted" tint={0.5}>
                  {isLoading ? (
                    <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <>
                      <span>ওটিপি পাঠান</span>
                      <ArrowRight className="w-4 h-4 stroke-[1.5]" />
                    </>
                  )}
                </GlassButton>
              </form>

              {/* Money & Fee Clarity Notice */}
              <div className="mt-3 p-3 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[11px] text-zinc-600 dark:text-zinc-300 text-left leading-relaxed">
                {(() => {
                  const delivery = getDeliveryChargesSummary(siteSettings);
                  const policy = getWithdrawalPolicySummary(siteSettings);
                  const parts = [
                    policy.minAmount ? `ন্যূনতম উত্তোলন: ${policy.minAmount}` : '',
                    policy.feeText ? `উত্তোলন ফি: ${policy.feeText}` : '',
                    policy.payoutTime ? `পেআউট সময়: ${policy.payoutTime}` : '',
                  ].filter(Boolean);
                  return (
                    <>
                      অ্যাকাউন্ট খোলা সম্পূর্ণ ফ্রি। প্রথম ২টি অর্ডারে ডেলিভারি চার্জ অগ্রিম (ঢাকা ৳{delivery.dhakaBn}, সাব-ঢাকা ৳{delivery.subDhakaBn}, বাইরে ৳{delivery.outsideBn})।{' '}
                      {parts.length > 0
                        ? `${parts.join(' · ')}।`
                        : 'ডেলিভারি সম্পন্ন হলে প্রফিট ওয়ালেটে যুক্ত হবে এবং ড্যাশবোর্ডের উত্তোলন পেজ থেকে প্রযোজ্য শর্তানুযায়ী টাকা তোলা যাবে।'}
                    </>
                  );
                })()}
              </div>

              {/* Divider */}
              <div className="relative flex py-3.5 items-center">
                <div className="flex-grow border-t border-zinc-200 dark:border-zinc-800"></div>
                <span className="flex-shrink mx-3 text-xs font-medium text-zinc-400">
                  অথবা
                </span>
                <div className="flex-grow border-t border-zinc-200 dark:border-zinc-800"></div>
              </div>

              {/* Social Authentication */}
              <div className="mb-3">
                <SocialAuthButtons 
                  mode="register" 
                  onError={(msg) => {
                    recordFailure();
                    setErrorMsg(msg);
                  }} 
                  disabled={isLoading || isIpLimitBlocked}
                  layout="grid"
                  showDivider={false}
                />
              </div>

              {/* Escalated WhatsApp Registration Support (only after repeated errors) */}
              {showWhatsappEscalation && !isIpLimitBlocked && (
                <AccountSupportCard
                  href={whatsappSupportUrl}
                  description="বারবার চেষ্টা করেও অ্যাকাউন্ট তৈরি করতে না পারলে সরাসরি WhatsApp-এ মেসেজ দিন।"
                  buttonLabel="WhatsApp সাপোর্টে মেসেজ দিন"
                  supportNumber={whatsappSupportNumber}
                  className="mt-3"
                />
              )}

              {/* Footer Redirect to Login */}
              <div className="pt-3 text-center">
                <p className="text-xs sm:text-[13px] text-zinc-600 dark:text-zinc-400 font-medium">
                  ইতিমধ্যে অ্যাকাউন্ট আছে?{' '}
                  <Link
                    to={buildAuthPathWithUnlockRedirect('/login', unlockRedirectTarget, isFromLockedProduct)}
                    onClick={() => savePendingUnlockRedirect(unlockRedirectTarget)}
                    className="text-[#c2410c] hover:text-[#9a3412] font-semibold inline-flex items-center gap-1 hover:underline ml-0.5"
                  >
                    <span>লগইন করুন</span>
                    <ArrowRight className="w-3.5 h-3.5 stroke-[1.5]" />
                  </Link>
                </p>
              </div>
            </div>
          )}

        </div>

        <p className="mt-4 text-xs text-zinc-500 dark:text-zinc-400 text-center">
          আপনার অনলাইন ব্যবসার বিশ্বস্ত প্ল্যাটফর্ম · BexoBD
        </p>

        </div>
      </main>

    </div>
  );
}

