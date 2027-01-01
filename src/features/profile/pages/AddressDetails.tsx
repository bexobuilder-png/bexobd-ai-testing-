import React from 'react';
import { Link } from 'react-router-dom';
import { MapPin, Building, Home, Pencil, Lightbulb, Compass } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ProfileLayout } from '../components/ProfileLayout';
import { InformationRow } from '../components/InformationRow';
import { ProfileDetailSkeleton } from '../components/ProfileSkeleton';
import { useProfileManagement } from '../hooks/useProfileManagement';
import {
  findDistrictByName,
  getThanasForDistrict,
} from '../../../data/bangladeshGeoData';
import { GlassButton } from '@/components/liquid-glass';

export function AddressDetails() {
  const { t, i18n } = useTranslation();
  const currentLang = i18n.language?.startsWith('bn') ? 'bn' : 'en';
  const { profile, isLoading, isError, refetch } = useProfileManagement();

  if (isLoading) {
    return (
      <ProfileLayout
        title={t('categories.address_title')}
        subtitle={t('categories.address_desc')}
        showBack
      >
        <ProfileDetailSkeleton />
      </ProfileLayout>
    );
  }

  if (isError || !profile) {
    return (
      <ProfileLayout title={t('categories.address_title')} showBack>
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

  // Localized district & division display (supports English, Bengali, and aliases)
  const districtObj = findDistrictByName(profile.district || '');
  const displayDivision = districtObj
    ? currentLang === 'bn'
      ? `${districtObj.divisionBn} বিভাগ`
      : `${districtObj.division} Division`
    : '';
  const displayDistrict = districtObj
    ? currentLang === 'bn'
      ? `${districtObj.nameBn} (${districtObj.name})`
      : `${districtObj.name} (${districtObj.nameBn})`
    : profile.district || '';

  // Localized thana display (no fake fallback)
  let displayThana = profile.thana || '';
  if (districtObj && profile.thana) {
    const thanas = getThanasForDistrict(districtObj.name);
    const thanaObj = thanas.find(
      (th) =>
        th.name.toLowerCase() === profile.thana?.toLowerCase() ||
        th.nameBn === profile.thana ||
        th.aliases?.some((a) => a.toLowerCase() === profile.thana?.toLowerCase())
    );
    if (thanaObj) {
      displayThana =
        currentLang === 'bn'
          ? `${thanaObj.nameBn} (${thanaObj.name})`
          : `${thanaObj.name} (${thanaObj.nameBn})`;
    }
  }

  const snapshotHeadline =
    displayDistrict && displayThana
      ? `${displayDistrict}, ${displayThana}`
      : displayDistrict || displayThana || t('status.not_set');

  const editButton = (
    <Link
      to="/dashboard/settings/profile/address/edit"
      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-white hover:bg-zinc-100 text-zinc-900 rounded-[8px] text-xs font-semibold transition-colors"
    >
      <Pencil className="w-3.5 h-3.5 text-[#c2410c]" strokeWidth={1.5} />
      <span>{t('actions.edit')}</span>
    </Link>
  );

  return (
    <ProfileLayout
      title={t('categories.address_title')}
      subtitle={t('categories.address_desc')}
      showBack
      actionButton={editButton}
    >
      <div className="space-y-4">
        {/* Location Snapshot Card */}
        <div className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 p-4 sm:p-5 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-[10px] bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-400 flex items-center justify-center shrink-0 border border-sky-200 dark:border-sky-900/60">
              <MapPin className="w-5 h-5" strokeWidth={1.5} />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100 truncate">
                {snapshotHeadline}
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                {profile.address ||
                  (currentLang === 'bn'
                    ? 'নিবন্ধিত ডেলিভারি ও পিকআপ ঠিকানা'
                    : 'Registered delivery & pickup hub')}
              </p>
            </div>
          </div>

          <span className="text-xs font-semibold text-[#104b98] dark:text-sky-400 bg-zinc-50 dark:bg-zinc-900 px-3 py-1 rounded-md border border-zinc-200 dark:border-zinc-800 shrink-0">
            {profile.district ? t('status.saved') : t('status.not_set')}
          </span>
        </div>

        {/* Structured Address Card */}
        <div className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2.5 pb-2.5 border-b border-zinc-200/80 dark:border-zinc-800">
            <div className="w-8 h-8 rounded-[8px] bg-sky-50 text-sky-700 dark:bg-sky-950/70 dark:text-sky-400 flex items-center justify-center shrink-0">
              <Home className="w-4 h-4" strokeWidth={1.5} />
            </div>
            <h3 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100">
              {t('categories.address_title')}
            </h3>
          </div>

          <div>
            {displayDivision && (
              <InformationRow
                icon={<Compass className="w-4 h-4" strokeWidth={1.5} />}
                label={currentLang === 'bn' ? 'বিভাগ (Division)' : 'Division'}
                value={displayDivision}
              />
            )}

            <InformationRow
              icon={<MapPin className="w-4 h-4" strokeWidth={1.5} />}
              label={currentLang === 'bn' ? 'জেলা / সিটি' : t('fields.district')}
              value={displayDistrict}
            />

            <InformationRow
              icon={<Building className="w-4 h-4" strokeWidth={1.5} />}
              label={t('fields.thana')}
              value={displayThana}
            />

            <InformationRow
              icon={<Building className="w-4 h-4" strokeWidth={1.5} />}
              label={t('fields.area')}
              value={profile.union_area}
            />

            <InformationRow
              icon={<Home className="w-4 h-4" strokeWidth={1.5} />}
              label={t('fields.address')}
              value={
                profile.address ? (
                  <p className="font-medium text-zinc-800 dark:text-zinc-200 whitespace-pre-line leading-relaxed">
                    {profile.address}
                  </p>
                ) : null
              }
              copyable={Boolean(profile.address)}
              copyValue={profile.address}
              isLast
            />
          </div>
        </div>

        {/* Action Shortcut Callout */}
        <div className="p-3.5 sm:p-4 bg-zinc-50 dark:bg-zinc-900/70 rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-8 h-8 rounded-[8px] bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Lightbulb className="w-4 h-4" strokeWidth={1.5} />
            </div>
            <span className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
              {currentLang === 'bn'
                ? 'পিকআপ বা রিটার্ন ঠিকানা পরিবর্তন করার প্রয়োজন আছে?'
                : 'Need to update your delivery or return pickup location?'}
            </span>
          </div>
          <Link
            to="/dashboard/settings/profile/address/edit"
            className="text-xs font-semibold text-[#c2410c] dark:text-orange-400 hover:underline shrink-0"
          >
            {t('actions.edit')} &rarr;
          </Link>
        </div>
      </div>
    </ProfileLayout>
  );
}
