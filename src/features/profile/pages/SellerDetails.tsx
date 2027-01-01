import React from 'react';
import {
  Crown,
  ShieldCheck,
  Calendar,
  Award,
  CheckCircle2,
  Lightbulb,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ProfileLayout } from '../components/ProfileLayout';
import { InformationRow } from '../components/InformationRow';
import { ProfileDetailSkeleton } from '../components/ProfileSkeleton';
import { useProfileManagement } from '../hooks/useProfileManagement';
import { formatEnglishDate, formatProfileDate } from '../utils/profileFormatters';
import { GlassButton } from '@/components/liquid-glass';

export function SellerDetails() {
  const { t, i18n } = useTranslation();
  const currentLang = i18n.language?.startsWith('bn') ? 'bn' : 'en';
  const { profile, isLoading, isError, refetch } = useProfileManagement();

  if (isLoading) {
    return (
      <ProfileLayout
        title={t('categories.seller_title')}
        subtitle={t('categories.seller_desc')}
        showBack
      >
        <ProfileDetailSkeleton />
      </ProfileLayout>
    );
  }

  if (isError || !profile) {
    return (
      <ProfileLayout title={t('categories.seller_title')} showBack>
        <div className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 p-8 text-center space-y-3">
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

  const sellerCode =
    profile.seller_code ||
    (profile.id && profile.id !== 'guest'
      ? `BEXO${profile.id.slice(0, 5).toUpperCase()}`
      : '—');
  const isActive = profile.account_status === 'active';
  const isVerified = profile.verification_status === 'verified';

  const memberSinceDisplay =
    currentLang === 'bn'
      ? `${formatProfileDate(profile.created_at)} (${formatEnglishDate(profile.created_at)})`
      : formatEnglishDate(profile.created_at);

  const statusBadge = (
    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white text-zinc-900 text-xs font-semibold border border-white/20">
      <CheckCircle2
        className={`w-3.5 h-3.5 ${
          isVerified ? 'text-emerald-600' : 'text-amber-500'
        }`}
        strokeWidth={1.5}
      />
      <span>{isVerified ? t('status.verified') : t('header.unverified')}</span>
    </span>
  );

  return (
    <ProfileLayout
      title={t('categories.seller_title')}
      subtitle={t('categories.seller_desc')}
      showBack
      actionButton={statusBadge}
    >
      <div className="space-y-4">
        {/* Merchant Snapshot Card */}
        <div className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 p-4 sm:p-5 flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-[10px] bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0 border border-emerald-200 dark:border-emerald-900/60">
              <Crown className="w-5 h-5" strokeWidth={1.5} />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100 truncate">
                {t('seller_info.merchant_title')}
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {t('seller_info.merchant_subtitle')}
              </p>
            </div>
          </div>

          <span className="text-xs font-mono font-bold text-[#104b98] dark:text-sky-400 bg-zinc-50 dark:bg-zinc-900 px-3 py-1.5 rounded-[8px] border border-zinc-200 dark:border-zinc-800 shrink-0 tabular-nums">
            {sellerCode}
          </span>
        </div>

        {/* Structured Read-only Seller Fields */}
        <div className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2.5 pb-2.5 border-b border-zinc-200/80 dark:border-zinc-800">
            <div className="w-8 h-8 rounded-[8px] bg-emerald-50 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" strokeWidth={1.5} />
            </div>
            <h3 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100">
              {t('categories.seller_title')}
            </h3>
          </div>

          <div>
            <InformationRow
              icon={<Crown className="w-4 h-4" strokeWidth={1.5} />}
              label={t('seller_info.code_label')}
              value={
                <span className="font-mono font-bold text-zinc-900 dark:text-zinc-100 text-xs sm:text-sm tabular-nums">
                  {sellerCode}
                </span>
              }
              copyable
              copyValue={sellerCode}
              readOnly
            />

            <InformationRow
              icon={<CheckCircle2 className="w-4 h-4" strokeWidth={1.5} />}
              label={t('seller_info.status_label')}
              value={
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-zinc-900 dark:text-zinc-100">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      isActive ? 'bg-emerald-500' : 'bg-zinc-400'
                    }`}
                  />
                  <span>
                    {isActive ? t('status.active') : t('header.inactive_status')}
                  </span>
                </span>
              }
              readOnly
            />

            <InformationRow
              icon={<ShieldCheck className="w-4 h-4" strokeWidth={1.5} />}
              label={t('seller_info.verification_label')}
              value={
                <span className="inline-flex items-center gap-1 text-xs font-bold text-zinc-900 dark:text-zinc-100">
                  <CheckCircle2
                    className={`w-3.5 h-3.5 ${
                      isVerified ? 'text-emerald-600' : 'text-amber-500'
                    }`}
                    strokeWidth={1.5}
                  />
                  <span>
                    {isVerified ? t('status.verified') : t('header.unverified')}
                  </span>
                </span>
              }
              readOnly
            />

            <InformationRow
              icon={<Award className="w-4 h-4" strokeWidth={1.5} />}
              label={t('seller_info.tier_label')}
              value={t('status.standard_seller')}
              readOnly
            />

            <InformationRow
              icon={<Calendar className="w-4 h-4" strokeWidth={1.5} />}
              label={t('seller_info.created_label')}
              value={memberSinceDisplay}
              readOnly
              isLast
            />
          </div>
        </div>

        {/* Security & System Notice */}
        <div className="p-3.5 sm:p-4 bg-zinc-50 dark:bg-zinc-900/70 rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-start gap-3">
          <div className="w-8 h-8 rounded-[8px] bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
            <Lightbulb className="w-4 h-4" strokeWidth={1.5} />
          </div>
          <div className="space-y-0.5 text-xs">
            <h4 className="font-bold text-zinc-900 dark:text-zinc-100">
              {t('seller_info.system_note_title')}
            </h4>
            <p className="text-zinc-600 dark:text-zinc-300 leading-relaxed">
              {t('seller_info.system_note_desc')}
            </p>
          </div>
        </div>
      </div>
    </ProfileLayout>
  );
}
