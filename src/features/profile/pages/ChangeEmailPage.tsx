import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ProfileLayout } from '../components/ProfileLayout';
import { ChangeEmailForm } from '../forms/ChangeEmailForm';
import { ProfileDetailSkeleton } from '../components/ProfileSkeleton';
import { useProfileManagement } from '../hooks/useProfileManagement';
import { useAuth } from '../../../contexts/AuthContext';
import { ChangeEmailFormValues } from '../types';

export function ChangeEmailPage() {
  const { t, i18n } = useTranslation();
  const currentLang = i18n.language;
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const { profile, isLoading, updateEmailAddress } = useProfileManagement();

  const navState = (location.state || {}) as {
    emailChangeStatus?: 'partial' | 'confirmed';
    pendingEmail?: string;
    emailChangeError?: string;
  };
  const pendingEmail = user?.new_email || navState.pendingEmail || null;
  const initialNotice =
    navState.emailChangeStatus === 'partial'
      ? currentLang?.startsWith('bn')
        ? 'একটি ইমেইলের লিংক কনফার্ম হয়েছে। পরিবর্তন সম্পন্ন করতে অন্য ইমেইল ইনবক্সে (এবং স্প্যাম/জাংক ফোল্ডারে) পাঠানো দ্বিতীয় নিশ্চিতকরণ লিংকেও ক্লিক করুন।'
        : 'One email link has been confirmed. Please also click the confirmation link sent to the other email inbox (check spam/junk) to complete the change.'
      : '';
  const initialError = navState.emailChangeError || '';

  const pageTitle = t('actions.change_email');
  const pageSubtitle = currentLang === 'bn'
    ? 'নতুন সক্রিয় জিমেইল বা ইমেইল ঠিকানায় একাউন্ট স্থানান্তর করুন'
    : 'Update your login email address with verified email confirmation';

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

  const handleSubmit = async (values: ChangeEmailFormValues) => {
    return await updateEmailAddress(values.email);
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
      <ChangeEmailForm
        currentEmail={user?.email || profile.email}
        pendingEmail={pendingEmail}
        initialNotice={initialNotice}
        initialError={initialError}
        onSubmit={handleSubmit}
        onCancel={handleCancel}
      />
    </ProfileLayout>
  );
}
