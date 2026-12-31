import React from 'react';
import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';

interface ProfileNavCardProps {
  to: string;
  icon: React.ReactNode;
  iconBgClass?: string;
  title: string;
  subtitle: string;
  statusText?: string;
  isFirst?: boolean;
  isLast?: boolean;
}

export function ProfileNavCard({
  to,
  icon,
  iconBgClass = 'bg-blue-50 text-[#104b98] dark:bg-blue-950/70 dark:text-sky-400',
  title,
  subtitle,
  statusText,
}: ProfileNavCardProps) {
  return (
    <Link
      to={to}
      className="group relative flex items-center justify-between px-3.5 sm:px-4 py-3.5 min-h-[60px] bg-white dark:bg-[#111113] hover:bg-zinc-50 dark:hover:bg-zinc-900/60 active:bg-zinc-100 dark:active:bg-zinc-900 transition-colors duration-150 cursor-pointer select-none"
    >
      <div className="flex items-center gap-3.5 min-w-0 pr-2">
        <div
          className={`w-10 h-10 rounded-[8px] flex items-center justify-center shrink-0 ${iconBgClass}`}
        >
          {icon}
        </div>

        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 group-hover:text-[#c2410c] dark:group-hover:text-orange-400 transition-colors">
              {title}
            </h3>
            {statusText && (
              <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                · {statusText}
              </span>
            )}
          </div>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 line-clamp-1">
            {subtitle}
          </p>
        </div>
      </div>

      <div className="pl-2 shrink-0 text-zinc-400 dark:text-zinc-500 group-hover:text-[#c2410c] dark:group-hover:text-orange-400 group-hover:translate-x-0.5 transition-all">
        <ChevronRight className="w-4 h-4" strokeWidth={1.5} />
      </div>
    </Link>
  );
}
