import React from 'react';
import { Loader2 } from 'lucide-react';

interface CubeLoaderProps {
  label?: string;
  sublabel?: string;
  className?: string;
}

export default function CubeLoader({
  label = 'পোস্ট ফিড লোড হচ্ছে...',
  sublabel = 'অনুগ্রহ করে একটু অপেক্ষা করুন',
  className = '',
}: CubeLoaderProps) {
  return (
    <div
      className={`bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl py-10 px-6 flex flex-col items-center justify-center text-center ${className}`.trim()}
      role="status"
      aria-live="polite"
    >
      <Loader2 className="w-6 h-6 animate-spin text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} aria-hidden="true" />
      <p className="mt-3 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
        {label}
      </p>
      {sublabel && (
        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
          {sublabel}
        </p>
      )}
    </div>
  );
}
