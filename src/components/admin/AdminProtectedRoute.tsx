import { useState, type FormEvent } from 'react';
import { Outlet, useNavigate, useLocation, Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { useAuth, ensureUserProfile } from '../../contexts/AuthContext';
import { supabase, isSupabaseConfigured, getFriendlyAuthErrorMessage } from '../../lib/supabase';
import { checkIsAdmin, checkIsSubAdmin, ADMIN_PRIMARY_EMAIL, isAuthorizedAdminEmail } from '../../lib/authUtils';
import { ShieldCheck, ShieldAlert, Lock, Mail, Eye, EyeOff, Loader2, LogOut, ArrowRight } from 'lucide-react';
import PasskeyPendingGate from '../auth/PasskeyPendingGate';
import { GlassButton } from '@/components/liquid-glass';

export default function AdminProtectedRoute() {
  const { session, user, profile, loading, passkeyStatus, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  // In-line Admin Login Form states when accessing /admin directly while unauthenticated
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [loginError, setLoginError] = useState('');

  // 1. Loading State - Wait for auth context to finish initializing
  if (loading || (session && user && passkeyStatus === 'checking')) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#fafaf9] dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100">
        <Helmet>
          <title>অ্যাডমিন পোর্টাল | BexoBD</title>
          <meta name="robots" content="noindex, nofollow" />
        </Helmet>
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="w-7 h-7 animate-spin text-[#c2410c]" strokeWidth={1.5} />
          <p className="text-sm font-medium text-zinc-600 dark:text-zinc-400">অ্যাডমিন সেশন ও ডেটাবেজ যাচাই করা হচ্ছে...</p>
        </div>
      </div>
    );
  }

  // 2. Unauthenticated: User visited /admin without being logged in
  // Require them to enter Email & Password right here!
  if (!session || !user) {
    const handleAdminLogin = async (e: FormEvent) => {
      e.preventDefault();
      setLoginError('');

      const cleanEmail = adminEmail.trim().toLowerCase();
      if (!cleanEmail || !adminPassword) {
        setLoginError('ইমেইল এবং পাসওয়ার্ড উভয়ই প্রদান করুন।');
        return;
      }

      // Hard check: Check if entered email is an authorized admin
      if (!isAuthorizedAdminEmail(cleanEmail)) {
        setLoginError(`অ্যাক্সেস কঠোরভাবে সংরক্ষিত! '${cleanEmail}' অনুমোদিত অ্যাডমিন নয়।`);
        return;
      }

      setIsLoggingIn(true);

      if (!isSupabaseConfigured()) {
        setIsLoggingIn(false);
        setLoginError('Supabase সার্ভার কানেকশন ভ্যারিয়েবল সেট করা নেই।');
        return;
      }

      try {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password: adminPassword,
        });

        if (error) {
          setIsLoggingIn(false);
          setLoginError(getFriendlyAuthErrorMessage(error));
          return;
        }

        if (data.session && data.user) {
          // Strictly check if this user is an authorized admin
          const authedEmail = data.user.email?.toLowerCase().trim();
          if (!isAuthorizedAdminEmail(authedEmail)) {
            // Not the designated admin account! Sign out immediately
            await supabase.auth.signOut();
            setIsLoggingIn(false);
            setLoginError(`অ্যাক্সেস সংরক্ষিত! '${cleanEmail}' অনুমোদিত অ্যাডমিন নয়।`);
            return;
          }

          // Ensure profile row exists and role is admin without blocking login on trigger/network error
          try {
            await ensureUserProfile(data.user);
            await supabase.from('profiles').update({ role: 'admin' }).eq('id', data.user.id);
          } catch {}

          // Successfully authenticated as Admin via Supabase!
        }
      } catch (err: any) {
        setLoginError(getFriendlyAuthErrorMessage(err));
      } finally {
        setIsLoggingIn(false);
      }
    };

    return (
      <div className="min-h-screen bg-[#fafaf9] dark:bg-[#09090b] flex flex-col justify-center items-center p-4">
        <Helmet>
          <title>অ্যাডমিন লগইন | BexoBD Control Center</title>
          <meta name="robots" content="noindex, nofollow" />
        </Helmet>
        <div className="max-w-md w-full bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-6 sm:p-8 space-y-6">
          
          <div className="text-center space-y-2.5">
            <div className="w-12 h-12 bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-800/60 text-[#c2410c] dark:text-orange-400 rounded-xl flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6" strokeWidth={1.5} />
            </div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-zinc-100 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-800">
              <ShieldCheck className="w-3.5 h-3.5 text-[#c2410c]" strokeWidth={1.5} />
              <span>নিরাপদ অ্যাডমিন পোর্টাল</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-zinc-900 dark:text-white tracking-tight">
              বেক্সো অ্যাডমিন প্যানেলে প্রবেশ
            </h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
              অ্যাডমিন প্যানেলে ঢুকতে হলে অবশ্যই সঠিক অ্যাডমিন ইমেইল ও পাসওয়ার্ড প্রদান করতে হবে
            </p>
          </div>

          {loginError && (
            <div className="p-3.5 rounded-[10px] bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.5} />
              <span>{loginError}</span>
            </div>
          )}

          <form onSubmit={handleAdminLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                অ্যাডমিন ইমেইল (Admin Email)
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-zinc-400 absolute left-3.5 top-3.5" strokeWidth={1.5} />
                <input
                  type="email"
                  required
                  placeholder="admin@example.com"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-zinc-900 dark:text-white text-xs sm:text-sm placeholder:text-zinc-400 focus:outline-none focus:border-[#c2410c] transition-colors"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                পাসওয়ার্ড (Password)
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-zinc-400 absolute left-3.5 top-3.5" strokeWidth={1.5} />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  placeholder="আপনার পাসওয়ার্ড লিখুন"
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  className="w-full pl-10 pr-10 py-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-zinc-900 dark:text-white text-xs sm:text-sm placeholder:text-zinc-400 focus:outline-none focus:border-[#c2410c] transition-colors"
                />
                <GlassButton
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3.5 top-3 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
                 tint={0.5}>
                  {showPassword ? <EyeOff className="w-4 h-4" strokeWidth={1.5} /> : <Eye className="w-4 h-4" strokeWidth={1.5} />}
                </GlassButton>
              </div>
            </div>

            <GlassButton
              type="submit"
              disabled={isLoggingIn}
              className="w-full py-3 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
             material="tinted" tint={0.5}>
              {isLoggingIn ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                  <span>যাচাই করা হচ্ছে...</span>
                </>
              ) : (
                <>
                  <span>লগইন করে অ্যাডমিন প্যানেলে ঢুকুন</span>
                  <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
                </>
              )}
            </GlassButton>
          </form>

          <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 text-center">
            <Link
              to="/"
              className="text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200 transition-colors"
            >
              ← মূল ওয়েবসাইটে ফিরে যান
            </Link>
          </div>

        </div>
      </div>
    );
  }

  if (passkeyStatus === 'pending_passkey') {
    return <PasskeyPendingGate />;
  }

  // 3. User is logged in, but let's strictly verify if they are an admin
  const isAdmin = checkIsAdmin(user, profile);
  const isSubAdmin = checkIsSubAdmin(user, profile);

  if (!isAdmin) {
    const handleSwitchAccount = async () => {
      const targetUrl = `${location.pathname}${location.search}`;
      await signOut();
      navigate(targetUrl.startsWith('/admin') ? targetUrl : '/admin', { replace: true });
    };

    return (
      <div className="min-h-screen flex items-center justify-center bg-[#fafaf9] dark:bg-[#09090b] p-4">
        <Helmet>
          <title>অ্যাক্সেস সংরক্ষিত | BexoBD Admin</title>
          <meta name="robots" content="noindex, nofollow" />
        </Helmet>
        <div className="max-w-md w-full bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-6 sm:p-8 text-center space-y-4">
          <div className="w-14 h-14 bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 rounded-xl flex items-center justify-center mx-auto border border-rose-200 dark:border-rose-800/50">
            <ShieldAlert className="w-7 h-7" strokeWidth={1.5} />
          </div>
          <h2 className="text-xl font-bold text-zinc-900 dark:text-white tracking-tight">অ্যাক্সেস সংরক্ষিত (Access Denied)</h2>
          <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
            {isSubAdmin
              ? `এই মূল অ্যাডমিন প্যানেলটি শুধুমাত্র প্রধান অ্যাডমিনের জন্য সংরক্ষিত। আপনার অ্যাকাউন্ট (${user.email}) সাব অ্যাডমিন হিসেবে নির্ধারিত — অনুগ্রহ করে সাব অ্যাডমিন প্যানেল ব্যবহার করুন।`
              : `এই অ্যাডমিন প্যানেলটি শুধুমাত্র অনুমোদিত অ্যাডমিন একাউন্টের জন্য সংরক্ষিত। আপনি বর্তমানে সাধারণ রিসেলার একাউন্টে লগইন আছেন (${user.email})।`}
          </p>
          
          <div className="pt-3 space-y-2.5">
            {isSubAdmin ? (
              <Link
                to="/sub-admin"
                className="inline-flex w-full py-2.5 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] text-xs sm:text-sm transition-colors items-center justify-center gap-2"
              >
                <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
                <span>সাব অ্যাডমিন প্যানেলে যান</span>
              </Link>
            ) : (
              <Link
                to="/dashboard"
                className="inline-block w-full py-2.5 bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-900 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-800 font-semibold rounded-[10px] text-xs sm:text-sm transition-colors"
              >
                রিসেলার ড্যাশবোর্ডে ফিরে যান
              </Link>
            )}

            <GlassButton
              onClick={handleSwitchAccount}
              className="w-full py-2.5 bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-900 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-800 font-semibold rounded-[10px] text-xs sm:text-sm transition-colors cursor-pointer flex items-center justify-center gap-2"
             material="tinted" tint={0.5}>
              <LogOut className="w-4 h-4" strokeWidth={1.5} />
              <span>লগআউট করে অ্যাডমিন একাউন্টে লগইন করুন</span>
            </GlassButton>
          </div>
        </div>
      </div>
    );
  }

  // 4. Fully Authenticated with Email & Password as Admin
  return <Outlet />;
}
