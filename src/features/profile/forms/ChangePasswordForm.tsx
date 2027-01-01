import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Lock,
  Eye,
  EyeOff,
  AlertCircle,
  CheckCircle2,
  Mail,
  Lightbulb,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { changePasswordSchema } from '../schemas/profileSchemas';
import { ChangePasswordFormValues } from '../types';
import { FormField } from '../components/FormField';
import { FormActions } from '../components/FormActions';
import { UnsavedChangesDialog } from '../components/UnsavedChangesDialog';
import { GlassButton } from '@/components/liquid-glass';

interface ChangePasswordFormProps {
  userEmail: string;
  onSubmit: (
    values: ChangePasswordFormValues
  ) => Promise<{ success: boolean; error?: string }>;
  onForgotPassword: () => Promise<void>;
  onCancel: () => void;
}

export function ChangePasswordForm({
  onSubmit,
  onForgotPassword,
  onCancel,
}: ChangePasswordFormProps) {
  const { t, i18n } = useTranslation();
  const currentLang = i18n.language?.startsWith('bn') ? 'bn' : 'en';
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submitSuccess, setSubmitSuccess] = useState('');
  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [showUnsavedDialog, setShowUnsavedDialog] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<ChangePasswordFormValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: {
      current_password: '',
      new_password: '',
      confirm_password: '',
    },
  });

  const handleFormSubmit = async (values: ChangePasswordFormValues) => {
    setSubmitError('');
    setSubmitSuccess('');

    try {
      const res = await onSubmit(values);
      if (res.success) {
        setSubmitSuccess(t('feedback.password_success'));
        reset();
        setTimeout(() => {
          onCancel();
        }, 1800);
      } else {
        setSubmitError(res.error || t('feedback.error_generic'));
      }
    } catch (err: any) {
      setSubmitError(err.message || t('feedback.error_generic'));
    }
  };

  const handleForgotOtp = async () => {
    setIsSendingOtp(true);
    setSubmitError('');
    try {
      await onForgotPassword();
    } catch {
      // handled in parent or navigation
    } finally {
      setIsSendingOtp(false);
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
          <div className="w-8 h-8 rounded-[8px] bg-purple-50 text-purple-700 dark:bg-purple-950/70 dark:text-purple-400 flex items-center justify-center shrink-0">
            <Lock className="w-4 h-4" strokeWidth={1.5} />
          </div>
          <h2 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100">
            {t('actions.change_password')}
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

        <div className="p-3.5 bg-zinc-50 dark:bg-zinc-900/70 rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-start gap-2.5 text-xs text-zinc-600 dark:text-zinc-300">
          <Lightbulb className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" strokeWidth={1.5} />
          <p className="leading-relaxed">
            {currentLang === 'bn'
              ? 'নিরাপত্তার স্বার্থে বর্তমান পাসওয়ার্ড সঠিক হতে হবে। ন্যূনতম ৬ অক্ষরের শক্তিশালী পাসওয়ার্ড দিন।'
              : 'For security, verify your current password before choosing a new one (minimum 6 characters).'}
          </p>
        </div>

        {/* 1. Current Password */}
        <div>
          <div className="relative">
            <FormField
              label={t('fields.current_password')}
              required
              type={showCurrentPassword ? 'text' : 'password'}
              autoCapitalize="none"
              autoComplete="current-password"
              icon={<Lock className="w-4 h-4" strokeWidth={1.5} />}
              placeholder={t('fields.current_password_placeholder')}
              error={errors.current_password?.message}
              {...register('current_password')}
            />
            <GlassButton
              type="button"
              onClick={() => setShowCurrentPassword(!showCurrentPassword)}
              className="absolute right-3.5 top-9 text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer p-1"
              aria-label="Toggle password visibility"
             tint={0.5}>
              {showCurrentPassword ? (
                <EyeOff className="w-4 h-4" strokeWidth={1.5} />
              ) : (
                <Eye className="w-4 h-4" strokeWidth={1.5} />
              )}
            </GlassButton>
          </div>

          <div className="mt-1.5 flex items-center justify-between text-[11px] gap-2 flex-wrap">
            <span className="text-zinc-500 dark:text-zinc-400">
              {currentLang === 'bn'
                ? 'আগের পাসওয়ার্ড মনে নেই?'
                : 'Forgot current password?'}
            </span>
            <GlassButton
              type="button"
              onClick={handleForgotOtp}
              disabled={isSendingOtp}
              className="font-semibold text-[#c2410c] dark:text-orange-400 hover:underline cursor-pointer flex items-center gap-1"
             tint={0.5}>
              <Mail className="w-3 h-3" strokeWidth={1.5} />
              <span>
                {isSendingOtp
                  ? currentLang === 'bn'
                    ? 'পাঠানো হচ্ছে...'
                    : 'Sending...'
                  : t('fields.forgot_password_link')}
              </span>
            </GlassButton>
          </div>
        </div>

        {/* 2. New Password */}
        <div className="relative">
          <FormField
            label={t('fields.new_password')}
            required
            type={showNewPassword ? 'text' : 'password'}
            autoCapitalize="none"
            autoComplete="new-password"
            icon={<Lock className="w-4 h-4" strokeWidth={1.5} />}
            placeholder={t('fields.new_password_placeholder')}
            error={errors.new_password?.message}
            {...register('new_password')}
          />
          <GlassButton
            type="button"
            onClick={() => setShowNewPassword(!showNewPassword)}
            className="absolute right-3.5 top-9 text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer p-1"
            aria-label="Toggle password visibility"
           tint={0.5}>
            {showNewPassword ? (
              <EyeOff className="w-4 h-4" strokeWidth={1.5} />
            ) : (
              <Eye className="w-4 h-4" strokeWidth={1.5} />
            )}
          </GlassButton>
        </div>

        {/* 3. Confirm Password */}
        <div className="relative">
          <FormField
            label={t('fields.confirm_password')}
            required
            type={showConfirmPassword ? 'text' : 'password'}
            autoCapitalize="none"
            autoComplete="new-password"
            icon={<Lock className="w-4 h-4" strokeWidth={1.5} />}
            placeholder={t('fields.confirm_password_placeholder')}
            error={errors.confirm_password?.message}
            {...register('confirm_password')}
          />
          <GlassButton
            type="button"
            onClick={() => setShowConfirmPassword(!showConfirmPassword)}
            className="absolute right-3.5 top-9 text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer p-1"
            aria-label="Toggle password visibility"
           tint={0.5}>
            {showConfirmPassword ? (
              <EyeOff className="w-4 h-4" strokeWidth={1.5} />
            ) : (
              <Eye className="w-4 h-4" strokeWidth={1.5} />
            )}
          </GlassButton>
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
