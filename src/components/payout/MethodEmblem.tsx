import { useState } from 'react';
import { Building2, CreditCard, Globe, Landmark, Wallet } from 'lucide-react';
import { getCategoryMediaUrl } from '../../lib/imageOptimizer';

interface MethodEmblemProps {
  method: string;
  iconKey?: string;
  logoUrl?: string;
  brandColor?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
}

export default function MethodEmblem({
  method,
  iconKey,
  logoUrl,
  brandColor,
  size = 'md'
}: MethodEmblemProps) {
  const [imgError, setImgError] = useState(false);
  const key = (iconKey || method || '').trim().toLowerCase();

  const boxCls =
    size === 'xs'
      ? 'w-7 h-7'
      : size === 'sm'
      ? 'w-9 h-9'
      : size === 'lg'
      ? 'w-12 h-12'
      : size === 'xl'
      ? 'w-14 h-14'
      : 'w-10 h-10';

  const svgCls =
    size === 'xs'
      ? 'w-5 h-5'
      : size === 'sm'
      ? 'w-6 h-6'
      : size === 'lg'
      ? 'w-10 h-10'
      : size === 'xl'
      ? 'w-12 h-12'
      : 'w-8 h-8';

  const safeLogoUrl = logoUrl ? getCategoryMediaUrl(logoUrl, 128) : '';

  if (safeLogoUrl && !imgError) {
    return (
      <div className={`${boxCls} rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-1 flex items-center justify-center shrink-0 overflow-hidden`}>
        <img
          src={safeLogoUrl}
          alt={method}
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="w-full h-full object-contain"
        />
      </div>
    );
  }

  if (key === 'bkash' || key.includes('বিকাশ')) {
    return (
      <div className={`${boxCls} rounded-xl bg-[#fdf2f7] dark:bg-pink-950/40 border border-pink-100 dark:border-pink-900/40 flex items-center justify-center shrink-0`}>
        <svg viewBox="0 0 36 36" className={svgCls} fill="none" aria-hidden="true">
          <path d="M5 9L17 15.5L12.5 25L5 9Z" fill="#E2136E" />
          <path d="M17 15.5L30.5 11L23 23L17 15.5Z" fill="#B80D58" />
          <path d="M12.5 25L23 23L18.5 30L12.5 25Z" fill="#F04E98" />
        </svg>
      </div>
    );
  }

  if (key === 'nagad' || key.includes('নগদ')) {
    return (
      <div className={`${boxCls} rounded-xl bg-[#ea1d25] flex items-center justify-center shrink-0`}>
        <svg viewBox="0 0 32 32" className={size === 'xl' ? 'w-8 h-8' : size === 'lg' ? 'w-7 h-7' : 'w-5 h-5'} fill="none" aria-hidden="true">
          <path
            d="M17.5 6C13.2 9 11 13 11 17.4C11 21.8 13.8 25.5 17.5 25.5C21 25.5 23.2 22.8 23.2 19.2C23.2 15.5 20.5 13.8 17.5 15.6C17.5 12.2 18.5 9.2 20.5 6.8C19.6 6.3 18.6 6 17.5 6Z"
            fill="#FFFFFF"
          />
        </svg>
      </div>
    );
  }

  if (key === 'rocket' || key.includes('রকেট')) {
    return (
      <div className={`${boxCls} rounded-xl bg-[#8C3494] text-white flex items-center justify-center shrink-0 shadow-2xs`}>
        <svg viewBox="0 0 32 32" className={size === 'xl' ? 'w-8 h-8' : size === 'lg' ? 'w-7 h-7' : 'w-5 h-5'} fill="none" aria-hidden="true">
          <path
            d="M23.5 7.5C18.5 8 14 11.5 11.8 16.2L9 15.5L7 18.5L11.2 20.3L12.2 21.3L14 25.5L17 23.5L16.3 20.7C21 18.5 24.5 14 25 9L23.5 7.5Z"
            fill="#FFFFFF"
          />
          <circle cx="19" cy="13.5" r="2" fill="#8C3494" />
        </svg>
      </div>
    );
  }

  if (key === 'mcash' || key.includes('এমক্যাশ')) {
    return (
      <div className={`${boxCls} rounded-xl bg-[#D91B24] text-white font-bold flex items-center justify-center shrink-0 ${size === 'xl' ? 'text-2xl' : size === 'lg' ? 'text-xl' : 'text-base'}`}>
        M
      </div>
    );
  }

  if (key === 'cellfin' || key.includes('সেলফিন')) {
    return (
      <div className={`${boxCls} rounded-xl bg-[#e6f7f5] dark:bg-emerald-950/50 border border-emerald-100 dark:border-emerald-900/40 flex items-center justify-center shrink-0`}>
        <svg viewBox="0 0 36 36" className={svgCls} fill="none" aria-hidden="true">
          <path d="M8 22C11 13 21 10 28 13C24 14.5 19 18 16 24C13.5 23.5 10.5 23 8 22Z" fill="#00897B" />
          <path d="M12 26C16 19 23 16.5 29 18C25 20.5 20.5 23.5 17 28L12 26Z" fill="#0277BD" />
        </svg>
      </div>
    );
  }

  if (key === 'upay' || key.includes('উপায়')) {
    return (
      <div className={`${boxCls} rounded-xl bg-[#ffd200] flex items-center justify-center shrink-0 shadow-2xs`}>
        <svg viewBox="0 0 32 32" className={size === 'xl' ? 'w-8 h-8' : size === 'lg' ? 'w-7 h-7' : 'w-5 h-5'} fill="none" aria-hidden="true">
          <path
            d="M10 9V17.5C10 20.8 12.6 23 16 23C19.4 23 22 20.8 22 17.5V9"
            stroke="#0066B3"
            strokeWidth="3.6"
            strokeLinecap="round"
          />
          <circle cx="22" cy="8.5" r="2" fill="#E51B23" />
        </svg>
      </div>
    );
  }

  if (key === 'bank' || key.includes('ব্যাংক')) {
    return (
      <div className={`${boxCls} rounded-xl bg-[#eef5ff] dark:bg-blue-950/60 border border-blue-100 dark:border-blue-900/40 flex items-center justify-center shrink-0`}>
        <Building2 strokeWidth={1.5} className={`${size === 'xs' ? 'w-4 h-4' : size === 'lg' || size === 'xl' ? 'w-7 h-7' : 'w-5 h-5'} text-[#0A58CA] dark:text-blue-400`} />
      </div>
    );
  }

  if (key === 'globe' || key === 'international' || key.includes('payoneer') || key.includes('paypal') || key.includes('binance')) {
    return (
      <div
        className={`${boxCls} rounded-xl text-white flex items-center justify-center shrink-0`}
        style={{ backgroundColor: brandColor || '#0052cc' }}
      >
        <Globe strokeWidth={1.5} className={size === 'xs' ? 'w-4 h-4' : size === 'lg' || size === 'xl' ? 'w-7 h-7' : 'w-5 h-5'} />
      </div>
    );
  }

  if (key === 'wallet') {
    return (
      <div
        className={`${boxCls} rounded-xl text-white flex items-center justify-center shrink-0`}
        style={{ backgroundColor: brandColor || '#059669' }}
      >
        <Wallet strokeWidth={1.5} className={size === 'xs' ? 'w-4 h-4' : size === 'lg' || size === 'xl' ? 'w-7 h-7' : 'w-5 h-5'} />
      </div>
    );
  }

  if (key === 'card') {
    return (
      <div
        className={`${boxCls} rounded-xl text-white flex items-center justify-center shrink-0`}
        style={{ backgroundColor: brandColor || '#0A58CA' }}
      >
        <CreditCard strokeWidth={1.5} className={size === 'xs' ? 'w-4 h-4' : size === 'lg' || size === 'xl' ? 'w-7 h-7' : 'w-5 h-5'} />
      </div>
    );
  }

  return (
    <div
      className={`${boxCls} rounded-xl text-white flex items-center justify-center shrink-0`}
      style={{ backgroundColor: brandColor || '#0052cc' }}
    >
      <Landmark strokeWidth={1.5} className={size === 'xs' ? 'w-4 h-4' : size === 'lg' || size === 'xl' ? 'w-7 h-7' : 'w-5 h-5'} />
    </div>
  );
}
