import React from 'react';
import { SUPPORT_CATEGORIES, SupportCategoryInfo } from '../../lib/supportTicketService';
import { ArrowRight } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';

interface SupportCategoryGridProps {
  onSelectCategory: (category: SupportCategoryInfo) => void;
}

export default function SupportCategoryGrid({ onSelectCategory }: SupportCategoryGridProps) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between px-1">
        <div>
          <h2 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-white">
            সাপোর্ট ক্যাটাগরি অনুযায়ী সহায়তা নিন
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            সমস্যার ধরন নির্বাচন করুন এবং দ্রুত সমাধান পেতে টিকেট সাবমিট করুন
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3.5">
        {SUPPORT_CATEGORIES.map((cat) => (
          <GlassButton
            key={cat.id}
            type="button"
            onClick={() => onSelectCategory(cat)}
            className="group flex flex-col justify-between p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c]/50 transition-colors text-left cursor-pointer"
           material="tinted" tint={0.5}>
            <div>
              <div className="w-10 h-10 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center text-lg mb-2.5">
                {cat.icon}
              </div>

              <h3 className="font-semibold text-xs sm:text-sm text-zinc-900 dark:text-white line-clamp-1 group-hover:text-[#c2410c] transition-colors">
                {cat.banglaTitle}
              </h3>

              <div className="text-[10.5px] font-medium text-zinc-400 dark:text-zinc-500 truncate mb-1">
                {cat.title}
              </div>

              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-snug line-clamp-2">
                {cat.description}
              </p>
            </div>

            <div className="mt-3 pt-2 border-t border-zinc-100 dark:border-zinc-800/80 flex items-center justify-between text-[11px] font-semibold text-[#c2410c] dark:text-orange-400">
              <span>টিকেট খুলুন</span>
              <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
            </div>
          </GlassButton>
        ))}
      </div>
    </div>
  );
}
