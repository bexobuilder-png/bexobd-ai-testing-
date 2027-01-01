import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  User,
  Store,
  MapPin,
  ShieldCheck,
  Lock,
  Bell,
  Headphones,
  LogOut,
  ChevronRight,
  Moon,
  Sun,
  AlertCircle,
  CheckCircle2,
  Download,
  Smartphone,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import DashboardLayout from '../../../components/dashboard/DashboardLayout';
import { SellerIdentityCard } from '../components/SellerIdentityCard';
import { ProfileNavCard } from '../components/ProfileNavCard';
import { ProfileOverviewSkeleton } from '../components/ProfileSkeleton';
import { useProfileManagement } from '../hooks/useProfileManagement';
import { useAuth } from '../../../contexts/AuthContext';
import { useTheme } from '../../../contexts/ThemeContext';
import ThemeToggle from '../../../components/ThemeToggle';
import { calculateProfileCompletion } from '../utils/profileFormatters';
import { usePWAInstall } from '../../../hooks/usePWAInstall';
import { GlassButton } from '@/components/liquid-glass';

export function ProfileOverview() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { profile, isLoading, isError, refetch, uploadAvatar, invalidateAndSync } =
    useProfileManagement();
  const { signOut } = useAuth();
  const { theme } = useTheme();
  const { isInstallable, isInstalled, install } = usePWAInstall();
  const [successToast, setSuccessToast] = useState('');

  const handleLogout = async () => {
    await signOut();
    navigate('/login', { replace: true });
  };

  const handleAvatarUpload = async (file: File) => {
    const res = await uploadAvatar(file);
    if (res.url) {
      await invalidateAndSync({ avatar_url: res.url });
      setSuccessToast(t('feedback.photo_success'));
      setTimeout(() => setSuccessToast(''), 3000);
    }
    return res;
  };

  if (isLoading) {
    return (
      <DashboardLayout>
        <div className="w-full max-w-3xl mx-auto px-0.5 sm:px-2 pt-0.5 pb-6">
          <ProfileOverviewSkeleton />
        </div>
      </DashboardLayout>
    );
  }

  if (isError || !profile) {
    return (
      <DashboardLayout>
        <div className="w-full max-w-md mx-auto p-6 mt-10 bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 text-center space-y-3">
          <AlertCircle className="w-8 h-8 text-rose-600 dark:text-rose-400 mx-auto" strokeWidth={1.5} />
          <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100">
            {t('feedback.error_generic')}
          </h2>
          <GlassButton
            onClick={() => refetch()}
            className="px-4 py-2 bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs font-semibold rounded-[10px] cursor-pointer active:scale-95 transition-colors"
           material="tinted" tint={0.5}>
            {t('actions.retry')}
          </GlassButton>
        </div>
      </DashboardLayout>
    );
  }

  const completion = calculateProfileCompletion(profile, i18n.language);

  return (
    <DashboardLayout>
      <div className="-mx-2 min-[360px]:-mx-3 -mt-2.5 sm:mx-0 sm:mt-0 w-auto sm:w-full max-w-3xl sm:mx-auto pb-8 font-sans">
        <div className="bg-[#fafaf9] dark:bg-[#09090b] sm:rounded-xl px-3 pt-3 pb-6 sm:p-5 space-y-3.5 sm:space-y-4 text-zinc-900 dark:text-zinc-100">
          {/* Success Feedback Notification */}
          {successToast && (
            <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs sm:text-sm text-emerald-700 dark:text-emerald-300 flex items-center gap-2 font-semibold">
              <CheckCircle2 className="w-4 h-4 shrink-0" strokeWidth={1.5} />
              <span>{successToast}</span>
            </div>
          )}

          {/* Section A: Seller Identity Card */}
          <section aria-label="Seller Identity">
            <SellerIdentityCard
              profile={profile}
              onAvatarUpload={handleAvatarUpload}
            />
          </section>

          {/* Profile Completion Bar */}
          {completion.percentage < 100 && (
            <div className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 p-3.5 flex items-center justify-between gap-3">
              <div className="space-y-0.5 min-w-0">
                <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100 block tabular-nums">
                  {t('completion.title')}: {completion.percentage}%{' '}
                  {t('completion.completed')}
                </span>
                <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block truncate">
                  {t('completion.missing')}:{' '}
                  {completion.missingFields.slice(0, 2).join(', ')}
                </span>
              </div>

              <Link
                to="/dashboard/settings/profile/personal/edit"
                className="px-3.5 py-2 bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs font-semibold rounded-[10px] shrink-0 transition-colors active:scale-95"
              >
                {t('completion.action')}
              </Link>
            </div>
          )}

          {/* Optional In-App PWA Install Banner */}
          {isInstallable && !isInstalled && (
            <div className="p-3.5 sm:p-4 bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-[8px] bg-sky-50 dark:bg-sky-950/50 text-[#104b98] dark:text-sky-400 flex items-center justify-center shrink-0">
                  <Smartphone className="w-5 h-5" strokeWidth={1.5} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    {t('nav.install_app', 'অ্যাপ ইনস্টল করুন')}
                  </h3>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 line-clamp-1">
                    {t(
                      'nav.pwa_desc',
                      'হোম স্ক্রিনে সরাসরি অ্যান্ড্রয়েড অ্যাপের মতো ব্যবহার করতে ইনস্টল করুন'
                    )}
                  </p>
                </div>
              </div>
              <GlassButton
                type="button"
                onClick={install}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#104b98] hover:bg-[#0d3d7d] text-white text-xs font-semibold rounded-[10px] shrink-0 active:scale-95 transition-colors cursor-pointer"
               material="tinted" tint={0.5}>
                <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>{t('nav.install_app', 'ইনস্টল')}</span>
              </GlassButton>
            </div>
          )}

          {/* Section B: 6 Account Settings Rows */}
          <section aria-label="Account Settings Navigation" className="space-y-2">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-2 px-1">
              <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-700 dark:text-zinc-300 whitespace-nowrap">
                {t('categories.title')}
              </h2>
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-snug">
                {t('categories.subtitle')}
              </span>
            </div>

            <div className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 divide-y divide-zinc-200 dark:divide-zinc-800 overflow-hidden">
              {/* 1. Personal Information */}
              <ProfileNavCard
                to="/dashboard/settings/profile/personal"
                icon={<User className="w-5 h-5" strokeWidth={1.5} />}
                iconBgClass="rounded-[8px] bg-sky-50 text-[#104b98] dark:bg-sky-950/60 dark:text-sky-400"
                title={t('categories.personal_title')}
                subtitle={t('categories.personal_desc')}
                statusText={
                  profile.personal_name
                    ? t('status.complete')
                    : t('status.incomplete')
                }
                isFirst
              />

              {/* 2. Business Information */}
              <ProfileNavCard
                to="/dashboard/settings/profile/business"
                icon={<Store className="w-5 h-5" strokeWidth={1.5} />}
                iconBgClass="rounded-[8px] bg-orange-50 text-[#c2410c] dark:bg-orange-950/60 dark:text-orange-400"
                title={t('categories.business_title')}
                subtitle={t('categories.business_desc')}
                statusText={
                  profile.business_name
                    ? t('status.saved')
                    : t('status.not_set')
                }
              />

              {/* 3. Address Information */}
              <ProfileNavCard
                to="/dashboard/settings/profile/address"
                icon={<MapPin className="w-5 h-5" strokeWidth={1.5} />}
                iconBgClass="rounded-[8px] bg-sky-50 text-[#104b98] dark:bg-sky-950/60 dark:text-sky-400"
                title={t('categories.address_title')}
                subtitle={t('categories.address_desc')}
                statusText={
                  profile.district ? t('status.saved') : t('status.not_set')
                }
              />

              {/* 4. Seller Account Information */}
              <ProfileNavCard
                to="/dashboard/settings/profile/seller"
                icon={<ShieldCheck className="w-5 h-5" strokeWidth={1.5} />}
                iconBgClass="rounded-[8px] bg-emerald-50 text-[#059669] dark:bg-emerald-950/60 dark:text-emerald-400"
                title={t('categories.seller_title')}
                subtitle={t('categories.seller_desc')}
                statusText={
                  profile.verification_status === 'verified'
                    ? t('status.verified')
                    : t('header.unverified')
                }
              />

              {/* 5. Security & Account Settings */}
              <ProfileNavCard
                to="/dashboard/settings/profile/security"
                icon={<Lock className="w-5 h-5" strokeWidth={1.5} />}
                iconBgClass="rounded-[8px] bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                title={t('categories.security_title')}
                subtitle={t('categories.security_desc')}
                statusText={t('status.active')}
              />

              {/* 6. Notification Preferences */}
              <ProfileNavCard
                to="/dashboard/settings/profile/notifications"
                icon={<Bell className="w-5 h-5" strokeWidth={1.5} />}
                iconBgClass="rounded-[8px] bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400"
                title={t('categories.notifications_title')}
                subtitle={t('categories.notifications_desc')}
                statusText={t('status.saved')}
                isLast
              />
            </div>
          </section>

          {/* Section C: System Actions (Support, Theme, Logout) */}
          <section aria-label="System Actions" className="space-y-3">
            <div className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 divide-y divide-zinc-200 dark:divide-zinc-800 overflow-hidden">
              {/* 1. Help & Support */}
              <Link
                to="/dashboard/support/tickets"
                className="flex items-center justify-between px-3.5 sm:px-4 py-3.5 min-h-[56px] hover:bg-zinc-50 dark:hover:bg-zinc-900/70 transition-colors group cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-[8px] bg-sky-50 text-[#104b98] dark:bg-sky-950/60 dark:text-sky-400 flex items-center justify-center shrink-0">
                    <Headphones className="w-5 h-5" strokeWidth={1.5} />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 group-hover:text-[#104b98] dark:group-hover:text-sky-400 transition-colors">
                      {t('nav.support')}
                    </h3>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-zinc-400 group-hover:text-[#104b98] dark:group-hover:text-sky-400 group-hover:translate-x-0.5 transition-transform" strokeWidth={1.5} />
              </Link>

              {/* 2. Display Mode */}
              <div className="w-full flex items-center justify-between gap-3 px-3.5 sm:px-4 py-3.5 min-h-[56px]">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-[8px] bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 flex items-center justify-center shrink-0">
                    {theme === 'dark' ? (
                      <Sun className="w-5 h-5" strokeWidth={1.5} />
                    ) : (
                      <Moon className="w-5 h-5" strokeWidth={1.5} />
                    )}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                      ডিসপ্লে মোড
                    </h3>
                    <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                      {theme === 'dark' ? 'Dark Mode' : 'Light Mode'}
                    </p>
                  </div>
                </div>
                <ThemeToggle variant="switch" />
              </div>
            </div>

            {/* 3. Distinct Logout Button */}
            <GlassButton
              type="button"
              onClick={handleLogout}
              className="w-full flex items-center justify-center gap-2 p-3.5 min-h-[50px] rounded-[10px] bg-white dark:bg-[#111113] hover:bg-rose-50 dark:hover:bg-rose-950/20 border border-zinc-200 dark:border-zinc-800 text-rose-600 dark:text-rose-400 text-xs sm:text-sm font-semibold transition-colors cursor-pointer active:scale-98"
             material="tinted" tint={0.5}>
              <LogOut className="w-4 h-4" strokeWidth={1.5} />
              <span>{t('nav.logout')}</span>
            </GlassButton>
          </section>
        </div>
      </div>
    </DashboardLayout>
  );
}
