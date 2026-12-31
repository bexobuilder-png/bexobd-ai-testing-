import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ProfileLayout } from '../components/ProfileLayout';
import { AddressInfoForm } from '../forms/AddressInfoForm';
import { ProfileDetailSkeleton } from '../components/ProfileSkeleton';
import { useProfileManagement } from '../hooks/useProfileManagement';
import { AddressInfoFormValues } from '../types';

export function EditAddressPage() {
  const { t, i18n } = useTranslation();
  const currentLang = i18n.language;
  const navigate = useNavigate();
  const { profile, isLoading, updateAddress } = useProfileManagement();
  const [successToast, setSuccessToast] = useState(false);

  const pageTitle = currentLang === 'bn' ? 'ঠিকানা তথ্য পরিবর্তন' : 'Edit Address Information';
  const pageSubtitle = currentLang === 'bn' ? 'জেলা, উপজেলা ও সম্পূর্ণ পিকআপ ও রিটার্ন ঠিকানা আপডেট করুন' : 'Update district, thana and delivery pickup details';

  if (isLoading || !profile) {
    return (
      <ProfileLayout
        title={pageTitle}
        subtitle={pageSubtitle}
        showBack
        backTo="/dashboard/settings/profile/address"
      >
        <ProfileDetailSkeleton />
      </ProfileLayout>
    );
  }

  const handleSubmit = async (values: AddressInfoFormValues) => {
    await updateAddress(values);
    setSuccessToast(true);
    setTimeout(() => {
      navigate('/dashboard/settings/profile/address');
    }, 1200);
  };

  const handleCancel = () => {
    navigate('/dashboard/settings/profile/address');
  };

  return (
    <ProfileLayout
      title={pageTitle}
      subtitle={pageSubtitle}
      showBack
      backTo="/dashboard/settings/profile/address"
    >
      <div className="space-y-4">
        {successToast && (
          <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 rounded-lg text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{t('feedback.saved_success')}</span>
          </div>
        )}

        <AddressInfoForm
          initialData={profile}
          onSubmit={handleSubmit}
          onCancel={handleCancel}
        />
      </div>
    </ProfileLayout>
  );
}
