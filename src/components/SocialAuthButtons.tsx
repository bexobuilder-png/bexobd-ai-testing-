import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase, isSupabaseConfigured, getFriendlyAuthErrorMessage } from '../lib/supabase';
import { useAuth, ensureUserProfile } from '../contexts/AuthContext';
import { queryClient, QUERY_KEYS } from '../lib/queryClient';
import { GlassButton } from '@/components/liquid-glass';

interface SocialAuthButtonsProps {
  mode: 'login' | 'register';
  onError?: (msg: string) => void;
  disabled?: boolean;
  referralCode?: string;
  layout?: 'stacked' | 'grid';
  showDivider?: boolean;
}

export default function SocialAuthButtons({ 
  mode, 
  onError, 
  disabled = false, 
  referralCode,
  layout = 'stacked',
  showDivider = true
}: SocialAuthButtonsProps) {
  const [socialLoading, setSocialLoading] = useState<'google' | 'facebook' | null>(null);
  const navigate = useNavigate();
  const { refreshProfile } = useAuth();
  const popupPollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      if (popupPollTimerRef.current) {
        clearInterval(popupPollTimerRef.current);
        popupPollTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const completeOAuthFlow = async () => {
      localStorage.removeItem('bexo_oauth_popup_active');
      setSocialLoading(null);
      const activeSession = await queryClient.ensureQueryData({
        queryKey: QUERY_KEYS.authSession,
        queryFn: async () => {
          const { data } = await supabase.auth.getSession();
          return data.session ?? null;
        },
      });
      if (activeSession?.user) {
        await ensureUserProfile(activeSession.user);
      }
      await refreshProfile(true);
      const sessionUserId = activeSession?.user?.id;
      const meta = activeSession?.user?.user_metadata || {};
      const hasInfo = Boolean(
        (meta.personal_name || meta.full_name || meta.name) &&
        (meta.mobile_number || meta.phone || activeSession?.user?.phone)
      );
      let isCompleted = hasInfo;
      try {
        const cached = sessionUserId
          ? (localStorage.getItem(`bexo_profile_${sessionUserId}`) || localStorage.getItem('bexo_profile_cache_v2'))
          : null;
        if (cached) {
          const p = JSON.parse(cached);
          if (p && p.id === sessionUserId && (p.profile_completed || (p.personal_name && p.mobile_number))) {
            isCompleted = true;
          }
        }
      } catch {}

      navigate(isCompleted ? '/dashboard' : '/complete-profile', { replace: true });
    };

    const failOAuthFlow = (errMessage: string) => {
      localStorage.removeItem('bexo_oauth_popup_active');
      setSocialLoading(null);
      if (onError && errMessage) {
        onError(errMessage);
      }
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
          // ignore parse error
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
        // ignore if BroadcastChannel unsupported
      }
    }

    window.addEventListener('message', handleMessage);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('message', handleMessage);
      window.removeEventListener('storage', handleStorage);
      if (bc) bc.close();
    };
  }, [navigate, refreshProfile, onError]);

  const handleOAuthSignIn = async (provider: 'google' | 'facebook') => {
    if (disabled || socialLoading) return;
    
    if (onError) onError('');

    if (!isSupabaseConfigured()) {
      if (onError) {
        onError('এই মুহূর্তে সাইন-ইন সেবা সাময়িকভাবে বন্ধ আছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।');
      }
      return;
    }

    if (referralCode && referralCode.trim()) {
      try {
        sessionStorage.setItem('bexo_pending_referral_code', referralCode.trim().toUpperCase());
      } catch {
        // ignore storage error
      }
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
          skipBrowserRedirect: isIframe, // Use popup when inside iframe to avoid X-Frame-Options / CSP blocks
          scopes: (provider as string) === 'facebook' ? 'public_profile,email' : undefined,
          queryParams: provider === 'google' ? {
            access_type: 'offline',
            prompt: 'select_account',
          } : undefined,
        },
      });

      if (error) {
        setSocialLoading(null);
        const errLower = error.message.toLowerCase();
        if (errLower.includes('provider is not enabled') || errLower.includes('unsupported provider')) {
          const providerName = provider === 'google' ? 'Google' : 'Facebook';
          if (onError) {
            onError(`Supabase ড্যাশবোর্ডে ${providerName} প্রোভাইডার এখনও সক্রিয় (Enable) করা হয়নি। Supabase Authentication > Providers > ${providerName} এনাবল করুন।`);
          }
        } else {
          if (onError) onError(getFriendlyAuthErrorMessage(error));
        }
        return;
      }

      if (isIframe && data?.url && /^https:\/\//i.test(data.url)) {
        const popup = window.open(
          data.url,
          'supabase_oauth',
          'width=550,height=680,status=no,toolbar=no,menubar=no,location=no'
        );

        if (!popup || popup.closed || typeof popup.closed === 'undefined') {
          // Popup blocked, open in new tab
          window.open(data.url, '_blank', 'noopener,noreferrer');
        }

        if (popupPollTimerRef.current) {
          clearInterval(popupPollTimerRef.current);
        }
        let elapsedSeconds = 0;
        // Poll actively for session establishment or popup closing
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
              // ignore COOP close restrictions
            }
            localStorage.removeItem('bexo_oauth_popup_active');
            queryClient.setQueryData(QUERY_KEYS.authSession, sessionData.session);
            await ensureUserProfile(sessionData.session.user);
            await refreshProfile(true);
            const sessionUser = sessionData.session.user;
            const meta = sessionUser?.user_metadata || {};
            const hasInfo = Boolean(
              (meta.personal_name || meta.full_name || meta.name) &&
              (meta.mobile_number || meta.phone || sessionUser?.phone)
            );
            let isCompleted = hasInfo;
            try {
              const cached = sessionUser?.id
                ? (localStorage.getItem(`bexo_profile_${sessionUser.id}`) || localStorage.getItem('bexo_profile_cache_v2'))
                : null;
              if (cached) {
                const p = JSON.parse(cached);
                if (p && p.id === sessionUser?.id && (p.profile_completed || (p.personal_name && p.mobile_number))) {
                  isCompleted = true;
                }
              }
            } catch {}
            navigate(isCompleted ? '/dashboard' : '/complete-profile', { replace: true });
            return;
          }

          if ((!popup || popup.closed) && elapsedSeconds >= 3) {
            // Note: Facebook sets Cross-Origin-Opener-Policy which may cause popup.closed to report true while user is still authenticating on facebook.com.
            // Only stop loading if popup.closed is true and no popup flag remains or after timeout.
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
      if (onError) onError(getFriendlyAuthErrorMessage(err));
    }
  };

  const isLogin = mode === 'login';

  const isGrid = layout === 'grid';

  return (
    <div className="w-full">
      <div className={isGrid ? "grid grid-cols-1 sm:grid-cols-2 gap-2.5" : "space-y-2.5"}>
        {/* Google Button */}
        <GlassButton
          type="button"
          id={`social-${mode}-google-btn`}
          disabled={disabled || !!socialLoading}
          onClick={() => handleOAuthSignIn('google')}
          className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-900 rounded-[10px] font-medium text-xs sm:text-sm text-zinc-700 dark:text-zinc-200 transition-colors disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
         material="tinted" tint={0.5}>
          {socialLoading === 'google' ? (
            <div className="w-4 h-4 border-2 border-zinc-400 border-t-transparent rounded-full animate-spin shrink-0" />
          ) : (
            <svg className="w-4.5 h-4.5 shrink-0" viewBox="0 0 24 24">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
              />
            </svg>
          )}
          <span className="whitespace-nowrap">
            {socialLoading === 'google'
              ? 'কানেক্ট হচ্ছে...'
              : 'Google দিয়ে লগইন'}
          </span>
        </GlassButton>

        {/* Facebook Button */}
        <GlassButton
          type="button"
          id={`social-${mode}-facebook-btn`}
          disabled={disabled || !!socialLoading}
          onClick={() => handleOAuthSignIn('facebook')}
          className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-900 rounded-[10px] font-medium text-xs sm:text-sm text-zinc-700 dark:text-zinc-200 transition-colors disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
         material="tinted" tint={0.5}>
          {socialLoading === 'facebook' ? (
            <div className="w-4 h-4 border-2 border-[#1877F2] border-t-transparent rounded-full animate-spin shrink-0" />
          ) : (
            <div className="w-4.5 h-4.5 rounded-full bg-[#1877F2] flex items-center justify-center text-white shrink-0">
              <svg className="w-3 h-3 fill-current" viewBox="0 0 24 24">
                <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
              </svg>
            </div>
          )}
          <span className="whitespace-nowrap">
            {socialLoading === 'facebook'
              ? 'কানেক্ট হচ্ছে...'
              : 'Facebook দিয়ে লগইন'}
          </span>
        </GlassButton>
      </div>

      {/* Divider */}
      {showDivider && (
        <div className="relative flex py-2.5 items-center">
          <div className="flex-grow border-t border-zinc-200 dark:border-zinc-800"></div>
          <span className="flex-shrink mx-3 text-xs font-medium text-zinc-500 dark:text-zinc-400">
            অথবা ইমেইল দিয়ে
          </span>
          <div className="flex-grow border-t border-zinc-200 dark:border-zinc-800"></div>
        </div>
      )}
    </div>
  );
}
