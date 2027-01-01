import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, ChevronsRight } from 'lucide-react';
import DashboardLayout from '../components/dashboard/DashboardLayout';
import { GlassButton } from '@/components/liquid-glass';

export default function FreelanceInstructionsPage() {
  const navigate = useNavigate();

  return (
    <DashboardLayout>
      <div className="max-w-5xl mx-auto space-y-4 sm:space-y-5 pb-10">
        <div className="flex items-center justify-between">
          <GlassButton 
            onClick={() => navigate('/dashboard/freelance')}
            className="inline-flex items-center gap-2 text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 hover:text-[#c2410c] dark:hover:text-orange-400 transition-colors font-semibold px-3 py-1.5 rounded-[8px] hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
           tint={0.5}>
            <ArrowLeft className="w-4 h-4" strokeWidth={1.5} />
            ফিরে যান
          </GlassButton>
        </div>

        {/* Card 1: Our Services */}
        <div className="bg-white dark:bg-[#111113] rounded-xl p-4 sm:p-6 md:p-8 border border-zinc-200 dark:border-zinc-800 space-y-3 sm:space-y-4">
          <h2 className="text-base sm:text-lg md:text-xl font-bold text-[#c2410c] dark:text-orange-400 text-center">
            আমাদের সার্ভিসসমূহঃ
          </h2>
          
          <p className="text-zinc-800 dark:text-zinc-200 text-xs sm:text-sm md:text-[15px]">
            অনলাইন বিজনেস এন্ড ডিজিটাল মার্কেটিং রিলেটেড যেই সকল সার্ভিস পাচ্ছেন আমাদের মাধ্যমে।
          </p>
          
          <ul className="space-y-1.5 sm:space-y-2 pl-1 sm:pl-2">
            {[
              'ফেইসবুক পেইজ সেটআপ।',
              'লোগো এন্ড ব্যানার ইমেজ ডিজাইন।',
              'ফেইসবুক পেইজের লাইক এন্ড ফলো।',
              'প্রোডাক্ট বা সার্ভিসের বুস্টিং সার্ভিস।',
              'প্রোডাক্ট বা সার্ভিসের ভিডিও তৈরি।',
              'ভয়েস রেকর্ডিং এন্ড কলার টিউন।',
              'ইকমার্স ওয়েবসাইট এন্ড সফটওয়্যার।',
              'ক্যানভা প্রো অ্যাকাউন্ট।',
              'অন্যান্য ডিজিটাল সার্ভিস।'
            ].map((item, idx) => (
              <li key={idx} className="flex items-center gap-2 text-zinc-800 dark:text-zinc-200 text-xs sm:text-sm md:text-[15px]">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-500 shrink-0" strokeWidth={1.5} />
                <span>{item}</span>
              </li>
            ))}
          </ul>
          
          <p className="text-zinc-700 dark:text-zinc-300 text-xs sm:text-sm md:text-[15px] leading-relaxed pt-2">
            উপরের সার্ভিসগুলো সহ পর্যায়ক্রমে আরও বিভিন্ন ধরনের সার্ভিস পাবেন এই প্ল্যাটফর্ম থেকে। সার্ভিসগুলো আপনাদের নিজেদের প্রয়োজনের পাশাপাশি এখান থেকে নিয়ে অন্য জায়গায় সেল করে প্রফিট অর্জন করতে পারবেন।
          </p>
        </div>

        {/* Card 2: How to Get Services */}
        <div className="bg-white dark:bg-[#111113] rounded-xl p-4 sm:p-6 md:p-8 border border-zinc-200 dark:border-zinc-800 space-y-3 sm:space-y-4">
          <h2 className="text-base sm:text-lg md:text-xl font-bold text-[#c2410c] dark:text-orange-400 text-center">
            সার্ভিসগুলো কিভাবে পাবেন?
          </h2>
          
          <ul className="space-y-2 sm:space-y-3 pl-1 sm:pl-2">
            {[
              'এখানে অসংখ্য এক্সপার্টদের সার্ভিসের পোস্ট করা থাকবে। সার্ভিসের মূল্য এবং এক্সপার্টের প্রোফাইল দেখে আপনি নির্ধারণ করবেন কোন এক্সপার্ট দিয়ে আপনি কাজ করাবেন।',
              'তারপর পেমেন্ট কনফার্ম করে অর্ডার প্লেস করতে হবে। পেমেন্ট কনফার্ম করার পর আপনার সিলেক্টেড এক্সপার্ট আপনার সাথে কন্টাক্ট করে আপনার কাজ টি সম্পূর্ণ করে দিবে।',
              'আপনার কাজটি সম্পূর্ণ হওয়ার পর আপনার নিকট থেকে সার্ভিস ডেলিভারি কনফার্মেশন নিয়ে পেমেন্টটা এক্সপার্ট কে সেটেলমেন্ট করা হবে।',
              'কোন অবস্থায় এক্সপার্ট আপনার কাজটি সম্পূর্ণ করতে ব্যর্থ হলে আপনার পেমেন্টটা ফেরত দেওয়া হবে। অথবা কাজটি চাহিদা সম্পন্ন বা কোয়ালিটি সম্পন্ন না হলে আমরা যাচাই করে কাজটি সম্পন্ন করবো।'
            ].map((item, idx) => (
              <li key={idx} className="flex gap-2.5 text-zinc-800 dark:text-zinc-200 text-xs sm:text-sm md:text-[15px]">
                <ChevronsRight className="w-4 h-4 text-[#c2410c] dark:text-orange-400 shrink-0 mt-0.5" strokeWidth={1.5} />
                <span className="leading-relaxed">{item}</span>
              </li>
            ))}
          </ul>

          <p className="text-zinc-700 dark:text-zinc-300 text-xs sm:text-sm md:text-[15px] leading-relaxed pt-2">
            মূলত আপনাদের সকলেরই সার্ভিসগুলোর প্রয়োজন হয়ে থাকে। আপনারা যেন একটি বিশ্বস্ত সোর্স থেকে মানসম্পন্ন ভাবে কাজগুলো করিয়ে নিতে পারেন সেই লক্ষ্যেই আমাদের সার্ভিসটা ওপেন করা হয়েছে।
          </p>
        </div>

        {/* Card 3: Join as Freelancer / Expert */}
        <div className="bg-white dark:bg-[#111113] rounded-xl p-4 sm:p-6 md:p-8 border border-zinc-200 dark:border-zinc-800 space-y-3 sm:space-y-4">
          <h2 className="text-base sm:text-lg md:text-xl font-bold text-[#c2410c] dark:text-orange-400 text-center">
            এক্সপার্ট বা ফ্রিল্যান্সার হিসেবে জয়েন
          </h2>
          <p className="text-zinc-700 dark:text-zinc-300 text-xs sm:text-sm md:text-[15px] leading-relaxed text-center max-w-3xl mx-auto">
            আপনাদের মধ্যে যারা উপরের সার্ভিসগুলো নিয়ে প্রফেশনাল লেভেলের কাজ করে থাকেন, তারা ফ্রিল্যান্সার হিসেবে এপ্লাই করতে পারেন। আমাদের টিম গুগল মিটের মাধ্যমে আপনার কাজের অভিজ্ঞতা এবং কোয়ালিটি যাচাই-বাছাই করে আপনাকে ফ্রিল্যান্সার একাউন্ট তৈরি করে দেওয়া হবে।
          </p>
        </div>

      </div>
    </DashboardLayout>
  );
}
