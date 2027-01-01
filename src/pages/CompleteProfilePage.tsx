import React, { useState, useEffect, FormEvent } from 'react';
import { useNavigate, Link, useLocation } from 'react-router-dom';
import { 
  AlertCircle, 
  User, 
  Phone, 
  Store, 
  MapPin, 
  ArrowRight,
  CheckCircle2,
  Lock,
  Eye,
  EyeOff,
  UserPlus,
  MessageCircle,
  Home,
  Globe,
  Building2
} from 'lucide-react';
import { supabase, getFriendlyAuthErrorMessage, extractOAuthErrorFromUrl } from '../lib/supabase';
import { useAuth, isMissingColumnError } from '../contexts/AuthContext';
import { profileApi } from '../features/profile/services/profileApi';
import { queryClient, QUERY_KEYS } from '../lib/queryClient';
import { notifyChangeEvent } from '../lib/changeNotificationService';
import { getDivisionForDistrict, normalizeDistrictName } from '../data/bangladeshGeoData';
import { BangladeshLocationFields } from '../components/ui/BangladeshLocationFields';
import Navbar from '../components/Navbar';
import SEO from '../components/SEO';
import {
  clearPendingUnlockRedirect,
  readPendingUnlockRedirect,
} from '../lib/unlockRedirect';
import {
  getSiteSocialSettings,
  DEFAULT_SITE_SETTINGS,
  DEFAULT_REGISTRATION_SUPPORT_WHATSAPP,
  buildRegistrationWhatsappSupportUrl,
  type SiteSocialSettings
} from '../lib/siteSettingsService';
import PasskeyPendingGate from '../components/auth/PasskeyPendingGate';
import { GlassButton } from '@/components/liquid-glass';

function normalizeBangladeshPhone(raw: string): string {
  const bnToEn = raw.replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)));
  let digits = bnToEn.replace(/\D/g, '');
  if (digits.startsWith('8801') && digits.length === 13) {
    digits = digits.slice(2);
  }
  return digits;
}

const PASSWORD_MIN_LENGTH = 6;
const PASSWORD_MAX_LENGTH = 20;

export default function CompleteProfilePage() {
  const { session, profile, loading, passkeyStatus, refreshProfile, updateProfileState } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  // Retrieve verified email from session or navigation state
  const verifiedEmail = session?.user?.email || (location.state as any)?.email || '';

  // Form Fields
  const [personalName, setPersonalName] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [facebookUrl, setFacebookUrl] = useState('');
  const [district, setDistrict] = useState('');
  const [thana, setThana] = useState('');
  const [unionArea, setUnionArea] = useState('');
  const [address, setAddress] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [sellerCode, setSellerCode] = useState(() => {
    const stateCode = (location.state as any)?.initialReferralCode;
    if (stateCode) return stateCode;
    try {
      return sessionStorage.getItem('bexo_pending_referral_code') || '';
    } catch {
      return '';
    }
  });

  // UI States
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [completedEmail, setCompletedEmail] = useState('');
  const [siteSettings, setSiteSettings] = useState<SiteSocialSettings>(DEFAULT_SITE_SETTINGS);
  const isSubmittingRef = React.useRef(false);
  const emailChangeHandledRef = React.useRef(false);

  const isEmailChangeCallback = React.useMemo(() => {
    if (location.pathname !== '/auth/callback') return false;
    const searchParams = new URLSearchParams(location.search);
    const hashRaw = location.hash.startsWith('#') ? location.hash.slice(1) : location.hash;
    const hashParams = new URLSearchParams(hashRaw);
    const urlType = (searchParams.get('type') || hashParams.get('type') || '').toLowerCase();
    const urlMessage = (searchParams.get('message') || hashParams.get('message') || '').toLowerCase();
    return (
      urlType === 'email_change' ||
      urlMessage.includes('other email') ||
      urlMessage.includes('confirmation link accepted')
    );
  }, [location.pathname, location.search, location.hash]);

  const [processingEmailChange, setProcessingEmailChange] = useState(isEmailChangeCallback);

  useEffect(() => {
    getSiteSocialSettings().then(setSiteSettings).catch(() => {});
  }, []);

  // Handle /auth/callback?type=email_change and USER_UPDATED without rendering registration UI
  useEffect(() => {
    if (location.pathname !== '/auth/callback') return;

    let cancelled = false;

    const finalizeEmailChange = async () => {
      if (emailChangeHandledRef.current) return;
      emailChangeHandledRef.current = true;
      setProcessingEmailChange(true);

      const urlError = extractOAuthErrorFromUrl();
      if (urlError) {
        if (!cancelled) {
          navigate('/dashboard/settings/profile/security/email', {
            replace: true,
            state: { emailChangeError: urlError },
          });
        }
        return;
      }

      try {
        const searchParams = new URLSearchParams(location.search);
        const hashRaw = location.hash.startsWith('#') ? location.hash.slice(1) : location.hash;
        const hashParams = new URLSearchParams(hashRaw);
        const urlMessage = (searchParams.get('message') || hashParams.get('message') || '').toLowerCase();
        const isPartialMessage =
          urlMessage.includes('other email') ||
          urlMessage.includes('confirmation link accepted');

        // Refresh session to pick up latest confirmed Auth user.email / pending user.new_email
        const { data: refreshed } = await supabase.auth.refreshSession().catch(() => ({
          data: { session: null, user: null },
        }));
        const { data: userRes } = await supabase.auth.getUser().catch(() => ({
          data: { user: null },
        }));
        const confirmedUser = userRes?.user || refreshed?.user || refreshed?.session?.user || null;

        if (!confirmedUser) {
          if (!cancelled) {
            navigate('/login', { replace: true });
          }
          return;
        }

        // Refetch profile from server and update cache strictly from confirmed Auth email
        queryClient.invalidateQueries({ queryKey: QUERY_KEYS.authProfile(confirmedUser.id) });
        queryClient.invalidateQueries({ queryKey: [...QUERY_KEYS.sellerProfile, confirmedUser.id] });
        const latestProfile = await profileApi.getProfile(true);
        const confirmedEmail = confirmedUser.email || latestProfile.email || '';
        if (confirmedEmail) {
          updateProfileState({ email: confirmedEmail });
          queryClient.setQueryData(
            [...QUERY_KEYS.sellerProfile, confirmedUser.id],
            { ...latestProfile, email: confirmedEmail }
          );
          try {
            localStorage.setItem('bexo_remembered_email', confirmedEmail);
          } catch {}
        }
        await refreshProfile(true).catch(() => {});

        if (cancelled) return;

        if (confirmedUser.new_email || isPartialMessage) {
          navigate('/dashboard/settings/profile/security/email', {
            replace: true,
            state: {
              emailChangeStatus: 'partial',
              pendingEmail: confirmedUser.new_email || undefined,
            },
          });
        } else {
          if (confirmedEmail) {
            void notifyChangeEvent({
              eventType: 'email_changed',
              metadata: {
                oldEmail: latestProfile.email && latestProfile.email !== confirmedEmail ? latestProfile.email : undefined,
                newEmail: confirmedEmail,
              },
              idempotencyKey: `email_changed:${confirmedEmail}`,
            });
          }
          navigate('/dashboard/settings/profile/security', {
            replace: true,
            state: {
              emailChangeStatus: 'confirmed',
              email: confirmedEmail || undefined,
            },
          });
        }
      } catch (err) {
        if (!cancelled) {
          navigate('/dashboard/settings/profile/security/email', {
            replace: true,
            state: { emailChangeError: getFriendlyAuthErrorMessage(err) },
          });
        }
      }
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'USER_UPDATED') {
        void finalizeEmailChange();
      }
    });

    if (isEmailChangeCallback) {
      // Allow Supabase URL token detection to complete before calling refreshSession
      const timer = setTimeout(() => {
        void finalizeEmailChange();
      }, 250);
      return () => {
        cancelled = true;
        clearTimeout(timer);
        subscription.unsubscribe();
      };
    }

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, [isEmailChangeCallback, location.pathname, location.search, location.hash, navigate, refreshProfile, updateProfileState]);

  useEffect(() => {
    // If submission is underway, email-change callback is processing, or celebration modal is showing, do not auto-redirect!
    if (
      loading ||
      processingEmailChange ||
      isEmailChangeCallback ||
      isSubmitted ||
      isSubmittingRef.current ||
      showSuccessModal
    ) {
      return;
    }

    if (!session) {
      navigate('/login', { replace: true });
      return;
    }

    if (passkeyStatus === 'checking' || passkeyStatus === 'pending_passkey') {
      return;
    }

    const hasBasicInfo = Boolean(
      (profile?.personal_name && (profile?.mobile_number || profile?.phone)) ||
      (session.user?.user_metadata?.personal_name && (session.user?.user_metadata?.mobile_number || session.user?.user_metadata?.phone)) ||
      (session.user?.user_metadata?.full_name && (session.user?.user_metadata?.phone || session.user?.phone))
    );

    if (profile?.profile_completed || hasBasicInfo) {
      const pendingRedirect = readPendingUnlockRedirect();
      clearPendingUnlockRedirect();
      navigate(pendingRedirect || '/dashboard', { replace: true });
      return;
    }

    // Pre-populate fields from profile or session metadata
    if (profile) {
      if (profile.personal_name && !personalName) setPersonalName(profile.personal_name);
      if (profile.mobile_number && !mobileNumber) setMobileNumber(profile.mobile_number);
      if (profile.whatsapp_number && !whatsappNumber) setWhatsappNumber(profile.whatsapp_number);
      if (profile.business_name && !businessName) setBusinessName(profile.business_name);
      if ((profile as any).facebook_url && !facebookUrl) setFacebookUrl((profile as any).facebook_url);
      if (profile.district && !district) setDistrict(profile.district);
      if (profile.thana && !thana) setThana(profile.thana);
      if ((profile as any).union_area && !unionArea) setUnionArea((profile as any).union_area);
      if (profile.address && !address) setAddress(profile.address);
    } else if (session.user?.user_metadata?.full_name && !personalName) {
      setPersonalName(session.user.user_metadata.full_name);
    }
  }, [session, profile, loading, passkeyStatus, navigate, isSubmitted, showSuccessModal]);

  const handleProfileSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    // Validation
    const normalizedPhone = normalizeBangladeshPhone(mobileNumber);
    if (!normalizedPhone) {
      setErrorMsg('মোবাইল নম্বর প্রদান করুন।');
      return;
    }
    if (!/^01[3-9]\d{8}$/.test(normalizedPhone)) {
      setErrorMsg('সঠিক ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর দিন (০১৩–০১৯ দিয়ে শুরু, যেমন: 017XXXXXXXX)।');
      return;
    }
    if (!personalName.trim()) {
      setErrorMsg('ব্যক্তিগত নাম প্রদান করুন।');
      return;
    }
    const cleanWhatsapp = whatsappNumber.trim() ? normalizeBangladeshPhone(whatsappNumber) : '';
    if (cleanWhatsapp && !/^01[3-9]\d{8}$/.test(cleanWhatsapp)) {
      setErrorMsg('সঠিক ১১ ডিজিটের WhatsApp নম্বর দিন অথবা ঘরটি খালি রাখুন।');
      return;
    }
    if (!businessName.trim()) {
      setErrorMsg('শপ বা ফেসবুক পেজের নাম প্রদান করুন।');
      return;
    }
    const cleanFacebookUrl = facebookUrl.trim();
    if (cleanFacebookUrl && !/^https?:\/\/.+/i.test(cleanFacebookUrl)) {
      setErrorMsg('সঠিক ফেসবুক পেজ লিংক দিন (যেমন: https://facebook.com/yourpage) অথবা খালি রাখুন।');
      return;
    }
    if (!district.trim()) {
      setErrorMsg('জেলা / শহর নির্বাচন করুন।');
      return;
    }
    if (!thana.trim()) {
      setErrorMsg('থানা / উপজেলা / এলাকা নির্বাচন করুন।');
      return;
    }
    if (!address.trim() || address.trim().length < 5) {
      setErrorMsg('সম্পূর্ণ বিস্তারিত ঠিকানা লিখুন (কমপক্ষে ৫ অক্ষর)।');
      return;
    }
    if (password.length < PASSWORD_MIN_LENGTH) {
      setErrorMsg('পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে (৬ থেকে ২০ অক্ষরের মধ্যে)।');
      return;
    }
    if (password.length > PASSWORD_MAX_LENGTH) {
      setErrorMsg('পাসওয়ার্ড সর্বোচ্চ ২০ অক্ষরের হতে পারবে (৬ থেকে ২০ অক্ষরের মধ্যে)।');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('পাসওয়ার্ড দুটি মিলছে না।');
      return;
    }

    if (!session?.user) {
      setErrorMsg('সেশন পাওয়া যায়নি। দয়া করে পুনরায় লগইন করুন।');
      return;
    }

    isSubmittingRef.current = true;
    setIsLoading(true);

    try {
      // 1. Update Profile in Supabase DB
      const cleanPhone = normalizedPhone;
      const canonicalDistrict = normalizeDistrictName(district.trim());
      const resolvedDivision = getDivisionForDistrict(canonicalDistrict)?.name || '';
      const userEmail = session.user.email || verifiedEmail || '';
      setCompletedEmail(userEmail);

      const profilePayload: Record<string, any> = {
        id: session.user.id,
        email: userEmail,
        personal_name: personalName.trim(),
        business_name: businessName.trim(),
        mobile_number: cleanPhone,
        whatsapp_number: cleanWhatsapp || cleanPhone,
        facebook_url: cleanFacebookUrl || null,
        district: canonicalDistrict,
        thana: thana.trim(),
        union_area: unionArea.trim() || null,
        address: address.trim(),
        referred_by_code: sellerCode.trim().toUpperCase() || null,
        profile_completed: true,
        updated_at: new Date().toISOString(),
      };

      // Resilient upsert: gracefully drop optional columns if a table lacks them
      const optionalColumns = ['union_area', 'facebook_url', 'whatsapp_number', 'thana'];
      const payloadToSave = { ...profilePayload };
      let profileError: any = null;
      for (let attempt = 0; attempt <= optionalColumns.length; attempt++) {
        const res = await supabase.from('profiles').upsert(payloadToSave);
        profileError = res.error;
        if (!profileError || !isMissingColumnError(profileError)) break;
        const msg = String(profileError.message || '');
        const matchedOpt = optionalColumns.find((col) => col in payloadToSave && msg.includes(col));
        if (matchedOpt) {
          delete payloadToSave[matchedOpt];
        } else {
          const nextOpt = optionalColumns.find((col) => col in payloadToSave);
          if (!nextOpt) break;
          delete payloadToSave[nextOpt];
        }
      }
      if (profileError) throw profileError;

      // 2. Update Password & extra profile metadata in Supabase Auth
      const { error: passwordError } = await supabase.auth.updateUser({
        password: password,
        data: {
          thana: thana.trim(),
          division: resolvedDivision || undefined,
          union_area: unionArea.trim() || undefined,
          whatsapp_number: cleanWhatsapp || cleanPhone,
          facebook_url: cleanFacebookUrl || undefined,
        },
      });

      if (passwordError) throw passwordError;

      // 3. Save remembered email, user-scoped cached profile, and sync auth state
      const cachedFullProfile = {
        ...profilePayload,
        thana: thana.trim(),
        role: profile?.role || 'reseller',
      };
      try {
        const fullCached = JSON.stringify(cachedFullProfile);
        localStorage.setItem(`bexo_profile_${session.user.id}`, fullCached);
        localStorage.setItem('bexo_remembered_email', userEmail);
        sessionStorage.removeItem('bexo_pending_referral_code');
      } catch { /* ignore */ }

      updateProfileState(cachedFullProfile);

      // 4. Mark as submitted and show success celebration popup while syncing profile cleanly
      setIsSubmitted(true);
      setShowSuccessModal(true);
      setIsLoading(false);

      void refreshProfile().catch(() => {});

    } catch (err: any) {
      isSubmittingRef.current = false;
      setIsLoading(false);
      setErrorMsg(getFriendlyAuthErrorMessage(err));
    }
  };

  const handleOkClick = async () => {
    setShowSuccessModal(false);
    await refreshProfile().catch(() => {});
    const pendingRedirect = readPendingUnlockRedirect();
    clearPendingUnlockRedirect();
    navigate(pendingRedirect || '/dashboard', { replace: true });
  };

  if (loading || processingEmailChange) {
    return (
      <div className="min-h-screen bg-[#fafaf9] dark:bg-[#09090b] flex flex-col items-center justify-center p-4">
        <div className="w-8 h-8 border-2 border-[#c2410c] border-t-transparent rounded-full animate-spin mb-3" />
      </div>
    );
  }

  if (
    !isEmailChangeCallback &&
    session &&
    passkeyStatus === 'pending_passkey'
  ) {
    return <PasskeyPendingGate />;
  }

  const inputContainerClass = "relative flex items-center bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 py-2.5 focus-within:ring-2 focus-within:ring-[#c2410c]/15 focus-within:border-[#c2410c] transition-colors";
  const iconClass = "w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0 stroke-[1.5]";
  const labelClass = "block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5";

  const isPopupMode =
    new URLSearchParams(location.search).get('popup') === '1' ||
    (typeof window !== 'undefined' && Boolean(window.opener));

  return (
    <div className="min-h-screen bg-[#fafaf9] dark:bg-[#09090b] flex flex-col transition-colors duration-200 font-sans">
      <SEO
        title="প্রোফাইল সম্পন্ন করুন | BexoBD Dropshipping"
        description="Complete your BexoBD Dropshipping reseller profile and shop details in Bangladesh."
        path="/complete-profile"
        noindex
      />

      {!isPopupMode && <Navbar />}

      <main className="flex-1 w-full flex flex-col items-center justify-center p-4 sm:p-6 pb-24 lg:pb-16">
        {/* Main Content Column */}
        <div className="w-full max-w-[540px] flex flex-col items-center pt-2 pb-4">
        
        {/* Logo Section */}
        <div className="text-center w-full mb-4 select-none">
          <Link to="/" className="inline-block">
            <h1 className="text-3xl font-bold tracking-tight">
              <span className="text-[#e51b23]">Bexo</span>
              <span className="text-[#104b98] dark:text-blue-400">BD</span>
            </h1>
          </Link>
          <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mt-1">
            Dropshipping &amp; Reselling Platform
          </p>
        </div>

        {/* Profile Card */}
        <div className="w-full bg-white dark:bg-[#111113] rounded-2xl border border-zinc-200 dark:border-zinc-800 p-5 sm:p-6">
          {/* 2-Step Registration Progress Stepper */}
          <div className="mb-4 flex items-center justify-center gap-2 text-[11px] font-semibold">
            <span className="px-2.5 py-1 rounded-[8px] bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
              ধাপ ১/২: ইমেইল যাচাই ✓
            </span>
            <ArrowRight className="w-3 h-3 text-zinc-400 shrink-0 stroke-[1.5]" />
            <span className="px-2.5 py-1 rounded-[8px] bg-orange-50 dark:bg-orange-950/30 text-[#c2410c] dark:text-orange-300 border border-orange-200 dark:border-orange-900/50">
              ধাপ ২/২: প্রোফাইল সম্পন্ন
            </span>
          </div>
          
          {/* Header with Verified Email Badge */}
          <div className="text-center mb-4">
            <div className="inline-flex items-center justify-center w-11 h-11 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl mb-2.5">
              <UserPlus className="w-5 h-5 text-[#c2410c] stroke-[1.5]" />
            </div>

            {/* Verified Email Banner */}
            <div className="flex flex-col items-center justify-center gap-1.5 w-full">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 rounded-[8px] max-w-full">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 stroke-[1.5]" />
                <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-100 truncate max-w-[210px]">
                  {verifiedEmail || 'ইমেইল ভেরিফাইড'}
                </span>
                <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-900/60 px-1.5 py-0.5 rounded shrink-0">
                  ভেরিফাইড
                </span>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                আপনার তথ্য দিয়ে সহজেই অ্যাকাউন্ট তৈরি করুন
              </p>
            </div>
          </div>

          {/* Form */}
          <form onSubmit={handleProfileSubmit} className="space-y-3.5">
            
            {errorMsg && (
              <div className="p-2.5 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 rounded-xl flex items-start gap-1.5">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" strokeWidth={1.5} />
                <p className="text-xs text-red-700 dark:text-red-400 font-medium leading-relaxed">{errorMsg}</p>
              </div>
            )}

            {/* SECTION 1: Personal Information */}
            <div className="p-3.5 sm:p-4 rounded-xl bg-zinc-50/70 dark:bg-zinc-900/40 border border-zinc-200/80 dark:border-zinc-800 space-y-3.5">
              <div className="flex items-center gap-2 pb-2 border-b border-zinc-200/70 dark:border-zinc-800">
                <User className="w-4 h-4 text-[#104b98] dark:text-blue-400 shrink-0" strokeWidth={1.5} />
                <h2 className="text-xs sm:text-[13px] font-bold text-zinc-900 dark:text-zinc-100">
                  ১. ব্যক্তিগত তথ্য (Personal Information)
                </h2>
              </div>

              {/* Personal Name */}
              <div>
                <label className={labelClass}>পূর্ণ নাম <span className="text-red-500">*</span></label>
                <div className={inputContainerClass}>
                  <div className="mr-2.5">
                    <User className={iconClass} />
                  </div>
                  <input
                    type="text"
                    value={personalName}
                    onChange={(e) => setPersonalName(e.target.value)}
                    placeholder="আপনার পূর্ণ নাম লিখুন"
                    autoComplete="name"
                    className="w-full bg-transparent border-none focus:ring-0 text-zinc-900 dark:text-white placeholder-zinc-400 dark:placeholder-zinc-600 font-medium text-xs sm:text-sm p-0 outline-none"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {/* Mobile Number */}
                <div>
                  <label className={labelClass}>মোবাইল নম্বর <span className="text-red-500">*</span></label>
                  <div className={inputContainerClass}>
                    <div className="mr-2.5">
                      <Phone className={iconClass} />
                    </div>
                    <input
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      value={mobileNumber}
                      onChange={(e) => setMobileNumber(e.target.value)}
                      placeholder="017XXXXXXXX"
                      className="w-full bg-transparent border-none focus:ring-0 text-zinc-900 dark:text-white placeholder-zinc-400 dark:placeholder-zinc-600 font-medium text-xs sm:text-sm p-0 outline-none tabular-nums"
                      required
                    />
                  </div>
                  {(() => {
                    const norm = normalizeBangladeshPhone(mobileNumber);
                    if (norm.length > 0 && !/^01[3-9]\d{8}$/.test(norm)) {
                      return (
                        <p className="mt-1 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                          ০১৩–০১৯ দিয়ে শুরু ১১ ডিজিটের নম্বর দিন।
                        </p>
                      );
                    }
                    return null;
                  })()}
                </div>

                {/* WhatsApp Number */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                      WhatsApp নম্বর <span className="text-zinc-400 font-normal">(ঐচ্ছিক)</span>
                    </label>
                    {mobileNumber && (
                      <GlassButton
                        type="button"
                        onClick={() => setWhatsappNumber(mobileNumber)}
                        className="text-[10px] font-semibold text-[#104b98] dark:text-blue-400 hover:underline cursor-pointer"
                       tint={0.5}>
                        মোবাইলের মতোই
                      </GlassButton>
                    )}
                  </div>
                  <div className={inputContainerClass}>
                    <div className="mr-2.5">
                      <MessageCircle className={iconClass} />
                    </div>
                    <input
                      type="tel"
                      inputMode="tel"
                      value={whatsappNumber}
                      onChange={(e) => setWhatsappNumber(e.target.value)}
                      placeholder="017XXXXXXXX"
                      className="w-full bg-transparent border-none focus:ring-0 text-zinc-900 dark:text-white placeholder-zinc-400 dark:placeholder-zinc-600 font-medium text-xs sm:text-sm p-0 outline-none tabular-nums"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* SECTION 2: Business / Shop Information */}
            <div className="p-3.5 sm:p-4 rounded-xl bg-zinc-50/70 dark:bg-zinc-900/40 border border-zinc-200/80 dark:border-zinc-800 space-y-3.5">
              <div className="flex items-center gap-2 pb-2 border-b border-zinc-200/70 dark:border-zinc-800">
                <Store className="w-4 h-4 text-[#c2410c] dark:text-orange-400 shrink-0" strokeWidth={1.5} />
                <h2 className="text-xs sm:text-[13px] font-bold text-zinc-900 dark:text-zinc-100">
                  ২. শপ ও ব্যবসার তথ্য (Business Information)
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {/* Shop Name */}
                <div>
                  <label className={labelClass}>শপ বা ফেসবুক পেজের নাম <span className="text-red-500">*</span></label>
                  <div className={inputContainerClass}>
                    <div className="mr-2.5">
                      <Store className={iconClass} />
                    </div>
                    <input
                      type="text"
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      placeholder="যেমন: Bexo Fashion House"
                      className="w-full bg-transparent border-none focus:ring-0 text-zinc-900 dark:text-white placeholder-zinc-400 dark:placeholder-zinc-600 font-medium text-xs sm:text-sm p-0 outline-none"
                      required
                    />
                  </div>
                </div>

                {/* Facebook Page URL */}
                <div>
                  <label className={labelClass}>
                    ফেসবুক পেজ লিংক <span className="text-zinc-400 font-normal">(ঐচ্ছিক)</span>
                  </label>
                  <div className={inputContainerClass}>
                    <div className="mr-2.5">
                      <Globe className={iconClass} />
                    </div>
                    <input
                      type="url"
                      value={facebookUrl}
                      onChange={(e) => setFacebookUrl(e.target.value)}
                      placeholder="https://facebook.com/..."
                      className="w-full bg-transparent border-none focus:ring-0 text-zinc-900 dark:text-white placeholder-zinc-400 dark:placeholder-zinc-600 font-medium text-xs sm:text-sm p-0 outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* SECTION 3: Organized Location & Address */}
            <div className="p-3.5 sm:p-4 rounded-xl bg-zinc-50/70 dark:bg-zinc-900/40 border border-zinc-200/80 dark:border-zinc-800 space-y-3.5">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-zinc-200/70 dark:border-zinc-800">
                <div className="flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-sky-700 dark:text-sky-400 shrink-0" strokeWidth={1.5} />
                  <h2 className="text-xs sm:text-[13px] font-bold text-zinc-900 dark:text-zinc-100">
                    ৩. অবস্থান ও ঠিকানা (Location &amp; Address)
                  </h2>
                </div>
                <span className="text-[10px] font-semibold text-zinc-500 dark:text-zinc-400">
                  ৮ বিভাগ · ৬৪ জেলা
                </span>
              </div>

              <BangladeshLocationFields
                district={district}
                thana={thana}
                onDistrictChange={(nextDistrict) => {
                  setDistrict(nextDistrict);
                  setThana('');
                }}
                onThanaChange={setThana}
                language="bn"
                required
              />

              {/* Union / Area / Post Office */}
              <div>
                <label className={labelClass}>
                  ইউনিয়ন / বাজার / পোস্ট অফিস / শহর এলাকা <span className="text-zinc-400 font-normal">(ঐচ্ছিক)</span>
                </label>
                <div className={inputContainerClass}>
                  <div className="mr-2.5">
                    <Building2 className={iconClass} />
                  </div>
                  <input
                    type="text"
                    value={unionArea}
                    onChange={(e) => setUnionArea(e.target.value)}
                    placeholder="যেমন: মিরপুর-১০, সদর রোড, বকশীবাজার ইউনিয়ন..."
                    className="w-full bg-transparent border-none focus:ring-0 text-zinc-900 dark:text-white placeholder-zinc-400 dark:placeholder-zinc-600 font-medium text-xs sm:text-sm p-0 outline-none"
                  />
                </div>
              </div>

              {/* Detailed Address */}
              <div>
                <label className={labelClass}>সম্পূর্ণ বিস্তারিত ঠিকানা <span className="text-red-500">*</span></label>
                <div className={inputContainerClass}>
                  <div className="mr-2.5 self-start mt-0.5">
                    <Home className={iconClass} />
                  </div>
                  <textarea
                    rows={2}
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="বাসা/হোল্ডিং নম্বর, রোড, গ্রাম বা এলাকার পূর্ণ ঠিকানা লিখুন"
                    className="w-full bg-transparent border-none focus:ring-0 text-zinc-900 dark:text-white placeholder-zinc-400 dark:placeholder-zinc-600 font-medium text-xs sm:text-sm p-0 outline-none resize-none"
                    required
                  />
                </div>
              </div>
            </div>

            {/* SECTION 4: Security & Referral */}
            <div className="p-3.5 sm:p-4 rounded-xl bg-zinc-50/70 dark:bg-zinc-900/40 border border-zinc-200/80 dark:border-zinc-800 space-y-3.5">
              <div className="flex items-center gap-2 pb-2 border-b border-zinc-200/70 dark:border-zinc-800">
                <Lock className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" strokeWidth={1.5} />
                <h2 className="text-xs sm:text-[13px] font-bold text-zinc-900 dark:text-zinc-100">
                  ৪. নিরাপত্তা ও রেফারেল (Security &amp; Referral)
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {/* Password */}
                <div>
                  <label className={labelClass}>পাসওয়ার্ড <span className="text-red-500">*</span></label>
                  <div className={inputContainerClass}>
                    <div className="mr-2.5">
                      <Lock className={iconClass} />
                    </div>
                    <input
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      maxLength={PASSWORD_MAX_LENGTH}
                      placeholder="৬ থেকে ২০ অক্ষরের পাসওয়ার্ড দিন"
                      autoComplete="new-password"
                      className="w-full bg-transparent border-none focus:ring-0 text-zinc-900 dark:text-white placeholder-zinc-400 dark:placeholder-zinc-600 font-medium text-xs sm:text-sm p-0 outline-none pr-8"
                      required
                    />
                    <GlassButton
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                      className="absolute right-0.5 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] rounded-[8px]"
                     tint={0.5}>
                      {showPassword ? <EyeOff className="w-4 h-4" strokeWidth={1.5} /> : <Eye className="w-4 h-4" strokeWidth={1.5} />}
                    </GlassButton>
                  </div>
                  {password.length > 0 && password.length < PASSWORD_MIN_LENGTH ? (
                    <p className="mt-1.5 text-[11px] font-medium text-red-600 dark:text-red-400">
                      পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে (৬ থেকে ২০ অক্ষর)।
                    </p>
                  ) : password.length > PASSWORD_MAX_LENGTH ? (
                    <p className="mt-1.5 text-[11px] font-medium text-red-600 dark:text-red-400">
                      পাসওয়ার্ড সর্বোচ্চ ২০ অক্ষরের হতে পারবে।
                    </p>
                  ) : (
                    <p className="mt-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                      পাসওয়ার্ড ৬ থেকে ২০ অক্ষরের মধ্যে হতে হবে।
                    </p>
                  )}
                </div>

                {/* Confirm Password */}
                <div>
                  <label className={labelClass}>কনফার্ম পাসওয়ার্ড <span className="text-red-500">*</span></label>
                  <div className={inputContainerClass}>
                    <div className="mr-2.5">
                      <Lock className={iconClass} />
                    </div>
                    <input
                      type={showConfirmPassword ? "text" : "password"}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      maxLength={PASSWORD_MAX_LENGTH}
                      placeholder="পাসওয়ার্ডটি পুনরায় লিখুন"
                      autoComplete="new-password"
                      className="w-full bg-transparent border-none focus:ring-0 text-zinc-900 dark:text-white placeholder-zinc-400 dark:placeholder-zinc-600 font-medium text-xs sm:text-sm p-0 outline-none pr-8"
                      required
                    />
                    <GlassButton
                      type="button"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      aria-label={showConfirmPassword ? 'কনফার্ম পাসওয়ার্ড লুকান' : 'কনফার্ম পাসওয়ার্ড দেখুন'}
                      className="absolute right-0.5 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] rounded-[8px]"
                     tint={0.5}>
                      {showConfirmPassword ? <EyeOff className="w-4 h-4" strokeWidth={1.5} /> : <Eye className="w-4 h-4" strokeWidth={1.5} />}
                    </GlassButton>
                  </div>
                </div>
              </div>

              {/* Seller Code */}
              <div>
                <label className={labelClass}>সেলার / রেফারেল কোড <span className="text-zinc-400 font-normal">(ঐচ্ছিক)</span></label>
                <div className={inputContainerClass}>
                  <div className="mr-2.5">
                    <div className="w-4.5 h-4.5 flex items-center justify-center text-[#104b98] dark:text-sky-400">
                      <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                        <path d="M12 1L9 9H1L7 14L5 22L12 17L19 22L17 14L23 9H15L12 1Z"/>
                      </svg>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={sellerCode}
                    onChange={(e) => setSellerCode(e.target.value.toUpperCase())}
                    placeholder="রেফারেল কোড থাকলে দিন"
                    className="w-full bg-transparent border-none focus:ring-0 text-zinc-900 dark:text-white placeholder-zinc-400 dark:placeholder-zinc-600 font-bold tracking-wider text-xs sm:text-sm p-0 outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Submit Button */}
            <GlassButton
              type="submit"
              disabled={isLoading}
              className="w-full bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold text-sm sm:text-base py-3 rounded-[10px] transition-colors flex items-center justify-center gap-1.5 mt-3 cursor-pointer disabled:opacity-50"
             material="tinted" tint={0.5}>
              {isLoading ? (
                <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : (
                <>
                  <span>সাবমিট করুন</span>
                  <ArrowRight className="w-4 h-4 stroke-[1.5]" />
                </>
              )}
            </GlassButton>

          </form>

          {/* Always-accessible WhatsApp Registration Support Footer */}
          <div className="mt-4 pt-3 border-t border-zinc-200 dark:border-zinc-800 text-center">
            <a
              href={buildRegistrationWhatsappSupportUrl({
                whatsappNumber:
                  siteSettings.registration_support_whatsapp || DEFAULT_REGISTRATION_SUPPORT_WHATSAPP,
                email: verifiedEmail,
                customMessage: siteSettings.registration_support_whatsapp_message,
              })}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
            >
              <MessageCircle className="w-3.5 h-3.5 shrink-0 stroke-[1.5]" />
              <span>অ্যাকাউন্ট তৈরিতে সমস্যা? WhatsApp সাপোর্ট (+{siteSettings.registration_support_whatsapp || DEFAULT_REGISTRATION_SUPPORT_WHATSAPP})</span>
            </a>
          </div>
        </div>

      </div>
      </main>

      {/* SUCCESS MODAL */}
      {showSuccessModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-zinc-950/60">
          <div className="bg-white dark:bg-[#111113] rounded-2xl p-6 max-w-[360px] w-full text-center border border-zinc-200 dark:border-zinc-800 shadow-lg">
            
            <div className="inline-flex items-center justify-center mb-4 w-14 h-14 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-emerald-600">
              <CheckCircle2 className="w-8 h-8 stroke-[1.5]" />
            </div>

            <h3 className="text-2xl font-bold text-zinc-900 dark:text-zinc-50 mb-1.5 tracking-tight">
              অভিনন্দন
            </h3>
            
            <div className="space-y-1 mb-5 text-center">
              <p className="text-xs sm:text-sm font-medium text-zinc-600 dark:text-zinc-300">
                আপনার রেজিস্ট্রেশন সফল হয়েছে।
              </p>
              <p className="text-sm font-semibold">
                <span className="text-[#e51b23]">Bexo</span><span className="text-[#104b98] dark:text-blue-400">BD</span>-তে স্বাগতম
              </p>
            </div>

            <GlassButton
              onClick={handleOkClick}
              className="w-full bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold text-sm sm:text-base py-3 rounded-[10px] transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
             material="tinted" tint={0.5}>
              <span>ড্যাশবোর্ডে প্রবেশ করুন</span>
              <ArrowRight className="w-4 h-4 stroke-[1.5]" />
            </GlassButton>
          </div>
        </div>
      )}

    </div>
  );
}
