import { useState, type FormEvent } from 'react';
import { Outlet, useNavigate, useLocation, Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { useAuth, ensureUserProfile } from '../../contexts/AuthContext';
import { supabase, isSupabaseConfigured, getFriendlyAuthErrorMessage } from '../../lib/supabase';
import { checkIsAdmin, checkIsSubAdmin, isSubAdminRole, isAuthorizedAdminEmail } from '../../lib/authUtils';
import { ShieldCheck, ShieldAlert, Lock, Mail, Eye, EyeOff, Loader2, LogOut, ArrowRight } from 'lucide-react';
import PasskeyPendingGate from '../auth/PasskeyPendingGate';
import { GlassButton } from '@/components/liquid-glass';

export default function SubAdminProtectedRoute() {
  const { session, user, profile, loading, passkeyStatus, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [loginError, setLoginError] = useState('');

  if (loading || (session && user && passkeyStatus === 'checking')) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#fafaf9] dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100">
        <Helmet>
          <title>সাব অ্যাডমিন পোর্টাল | BexoBD</title>
          <meta name="robots" content="noindex, nofollow" />
        </Helmet>
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="w-7 h-7 animate-spin text-[#104b98]" strokeWidth={1.5} />
          <p className="text-sm font-medium text-zinc-600 dark:text-zinc-400">সাব অ্যাডমিন সেশন যাচাই করা হচ্ছে...</p>
        </div>
      </div>
    );
  }

  // Unauthenticated: show dedicated Sub Admin sign-in card
  if (!session || !user) {
    const handleSubAdminLogin = async (e: FormEvent) => {
      e.preventDefault();
      setLoginError('');

      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail || !password) {
        setLoginError('ইমেইল এবং পাসওয়ার্ড উভয়ই প্রদান করুন।');
        return;
      }

      if (!isSupabaseConfigured()) {
        setLoginError('Supabase সার্ভার কানেকশন ভ্যারিয়েবল সেট করা নেই।');
        return;
      }

      setIsLoggingIn(true);
      try {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });

        if (error) {
          setLoginError(getFriendlyAuthErrorMessage(error));
          return;
        }

        if (data.session && data.user) {
          const authedEmail = (data.user.email || '').toLowerCase().trim();
          if (isAuthorizedAdminEmail(authedEmail)) {
            // Main admins are authorized to access /sub-admin/* — stay on the intended URL + query string.
            return;
          }

          await ensureUserProfile(data.user);

          const { data: profileRow, error: profErr } = await supabase
            .from('profiles')
            .select('role, account_status')
            .eq('id', data.user.id)
            .maybeSingle();

          const status = String(profileRow?.account_status || 'active').toLowerCase().trim();
          if (profErr || !isSubAdminRole(profileRow?.role) || status === 'banned' || status === 'suspended') {
            await supabase.auth.signOut();
            setLoginError(
              profErr
                ? `প্রোফাইল যাচাই করতে ব্যর্থ হয়েছে: ${profErr.message}`
                : `অ্যাক্সেস সংরক্ষিত! '${cleanEmail}' অ্যাকাউন্টটি সাব অ্যাডমিন হিসেবে অনুমোদিত নয়।`
            );
            return;
          }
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
          <title>সাব অ্যাডমিন লগইন | BexoBD Operations</title>
          <meta name="robots" content="noindex, nofollow" />
        </Helmet>
        <div className="max-w-md w-full bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-6 sm:p-8 space-y-6">
          <div className="text-center space-y-2.5">
            <div className="w-12 h-12 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 text-[#104b98] dark:text-blue-400 rounded-xl flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6" strokeWidth={1.5} />
            </div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-zinc-100 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-800">
              <ShieldCheck className="w-3.5 h-3.5 text-[#104b98]" strokeWidth={1.5} />
              <span>সাব অ্যাডমিন পোর্টাল</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-zinc-900 dark:text-white tracking-tight">
              সাব অ্যাডমিন প্যানেলে প্রবেশ
            </h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
              প্রধান অ্যাডমিন কর্তৃক Sub Admin রোল প্রাপ্ত ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করুন
            </p>
          </div>

          {loginError && (
            <div className="p-3.5 rounded-[10px] bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.5} />
              <span>{loginError}</span>
            </div>
          )}

          <form onSubmit={handleSubAdminLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                সাব অ্যাডমিন ইমেইল
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-zinc-400 absolute left-3.5 top-3.5" strokeWidth={1.5} />
                <input
                  type="email"
                  required
                  placeholder="subadmin@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-zinc-900 dark:text-white text-xs sm:text-sm placeholder:text-zinc-400 focus:outline-none focus:border-[#104b98] transition-colors"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                পাসওয়ার্ড
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-zinc-400 absolute left-3.5 top-3.5" strokeWidth={1.5} />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  placeholder="আপনার পাসওয়ার্ড লিখুন"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-10 pr-10 py-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-zinc-900 dark:text-white text-xs sm:text-sm placeholder:text-zinc-400 focus:outline-none focus:border-[#104b98] transition-colors"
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
              className="w-full py-3 bg-[#104b98] hover:bg-[#0d3d7d] text-white font-semibold rounded-[10px] text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
             material="tinted" tint={0.5}>
              {isLoggingIn ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                  <span>যাচাই করা হচ্ছে...</span>
                </>
              ) : (
                <>
                  <span>সাব অ্যাডমিন প্যানেলে প্রবেশ করুন</span>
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

  // Wait if profile hasn't finished resolving yet
  const isAdmin = checkIsAdmin(user, profile);
  const isSubAdmin = checkIsSubAdmin(user, profile);

  if (!isAdmin && !isSubAdmin) {
    const handleSwitchAccount = async () => {
      const targetUrl = `${location.pathname}${location.search}`;
      await signOut();
      navigate(targetUrl.startsWith('/sub-admin') ? targetUrl : '/sub-admin', { replace: true });
    };

    const status = String(profile?.account_status || 'active').toLowerCase();
    const isBlocked = status === 'suspended' || status === 'banned';

    return (
      <div className="min-h-screen flex items-center justify-center bg-[#fafaf9] dark:bg-[#09090b] p-4">
        <Helmet>
          <title>অ্যাক্সেস সংরক্ষিত | BexoBD Sub Admin</title>
          <meta name="robots" content="noindex, nofollow" />
        </Helmet>
        <div className="max-w-md w-full bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-6 sm:p-8 text-center space-y-4">
          <div className="w-14 h-14 bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 rounded-xl flex items-center justify-center mx-auto border border-rose-200 dark:border-rose-800/50">
            <ShieldAlert className="w-7 h-7" strokeWidth={1.5} />
          </div>
          <h2 className="text-xl font-bold text-zinc-900 dark:text-white tracking-tight">অ্যাক্সেস সংরক্ষিত (Access Denied)</h2>
          <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
            {isBlocked
              ? `আপনার সাব অ্যাডমিন অ্যাকাউন্টটি (${user.email}) বর্তমানে ${status === 'banned' ? 'ব্যান' : 'সাসপেন্ড'} অবস্থায় আছে।`
              : `এই সাব অ্যাডমিন প্যানেলটি শুধুমাত্র অনুমোদিত Sub Admin বা প্রধান অ্যাডমিন অ্যাকাউন্টের জন্য সংরক্ষিত (${user.email})।`}
          </p>
          <div className="pt-3 space-y-2.5">
            <GlassButton
              onClick={handleSwitchAccount}
              className="w-full py-2.5 bg-[#104b98] hover:bg-[#0d3d7d] text-white font-semibold rounded-[10px] text-xs sm:text-sm transition-colors cursor-pointer flex items-center justify-center gap-2"
             material="tinted" tint={0.5}>
              <LogOut className="w-4 h-4" strokeWidth={1.5} />
              <span>অন্য অ্যাকাউন্টে লগইন করুন</span>
            </GlassButton>
            <Link
              to="/dashboard"
              className="inline-block w-full py-2.5 bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-900 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-800 font-semibold rounded-[10px] text-xs sm:text-sm transition-colors"
            >
              রিসেলার ড্যাশবোর্ডে ফিরে যান
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return <Outlet />;
}
