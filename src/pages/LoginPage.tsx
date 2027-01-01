import React, { useState, useEffect, useRef, FormEvent } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { 
  Eye, 
  EyeOff, 
  AlertCircle, 
  Lock, 
  ArrowRight, 
  CheckCircle2, 
  ShieldCheck, 
  Truck,
  TrendingUp,
  Tag,
  Globe,
  ChevronDown,
  Clock,
  X
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { supabase, isSupabaseConfigured, getFriendlyAuthErrorMessage, extractOAuthErrorFromUrl } from '../lib/supabase';
import { useAuth, ensureUserProfile } from '../contexts/AuthContext';
import { queryClient, QUERY_KEYS } from '../lib/queryClient';
import { checkIsAdmin, checkIsSubAdmin } from '../lib/authUtils';
import { changeLanguage, getCurrentLanguage } from '../lib/i18n';
import {
  buildAuthPathWithUnlockRedirect,
  clearPendingUnlockRedirect,
  readPendingUnlockRedirect,
  savePendingUnlockRedirect,
} from '../lib/unlockRedirect';
import Navbar from '../components/Navbar';
import SEO from '../components/SEO';
import TurnstileWidget, { isTurnstileConfigured } from '../components/ui/TurnstileWidget';
import AccountSupportCard from '../components/ui/AccountSupportCard';
import {
  buildRegistrationWhatsappSupportUrl,
  DEFAULT_REGISTRATION_SUPPORT_WHATSAPP,
  getCachedSiteSocialSettings,
  getSiteSocialSettings,
  type SiteSocialSettings,
} from '../lib/siteSettingsService';
import PasskeyPendingGate from '../components/auth/PasskeyPendingGate';
import { GlassButton } from '@/components/liquid-glass';

// Official Gmail Multi-Color Icon
function GmailIcon({ className = "w-4 h-4" }: { className?: string }) {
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

// Google G Icon
function GoogleIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
    </svg>
  );
}

// Facebook Blue Circular Icon
function FacebookIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="#1877F2" xmlns="http://www.w3.org/2000/svg">
      <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
    </svg>
  );
}

export default function LoginPage() {
  const { session, user, profile, loading, passkeyStatus, recheckPasskeyStatus, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const isRegistrationSuccess = Boolean((location.state as any)?.registrationSuccess);
  const searchParams = new URLSearchParams(location.search);
  const isFromLockedProduct = searchParams.get('from') === 'locked_product';
  const unlockRedirectTarget = readPendingUnlockRedirect(location.search);

  useQuery({
    queryKey: QUERY_KEYS.authSession,
    queryFn: async () => {
      const { data } = await supabase.auth.getSession();
      return data.session ?? null;
    },
    enabled: isSupabaseConfigured(),
  });

  useQuery({
    queryKey: user?.id ? QUERY_KEYS.authProfile(user.id) : ['auth', 'profile', 'anonymous'],
    queryFn: async () => profile ?? null,
    enabled: Boolean(user?.id && profile !== undefined && !isRegistrationSuccess),
  });

  // Remembered email or passed from registration
  const [email, setEmail] = useState(() => {
    try {
      return (location.state as any)?.initialEmail || localStorage.getItem('bexo_remembered_email') || '';
    } catch {
      return '';
    }
  });

  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [authMethod, setAuthMethod] = useState<'otp' | 'password'>('password'); // default password login for login page
  const [errorMsg, setErrorMsg] = useState(() => {
    const stateErr = (location.state as any)?.oauthError;
    if (stateErr) return stateErr;
    return extractOAuthErrorFromUrl() || '';
  });
  const [successMsg, setSuccessMsg] = useState(() => {
    if ((location.state as any)?.registrationSuccess) {
      return 'আপনার রেজিস্ট্রেশন সফল হয়েছে। অনুগ্রহ করে পাসওয়ার্ড দিয়ে লগইন করুন।';
    }
    return '';
  });
  const [isLoading, setIsLoading] = useState(false);
  const [socialLoading, setSocialLoading] = useState<'google' | 'facebook' | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [currentLang, setCurrentLang] = useState<'bn' | 'en'>(() => getCurrentLanguage());

  // OTP Verification View State
  const [otpSent, setOtpSent] = useState(false);
  const [otpDigits, setOtpDigits] = useState(['', '', '', '', '', '']);
  const [activeDigitIndex, setActiveDigitIndex] = useState(0);
  const [otpError, setOtpError] = useState('');
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(105); // 01:45 matching image_ac28b398.png
  const [isResending, setIsResending] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [serverTurnstileRequired, setServerTurnstileRequired] = useState<boolean | null>(null);
  const [isDesktopView, setIsDesktopView] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : true
  );

  const requiresTurnstile = isTurnstileConfigured() && serverTurnstileRequired !== false;

  const resetTurnstile = () => {
    setTurnstileToken('');
    setTurnstileResetKey((k) => k + 1);
  };

  const [siteSettings, setSiteSettings] = useState<SiteSocialSettings>(() => getCachedSiteSocialSettings());

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = () => setIsDesktopView(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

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

    fetch('/api/auth/registration-status')
      .then((r) => r.json())
      .then((data) => {
        if (active && typeof data?.turnstileRequired === 'boolean') {
          setServerTurnstileRequired(data.turnstileRequired);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
      window.removeEventListener('bexo_site_settings_updated', loadSettings);
    };
  }, []);

  const [failedAttempts, setFailedAttempts] = useState(0);

  const recordFailure = () => {
    setFailedAttempts((c) => c + 1);
  };

  const showWhatsappEscalation = failedAttempts >= 3;

  const loginWhatsappNumber =
    siteSettings.registration_support_whatsapp ||
    siteSettings.call_center_whatsapp ||
    DEFAULT_REGISTRATION_SUPPORT_WHATSAPP;

  const loginWhatsappSupportUrl = buildRegistrationWhatsappSupportUrl({
    whatsappNumber: loginWhatsappNumber,
    email,
    flow: 'login',
    problemText: errorMsg || otpError || 'অ্যাকাউন্টে লগইন করতে সমস্যা হচ্ছে।',
  });

  const otpInputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const popupPollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      if (popupPollTimerRef.current) {
        clearInterval(popupPollTimerRef.current);
        popupPollTimerRef.current = null;
      }
    };
  }, []);

  // Format MM:SS for countdown timer (e.g. 01:45)
  const formatTimer = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  // Redirect if already authenticated
  useEffect(() => {
    // CRITICAL: If arriving after registration success, DO NOT redirect to dashboard! Stay on login page.
    if ((location.state as any)?.registrationSuccess) {
      void (async () => {
        try {
          await supabase.auth.signOut();
        } catch {}
      })();
      return;
    }

    const passkeyCleared = passkeyStatus === 'not_required' || passkeyStatus === 'verified';
    if (!loading && session && user && passkeyCleared) {
      const isAdmin = checkIsAdmin(user, profile);
      const isSubAdmin = checkIsSubAdmin(user, profile);
      const hasBasicInfo = Boolean(
        (profile?.personal_name && (profile?.mobile_number || profile?.phone)) ||
        (user?.user_metadata?.personal_name && (user?.user_metadata?.mobile_number || user?.user_metadata?.phone)) ||
        (user?.user_metadata?.full_name && (user?.user_metadata?.phone || user?.phone))
      );

      if (isAdmin) {
        clearPendingUnlockRedirect();
        navigate('/admin', { replace: true });
      } else if (isSubAdmin) {
        clearPendingUnlockRedirect();
        navigate('/sub-admin', { replace: true });
      } else if (profile?.profile_completed || hasBasicInfo || profile?.profile_fetch_error) {
        const fromState = (location.state as any)?.from;
        const fromStatePath = fromState?.pathname
          ? `${fromState.pathname}${fromState.search || ''}`
          : '';
        const pendingRedirect = readPendingUnlockRedirect(location.search);
        const from =
          pendingRedirect ||
          (fromStatePath && !fromStatePath.startsWith('/admin') && !fromStatePath.startsWith('/sub-admin') ? fromStatePath : '') ||
          '/dashboard';
        clearPendingUnlockRedirect();
        navigate(from, { replace: true });
      } else if (profile !== null && profile.profile_completed === false && !profile.profile_fetch_error && !hasBasicInfo) {
        navigate('/complete-profile', { replace: true });
      }
    }
  }, [session, user, profile, loading, passkeyStatus, navigate, location]);

  // Resend cooldown timer
  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (resendCooldown > 0) {
      timer = setTimeout(() => setResendCooldown(c => c - 1), 1000);
    }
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

  // Listen for OAuth messages & storage across tabs/iframes
  useEffect(() => {
    const completeOAuthFlow = async () => {
      localStorage.removeItem('bexo_oauth_popup_active');
      setSocialLoading(null);
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        if (sessionData?.session?.user) {
          await ensureUserProfile(sessionData.session.user);
        }
      } catch {}
      await refreshProfile(true);
      // The auth listener effect (lines 121-133) will safely direct the user to /admin, /dashboard, or /complete-profile
    };

    const failOAuthFlow = (errMessage: string) => {
      localStorage.removeItem('bexo_oauth_popup_active');
      setSocialLoading(null);
      if (errMessage) setErrorMsg(errMessage);
    };

    const handleMessage = async (event: MessageEvent) => {
      if (event.data?.type === 'SUPABASE_AUTH_SUCCESS') {
        await completeOAuthFlow();
      } else if (event.data?.type === 'SUPABASE_AUTH_ERROR') {
        failOAuthFlow(event.data?.error || 'সোশ্যাল সাইন-ইন সম্পন্ন করা যায়নি।');
      }
    };

    const handleStorage = async (event: StorageEvent) => {
      if (event.key === 'bexo_oauth_result' && event.newValue) {
        try {
          const payload = JSON.parse(event.newValue);
          if (payload?.type === 'SUPABASE_AUTH_SUCCESS') {
            await completeOAuthFlow();
          } else if (payload?.type === 'SUPABASE_AUTH_ERROR') {
            failOAuthFlow(payload?.error || 'সোশ্যাল সাইন-ইন সম্পন্ন করা যায়নি।');
          }
        } catch {
          // ignore
        }
      }
    };

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel('bexo_oauth_channel');
        bc.onmessage = async (event) => {
          if (event.data?.type === 'SUPABASE_AUTH_SUCCESS') {
            await completeOAuthFlow();
          } else if (event.data?.type === 'SUPABASE_AUTH_ERROR') {
            failOAuthFlow(event.data?.error || 'সোশ্যাল সাইন-ইন সম্পন্ন করা যায়নি।');
          }
        };
      } catch {
        // ignore
      }
    }

    window.addEventListener('message', handleMessage);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('message', handleMessage);
      window.removeEventListener('storage', handleStorage);
      if (bc) bc.close();
    };
  }, [navigate, refreshProfile]);

  // Send OTP handler (Real Supabase Auth)
  const handleSendOtp = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setErrorMsg('অনুগ্রহ করে আপনার ইমেইল ঠিকানা দিন।');
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(cleanEmail)) {
      setErrorMsg('সঠিক ইমেইল এড্রেস প্রদান করুন (Please enter a valid email address).');
      return;
    }

    try {
      if (rememberMe) {
        localStorage.setItem('bexo_remembered_email', cleanEmail);
      } else {
        localStorage.removeItem('bexo_remembered_email');
      }
    } catch {
      // ignore
    }

    if (requiresTurnstile && !turnstileToken) {
      setErrorMsg('অনুগ্রহ করে নিরাপত্তা যাচাই সম্পন্ন করুন।');
      return;
    }

    setIsLoading(true);

    if (!isSupabaseConfigured()) {
      setIsLoading(false);
      setErrorMsg('ডাটাবেজ সংযোগ পাওয়া যায়নি।');
      return;
    }

    try {
      const resp = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'otp',
          email: cleanEmail,
          redirectTo: `${window.location.origin}/complete-profile`,
          turnstileToken,
        }),
      });
      const resJson = await resp.json().catch(() => ({} as any));
      resetTurnstile();

      setIsLoading(false);

      if (!resp.ok || !resJson?.success) {
        recordFailure();
        setErrorMsg(getFriendlyAuthErrorMessage({ message: resJson?.error || 'OTP পাঠানো যায়নি।' }));
        return;
      }

      setFailedAttempts(0);
      setOtpSent(true);
      setOtpDigits(['', '', '', '', '', '']);
      setActiveDigitIndex(0);
      setOtpError('');
      setSuccessMsg('');
      setResendCooldown(105);
    } catch (err: any) {
      resetTurnstile();
      setIsLoading(false);
      recordFailure();
      setErrorMsg(getFriendlyAuthErrorMessage(err));
    }
  };

  // Password Login handler (Verified server-side with Turnstile before Supabase session grant)
  const handlePasswordLogin = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      setErrorMsg('ইমেইল এবং পাসওয়ার্ড উভয়ই প্রদান করুন।');
      return;
    }

    try {
      if (rememberMe) {
        localStorage.setItem('bexo_remembered_email', cleanEmail);
      } else {
        localStorage.removeItem('bexo_remembered_email');
      }
    } catch {
      // ignore
    }

    if (requiresTurnstile && !turnstileToken) {
      setErrorMsg('অনুগ্রহ করে নিরাপত্তা যাচাই সম্পন্ন করুন।');
      return;
    }

    setIsLoading(true);

    if (!isSupabaseConfigured()) {
      setIsLoading(false);
      setErrorMsg('ডাটাবেজ সংযোগ পাওয়া যায়নি।');
      return;
    }

    try {
      const resp = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'password',
          email: cleanEmail,
          password,
          turnstileToken,
        }),
      });
      const resJson = await resp.json().catch(() => ({} as any));
      resetTurnstile();

      if (!resp.ok || !resJson?.success || !resJson?.session?.access_token) {
        setIsLoading(false);
        recordFailure();
        const errText = String(resJson?.error || '');
        if (errText.toLowerCase().includes('email not confirmed')) {
          setOtpSent(true);
          setOtpDigits(['', '', '', '', '', '']);
          setActiveDigitIndex(0);
          setErrorMsg('আপনার ইমেইলটি এখনও ভেরিফাই করা হয়নি। নিচে ওটিপি কোড দিয়ে ভেরিফাই করুন।');
          setResendCooldown(105);
        } else {
          setErrorMsg(getFriendlyAuthErrorMessage({ message: errText || 'লগইন ব্যর্থ হয়েছে।' }));
        }
        return;
      }

      const { data, error } = await supabase.auth.setSession({
        access_token: resJson.session.access_token,
        refresh_token: resJson.session.refresh_token,
      });

      setIsLoading(false);

      if (error) {
        recordFailure();
        setErrorMsg(getFriendlyAuthErrorMessage(error));
        return;
      }

      if (data.session && data.user) {
        setFailedAttempts(0);
        queryClient.setQueryData(QUERY_KEYS.authSession, data.session);
        await ensureUserProfile(data.user);
        await refreshProfile(true);
      }
    } catch (err: any) {
      resetTurnstile();
      setIsLoading(false);
      recordFailure();
      setErrorMsg(getFriendlyAuthErrorMessage(err));
    }
  };

  // OTP Digits input handlers
  const handleOtpDigitChange = (index: number, value: string) => {
    const sanitized = value.slice(-1);
    const newDigits = [...otpDigits];
    newDigits[index] = sanitized;
    setOtpDigits(newDigits);
    setOtpError('');

    if (sanitized && index < 5) {
      setActiveDigitIndex(index + 1);
      otpInputRefs.current[index + 1]?.focus();
    } else {
      setActiveDigitIndex(index);
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      if (!otpDigits[index] && index > 0) {
        setActiveDigitIndex(index - 1);
        otpInputRefs.current[index - 1]?.focus();
      }
    }
  };

  const handleOtpPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pastedData = e.clipboardData.getData('text').trim().replace(/[^0-9a-zA-Z]/g, '');
    if (!pastedData) return;

    const chars = pastedData.slice(0, 6).split('');
    const newDigits = [...otpDigits];
    chars.forEach((char, idx) => {
      if (idx < 6) newDigits[idx] = char;
    });
    setOtpDigits(newDigits);

    const nextIndex = Math.min(chars.length, 5);
    setActiveDigitIndex(nextIndex);
    otpInputRefs.current[nextIndex]?.focus();
  };

  // Verify OTP (Real Supabase Auth)
  const handleVerifyOtp = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    setOtpError('');
    const token = otpDigits.join('').trim();
    if (token.length < 6) {
      setOtpError('দয়া করে ৬ সংখ্যার সম্পূর্ণ ওটিপি কোডটি লিখুন।');
      return;
    }

    setIsVerifyingOtp(true);
    const cleanEmail = email.trim().toLowerCase();

    try {
      let result = await supabase.auth.verifyOtp({
        email: cleanEmail,
        token: token,
        type: 'email',
      });

      if (result.error) {
        result = await supabase.auth.verifyOtp({
          email: cleanEmail,
          token: token,
          type: 'signup',
        });
      }

      setIsVerifyingOtp(false);

      if (result.error) {
        recordFailure();
        setOtpError(getFriendlyAuthErrorMessage(result.error));
      } else if (result.data.session || result.data.user) {
        setFailedAttempts(0);
        const sessionUser = result.data.session?.user || result.data.user;
        if (sessionUser) {
          await ensureUserProfile(sessionUser);
        }
        if (result.data.session) {
          queryClient.setQueryData(QUERY_KEYS.authSession, result.data.session);
        }
        await refreshProfile(true);
        await recheckPasskeyStatus();
      }
    } catch (err: any) {
      setIsVerifyingOtp(false);
      recordFailure();
      setOtpError(getFriendlyAuthErrorMessage(err));
    }
  };

  // Resend OTP
  const handleResendOtp = async () => {
    if (resendCooldown > 0 || isResending) return;
    setOtpError('');
    if (requiresTurnstile && !turnstileToken) {
      setOtpError('অনুগ্রহ করে নিরাপত্তা যাচাই সম্পন্ন করুন।');
      return;
    }
    setIsResending(true);
    const cleanEmail = email.trim().toLowerCase();

    try {
      const resp = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'otp',
          email: cleanEmail,
          redirectTo: `${window.location.origin}/complete-profile`,
          turnstileToken,
        }),
      });
      const resJson = await resp.json().catch(() => ({} as any));
      resetTurnstile();

      setIsResending(false);

      if (!resp.ok || !resJson?.success) {
        recordFailure();
        setOtpError(getFriendlyAuthErrorMessage({ message: resJson?.error || 'OTP পাঠানো যায়নি।' }));
      } else {
        setFailedAttempts(0);
        setSuccessMsg('নতুন ওটিপি কোড পাঠানো হয়েছে।');
        setResendCooldown(105);
      }
    } catch (err: any) {
      resetTurnstile();
      setIsResending(false);
      recordFailure();
      setOtpError(getFriendlyAuthErrorMessage(err));
    }
  };

  // Social OAuth Handler
  const handleOAuthSignIn = async (provider: 'google' | 'facebook') => {
    if (isLoading || socialLoading) return;
    setErrorMsg('');

    if (!isSupabaseConfigured()) {
      setErrorMsg('ডাটাবেজ সংযোগ পাওয়া যায়নি।');
      return;
    }

    setSocialLoading(provider);

    try {
      const isIframe = window.self !== window.top;
      const redirectTo = `${window.location.origin}/complete-profile${isIframe ? '?popup=1' : ''}`;

      if (isIframe) {
        try {
          localStorage.setItem('bexo_oauth_popup_active', '1');
        } catch {
          // ignore
        }
      }

      const { data, error } = await supabase.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo,
          skipBrowserRedirect: isIframe,
          scopes: (provider as string) === 'facebook' ? 'public_profile,email' : undefined,
          queryParams: provider === 'google' ? {
            access_type: 'offline',
            prompt: 'select_account',
          } : undefined,
        },
      });

      if (error) {
        setSocialLoading(null);
        recordFailure();
        setErrorMsg(getFriendlyAuthErrorMessage(error));
        return;
      }

      if (isIframe && data?.url && /^https:\/\//i.test(data.url)) {
        const popup = window.open(
          data.url,
          'supabase_oauth',
          'width=550,height=680,status=no,toolbar=no,menubar=no,location=no'
        );

        if (!popup || popup.closed || typeof popup.closed === 'undefined') {
          window.open(data.url, '_blank', 'noopener,noreferrer');
        }

        if (popupPollTimerRef.current) {
          clearInterval(popupPollTimerRef.current);
        }
        let elapsedSeconds = 0;
        popupPollTimerRef.current = setInterval(async () => {
          elapsedSeconds += 1;
          const { data: sessionData } = await supabase.auth.getSession();
          if (sessionData?.session) {
            if (popupPollTimerRef.current) {
              clearInterval(popupPollTimerRef.current);
              popupPollTimerRef.current = null;
            }
            try {
              if (popup && !popup.closed) popup.close();
            } catch {
              // ignore
            }
            localStorage.removeItem('bexo_oauth_popup_active');
            setSocialLoading(null);
            queryClient.setQueryData(QUERY_KEYS.authSession, sessionData.session);
            await ensureUserProfile(sessionData.session.user);
            await refreshProfile(true);
            // Let the main auth listener navigate based on completion status
            return;
          }

          if ((!popup || popup.closed) && elapsedSeconds >= 3) {
            const stillActive = localStorage.getItem('bexo_oauth_popup_active') === '1';
            if (!stillActive || elapsedSeconds >= 90) {
              if (popupPollTimerRef.current) {
                clearInterval(popupPollTimerRef.current);
                popupPollTimerRef.current = null;
              }
              localStorage.removeItem('bexo_oauth_popup_active');
              setSocialLoading(null);
            }
          }
        }, 1000);
      }
    } catch (err: any) {
      setSocialLoading(null);
      recordFailure();
      setErrorMsg(getFriendlyAuthErrorMessage(err));
    }
  };

  if (
    !isRegistrationSuccess &&
    session &&
    user &&
    passkeyStatus === 'pending_passkey'
  ) {
    return <PasskeyPendingGate />;
  }

  return (
    <div className="min-h-screen w-full bg-[#fafaf9] dark:bg-[#09090b] relative overflow-x-hidden flex flex-col justify-between font-sans transition-colors duration-200">
      <SEO
        title="লগইন করুন | BexoBD Dropshipping"
        description="Log in to your BexoBD Dropshipping reseller account to manage wholesale orders, COD tracking, and payouts."
        path="/login"
        noindex
      />

      <Navbar />

      {/* ================= MAIN CONTENT ================= */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-6 pb-24 lg:pb-6 flex flex-col justify-center">
        
        {/* ========================================================= */}
        {/* DESKTOP SPLIT VIEW (lg and up)                            */}
        {/* ========================================================= */}
        <div className="hidden lg:grid grid-cols-12 gap-10 xl:gap-12 items-center">
          
          {/* Left Column: Headline, Feature Tiles, Illustration */}
          <div className="col-span-6 flex flex-col justify-center pl-2">
            <h1 className="text-3xl xl:text-[34px] font-semibold text-zinc-900 dark:text-zinc-50 leading-[1.25] tracking-tight mb-3">
              আপনার অনলাইন<br />
              ব্যবসা শুরু হোক<br />
              <span className="text-[#c2410c]">BexoBD</span>-এর সাথে
            </h1>

            <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed max-w-md mb-5">
              ড্রপশিপিং ও রিসেলিং প্ল্যাটফর্ম, যেখানে আপনি বিভিন্ন প্রোডাক্ট নিয়ে অনলাইনে ব্যবসা করতে পারবেন সহজে, নিরাপদে এবং লাভজনকভাবে।
            </p>

            {/* 4 Feature Tiles */}
            <div className="grid grid-cols-4 gap-2.5 max-w-md mb-5">
              <div className="flex flex-col items-center text-center p-2.5 rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800">
                <div className="w-8 h-8 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[#c2410c] flex items-center justify-center">
                  <ShieldCheck className="w-4 h-4 stroke-[1.5]" />
                </div>
                <span className="text-[11px] font-medium text-zinc-700 dark:text-zinc-300 mt-1.5 leading-tight">বিশ্বস্ত সাপোর্ট</span>
              </div>
              <div className="flex flex-col items-center text-center p-2.5 rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800">
                <div className="w-8 h-8 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[#c2410c] flex items-center justify-center">
                  <Truck className="w-4 h-4 stroke-[1.5]" />
                </div>
                <span className="text-[11px] font-medium text-zinc-700 dark:text-zinc-300 mt-1.5 leading-tight">দ্রুত ডেলিভারি</span>
              </div>
              <div className="flex flex-col items-center text-center p-2.5 rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800">
                <div className="w-8 h-8 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[#c2410c] flex items-center justify-center">
                  <Tag className="w-4 h-4 stroke-[1.5]" />
                </div>
                <span className="text-[11px] font-medium text-zinc-700 dark:text-zinc-300 mt-1.5 leading-tight">প্রোডাক্ট কালেকশন</span>
              </div>
              <div className="flex flex-col items-center text-center p-2.5 rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800">
                <div className="w-8 h-8 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[#c2410c] flex items-center justify-center">
                  <TrendingUp className="w-4 h-4 stroke-[1.5]" />
                </div>
                <span className="text-[11px] font-medium text-zinc-700 dark:text-zinc-300 mt-1.5 leading-tight">লাভজনক সুযোগ</span>
              </div>
            </div>

            {/* Desktop Illustration */}
            <div className="w-full max-w-[320px] select-none">
              <img 
                src={otpSent ? "/assets/aistudio/bexo_otp_hero_illustration.png" : "/assets/aistudio/bexo_login_hero_illustration.png"} 
                onError={(e) => { (e.currentTarget as HTMLImageElement).src = '/assets/aistudio/bexo_desktop_hero_illustration.png'; }}
                alt="Bexo Hero Illustration" 
                className="w-full h-auto object-contain max-h-[150px]"
              />
            </div>
          </div>

          {/* Right Column: Login Card */}
          <div className="col-span-6 flex flex-col items-center justify-center">
            <div className="w-full max-w-[420px] bg-white dark:bg-[#111113] rounded-2xl p-6 sm:p-7 border border-zinc-200 dark:border-zinc-800 text-center">
              
              {/* Alert Feedback */}
              {errorMsg && (
                <div className="mb-3.5 space-y-2.5">
                  <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 rounded-[10px] flex items-start gap-2 text-left">
                    <AlertCircle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5 stroke-[1.5]" />
                    <p className="text-red-700 dark:text-red-300 text-xs leading-relaxed">{errorMsg}</p>
                  </div>
                  {showWhatsappEscalation && (
                    <AccountSupportCard
                      href={loginWhatsappSupportUrl}
                      description="বারবার চেষ্টা করেও লগইন হচ্ছে না। WhatsApp-এ জানালে আমাদের টিম সহায়তা করবে।"
                      buttonLabel="WhatsApp সাপোর্টে মেসেজ দিন"
                      supportNumber={loginWhatsappNumber}
                    />
                  )}
                </div>
              )}
              {successMsg && (
                <div className="mb-3.5 p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 rounded-[10px] flex items-start gap-2 text-left">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5 stroke-[1.5]" />
                  <p className="text-emerald-700 dark:text-emerald-300 text-xs leading-relaxed">{successMsg}</p>
                </div>
              )}

              {/* ================= OTP VERIFICATION SCREEN ================= */}
              {otpSent ? (
                <div className="relative">
                  <GlassButton
                    type="button"
                    onClick={() => {
                      setOtpSent(false);
                      setOtpError('');
                    }}
                    className="absolute -top-2 -right-2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 w-9 h-9 flex items-center justify-center rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                    title="পূর্ববর্তী ধাপে ফিরুন"
                    aria-label="পূর্ববর্তী ধাপে ফিরুন"
                   tint={0.5}>
                    <X className="w-4 h-4 stroke-[1.5]" />
                  </GlassButton>

                  <div className="w-full flex justify-center mb-3 select-none">
                    <img 
                      src="/assets/aistudio/bexo_otp_mail_icon.png" 
                      alt="OTP Mail Sent Badge" 
                      className="w-11 h-11 object-contain"
                    />
                  </div>

                  <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-center mb-1 text-zinc-900 dark:text-zinc-50">
                    <span className="text-[#c2410c]">OTP</span> পাঠানো হয়েছে
                  </h2>

                  <p className="text-xs text-zinc-500 dark:text-zinc-400 text-center leading-relaxed mb-4">
                    আপনার জিমেইল ঠিকানায় একটি OTP পাঠানো হয়েছে।<br />
                    নিচে OTP টি যুক্ত করুন।
                  </p>

                  <form onSubmit={handleVerifyOtp} className="space-y-4">
                    <div className="flex items-center justify-center gap-2" onPaste={handleOtpPaste}>
                      {otpDigits.map((digit, idx) => {
                        const isActive = activeDigitIndex === idx;
                        return (
                          <input
                            key={idx}
                            ref={el => { otpInputRefs.current[idx] = el; }}
                            type="text"
                            inputMode="numeric"
                            maxLength={1}
                            value={digit}
                            placeholder="0"
                            onFocus={() => setActiveDigitIndex(idx)}
                            onChange={e => handleOtpDigitChange(idx, e.target.value)}
                            onKeyDown={e => handleOtpKeyDown(idx, e)}
                            className={`w-11 h-12 text-center font-semibold text-lg tabular-nums rounded-[10px] transition-colors focus:outline-none ${
                              isActive 
                                ? 'bg-white dark:bg-zinc-900 border-2 border-[#c2410c] ring-2 ring-[#c2410c]/15 text-zinc-900 dark:text-white' 
                                : digit 
                                ? 'bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-white' 
                                : 'bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 text-zinc-400 dark:text-zinc-500 placeholder:text-zinc-300 dark:placeholder:text-zinc-600'
                            }`}
                          />
                        );
                      })}
                    </div>

                    {otpError && (
                      <div className="space-y-2.5">
                        <p className="text-red-600 text-xs font-medium text-center">{otpError}</p>
                        {showWhatsappEscalation && (
                          <AccountSupportCard
                            href={loginWhatsappSupportUrl}
                            description="বারবার চেষ্টা করেও OTP যাচাই হচ্ছে না। WhatsApp-এ জানালে আমাদের টিম সহায়তা করবে।"
                            buttonLabel="WhatsApp সাপোর্টে মেসেজ দিন"
                            supportNumber={loginWhatsappNumber}
                          />
                        )}
                      </div>
                    )}

                    <div className="py-0.5">
                      {resendCooldown > 0 ? (
                        <div className="flex items-center justify-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-400">
                          <Clock className="w-3.5 h-3.5 text-[#c2410c] stroke-[1.5] shrink-0" />
                          <span>OTP পুনরায় পাঠাতে <strong className="text-[#c2410c] font-semibold tabular-nums">{formatTimer(resendCooldown)}</strong> অপেক্ষা করুন</span>
                        </div>
                      ) : (
                        <div className="flex items-center justify-center gap-1.5 text-xs">
                          <span className="text-zinc-500 dark:text-zinc-400">কোড পাননি?</span>
                          <GlassButton
                            type="button"
                            onClick={handleResendOtp}
                            disabled={isResending || (requiresTurnstile && !turnstileToken)}
                            className="font-semibold text-[#c2410c] hover:underline cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                           tint={0.5}>
                            {isResending ? 'পাঠানো হচ্ছে...' : 'পুনরায় কোড পাঠান'}
                          </GlassButton>
                        </div>
                      )}
                    </div>

                    {isDesktopView && resendCooldown <= 0 && requiresTurnstile && (
                      <TurnstileWidget
                        onTokenChange={setTurnstileToken}
                        resetKey={turnstileResetKey}
                        enabled={requiresTurnstile}
                        supportWhatsappUrl={loginWhatsappSupportUrl}
                        supportPrompt="বারবার চেষ্টা করেও যাচাইকরণ সম্পন্ন হয়নি। WhatsApp-এ জানালে আমাদের টিম সহায়তা করবে।"
                        supportLabel="WhatsApp সাপোর্টে মেসেজ দিন"
                        supportNumber={loginWhatsappNumber}
                        onRepeatedFailure={recordFailure}
                      />
                    )}

                    <GlassButton
                      type="submit"
                      disabled={isVerifyingOtp}
                      className="w-full bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold py-2.5 px-5 rounded-[10px] transition-colors flex items-center justify-center gap-2 cursor-pointer text-sm disabled:opacity-50"
                     material="tinted" tint={0.5}>
                      {isVerifyingOtp ? (
                        <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      ) : (
                        <>
                          <span>যাচাই করুন</span>
                          <ArrowRight className="w-4 h-4 stroke-[1.5]" />
                        </>
                      )}
                    </GlassButton>
                  </form>
                </div>
              ) : (
                /* ================= INITIAL LOGIN FORM ================= */
                <div>
                  <div className="mb-5 relative">
                    <div className="flex justify-end mb-2">
                      <div className="relative">
                        <GlassButton
                          type="button"
                          onClick={() => setLangMenuOpen(!langMenuOpen)}
                          aria-label="ভাষা নির্বাচন করুন"
                          aria-expanded={langMenuOpen}
                          className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-zinc-600 dark:text-zinc-300 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg hover:border-zinc-300 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
                         material="tinted" tint={0.5}>
                          <Globe className="w-3 h-3 text-zinc-500 stroke-[1.5]" />
                          <span>{currentLang === 'bn' ? 'বাংলা' : 'English'}</span>
                          <ChevronDown className="w-3 h-3 text-zinc-400 stroke-[1.5]" />
                        </GlassButton>
                        {langMenuOpen && (
                          <div className="absolute right-0 mt-1 w-28 bg-white dark:bg-[#111113] rounded-[10px] shadow-md border border-zinc-200 dark:border-zinc-800 py-1 z-30 text-left">
                            <GlassButton
                              type="button"
                              onClick={() => { setCurrentLang('bn'); changeLanguage('bn'); setLangMenuOpen(false); }}
                              className="w-full text-left px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 cursor-pointer"
                             tint={0.5}>
                              বাংলা
                            </GlassButton>
                            <GlassButton
                              type="button"
                              onClick={() => { setCurrentLang('en'); changeLanguage('en'); setLangMenuOpen(false); }}
                              className="w-full text-left px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 cursor-pointer"
                             tint={0.5}>
                              English
                            </GlassButton>
                          </div>
                        )}
                      </div>
                    </div>
                    <h2 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50 tracking-tight">
                      {currentLang === 'en' ? 'Welcome Back' : 'লগইন করুন'}
                    </h2>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                      {currentLang === 'en' ? 'Sign in to your reseller account' : 'আপনার রিসেলার অ্যাকাউন্টে প্রবেশ করুন'}
                    </p>
                  </div>

                  {isFromLockedProduct && (
                    <div className="mb-4 p-3 rounded-[10px] bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-left">
                      <div className="flex items-start gap-2.5">
                        <div className="w-7 h-7 rounded-lg bg-[#c2410c] text-white flex items-center justify-center shrink-0 mt-0.5">
                          <Lock className="w-3.5 h-3.5 stroke-[1.5]" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-semibold text-amber-900 dark:text-amber-200 leading-snug">
                            লক করা প্রোডাক্টের ছবি ও দাম দেখতে লগইন করুন
                          </p>
                          <p className="text-[11px] text-amber-800/90 dark:text-amber-300/90 mt-0.5 leading-relaxed">
                            নতুন ব্যবহারকারী হলে{' '}
                            <Link
                              to={buildAuthPathWithUnlockRedirect('/register', unlockRedirectTarget, true)}
                              onClick={() => savePendingUnlockRedirect(unlockRedirectTarget)}
                              className="font-semibold text-[#c2410c] dark:text-amber-300 underline hover:opacity-80"
                            >
                              ফ্রি রেজিস্ট্রেশন করুন
                            </Link>
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  <form onSubmit={authMethod === 'otp' ? handleSendOtp : handlePasswordLogin} className="space-y-3">
                    {/* Email Input with Gmail Icon */}
                    <div className="relative">
                      <div className="absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none">
                        <GmailIcon className="w-4 h-4" />
                      </div>
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder={currentLang === 'en' ? 'Email address *' : 'ইমেইল ঠিকানা *'}
                        aria-label={currentLang === 'en' ? 'Email address' : 'ইমেইল ঠিকানা'}
                        required
                        autoComplete="email"
                        className="w-full bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-[10px] py-2.5 pl-10 pr-3 text-sm text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-none focus:border-[#c2410c] focus:ring-2 focus:ring-[#c2410c]/15 transition-colors text-left"
                      />
                    </div>

                    {/* Password Field (when in password mode) */}
                    {authMethod === 'password' && (
                      <div className="relative">
                        <div className="absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none text-zinc-400">
                          <Lock className="w-4 h-4 stroke-[1.5]" />
                        </div>
                        <input
                          type={showPassword ? 'text' : 'password'}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder={currentLang === 'en' ? 'Password *' : 'পাসওয়ার্ড *'}
                          aria-label={currentLang === 'en' ? 'Password' : 'পাসওয়ার্ড'}
                          required
                          autoComplete="current-password"
                          className="w-full bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-[10px] py-2.5 pl-10 pr-11 text-sm text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-none focus:border-[#c2410c] focus:ring-2 focus:ring-[#c2410c]/15 transition-colors text-left"
                        />
                        <GlassButton
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          aria-label={showPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                          className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] rounded-lg"
                         tint={0.5}>
                          {showPassword ? <EyeOff className="h-4 w-4 stroke-[1.5]" /> : <Eye className="h-4 w-4 stroke-[1.5]" />}
                        </GlassButton>
                      </div>
                    )}

                    {/* Options row */}
                    <div className="flex items-center justify-between text-xs pt-0.5">
                      <GlassButton
                        type="button"
                        onClick={() => setAuthMethod(authMethod === 'otp' ? 'password' : 'otp')}
                        className="text-zinc-600 dark:text-zinc-400 hover:text-[#c2410c] underline font-medium cursor-pointer"
                       tint={0.5}>
                        {currentLang === 'en'
                          ? (authMethod === 'otp' ? 'Login with Password' : 'Login with OTP')
                          : (authMethod === 'otp' ? 'পাসওয়ার্ড দিয়ে লগইন করুন' : 'ওটিপি কোড দিয়ে লগইন করুন')}
                      </GlassButton>
                      {authMethod === 'password' && (
                        <Link to="/forgot-password" className="text-[#c2410c] hover:underline font-medium">
                          {currentLang === 'en' ? 'Forgot password?' : 'পাসওয়ার্ড ভুলে গেছেন?'}
                        </Link>
                      )}
                    </div>

                    {isDesktopView && requiresTurnstile && (
                      <TurnstileWidget
                        onTokenChange={setTurnstileToken}
                        resetKey={turnstileResetKey}
                        enabled={requiresTurnstile}
                        supportWhatsappUrl={loginWhatsappSupportUrl}
                        supportPrompt="বারবার চেষ্টা করেও যাচাইকরণ সম্পন্ন হয়নি। WhatsApp-এ জানালে আমাদের টিম সহায়তা করবে।"
                        supportLabel="WhatsApp সাপোর্টে মেসেজ দিন"
                        supportNumber={loginWhatsappNumber}
                        onRepeatedFailure={recordFailure}
                      />
                    )}

                    {/* Submit Button */}
                    <GlassButton
                      type="submit"
                      disabled={isLoading || (requiresTurnstile && !turnstileToken)}
                      className="w-full bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold py-2.5 px-5 rounded-[10px] transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 cursor-pointer text-sm mt-1"
                     material="tinted" tint={0.5}>
                      {isLoading ? (
                        <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      ) : (
                        <>
                          <span>
                            {currentLang === 'en'
                              ? (authMethod === 'otp' ? 'Send OTP' : 'Sign In')
                              : (authMethod === 'otp' ? 'ওটিপি পাঠান' : 'লগইন করুন')}
                          </span>
                          <ArrowRight className="w-4 h-4 stroke-[1.5]" />
                        </>
                      )}
                    </GlassButton>
                  </form>
                </div>
              )}

              {/* Divider */}
              <div className="relative my-4 flex items-center justify-center">
                <div className="w-full border-t border-zinc-200 dark:border-zinc-800" />
                <span className="absolute bg-white dark:bg-[#111113] px-3 text-xs font-medium text-zinc-400">
                  অথবা
                </span>
              </div>

              {/* Social Buttons */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <GlassButton
                  type="button"
                  onClick={() => handleOAuthSignIn('google')}
                  disabled={isLoading || !!socialLoading}
                  className="w-full flex items-center justify-center gap-2 px-3 py-2.5 bg-white dark:bg-[#111113] hover:bg-zinc-50 dark:hover:bg-zinc-900 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-800 rounded-[10px] font-medium text-xs transition-colors cursor-pointer disabled:opacity-60"
                 material="tinted" tint={0.5}>
                  {socialLoading === 'google' ? (
                    <div className="w-3.5 h-3.5 border-2 border-[#4285F4] border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <GoogleIcon className="w-4 h-4 shrink-0" />
                  )}
                  <span className="whitespace-nowrap">Google দিয়ে লগইন</span>
                </GlassButton>

                <GlassButton
                  type="button"
                  onClick={() => handleOAuthSignIn('facebook')}
                  disabled={isLoading || !!socialLoading}
                  className="w-full flex items-center justify-center gap-2 px-3 py-2.5 bg-white dark:bg-[#111113] hover:bg-zinc-50 dark:hover:bg-zinc-900 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-800 rounded-[10px] font-medium text-xs transition-colors cursor-pointer disabled:opacity-60"
                 material="tinted" tint={0.5}>
                  {socialLoading === 'facebook' ? (
                    <div className="w-3.5 h-3.5 border-2 border-[#1877F2] border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <FacebookIcon className="w-4 h-4 shrink-0" />
                  )}
                  <span className="whitespace-nowrap">Facebook দিয়ে লগইন</span>
                </GlassButton>
              </div>

              {/* Bottom Registration Prompt */}
              <div className="mt-4 text-center text-xs">
                <span className="text-zinc-600 dark:text-zinc-400">নতুন ব্যবহারকারী? </span>
                <Link
                  to={buildAuthPathWithUnlockRedirect('/register', unlockRedirectTarget, isFromLockedProduct)}
                  onClick={() => savePendingUnlockRedirect(unlockRedirectTarget)}
                  className="font-semibold text-[#c2410c] hover:underline"
                >
                  রেজিস্ট্রেশন করুন &rarr;
                </Link>
              </div>
            </div>

            {/* Privacy note */}
            <div className="flex items-center justify-center gap-1.5 mt-3 text-zinc-500 dark:text-zinc-400 text-xs text-center">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0 stroke-[1.5]" />
              <span>আপনার তথ্য নিরাপদ। আমরা আপনার গোপনীয়তাকে গুরুত্ব দিই।</span>
            </div>
          </div>

        </div>

        {/* ========================================================= */}
        {/* MOBILE VIEW (Screens under lg)                            */}
        {/* ========================================================= */}
        <div className="lg:hidden flex flex-col items-center w-full max-w-[410px] mx-auto py-2">
          
          {/* Top Mobile Brand Logo */}
          <Link to="/" className="flex flex-col items-center text-center mb-2 select-none">
            <img 
              src="/assets/aistudio/bexo_logo_exact.png" 
              onError={(e) => { (e.currentTarget as HTMLImageElement).src = '/logo.png'; }}
              alt="BexoBD Logo" 
              className="w-10 h-10 object-contain rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-1 mb-1" 
            />
            <div className="flex items-baseline tracking-tight">
              <span className="text-2xl sm:text-3xl font-semibold text-[#e51b23]">Bexo</span>
              <span className="text-2xl sm:text-3xl font-semibold text-[#104b98] dark:text-blue-400">BD</span>
            </div>
            <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 mt-0.5">
              DropShipping &amp; Reselling Platform
            </span>
          </Link>

          {/* Mobile Card */}
          <div className="w-full bg-white dark:bg-[#111113] rounded-2xl p-5 border border-zinc-200 dark:border-zinc-800 text-center">
            
            {/* Error & Success Feedback */}
            {errorMsg && (
              <div className="mb-3 space-y-2.5">
                <div className="p-2.5 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 rounded-[10px] flex items-start gap-2 text-left">
                  <AlertCircle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5 stroke-[1.5]" />
                  <p className="text-red-700 dark:text-red-300 text-xs leading-relaxed">{errorMsg}</p>
                </div>
                {showWhatsappEscalation && (
                  <AccountSupportCard
                    href={loginWhatsappSupportUrl}
                    description="বারবার চেষ্টা করেও লগইন হচ্ছে না। WhatsApp-এ জানালে আমাদের টিম সহায়তা করবে।"
                    buttonLabel="WhatsApp সাপোর্টে মেসেজ দিন"
                    supportNumber={loginWhatsappNumber}
                  />
                )}
              </div>
            )}
            {successMsg && (
              <div className="mb-3 p-2.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 rounded-[10px] flex items-start gap-2 text-left">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5 stroke-[1.5]" />
                <p className="text-emerald-700 dark:text-emerald-300 text-xs leading-relaxed">{successMsg}</p>
              </div>
            )}

            {/* ================= MOBILE OTP VERIFICATION SCREEN ================= */}
            {otpSent ? (
              <div className="relative">
                <GlassButton
                  type="button"
                  onClick={() => {
                    setOtpSent(false);
                    setOtpError('');
                  }}
                  className="absolute -top-2 -right-2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 w-9 h-9 flex items-center justify-center rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                  title="পূর্ববর্তী ধাপে ফিরুন"
                  aria-label="পূর্ববর্তী ধাপে ফিরুন"
                 tint={0.5}>
                  <X className="w-4 h-4 stroke-[1.5]" />
                </GlassButton>

                <div className="w-full flex justify-center mb-2.5 select-none">
                  <img 
                    src="/assets/aistudio/bexo_otp_mail_icon.png" 
                    alt="OTP Mail Sent Badge" 
                    className="w-11 h-11 object-contain"
                  />
                </div>

                <h1 className="text-xl font-semibold tracking-tight text-center mb-1 text-zinc-900 dark:text-zinc-50">
                  <span className="text-[#c2410c]">OTP</span> পাঠানো হয়েছে
                </h1>

                <p className="text-xs text-zinc-500 dark:text-zinc-400 text-center leading-relaxed mb-3.5">
                  আপনার জিমেইল ঠিকানায় একটি OTP পাঠানো হয়েছে।<br />
                  নিচে OTP টি যুক্ত করুন।
                </p>

                <form onSubmit={handleVerifyOtp} className="space-y-3.5">
                  <div className="flex items-center justify-center gap-1.5" onPaste={handleOtpPaste}>
                    {otpDigits.map((digit, idx) => {
                      const isActive = activeDigitIndex === idx;
                      return (
                        <input
                          key={idx}
                          ref={el => { otpInputRefs.current[idx] = el; }}
                          type="text"
                          inputMode="numeric"
                          maxLength={1}
                          value={digit}
                          placeholder="0"
                          onFocus={() => setActiveDigitIndex(idx)}
                          onChange={e => handleOtpDigitChange(idx, e.target.value)}
                          onKeyDown={e => handleOtpKeyDown(idx, e)}
                          className={`w-10 h-11 text-center font-semibold text-base tabular-nums rounded-[10px] transition-colors focus:outline-none ${
                            isActive 
                              ? 'bg-white dark:bg-zinc-900 border-2 border-[#c2410c] ring-2 ring-[#c2410c]/15 text-zinc-900 dark:text-white' 
                              : digit 
                              ? 'bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-white' 
                              : 'bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 text-zinc-400 dark:text-zinc-500 placeholder:text-zinc-300 dark:placeholder:text-zinc-600'
                          }`}
                        />
                      );
                    })}
                  </div>

                  {otpError && (
                    <div className="space-y-2.5">
                      <p className="text-red-600 text-xs font-medium text-center">{otpError}</p>
                      {showWhatsappEscalation && (
                        <AccountSupportCard
                          href={loginWhatsappSupportUrl}
                          description="বারবার চেষ্টা করেও OTP যাচাই হচ্ছে না। WhatsApp-এ জানালে আমাদের টিম সহায়তা করবে।"
                          buttonLabel="WhatsApp সাপোর্টে মেসেজ দিন"
                          supportNumber={loginWhatsappNumber}
                        />
                      )}
                    </div>
                  )}

                  <div className="py-0.5">
                    {resendCooldown > 0 ? (
                      <div className="flex items-center justify-center gap-1 text-xs text-zinc-600 dark:text-zinc-400">
                        <Clock className="w-3.5 h-3.5 text-[#c2410c] stroke-[1.5] shrink-0" />
                        <span>OTP পুনরায় পাঠাতে <strong className="text-[#c2410c] font-semibold tabular-nums">{formatTimer(resendCooldown)}</strong> অপেক্ষা করুন</span>
                      </div>
                    ) : (
                      <div className="flex items-center justify-center gap-1 text-xs">
                        <span className="text-zinc-500 dark:text-zinc-400">কোড পাননি?</span>
                        <GlassButton
                          type="button"
                          onClick={handleResendOtp}
                          disabled={isResending || (requiresTurnstile && !turnstileToken)}
                          className="font-semibold text-[#c2410c] hover:underline cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                         tint={0.5}>
                          {isResending ? 'পাঠানো হচ্ছে...' : 'পুনরায় কোড পাঠান'}
                        </GlassButton>
                      </div>
                    )}
                  </div>

                  {!isDesktopView && resendCooldown <= 0 && requiresTurnstile && (
                    <TurnstileWidget
                      onTokenChange={setTurnstileToken}
                      resetKey={turnstileResetKey}
                      enabled={requiresTurnstile}
                      supportWhatsappUrl={loginWhatsappSupportUrl}
                      supportPrompt="বারবার চেষ্টা করেও যাচাইকরণ সম্পন্ন হয়নি। WhatsApp-এ জানালে আমাদের টিম সহায়তা করবে।"
                      supportLabel="WhatsApp সাপোর্টে মেসেজ দিন"
                      supportNumber={loginWhatsappNumber}
                      onRepeatedFailure={recordFailure}
                    />
                  )}

                  <GlassButton
                    type="submit"
                    disabled={isVerifyingOtp}
                    className="w-full bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold py-2.5 px-4 rounded-[10px] transition-colors flex items-center justify-center gap-1.5 cursor-pointer text-sm disabled:opacity-50"
                   material="tinted" tint={0.5}>
                    {isVerifyingOtp ? (
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <>
                        <span>যাচাই করুন</span>
                        <ArrowRight className="w-4 h-4 stroke-[1.5]" />
                      </>
                    )}
                  </GlassButton>
                </form>
              </div>
            ) : (
              /* ================= MOBILE INITIAL LOGIN FORM ================= */
              <div>
                <div className="text-center mb-4">
                  <h1 className="text-xl font-semibold text-zinc-900 dark:text-zinc-50 tracking-tight">
                    লগইন করুন
                  </h1>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                    আপনার রিসেলার অ্যাকাউন্টে প্রবেশ করুন
                  </p>
                </div>

                <form onSubmit={handlePasswordLogin} className="space-y-3">
                  {/* Email Input */}
                  <div className="relative">
                    <div className="absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none">
                      <GmailIcon className="w-4 h-4" />
                    </div>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="ইমেইল অ্যাড্রেস"
                      aria-label="ইমেইল অ্যাড্রেস"
                      required
                      autoComplete="email"
                      className="w-full bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-[10px] py-2.5 pl-10 pr-3 text-sm text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-none focus:border-[#c2410c] focus:ring-2 focus:ring-[#c2410c]/15 transition-colors text-left"
                    />
                  </div>

                  {/* Password field */}
                  <div className="relative">
                    <div className="absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none text-zinc-400">
                      <Lock className="w-4 h-4 stroke-[1.5]" />
                    </div>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="পাসওয়ার্ড"
                      aria-label="পাসওয়ার্ড"
                      required
                      autoComplete="current-password"
                      className="w-full bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-[10px] py-2.5 pl-10 pr-11 text-sm text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-none focus:border-[#c2410c] focus:ring-2 focus:ring-[#c2410c]/15 transition-colors text-left"
                    />
                    <GlassButton
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                      className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] rounded-lg"
                     tint={0.5}>
                      {showPassword ? <EyeOff className="h-4 w-4 stroke-[1.5]" /> : <Eye className="h-4 w-4 stroke-[1.5]" />}
                    </GlassButton>
                  </div>

                  {/* Remember Me & Forgot Password Row */}
                  <div className="flex items-center justify-between text-xs pt-0.5 px-0.5">
                    <label className="flex items-center gap-1.5 cursor-pointer select-none text-zinc-700 dark:text-zinc-300 font-medium">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="w-3.5 h-3.5 rounded border-zinc-300 text-[#c2410c] focus:ring-[#c2410c]"
                      />
                      <span>আমাকে মনে রাখুন</span>
                    </label>
                    <Link to="/forgot-password" className="text-[#c2410c] hover:underline font-medium">
                      পাসওয়ার্ড ভুলে গেছেন?
                    </Link>
                  </div>

                  {!isDesktopView && requiresTurnstile && (
                    <TurnstileWidget
                      onTokenChange={setTurnstileToken}
                      resetKey={turnstileResetKey}
                      enabled={requiresTurnstile}
                      supportWhatsappUrl={loginWhatsappSupportUrl}
                      supportPrompt="বারবার চেষ্টা করেও যাচাইকরণ সম্পন্ন হয়নি। WhatsApp-এ জানালে আমাদের টিম সহায়তা করবে।"
                      supportLabel="WhatsApp সাপোর্টে মেসেজ দিন"
                      supportNumber={loginWhatsappNumber}
                      onRepeatedFailure={recordFailure}
                    />
                  )}

                  {/* Submit Button */}
                  <GlassButton
                    type="submit"
                    disabled={isLoading || (requiresTurnstile && !turnstileToken)}
                    className="w-full bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold py-2.5 px-4 rounded-[10px] transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-1.5 cursor-pointer text-sm mt-1"
                   material="tinted" tint={0.5}>
                    {isLoading ? (
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <>
                        <span>লগইন করুন</span>
                        <ArrowRight className="w-4 h-4 stroke-[1.5]" />
                      </>
                    )}
                  </GlassButton>
                </form>
              </div>
            )}

            {/* Divider & Social Login */}
            {!otpSent && (
              <>
                <div className="relative my-3.5 flex items-center justify-center">
                  <div className="w-full border-t border-zinc-200 dark:border-zinc-800" />
                  <span className="absolute bg-white dark:bg-[#111113] px-2.5 text-xs font-medium text-zinc-400">
                    অথবা
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <GlassButton
                    type="button"
                    onClick={() => handleOAuthSignIn('google')}
                    disabled={isLoading || !!socialLoading}
                    className="w-full flex items-center justify-center gap-2 px-3 py-2.5 bg-white dark:bg-[#111113] hover:bg-zinc-50 dark:hover:bg-zinc-900 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-800 rounded-[10px] font-medium text-xs transition-colors cursor-pointer disabled:opacity-60"
                   material="tinted" tint={0.5}>
                    {socialLoading === 'google' ? (
                      <div className="w-3.5 h-3.5 border-2 border-[#4285F4] border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <GoogleIcon className="w-4 h-4 shrink-0" />
                    )}
                    <span className="whitespace-nowrap">Google দিয়ে লগইন</span>
                  </GlassButton>

                  <GlassButton
                    type="button"
                    onClick={() => handleOAuthSignIn('facebook')}
                    disabled={isLoading || !!socialLoading}
                    className="w-full flex items-center justify-center gap-2 px-3 py-2.5 bg-white dark:bg-[#111113] hover:bg-zinc-50 dark:hover:bg-zinc-900 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-800 rounded-[10px] font-medium text-xs transition-colors cursor-pointer disabled:opacity-60"
                   material="tinted" tint={0.5}>
                    {socialLoading === 'facebook' ? (
                      <div className="w-3.5 h-3.5 border-2 border-[#1877F2] border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <FacebookIcon className="w-4 h-4 shrink-0" />
                    )}
                    <span className="whitespace-nowrap">Facebook দিয়ে লগইন</span>
                  </GlassButton>
                </div>
              </>
            )}

            {/* Bottom Registration Prompt */}
            <div className="mt-4 text-center text-xs">
              <span className="text-zinc-600 dark:text-zinc-400">অ্যাকাউন্ট নেই? </span>
              <Link
                to={buildAuthPathWithUnlockRedirect('/register', unlockRedirectTarget, isFromLockedProduct)}
                onClick={() => savePendingUnlockRedirect(unlockRedirectTarget)}
                className="font-semibold text-[#c2410c] hover:underline"
              >
                রেজিস্ট্রেশন করুন &rarr;
              </Link>
            </div>

          </div>

          <p className="mt-4 text-xs text-zinc-500 dark:text-zinc-400 text-center">
            আপনার তথ্য নিরাপদ · BexoBD
          </p>

        </div>

      </main>

      <footer className="hidden lg:block w-full py-4 text-center text-xs text-zinc-500 dark:text-zinc-400 border-t border-zinc-200/70 dark:border-zinc-800/70">
        BexoBD Dropshipping &amp; Wholesale Reselling Platform
      </footer>

    </div>
  );
}
