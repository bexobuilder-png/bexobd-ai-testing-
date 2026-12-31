import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ProfileLayout } from '../components/ProfileLayout';
import { BusinessInfoForm } from '../forms/BusinessInfoForm';
import { ProfileDetailSkeleton } from '../components/ProfileSkeleton';
import { useProfileManagement } from '../hooks/useProfileManagement';
import { BusinessInfoFormValues } from '../types';

export function EditBusinessPage() {
  const { t, i18n } = useTranslation();
  const currentLang = i18n.language;
  const navigate = useNavigate();
  const { profile, isLoading, updateBusiness } = useProfileManagement();
  const [successToast, setSuccessToast] = useState(false);

  const pageTitle = currentLang === 'bn' ? 'ব্যবসা ও শপ তথ্য সম্পাদনা' : 'Edit Business Information';
  const pageSubtitle = currentLang === 'bn' ? 'শপ ব্র্যান্ড নাম, ফেসবুক পেজ লিংক ও ব্যবসায়িক বিবরণ আপডেট করুন' : 'Update shop name, social links and business overview';

  if (isLoading || !profile) {
    return (
      <ProfileLayout
        title={pageTitle}
        subtitle={pageSubtitle}
        showBack
        backTo="/dashboard/settings/profile/business"
      >
        <ProfileDetailSkeleton />
      </ProfileLayout>
    );
  }

  const handleSubmit = async (values: BusinessInfoFormValues) => {
    await updateBusiness(values);
    setSuccessToast(true);
    setTimeout(() => {
      navigate('/dashboard/settings/profile/business');
    }, 1200);
  };

  const handleCancel = () => {
    navigate('/dashboard/settings/profile/business');
  };

  return (
    <ProfileLayout
      title={pageTitle}
      subtitle={pageSubtitle}
      showBack
      backTo="/dashboard/settings/profile/business"
    >
      <div className="space-y-4">
        {successToast && (
          <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 rounded-lg text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{t('feedback.saved_success')}</span>
          </div>
        )}

        <BusinessInfoForm
          initialData={profile}
          onSubmit={handleSubmit}
          onCancel={handleCancel}
        />
      </div>
    </ProfileLayout>
  );
}
