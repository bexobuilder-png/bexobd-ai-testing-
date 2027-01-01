import React, { useState, useEffect, FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, AlertCircle, CheckCircle2, Lock, ArrowRight, Check } from 'lucide-react';
import { supabase, getFriendlyAuthErrorMessage } from '../lib/supabase';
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
import { notifyPasswordChanged } from '../lib/passwordEmailNotify';
import { GlassButton } from '@/components/liquid-glass';

export default function ResetPasswordPage() {
  const navigate = useNavigate();
  const { refreshProfile } = useAuth();

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isValidSession, setIsValidSession] = useState<boolean | null>(null);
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
    flow: 'reset',
    problemText: errorMsg || 'নতুন পাসওয়ার্ড সেট করতে সমস্যা হচ্ছে।',
  });

  const showWhatsappEscalation = failedAttempts >= 3;

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) {
        setIsValidSession(true);
      } else {
        setTimeout(() => {
          supabase.auth.getSession().then(({ data: { session: s2 } }) => {
            if (s2) {
              setIsValidSession(true);
            } else {
              setIsValidSession(false);
              setErrorMsg('পাসওয়ার্ড রিসেট লিংকটি অবৈধ অথবা এর মেয়াদ শেষ হয়ে গেছে। অনুগ্রহ করে আবার রিসেট অনুরোধ করুন।');
            }
          });
        }, 500);
      }
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY' || session) {
        setIsValidSession(true);
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  const handleUpdatePassword = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (password.length < 6) {
      setErrorMsg('পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('পাসওয়ার্ড দুটি মিলছে না।');
      return;
    }

    setIsLoading(true);

    try {
      const { error } = await supabase.auth.updateUser({
        password: password,
      });

      setIsLoading(false);

      if (error) {
        recordFailure();
        setErrorMsg(getFriendlyAuthErrorMessage(error));
      } else {
        setFailedAttempts(0);
        setSuccessMsg('আপনার নতুন পাসওয়ার্ড সফলভাবে সংরক্ষিত হয়েছে।');
        void notifyPasswordChanged('reset');
        await refreshProfile();
      }
    } catch (err: any) {
      setIsLoading(false);
      recordFailure();
      setErrorMsg(getFriendlyAuthErrorMessage(err));
    }
  };

  return (
    <div className="min-h-screen bg-[#fafaf9] dark:bg-[#09090b] flex flex-col transition-colors duration-200">
      <SEO
        title="নতুন পাসওয়ার্ড সেট করুন | BexoBD Dropshipping"
        description="Set a new password for your BexoBD Dropshipping reseller account."
        path="/reset-password"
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
                description="বারবার চেষ্টা করেও পাসওয়ার্ড পরিবর্তন হচ্ছে না। WhatsApp-এ জানালে আমাদের টিম সহায়তা করবে।"
                buttonLabel="WhatsApp সাপোর্টে মেসেজ দিন"
                supportNumber={supportNumber}
              />
            )}
          </div>
        )}

        {/* Global Success Banner */}
        {successMsg ? (
          <div className="py-4 text-center">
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
              <span>লগইন করুন</span>
              <ArrowRight className="w-4.5 h-4.5 stroke-[1.5]" />
            </Link>
          </div>
        ) : isValidSession === false ? (
          <div className="py-4 text-center">
            <div className="w-14 h-14 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800/50 text-red-600 flex items-center justify-center mx-auto mb-4">
              <AlertCircle className="w-7 h-7 stroke-[1.5]" />
            </div>
            <h2 className="text-xl font-semibold text-zinc-900 dark:text-zinc-50">
              লিংকটি মেয়াদোত্তীর্ণ
            </h2>
            <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-2 mb-6">
              পাসওয়ার্ড রিসেট লিংকটি আর কার্যকর নয়। দয়া করে পুনরায় রিসেট অনুরোধ করুন।
            </p>
            <Link
              to="/forgot-password"
              className="w-full bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] py-3 flex items-center justify-center gap-2 transition-colors"
            >
              পুনরায় রিসেট অনুরোধ করুন
            </Link>
          </div>
        ) : (
          <div className="text-left">
            <div className="text-center mb-6">
              <div className="inline-flex mx-auto mb-3.5 w-14 h-14 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 items-center justify-center text-[#c2410c]">
                <Lock className="w-7 h-7 stroke-[1.5]" />
              </div>
              <h2 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50 tracking-tight">
                নতুন পাসওয়ার্ড সেট করুন
              </h2>
              <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-1">
                কমপক্ষে ৬ অক্ষরের একটি নতুন পাসওয়ার্ড প্রদান করুন
              </p>
            </div>

            <form onSubmit={handleUpdatePassword} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  নতুন পাসওয়ার্ড
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-3.5 text-zinc-400">
                    <Lock className="w-4 h-4 stroke-[1.5]" />
                  </span>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-[10px] pl-10 pr-11 py-3 text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-none focus:border-[#c2410c] focus:ring-2 focus:ring-[#c2410c]/15 text-sm"
                    placeholder="কমপক্ষে ৬টি অক্ষর"
                    aria-label="নতুন পাসওয়ার্ড"
                    required
                  />
                  <GlassButton
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'নতুন পাসওয়ার্ড লুকান' : 'নতুন পাসওয়ার্ড দেখুন'}
                    className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center text-zinc-400 hover:text-zinc-600 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] rounded-lg"
                   tint={0.5}>
                    {showPassword ? <EyeOff className="w-4 h-4 stroke-[1.5]" /> : <Eye className="w-4 h-4 stroke-[1.5]" />}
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
                disabled={isLoading}
                className="w-full bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] py-3 transition-colors disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer mt-2"
               material="tinted" tint={0.5}>
                {isLoading ? (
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

        <div className="mt-6 pt-4 border-t border-zinc-200 dark:border-zinc-800 text-center">
          <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400">
            লগইন করতে চান?{' '}
            <Link to="/login" className="text-[#c2410c] hover:text-[#9a3412] font-semibold inline-flex items-center gap-1 hover:underline">
              <span>লগইন করুন</span>
              <ArrowRight className="w-3.5 h-3.5 stroke-[1.5]" />
            </Link>
          </p>
        </div>

      </div>

      <p className="mt-5 text-xs text-zinc-500 dark:text-zinc-400 text-center">
        নিরাপদ রিসেলার অ্যাকাউন্ট · BexoBD
      </p>
      </main>

    </div>
  );
}
