import { supabase } from './supabase';
import { getAdminHeaders } from './apiKeyService';
import { dedupeInFlight } from './queryClient';
import {
  getBatchedVideoSettingsMap,
  getBatchedVideoSettingRow,
  upsertVideoSettingInBatchCache,
} from './videoSettingsBatchService';
import { toBengaliNumber } from '../data/categoryCatalog';

export interface VideoSettings {
  id?: string;
  youtube_url: string;
  premium_group_url: string;
  telegram_support_url: string;
  whatsapp_url: string;
  premium_price: number;
  updated_at?: string;
}

export interface PaymentMethod {
  id: string;
  name: string; // 'bKash' | 'Nagad' | 'mCash' | 'Rocket' | 'Upay' | 'Cellfin' | 'Bank' | etc.
  number: string;
  type: 'Personal' | 'Merchant' | 'Agent' | 'Bank';
  instruction: string;
  is_active: boolean;
  image_url?: string;
  icon_url?: string;
  qr_code_url?: string;
  category?: 'all' | 'withdraw' | 'bill_payment' | 'recharge' | 'add_balance' | 'video';
  min_amount?: number;
  max_amount?: number;
  charge_note?: string;
  badge_text?: string;
  account_number?: string;
  created_at: string;
}

export interface RuleSection {
  id: string;
  title: string;
  points: string[];
}

export interface WithdrawSectionSettings {
  title: string;
  subtitle1: string;
  subtitle2: string;
  banner_image_url?: string;
  min_amount: number;
  max_amount: number;
  fee_amount?: number;
  notice_text?: string;
  rules: RuleSection[];
}

export interface BillPaymentSectionSettings {
  title: string;
  subtitle: string;
  banner_image_url?: string;
  notice_text?: string;
  supported_isps: { id: string; name: string; logo_url?: string }[];
  supported_utilities: { id: string; name: string; logo_url?: string }[];
}

export interface AddBalanceSectionSettings {
  title: string;
  subtitle: string;
  banner_image_url?: string;
  min_deposit: number;
  bonus_note?: string;
  instruction_note?: string;
}

export interface GlobalPaymentSettings {
  withdraw: WithdrawSectionSettings;
  bill_payment: BillPaymentSectionSettings;
  add_balance: AddBalanceSectionSettings;
}

export function buildWithdrawRules(
  minAmount: number = 50,
  feeAmount: number = 5
): WithdrawSectionSettings['rules'] {
  const minBn = toBengaliNumber(Math.max(0, Number.isFinite(Number(minAmount)) ? Number(minAmount) : 50));
  const feeBn = toBengaliNumber(Math.max(0, Number.isFinite(Number(feeAmount)) ? Number(feeAmount) : 5));
  return [
    {
      id: 'bkash-rules',
      title: '-বিকাশ ইনস্ট্যান্ট পেমেন্ট-',
      points: [
        `মিনিমাম উইথড্র অ্যামাউন্ট ${minBn} টাকা।`,
        `প্রতি উত্তোলনে Send Money / বিকাশ ফি ${feeBn} টাকা প্রযোজ্য।`
      ]
    },
    {
      id: 'nagad-rules',
      title: '-নগদ ইনস্ট্যান্ট পেমেন্ট-',
      points: [
        `মিনিমাম উইথড্র অ্যামাউন্ট ${minBn} টাকা।`,
        `প্রতি উত্তোলনে Send Money / চার্জ ${feeBn} টাকা প্রযোজ্য।`
      ]
    },
    {
      id: 'rocket-rules',
      title: '-রকেট ও ব্যাংক পেমেন্ট-',
      points: [
        `মিনিমাম উইথড্র অ্যামাউন্ট ${minBn} টাকা ও উত্তোলন ফি ${feeBn} টাকা প্রযোজ্য।`,
        'ব্যাংক পেমেন্টের ক্ষেত্রে সঠিক একাউন্ট নাম্বার, ব্যাংক ও ব্রাঞ্চ নাম নিশ্চিত করুন।'
      ]
    }
  ];
}

export const DEFAULT_GLOBAL_PAYMENT_SETTINGS: GlobalPaymentSettings = {
  withdraw: {
    title: 'উত্তোলন করুন (ইনস্ট্যান্ট পেমেন্ট)',
    subtitle1: 'কম খরচে দ্রুত গতিতে পেমেন্ট পেতে বিকাশে উত্তোলন করুন',
    subtitle2: 'ব্যাংকে পেমেন্ট নিতে ব্যাংক অ্যাকাউন্ট যুক্ত করুন',
    banner_image_url: '',
    min_amount: 50,
    max_amount: 50000,
    fee_amount: 5,
    notice_text: 'উত্তোলন রিকোয়েস্ট পাঠানোর ১-৩০ মিনিটের মধ্যে অ্যাডমিন ভেরিফিকেশন করে পেমেন্ট সম্পূর্ণ করা হয়।',
    rules: buildWithdrawRules(50, 5)
  },
  bill_payment: {
    title: 'বিল পেমেন্ট ও মোবাইল রিচার্জ',
    subtitle: 'যে কোনো ওয়াইফাই বিল, বিদ্যুৎ বিল ও মোবাইল রিচার্জ সম্পন্ন করুন',
    banner_image_url: '',
    notice_text: 'প্রাথমিকভাবে মোবাইল রিচার্জ ও ওয়াইফাই বিল পেমেন্ট সিস্টেম চালু রয়েছে। কোনরকম বাড়তি চার্জ ছাড়াই তাৎক্ষণিক বিল পরিশোধ করুন।',
    supported_isps: [
      { id: 'link3', name: 'Link3 Technologies', logo_url: 'https://images.unsplash.com/photo-1544197150-b99a580bb7a8?w=100&auto=format&fit=crop&q=80' },
      { id: 'dot', name: 'Dot Internet', logo_url: 'https://images.unsplash.com/photo-1526374965328-7f61d4dc18c5?w=100&auto=format&fit=crop&q=80' },
      { id: 'amber', name: 'Amber IT', logo_url: 'https://images.unsplash.com/photo-1558494949-ef010cbdcc31?w=100&auto=format&fit=crop&q=80' },
      { id: 'carnival', name: 'Carnival Internet', logo_url: 'https://images.unsplash.com/photo-1550751827-4bd374c3f58b?w=100&auto=format&fit=crop&q=80' },
      { id: 'samonline', name: 'SamOnline', logo_url: '' },
      { id: 'icc', name: 'ICC Communication', logo_url: '' },
      { id: 'other', name: 'অন্যান্য (Other ISP)', logo_url: '' }
    ],
    supported_utilities: [
      { id: 'desco', name: 'DESCO (ঢাকা বিদ্যুৎ)', logo_url: '' },
      { id: 'dpdc', name: 'DPDC (ঢাকা বিদ্যুৎ)', logo_url: '' },
      { id: 'nesco', name: 'NESCO (উত্তরাঞ্চল বিদ্যুৎ)', logo_url: '' },
      { id: 'reb', name: 'পল্লী বিদ্যুৎ (BREB)', logo_url: '' }
    ]
  },
  add_balance: {
    title: 'অ্যাড ব্যালেন্স (Add Balance)',
    subtitle: 'বিকাশ বা নগদের মাধ্যমে খুব সহজেই ওয়ালেটে ব্যালেন্স যোগ করুন',
    banner_image_url: '',
    min_deposit: 10,
    bonus_note: 'যেকোনো সময়ে নিশ্চিন্তে ব্যালেন্স অ্যাড করুন, তাৎক্ষণিক ভেরিফিকেশন।',
    instruction_note: 'বিকাশ বা নগদ অ্যাপের Send Money অপশন ব্যবহার করে রেফারেন্সে আপনার প্রোফাইল আইডি দিন।'
  }
};

export interface PremiumVideoRequest {
  id: string;
  user_id: string;
  user_name: string;
  user_phone: string;
  user_email?: string;
  payment_method: string;
  payment_number: string;
  sender_number: string;
  trx_id: string;
  transaction_id?: string;
  amount: number;
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
  approved_at?: string;
  admin_note?: string;
}

const DEFAULT_SETTINGS: VideoSettings = {
  youtube_url: '',
  premium_group_url: '',
  telegram_support_url: '',
  whatsapp_url: '',
  premium_price: 0,
  updated_at: new Date().toISOString()
};

// Broadcast changes across tabs and components
function broadcastChange() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bexo_video_payment_updated'));
  }
}

// -------------------------------------------------------------
// VIDEO SETTINGS
// -------------------------------------------------------------

const VIDEO_SETTINGS_REQUEST_COLS =
  'id, user_id, user_name, user_phone, user_email, payment_method, payment_number, sender_number, trx_id, amount, status, created_at, approved_at, admin_note';

let sessionVideoSettingsCache: VideoSettings | null = null;
let sessionPaymentMethodsCache: PaymentMethod[] | null = null;

export async function getVideoSettings(): Promise<VideoSettings> {
  if (sessionVideoSettingsCache) {
    return sessionVideoSettingsCache;
  }

  return dedupeInFlight('secure_video_settings', async () => {
    const [{ data, error }, batchMap] = await Promise.all([
      supabase.rpc('get_video_settings_secure').maybeSingle(),
      getBatchedVideoSettingsMap(),
    ]);

    if (error) {
      console.error('Failed to fetch video settings:', error);
      throw error;
    }

    const telegramSupportUrl = batchMap['telegram_support']?.premium_group_url || '';
    const whatsappUrl = batchMap['whatsapp_support']?.premium_group_url || '';

    if (data) {
      const typedData = data as unknown as VideoSettings;
      const result: VideoSettings = {
        youtube_url: typedData.youtube_url || DEFAULT_SETTINGS.youtube_url,
        premium_group_url: typedData.premium_group_url || '',
        telegram_support_url: telegramSupportUrl,
        whatsapp_url: whatsappUrl,
        premium_price: typedData.premium_price ?? DEFAULT_SETTINGS.premium_price,
        updated_at: typedData.updated_at
      };
      sessionVideoSettingsCache = result;
      return result;
    }

    const fallback: VideoSettings = { ...DEFAULT_SETTINGS, telegram_support_url: telegramSupportUrl, whatsapp_url: whatsappUrl };
    sessionVideoSettingsCache = fallback;
    return fallback;
  });
}

export async function saveVideoSettings(settings: Partial<VideoSettings>): Promise<VideoSettings> {
  const current = await getVideoSettings();
  const updated: VideoSettings = {
    ...current,
    ...settings,
    updated_at: new Date().toISOString()
  };

  sessionVideoSettingsCache = updated;

  const { error } = await supabase.from('video_settings').upsert({
    id: 'default',
    youtube_url: updated.youtube_url,
    premium_group_url: updated.premium_group_url,
    premium_price: updated.premium_price,
    updated_at: updated.updated_at
  });

  if (!error && updated.telegram_support_url) {
    const ts = new Date().toISOString();
    await supabase.from('video_settings').upsert({
      id: 'telegram_support',
      youtube_url: '',
      premium_group_url: updated.telegram_support_url,
      premium_price: 0,
      updated_at: ts
    });
    await upsertVideoSettingInBatchCache({
      id: 'telegram_support',
      youtube_url: '',
      premium_group_url: updated.telegram_support_url,
      premium_price: 0,
      updated_at: ts,
    });
  }

  if (!error && updated.whatsapp_url) {
    const ts = new Date().toISOString();
    await supabase.from('video_settings').upsert({
      id: 'whatsapp_support',
      youtube_url: '',
      premium_group_url: updated.whatsapp_url,
      premium_price: 0,
      updated_at: ts
    });
    await upsertVideoSettingInBatchCache({
      id: 'whatsapp_support',
      youtube_url: '',
      premium_group_url: updated.whatsapp_url,
      premium_price: 0,
      updated_at: ts,
    });
  }

  if (error) {
    console.error('Failed to save video settings:', error);
    throw error;
  }

  broadcastChange();
  return updated;
}

// -------------------------------------------------------------
// PAYMENT METHODS & SETTINGS
// -------------------------------------------------------------

const STORAGE_KEY_METHODS = 'bexo_custom_payment_methods_cache';
const STORAGE_KEY_SETTINGS = 'bexo_global_payment_settings_cache';

// Helper to encode metadata in instruction if database table doesn't have custom columns
function encodeMethodInstruction(method: PaymentMethod): string {
  const meta: Record<string, any> = {};
  if (method.image_url) meta.image_url = method.image_url;
  if (method.qr_code_url) meta.qr_code_url = method.qr_code_url;
  if (method.category) meta.category = method.category;
  if (method.min_amount !== undefined) meta.min_amount = method.min_amount;
  if (method.max_amount !== undefined) meta.max_amount = method.max_amount;
  if (method.charge_note) meta.charge_note = method.charge_note;
  if (method.badge_text) meta.badge_text = method.badge_text;

  const rawInstruction = method.instruction || '';
  // Clean old meta if present
  const cleanInstruction = rawInstruction.replace(/__BEXO_PAY_META__\{.*?\}__END_META__/gs, '').trim();
  
  if (Object.keys(meta).length === 0) {
    return cleanInstruction;
  }

  return `__BEXO_PAY_META__${JSON.stringify(meta)}__END_META__${cleanInstruction}`;
}

function decodeMethodMeta(rawMethod: any): PaymentMethod {
  let instruction = rawMethod.instruction || '';
  let meta: any = {};

  const match = instruction.match(/__BEXO_PAY_META__(\{.*?\})__END_META__/s);
  if (match) {
    try {
      meta = JSON.parse(match[1]);
      instruction = instruction.replace(match[0], '').trim();
    } catch (e) {
      console.warn('Failed to parse method meta:', e);
    }
  }

  return {
    id: rawMethod.id,
    name: rawMethod.name || 'Payment Method',
    number: rawMethod.number || '',
    type: rawMethod.type || 'Personal',
    instruction: instruction,
    is_active: rawMethod.is_active ?? true,
    image_url: rawMethod.image_url || meta.image_url || '',
    qr_code_url: rawMethod.qr_code_url || meta.qr_code_url || '',
    category: rawMethod.category || meta.category || 'all',
    min_amount: rawMethod.min_amount ?? meta.min_amount,
    max_amount: rawMethod.max_amount ?? meta.max_amount,
    charge_note: rawMethod.charge_note || meta.charge_note || '',
    badge_text: rawMethod.badge_text || meta.badge_text || '',
    created_at: rawMethod.created_at || new Date().toISOString()
  };
}

export async function getPaymentMethods(forceRefresh = false): Promise<PaymentMethod[]> {
  if (!forceRefresh && sessionPaymentMethodsCache) {
    return sessionPaymentMethodsCache;
  }

  return dedupeInFlight('payment_methods_list', async () => {
    try {
      const { data, error } = await supabase
        .from('payment_methods')
        .select('id, name, number, type, instruction, is_active, created_at')
        .order('created_at', { ascending: true });

      if (error) {
        console.warn('Database fetch note for payment_methods, checking local cache:', error);
        try {
          const local = localStorage.getItem(STORAGE_KEY_METHODS);
          if (local) return JSON.parse(local);
        } catch {}
        return [];
      }

      const decoded = (data || []).map(decodeMethodMeta);
      sessionPaymentMethodsCache = decoded;
      try {
        localStorage.setItem(STORAGE_KEY_METHODS, JSON.stringify(decoded));
      } catch {}
      return decoded;
    } catch (err) {
      console.error('Failed to fetch payment methods:', err);
      try {
        const local = localStorage.getItem(STORAGE_KEY_METHODS);
        return local ? JSON.parse(local) : [];
      } catch {
        return [];
      }
    }
  });
}

export async function savePaymentMethod(method: PaymentMethod): Promise<PaymentMethod[]> {
  const encodedInstruction = encodeMethodInstruction(method);

  // Try saving with full payload first
  const fullPayload: any = {
    id: method.id,
    name: method.name,
    number: method.number,
    type: method.type,
    instruction: encodedInstruction,
    is_active: method.is_active,
    created_at: method.created_at
  };

  const { error } = await supabase.from('payment_methods').upsert(fullPayload);

  if (error) {
    console.warn('Supabase upsert warning on payment_methods:', error);
  }

  try {
    const existing = await getPaymentMethods(true);
    sessionPaymentMethodsCache = existing;
    localStorage.setItem(STORAGE_KEY_METHODS, JSON.stringify(existing));
  } catch (e) {
    console.warn('Local method save note:', e);
  }

  broadcastChange();
  return getPaymentMethods();
}

export async function deletePaymentMethod(id: string): Promise<PaymentMethod[]> {
  const { error } = await supabase.from('payment_methods').delete().eq('id', id);

  if (error) {
    console.warn('Failed to delete payment method from Supabase:', error);
  }

  try {
    const existing = await getPaymentMethods();
    const filtered = existing.filter(m => m.id !== id);
    sessionPaymentMethodsCache = filtered;
    localStorage.setItem(STORAGE_KEY_METHODS, JSON.stringify(filtered));
  } catch (e) {
    console.warn('Local method delete note:', e);
  }

  broadcastChange();
  return getPaymentMethods();
}

// -------------------------------------------------------------
// GLOBAL PAYMENT SECTION SETTINGS (Cash Withdraw, Bill Pay, Add Balance)
// -------------------------------------------------------------

export async function getGlobalPaymentSettings(): Promise<GlobalPaymentSettings> {
  try {
    const batchMap = await getBatchedVideoSettingsMap();
    const data = batchMap['global_payment_settings'];
    const siteRow = batchMap['site_social_settings'];

    let siteWithdrawMin: number | undefined;
    let siteWithdrawFee: number | undefined;
    if (siteRow?.premium_group_url) {
      try {
        const parsedSite = JSON.parse(siteRow.premium_group_url);
        const sMin = Number(parsedSite?.withdraw_min_amount_numeric);
        const sFee = Number(parsedSite?.withdraw_fee_numeric);
        if (Number.isFinite(sMin) && sMin >= 0) siteWithdrawMin = sMin;
        if (Number.isFinite(sFee) && sFee >= 0) siteWithdrawFee = sFee;
      } catch {}
    }

    if (data && data.premium_group_url) {
      try {
        const parsed = JSON.parse(data.premium_group_url);
        const rawWithdraw = { ...DEFAULT_GLOBAL_PAYMENT_SETTINGS.withdraw, ...parsed.withdraw };
        const siteIsNewer =
          siteRow?.updated_at &&
          data.updated_at &&
          new Date(siteRow.updated_at).getTime() >= new Date(data.updated_at).getTime();

        const effectiveMin =
          siteIsNewer && siteWithdrawMin !== undefined
            ? siteWithdrawMin
            : Number.isFinite(Number(rawWithdraw.min_amount))
            ? Number(rawWithdraw.min_amount)
            : siteWithdrawMin ?? DEFAULT_GLOBAL_PAYMENT_SETTINGS.withdraw.min_amount;

        const effectiveFee =
          siteIsNewer && siteWithdrawFee !== undefined
            ? siteWithdrawFee
            : Number.isFinite(Number(rawWithdraw.fee_amount))
            ? Number(rawWithdraw.fee_amount)
            : siteWithdrawFee ?? DEFAULT_GLOBAL_PAYMENT_SETTINGS.withdraw.fee_amount;

        const merged: GlobalPaymentSettings = {
          withdraw: {
            ...rawWithdraw,
            min_amount: effectiveMin,
            fee_amount: effectiveFee,
            rules: buildWithdrawRules(effectiveMin, effectiveFee),
          },
          bill_payment: { ...DEFAULT_GLOBAL_PAYMENT_SETTINGS.bill_payment, ...parsed.bill_payment },
          add_balance: { ...DEFAULT_GLOBAL_PAYMENT_SETTINGS.add_balance, ...parsed.add_balance }
        };
        try {
          localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(merged));
        } catch {}
        return merged;
      } catch (pe) {
        console.warn('Parse settings error:', pe);
      }
    }

    if (siteWithdrawMin !== undefined || siteWithdrawFee !== undefined) {
      const effectiveMin = siteWithdrawMin ?? DEFAULT_GLOBAL_PAYMENT_SETTINGS.withdraw.min_amount;
      const effectiveFee = siteWithdrawFee ?? DEFAULT_GLOBAL_PAYMENT_SETTINGS.withdraw.fee_amount;
      return {
        ...DEFAULT_GLOBAL_PAYMENT_SETTINGS,
        withdraw: {
          ...DEFAULT_GLOBAL_PAYMENT_SETTINGS.withdraw,
          min_amount: effectiveMin,
          fee_amount: effectiveFee,
          rules: buildWithdrawRules(effectiveMin, effectiveFee),
        },
      };
    }

    try {
      const cached = localStorage.getItem(STORAGE_KEY_SETTINGS);
      if (cached) return JSON.parse(cached);
    } catch {}
  } catch (err) {
    console.warn('Error loading global payment settings:', err);
    try {
      const cached = localStorage.getItem(STORAGE_KEY_SETTINGS);
      if (cached) return JSON.parse(cached);
    } catch {}
  }

  return DEFAULT_GLOBAL_PAYMENT_SETTINGS;
}

export async function saveGlobalPaymentSettings(
  settings: GlobalPaymentSettings,
  options?: { skipSiteSettingsSync?: boolean }
): Promise<GlobalPaymentSettings> {
  const minNum = Number.isFinite(Number(settings.withdraw?.min_amount))
    ? Math.max(0, Number(settings.withdraw.min_amount))
    : DEFAULT_GLOBAL_PAYMENT_SETTINGS.withdraw.min_amount;
  const feeNum = Number.isFinite(Number(settings.withdraw?.fee_amount))
    ? Math.max(0, Number(settings.withdraw.fee_amount))
    : DEFAULT_GLOBAL_PAYMENT_SETTINGS.withdraw.fee_amount;

  const normalizedSettings: GlobalPaymentSettings = {
    ...settings,
    withdraw: {
      ...DEFAULT_GLOBAL_PAYMENT_SETTINGS.withdraw,
      ...settings.withdraw,
      min_amount: minNum,
      fee_amount: feeNum,
      rules: buildWithdrawRules(minNum, feeNum),
    },
  };

  try {
    localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(normalizedSettings));
  } catch {}

  const payload = JSON.stringify(normalizedSettings);
  const updatedAt = new Date().toISOString();
  try {
    await supabase.from('video_settings').upsert({
      id: 'global_payment_settings',
      youtube_url: '',
      premium_group_url: payload,
      premium_price: 0,
      updated_at: updatedAt
    });
    await upsertVideoSettingInBatchCache({
      id: 'global_payment_settings',
      youtube_url: '',
      premium_group_url: payload,
      premium_price: 0,
      updated_at: updatedAt,
    });
  } catch (e) {
    console.warn('Remote payment settings save note:', e);
  }

  if (!options?.skipSiteSettingsSync) {
    try {
      const { saveSiteSocialSettings } = await import('./siteSettingsService');
      await saveSiteSocialSettings(
        {
          withdraw_min_amount_numeric: minNum,
          withdraw_fee_numeric: feeNum,
        },
        { skipPaymentSync: true, skipDeliverySync: true }
      );
    } catch (syncErr) {
      console.warn('Non-blocking site withdraw sync note:', syncErr);
    }
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bexo_payment_settings_updated', { detail: normalizedSettings }));
    window.dispatchEvent(new CustomEvent('bexo_video_payment_updated'));
  }

  return normalizedSettings;
}

export interface CourseSettings {
  is_free: boolean;
  course_price: number;
}

export async function getCourseSettings(): Promise<CourseSettings> {
  const data = await getBatchedVideoSettingRow('course');

  if (!data) {
    return { is_free: true, course_price: 0 };
  }
  return {
    is_free: data.premium_price === 0,
    course_price: data.premium_price || 0
  };
}

export async function saveCourseSettings(settings: CourseSettings): Promise<void> {
  const updatedAt = new Date().toISOString();
  const price = settings.is_free ? 0 : settings.course_price;
  const { error } = await supabase.from('video_settings').upsert({
    id: 'course',
    youtube_url: '',
    premium_group_url: '',
    premium_price: price,
    updated_at: updatedAt
  });

  if (error) {
    console.error('Failed to save course settings:', error);
    throw error;
  }

  await upsertVideoSettingInBatchCache({
    id: 'course',
    youtube_url: '',
    premium_group_url: '',
    premium_price: price,
    updated_at: updatedAt,
  });
  broadcastChange();
}

// -------------------------------------------------------------
// PREMIUM VIDEO PAYMENT REQUESTS
// -------------------------------------------------------------

export async function getPremiumVideoRequests(
  userId?: string,
  limitCount = 200
): Promise<PremiumVideoRequest[]> {
  let query = supabase
    .from('premium_video_requests')
    .select(VIDEO_SETTINGS_REQUEST_COLS)
    .order('created_at', { ascending: false })
    .limit(limitCount);

  if (userId) {
    query = query.eq('user_id', userId);
  }

  const { data, error } = await query;

  if (error) {
    console.error('Failed to fetch premium video requests:', error);
    throw error;
  }

  return data || [];
}

export async function getCourseRequests(
  userId?: string,
  limitCount = 500
): Promise<PremiumVideoRequest[]> {
  let query = supabase
    .from('premium_video_requests')
    .select(VIDEO_SETTINGS_REQUEST_COLS)
    .like('payment_method', 'COURSE%')
    .order('created_at', { ascending: false })
    .limit(limitCount);

  if (userId) {
    query = query.eq('user_id', userId);
  }

  const { data, error } = await query;

  if (error) {
    console.error('Failed to fetch course requests:', error);
    throw error;
  }

  return data || [];
}

export async function getVipVideoRequests(
  userId?: string,
  limitCount = 500
): Promise<PremiumVideoRequest[]> {
  let query = supabase
    .from('premium_video_requests')
    .select(VIDEO_SETTINGS_REQUEST_COLS)
    .not('payment_method', 'like', 'COURSE%')
    .not('payment_method', 'like', 'ADD_BALANCE|%')
    .not('payment_method', 'like', 'RECHARGE|%')
    .not('payment_method', 'like', 'WIFI_BILL|%')
    .not('payment_method', 'like', 'ORDER_PAY|%')
    .not('payment_method', 'like', 'FREELANCE|%')
    .not('payment_method', 'like', 'ECOM_ORDER|%')
    .not('payment_method', 'like', 'ECOM_INQUIRY|%')
    .order('created_at', { ascending: false })
    .limit(limitCount);

  if (userId) {
    query = query.eq('user_id', userId);
  }

  const { data, error } = await query;

  if (error) {
    console.error('Failed to fetch VIP video requests:', error);
    throw error;
  }

  return data || [];
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function getUserPremiumStatus(
  userIdOrPhone: string,
  explicitUserId?: string
): Promise<{
  isApproved: boolean;
  pendingRequest?: PremiumVideoRequest;
  rejectedRequest?: PremiumVideoRequest;
  approvedRequest?: PremiumVideoRequest;
  groupUrl?: string;
}> {
  const settings = await getVideoSettings();
  const targetUserId =
    explicitUserId && UUID_REGEX.test(explicitUserId)
      ? explicitUserId
      : UUID_REGEX.test(userIdOrPhone)
      ? userIdOrPhone
      : undefined;
  const allRequests = await getVipVideoRequests(targetUserId, 200);

  const userRequests = allRequests.filter(
    r => {
      const pm = String(r.payment_method || '');
      if (
        pm.startsWith('ADD_BALANCE|') ||
        pm.startsWith('RECHARGE|') ||
        pm.startsWith('WIFI_BILL|') ||
        pm.startsWith('ORDER_PAY|') ||
        pm.startsWith('COURSE') ||
        pm.startsWith('FREELANCE|') ||
        pm.startsWith('ECOM_ORDER|') ||
        pm.startsWith('ECOM_INQUIRY|')
      ) {
        return false;
      }
      return (
        (explicitUserId && r.user_id === explicitUserId) ||
        (userIdOrPhone && r.user_id === userIdOrPhone) ||
        (userIdOrPhone && r.user_phone === userIdOrPhone) ||
        (userIdOrPhone && r.sender_number === userIdOrPhone)
      );
    }
  );

  const approved = userRequests.find(r => r.status === 'approved');
  if (approved) {
    return {
      isApproved: true,
      approvedRequest: approved,
      groupUrl: settings.premium_group_url
    };
  }

  const pending = userRequests.find(r => r.status === 'pending');
  if (pending) {
    return {
      isApproved: false,
      pendingRequest: pending
    };
  }

  const rejected = userRequests.find(r => r.status === 'rejected');
  return {
    isApproved: false,
    rejectedRequest: rejected
  };
}

export async function submitCourseRequest(
  data: Omit<PremiumVideoRequest, 'id' | 'status' | 'created_at'>
): Promise<PremiumVideoRequest> {
  const cleanUserId = (data.user_id || '').trim();
  const cleanUserName = (data.user_name || '').trim();
  const cleanUserPhone = (data.user_phone || '').trim();
  const cleanUserEmail = (data.user_email || '').trim();
  const cleanPaymentMethod = (data.payment_method || 'COURSE_FREE').trim();
  const cleanPaymentNumber = (data.payment_number || '').trim();
  const cleanSenderNumber = (data.sender_number || '').trim();
  const cleanTrxId = (data.trx_id || '').trim().toUpperCase();
  const cleanAmount = Math.max(0, Number(data.amount) || 0);

  if (!cleanUserId || !cleanUserName || !cleanUserPhone) {
    throw new Error('কোর্স আবেদনের জন্য নাম ও মোবাইল নম্বর আবশ্যক।');
  }

  const newRequest: PremiumVideoRequest = {
    user_id: cleanUserId,
    user_name: cleanUserName,
    user_phone: cleanUserPhone,
    user_email: cleanUserEmail,
    payment_method: cleanPaymentMethod,
    payment_number: cleanPaymentNumber,
    sender_number: cleanSenderNumber,
    trx_id: cleanTrxId,
    amount: cleanAmount,
    id: 'course-req-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
    status: 'pending',
    created_at: new Date().toISOString()
  };

  const { error } = await supabase.from('premium_video_requests').insert({
    id: newRequest.id,
    user_id: newRequest.user_id,
    user_name: newRequest.user_name,
    user_phone: newRequest.user_phone,
    user_email: newRequest.user_email, // Used for Shop Name
    payment_method: newRequest.payment_method, // e.g. COURSE_FREE or COURSE_BKASH
    payment_number: newRequest.payment_number,
    sender_number: newRequest.sender_number,
    trx_id: newRequest.trx_id,
    amount: newRequest.amount,
    status: newRequest.status,
    created_at: newRequest.created_at
  });

  if (error) {
    console.error('Failed to submit course request:', error);
    throw error;
  }

  broadcastChange();
  return newRequest;
}

export async function submitPremiumVideoRequest(
  data: Omit<PremiumVideoRequest, 'id' | 'status' | 'created_at'>
): Promise<PremiumVideoRequest> {
  const newRequest: PremiumVideoRequest = {
    ...data,
    id: 'req-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
    status: 'pending',
    created_at: new Date().toISOString()
  };

  const { error } = await supabase.from('premium_video_requests').insert({
    id: newRequest.id,
    user_id: newRequest.user_id,
    user_name: newRequest.user_name,
    user_phone: newRequest.user_phone,
    user_email: newRequest.user_email || '',
    payment_method: newRequest.payment_method,
    payment_number: newRequest.payment_number,
    sender_number: newRequest.sender_number,
    trx_id: newRequest.trx_id,
    amount: newRequest.amount,
    status: newRequest.status,
    created_at: newRequest.created_at
  });

  if (error) {
    console.error('Failed to submit premium video request:', error);
    throw error;
  }

  broadcastChange();
  return newRequest;
}

export async function updateRequestStatus(
  requestId: string,
  status: 'approved' | 'rejected',
  note?: string
): Promise<PremiumVideoRequest | null> {
  const approvedAt = status === 'approved' ? new Date().toISOString() : undefined;
  
  const updatePayload: any = { status };
  if (note !== undefined) updatePayload.admin_note = note;
  if (approvedAt !== undefined) updatePayload.approved_at = approvedAt;

  const { data, error } = await supabase
    .from('premium_video_requests')
    .update(updatePayload)
    .eq('id', requestId)
    .select(VIDEO_SETTINGS_REQUEST_COLS)
    .maybeSingle();

  if (error) {
    console.error('Failed to update request status:', error);
    throw error;
  }

  broadcastChange();
  return data;
}

export async function deletePremiumRequest(requestId: string): Promise<void> {
  const { error } = await supabase.from('premium_video_requests').delete().eq('id', requestId);

  if (error) {
    console.error('Failed to delete premium request:', error);
    throw error;
  }

  broadcastChange();
}

const COURSE_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function encodeCourseApplicantMeta(shopName: string, email: string): string {
  const cleanShop = shopName.replace(/\|/g, '/').trim();
  const cleanEmail = email.trim();
  if (cleanShop && cleanEmail) {
    return `${cleanShop} | ${cleanEmail}`;
  }
  return cleanEmail || cleanShop;
}

export function parseCourseApplicantMeta(rawUserEmail?: string | null): {
  shopName: string;
  email: string;
} {
  const raw = String(rawUserEmail || '').trim();
  if (!raw) return { shopName: '', email: '' };

  if (raw.includes('|')) {
    const parts = raw.split('|').map(p => p.trim()).filter(Boolean);
    const emailIdx = parts.findIndex(p => COURSE_EMAIL_PATTERN.test(p));
    if (emailIdx !== -1) {
      const email = parts[emailIdx];
      const shopName = parts.filter((_, idx) => idx !== emailIdx).join(' | ').trim();
      return { shopName, email };
    }
    return { shopName: raw, email: '' };
  }

  if (COURSE_EMAIL_PATTERN.test(raw)) {
    return { shopName: '', email: raw };
  }

  return { shopName: raw, email: '' };
}

export interface CourseApprovalEmailResult {
  success: boolean;
  emailSent: boolean;
  provider?: 'resend' | 'smtp';
  recipientEmail?: string;
  skippedReason?: string;
  message?: string;
  error?: string;
}

export async function sendCourseApprovalEmail(requestId: string): Promise<CourseApprovalEmailResult> {
  try {
    const headers = await getAdminHeaders();
    const res = await fetch('/api/admin/send-course-approval-email', {
      method: 'POST',
      headers,
      body: JSON.stringify({ requestId }),
    });
    const rawText = await res.text();
    if (!rawText || rawText.trim().startsWith('<')) {
      return {
        success: false,
        emailSent: false,
        error: `ইমেইল সার্ভিস থেকে অপ্রত্যাশিত রেসপন্স (HTTP ${res.status})`,
      };
    }
    const parsed = JSON.parse(rawText) as CourseApprovalEmailResult;
    if (!res.ok) {
      return {
        success: false,
        emailSent: false,
        recipientEmail: parsed.recipientEmail,
        error: parsed.error || `HTTP ${res.status}`,
      };
    }
    return parsed;
  } catch (err: any) {
    return {
      success: false,
      emailSent: false,
      error: err?.message || 'ইমেইল রিকোয়েস্ট পাঠাতে সমস্যা হয়েছে।',
    };
  }
}

