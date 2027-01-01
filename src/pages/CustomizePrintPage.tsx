import { useNavigate, useLocation } from 'react-router-dom';
import { ArrowLeft, Clock } from 'lucide-react';
import DashboardLayout from '../components/dashboard/DashboardLayout';
import { useAuth } from '../contexts/AuthContext';
import { useInPublicLayout } from '../components/PublicLayout';
import SEO from '../components/SEO';
import { safeNavigateBack } from '../lib/navigationUtils';
import { GlassButton } from '@/components/liquid-glass';

export default function CustomizePrintPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const inPublicLayout = useInPublicLayout();
  const isDashboardRoute = location.pathname.startsWith('/dashboard');

  const content = (
    <div className="w-full max-w-4xl mx-auto py-8 sm:py-16 px-4">
      <SEO
        title="কাস্টমাইজ প্রিন্ট সার্ভিস | BexoBD Dropshipping"
        description="BexoBD কাস্টমাইজ প্রিন্ট সার্ভিসের বর্তমান অবস্থা ও আপডেট।"
        path={isDashboardRoute ? '/dashboard/customize-print' : '/customize-print'}
        noindex
      />
      {/* Back Button */}
      <div className="mb-4">
        <GlassButton
          type="button"
          onClick={() => safeNavigateBack(navigate, isDashboardRoute ? '/dashboard/products' : '/')}
          className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-medium text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
         size="lg" material="tinted" tint={0.5}>
          <ArrowLeft className="w-4 h-4" strokeWidth={1.5} />
          <span>পেছনে যান</span>
        </GlassButton>
      </div>

      {/* Clean White Page Area */}
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl min-h-[420px] sm:min-h-[500px] flex flex-col items-center justify-center p-8 sm:p-16 text-center">
        <div className="w-16 h-16 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center mb-6 text-zinc-500 dark:text-zinc-400">
          <Clock className="w-8 h-8" strokeWidth={1.5} />
        </div>

        <h1 className="text-xl sm:text-2xl md:text-3xl font-bold text-zinc-900 dark:text-white tracking-tight">
          আমাদের এই সার্ভিসটি আপাতত বন্ধ আছে।
        </h1>

        <p className="mt-3 text-sm sm:text-base text-zinc-600 dark:text-zinc-400 max-w-md">
          কাস্টমাইজ প্রিন্ট সার্ভিসটি সাময়িকভাবে স্থগিত রয়েছে। পুনরায় চালু হলে জানানো হবে।
        </p>
      </div>
    </div>
  );

  if (user && isDashboardRoute) {
    return <DashboardLayout>{content}</DashboardLayout>;
  }

  if (inPublicLayout) {
    return content;
  }

  return (
    <div className="min-h-screen bg-[#fafaf9] dark:bg-[#09090b] flex flex-col items-center justify-center">
      {content}
    </div>
  );
}
