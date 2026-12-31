import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Mail, AlertCircle, CheckCircle2, Lightbulb } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { changeEmailSchema } from '../schemas/profileSchemas';
import { ChangeEmailFormValues } from '../types';
import { FormField } from '../components/FormField';
import { FormActions } from '../components/FormActions';
import { UnsavedChangesDialog } from '../components/UnsavedChangesDialog';

interface ChangeEmailFormProps {
  currentEmail: string;
  pendingEmail?: string | null;
  initialNotice?: string;
  initialError?: string;
  onSubmit: (
    values: ChangeEmailFormValues
  ) => Promise<{ success: boolean; pending?: boolean; newEmail?: string; error?: string }>;
  onCancel: () => void;
}

export function ChangeEmailForm({
  currentEmail,
  pendingEmail,
  initialNotice = '',
  initialError = '',
  onSubmit,
  onCancel,
}: ChangeEmailFormProps) {
  const { t, i18n } = useTranslation();
  const currentLang = i18n.language?.startsWith('bn') ? 'bn' : 'en';
  const [submitError, setSubmitError] = useState(initialError);
  const [submitSuccess, setSubmitSuccess] = useState(initialNotice);
  const [localPendingEmail, setLocalPendingEmail] = useState<string | null>(null);
  const [showUnsavedDialog, setShowUnsavedDialog] = useState(false);

  const effectivePendingEmail = pendingEmail || localPendingEmail;

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<ChangeEmailFormValues>({
    resolver: zodResolver(changeEmailSchema),
    defaultValues: {
      email: '',
    },
  });

  const handleFormSubmit = async (values: ChangeEmailFormValues) => {
    setSubmitError('');
    setSubmitSuccess('');

    try {
      const res = await onSubmit(values);
      if (res.success) {
        setSubmitSuccess(t('feedback.email_success'));
        if (res.pending && res.newEmail) {
          setLocalPendingEmail(res.newEmail);
        }
        reset({ email: '' });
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
          <div className="w-8 h-8 rounded-[8px] bg-blue-50 text-[#104b98] dark:bg-blue-950/70 dark:text-sky-400 flex items-center justify-center shrink-0">
            <Mail className="w-4 h-4" strokeWidth={1.5} />
          </div>
          <h2 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100">
            {t('actions.change_email')}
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
              ? 'বর্তমান সক্রিয় ইমেইল অ্যাড্রেস'
              : 'Current Active Email'}
          </span>
          <p className="text-sm font-bold text-zinc-900 dark:text-zinc-100 break-all">
            {currentEmail ||
              (currentLang === 'bn'
                ? 'কোনো ইমেইল পাওয়া যায়নি'
                : 'No email registered')}
          </p>
          {effectivePendingEmail && (
            <p className="text-xs text-zinc-500 dark:text-zinc-400 break-all pt-1">
              {currentLang === 'bn'
                ? `নিশ্চিতকরণের অপেক্ষায়: ${effectivePendingEmail}`
                : `Pending confirmation: ${effectivePendingEmail}`}
            </p>
          )}
        </div>

        {/* New Email Field */}
        <FormField
          label={t('fields.email')}
          required
          type="email"
          inputMode="email"
          autoCapitalize="none"
          autoCorrect="off"
          autoComplete="email"
          icon={<Mail className="w-4 h-4" strokeWidth={1.5} />}
          placeholder={t('fields.email_placeholder')}
          error={errors.email?.message}
          helperText={
            currentLang === 'bn'
              ? 'একটি বৈধ এবং সক্রিয় ইমেইল দিন। অ্যাকাউন্ট সুরক্ষার জন্য আপনার পুরোনো ও নতুন উভয় ঠিকানায় নিশ্চিতকরণ লিংক পাঠানো হবে।'
              : 'Provide an active email address. Confirmation links will be sent to both your old and new addresses.'
          }
          {...register('email')}
        />

        <div className="p-3.5 bg-zinc-50 dark:bg-zinc-900/70 rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-start gap-2.5 text-xs text-zinc-600 dark:text-zinc-300">
          <Lightbulb className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" strokeWidth={1.5} />
          <p className="leading-relaxed">
            {currentLang === 'bn'
              ? 'পুরোনো এবং নতুন উভয় ইমেইলের নিশ্চিতকরণ লিংক কনফার্ম না করা পর্যন্ত আপনার বর্তমান ইমেইল সক্রিয় থাকবে। ইনবক্সে না পেলে স্প্যাম/জাংক ফোল্ডার চেক করুন।'
              : 'Your current login email stays active until you confirm the links sent to both your old and new email addresses. Check your spam/junk folder if you do not see them.'}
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
