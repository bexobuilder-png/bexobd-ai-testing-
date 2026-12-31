import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ProfileLayout } from '../components/ProfileLayout';
import { NotificationPreferencesForm } from '../forms/NotificationPreferencesForm';
import { ProfileDetailSkeleton } from '../components/ProfileSkeleton';
import { useProfileManagement } from '../hooks/useProfileManagement';
import { NotificationPreferences } from '../types';

export function EditNotificationsPage() {
  const { t, i18n } = useTranslation();
  const currentLang = i18n.language;
  const navigate = useNavigate();
  const { profile, isLoading, updateNotifications } = useProfileManagement();
  const [successToast, setSuccessToast] = useState(false);

  const pageTitle = currentLang === 'bn' ? 'নোটিফিকেশন প্রেফারেন্স সম্পাদনা' : 'Edit Notification Preferences';
  const pageSubtitle = currentLang === 'bn' ? 'অর্ডার আপডেট, ব্যালেন্স অ্যালার্ট ও ক্যাম্পেইন নোটিফিকেশন সমন্বয় করুন' : 'Configure alerts for orders, balances, stock updates and promotions';

  if (isLoading || !profile) {
    return (
      <ProfileLayout
        title={pageTitle}
        subtitle={pageSubtitle}
        showBack
        backTo="/dashboard/settings/profile/notifications"
      >
        <ProfileDetailSkeleton />
      </ProfileLayout>
    );
  }

  const handleSubmit = async (prefs: NotificationPreferences) => {
    await updateNotifications(prefs);
    setSuccessToast(true);
    setTimeout(() => {
      navigate('/dashboard/settings/profile/notifications');
    }, 1200);
  };

  const handleCancel = () => {
    navigate('/dashboard/settings/profile/notifications');
  };

  return (
    <ProfileLayout
      title={pageTitle}
      subtitle={pageSubtitle}
      showBack
      backTo="/dashboard/settings/profile/notifications"
    >
      <div className="space-y-4">
        {successToast && (
          <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 rounded-lg text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{t('feedback.saved_success')}</span>
          </div>
        )}

        <NotificationPreferencesForm
          initialPreferences={profile.notification_preferences}
          onSubmit={handleSubmit}
          onCancel={handleCancel}
        />
      </div>
    </ProfileLayout>
  );
}
