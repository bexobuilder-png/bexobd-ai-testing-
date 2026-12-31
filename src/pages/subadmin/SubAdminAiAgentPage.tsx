import { Link } from 'react-router-dom';
import { Clock, Package, ArrowRight, MessageSquare, Layers } from 'lucide-react';

export default function SubAdminAiAgentPage() {
  return (
    <div className="space-y-6 pb-12">
      <div className="bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] rounded-xl p-5 flex items-center gap-3">
        <div className="w-10 h-10 rounded-lg bg-zinc-100 dark:bg-zinc-800 border border-black/[0.06] dark:border-white/[0.06] text-zinc-700 dark:text-zinc-300 flex items-center justify-center shrink-0">
          <Layers className="w-4 h-4" strokeWidth={1.5} />
        </div>
        <div>
          <h1 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100 tracking-tight">Muse প্রোডাক্ট এজেন্ট</h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
            সাব অ্যাডমিন অ্যাকাউন্টের অধীনে প্রোডাক্ট অটোমেশন সেকশন
          </p>
        </div>
      </div>

      <div className="bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] rounded-xl p-6 sm:p-8 text-center space-y-4">
        <div className="w-12 h-12 mx-auto rounded-lg bg-zinc-100 dark:bg-zinc-800 border border-black/[0.06] dark:border-white/[0.06] text-zinc-700 dark:text-zinc-300 flex items-center justify-center">
          <Clock className="w-5 h-5" strokeWidth={1.5} />
        </div>
        <div className="space-y-1.5 max-w-lg mx-auto">
          <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
            Stage 2-এর জন্য স্পেসিফিকেশন চূড়ান্ত
          </h2>
          <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
            পরবর্তী ধাপে সরাসরি লাইভ স্টোরে পাবলিশ, ম্যানুয়াল প্রোডাক্ট অ্যাড ও একসাথে একাধিক প্রোডাক্ট ইমপোর্ট যুক্ত হবে
          </p>
        </div>
        <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
          <Link
            to="/sub-admin/ai-support"
            className="h-9 px-4 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-lg text-xs font-medium inline-flex items-center gap-2 transition-colors"
          >
            <MessageSquare className="w-4 h-4" strokeWidth={1.5} />
            <span>AI Support চ্যাট ডেস্ক</span>
            <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
          </Link>
          <Link
            to="/sub-admin/products"
            className="h-9 px-4 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 border border-black/[0.08] dark:border-white/[0.08] rounded-lg text-xs font-medium inline-flex items-center gap-2 transition-colors"
          >
            <Package className="w-4 h-4" strokeWidth={1.5} />
            <span>প্রোডাক্ট ক্যাটালগ</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
