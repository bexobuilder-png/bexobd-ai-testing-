import { Link, useLocation } from 'react-router-dom';
import { Home, LayoutDashboard, Search } from 'lucide-react';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import SEO from '../components/SEO';
import RetroTvStatus from '../components/RetroTvStatus';
import { useAuth } from '../contexts/AuthContext';
import { useInPublicLayout } from '../components/PublicLayout';

export default function NotFoundPage() {
  const location = useLocation();
  const inPublicLayout = useInPublicLayout();
  const ContentTag = inPublicLayout ? 'div' : 'main';
  const { session, profile } = useAuth();
  const hasDashboardAccess = Boolean(session && profile?.profile_completed);

  const pageBody = (
    <>
      <SEO
        title="পেজটি পাওয়া যায়নি | BexoBD Dropshipping"
        description="আপনি যে পেজটি খুঁজছেন তা BexoBD Dropshipping-এ পাওয়া যায়নি। হোম বা পণ্যসমূহ পাতায় ফিরে যান।"
        path={location.pathname || '/404'}
        noindex
      />
      <ContentTag className="flex-grow flex flex-col items-center justify-center text-center px-4 pt-6 pb-20 sm:pt-10 sm:pb-24">
        <div className="max-w-xl w-full flex flex-col items-center">
          <RetroTvStatus
            mode="404"
            screenText="NOT FOUND"
            backdropText="404"
            isBangla={true}
          />

          <div className="mt-6 space-y-2.5 max-w-md">
            <h1 className="text-2xl sm:text-3xl font-bold text-zinc-900 dark:text-white tracking-tight text-balance">
              ৪০৪ — পেজটি পাওয়া যায়নি
            </h1>
            <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-300 leading-relaxed">
              আপনি যে ইউআরএলটি খুঁজছেন সেটি পরিবর্তিত হয়েছে অথবা সাময়িকভাবে পাওয়া যাচ্ছে না।
            </p>
            {location.pathname && location.pathname !== '/404' && (
              <p className="text-xs font-mono text-zinc-500 dark:text-zinc-400 truncate max-w-full px-2">
                {location.pathname}
              </p>
            )}
          </div>

          <div className="mt-7 w-full max-w-md flex flex-col sm:flex-row gap-3">
            <Link
              to="/"
              className="flex-1 min-h-[44px] py-2.5 px-5 bg-[#c2410c] hover:bg-[#9a3412] text-white font-bold text-sm rounded-[10px] flex items-center justify-center gap-2 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] focus-visible:ring-offset-2"
            >
              <Home className="w-4 h-4 shrink-0" strokeWidth={1.5} />
              <span>হোম পাতায় ফিরে যান</span>
            </Link>

            <Link
              to="/products"
              className="flex-1 min-h-[44px] py-2.5 px-5 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 font-bold text-sm rounded-[10px] flex items-center justify-center gap-2 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#104b98]"
            >
              <Search className="w-4 h-4 shrink-0" strokeWidth={1.5} />
              <span>পণ্যসমূহ দেখুন</span>
            </Link>
          </div>

          {hasDashboardAccess && (
            <div className="mt-4">
              <Link
                to="/dashboard"
                className="inline-flex items-center gap-1.5 min-h-[44px] px-3 text-sm font-semibold text-[#104b98] dark:text-sky-400 hover:underline underline-offset-4 rounded-[8px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#104b98]"
              >
                <LayoutDashboard className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                <span>ড্যাশবোর্ডে যান</span>
              </Link>
            </div>
          )}
        </div>
      </ContentTag>
    </>
  );

  if (inPublicLayout) {
    return pageBody;
  }

  return (
    <div className="min-h-screen flex flex-col font-sans w-full bg-[#fafaf9] dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 transition-colors duration-200">
      <Navbar />
      {pageBody}
      <Footer />
    </div>
  );
}

