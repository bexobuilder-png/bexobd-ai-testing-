import React from 'react';
import { MessageCircle } from 'lucide-react';

export interface AccountSupportCardProps {
  href: string;
  title?: string;
  description?: string;
  buttonLabel?: string;
  supportNumber?: string;
  className?: string;
}

/**
 * Calm, neutral WhatsApp escalation card shown only after repeated auth/account
 * failures (or a hard quota block). Follows BexoBD's warm-neutral ramp, 4px grid,
 * nested radii (12px outer / 8px inner control), and WCAG-compliant semantic green.
 */
export default function AccountSupportCard({
  href,
  title = 'এখনো সমস্যা হচ্ছে?',
  description = 'একাধিকবার চেষ্টা করেও সমাধান না হলে সরাসরি WhatsApp-এ আপনার সমস্যার তথ্য পাঠিয়ে সহায়তা নিন।',
  buttonLabel = 'WhatsApp সাপোর্টে মেসেজ দিন',
  supportNumber,
  className = '',
}: AccountSupportCardProps) {
  return (
    <div
      className={`w-full rounded-[12px] border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 p-3 text-left ${className}`}
      role="status"
      aria-live="polite"
    >
      <div className="flex items-start gap-2.5">
        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-[#15803d] dark:text-emerald-400">
          <MessageCircle className="h-4 w-4" strokeWidth={1.5} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-zinc-900 dark:text-zinc-100 leading-snug">
            {title}
          </p>
          <p className="mt-1 text-[11px] font-normal text-zinc-500 dark:text-zinc-400 leading-relaxed">
            {description}
          </p>
        </div>
      </div>

      <div className="mt-3 flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex w-full sm:w-auto flex-1 items-center justify-center gap-2 rounded-[8px] bg-[#15803d] hover:bg-[#166534] active:scale-[0.99] px-3 py-2 text-xs font-medium text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#15803d]/40"
        >
          <MessageCircle className="h-4 w-4 shrink-0" strokeWidth={1.5} />
          <span>{buttonLabel}</span>
        </a>
        {supportNumber && (
          <span className="text-center sm:text-right text-[11px] font-normal text-zinc-500 dark:text-zinc-400 tabular-nums px-1">
            {supportNumber}
          </span>
        )}
      </div>
    </div>
  );
}
