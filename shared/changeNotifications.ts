/**
 * Shared Unified Change Notification Registry for BexoBD.
 * Used identically by:
 *   - Client (`src/lib/adminEmailService.ts`, `src/lib/changeNotificationService.ts`)
 *   - Cloudflare Worker (`worker/index.ts`)
 *   - Express Server (`server.ts`)
 *
 * Security rule: Never include passwords, PINs, OTPs, backup codes, tokens,
 * or full phone/payout account numbers in any generated message or template.
 */

export const CHANGE_NOTIFICATION_SUPPORT_EMAIL = 'support@bexobd.online';
export const CHANGE_NOTIFICATION_SUPPORT_URL = 'https://www.bexobd.online/support';
export const CHANGE_NOTIFICATION_SECURITY_URL = 'https://www.bexobd.online/dashboard/settings/profile/security';
export const CHANGE_NOTIFICATION_FORGOT_PW_URL = 'https://www.bexobd.online/forgot-password';
export const CHANGE_NOTIFICATION_SUPPORT_CONTACT = 'support@bexobd.online (https://www.bexobd.online/support)';

export type ChangeNotificationEventType =
  | 'password_changed'
  | 'email_changed'
  | 'phone_changed'
  | 'profile_updated'
  | 'payout_account_changed'
  | 'withdraw_pin_changed'
  | 'passkey_changed'
  | 'new_device_login'
  | 'account_status_changed'
  | 'notification_prefs_changed';

export const ALL_CHANGE_EVENT_TYPES: readonly ChangeNotificationEventType[] = [
  'password_changed',
  'email_changed',
  'phone_changed',
  'profile_updated',
  'payout_account_changed',
  'withdraw_pin_changed',
  'passkey_changed',
  'new_device_login',
  'account_status_changed',
  'notification_prefs_changed',
] as const;

export interface ChangeTemplateDefinition {
  id: string;
  eventType: ChangeNotificationEventType;
  name: string;
  category: 'account' | 'order' | 'payment' | 'custom';
  description: string;
  subject: string;
  body: string;
  isBuiltIn: true;
  updatedAt: string;
}

export interface ChangeTemplatePlaceholderValues {
  customer_name: string;
  customer_email: string;
  change_type: string;
  change_summary: string;
  event_time: string;
  ip_address: string;
  device_info: string;
  support_contact: string;
}

export interface ChangeEventMetadataInput {
  action?: string;
  fields?: string[];
  oldEmail?: string;
  newEmail?: string;
  oldPhone?: string;
  newPhone?: string;
  method?: string;
  accountNumber?: string;
  newStatus?: string;
  oldStatus?: string;
  newRole?: string;
  oldRole?: string;
  deviceName?: string;
  section?: string;
  changedPrefs?: string[];
}

export interface RenderedChangeNotification {
  eventType: ChangeNotificationEventType;
  templateId: string;
  changeTypeLabel: string;
  emailSubject: string;
  emailBody: string;
  inAppTitle: string;
  inAppBody: string;
  inAppType: string;
  inAppSeverity: 'info' | 'important' | 'warning' | 'alert';
  inAppUrl: string;
  entityType: string;
  defaultSenderName: string;
  placeholders: ChangeTemplatePlaceholderValues;
}

export const CHANGE_FIELD_LABELS_BN: Record<string, string> = {
  personal_name: 'ব্যক্তিগত নাম',
  mobile_number: 'মোবাইল নম্বর',
  whatsapp_number: 'হোয়াটসঅ্যাপ নম্বর',
  business_name: 'ব্যবসার নাম',
  facebook_page: 'ফেসবুক পেজ',
  facebook_url: 'ফেসবুক লিংক',
  business_description: 'ব্যবসার বিবরণ',
  district: 'জেলা',
  thana: 'থানা/উপজেলা',
  union_area: 'ইউনিয়ন/এলাকা',
  address: 'ঠিকানা',
  avatar_url: 'প্রোফাইল ছবি',
  email: 'ইমেইল ঠিকানা',
  order_updates: 'অর্ডার আপডেট',
  balance_payout: 'ব্যালেন্স ও পেআউট',
  product_announcements: 'প্রোডাক্ট ঘোষণা',
  marketing_promos: 'প্রোমোশন ও অফার',
};

const SECURITY_GUIDANCE_BN =
  'আপনি নিজে এই পরিবর্তনটি না করে থাকলে অনুগ্রহ করে এখনই পাসওয়ার্ড পরিবর্তন করে আপনার অ্যাকাউন্ট সুরক্ষিত করুন (https://www.bexobd.online/forgot-password) এবং অবিলম্বে আমাদের সাপোর্ট টিমের সাথে যোগাযোগ করুন: {{support_contact}}';

export const CHANGE_NOTIFICATION_TEMPLATES: ChangeTemplateDefinition[] = [
  {
    id: 'change_password',
    eventType: 'password_changed',
    name: 'পরিবর্তন সতর্কতা: পাসওয়ার্ড পরিবর্তন (Password Changed)',
    category: 'account',
    description: 'ইউজার পাসওয়ার্ড পরিবর্তন বা রিসেট করলে স্বয়ংক্রিয় নিরাপত্তা ইমেইল।',
    subject: 'নিরাপত্তা সতর্কতা: আপনার BexoBD পাসওয়ার্ড পরিবর্তিত হয়েছে',
    body: [
      'আসসালামু আলাইকুম {{customer_name}},',
      '',
      'আপনার BexoBD অ্যাকাউন্টের পাসওয়ার্ড সফলভাবে পরিবর্তন বা রিসেট করা হয়েছে।',
      '',
      'পরিবর্তনের ধরন: {{change_type}}',
      'বিস্তারিত: {{change_summary}}',
      'সময়: {{event_time}}',
      'IP ঠিকানা: {{ip_address}}',
      'ডিভাইস / ব্রাউজার: {{device_info}}',
      '',
      SECURITY_GUIDANCE_BN,
      '',
      'নিরাপত্তা সেটিংস দেখুন: https://www.bexobd.online/dashboard/settings/profile/security',
      '',
      'ধন্যবাদান্তে,',
      'BexoBD Security টিম',
    ].join('\n'),
    isBuiltIn: true,
    updatedAt: '2026-12-23T00:00:00.000Z',
  },
  {
    id: 'change_email',
    eventType: 'email_changed',
    name: 'পরিবর্তন সতর্কতা: ইমেইল ঠিকানা পরিবর্তন (Email Changed)',
    category: 'account',
    description: 'ইমেইল পরিবর্তন সম্পন্ন হলে পুরনো ও নতুন উভয় ইমেইলে নিরাপত্তা নোটিফিকেশন।',
    subject: 'নিরাপত্তা সতর্কতা: আপনার BexoBD ইমেইল ঠিকানা পরিবর্তিত হয়েছে',
    body: [
      'আসসালামু আলাইকুম {{customer_name}},',
      '',
      'আপনার BexoBD অ্যাকাউন্টের ইমেইল ঠিকানা পরিবর্তন করা হয়েছে।',
      '',
      'পরিবর্তনের ধরন: {{change_type}}',
      'বিস্তারিত: {{change_summary}}',
      'সময়: {{event_time}}',
      'IP ঠিকানা: {{ip_address}}',
      'ডিভাইস / ব্রাউজার: {{device_info}}',
      '',
      SECURITY_GUIDANCE_BN,
      '',
      'ধন্যবাদান্তে,',
      'BexoBD Security টিম',
    ].join('\n'),
    isBuiltIn: true,
    updatedAt: '2026-12-23T00:00:00.000Z',
  },
  {
    id: 'change_phone',
    eventType: 'phone_changed',
    name: 'পরিবর্তন সতর্কতা: মোবাইল নম্বর পরিবর্তন (Phone Changed)',
    category: 'account',
    description: 'ইউজার মোবাইল বা হোয়াটসঅ্যাপ নম্বর পরিবর্তন করলে স্বয়ংক্রিয় নিরাপত্তা ইমেইল (মাস্কড নম্বরসহ)।',
    subject: 'অ্যাকাউন্ট আপডেট: আপনার BexoBD মোবাইল নম্বর পরিবর্তিত হয়েছে',
    body: [
      'আসসালামু আলাইকুম {{customer_name}},',
      '',
      'আপনার BexoBD অ্যাকাউন্টের মোবাইল নম্বর সফলভাবে আপডেট করা হয়েছে।',
      '',
      'পরিবর্তনের ধরন: {{change_type}}',
      'বিস্তারিত: {{change_summary}}',
      'সময়: {{event_time}}',
      'IP ঠিকানা: {{ip_address}}',
      'ডিভাইস / ব্রাউজার: {{device_info}}',
      '',
      SECURITY_GUIDANCE_BN,
      '',
      'ধন্যবাদান্তে,',
      'BexoBD Security টিম',
    ].join('\n'),
    isBuiltIn: true,
    updatedAt: '2026-12-23T00:00:00.000Z',
  },
  {
    id: 'change_profile',
    eventType: 'profile_updated',
    name: 'পরিবর্তন সতর্কতা: প্রোফাইল তথ্য আপডেট (Profile Updated)',
    category: 'account',
    description: 'নাম, ব্যবসার নাম, ঠিকানা বা প্রোফাইল ছবি পরিবর্তনের সারসংক্ষেপ ইমেইল।',
    subject: 'অ্যাকাউন্ট আপডেট: আপনার BexoBD প্রোফাইল তথ্য পরিবর্তিত হয়েছে',
    body: [
      'আসসালামু আলাইকুম {{customer_name}},',
      '',
      'আপনার BexoBD অ্যাকাউন্টের প্রোফাইল তথ্য আপডেট করা হয়েছে।',
      '',
      'পরিবর্তনের ধরন: {{change_type}}',
      'পরিবর্তিত তথ্যসমূহ: {{change_summary}}',
      'সময়: {{event_time}}',
      'IP ঠিকানা: {{ip_address}}',
      'ডিভাইস / ব্রাউজার: {{device_info}}',
      '',
      'আপনি নিজে এই পরিবর্তনটি না করে থাকলে অনুগ্রহ করে আপনার অ্যাকাউন্ট সুরক্ষিত করুন এবং আমাদের সাপোর্টে যোগাযোগ করুন: {{support_contact}}',
      '',
      'ধন্যবাদান্তে,',
      'টিম BexoBD',
    ].join('\n'),
    isBuiltIn: true,
    updatedAt: '2026-12-23T00:00:00.000Z',
  },
  {
    id: 'change_payout_account',
    eventType: 'payout_account_changed',
    name: 'পরিবর্তন সতর্কতা: পেআউট অ্যাকাউন্ট পরিবর্তন (Payout Account Changed)',
    category: 'payment',
    description: 'বিকাশ, নগদ, রকেট বা ব্যাংক পেআউট অ্যাকাউন্ট যুক্ত/পরিবর্তন/প্রাইমারি/মুছে ফেলার সতর্কতা।',
    subject: 'গুরুত্বপূর্ণ সতর্কতা: আপনার BexoBD পেআউট অ্যাকাউন্ট পরিবর্তিত হয়েছে',
    body: [
      'আসসালামু আলাইকুম {{customer_name}},',
      '',
      'আপনার BexoBD অ্যাকাউন্টের পেআউট / টাকা উত্তোলনের অ্যাকাউন্ট তথ্যে পরিবর্তন করা হয়েছে।',
      '',
      'পরিবর্তনের ধরন: {{change_type}}',
      'বিস্তারিত: {{change_summary}}',
      'সময়: {{event_time}}',
      'IP ঠিকানা: {{ip_address}}',
      'ডিভাইস / ব্রাউজার: {{device_info}}',
      '',
      SECURITY_GUIDANCE_BN,
      '',
      'ধন্যবাদান্তে,',
      'BexoBD Security টিম',
    ].join('\n'),
    isBuiltIn: true,
    updatedAt: '2026-12-23T00:00:00.000Z',
  },
  {
    id: 'change_withdraw_pin',
    eventType: 'withdraw_pin_changed',
    name: 'পরিবর্তন সতর্কতা: উত্তোলন পিন পরিবর্তন (Withdraw PIN Changed)',
    category: 'payment',
    description: 'উইথড্র পিন সেট, পরিবর্তন বা রিসেট হলে নিরাপত্তা সতর্কতা ইমেইল (পিন কখনো দেখানো হয় না)।',
    subject: 'নিরাপত্তা সতর্কতা: আপনার BexoBD উত্তোলন পিন পরিবর্তিত হয়েছে',
    body: [
      'আসসালামু আলাইকুম {{customer_name}},',
      '',
      'আপনার BexoBD অ্যাকাউন্টের টাকা উত্তোলনের (Withdraw) নিরাপত্তা পিন আপডেট করা হয়েছে।',
      '',
      'পরিবর্তনের ধরন: {{change_type}}',
      'বিস্তারিত: {{change_summary}}',
      'সময়: {{event_time}}',
      'IP ঠিকানা: {{ip_address}}',
      'ডিভাইস / ব্রাউজার: {{device_info}}',
      '',
      SECURITY_GUIDANCE_BN,
      '',
      'ধন্যবাদান্তে,',
      'BexoBD Security টিম',
    ].join('\n'),
    isBuiltIn: true,
    updatedAt: '2026-12-23T00:00:00.000Z',
  },
  {
    id: 'change_passkey',
    eventType: 'passkey_changed',
    name: 'পরিবর্তন সতর্কতা: পাসকি / বায়োমেট্রিক পরিবর্তন (Passkey Changed)',
    category: 'account',
    description: 'পাসকি যুক্ত, বাতিল, চালু/বন্ধ, ব্যাকআপ কোড তৈরি বা রিকভারি অনুরোধের নিরাপত্তা ইমেইল।',
    subject: 'নিরাপত্তা সতর্কতা: আপনার BexoBD পাসকি / বায়োমেট্রিক সেটিংস পরিবর্তিত হয়েছে',
    body: [
      'আসসালামু আলাইকুম {{customer_name}},',
      '',
      'আপনার BexoBD অ্যাকাউন্টের পাসকি / বায়োমেট্রিক নিরাপত্তা সেটিংসে পরিবর্তন হয়েছে।',
      '',
      'পরিবর্তনের ধরন: {{change_type}}',
      'বিস্তারিত: {{change_summary}}',
      'সময়: {{event_time}}',
      'IP ঠিকানা: {{ip_address}}',
      'ডিভাইস / ব্রাউজার: {{device_info}}',
      '',
      SECURITY_GUIDANCE_BN,
      '',
      'ধন্যবাদান্তে,',
      'BexoBD Security টিম',
    ].join('\n'),
    isBuiltIn: true,
    updatedAt: '2026-12-23T00:00:00.000Z',
  },
  {
    id: 'change_new_login',
    eventType: 'new_device_login',
    name: 'পরিবর্তন সতর্কতা: নতুন ডিভাইস / IP লগইন (New Device Login)',
    category: 'account',
    description: 'নতুন ডিভাইস বা নতুন IP ঠিকানা থেকে সফল লগইনের নিরাপত্তা সতর্কতা।',
    subject: 'নিরাপত্তা সতর্কতা: নতুন ডিভাইস বা IP থেকে BexoBD অ্যাকাউন্টে লগইন',
    body: [
      'আসসালামু আলাইকুম {{customer_name}},',
      '',
      'আপনার BexoBD অ্যাকাউন্টে একটি নতুন ডিভাইস অথবা নতুন IP ঠিকানা থেকে লগইন শনাক্ত হয়েছে।',
      '',
      'পরিবর্তনের ধরন: {{change_type}}',
      'বিস্তারিত: {{change_summary}}',
      'সময়: {{event_time}}',
      'IP ঠিকানা: {{ip_address}}',
      'ডিভাইস / ব্রাউজার: {{device_info}}',
      '',
      SECURITY_GUIDANCE_BN,
      '',
      'ধন্যবাদান্তে,',
      'BexoBD Security টিম',
    ].join('\n'),
    isBuiltIn: true,
    updatedAt: '2026-12-23T00:00:00.000Z',
  },
  {
    id: 'change_account_status',
    eventType: 'account_status_changed',
    name: 'পরিবর্তন সতর্কতা: অ্যাকাউন্ট স্ট্যাটাস / রোল পরিবর্তন (Account Status Changed)',
    category: 'account',
    description: 'অ্যাডমিন কর্তৃক অ্যাকাউন্ট সাসপেন্ড, পুনরায় চালু, ব্যান বা রোল পরিবর্তনের নোটিফিকেশন।',
    subject: 'গুরুত্বপূর্ণ বিজ্ঞপ্তি: আপনার BexoBD অ্যাকাউন্টের স্ট্যাটাস/রোল পরিবর্তিত হয়েছে',
    body: [
      'আসসালামু আলাইকুম {{customer_name}},',
      '',
      'আপনার BexoBD অ্যাকাউন্টে একটি প্রশাসনিক পরিবর্তন সম্পন্ন হয়েছে।',
      '',
      'পরিবর্তনের ধরন: {{change_type}}',
      'বিস্তারিত: {{change_summary}}',
      'সময়: {{event_time}}',
      'IP ঠিকানা: {{ip_address}}',
      'ডিভাইস / ব্রাউজার: {{device_info}}',
      '',
      'এ বিষয়ে কোনো প্রশ্ন বা আপত্তি থাকলে অনুগ্রহ করে আমাদের সাপোর্ট টিমের সাথে যোগাযোগ করুন: {{support_contact}}',
      '',
      'ধন্যবাদান্তে,',
      'টিম BexoBD',
    ].join('\n'),
    isBuiltIn: true,
    updatedAt: '2026-12-23T00:00:00.000Z',
  },
  {
    id: 'change_notification_prefs',
    eventType: 'notification_prefs_changed',
    name: 'পরিবর্তন সতর্কতা: নোটিফিকেশন পছন্দ আপডেট (Notification Preferences)',
    category: 'account',
    description: 'ইউজার তার নোটিফিকেশন সেটিংস পরিবর্তন করলে নিশ্চিতকরণ বার্তা।',
    subject: 'অ্যাকাউন্ট আপডেট: আপনার নোটিফিকেশন সেটিংস পরিবর্তিত হয়েছে',
    body: [
      'আসসালামু আলাইকুম {{customer_name}},',
      '',
      'আপনার BexoBD অ্যাকাউন্টের নোটিফিকেশন পছন্দসমূহ সফলভাবে আপডেট করা হয়েছে।',
      '',
      'পরিবর্তনের ধরন: {{change_type}}',
      'বিস্তারিত: {{change_summary}}',
      'সময়: {{event_time}}',
      'IP ঠিকানা: {{ip_address}}',
      'ডিভাইস / ব্রাউজার: {{device_info}}',
      '',
      'আপনি নিজে এই পরিবর্তনটি না করে থাকলে অনুগ্রহ করে সাপোর্টে যোগাযোগ করুন: {{support_contact}}',
      '',
      'ধন্যবাদান্তে,',
      'টিম BexoBD',
    ].join('\n'),
    isBuiltIn: true,
    updatedAt: '2026-12-23T00:00:00.000Z',
  },
];

export const CHANGE_TEMPLATE_BY_EVENT: Record<ChangeNotificationEventType, ChangeTemplateDefinition> =
  CHANGE_NOTIFICATION_TEMPLATES.reduce((acc, tpl) => {
    acc[tpl.eventType] = tpl;
    return acc;
  }, {} as Record<ChangeNotificationEventType, ChangeTemplateDefinition>);

export function isValidChangeEventType(value: unknown): value is ChangeNotificationEventType {
  return typeof value === 'string' && (ALL_CHANGE_EVENT_TYPES as readonly string[]).includes(value);
}

export function maskPhoneValue(raw?: string | null): string {
  const clean = String(raw || '').replace(/[^\d+]/g, '').trim();
  if (!clean) return '—';
  if (clean.length <= 4) return '****';
  if (clean.length <= 7) return `${clean.slice(0, 2)}***${clean.slice(-2)}`;
  return `${clean.slice(0, 3)}${'*'.repeat(Math.min(6, clean.length - 7))}${clean.slice(-4)}`;
}

export function maskAccountValue(raw?: string | null): string {
  const clean = String(raw || '').replace(/\s+/g, '').trim();
  if (!clean) return '—';
  if (clean.length <= 4) return '****';
  if (/^\+?\d{10,14}$/.test(clean)) {
    return maskPhoneValue(clean);
  }
  return `${'*'.repeat(Math.min(8, clean.length - 4))}${clean.slice(-4)}`;
}

export function maskEmailValue(raw?: string | null): string {
  const clean = String(raw || '').trim().toLowerCase();
  const atIdx = clean.indexOf('@');
  if (atIdx <= 0) return '—';
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx + 1);
  const prefix = local.length <= 2 ? local[0] || '*' : local.slice(0, 2);
  return `${prefix}***@${domain}`;
}

export function parseDeviceInfo(userAgent?: string | null): string {
  const ua = String(userAgent || '').trim();
  if (!ua) return 'অজানা ডিভাইস';

  let browser = 'ব্রাউজার';
  if (/Edg\//i.test(ua)) browser = 'Microsoft Edge';
  else if (/OPR\//i.test(ua) || /Opera/i.test(ua)) browser = 'Opera';
  else if (/SamsungBrowser/i.test(ua)) browser = 'Samsung Internet';
  else if (/Firefox\//i.test(ua) || /FxiOS/i.test(ua)) browser = 'Firefox';
  else if (/Chrome\//i.test(ua) || /CriOS/i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  let os = 'অজানা OS';
  if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone/i.test(ua)) os = 'iPhone (iOS)';
  else if (/iPad/i.test(ua)) os = 'iPad (iPadOS)';
  else if (/Windows NT/i.test(ua)) os = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  return `${browser} · ${os}`;
}

export function formatEventTimeUtc(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return new Date().toISOString();
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const min = String(d.getUTCMinutes()).padStart(2, '0');
  // Also compute Bangladesh Standard Time (UTC+6)
  const bst = new Date(d.getTime() + 6 * 60 * 60 * 1000);
  const bDd = String(bst.getUTCDate()).padStart(2, '0');
  const bMm = String(bst.getUTCMonth() + 1).padStart(2, '0');
  const bYyyy = bst.getUTCFullYear();
  const bHh = String(bst.getUTCHours()).padStart(2, '0');
  const bMin = String(bst.getUTCMinutes()).padStart(2, '0');
  return `${bYyyy}-${bMm}-${bDd} ${bHh}:${bMin} BST (${yyyy}-${mm}-${dd} ${hh}:${min} UTC)`;
}

export function formatChangedFieldsLabel(fields?: string[]): string {
  if (!Array.isArray(fields) || fields.length === 0) return 'প্রোফাইল তথ্য';
  const mapped = Array.from(
    new Set(
      fields
        .map((f) => String(f || '').trim())
        .filter((f) => Boolean(f) && !/password|pin|token|secret|hash|otp|code/i.test(f))
        .map((f) => CHANGE_FIELD_LABELS_BN[f] || f)
    )
  ).slice(0, 10);
  return mapped.length > 0 ? mapped.join(', ') : 'প্রোফাইল তথ্য';
}

export function sanitizePlainText(raw: unknown, maxLen = 200): string {
  return String(raw || '')
    .replace(/[\r\n\0\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function applyChangeTemplatePlaceholders(
  text: string,
  values: Partial<ChangeTemplatePlaceholderValues>
): string {
  if (!text) return '';
  const map: Record<string, string> = {
    '{{customer_name}}': sanitizePlainText(values.customer_name, 100) || 'প্রিয় গ্রাহক',
    '{{customer_email}}': sanitizePlainText(values.customer_email, 160) || '',
    '{{change_type}}': sanitizePlainText(values.change_type, 120) || 'অ্যাকাউন্ট পরিবর্তন',
    '{{change_summary}}': sanitizePlainText(values.change_summary, 280) || 'অ্যাকাউন্টে পরিবর্তন সম্পন্ন হয়েছে।',
    '{{event_time}}': sanitizePlainText(values.event_time, 120) || formatEventTimeUtc(),
    '{{ip_address}}': sanitizePlainText(values.ip_address, 64) || 'unknown',
    '{{device_info}}': sanitizePlainText(values.device_info, 120) || 'অজানা ডিভাইস',
    '{{support_contact}}': sanitizePlainText(values.support_contact, 160) || CHANGE_NOTIFICATION_SUPPORT_CONTACT,
  };
  let output = text;
  for (const [token, replacement] of Object.entries(map)) {
    output = output.split(token).join(replacement);
  }
  return output;
}

export function buildChangeNotificationContent(params: {
  eventType: ChangeNotificationEventType;
  customerName?: string | null;
  recipientEmail?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  eventTimeIso?: string;
  metadata?: ChangeEventMetadataInput;
  overrideTemplate?: { subject?: string; body?: string } | null;
}): RenderedChangeNotification {
  const { eventType, metadata = {}, overrideTemplate } = params;
  const tpl = CHANGE_TEMPLATE_BY_EVENT[eventType];
  const eventTime = formatEventTimeUtc(params.eventTimeIso);
  const ipAddress = sanitizePlainText(params.ipAddress, 64) || 'unknown';
  const deviceInfo = parseDeviceInfo(params.userAgent);
  const customerName = sanitizePlainText(params.customerName, 80) || 'প্রিয় গ্রাহক';
  const safeRecipientEmail = sanitizePlainText(params.recipientEmail, 160);

  let changeTypeLabel = 'অ্যাকাউন্ট পরিবর্তন';
  let changeSummary = 'আপনার অ্যাকাউন্টে একটি পরিবর্তন সম্পন্ন হয়েছে।';
  let inAppTitle = 'অ্যাকাউন্ট আপডেট';
  let inAppBody = 'আপনার অ্যাকাউন্টে একটি পরিবর্তন সম্পন্ন হয়েছে।';
  let inAppType = eventType;
  let inAppSeverity: 'info' | 'important' | 'warning' | 'alert' = 'info';
  let inAppUrl = '/dashboard/settings/profile/security';
  let entityType = 'account_security';
  let defaultSenderName = 'BexoBD Security';

  switch (eventType) {
    case 'password_changed': {
      const act = String(metadata.action || 'changed').toLowerCase();
      const isReset = act === 'reset';
      changeTypeLabel = isReset ? 'পাসওয়ার্ড রিসেট' : 'পাসওয়ার্ড পরিবর্তন';
      changeSummary = isReset
        ? 'আপনার অ্যাকাউন্টের পাসওয়ার্ড রিসেট করা হয়েছে।'
        : 'আপনার অ্যাকাউন্টের পাসওয়ার্ড পরিবর্তন করা হয়েছে।';
      inAppTitle = isReset ? 'পাসওয়ার্ড রিসেট সম্পন্ন' : 'পাসওয়ার্ড পরিবর্তিত হয়েছে';
      inAppBody = `${changeSummary} আপনি না করে থাকলে এখনই পাসওয়ার্ড রিসেট করুন ও সাপোর্টে জানান।`;
      inAppSeverity = 'alert';
      break;
    }
    case 'email_changed': {
      changeTypeLabel = 'ইমেইল ঠিকানা পরিবর্তন';
      const oldMasked = metadata.oldEmail ? maskEmailValue(metadata.oldEmail) : '';
      const newMasked = metadata.newEmail ? maskEmailValue(metadata.newEmail) : '';
      changeSummary =
        oldMasked && newMasked
          ? `পুরনো ইমেইল (${oldMasked}) থেকে নতুন ইমেইলে (${newMasked}) পরিবর্তন করা হয়েছে।`
          : 'আপনার অ্যাকাউন্টের ইমেইল ঠিকানা পরিবর্তিত হয়েছে।';
      inAppTitle = 'ইমেইল ঠিকানা পরিবর্তিত হয়েছে';
      inAppBody = `${changeSummary} আপনি না করে থাকলে অবিলম্বে সাপোর্টে যোগাযোগ করুন।`;
      inAppSeverity = 'alert';
      break;
    }
    case 'phone_changed': {
      changeTypeLabel = 'মোবাইল নম্বর পরিবর্তন';
      const newMasked = metadata.newPhone ? maskPhoneValue(metadata.newPhone) : '';
      const oldMasked = metadata.oldPhone ? maskPhoneValue(metadata.oldPhone) : '';
      changeSummary =
        oldMasked && newMasked
          ? `মোবাইল নম্বর ${oldMasked} থেকে ${newMasked}-এ পরিবর্তিত হয়েছে।`
          : newMasked
            ? `নতুন মোবাইল নম্বর: ${newMasked}`
            : 'আপনার মোবাইল নম্বর আপডেট করা হয়েছে।';
      inAppTitle = 'মোবাইল নম্বর পরিবর্তিত হয়েছে';
      inAppBody = `${changeSummary} আপনি না করে থাকলে এখনই অ্যাকাউন্ট সুরক্ষিত করুন।`;
      inAppSeverity = 'important';
      break;
    }
    case 'profile_updated': {
      const fieldsLabel = formatChangedFieldsLabel(metadata.fields);
      changeTypeLabel = 'প্রোফাইল তথ্য আপডেট';
      changeSummary = `পরিবর্তিত তথ্য: ${fieldsLabel}`;
      if (metadata.newPhone) {
        changeSummary += ` (মোবাইল: ${maskPhoneValue(metadata.newPhone)})`;
      }
      inAppTitle = 'প্রোফাইল তথ্য আপডেট হয়েছে';
      inAppBody = `${changeSummary}। আপনি না করে থাকলে সাপোর্টে জানান।`;
      inAppSeverity = 'info';
      inAppUrl = '/dashboard/settings/profile';
      entityType = 'profile';
      defaultSenderName = 'BexoBD Support';
      break;
    }
    case 'payout_account_changed': {
      const act = String(metadata.action || 'updated').toLowerCase();
      const methodLabel = sanitizePlainText(metadata.method, 40) || 'পেআউট মাধ্যম';
      const maskedNum = metadata.accountNumber ? maskAccountValue(metadata.accountNumber) : '';
      const actionMap: Record<string, string> = {
        added: 'যুক্ত করা হয়েছে',
        updated: 'আপডেট করা হয়েছে',
        removed: 'মুছে ফেলা হয়েছে',
        default_changed: 'প্রাইমারি হিসেবে সেট করা হয়েছে',
      };
      const actBn = actionMap[act] || 'পরিবর্তন করা হয়েছে';
      changeTypeLabel = `পেআউট অ্যাকাউন্ট ${actBn}`;
      changeSummary = maskedNum
        ? `${methodLabel} (${maskedNum}) ${actBn}।`
        : `${methodLabel} অ্যাকাউন্ট ${actBn}।`;
      inAppTitle = 'পেআউট অ্যাকাউন্ট পরিবর্তিত';
      inAppBody = `${changeSummary} আপনি না করে থাকলে অবিলম্বে সাপোর্টে জানান।`;
      inAppSeverity = 'warning';
      inAppUrl = '/dashboard/ad-account';
      entityType = 'payout_account';
      break;
    }
    case 'withdraw_pin_changed': {
      const act = String(metadata.action || 'changed').toLowerCase();
      const actMap: Record<string, string> = {
        set: 'সেট করা হয়েছে',
        changed: 'পরিবর্তন করা হয়েছে',
        reset: 'রিসেট করা হয়েছে',
      };
      const actBn = actMap[act] || 'পরিবর্তন করা হয়েছে';
      changeTypeLabel = `উত্তোলন পিন ${actBn}`;
      changeSummary = `আপনার টাকা উত্তোলনের (Withdraw) নিরাপত্তা পিন ${actBn}।`;
      inAppTitle = `উত্তোলন পিন ${actBn}`;
      inAppBody = `${changeSummary} আপনি না করে থাকলে অবিলম্বে পাসওয়ার্ড পরিবর্তন ও সাপোর্টে জানান।`;
      inAppSeverity = 'alert';
      inAppUrl = '/dashboard/withdraw';
      break;
    }
    case 'passkey_changed': {
      const act = String(metadata.action || 'updated').toLowerCase();
      const deviceLabel = sanitizePlainText(metadata.deviceName, 60);
      const actMap: Record<string, string> = {
        added: 'নতুন পাসকি যুক্ত করা হয়েছে',
        removed: 'একটি পাসকি বাতিল করা হয়েছে',
        enabled: 'পাসকি সিকিউরিটি চালু (ON) করা হয়েছে',
        disabled: 'পাসকি সিকিউরিটি বন্ধ (OFF) করা হয়েছে',
        backup_codes_generated: 'নতুন এককালীন ব্যাকআপ কোড তৈরি করা হয়েছে',
        recovery_requested: 'লস্ট-ডিভাইস পাসকি রিকভারি অনুরোধ জমা দেওয়া হয়েছে',
        recovery_completed: 'লস্ট-ডিভাইস পাসকি রিকভারি সম্পন্ন ও রিসেট করা হয়েছে',
      };
      changeTypeLabel = 'পাসকি / বায়োমেট্রিক পরিবর্তন';
      const detail = actMap[act] || 'পাসকি / বায়োমেট্রিক সেটিংস পরিবর্তিত হয়েছে';
      changeSummary = deviceLabel ? `${detail} (${deviceLabel})` : `${detail}।`;
      inAppTitle = 'পাসকি / বায়োমেট্রিক আপডেট';
      inAppBody = `${changeSummary} আপনি না করে থাকলে এখনই সাপোর্টে যোগাযোগ করুন।`;
      inAppSeverity = 'alert';
      break;
    }
    case 'new_device_login': {
      changeTypeLabel = 'নতুন ডিভাইস / IP লগইন';
      changeSummary = `নতুন ডিভাইস (${deviceInfo}) অথবা IP (${ipAddress}) থেকে সফল লগইন।`;
      inAppTitle = 'নতুন ডিভাইস থেকে লগইন';
      inAppBody = `${changeSummary} আপনি না হলে অবিলম্বে পাসওয়ার্ড পরিবর্তন করুন।`;
      inAppSeverity = 'warning';
      break;
    }
    case 'account_status_changed': {
      const act = String(metadata.action || 'status_changed').toLowerCase();
      if (act === 'role_changed') {
        const newRoleBn =
          metadata.newRole === 'sub_admin'
            ? 'Sub Admin'
            : metadata.newRole === 'admin'
              ? 'Admin'
              : 'Reseller';
        const oldRoleBn =
          metadata.oldRole === 'sub_admin'
            ? 'Sub Admin'
            : metadata.oldRole === 'admin'
              ? 'Admin'
              : 'Reseller';
        changeTypeLabel = 'অ্যাকাউন্ট রোল পরিবর্তন';
        changeSummary = `আপনার অ্যাকাউন্ট রোল ${oldRoleBn} থেকে ${newRoleBn}-এ পরিবর্তন করা হয়েছে।`;
        inAppTitle = 'অ্যাকাউন্ট রোল পরিবর্তিত';
        inAppBody = changeSummary;
        inAppSeverity = 'important';
      } else {
        const statusMap: Record<string, string> = {
          active: 'সক্রিয় (Active)',
          suspended: 'সাময়িক স্থগিত (Suspended)',
          banned: 'ব্যান (Banned)',
          pending: 'পেন্ডিং (Pending)',
        };
        const stBn = statusMap[String(metadata.newStatus || '').toLowerCase()] || sanitizePlainText(metadata.newStatus, 40) || 'আপডেট';
        changeTypeLabel = 'অ্যাকাউন্ট স্ট্যাটাস পরিবর্তন';
        changeSummary = `আপনার অ্যাকাউন্টের স্ট্যাটাস এখন: ${stBn}।`;
        inAppTitle = `অ্যাকাউন্ট স্ট্যাটাস: ${stBn}`;
        inAppBody = `${changeSummary} কোনো প্রশ্ন থাকলে সাপোর্টে যোগাযোগ করুন।`;
        inAppSeverity = metadata.newStatus === 'active' ? 'important' : 'alert';
      }
      inAppUrl = '/dashboard';
      entityType = 'account_status';
      defaultSenderName = 'BexoBD Support';
      break;
    }
    case 'notification_prefs_changed': {
      changeTypeLabel = 'নোটিফিকেশন সেটিংস আপডেট';
      const prefsList = formatChangedFieldsLabel(metadata.changedPrefs || metadata.fields);
      changeSummary = `আপডেটকৃত সেটিংস: ${prefsList}`;
      inAppTitle = 'নোটিফিকেশন সেটিংস আপডেট হয়েছে';
      inAppBody = changeSummary;
      inAppSeverity = 'info';
      inAppUrl = '/dashboard/settings/profile/notifications';
      entityType = 'profile';
      defaultSenderName = 'BexoBD Support';
      break;
    }
  }

  const placeholders: ChangeTemplatePlaceholderValues = {
    customer_name: customerName,
    customer_email: safeRecipientEmail,
    change_type: changeTypeLabel,
    change_summary: changeSummary,
    event_time: eventTime,
    ip_address: ipAddress,
    device_info: deviceInfo,
    support_contact: CHANGE_NOTIFICATION_SUPPORT_CONTACT,
  };

  const subjectSource =
    overrideTemplate?.subject && overrideTemplate.subject.trim()
      ? overrideTemplate.subject
      : tpl.subject;
  const bodySource =
    overrideTemplate?.body && overrideTemplate.body.trim()
      ? overrideTemplate.body
      : tpl.body;

  return {
    eventType,
    templateId: tpl.id,
    changeTypeLabel,
    emailSubject: applyChangeTemplatePlaceholders(subjectSource, placeholders),
    emailBody: applyChangeTemplatePlaceholders(bodySource, placeholders),
    inAppTitle,
    inAppBody,
    inAppType,
    inAppSeverity,
    inAppUrl,
    entityType,
    defaultSenderName,
    placeholders,
  };
}
