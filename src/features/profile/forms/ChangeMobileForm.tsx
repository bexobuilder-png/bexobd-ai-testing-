import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Smartphone, AlertCircle, CheckCircle2, Lightbulb } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { changeMobileSchema } from '../schemas/profileSchemas';
import { ChangeMobileFormValues } from '../types';
import { FormField } from '../components/FormField';
import { FormActions } from '../components/FormActions';
import { UnsavedChangesDialog } from '../components/UnsavedChangesDialog';

interface ChangeMobileFormProps {
  currentMobile: string;
  onSubmit: (
    values: ChangeMobileFormValues
  ) => Promise<{ success: boolean; error?: string }>;
  onCancel: () => void;
}

export function ChangeMobileForm({
  currentMobile,
  onSubmit,
  onCancel,
}: ChangeMobileFormProps) {
  const { t, i18n } = useTranslation();
  const currentLang = i18n.language?.startsWith('bn') ? 'bn' : 'en';
  const [submitError, setSubmitError] = useState('');
  const [submitSuccess, setSubmitSuccess] = useState('');
  const [showUnsavedDialog, setShowUnsavedDialog] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<ChangeMobileFormValues>({
    resolver: zodResolver(changeMobileSchema),
    defaultValues: {
      mobile_number: '',
    },
  });

  const handleFormSubmit = async (values: ChangeMobileFormValues) => {
    setSubmitError('');
    setSubmitSuccess('');

    try {
      const res = await onSubmit(values);
      if (res.success) {
        setSubmitSuccess(t('feedback.mobile_success'));
        setTimeout(() => {
          onCancel();
        }, 1500);
      } else {
        setSubmitError(res.error || t('feedback.error_generic'));
      }
    } catch (err: any) {
      setSubmitError(err.message || t('feedback.error_generic'));
    }
  };

  const handleCancelClick = () => {
    if (isDirty) {
      setShowUnsavedDialog(true);
    } else {
      onCancel();
    }
  };

  return (
    <>
      <form
        onSubmit={handleSubmit(handleFormSubmit)}
        className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 p-4 sm:p-6 space-y-5"
      >
        {/* Section Card Title */}
        <div className="flex items-center gap-2.5 pb-3 border-b border-zinc-200/80 dark:border-zinc-800">
          <div className="w-8 h-8 rounded-[8px] bg-emerald-50 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <Smartphone className="w-4 h-4" strokeWidth={1.5} />
          </div>
          <h2 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100">
            {t('actions.change_mobile')}
          </h2>
        </div>

        {submitError && (
          <div className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 rounded-[10px] text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2 font-medium">
            <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
            <span>{submitError}</span>
          </div>
        )}

        {submitSuccess && (
          <div className="p-3 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 rounded-[10px] text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0" strokeWidth={1.5} />
            <span>{submitSuccess}</span>
          </div>
        )}

        <div className="p-3.5 bg-[#fafaf9] dark:bg-zinc-900/70 rounded-[10px] border border-zinc-200 dark:border-zinc-800 space-y-1">
          <span className="text-xs text-zinc-500 dark:text-zinc-400 font-semibold">
            {currentLang === 'bn'
              ? 'বর্তমান সক্রিয় মোবাইল নম্বর'
              : 'Current Active Mobile'}
          </span>
          <p className="text-sm font-bold font-mono text-zinc-900 dark:text-zinc-100 tabular-nums">
            {currentMobile ||
              (currentLang === 'bn'
                ? 'কোনো নম্বর যুক্ত নেই'
                : 'No mobile registered')}
          </p>
        </div>

        {/* New Mobile Field */}
        <FormField
          label={t('fields.mobile')}
          required
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          icon={<Smartphone className="w-4 h-4" strokeWidth={1.5} />}
          placeholder={t('fields.mobile_placeholder')}
          error={errors.mobile_number?.message}
          helperText={
            currentLang === 'bn'
              ? '১১ ডিজিটের সঠিক মোবাইল নম্বর লিখুন। এই নম্বরে অ্যাকাউন্ট ও পার্সেল আপডেট পাঠানো হবে।'
              : 'Enter an active 11-digit mobile number for order and security alerts.'
          }
          {...register('mobile_number')}
        />

        <div className="p-3.5 bg-zinc-50 dark:bg-zinc-900/70 rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-start gap-2.5 text-xs text-zinc-600 dark:text-zinc-300">
          <Lightbulb className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" strokeWidth={1.5} />
          <p className="leading-relaxed">
            {currentLang === 'bn'
              ? 'পেমেন্ট ও ডেলিভারি কুরিয়ার সমন্বয়ের জন্য সচল ব্যক্তিগত নম্বর ব্যবহার করুন।'
              : 'Use your active personal number for payout and courier coordination.'}
          </p>
        </div>

        {/* Form Actions */}
        <FormActions
          onCancel={handleCancelClick}
          isSubmitting={isSubmitting}
          isDirty={isDirty}
          saveLabel={t('actions.save')}
        />
      </form>

      {/* Unsaved Changes Confirmation Dialog */}
      <UnsavedChangesDialog
        isOpen={showUnsavedDialog}
        onCancel={() => setShowUnsavedDialog(false)}
        onConfirmDiscard={() => {
          setShowUnsavedDialog(false);
          onCancel();
        }}
      />
    </>
  );
}
