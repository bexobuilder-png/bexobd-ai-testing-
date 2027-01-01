import React, { useState } from 'react';
import { Copy, Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { GlassButton } from '@/components/liquid-glass';

interface InformationRowProps {
  icon?: React.ReactNode;
  label: string;
  value?: React.ReactNode;
  copyable?: boolean;
  copyValue?: string;
  readOnly?: boolean;
  badge?: React.ReactNode;
  isLast?: boolean;
}

export function InformationRow({
  icon,
  label,
  value,
  copyable = false,
  copyValue,
  readOnly = false,
  badge,
  isLast = false,
}: InformationRowProps) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    const textToCopy = copyValue || (typeof value === 'string' ? value : '');
    if (!textToCopy) return;

    navigator.clipboard.writeText(textToCopy);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      className={`py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4 ${
        !isLast ? 'border-b border-zinc-200/80 dark:border-zinc-800' : ''
      }`}
    >
      {/* Label section */}
      <div className="flex items-center gap-2 text-zinc-600 dark:text-zinc-300 sm:w-44 shrink-0 flex-wrap">
        <span className="text-xs sm:text-sm font-semibold">{label}</span>
        {readOnly && (
          <span className="text-[10px] bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 px-1.5 py-0.5 rounded-md font-medium border border-zinc-200 dark:border-zinc-800">
            {t('status.system_controlled')}
          </span>
        )}
      </div>

      {/* Hairline Field Value Container */}
      <div className="flex-1 min-w-0 sm:max-w-[66%] flex items-center justify-between gap-2.5 bg-[#fafaf9] dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 py-2">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          {icon && (
            <span className="text-[#104b98] dark:text-sky-400 shrink-0 flex items-center">
              {icon}
            </span>
          )}
          {value ? (
            <div className="text-xs sm:text-sm font-semibold text-zinc-900 dark:text-zinc-100 min-w-0 break-words">
              {value}
            </div>
          ) : (
            <span className="text-xs text-zinc-400 dark:text-zinc-500 italic">
              {t('status.not_set')}
            </span>
          )}
        </div>

        {(badge || copyable) && (
          <div className="flex items-center gap-1.5 shrink-0">
            {badge}
            {copyable && copyValue !== '' && (value || copyValue) && (
              <GlassButton
                type="button"
                onClick={handleCopy}
                className="p-1.5 rounded-[8px] text-[#104b98] dark:text-sky-400 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                title={copied ? t('actions.copied') : t('actions.copy')}
                aria-label={t('actions.copy')}
               tint={0.5}>
                {copied ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" strokeWidth={1.5} />
                ) : (
                  <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />
                )}
              </GlassButton>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
