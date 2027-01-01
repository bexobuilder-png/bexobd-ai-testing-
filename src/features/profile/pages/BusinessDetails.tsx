import React from 'react';
import { Link } from 'react-router-dom';
import {
  Store,
  Globe,
  FileText,
  Pencil,
  ExternalLink,
  Lightbulb,
  CheckCircle2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ProfileLayout } from '../components/ProfileLayout';
import { InformationRow } from '../components/InformationRow';
import { ProfileDetailSkeleton } from '../components/ProfileSkeleton';
import { useProfileManagement } from '../hooks/useProfileManagement';
import { GlassButton } from '@/components/liquid-glass';

export function BusinessDetails() {
  const { t, i18n } = useTranslation();
  const currentLang = i18n.language?.startsWith('bn') ? 'bn' : 'en';
  const { profile, isLoading, isError, refetch } = useProfileManagement();

  if (isLoading) {
    return (
      <ProfileLayout
        title={t('categories.business_title')}
        subtitle={t('categories.business_desc')}
        showBack
      >
        <ProfileDetailSkeleton />
      </ProfileLayout>
    );
  }

  if (isError || !profile) {
    return (
      <ProfileLayout title={t('categories.business_title')} showBack>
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

  const displayShopName =
    profile.business_name?.trim() ||
    profile.personal_name?.trim() ||
    t('categories.business_title');

  const editButton = (
    <Link
      to="/dashboard/settings/profile/business/edit"
      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-white hover:bg-zinc-100 text-zinc-900 rounded-[8px] text-xs font-semibold transition-colors"
    >
      <Pencil className="w-3.5 h-3.5 text-[#c2410c]" strokeWidth={1.5} />
      <span>{t('actions.edit')}</span>
    </Link>
  );

  return (
    <ProfileLayout
      title={t('categories.business_title')}
      subtitle={t('categories.business_desc')}
      showBack
      actionButton={editButton}
    >
      <div className="space-y-4">
        {/* Brand Snapshot Header Card */}
        <div className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 p-4 sm:p-5 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-[10px] bg-orange-50 dark:bg-orange-950/60 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0 border border-orange-200 dark:border-orange-900/60">
              <Store className="w-5 h-5" strokeWidth={1.5} />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-zinc-100 truncate">
                {displayShopName}
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {t('seller_info.merchant_title')}
              </p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 px-3 py-1 rounded-md border border-emerald-200 dark:border-emerald-800 shrink-0">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" strokeWidth={1.5} />
            <span>{t('status.active')}</span>
          </span>
        </div>

        {/* Structured Shop Details Card */}
        <div className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2.5 pb-2.5 border-b border-zinc-200/80 dark:border-zinc-800">
            <div className="w-8 h-8 rounded-[8px] bg-orange-50 text-[#c2410c] dark:bg-orange-950/70 dark:text-orange-400 flex items-center justify-center shrink-0">
              <Store className="w-4 h-4" strokeWidth={1.5} />
            </div>
            <h3 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100">
              {currentLang === 'bn' ? 'দোকানের তথ্য' : 'Shop Details'}
            </h3>
          </div>

          <div>
            <InformationRow
              icon={<Store className="w-4 h-4" strokeWidth={1.5} />}
              label={t('fields.shop_name')}
              value={profile.business_name}
            />

            <InformationRow
              icon={<Store className="w-4 h-4" strokeWidth={1.5} />}
              label={t('fields.fb_page')}
              value={profile.facebook_page}
            />

            <InformationRow
              icon={<Globe className="w-4 h-4" strokeWidth={1.5} />}
              label={t('fields.fb_url')}
              copyable={Boolean(profile.facebook_url)}
              copyValue={profile.facebook_url}
              value={
                profile.facebook_url ? (
                  <a
                    href={profile.facebook_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[#104b98] dark:text-sky-400 hover:underline max-w-full truncate"
                  >
                    <span className="truncate">{profile.facebook_url}</span>
                    <ExternalLink className="w-3 h-3 shrink-0" strokeWidth={1.5} />
                  </a>
                ) : null
              }
            />

            <InformationRow
              icon={<FileText className="w-4 h-4" strokeWidth={1.5} />}
              label={t('fields.description')}
              value={
                profile.business_description ? (
                  <p className="text-xs sm:text-sm font-medium text-zinc-800 dark:text-zinc-200 whitespace-pre-line leading-relaxed">
                    {profile.business_description}
                  </p>
                ) : null
              }
              isLast
            />
          </div>
        </div>

        {/* Important Info Callout */}
        <div className="p-3.5 sm:p-4 bg-zinc-50 dark:bg-zinc-900/70 rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-start gap-3">
          <div className="w-8 h-8 rounded-[8px] bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
            <Lightbulb className="w-4 h-4" strokeWidth={1.5} />
          </div>
          <div className="space-y-0.5 text-xs">
            <h4 className="font-bold text-zinc-900 dark:text-zinc-100">
              {currentLang === 'bn' ? 'গুরুত্বপূর্ণ তথ্য' : 'Important Information'}
            </h4>
            <p className="text-zinc-600 dark:text-zinc-300 leading-relaxed">
              {currentLang === 'bn'
                ? 'আপনার ব্যবসার সঠিক তথ্য ও শপের বিবরণ আপডেট রাখুন, যাতে পার্সেল লেবেল ও ইনভয়েসে সঠিক তথ্য প্রদর্শিত হয়।'
                : 'Keep your shop name and business details updated so invoices and parcel labels display accurate branding.'}
            </p>
          </div>
        </div>
      </div>
    </ProfileLayout>
  );
}
