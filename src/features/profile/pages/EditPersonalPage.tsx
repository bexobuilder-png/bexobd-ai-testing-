import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ProfileLayout } from '../components/ProfileLayout';
import { PersonalInfoForm } from '../forms/PersonalInfoForm';
import { ProfileDetailSkeleton } from '../components/ProfileSkeleton';
import { useProfileManagement } from '../hooks/useProfileManagement';
import { PersonalInfoFormValues } from '../types';

export function EditPersonalPage() {
  const { t, i18n } = useTranslation();
  const currentLang = i18n.language;
  const navigate = useNavigate();
  const { profile, isLoading, updatePersonal, uploadAvatar } = useProfileManagement();
  const [successToast, setSuccessToast] = useState(false);

  const pageTitle = currentLang === 'bn' ? 'ব্যক্তিগত তথ্য সম্পাদনা' : 'Edit Personal Information';
  const pageSubtitle = currentLang === 'bn' ? 'নাম, মোবাইল ও প্রোফাইল ছবি আপডেট করুন' : 'Update your name, mobile number and profile photo';

  if (isLoading || !profile) {
    return (
      <ProfileLayout
        title={pageTitle}
        subtitle={pageSubtitle}
        showBack
        backTo="/dashboard/settings/profile/personal"
      >
        <ProfileDetailSkeleton />
      </ProfileLayout>
    );
  }

  const handleSubmit = async (values: PersonalInfoFormValues) => {
    await updatePersonal(values);
    setSuccessToast(true);
    setTimeout(() => {
      navigate('/dashboard/settings/profile/personal');
    }, 1200);
  };

  const handleCancel = () => {
    navigate('/dashboard/settings/profile/personal');
  };

  return (
    <ProfileLayout
      title={pageTitle}
      subtitle={pageSubtitle}
      showBack
      backTo="/dashboard/settings/profile/personal"
    >
      <div className="space-y-4">
        {successToast && (
          <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 rounded-lg text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{t('feedback.saved_success')}</span>
          </div>
        )}

        <PersonalInfoForm
          initialData={profile}
          onSubmit={handleSubmit}
          onCancel={handleCancel}
          onAvatarUpload={uploadAvatar}
        />
      </div>
    </ProfileLayout>
  );
}
