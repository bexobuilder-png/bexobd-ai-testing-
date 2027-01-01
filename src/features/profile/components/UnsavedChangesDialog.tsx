import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { GlassButton } from '@/components/liquid-glass';

interface UnsavedChangesDialogProps {
  isOpen: boolean;
  onConfirmDiscard: () => void;
  onCancel: () => void;
  title?: string;
  description?: string;
}

export function UnsavedChangesDialog({
  isOpen,
  onConfirmDiscard,
  onCancel,
  title,
  description,
}: UnsavedChangesDialogProps) {
  const { t } = useTranslation();

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-zinc-950/60"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-sm bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 shadow-lg overflow-hidden p-5 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-[8px] bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <div className="space-y-1 min-w-0">
            <h3 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100">
              {title || t('dialog.unsaved_title')}
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
              {description || t('dialog.unsaved_desc')}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-zinc-200 dark:border-zinc-800">
          <GlassButton
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 rounded-[10px] transition-colors cursor-pointer"
           material="tinted" tint={0.5}>
            {t('actions.stay')}
          </GlassButton>
          <GlassButton
            type="button"
            onClick={onConfirmDiscard}
            className="px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-[10px] transition-colors cursor-pointer active:scale-95"
           material="tinted" tint={0.5}>
            {t('actions.discard')}
          </GlassButton>
        </div>
      </div>
    </div>
  );
}
