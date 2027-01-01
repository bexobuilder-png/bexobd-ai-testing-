import React, { useRef, useState } from 'react';
import { BadgeCheck, Camera, Crown, Pencil } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { SellerProfileData } from '../types';
import { changeLanguage } from '../../../lib/i18n';
import { supabase } from '../../../lib/supabase';
import { GlassButton } from '@/components/liquid-glass';

interface SellerIdentityCardProps {
  profile: SellerProfileData;
  onAvatarUpload?: (file: File) => Promise<{ url: string; error?: string }>;
}

export function SellerIdentityCard({
  profile,
  onAvatarUpload,
}: SellerIdentityCardProps) {
  const { t, i18n } = useTranslation();
  const currentLang = i18n.language?.startsWith('bn') ? 'bn' : 'en';
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !onAvatarUpload) return;

    setUploadError('');
    setIsUploading(true);

    try {
      const res = await onAvatarUpload(file);
      if (res.error) {
        setUploadError(res.error);
      }
    } catch {
      setUploadError(t('feedback.error_generic'));
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleLanguageSwitch = async (lang: 'bn' | 'en') => {
    changeLanguage(lang);
    try {
      await supabase.auth.updateUser({
        data: { preferred_language: lang },
      });
    } catch {}
  };

  const sellerCode =
    profile.seller_code?.trim() ||
    (profile.id
      ? `BEXO-${profile.id.replace(/-/g, '').slice(0, 6).toUpperCase()}`
      : '');
  const displayName =
    profile.personal_name?.trim() ||
    profile.email?.split('@')[0] ||
    t('header.seller_account');
  const secondaryLabel =
    profile.business_name?.trim() ||
    (profile.account_type === 'premium_seller'
      ? t('header.seller_account')
      : t('status.standard_seller'));
  const isVerified = profile.verification_status === 'verified';
  const isActive = profile.account_status === 'active';

  return (
    <div className="relative overflow-hidden rounded-xl bg-[#104b98] text-white border border-[#0d3d7d] px-3.5 py-4 sm:px-6 sm:py-5">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={handleAvatarChange}
        className="hidden"
        id="seller-card-avatar-input"
        aria-label={t('header.change_photo')}
      />

      <div className="flex items-center gap-3 sm:gap-5">
        {/* Left Circular Avatar with Crisp Border & Camera Trigger */}
        <div className="relative shrink-0">
          <div className="w-[74px] h-[74px] min-[380px]:w-[82px] min-[380px]:h-[82px] sm:w-24 sm:h-24 rounded-full border-2 border-white/85 overflow-hidden bg-white dark:bg-zinc-900 flex items-center justify-center relative">
            {profile.avatar_url ? (
              <img
                src={profile.avatar_url}
                alt={displayName}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full bg-zinc-100 text-[#104b98] flex items-center justify-center font-bold text-xl sm:text-2xl uppercase">
                {displayName.slice(0, 2)}
              </div>
            )}

            {isUploading && (
              <div className="absolute inset-0 bg-zinc-950/60 flex items-center justify-center rounded-full">
                <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              </div>
            )}
          </div>

          <GlassButton
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isUploading}
            aria-label={t('header.change_photo')}
            title={t('header.change_photo')}
            className="absolute right-0 bottom-0 w-7 h-7 sm:w-8 sm:h-8 rounded-[8px] bg-[#0a3673] hover:bg-[#082b5c] text-white flex items-center justify-center border border-white/80 cursor-pointer transition-transform active:scale-90"
           size="sm" material="tinted" tint={0.5}>
            <Camera className="w-3.5 h-3.5 sm:w-4 sm:h-4" strokeWidth={1.5} />
          </GlassButton>
        </div>

        {/* Right Identity Info */}
        <div className="min-w-0 flex-1 space-y-1.5">
          {/* Row 1: Display Name + Verified Check + Inline Active Status Badge */}
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <h1 className="text-[17px] min-[380px]:text-[19px] sm:text-2xl font-bold tracking-tight text-white truncate">
                {displayName}
              </h1>
              {isVerified && (
                <BadgeCheck
                  className="w-4 h-4 sm:w-5 sm:h-5 text-sky-300 shrink-0"
                  strokeWidth={1.75}
                  aria-label={t('header.verified')}
                />
              )}
            </div>

            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 sm:py-1 rounded-md bg-white text-zinc-900 text-[11px] sm:text-xs font-semibold shrink-0">
              <span
                className={`w-2 h-2 rounded-full ${
                  isActive ? 'bg-emerald-500' : 'bg-zinc-400'
                }`}
              />
              <span>
                {isActive
                  ? t('header.active_status')
                  : t('header.inactive_status')}
              </span>
            </span>
          </div>

          {/* Row 2: Shop / Business Role */}
          <div className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-amber-200 min-w-0">
            <Crown className="w-4 h-4 text-amber-300 shrink-0" strokeWidth={1.5} />
            <span className="truncate">{secondaryLabel}</span>
          </div>

          {/* Row 3: Seller ID Chip + Quick Actions */}
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 pt-0.5">
            {sellerCode && (
              <span className="inline-flex items-center px-2.5 sm:px-3 py-1 rounded-[8px] bg-white/10 border border-white/20 font-mono text-[11px] sm:text-xs font-semibold text-white tabular-nums">
                {t('header.seller_id')}: {sellerCode}
              </span>
            )}

            <Link
              to="/dashboard/settings/profile/personal/edit"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] bg-white/10 hover:bg-white/15 border border-white/20 text-[11px] font-semibold text-white transition-colors"
            >
              <Pencil className="w-3 h-3" strokeWidth={1.5} />
              <span>{t('header.edit_profile')}</span>
            </Link>

            <div className="inline-flex items-center rounded-[8px] bg-white/10 border border-white/20 p-0.5">
              <GlassButton
                type="button"
                onClick={() => handleLanguageSwitch('bn')}
                className={`px-2 py-0.5 text-[10px] font-bold rounded-[6px] transition-colors cursor-pointer ${
                  currentLang === 'bn'
                    ? 'bg-white text-zinc-900'
                    : 'text-white/90 hover:text-white'
                }`}
               material="tinted" tint={0.5}>
                বাংলা
              </GlassButton>
              <GlassButton
                type="button"
                onClick={() => handleLanguageSwitch('en')}
                className={`px-2 py-0.5 text-[10px] font-bold rounded-[6px] transition-colors cursor-pointer ${
                  currentLang === 'en'
                    ? 'bg-white text-zinc-900'
                    : 'text-white/90 hover:text-white'
                }`}
               material="tinted" tint={0.5}>
                EN
              </GlassButton>
            </div>
          </div>
        </div>
      </div>

      {uploadError && (
        <div className="mt-3 text-xs text-rose-100 bg-rose-600/40 p-2.5 rounded-[8px] border border-rose-300/40 w-full">
          {uploadError}
        </div>
      )}
    </div>
  );
}
