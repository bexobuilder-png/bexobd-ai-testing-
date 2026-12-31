import { Link } from 'react-router-dom';
import {
  LifeBuoy,
  Package,
  Users,
  MessageSquareCode,
  ShieldCheck,
  CheckCircle2,
  ArrowRight,
  AlertCircle,
} from 'lucide-react';

const GUIDELINES = [
  {
    title: 'প্রোডাক্ট ম্যানেজমেন্ট নীতিমালা',
    icon: Package,
    items: [
      'প্রতিটি নতুন প্রোডাক্টে পরিষ্কার ছবি, সঠিক ক্যাটাগরি ও সাব-ক্যাটাগরি নির্বাচন করুন।',
      'রিসেলার প্রাইস ও রেগুলার প্রাইস আপলোডের আগে দুইবার যাচাই করুন।',
      'স্টক শেষ হলে প্রোডাক্ট ডিলিট না করে ইন-এক্টিভ বা স্টক-আউট হিসেবে মার্ক করুন।',
      'ডিলিট করার আগে নিশ্চিত হন যে এটি ভুলবশত ডুপ্লিকেট বা বাতিল প্রোডাক্ট।',
    ],
  },
  {
    title: 'ইউজার সাপোর্ট ও তথ্য যাচাই',
    icon: Users,
    items: [
      'ইউজার ডিরেক্টরি থেকে নাম, ইমেইল, মোবাইল বা রেফারেল কোড দিয়ে সহজেই ইউজার খুঁজুন।',
      'রোল পরিবর্তন, ব্যালেন্স অ্যাডজাস্টমেন্ট বা ব্যান সংক্রান্ত অনুরোধ মেইন অ্যাডমিনের কাছে পাঠান।',
      'গ্রাহক ও রিসেলারের ব্যক্তিগত তথ্য অন্য কোনো তৃতীয় পক্ষের সাথে শেয়ার করবেন না।',
    ],
  },
  {
    title: 'সাপোর্ট টিকিট উত্তর দেওয়ার নিয়ম',
    icon: MessageSquareCode,
    items: [
      'ওপেন ও অপেক্ষমাণ টিকিটগুলোতে অগ্রাধিকার দিয়ে ভদ্র ও সংক্ষিপ্ত উত্তর দিন।',
      'পেমেন্ট, উইথড্রয়াল বা অ্যাকাউন্ট ভেরিফিকেশন ইস্যু হলে মেইন অ্যাডমিনকে অবহিত করুন।',
      'সমস্যা সমাধান হলে টিকিট স্ট্যাটাস Resolved হিসেবে আপডেট করুন।',
    ],
  },
];

export default function SubAdminHelpPage() {
  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-[10px] bg-blue-50 dark:bg-blue-950/50 border border-blue-200/80 dark:border-blue-900/60 text-[#104b98] dark:text-blue-400 flex items-center justify-center shrink-0">
            <LifeBuoy className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <div>
            <h1 className="text-lg font-bold text-zinc-900 dark:text-zinc-100 tracking-tight">হেল্পিং সেকশন ও গাইডলাইন</h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              সাব অ্যাডমিন প্যানেলের কাজের নিয়ম, সাপোর্ট প্রক্রিয়া ও জরুরি নির্দেশিকা
            </p>
          </div>
        </div>
        <Link
          to="/sub-admin/support"
          className="h-9 px-3.5 bg-[#104b98] hover:bg-[#0d3d7d] text-white rounded-[10px] text-xs font-semibold flex items-center gap-1.5 shrink-0"
        >
          <MessageSquareCode className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span>সাপোর্ট টিকিটে যান</span>
        </Link>
      </div>

      {/* Role Scope Notice */}
      <div className="p-4 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-900/60 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-[#104b98] dark:text-blue-400 shrink-0 mt-0.5" strokeWidth={1.5} />
        <div className="space-y-1 text-xs">
          <h2 className="font-semibold text-zinc-900 dark:text-zinc-100">সাব অ্যাডমিন অ্যাক্সেস সীমা</h2>
          <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">
            আপনার অ্যাকাউন্টে প্রোডাক্ট ক্যাটালগের পূর্ণ অ্যাক্সেস (যোগ, এডিট, ছবি ও রিমুভ), ইউজার ডিরেক্টরি ভিউ, সাপোর্ট টিকিট এবং কাস্টম নোটস চালু রয়েছে। ওয়ালেট ব্যালেন্স, পেআউট, রোল পরিবর্তন ও API সেটিংস শুধুমাত্র মেইন অ্যাডমিনের অধীনে সংরক্ষিত।
          </p>
        </div>
      </div>

      {/* Guidelines Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {GUIDELINES.map((section) => {
          const Icon = section.icon;
          return (
            <div
              key={section.title}
              className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4"
            >
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-[8px] bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[#104b98] dark:text-blue-400 flex items-center justify-center shrink-0">
                  <Icon className="w-4 h-4" strokeWidth={1.5} />
                </div>
                <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">{section.title}</h3>
              </div>
              <ul className="space-y-2.5 text-xs text-zinc-600 dark:text-zinc-400">
                {section.items.map((item) => (
                  <li key={item} className="flex items-start gap-2 leading-relaxed">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" strokeWidth={1.5} />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>

      {/* Escalation Card */}
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-[#c2410c] shrink-0 mt-0.5" strokeWidth={1.5} />
          <div className="space-y-0.5 text-xs">
            <h3 className="font-semibold text-zinc-900 dark:text-zinc-100">জরুরি বিষয় মেইন অ্যাডমিনের কাছে পাঠান</h3>
            <p className="text-zinc-500 dark:text-zinc-400">
              কোনো রোল পরিবর্তন, অ্যাকাউন্ট ব্যান, ডিপোজিট/উইথড্রয়াল বা টেকনিক্যাল সমস্যার জন্য সরাসরি প্রধান অ্যাডমিনের সাথে যোগাযোগ করুন।
            </p>
          </div>
        </div>
        <Link
          to="/sub-admin/products"
          className="h-9 px-3.5 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 rounded-[10px] text-xs font-semibold flex items-center gap-1.5 shrink-0"
        >
          <span>প্রোডাক্ট ক্যাটালগে ফিরুন</span>
          <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
        </Link>
      </div>
    </div>
  );
}
