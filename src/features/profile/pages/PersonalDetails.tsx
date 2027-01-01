import React from 'react';
import { Link } from 'react-router-dom';
import {
  User,
  Mail,
  Phone,
  MessageSquare,
  Pencil,
  Camera,
  Lightbulb,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ProfileLayout } from '../components/ProfileLayout';
import { InformationRow } from '../components/InformationRow';
import { ProfileDetailSkeleton } from '../components/ProfileSkeleton';
import { useProfileManagement } from '../hooks/useProfileManagement';
import { GlassButton } from '@/components/liquid-glass';

export function PersonalDetails() {
  const { t, i18n } = useTranslation();
  const currentLang = i18n.language?.startsWith('bn') ? 'bn' : 'en';
  const { profile, isLoading, isError, refetch } = useProfileManagement();

  if (isLoading) {
    return (
      <ProfileLayout
        title={t('categories.personal_title')}
        subtitle={t('categories.personal_desc')}
        showBack
      >
        <ProfileDetailSkeleton />
      </ProfileLayout>
    );
  }

  if (isError || !profile) {
    return (
      <ProfileLayout title={t('categories.personal_title')} showBack>
        <div className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 p-6 text-center space-y-3">
          <p className="text-sm text-rose-600 dark:text-rose-400 font-semibold">
            {t('feedback.error_generic')}
          </p>
          <GlassButton
            onClick={() => refetch()}
            className="px-4 py-2 bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs font-semibold rounded-[10px] cursor-pointer transition-colors"
           material="tinted" tint={0.5}>
            {t('actions.retry')}
          </GlassButton>
        </div>
      </ProfileLayout>
    );
  }

  const displayName =
    profile.personal_name ||
    profile.email?.split('@')[0] ||
    t('header.seller_account');
  const initials = displayName.slice(0, 2).toUpperCase();

  const editButton = (
    <Link
      to="/dashboard/settings/profile/personal/edit"
      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-white hover:bg-zinc-50 text-zinc-900 rounded-[8px] text-xs font-semibold transition-colors"
    >
      <Pencil className="w-3.5 h-3.5 text-[#104b98]" strokeWidth={1.5} />
      <span>{t('actions.edit')}</span>
    </Link>
  );

  return (
    <ProfileLayout
      title={t('categories.personal_title')}
      subtitle={t('categories.personal_desc')}
      showBack
      actionButton={editButton}
    >
      <div className="space-y-4">
        {/* Profile Avatar Showcase Card */}
        <div className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 p-4 sm:p-5 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-16 h-16 rounded-full border-2 border-zinc-200 dark:border-zinc-700 overflow-hidden bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center shrink-0">
              {profile.avatar_url ? (
                <img
                  src={profile.avatar_url}
                  alt={displayName}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full text-zinc-800 dark:text-zinc-200 flex items-center justify-center font-bold text-lg uppercase">
                  {initials}
                </div>
              )}
            </div>

            <div className="space-y-0.5 min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-zinc-100 truncate">
                {displayName}
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                {profile.email}
              </p>
            </div>
          </div>

          <Link
            to="/dashboard/settings/profile/personal/edit"
            className="px-3.5 py-2 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 rounded-[10px] text-xs font-semibold flex items-center gap-1.5 transition-colors shrink-0"
          >
            <Camera className="w-3.5 h-3.5 text-[#104b98] dark:text-sky-400" strokeWidth={1.5} />
            <span>{t('header.change_photo')}</span>
          </Link>
        </div>

        {/* Structured Personal Details Card */}
        <div className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2.5 pb-2.5 border-b border-zinc-200 dark:border-zinc-800">
            <div className="w-8 h-8 rounded-[8px] bg-sky-50 text-[#104b98] dark:bg-sky-950/60 dark:text-sky-400 flex items-center justify-center shrink-0">
              <User className="w-4 h-4" strokeWidth={1.5} />
            </div>
            <h3 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100">
              {t('categories.personal_title')}
            </h3>
          </div>

          <div>
            <InformationRow
              icon={<User className="w-4 h-4" strokeWidth={1.5} />}
              label={t('fields.full_name')}
              value={profile.personal_name}
            />

            <InformationRow
              icon={<Mail className="w-4 h-4" strokeWidth={1.5} />}
              label={t('fields.email')}
              value={profile.email}
              copyable
              copyValue={profile.email}
            />

            <InformationRow
              icon={<Phone className="w-4 h-4" strokeWidth={1.5} />}
              label={t('fields.mobile')}
              value={profile.mobile_number}
              copyable
              copyValue={profile.mobile_number}
            />

            <InformationRow
              icon={<MessageSquare className="w-4 h-4" strokeWidth={1.5} />}
              label={t('fields.whatsapp')}
              value={profile.whatsapp_number || profile.mobile_number}
              copyable
              copyValue={profile.whatsapp_number || profile.mobile_number}
              isLast
            />
          </div>
        </div>

        {/* Important Info Callout */}
        <div className="p-3.5 sm:p-4 bg-zinc-50 dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-start gap-3">
          <div className="w-8 h-8 rounded-[8px] bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
            <Lightbulb className="w-4 h-4" strokeWidth={1.5} />
          </div>
          <div className="space-y-0.5 text-xs">
            <h4 className="font-bold text-zinc-900 dark:text-zinc-100">
              {currentLang === 'bn' ? 'গুরুত্বপূর্ণ তথ্য' : 'Important Information'}
            </h4>
            <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">
              {currentLang === 'bn'
                ? 'অর্ডার নোটিফিকেশন ও পেমেন্ট সংক্রান্ত যেকোনো আপডেট পেতে আপনার সচল মোবাইল নম্বর ও ইমেইল সঠিক রাখুন।'
                : 'Keep your active mobile number and email updated so order and payout notifications reach you smoothly.'}
            </p>
          </div>
        </div>
      </div>
    </ProfileLayout>
  );
}
