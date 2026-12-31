import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Store, Globe, FileText, AlertCircle, Lightbulb } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { businessSchema } from '../schemas/profileSchemas';
import { BusinessInfoFormValues, SellerProfileData } from '../types';
import { FormField } from '../components/FormField';
import { FormActions } from '../components/FormActions';
import { UnsavedChangesDialog } from '../components/UnsavedChangesDialog';

interface BusinessInfoFormProps {
  initialData: SellerProfileData;
  onSubmit: (values: BusinessInfoFormValues) => Promise<void>;
  onCancel: () => void;
}

export function BusinessInfoForm({
  initialData,
  onSubmit,
  onCancel,
}: BusinessInfoFormProps) {
  const { t, i18n } = useTranslation();
  const currentLang = i18n.language?.startsWith('bn') ? 'bn' : 'en';
  const [submitError, setSubmitError] = useState('');
  const [showUnsavedDialog, setShowUnsavedDialog] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<BusinessInfoFormValues>({
    resolver: zodResolver(businessSchema),
    defaultValues: {
      business_name: initialData.business_name || '',
      facebook_page: initialData.facebook_page || '',
      facebook_url: initialData.facebook_url || '',
      business_description: initialData.business_description || '',
    },
  });

  const handleFormSubmit = async (values: BusinessInfoFormValues) => {
    setSubmitError('');
    try {
      await onSubmit(values);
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
          <div className="w-8 h-8 rounded-[8px] bg-orange-50 text-[#c2410c] dark:bg-orange-950/70 dark:text-orange-400 flex items-center justify-center shrink-0">
            <Store className="w-4 h-4" strokeWidth={1.5} />
          </div>
          <h2 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100">
            {currentLang === 'bn' ? 'দোকানের তথ্য' : 'Shop Details'}
          </h2>
        </div>

        {submitError && (
          <div className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 rounded-[10px] text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2 font-medium">
            <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
            <span>{submitError}</span>
          </div>
        )}

        {/* 1. Shop / Business Name */}
        <FormField
          label={t('fields.shop_name')}
          required
          autoCapitalize="words"
          icon={<Store className="w-4 h-4" strokeWidth={1.5} />}
          placeholder={t('fields.shop_name_placeholder')}
          error={errors.business_name?.message}
          helperText={
            currentLang === 'bn'
              ? 'এই নামটি আপনার ইনভয়েস ও পার্সেল লেবেলে প্রিন্ট হবে।'
              : 'This name will appear on all client invoices and parcel labels.'
          }
          {...register('business_name')}
        />

        {/* 2. Facebook Page Name */}
        <FormField
          label={t('fields.fb_page')}
          autoCapitalize="words"
          icon={<Store className="w-4 h-4" strokeWidth={1.5} />}
          placeholder={t('fields.fb_page_placeholder')}
          error={errors.facebook_page?.message}
          {...register('facebook_page')}
        />

        {/* 3. Facebook Page URL */}
        <FormField
          label={t('fields.fb_url')}
          type="url"
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          icon={<Globe className="w-4 h-4" strokeWidth={1.5} />}
          placeholder={t('fields.fb_url_placeholder')}
          error={errors.facebook_url?.message}
          helperText={
            currentLang === 'bn'
              ? 'আপনার ফেসবুক শপ বা পেজের সম্পূর্ণ URL লিংক দিন।'
              : 'Include the full URL to your official merchant Facebook page.'
          }
          {...register('facebook_url')}
        />

        {/* 4. Business Description */}
        <FormField
          as="textarea"
          rows={3}
          autoCapitalize="sentences"
          label={t('fields.description')}
          icon={<FileText className="w-4 h-4" strokeWidth={1.5} />}
          placeholder={t('fields.description_placeholder')}
          error={errors.business_description?.message}
          {...register('business_description')}
        />

        {/* Important Tip Callout */}
        <div className="p-3.5 bg-zinc-50 dark:bg-zinc-900/70 rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-start gap-2.5 text-xs">
          <Lightbulb className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" strokeWidth={1.5} />
          <p className="text-zinc-600 dark:text-zinc-300 leading-relaxed">
            {currentLang === 'bn'
              ? 'আপনার ব্যবসার তথ্য সঠিক ও আপডেট রাখুন, যাতে ক্রেতাদের আস্থা বাড়ে এবং পার্সেল লেবেল নির্ভুল থাকে।'
              : 'Keep your shop information accurate and up to date to build customer trust and ensure accurate parcel branding.'}
          </p>
        </div>

        {/* Form Actions */}
        <FormActions
          onCancel={handleCancelClick}
          isSubmitting={isSubmitting}
          isDirty={isDirty}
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
