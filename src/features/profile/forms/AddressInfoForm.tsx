import React, { useState, useEffect, useMemo } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Building, Home, AlertCircle, MapPin, Lightbulb } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { addressSchema } from '../schemas/profileSchemas';
import { AddressInfoFormValues, SellerProfileData } from '../types';
import { FormField } from '../components/FormField';
import { FormActions } from '../components/FormActions';
import { UnsavedChangesDialog } from '../components/UnsavedChangesDialog';
import {
  findDistrictByName,
  getThanasForDistrict,
} from '../../../data/bangladeshGeoData';
import { BangladeshLocationFields } from '../../../components/ui/BangladeshLocationFields';

interface AddressInfoFormProps {
  initialData: SellerProfileData;
  onSubmit: (values: AddressInfoFormValues) => Promise<void>;
  onCancel: () => void;
}

export function AddressInfoForm({
  initialData,
  onSubmit,
  onCancel,
}: AddressInfoFormProps) {
  const { t, i18n } = useTranslation();
  const currentLang = i18n.language?.startsWith('bn') ? 'bn' : 'en';
  const [submitError, setSubmitError] = useState('');
  const [showUnsavedDialog, setShowUnsavedDialog] = useState(false);

  const matchedInitialDistrict = useMemo(() => {
    const raw = (initialData.district || '').trim();
    if (!raw) return '';
    const found = findDistrictByName(raw);
    return found ? found.name : raw;
  }, [initialData.district]);

  const matchedInitialThana = useMemo(() => {
    const rawThana = (initialData.thana || '').trim();
    if (!rawThana || !matchedInitialDistrict) return rawThana;
    const thanas = getThanasForDistrict(matchedInitialDistrict);
    const found = thanas.find(
      (th) =>
        th.name.toLowerCase() === rawThana.toLowerCase() ||
        th.nameBn === rawThana ||
        th.aliases?.some((a) => a.toLowerCase() === rawThana.toLowerCase())
    );
    return found ? found.name : rawThana;
  }, [initialData.thana, matchedInitialDistrict]);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<AddressInfoFormValues>({
    resolver: zodResolver(addressSchema),
    defaultValues: {
      district: matchedInitialDistrict,
      thana: matchedInitialThana,
      union_area: initialData.union_area || '',
      address: initialData.address || '',
    },
  });

  const selectedDistrict = watch('district');
  const selectedThana = watch('thana');

  // Compute available thanas for selected district dynamically
  const availableThanas = useMemo(() => {
    if (!selectedDistrict) return [];
    return getThanasForDistrict(selectedDistrict);
  }, [selectedDistrict]);

  // Normalize matched thana name if profile had Bengali/alias spelling
  useEffect(() => {
    if (availableThanas.length > 0 && selectedThana) {
      const currentThana = selectedThana.trim();
      const matched = availableThanas.find(
        (th) =>
          th.name.toLowerCase() === currentThana.toLowerCase() ||
          th.nameBn.toLowerCase() === currentThana.toLowerCase() ||
          th.aliases?.some((a) => a.toLowerCase() === currentThana.toLowerCase())
      );
      if (matched && matched.name !== currentThana) {
        setValue('thana', matched.name, { shouldDirty: false });
      }
    }
  }, [availableThanas, selectedThana, setValue]);

  const handleFormSubmit = async (values: AddressInfoFormValues) => {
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
          <div className="w-8 h-8 rounded-[8px] bg-sky-50 text-sky-700 dark:bg-sky-950/70 dark:text-sky-400 flex items-center justify-center shrink-0">
            <MapPin className="w-4 h-4" strokeWidth={1.5} />
          </div>
          <h2 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100">
            {t('categories.address_title')}
          </h2>
        </div>

        {submitError && (
          <div className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 rounded-[10px] text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2 font-medium">
            <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
            <span>{submitError}</span>
          </div>
        )}

        {/* 1 & 2. Organized Division -> District/City -> Thana/Upazila */}
        <BangladeshLocationFields
          district={selectedDistrict || ''}
          thana={selectedThana || ''}
          onDistrictChange={(val) => {
            setValue('district', val, { shouldDirty: true, shouldValidate: true });
            setValue('thana', '', { shouldDirty: true, shouldValidate: false });
          }}
          onThanaChange={(val) => {
            setValue('thana', val, { shouldDirty: true, shouldValidate: true });
          }}
          language={currentLang}
          districtError={errors.district?.message}
          thanaError={errors.thana?.message}
          required
        />

        {/* 3. Union / Area / Post Office */}
        <FormField
          label={t('fields.area')}
          autoCapitalize="words"
          icon={<Building className="w-4 h-4" strokeWidth={1.5} />}
          placeholder={t('fields.area_placeholder')}
          error={errors.union_area?.message}
          {...register('union_area')}
        />

        {/* 4. Detailed Address */}
        <FormField
          as="textarea"
          rows={3}
          autoCapitalize="sentences"
          label={t('fields.address')}
          required
          icon={<Home className="w-4 h-4" strokeWidth={1.5} />}
          placeholder={t('fields.address_placeholder')}
          error={errors.address?.message}
          helperText={
            currentLang === 'bn'
              ? 'রিটার্ন পার্সেল হ্যান্ডলিং এবং পিকআপের সুবিধার্থে নির্ভুল বিস্তারিত ঠিকানা প্রদান করুন।'
              : 'Provide complete details for logistics pickup and return processing.'
          }
          {...register('address')}
        />

        {/* Important Tip Callout */}
        <div className="p-3.5 bg-zinc-50 dark:bg-zinc-900/70 rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-start gap-2.5 text-xs">
          <Lightbulb className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" strokeWidth={1.5} />
          <p className="text-zinc-600 dark:text-zinc-300 leading-relaxed">
            {currentLang === 'bn'
              ? 'সঠিক জেলা ও থানা নির্বাচন করলে ডেলিভারি ও পিকআপ সেবা আরও দ্রুত সম্পন্ন হয়।'
              : 'Selecting accurate district and thana ensures faster parcel pickup and delivery handling.'}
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
