import { Navigate, Outlet, useLocation, Link, useNavigate } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { useAuth } from '../contexts/AuthContext';
import { checkIsAdmin } from '../lib/authUtils';
import { LogOut } from 'lucide-react';
import PasskeyPendingGate from './auth/PasskeyPendingGate';
import { GlassButton } from '@/components/liquid-glass';

export default function ProtectedRoute() {

  const { session, user, profile, loading, passkeyStatus, signOut } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  if (loading || (session && user && passkeyStatus === 'checking')) {
    return (
      <div className="min-h-screen bg-[#fafaf9] dark:bg-[#09090b] flex items-center justify-center transition-colors duration-200">
        <Helmet>
          <title>রিসেলার ড্যাশবোর্ড | BexoBD Dropshipping</title>
          <meta name="robots" content="noindex, nofollow" />
        </Helmet>
        <div className="w-8 h-8 border-[3px] border-[#c2410c] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  // Not logged in -> Go to login
  if (!session || !user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (passkeyStatus === 'pending_passkey') {
    return <PasskeyPendingGate />;
  }

  const isAdmin = checkIsAdmin(user, profile);

  // Check if user already has basic name & phone info (either in profile or metadata)
  const hasBasicInfo = Boolean(
    (profile?.personal_name && (profile?.mobile_number || profile?.phone)) ||
    (user?.user_metadata?.personal_name && (user?.user_metadata?.mobile_number || user?.user_metadata?.phone)) ||
    (user?.user_metadata?.full_name && (user?.user_metadata?.phone || user?.phone))
  );

  // CRITICAL: NEVER redirect to /complete-profile if:
  // 1. User is an admin
  // 2. Profile fetch encountered a network or server glitch (profile_fetch_error)
  // 3. User already has basic info (name + phone)
  // Only redirect if database explicitly and successfully verified that profile is incomplete
  if (
    !isAdmin &&
    profile &&
    profile.profile_completed === false &&
    !profile.profile_fetch_error &&
    !hasBasicInfo
  ) {
    return <Navigate to="/complete-profile" replace />;
  }

  const isSupportRoute = [
    '/dashboard/support/tickets',
    '/dashboard/support',
    '/support',
    '/support-center',
    '/tickets',
  ].some((prefix) => location.pathname.startsWith(prefix));

  const handleLogout = async () => {
    await signOut();
    navigate('/login', { replace: true });
  };

  // Check account status
  if (profile && (profile as any).account_status === 'suspended' && !isSupportRoute) {
    return (
      <div className="min-h-screen bg-[#fafaf9] dark:bg-[#09090b] flex flex-col items-center justify-center p-4 text-center">
        <Helmet>
          <title>অ্যাকাউন্ট সাসপেন্ড | BexoBD Dropshipping</title>
          <meta name="robots" content="noindex, nofollow" />
        </Helmet>
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-600 dark:text-amber-400 p-4 rounded-xl mb-4">
          <svg className="w-10 h-10" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>
        </div>
        <h2 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100 mb-2">অ্যাকাউন্ট সাসপেন্ড করা হয়েছে</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400 max-w-md mb-8">আপনার অ্যাকাউন্টটি সাময়িকভাবে সাসপেন্ড করা হয়েছে। বিস্তারিত জানতে সাপোর্টে যোগাযোগ করুন।</p>
        
        <div className="flex flex-col sm:flex-row gap-3">
          <Link 
            to="/dashboard/support/tickets"
            className="px-6 py-2.5 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] transition-colors"
          >
            সাপোর্টে যোগাযোগ করুন
          </Link>
          <GlassButton 
            onClick={handleLogout}
            className="flex items-center justify-center gap-2 px-6 py-2.5 border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-100 font-semibold rounded-[10px] transition-colors cursor-pointer"
           material="tinted" tint={0.5}>
            <LogOut className="w-4 h-4" strokeWidth={1.5} />
            লগআউট
          </GlassButton>
        </div>
      </div>
    );
  }

  if (profile && (profile as any).account_status === 'banned' && !isSupportRoute) {
    return (
      <div className="min-h-screen bg-[#fafaf9] dark:bg-[#09090b] flex flex-col items-center justify-center p-4 text-center">
        <Helmet>
          <title>অ্যাকাউন্ট ব্যান | BexoBD Dropshipping</title>
          <meta name="robots" content="noindex, nofollow" />
        </Helmet>
        <div className="bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-600 dark:text-rose-400 p-4 rounded-xl mb-4">
          <svg className="w-10 h-10" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" /></svg>
        </div>
        <h2 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100 mb-2">অ্যাকাউন্ট ব্যান করা হয়েছে</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400 max-w-md mb-8">আপনার অ্যাকাউন্টটি স্থায়ীভাবে ব্যান করা হয়েছে। এই সিদ্ধান্তটি চূড়ান্ত।</p>
        
        <div className="flex flex-col sm:flex-row gap-3">
          <Link 
            to="/dashboard/support/tickets"
            className="px-6 py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-semibold rounded-[10px] transition-colors"
          >
            সাপোর্টে যোগাযোগ করুন
          </Link>
          <GlassButton 
            onClick={handleLogout}
            className="flex items-center justify-center gap-2 px-6 py-2.5 border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-100 font-semibold rounded-[10px] transition-colors cursor-pointer"
           material="tinted" tint={0.5}>
            <LogOut className="w-4 h-4" strokeWidth={1.5} />
            লগআউট
          </GlassButton>
        </div>
      </div>
    );
  }

  // Logged in and profile complete -> Allow access
  return (
    <>
      {profile?.profile_fetch_error && (
        <div className="bg-amber-50 dark:bg-amber-950 border-b border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-300 text-xs px-3 py-1.5 flex items-center justify-between sticky top-0 z-50">
          <span>ইন্টারনেট দুর্বল বা পুনরায় সংযোগ হচ্ছে। আপনার লোকাল ডেটা সংরক্ষিত আছে।</span>
          <GlassButton
            onClick={() => window.location.reload()}
            className="ml-2 font-semibold underline hover:text-amber-600 dark:hover:text-amber-200 cursor-pointer"
           tint={0.5}>
            রিফ্রেশ
          </GlassButton>
        </div>
      )}
      <Outlet />
    </>
  );
}
