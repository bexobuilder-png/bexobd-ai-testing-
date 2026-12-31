import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ProfileLayout } from '../components/ProfileLayout';
import { ChangeMobileForm } from '../forms/ChangeMobileForm';
import { ProfileDetailSkeleton } from '../components/ProfileSkeleton';
import { useProfileManagement } from '../hooks/useProfileManagement';
import { ChangeMobileFormValues } from '../types';

export function ChangeMobilePage() {
  const { t, i18n } = useTranslation();
  const currentLang = i18n.language;
  const navigate = useNavigate();
  const { profile, isLoading, updateMobileNumber } = useProfileManagement();

  const pageTitle = t('actions.change_mobile');
  const pageSubtitle = currentLang === 'bn'
    ? 'অ্যাকাউন্টে নতুন সক্রিয় ১১ ডিজিটের মোবাইল নম্বর যোগ করুন'
    : 'Link an active 11-digit mobile phone number to your merchant account';

  if (isLoading || !profile) {
    return (
      <ProfileLayout
        title={pageTitle}
        subtitle={pageSubtitle}
        showBack
        backTo="/dashboard/settings/profile/security"
      >
        <ProfileDetailSkeleton />
      </ProfileLayout>
    );
  }

  const handleSubmit = async (values: ChangeMobileFormValues) => {
    return await updateMobileNumber(values.mobile_number);
  };

  const handleCancel = () => {
    navigate('/dashboard/settings/profile/security');
  };

  return (
    <ProfileLayout
      title={pageTitle}
      subtitle={pageSubtitle}
      showBack
      backTo="/dashboard/settings/profile/security"
    >
      <ChangeMobileForm
        currentMobile={profile.mobile_number}
        onSubmit={handleSubmit}
        onCancel={handleCancel}
      />
    </ProfileLayout>
  );
}
