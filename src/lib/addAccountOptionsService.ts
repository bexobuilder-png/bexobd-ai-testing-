import { supabase } from './supabase';
import { dedupeInFlight } from './queryClient';
import {
  getBatchedVideoSettingRow,
  upsertVideoSettingInBatchCache,
} from './videoSettingsBatchService';

export type AddAccountMethodCategory = 'mfs' | 'bank' | 'international' | 'other';

export interface AddAccountMethodOption {
  id: string;
  key: string; // Stored in payout_accounts.account_type & withdrawals.payment_method
  name_bn: string;
  name_en: string;
  tagline: string;
  subtitle: string;
  icon_key: string; // 'bkash' | 'nagad' | 'rocket' | 'mcash' | 'cellfin' | 'upay' | 'bank' | 'wallet' | 'globe' | 'card'
  brand_color: string;
  logo_url?: string;
  is_enabled: boolean;
  allow_add_account: boolean;
  show_in_withdraw: boolean;
  sort_order: number;
  category: AddAccountMethodCategory;
  number_label: string;
  number_placeholder: string;
  holder_label: string;
  holder_placeholder: string;
  min_digits: number;
  max_digits: number;
  digits_only: boolean;
  sub_types: string[];
  show_agent_checkbox: boolean;
  agent_checkbox_label: string;
  require_bank_fields: boolean;
  bank_list?: string[];
  extra_field_label?: string;
  extra_field_placeholder?: string;
  extra_field_required?: boolean;
  instruction_title: string;
  instruction_note: string;
  max_accounts_per_user: number; // 0 = unlimited
  min_withdraw_amount?: number;
  max_withdraw_amount?: number;
  charge_note?: string;
}

export interface GlobalAddAccountSettings {
  page_title: string;
  page_subtitle: string;
  require_biometric_on_add: boolean;
  allow_edit_account: boolean;
  allow_delete_account: boolean;
  global_notice: string;
  methods: AddAccountMethodOption[];
  updated_at?: string;
}

export const DEFAULT_ADD_ACCOUNT_METHODS: AddAccountMethodOption[] = [
  {
    id: 'method-bkash',
    key: 'bKash',
    name_bn: 'বিকাশ',
    name_en: 'bKash',
    tagline: 'সবার জন্য, সবসময়',
    subtitle: 'বিকাশ নাম্বারে',
    icon_key: 'bkash',
    brand_color: '#E2136E',
    is_enabled: true,
    allow_add_account: true,
    show_in_withdraw: true,
    sort_order: 1,
    category: 'mfs',
    number_label: 'বিকাশ নম্বর লিখুন (১১ সংখ্যা)',
    number_placeholder: '017XXXXXXXX',
    holder_label: 'অ্যাকাউন্টের নাম লিখুন',
    holder_placeholder: 'যেমন: আপনার পূর্ণ নাম',
    min_digits: 11,
    max_digits: 11,
    digits_only: true,
    sub_types: ['পার্সোনাল', 'এজেন্ট', 'মার্চেন্ট'],
    show_agent_checkbox: true,
    agent_checkbox_label: 'এজেন্ট (পার্সোনাল এজেন্ট)',
    require_bank_fields: false,
    instruction_title: 'বিকাশ নম্বরটি লিখুন এবং সঠিক তথ্য দিয়ে যাচাই করুন।',
    instruction_note: 'সঠিক তথ্য প্রদান করুন, তাহলে অ্যাকাউন্ট যোগ হবে।',
    max_accounts_per_user: 0,
    max_withdraw_amount: 50000,
    charge_note: 'দ্রুত ও নিরাপদ পেমেন্ট'
  },
  {
    id: 'method-nagad',
    key: 'Nagad',
    name_bn: 'নগদ',
    name_en: 'Nagad',
    tagline: 'ডিজিটাল লেনদেন সবার জন্য',
    subtitle: 'নগদ নাম্বারে',
    icon_key: 'nagad',
    brand_color: '#F26522',
    is_enabled: true,
    allow_add_account: true,
    show_in_withdraw: true,
    sort_order: 2,
    category: 'mfs',
    number_label: 'নগদ নম্বর লিখুন (১১ সংখ্যা)',
    number_placeholder: '017XXXXXXXX',
    holder_label: 'অ্যাকাউন্টের নাম লিখুন',
    holder_placeholder: 'যেমন: আপনার পূর্ণ নাম',
    min_digits: 11,
    max_digits: 11,
    digits_only: true,
    sub_types: ['পার্সোনাল', 'এজেন্ট', 'মার্চেন্ট'],
    show_agent_checkbox: true,
    agent_checkbox_label: 'এজেন্ট (পার্সোনাল এজেন্ট)',
    require_bank_fields: false,
    instruction_title: 'নগদ নম্বরটি লিখুন এবং সঠিক তথ্য দিয়ে যাচাই করুন।',
    instruction_note: 'সঠিক তথ্য প্রদান করুন, তাহলে অ্যাকাউন্ট যোগ হবে।',
    max_accounts_per_user: 0,
    max_withdraw_amount: 50000,
    charge_note: 'ইনস্ট্যান্ট পেআউট'
  },
  {
    id: 'method-rocket',
    key: 'Rocket',
    name_bn: 'রকেট',
    name_en: 'Rocket',
    tagline: 'ডাচ-বাংলা ব্যাংক মোবাইল ব্যাংকিং',
    subtitle: 'রকেট নাম্বারে',
    icon_key: 'rocket',
    brand_color: '#8C3494',
    is_enabled: true,
    allow_add_account: true,
    show_in_withdraw: true,
    sort_order: 3,
    category: 'mfs',
    number_label: 'রকেট নম্বর লিখুন (১১ বা ১২ সংখ্যা)',
    number_placeholder: '017XXXXXXXX',
    holder_label: 'অ্যাকাউন্টের নাম লিখুন',
    holder_placeholder: 'যেমন: আপনার পূর্ণ নাম',
    min_digits: 11,
    max_digits: 12,
    digits_only: true,
    sub_types: ['পার্সোনাল', 'এজেন্ট'],
    show_agent_checkbox: false,
    agent_checkbox_label: 'এজেন্ট অ্যাকাউন্ট',
    require_bank_fields: false,
    instruction_title: 'রকেট নম্বরটি লিখুন (১১ অথবা ১২ ডিজিট চেক ডিজিটসহ)।',
    instruction_note: 'সঠিক তথ্য প্রদান করুন, তাহলে অ্যাকাউন্ট যোগ হবে।',
    max_accounts_per_user: 0,
    max_withdraw_amount: 50000
  },
  {
    id: 'method-mcash',
    key: 'mCash',
    name_bn: 'এমক্যাশ',
    name_en: 'mCash',
    tagline: 'ইসলামী ব্যাংক মোবাইল ব্যাংকিং',
    subtitle: 'এমক্যাশ নাম্বারে',
    icon_key: 'mcash',
    brand_color: '#D91B24',
    is_enabled: true,
    allow_add_account: true,
    show_in_withdraw: true,
    sort_order: 4,
    category: 'mfs',
    number_label: 'এমক্যাশ নম্বর লিখুন (১১ সংখ্যা)',
    number_placeholder: '017XXXXXXXX',
    holder_label: 'অ্যাকাউন্টের নাম লিখুন',
    holder_placeholder: 'যেমন: আপনার পূর্ণ নাম',
    min_digits: 11,
    max_digits: 11,
    digits_only: true,
    sub_types: ['পার্সোনাল', 'এজেন্ট'],
    show_agent_checkbox: false,
    agent_checkbox_label: 'এজেন্ট অ্যাকাউন্ট',
    require_bank_fields: false,
    instruction_title: 'এমক্যাশ নম্বরটি লিখুন এবং সঠিক তথ্য দিয়ে যাচাই করুন।',
    instruction_note: 'সঠিক তথ্য প্রদান করুন, তাহলে অ্যাকাউন্ট যোগ হবে।',
    max_accounts_per_user: 0,
    max_withdraw_amount: 50000
  },
  {
    id: 'method-cellfin',
    key: 'CellFin',
    name_bn: 'সেলফিন',
    name_en: 'CellFin',
    tagline: 'ইসলামী ব্যাংক ডিজিটাল অ্যাপ',
    subtitle: 'সেলফিন নাম্বারে',
    icon_key: 'cellfin',
    brand_color: '#00897B',
    is_enabled: true,
    allow_add_account: true,
    show_in_withdraw: true,
    sort_order: 5,
    category: 'mfs',
    number_label: 'সেলফিন নম্বর লিখুন (১১ সংখ্যা)',
    number_placeholder: '017XXXXXXXX',
    holder_label: 'অ্যাকাউন্টের নাম লিখুন',
    holder_placeholder: 'যেমন: আপনার পূর্ণ নাম',
    min_digits: 11,
    max_digits: 11,
    digits_only: true,
    sub_types: ['পার্সোনাল'],
    show_agent_checkbox: false,
    agent_checkbox_label: 'এজেন্ট অ্যাকাউন্ট',
    require_bank_fields: false,
    instruction_title: 'আপনার সেলফিন নিবন্ধিত মোবাইল নম্বর ও নাম লিখুন।',
    instruction_note: 'সঠিক তথ্য প্রদান করুন, তাহলে অ্যাকাউন্ট যোগ হবে।',
    max_accounts_per_user: 0,
    max_withdraw_amount: 50000
  },
  {
    id: 'method-upay',
    key: 'Upay',
    name_bn: 'উপায়',
    name_en: 'Upay',
    tagline: 'ইউনাইটেড কমার্শিয়াল ব্যাংক',
    subtitle: 'উপায় নাম্বারে',
    icon_key: 'upay',
    brand_color: '#0066B3',
    is_enabled: true,
    allow_add_account: true,
    show_in_withdraw: true,
    sort_order: 6,
    category: 'mfs',
    number_label: 'উপায় নম্বর লিখুন (১১ সংখ্যা)',
    number_placeholder: '017XXXXXXXX',
    holder_label: 'অ্যাকাউন্টের নাম লিখুন',
    holder_placeholder: 'যেমন: আপনার পূর্ণ নাম',
    min_digits: 11,
    max_digits: 11,
    digits_only: true,
    sub_types: ['পার্সোনাল', 'এজেন্ট'],
    show_agent_checkbox: false,
    agent_checkbox_label: 'এজেন্ট অ্যাকাউন্ট',
    require_bank_fields: false,
    instruction_title: 'উপায় নম্বরটি লিখুন এবং সঠিক তথ্য দিয়ে যাচাই করুন।',
    instruction_note: 'সঠিক তথ্য প্রদান করুন, তাহলে অ্যাকাউন্ট যোগ হবে।',
    max_accounts_per_user: 0,
    max_withdraw_amount: 50000
  },
  {
    id: 'method-bank',
    key: 'Bank',
    name_bn: 'ব্যাংক',
    name_en: 'Bank Transfer',
    tagline: 'সরাসরি ব্যাংক ট্রান্সফার (BEFTN / NPSB)',
    subtitle: 'সরাসরি ব্যাংক অ্যাকাউন্ট',
    icon_key: 'bank',
    brand_color: '#0A58CA',
    is_enabled: true,
    allow_add_account: true,
    show_in_withdraw: true,
    sort_order: 7,
    category: 'bank',
    number_label: 'ব্যাংক অ্যাকাউন্ট নম্বর লিখুন',
    number_placeholder: 'যেমন: 20501234567890',
    holder_label: 'অ্যাকাউন্ট হোল্ডারের নাম',
    holder_placeholder: 'ব্যাংক অ্যাকাউন্ট অনুযায়ী পূর্ণ নাম',
    min_digits: 8,
    max_digits: 24,
    digits_only: false,
    sub_types: ['সেভিংস', 'কারেন্ট'],
    show_agent_checkbox: false,
    agent_checkbox_label: '',
    require_bank_fields: true,
    bank_list: [
      'Islami Bank Bangladesh PLC',
      'Dutch-Bangla Bank (DBBL)',
      'City Bank PLC',
      'BRAC Bank PLC',
      'Sonali Bank PLC',
      'Eastern Bank PLC (EBL)',
      'Pubali Bank PLC',
      'Prime Bank PLC',
      'United Commercial Bank (UCB)',
      'Bank Asia PLC'
    ],
    instruction_title: 'সঠিক ব্যাংকের নাম, শাখা এবং অ্যাকাউন্ট নম্বর প্রদান করুন।',
    instruction_note: 'ব্যাংকের তথ্য সঠিক হলে সরাসরি ব্যাংকে টাকা উত্তোলন করতে পারবেন।',
    max_accounts_per_user: 0,
    min_withdraw_amount: 500,
    max_withdraw_amount: 200000
  }
];

export const DEFAULT_GLOBAL_ADD_ACCOUNT_SETTINGS: GlobalAddAccountSettings = {
  page_title: 'অ্যাড একাউন্ট',
  page_subtitle: 'আপনার পছন্দের পেমেন্ট মাধ্যম নির্বাচন করুন এবং অ্যাকাউন্ট যোগ করুন।',
  require_biometric_on_add: false,
  allow_edit_account: true,
  allow_delete_account: true,
  global_notice: 'টাকা উত্তোলনের আগে আপনার পেমেন্ট মাধ্যমটি সঠিক তথ্য দিয়ে যুক্ত করে নিন। সংরক্ষিত অ্যাকাউন্ট যেকোনো সময় আপডেট বা মুছে ফেলা যাবে।',
  methods: DEFAULT_ADD_ACCOUNT_METHODS,
  updated_at: new Date().toISOString()
};

const DB_ROW_ID = 'add_account_options';
const LOCAL_CACHE_KEY = 'bexo_add_account_options_cache_v1';
let sessionCache: GlobalAddAccountSettings | null = null;

function broadcastOptionsUpdate(updated?: GlobalAddAccountSettings) {
  sessionCache = updated || null;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bexo_add_account_options_updated', { detail: updated }));
  }
}

function normalizeMethod(raw: any, index: number): AddAccountMethodOption {
  const key = String(raw?.key || raw?.name_en || raw?.name_bn || `Method${index + 1}`).trim();
  const isBank = String(raw?.category || '').toLowerCase() === 'bank' || key.toLowerCase() === 'bank' || Boolean(raw?.require_bank_fields);
  return {
    id: String(raw?.id || `method-${key.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${index}`),
    key,
    name_bn: String(raw?.name_bn || key),
    name_en: String(raw?.name_en || key),
    tagline: String(raw?.tagline || 'দ্রুত ও নিরাপদ পেমেন্ট মাধ্যম'),
    subtitle: String(raw?.subtitle || `${String(raw?.name_bn || key)} নাম্বারে`),
    icon_key: String(raw?.icon_key || key.toLowerCase()),
    brand_color: String(raw?.brand_color || '#0A58CA'),
    logo_url: raw?.logo_url ? String(raw.logo_url) : undefined,
    is_enabled: raw?.is_enabled !== false,
    allow_add_account: raw?.allow_add_account !== false,
    show_in_withdraw: raw?.show_in_withdraw !== false,
    sort_order: typeof raw?.sort_order === 'number' ? raw.sort_order : index + 1,
    category: (['mfs', 'bank', 'international', 'other'].includes(raw?.category) ? raw.category : isBank ? 'bank' : 'mfs') as AddAccountMethodCategory,
    number_label: String(raw?.number_label || `${String(raw?.name_bn || key)} নম্বর লিখুন`),
    number_placeholder: String(raw?.number_placeholder || (isBank ? 'অ্যাকাউন্ট নম্বর লিখুন' : '017XXXXXXXX')),
    holder_label: String(raw?.holder_label || 'অ্যাকাউন্টের নাম লিখুন'),
    holder_placeholder: String(raw?.holder_placeholder || 'অ্যাকাউন্ট হোল্ডারের নাম'),
    min_digits: Number.isFinite(Number(raw?.min_digits)) ? Math.max(3, Number(raw.min_digits)) : isBank ? 8 : 11,
    max_digits: Number.isFinite(Number(raw?.max_digits)) ? Math.max(4, Number(raw.max_digits)) : isBank ? 24 : 13,
    digits_only: raw?.digits_only !== undefined ? Boolean(raw.digits_only) : !isBank,
    sub_types: Array.isArray(raw?.sub_types) ? raw.sub_types.map((s: any) => String(s).trim()).filter(Boolean) : [],
    show_agent_checkbox: Boolean(raw?.show_agent_checkbox),
    agent_checkbox_label: String(raw?.agent_checkbox_label || 'এজেন্ট (পার্সোনাল এজেন্ট)'),
    require_bank_fields: isBank || Boolean(raw?.require_bank_fields),
    bank_list: Array.isArray(raw?.bank_list) ? raw.bank_list.map((b: any) => String(b).trim()).filter(Boolean) : undefined,
    extra_field_label: raw?.extra_field_label ? String(raw.extra_field_label) : '',
    extra_field_placeholder: raw?.extra_field_placeholder ? String(raw.extra_field_placeholder) : '',
    extra_field_required: Boolean(raw?.extra_field_required),
    instruction_title: String(raw?.instruction_title || `${String(raw?.name_bn || key)} অ্যাকাউন্টের সঠিক তথ্য দিয়ে যাচাই করুন।`),
    instruction_note: String(raw?.instruction_note || 'সঠিক তথ্য প্রদান করুন, তাহলে অ্যাকাউন্ট যোগ হবে।'),
    max_accounts_per_user: Number.isFinite(Number(raw?.max_accounts_per_user)) ? Math.max(0, Number(raw.max_accounts_per_user)) : 0,
    min_withdraw_amount: raw?.min_withdraw_amount !== undefined && raw?.min_withdraw_amount !== '' ? Number(raw.min_withdraw_amount) : undefined,
    max_withdraw_amount: raw?.max_withdraw_amount !== undefined && raw?.max_withdraw_amount !== '' ? Number(raw.max_withdraw_amount) : undefined,
    charge_note: raw?.charge_note ? String(raw.charge_note) : ''
  };
}

export function normalizeGlobalAddAccountSettings(raw: any): GlobalAddAccountSettings {
  const methodsRaw = Array.isArray(raw?.methods) && raw.methods.length > 0
    ? raw.methods
    : DEFAULT_ADD_ACCOUNT_METHODS;

  const methods = methodsRaw
    .map((m: any, idx: number) => normalizeMethod(m, idx))
    .sort((a: AddAccountMethodOption, b: AddAccountMethodOption) => a.sort_order - b.sort_order);

  return {
    page_title: String(raw?.page_title || DEFAULT_GLOBAL_ADD_ACCOUNT_SETTINGS.page_title),
    page_subtitle: String(raw?.page_subtitle || DEFAULT_GLOBAL_ADD_ACCOUNT_SETTINGS.page_subtitle),
    require_biometric_on_add: Boolean(raw?.require_biometric_on_add),
    allow_edit_account: raw?.allow_edit_account !== false,
    allow_delete_account: raw?.allow_delete_account !== false,
    global_notice: String(raw?.global_notice || DEFAULT_GLOBAL_ADD_ACCOUNT_SETTINGS.global_notice),
    methods,
    updated_at: raw?.updated_at || new Date().toISOString()
  };
}

export async function getGlobalAddAccountSettings(forceRefresh = false): Promise<GlobalAddAccountSettings> {
  if (sessionCache && !forceRefresh) {
    return sessionCache;
  }

  let localFallback: GlobalAddAccountSettings | null = null;
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(LOCAL_CACHE_KEY);
      if (raw) localFallback = normalizeGlobalAddAccountSettings(JSON.parse(raw));
    } catch {
      // ignore
    }
  }

  const runFetch = async () => {
    try {
      const data = await getBatchedVideoSettingRow(DB_ROW_ID, forceRefresh);

      if (data && data.premium_group_url) {
        const parsed = JSON.parse(data.premium_group_url);
        const normalized = normalizeGlobalAddAccountSettings({
          ...parsed,
          updated_at: data.updated_at || parsed.updated_at
        });
        sessionCache = normalized;
        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(normalized));
          } catch {}
        }
        return normalized;
      }
    } catch (err) {
      console.warn('Add Account options fetch fallback:', err);
    }

    const result = localFallback || normalizeGlobalAddAccountSettings(DEFAULT_GLOBAL_ADD_ACCOUNT_SETTINGS);
    sessionCache = result;
    return result;
  };

  if (forceRefresh) {
    return runFetch();
  }

  return dedupeInFlight('global_add_account_options', runFetch);
}

export async function saveGlobalAddAccountSettings(
  settings: GlobalAddAccountSettings
): Promise<GlobalAddAccountSettings> {
  const normalized = normalizeGlobalAddAccountSettings({
    ...settings,
    updated_at: new Date().toISOString()
  });

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(normalized));
    } catch {}
  }

  const payload = JSON.stringify(normalized);
  const enabledCount = normalized.methods.filter(m => m.is_enabled).length;
  const { error } = await supabase.from('video_settings').upsert({
    id: DB_ROW_ID,
    youtube_url: 'add_account_options_config',
    premium_group_url: payload,
    premium_price: enabledCount,
    updated_at: normalized.updated_at
  });

  if (error) {
    console.error('Failed to save Add Account options to Supabase:', error);
    throw error;
  }

  await upsertVideoSettingInBatchCache({
    id: DB_ROW_ID,
    youtube_url: 'add_account_options_config',
    premium_group_url: payload,
    premium_price: enabledCount,
    updated_at: normalized.updated_at || new Date().toISOString(),
  });

  broadcastOptionsUpdate(normalized);
  return normalized;
}

export function findMethodOption(
  methods: AddAccountMethodOption[],
  accountTypeOrKey: string
): AddAccountMethodOption | undefined {
  const lower = (accountTypeOrKey || '').trim().toLowerCase();
  if (!lower) return undefined;
  return methods.find(
    m =>
      m.key.toLowerCase() === lower ||
      m.id.toLowerCase() === lower ||
      m.name_en.toLowerCase() === lower ||
      m.name_bn.toLowerCase() === lower
  );
}
