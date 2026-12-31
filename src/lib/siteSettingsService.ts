import { supabase } from './supabase';
import { dedupeInFlight, queryClient, QUERY_KEYS } from './queryClient';
import {
  getBatchedVideoSettingsMap,
  upsertVideoSettingInBatchCache,
} from './videoSettingsBatchService';

import { toBengaliNumber } from '../data/categoryCatalog';

export interface VerifiedResellerReview {
  name: string;
  shop_name?: string;
  date: string;
  text: string;
}

export interface VerifiedPayoutProof {
  title: string;
  method?: string;
  date?: string;
  image_url: string;
}

export interface SiteSocialSettings {
  facebook_url: string;
  youtube_url: string;
  telegram_group_url: string;
  call_center_phone: string;
  call_center_phone_secondary: string;
  call_center_email: string;
  call_center_whatsapp: string;
  call_center_hours: string;
  call_center_chat_url: string;
  office_address: string;
  office_map_url: string;
  founder_name: string;
  founder_role: string;
  founder_photo_url: string;
  founder_bio: string;
  trade_licence_number: string;
  dbid_number: string;
  verified_reviews: VerifiedResellerReview[];
  payout_proofs: VerifiedPayoutProof[];
  delivery_dhaka: number;
  delivery_sub_dhaka: number;
  delivery_outside: number;
  withdraw_min_amount_numeric: number;
  withdraw_fee_numeric: number;
  withdraw_min_amount: string;
  withdraw_fee_text: string;
  withdraw_payout_time: string;
  customize_print_enabled: boolean;
  freelance_marketplace_enabled: boolean;
  learning_videos_enabled: boolean;
  registration_enabled: boolean;
  registration_ip_limit_enabled: boolean;
  registration_max_otp_per_ip: number;
  registration_max_accounts_per_ip: number;
  registration_limit_window_hours: number;
  registration_support_whatsapp: string;
  registration_support_whatsapp_message: string;
  updated_at?: string;
}

export const DEFAULT_REGISTRATION_SUPPORT_WHATSAPP = '8801804462724';
export const DEFAULT_REGISTRATION_SUPPORT_MESSAGE =
  'আসসালামু আলাইকুম BexoBD টিম, আমি নতুন অ্যাকাউন্ট তৈরি (রেজিস্ট্রেশন) করতে গিয়ে সমস্যার সম্মুখীন হচ্ছি। দয়া করে আমাকে অ্যাকাউন্ট খুলতে সহায়তা করুন।';

export const DEFAULT_SITE_SETTINGS: SiteSocialSettings = {
  facebook_url: '',
  youtube_url: '',
  telegram_group_url: '',
  call_center_phone: '01804462724',
  call_center_phone_secondary: '',
  call_center_email: 'bexobd@gmail.com',
  call_center_whatsapp: '8801804462724',
  call_center_hours: 'সকাল ৯:০০ টা - রাত ১১:০০ টা (প্রতিদিন)',
  call_center_chat_url: '/dashboard/support/tickets',
  office_address: 'ঝিকরগাছা, যশোর',
  office_map_url: '',
  founder_name: '',
  founder_role: '',
  founder_photo_url: '',
  founder_bio: '',
  trade_licence_number: '',
  dbid_number: '',
  verified_reviews: [],
  payout_proofs: [],
  delivery_dhaka: 70,
  delivery_sub_dhaka: 100,
  delivery_outside: 130,
  withdraw_min_amount_numeric: 50,
  withdraw_fee_numeric: 5,
  withdraw_min_amount: '৳৫০',
  withdraw_fee_text: '৳৫ (Send Money / বিকাশ চার্জ)',
  withdraw_payout_time: '',
  customize_print_enabled: false,
  freelance_marketplace_enabled: false,
  learning_videos_enabled: false,
  registration_enabled: true,
  registration_ip_limit_enabled: false,
  registration_max_otp_per_ip: 3,
  registration_max_accounts_per_ip: 3,
  registration_limit_window_hours: 0,
  registration_support_whatsapp: DEFAULT_REGISTRATION_SUPPORT_WHATSAPP,
  registration_support_whatsapp_message: DEFAULT_REGISTRATION_SUPPORT_MESSAGE,
  updated_at: new Date().toISOString()
};

export function normalizeWhatsappDigits(raw?: string | null): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return DEFAULT_REGISTRATION_SUPPORT_WHATSAPP;
  if (digits.startsWith('01') && digits.length === 11) {
    return `88${digits}`;
  }
  return digits;
}

export function buildRegistrationWhatsappSupportUrl(params?: {
  whatsappNumber?: string | null;
  email?: string | null;
  limitExceeded?: boolean;
  limitReason?: string | null;
  customMessage?: string | null;
  flow?: 'register' | 'login' | 'reset';
  problemText?: string | null;
}): string {
  const waDigits = normalizeWhatsappDigits(params?.whatsappNumber || DEFAULT_REGISTRATION_SUPPORT_WHATSAPP);
  const cleanEmail = String(params?.email || '').trim();
  const cleanProblem = String(params?.problemText || '').trim();
  const baseMsg = String(params?.customMessage || '').trim() || DEFAULT_REGISTRATION_SUPPORT_MESSAGE;
  const isLogin = params?.flow === 'login';
  const isReset = params?.flow === 'reset';

  const lines: string[] = [];
  if (isReset) {
    lines.push('আসসালামু আলাইকুম BexoBD টিম,');
    lines.push('আমি আমার অ্যাকাউন্টের পাসওয়ার্ড রিসেট করতে গিয়ে সমস্যার সম্মুখীন হচ্ছি।');
    if (cleanProblem) {
      lines.push(`সমস্যার বিবরণ: ${cleanProblem}`);
    }
    if (cleanEmail) {
      lines.push(`ইমেইল ঠিকানা: ${cleanEmail}`);
    }
    lines.push('দয়া করে আমাকে সহায়তা করুন।');
  } else if (isLogin) {
    lines.push('আসসালামু আলাইকুম BexoBD টিম,');
    lines.push('আমি আমার অ্যাকাউন্টে লগইন করতে গিয়ে সমস্যার সম্মুখীন হচ্ছি।');
    if (cleanProblem) {
      lines.push(`সমস্যার বিবরণ: ${cleanProblem}`);
    }
    if (cleanEmail) {
      lines.push(`ইমেইল ঠিকানা: ${cleanEmail}`);
    }
    lines.push('দয়া করে আমাকে সহায়তা করুন।');
  } else if (params?.limitExceeded) {
    const reasonText =
      params.limitReason === 'registration_closed'
        ? 'বর্তমানে নতুন অ্যাকাউন্ট রেজিস্ট্রেশন বন্ধ/সীমিত দেখাচ্ছে।'
        : params.limitReason === 'account_limit'
        ? 'নতুন অ্যাকাউন্ট তৈরির সীমা পূর্ণ হয়ে গেছে।'
        : 'ইমেইল OTP পাঠানোর সীমা পূর্ণ হয়ে গেছে।';
    lines.push('আসসালামু আলাইকুম BexoBD টিম,');
    lines.push('আমি নতুন অ্যাকাউন্ট তৈরি (রেজিস্ট্রেশন) করতে গিয়ে সমস্যার সম্মুখীন হচ্ছি।');
    lines.push(`সমস্যার বিবরণ: ${reasonText}`);
    if (cleanEmail) {
      lines.push(`ইমেইল ঠিকানা: ${cleanEmail}`);
    }
    lines.push('দয়া করে আমাকে নতুন অ্যাকাউন্ট খুলতে সহায়তা করুন।');
  } else if (cleanProblem) {
    lines.push('আসসালামু আলাইকুম BexoBD টিম,');
    lines.push('আমি নতুন অ্যাকাউন্ট তৈরি (রেজিস্ট্রেশন) করতে গিয়ে সমস্যার সম্মুখীন হচ্ছি।');
    lines.push(`সমস্যার বিবরণ: ${cleanProblem}`);
    if (cleanEmail) {
      lines.push(`ইমেইল ঠিকানা: ${cleanEmail}`);
    }
    lines.push('দয়া করে আমাকে অ্যাকাউন্ট খুলতে সহায়তা করুন।');
  } else {
    lines.push(baseMsg);
    if (cleanEmail) {
      lines.push(`ইমেইল ঠিকানা: ${cleanEmail}`);
    }
  }

  return `https://wa.me/${waDigits}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export function getFormattedOfficeAddress(settings?: Partial<SiteSocialSettings> | null): string {
  return settings?.office_address?.trim() || 'ঝিকরগাছা, যশোর, বাংলাদেশ';
}

export function getSupportHours(settings?: Partial<SiteSocialSettings> | null): string {
  return settings?.call_center_hours?.trim() || DEFAULT_SITE_SETTINGS.call_center_hours;
}

export function getDeliveryChargesSummary(settings?: Partial<SiteSocialSettings> | null): {
  dhaka: number;
  subDhaka: number;
  outside: number;
  dhakaBn: string;
  subDhakaBn: string;
  outsideBn: string;
} {
  const dhaka =
    Number.isFinite(Number(settings?.delivery_dhaka)) && Number(settings?.delivery_dhaka) >= 0
      ? Number(settings?.delivery_dhaka)
      : DEFAULT_SITE_SETTINGS.delivery_dhaka;
  const subDhaka =
    Number.isFinite(Number(settings?.delivery_sub_dhaka)) && Number(settings?.delivery_sub_dhaka) >= 0
      ? Number(settings?.delivery_sub_dhaka)
      : DEFAULT_SITE_SETTINGS.delivery_sub_dhaka;
  const outside =
    Number.isFinite(Number(settings?.delivery_outside)) && Number(settings?.delivery_outside) >= 0
      ? Number(settings?.delivery_outside)
      : DEFAULT_SITE_SETTINGS.delivery_outside;

  return {
    dhaka,
    subDhaka,
    outside,
    dhakaBn: toBengaliNumber(dhaka),
    subDhakaBn: toBengaliNumber(subDhaka),
    outsideBn: toBengaliNumber(outside),
  };
}

export function getWithdrawalPolicySummary(settings?: Partial<SiteSocialSettings> | null): {
  minAmountNum: number;
  feeNum: number;
  minAmount: string;
  feeText: string;
  payoutTime: string;
} {
  const minAmountNum =
    Number.isFinite(Number(settings?.withdraw_min_amount_numeric)) &&
    Number(settings?.withdraw_min_amount_numeric) >= 0
      ? Number(settings?.withdraw_min_amount_numeric)
      : DEFAULT_SITE_SETTINGS.withdraw_min_amount_numeric;
  const feeNum =
    Number.isFinite(Number(settings?.withdraw_fee_numeric)) &&
    Number(settings?.withdraw_fee_numeric) >= 0
      ? Number(settings?.withdraw_fee_numeric)
      : DEFAULT_SITE_SETTINGS.withdraw_fee_numeric;

  return {
    minAmountNum,
    feeNum,
    minAmount: settings?.withdraw_min_amount?.trim() || `৳${toBengaliNumber(minAmountNum)}`,
    feeText:
      settings?.withdraw_fee_text?.trim() ||
      `৳${toBengaliNumber(feeNum)} (Send Money / বিকাশ চার্জ)`,
    payoutTime: settings?.withdraw_payout_time?.trim() || '',
  };
}

const SETTINGS_DB_ID = 'site_social_settings';
let sessionSettingsCache: SiteSocialSettings | null = null;

export function clearSiteSettingsSessionCache(): void {
  sessionSettingsCache = null;
}

function notifySettingsUpdate(updated?: SiteSocialSettings) {
  sessionSettingsCache = updated || null;
  if (updated) {
    queryClient.setQueryData(QUERY_KEYS.siteSocialSettings, updated);
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bexo_site_settings_updated'));
  }
  void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.siteSocialSettings });
}

const CACHE_KEY = 'bexo_site_social_settings_cache';

export function getCachedSiteSocialSettings(): SiteSocialSettings {
  if (sessionSettingsCache) {
    return sessionSettingsCache;
  }
  if (typeof window !== 'undefined') {
    try {
      const stored = localStorage.getItem(CACHE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored) as Partial<SiteSocialSettings>;
        if (parsed && typeof parsed === 'object') {
          const merged = { ...DEFAULT_SITE_SETTINGS, ...parsed };
          sessionSettingsCache = merged;
          return merged;
        }
      }
    } catch {}
  }
  return DEFAULT_SITE_SETTINGS;
}

/**
 * Fetch all social & call center settings using batched versioned `video_settings` cache.
 */
export async function getSiteSocialSettings(): Promise<SiteSocialSettings> {
  if (sessionSettingsCache) {
    return sessionSettingsCache;
  }

  let cached: Partial<SiteSocialSettings> = {};
  if (typeof window !== 'undefined') {
    try {
      const stored = localStorage.getItem(CACHE_KEY);
      if (stored) cached = JSON.parse(stored);
    } catch {}
  }

  return dedupeInFlight('site_social_settings', async () => {
    try {
      const batchMap = await getBatchedVideoSettingsMap();
      const data = batchMap[SETTINGS_DB_ID];
      const hpData = batchMap['homepage_about_video'];
      const tgData = batchMap['telegram_support'];
      const waData = batchMap['whatsapp_support'];

      let parsedSettings: Partial<SiteSocialSettings> = {};
      if (data && data.premium_group_url) {
        try {
          parsedSettings = JSON.parse(data.premium_group_url);
        } catch {
          // fallback
        }
      }

      const hasDbRow = Boolean(data && data.premium_group_url && Object.keys(parsedSettings).length > 0);
      const rawPhone = hasDbRow
        ? (parsedSettings.call_center_phone?.trim() || DEFAULT_SITE_SETTINGS.call_center_phone)
        : (cached.call_center_phone?.trim() || DEFAULT_SITE_SETTINGS.call_center_phone);
      const rawEmail = hasDbRow
        ? (parsedSettings.call_center_email?.trim() || DEFAULT_SITE_SETTINGS.call_center_email)
        : (cached.call_center_email?.trim() || DEFAULT_SITE_SETTINGS.call_center_email);
      const rawWhatsapp = hasDbRow
        ? (parsedSettings.call_center_whatsapp?.trim() || waData?.premium_group_url?.replace(/\D/g, '') || DEFAULT_SITE_SETTINGS.call_center_whatsapp)
        : (waData?.premium_group_url?.replace(/\D/g, '') || cached.call_center_whatsapp?.trim() || DEFAULT_SITE_SETTINGS.call_center_whatsapp);

      const parsePositiveInt = (val: unknown, fallback: number, min = 1, max = 50): number => {
        const n = Number(val);
        if (!Number.isFinite(n)) return fallback;
        return Math.min(max, Math.max(min, Math.floor(n)));
      };

      const parseNonNegInt = (val: unknown, fallback: number, max = 8760): number => {
        const n = Number(val);
        if (!Number.isFinite(n)) return fallback;
        return Math.min(max, Math.max(0, Math.floor(n)));
      };

      const merged: SiteSocialSettings = {
        facebook_url: hasDbRow ? (parsedSettings.facebook_url ?? '') : (cached.facebook_url || DEFAULT_SITE_SETTINGS.facebook_url),
        youtube_url: hasDbRow
          ? (parsedSettings.youtube_url ?? hpData?.youtube_url ?? '')
          : (hpData?.youtube_url || cached.youtube_url || DEFAULT_SITE_SETTINGS.youtube_url),
        telegram_group_url: hasDbRow
          ? (parsedSettings.telegram_group_url ?? tgData?.premium_group_url ?? '')
          : (tgData?.premium_group_url || cached.telegram_group_url || DEFAULT_SITE_SETTINGS.telegram_group_url),
        call_center_phone: rawPhone,
        call_center_phone_secondary: hasDbRow
          ? (parsedSettings.call_center_phone_secondary ?? '')
          : (cached.call_center_phone_secondary || DEFAULT_SITE_SETTINGS.call_center_phone_secondary),
        call_center_email: rawEmail,
        call_center_whatsapp: rawWhatsapp,
        call_center_hours: parsedSettings.call_center_hours?.trim() || cached.call_center_hours?.trim() || DEFAULT_SITE_SETTINGS.call_center_hours,
        call_center_chat_url: parsedSettings.call_center_chat_url || cached.call_center_chat_url || DEFAULT_SITE_SETTINGS.call_center_chat_url,
        office_address: hasDbRow ? (parsedSettings.office_address ?? DEFAULT_SITE_SETTINGS.office_address) : (cached.office_address || DEFAULT_SITE_SETTINGS.office_address),
        office_map_url: hasDbRow ? (parsedSettings.office_map_url ?? '') : (cached.office_map_url || ''),
        founder_name: hasDbRow ? (parsedSettings.founder_name ?? '') : (cached.founder_name || ''),
        founder_role: hasDbRow ? (parsedSettings.founder_role ?? '') : (cached.founder_role || ''),
        founder_photo_url: hasDbRow ? (parsedSettings.founder_photo_url ?? '') : (cached.founder_photo_url || ''),
        founder_bio: hasDbRow ? (parsedSettings.founder_bio ?? '') : (cached.founder_bio || ''),
        trade_licence_number: hasDbRow ? (parsedSettings.trade_licence_number ?? '') : (cached.trade_licence_number || ''),
        dbid_number: hasDbRow ? (parsedSettings.dbid_number ?? '') : (cached.dbid_number || ''),
        verified_reviews: Array.isArray(parsedSettings.verified_reviews)
          ? parsedSettings.verified_reviews
          : (Array.isArray(cached.verified_reviews) ? cached.verified_reviews : []),
        payout_proofs: Array.isArray(parsedSettings.payout_proofs)
          ? parsedSettings.payout_proofs
          : (Array.isArray(cached.payout_proofs) ? cached.payout_proofs : []),
        delivery_dhaka:
          Number.isFinite(Number(parsedSettings.delivery_dhaka)) && Number(parsedSettings.delivery_dhaka) >= 0
            ? Number(parsedSettings.delivery_dhaka)
            : Number.isFinite(Number(cached.delivery_dhaka)) && Number(cached.delivery_dhaka) >= 0
            ? Number(cached.delivery_dhaka)
            : DEFAULT_SITE_SETTINGS.delivery_dhaka,
        delivery_sub_dhaka:
          Number.isFinite(Number(parsedSettings.delivery_sub_dhaka)) && Number(parsedSettings.delivery_sub_dhaka) >= 0
            ? Number(parsedSettings.delivery_sub_dhaka)
            : Number.isFinite(Number(cached.delivery_sub_dhaka)) && Number(cached.delivery_sub_dhaka) >= 0
            ? Number(cached.delivery_sub_dhaka)
            : DEFAULT_SITE_SETTINGS.delivery_sub_dhaka,
        delivery_outside:
          Number.isFinite(Number(parsedSettings.delivery_outside)) && Number(parsedSettings.delivery_outside) >= 0
            ? Number(parsedSettings.delivery_outside)
            : Number.isFinite(Number(cached.delivery_outside)) && Number(cached.delivery_outside) >= 0
            ? Number(cached.delivery_outside)
            : DEFAULT_SITE_SETTINGS.delivery_outside,
        withdraw_min_amount_numeric:
          Number.isFinite(Number(parsedSettings.withdraw_min_amount_numeric)) && Number(parsedSettings.withdraw_min_amount_numeric) >= 0
            ? Number(parsedSettings.withdraw_min_amount_numeric)
            : Number.isFinite(Number(cached.withdraw_min_amount_numeric)) && Number(cached.withdraw_min_amount_numeric) >= 0
            ? Number(cached.withdraw_min_amount_numeric)
            : DEFAULT_SITE_SETTINGS.withdraw_min_amount_numeric,
        withdraw_fee_numeric:
          Number.isFinite(Number(parsedSettings.withdraw_fee_numeric)) && Number(parsedSettings.withdraw_fee_numeric) >= 0
            ? Number(parsedSettings.withdraw_fee_numeric)
            : Number.isFinite(Number(cached.withdraw_fee_numeric)) && Number(cached.withdraw_fee_numeric) >= 0
            ? Number(cached.withdraw_fee_numeric)
            : DEFAULT_SITE_SETTINGS.withdraw_fee_numeric,
        withdraw_min_amount:
          parsedSettings.withdraw_min_amount?.trim() ||
          `৳${toBengaliNumber(
            Number.isFinite(Number(parsedSettings.withdraw_min_amount_numeric))
              ? Number(parsedSettings.withdraw_min_amount_numeric)
              : DEFAULT_SITE_SETTINGS.withdraw_min_amount_numeric
          )}`,
        withdraw_fee_text:
          parsedSettings.withdraw_fee_text?.trim() ||
          `৳${toBengaliNumber(
            Number.isFinite(Number(parsedSettings.withdraw_fee_numeric))
              ? Number(parsedSettings.withdraw_fee_numeric)
              : DEFAULT_SITE_SETTINGS.withdraw_fee_numeric
          )} (Send Money / বিকাশ চার্জ)`,
        withdraw_payout_time: hasDbRow ? (parsedSettings.withdraw_payout_time ?? '') : (cached.withdraw_payout_time || ''),
        customize_print_enabled:
          typeof parsedSettings.customize_print_enabled === 'boolean'
            ? parsedSettings.customize_print_enabled
            : typeof cached.customize_print_enabled === 'boolean'
            ? cached.customize_print_enabled
            : DEFAULT_SITE_SETTINGS.customize_print_enabled,
        freelance_marketplace_enabled:
          typeof parsedSettings.freelance_marketplace_enabled === 'boolean'
            ? parsedSettings.freelance_marketplace_enabled
            : typeof cached.freelance_marketplace_enabled === 'boolean'
            ? cached.freelance_marketplace_enabled
            : DEFAULT_SITE_SETTINGS.freelance_marketplace_enabled,
        learning_videos_enabled:
          typeof parsedSettings.learning_videos_enabled === 'boolean'
            ? parsedSettings.learning_videos_enabled
            : typeof cached.learning_videos_enabled === 'boolean'
            ? cached.learning_videos_enabled
            : DEFAULT_SITE_SETTINGS.learning_videos_enabled,
        registration_enabled: true,
        registration_ip_limit_enabled: false,
        registration_max_otp_per_ip: parsePositiveInt(
          parsedSettings.registration_max_otp_per_ip ?? cached.registration_max_otp_per_ip,
          DEFAULT_SITE_SETTINGS.registration_max_otp_per_ip
        ),
        registration_max_accounts_per_ip: parsePositiveInt(
          parsedSettings.registration_max_accounts_per_ip ?? cached.registration_max_accounts_per_ip,
          DEFAULT_SITE_SETTINGS.registration_max_accounts_per_ip
        ),
        registration_limit_window_hours: parseNonNegInt(
          parsedSettings.registration_limit_window_hours ?? cached.registration_limit_window_hours,
          DEFAULT_SITE_SETTINGS.registration_limit_window_hours
        ),
        registration_support_whatsapp:
          (parsedSettings.registration_support_whatsapp || cached.registration_support_whatsapp || '').trim() ||
          DEFAULT_REGISTRATION_SUPPORT_WHATSAPP,
        registration_support_whatsapp_message:
          (parsedSettings.registration_support_whatsapp_message || cached.registration_support_whatsapp_message || '').trim() ||
          DEFAULT_REGISTRATION_SUPPORT_MESSAGE,
        updated_at: data?.updated_at || new Date().toISOString()
      };

      sessionSettingsCache = merged;

      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify(merged));
        } catch {}
      }

      return merged;
    } catch (err) {
      console.error('Error fetching site settings:', err);
      const fallback = { ...DEFAULT_SITE_SETTINGS, ...cached };
      sessionSettingsCache = fallback;
      return fallback;
    }
  });
}

/**
 * Save social & call center settings to Supabase and update versioned cache
 */
export async function saveSiteSocialSettings(
  newSettings: Partial<SiteSocialSettings>,
  options?: { skipDeliverySync?: boolean; skipPaymentSync?: boolean }
): Promise<SiteSocialSettings> {
  const current = await getSiteSocialSettings();
  const parsedMin = Number(newSettings.withdraw_min_amount_numeric);
  const minNum =
    newSettings.withdraw_min_amount_numeric !== undefined && Number.isFinite(parsedMin)
      ? Math.max(0, parsedMin)
      : current.withdraw_min_amount_numeric;
  const parsedFee = Number(newSettings.withdraw_fee_numeric);
  const feeNum =
    newSettings.withdraw_fee_numeric !== undefined && Number.isFinite(parsedFee)
      ? Math.max(0, parsedFee)
      : current.withdraw_fee_numeric;
  const parsedDhaka = Number(newSettings.delivery_dhaka);
  const parsedSubDhaka = Number(newSettings.delivery_sub_dhaka);
  const parsedOutside = Number(newSettings.delivery_outside);

  const updated: SiteSocialSettings = {
    ...current,
    ...newSettings,
    registration_enabled: true,
    registration_ip_limit_enabled: false,
    withdraw_min_amount_numeric: minNum,
    withdraw_fee_numeric: feeNum,
    withdraw_min_amount:
      newSettings.withdraw_min_amount !== undefined
        ? newSettings.withdraw_min_amount.trim() || `৳${toBengaliNumber(minNum)}`
        : newSettings.withdraw_min_amount_numeric !== undefined
        ? `৳${toBengaliNumber(minNum)}`
        : current.withdraw_min_amount || `৳${toBengaliNumber(minNum)}`,
    withdraw_fee_text:
      newSettings.withdraw_fee_text !== undefined
        ? newSettings.withdraw_fee_text.trim() || `৳${toBengaliNumber(feeNum)} (Send Money / বিকাশ চার্জ)`
        : newSettings.withdraw_fee_numeric !== undefined
        ? `৳${toBengaliNumber(feeNum)} (Send Money / বিকাশ চার্জ)`
        : current.withdraw_fee_text || `৳${toBengaliNumber(feeNum)} (Send Money / বিকাশ চার্জ)`,
    delivery_dhaka:
      newSettings.delivery_dhaka !== undefined && Number.isFinite(parsedDhaka)
        ? Math.max(0, parsedDhaka)
        : current.delivery_dhaka,
    delivery_sub_dhaka:
      newSettings.delivery_sub_dhaka !== undefined && Number.isFinite(parsedSubDhaka)
        ? Math.max(0, parsedSubDhaka)
        : current.delivery_sub_dhaka,
    delivery_outside:
      newSettings.delivery_outside !== undefined && Number.isFinite(parsedOutside)
        ? Math.max(0, parsedOutside)
        : current.delivery_outside,
    updated_at: new Date().toISOString()
  };

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(updated));
    } catch {}
  }

  const payload = JSON.stringify(updated);

  const { error } = await supabase.from('video_settings').upsert({
    id: SETTINGS_DB_ID,
    youtube_url: updated.youtube_url,
    premium_group_url: payload,
    premium_price: 1,
    updated_at: updated.updated_at
  });

  if (error) {
    console.error('Failed to save site settings:', error);
    throw error;
  }

  await upsertVideoSettingInBatchCache({
    id: SETTINGS_DB_ID,
    youtube_url: updated.youtube_url,
    premium_group_url: payload,
    premium_price: 1,
    updated_at: updated.updated_at || new Date().toISOString(),
  });

  // Keep delivery_charge_settings in sync with unified Admin Settings
  if (!options?.skipDeliverySync) {
    try {
      const { saveDeliveryChargeSettings } = await import('./deliveryChargeService');
      await saveDeliveryChargeSettings(
        {
          dhaka_city_charge: updated.delivery_dhaka,
          sub_dhaka_charge: updated.delivery_sub_dhaka,
          outside_dhaka_charge: updated.delivery_outside,
        },
        { skipSiteSettingsSync: true }
      );
    } catch (syncErr) {
      console.warn('Non-blocking delivery charge sync note:', syncErr);
    }
  }

  // Keep global_payment_settings withdraw min & fee in sync (used by submit_withdrawal_secure RPC)
  if (!options?.skipPaymentSync) {
    try {
      const { getGlobalPaymentSettings, saveGlobalPaymentSettings, buildWithdrawRules } = await import('./videoPaymentService');
      const paySettings = await getGlobalPaymentSettings();
      await saveGlobalPaymentSettings(
        {
          ...paySettings,
          withdraw: {
            ...paySettings.withdraw,
            min_amount: updated.withdraw_min_amount_numeric,
            fee_amount: updated.withdraw_fee_numeric,
            rules: buildWithdrawRules(updated.withdraw_min_amount_numeric, updated.withdraw_fee_numeric),
          },
        },
        { skipSiteSettingsSync: true }
      );
    } catch (paySyncErr) {
      console.warn('Non-blocking withdraw settings sync note:', paySyncErr);
    }
  }

  const cleanTelegramUrl = (updated.telegram_group_url || '').trim();
  await supabase.from('video_settings').upsert({
    id: 'telegram_support',
    youtube_url: '',
    premium_group_url: cleanTelegramUrl,
    premium_price: 0,
    updated_at: updated.updated_at
  });
  await upsertVideoSettingInBatchCache({
    id: 'telegram_support',
    youtube_url: '',
    premium_group_url: cleanTelegramUrl,
    premium_price: 0,
    updated_at: updated.updated_at || new Date().toISOString(),
  });

  const cleanWa = (updated.call_center_whatsapp || '').trim();
  const waUrl = cleanWa
    ? cleanWa.startsWith('http')
      ? cleanWa
      : `https://wa.me/${cleanWa.replace(/\D/g, '')}`
    : '';
  await supabase.from('video_settings').upsert({
    id: 'whatsapp_support',
    youtube_url: '',
    premium_group_url: waUrl,
    premium_price: 0,
    updated_at: updated.updated_at
  });
  await upsertVideoSettingInBatchCache({
    id: 'whatsapp_support',
    youtube_url: '',
    premium_group_url: waUrl,
    premium_price: 0,
    updated_at: updated.updated_at || new Date().toISOString(),
  });

  const cleanYoutubeUrl = (updated.youtube_url || '').trim();
  const { data: hpRow } = await supabase.from('video_settings').select('premium_group_url, premium_price').eq('id', 'homepage_about_video').maybeSingle();
  if (cleanYoutubeUrl || hpRow) {
    await supabase.from('video_settings').upsert({
      id: 'homepage_about_video',
      youtube_url: cleanYoutubeUrl,
      premium_group_url: hpRow?.premium_group_url || '',
      premium_price: hpRow?.premium_price || 0,
      updated_at: updated.updated_at
    });
    await upsertVideoSettingInBatchCache({
      id: 'homepage_about_video',
      youtube_url: cleanYoutubeUrl,
      premium_group_url: hpRow?.premium_group_url || '',
      premium_price: Number(hpRow?.premium_price || 0),
      updated_at: updated.updated_at || new Date().toISOString(),
    });
  }

  if (typeof window !== 'undefined') {
    void (async () => {
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData?.session?.access_token;
        if (token) {
          await fetch('/api/admin/registration-limits/invalidate', {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` },
          });
        }
      } catch {
        // Non-blocking cache invalidation
      }
    })();
  }

  notifySettingsUpdate(updated);
  return updated;
}
