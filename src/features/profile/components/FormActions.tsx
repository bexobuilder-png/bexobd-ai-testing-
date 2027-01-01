import React from 'react';
import { Loader2, Save } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { GlassButton } from '@/components/liquid-glass';

interface FormActionsProps {
  onCancel: () => void;
  isSubmitting?: boolean;
  isDirty?: boolean;
  saveLabel?: string;
  cancelLabel?: string;
}

export function FormActions({
  onCancel,
  isSubmitting = false,
  isDirty = true,
  saveLabel,
  cancelLabel,
}: FormActionsProps) {
  const { t } = useTranslation();

  return (
    <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
      <GlassButton
        type="button"
        onClick={onCancel}
        disabled={isSubmitting}
        className="h-11 px-5 rounded-[10px] border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-xs sm:text-sm font-semibold transition-colors active:scale-95 disabled:opacity-50 cursor-pointer"
       size="lg" material="tinted" tint={0.5}>
        {cancelLabel || t('actions.cancel')}
      </GlassButton>

      <GlassButton
        type="submit"
        disabled={isSubmitting || !isDirty}
        className="h-11 px-7 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs sm:text-sm font-semibold transition-colors active:scale-98 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center gap-2"
       size="lg" material="tinted" tint={0.5}>
        {isSubmitting ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin text-white" strokeWidth={1.5} />
            <span>{t('actions.saving')}</span>
          </>
        ) : (
          <>
            <Save className="w-4 h-4 text-white" strokeWidth={1.5} />
            <span>{saveLabel || t('actions.save')}</span>
          </>
        )}
      </GlassButton>
    </div>
  );
}
