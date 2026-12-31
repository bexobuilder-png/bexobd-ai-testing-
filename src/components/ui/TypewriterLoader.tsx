import React from 'react';
import { Loader2 } from 'lucide-react';

interface TypewriterLoaderProps {
  variant?: 'impala' | 'bobcat';
  label?: string;
  className?: string;
}

export default function TypewriterLoader({
  variant = 'impala',
  label,
  className = '',
}: TypewriterLoaderProps) {
  const defaultLabel =
    variant === 'bobcat'
      ? 'সেলস ও প্রফিট রিপোর্ট তৈরি হচ্ছে...'
      : 'তথ্য লোড হচ্ছে...';

  return (
    <div
      className={`py-8 px-4 flex flex-col items-center justify-center text-center gap-2.5 ${className}`.trim()}
      role="status"
      aria-live="polite"
    >
      <Loader2 className="w-5 h-5 animate-spin text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} aria-hidden="true" />
      <p className="text-xs sm:text-sm font-medium text-zinc-600 dark:text-zinc-400">
        {label || defaultLabel}
      </p>
    </div>
  );
}
