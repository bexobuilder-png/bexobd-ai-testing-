import React, { useState, useRef } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  User,
  Mail,
  Phone,
  Camera,
  MessageSquare,
  AlertCircle,
  Lightbulb,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { personalSchema } from '../schemas/profileSchemas';
import { PersonalInfoFormValues, SellerProfileData } from '../types';
import { FormField } from '../components/FormField';
import { FormActions } from '../components/FormActions';
import { UnsavedChangesDialog } from '../components/UnsavedChangesDialog';
import { GlassButton } from '@/components/liquid-glass';

interface PersonalInfoFormProps {
  initialData: SellerProfileData;
  onSubmit: (values: PersonalInfoFormValues) => Promise<void>;
  onCancel: () => void;
  onAvatarUpload: (file: File) => Promise<{ url: string; error?: string }>;
}

export function PersonalInfoForm({
  initialData,
  onSubmit,
  onCancel,
  onAvatarUpload,
}: PersonalInfoFormProps) {
  const { t, i18n } = useTranslation();
  const currentLang = i18n.language?.startsWith('bn') ? 'bn' : 'en';
  const [avatarPreview, setAvatarPreview] = useState<string | null>(
    initialData.avatar_url || null
  );
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [avatarError, setAvatarError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [showUnsavedDialog, setShowUnsavedDialog] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<PersonalInfoFormValues>({
    resolver: zodResolver(personalSchema),
    defaultValues: {
      personal_name: initialData.personal_name || '',
      email: initialData.email || '',
      mobile_number: initialData.mobile_number || '',
      whatsapp_number:
        initialData.whatsapp_number || initialData.mobile_number || '',
      avatar_url: initialData.avatar_url || '',
    },
  });

  const handleAvatarFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setAvatarError('');
    setIsUploadingAvatar(true);

    try {
      const res = await onAvatarUpload(file);
      if (res.error) {
        setAvatarError(res.error);
      } else if (res.url) {
        setAvatarPreview(res.url);
        setValue('avatar_url', res.url, { shouldDirty: true });
      }
    } catch {
      setAvatarError(t('feedback.error_generic'));
    } finally {
      setIsUploadingAvatar(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleFormSubmit = async (values: PersonalInfoFormValues) => {
    setSubmitError('');
    try {
      await onSubmit({
        ...values,
        avatar_url: avatarPreview || values.avatar_url,
      });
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
        <div className="flex items-center gap-2.5 pb-3 border-b border-zinc-200 dark:border-zinc-800">
          <div className="w-8 h-8 rounded-[8px] bg-sky-50 text-[#104b98] dark:bg-sky-950/60 dark:text-sky-400 flex items-center justify-center shrink-0">
            <User className="w-4 h-4" strokeWidth={1.5} />
          </div>
          <h2 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100">
            {t('categories.personal_title')}
          </h2>
        </div>

        {submitError && (
          <div className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 rounded-[10px] text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2 font-medium">
            <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
            <span>{submitError}</span>
          </div>
        )}

        {/* Profile Picture Upload Section */}
        <div className="pb-4 border-b border-zinc-200 dark:border-zinc-800">
          <label className="block text-xs font-bold text-zinc-900 dark:text-zinc-200 mb-2.5">
            {t('header.change_photo')}
          </label>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleAvatarFile}
            className="hidden"
            id="personal-avatar-upload"
          />

          <div className="flex items-center gap-4">
            <div className="relative group">
              <div className="w-16 h-16 rounded-full border-2 border-zinc-200 dark:border-zinc-700 overflow-hidden bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center relative">
                {avatarPreview ? (
                  <img
                    src={avatarPreview}
                    alt="Preview"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <User className="w-8 h-8 text-[#104b98] dark:text-sky-400" strokeWidth={1.5} />
                )}

                {isUploadingAvatar && (
                  <div className="absolute inset-0 bg-zinc-950/60 flex items-center justify-center">
                    <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  </div>
                )}
              </div>

              <GlassButton
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploadingAvatar}
                className="absolute -bottom-1 -right-1 w-6 h-6 bg-[#104b98] hover:bg-[#0d3d7d] text-white rounded-[6px] flex items-center justify-center border border-white dark:border-zinc-900 cursor-pointer"
                title={t('header.change_photo')}
                aria-label={t('header.change_photo')}
               material="tinted" tint={0.5}>
                <Camera className="w-3 h-3" strokeWidth={1.5} />
              </GlassButton>
            </div>

            <div className="space-y-1">
              <GlassButton
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploadingAvatar}
                className="px-3.5 py-1.5 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-xs font-semibold rounded-[10px] text-zinc-800 dark:text-zinc-200 transition-colors cursor-pointer"
               material="tinted" tint={0.5}>
                {t('header.change_photo')}
              </GlassButton>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {t('header.photo_hint')}
              </p>
              {avatarError && (
                <p className="text-[11px] text-rose-500 font-medium">
                  {avatarError}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* 1. Full Name */}
        <FormField
          label={t('fields.full_name')}
          required
          autoCapitalize="words"
          autoComplete="name"
          icon={<User className="w-4 h-4" />}
          placeholder={t('fields.full_name_placeholder')}
          error={errors.personal_name?.message}
          {...register('personal_name')}
        />

        {/* 2. Email Address */}
        <FormField
          label={t('fields.email')}
          required
          type="email"
          inputMode="email"
          autoCapitalize="none"
          autoCorrect="off"
          autoComplete="email"
          icon={<Mail className="w-4 h-4" />}
          placeholder={t('fields.email_placeholder')}
          error={errors.email?.message}
          helperText={
            currentLang === 'bn'
              ? 'ইমেইল পরিবর্তন করতে চাইলে নিরাপত্তা সেটিংস অপশন থেকে ভেরিফাই করতে হবে।'
              : 'To change email with authentication verification, use Security Settings.'
          }
          {...register('email')}
        />

        {/* 3. Mobile Number */}
        <FormField
          label={t('fields.mobile')}
          required
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          icon={<Phone className="w-4 h-4" />}
          placeholder={t('fields.mobile_placeholder')}
          error={errors.mobile_number?.message}
          {...register('mobile_number')}
        />

        {/* 4. WhatsApp Number */}
        <FormField
          label={t('fields.whatsapp')}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          icon={<MessageSquare className="w-4 h-4" />}
          placeholder={t('fields.whatsapp_placeholder')}
          error={errors.whatsapp_number?.message}
          helperText={t('fields.whatsapp_helper')}
          {...register('whatsapp_number')}
        />

        {/* Important Tip Callout */}
        <div className="p-3.5 bg-zinc-50 dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-start gap-2.5 text-xs">
          <Lightbulb className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" strokeWidth={1.5} />
          <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">
            {currentLang === 'bn'
              ? 'আপনার ব্যক্তিগত তথ্য সঠিক রাখুন, যাতে পেমেন্ট ও অর্ডার সংক্রান্ত যোগাযোগ নির্বিঘ্ন থাকে।'
              : 'Keep your contact details accurate for seamless order updates and payout notifications.'}
          </p>
        </div>

        {/* Form Actions */}
        <FormActions
          onCancel={handleCancelClick}
          isSubmitting={isSubmitting}
          isDirty={isDirty || Boolean(avatarPreview !== initialData.avatar_url)}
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
