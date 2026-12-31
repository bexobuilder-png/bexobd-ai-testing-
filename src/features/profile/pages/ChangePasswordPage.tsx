import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ProfileLayout } from '../components/ProfileLayout';
import { ChangePasswordForm } from '../forms/ChangePasswordForm';
import { ProfileDetailSkeleton } from '../components/ProfileSkeleton';
import { useProfileManagement } from '../hooks/useProfileManagement';
import { ChangePasswordFormValues } from '../types';

export function ChangePasswordPage() {
  const { t, i18n } = useTranslation();
  const currentLang = i18n.language;
  const navigate = useNavigate();
  const { profile, isLoading, changePassword, sendPasswordResetOtp } = useProfileManagement();

  const pageTitle = t('actions.change_password');
  const pageSubtitle = currentLang === 'bn'
    ? 'অ্যাকাউন্টের সুরক্ষার জন্য বর্তমান পাসওয়ার্ড নিশ্চিত করে নতুন পাসওয়ার্ড দিন'
    : 'Verify your current password and set a new secure password';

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

  const handleSubmit = async (values: ChangePasswordFormValues) => {
    return await changePassword(values.current_password, values.new_password, profile.email);
  };

  const handleForgotPassword = async () => {
    await sendPasswordResetOtp(profile.email);
    navigate('/forgot-password', { state: { initialEmail: profile.email } });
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
      <ChangePasswordForm
        userEmail={profile.email}
        onSubmit={handleSubmit}
        onForgotPassword={handleForgotPassword}
        onCancel={handleCancel}
      />
    </ProfileLayout>
  );
}
