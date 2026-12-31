import { supabase, isSupabaseConfigured } from './supabase';
import { dedupeInFlight } from './queryClient';
import {
  getBatchedVideoSettingRow,
  upsertVideoSettingInBatchCache,
} from './videoSettingsBatchService';

export type PackageColorTheme = 'blue' | 'red' | 'emerald' | 'purple';

export interface EcommercePackage {
  id: string;
  name: string;
  price: number;
  original_price?: number;
  color_theme: PackageColorTheme;
  is_popular: boolean;
  badge_text?: string;
  features: string[];
  button_text: string;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  // Package Details Showcase Fields (Admin-customizable)
  detail_badge?: string;
  highlight_note?: string;
  tagline?: string;
  description?: string;
  detail_features?: string[];
  why_title?: string;
  why_description?: string;
  why_points?: string[];
  demo_url?: string;
}

export interface EcommercePageConfig {
  hero_badge: string;
  hero_title_prefix: string;
  hero_title_highlight: string;
  hero_subtitle_line1: string;
  hero_subtitle_highlight: string;
  hero_description: string;
  hero_starting_price_override?: number;
  demo_url: string;
  why_app_title: string;
  why_app_points: string[];
  packages_section_title: string;
  steps_section_title: string;
  steps: string[];
  contact_title: string;
  contact_subtitle: string;
  whatsapp_number: string;
  messenger_url: string;
  phone_number: string;
  updated_at: string;
}

export interface EcommerceWebsiteRequest {
  id: string;
  request_type: 'order' | 'inquiry';
  user_id: string;
  user_name: string;
  user_phone: string;
  user_email: string;
  shop_name: string;
  package_id: string;
  package_name: string;
  package_price: number;
  preferred_domain: string;
  message: string;
  payment_method: string;
  payment_number: string;
  sender_number: string;
  trx_id: string;
  amount: number;
  status: 'pending' | 'approved' | 'rejected';
  admin_reply: string;
  created_at: string;
  approved_at?: string;
}

export const DEFAULT_ECOMMERCE_PAGE_CONFIG: EcommercePageConfig = {
  hero_badge: 'আপনার ব্যবসাকে করুন আরও স্মার্ট',
  hero_title_prefix: 'নিজের',
  hero_title_highlight: 'ই-কমার্স',
  hero_subtitle_line1: 'ওয়েবসাইট ও',
  hero_subtitle_highlight: 'মোবাইল অ্যাপ',
  hero_description:
    'আপনার ব্যবসার জন্য আধুনিক, দ্রুতগতির এবং নিরাপদ ওয়েবসাইটের সাথে থাকছে মোবাইল অ্যাপ এবং অনেক আধুনিক সুবিধা।',
  hero_starting_price_override: undefined,
  demo_url: '',
  why_app_title: 'অ্যাপ কেন আপনার জন্য গুরুত্বপূর্ণ?',
  why_app_points: [
    'নতুন প্রোডাক্ট আপলোড দিলে অ্যাপের মাধ্যমে কাস্টমারের নোটিফিকেশন পাঠাতে পারবেন।',
    'ফেসবুক বুস্টিং বা অ্যাড রান করার ঝামেলা থেকে মুক্তি পাবেন।',
    'আপনার পণ্যের খবর সরাসরি গ্রাহকের ফোনে পৌঁছে যাবে।',
    'বিক্রয় বাড়বে, ব্যবসা হবে আরও লাভজনক।'
  ],
  packages_section_title: 'আমাদের ওয়েবসাইট ও অ্যাপস প্যাকেজ',
  steps_section_title: 'কিভাবে অর্ডার করবেন?',
  steps: [
    'আমাদের সাথে কথা বলুন',
    'আপনার চাহিদা বলুন',
    'ডিজাইন ও ডেভেলপমেন্ট শুরু হবে',
    'রেডি হলে আপনার কাছে হস্তান্তর'
  ],
  contact_title: 'আরও বিস্তারিত জানতে চান?',
  contact_subtitle: 'আমাদের সাথে এখনই কথা বলুন। যেকোনো মাধ্যমেই আমরা আছি আপনার পাশে।',
  whatsapp_number: '',
  messenger_url: '',
  phone_number: '',
  updated_at: ''
};

export const INITIAL_ECOMMERCE_PACKAGES: EcommercePackage[] = [
  {
    id: 'pkg_starter_basic',
    name: 'STARTER PACKAGE — ই-কমার্স বেসিক',
    price: 2050,
    color_theme: 'blue',
    is_popular: false,
    badge_text: '',
    detail_badge: 'স্বল্প বাজেটে সেরা প্যাকেজ',
    highlight_note: 'সেরা শুরু!',
    tagline: 'মাত্র ৳২,০৫০ টাকায় শুরু করুন আপনার অনলাইন ব্যবসা!',
    description:
      'আপনার ব্যবসার জন্য তৈরি করুন একটি সুন্দর ও আধুনিক ই-কমার্স ওয়েবসাইট এবং Android মোবাইল অ্যাপ। অল্প বাজেটে অনলাইনে ব্যবসা শুরু করার জন্য এটি একটি সহজ ও কার্যকর সমাধান।',
    features: [
      'ই-কমার্স ওয়েবসাইট',
      'Android মোবাইল অ্যাপ',
      'প্রোডাক্ট ও অর্ডার সিস্টেম',
      'বেসিক সাপোর্ট'
    ],
    detail_features: [
      'আধুনিক ই-কমার্স ওয়েবসাইট',
      'Android মোবাইল অ্যাপ',
      'মোবাইল ও ডেস্কটপ রেসপন্সিভ ডিজাইন',
      'প্রোডাক্ট আপলোড ও ক্যাটাগরি সিস্টেম',
      'প্রোডাক্ট ডিটেইলস পেজ',
      'শপিং কার্ট সিস্টেম',
      'অর্ডার প্লেসমেন্ট সিস্টেম',
      'কাস্টমার অর্ডার করার সুবিধা',
      'বেসিক ওয়েবসাইট ডিজাইন',
      'বেসিক টেকনিক্যাল সাপোর্ট'
    ],
    why_title: 'কাদের জন্য এই প্যাকেজ?',
    why_description:
      'যারা নতুন অনলাইন ব্যবসা শুরু করতে চান, অল্প বাজেটে নিজেদের ওয়েবসাইট ও মোবাইল অ্যাপ তৈরি করতে চান এবং অনলাইনে পণ্য বিক্রির একটি নিজস্ব প্ল্যাটফর্ম চান, তাদের জন্য এই প্যাকেজটি উপযুক্ত।',
    why_points: [
      'যারা নতুন অনলাইন ব্যবসা শুরু করতে চান',
      'অল্প বাজেটে নিজেদের ওয়েবসাইট ও মোবাইল অ্যাপ তৈরি করতে চান',
      'অনলাইনে পণ্য বিক্রির একটি নিজস্ব প্ল্যাটফর্ম চান',
      'সহজ প্রোডাক্ট আপলোড, শপিং কার্ট ও অর্ডার সিস্টেম চান'
    ],
    button_text: 'অর্ডার করুন',
    sort_order: 1,
    is_active: true,
    created_at: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'pkg_growth_premium',
    name: 'GROWTH PACKAGE — ই-কমার্স প্রিমিয়াম',
    price: 3500,
    color_theme: 'red',
    is_popular: true,
    badge_text: 'সবচেয়ে জনপ্রিয়',
    detail_badge: 'সবচেয়ে জনপ্রিয় প্যাকেজ',
    highlight_note: 'সেরা সুযোগ!',
    tagline: 'ব্যবসা বৃদ্ধি ও কাস্টমার ধরে রাখুন স্মার্ট ই-কমার্স সলিউশনে!',
    description:
      'একটি সম্পূর্ণ ই-কমার্স ওয়েবসাইট, Android মোবাইল অ্যাপ, Push Notification এবং কাস্টমার লগইন সিস্টেমের মাধ্যমে আপনার ব্যবসাকে আরও আধুনিক ও কার্যকর করে তুলুন।',
    features: [
      'ই-কমার্স ওয়েবসাইট',
      'Android মোবাইল অ্যাপ',
      'Push Notification',
      'OTP লগইন ও রেজিস্ট্রেশন',
      'প্রোডাক্ট ল্যান্ডিং পেজ',
      'প্রিমিয়াম সাপোর্ট'
    ],
    detail_features: [
      'সম্পূর্ণ ই-কমার্স ওয়েবসাইট',
      'Android মোবাইল অ্যাপ',
      'মোবাইল ও ডেস্কটপ রেসপন্সিভ ডিজাইন',
      'প্রোডাক্ট ও ক্যাটাগরি ম্যানেজমেন্ট',
      'শপিং কার্ট ও অর্ডার সিস্টেম',
      'কাস্টমার Login ও Registration',
      'OTP Verification সিস্টেম',
      'কাস্টমার প্রোফাইল',
      'Push Notification সুবিধা',
      'নতুন পণ্যের নোটিফিকেশন পাঠানোর সুবিধা',
      'অফার ও প্রমোশন নোটিফিকেশন',
      'প্রিমিয়াম সাপোর্ট'
    ],
    why_title: 'কেন এই প্যাকেজটি নেবেন?',
    why_description:
      'আপনার নতুন পণ্য বা অফারের খবর সরাসরি কাস্টমারের মোবাইলে পৌঁছে দিন। অ্যাপের Push Notification-এর মাধ্যমে কাস্টমারকে নতুন পণ্য, অফার ও আপডেট সম্পর্কে জানাতে পারবেন। ফলে পুরোনো কাস্টমারদের কাছে আবারও পৌঁছানো এবং পুনরায় বিক্রি বাড়ানোর সুযোগ তৈরি হবে।',
    why_points: [
      'নতুন পণ্য সরাসরি কাস্টমারের কাছে পৌঁছে দিন Push Notification দিয়ে',
      'কাস্টমারকে ধরে রাখুন অ্যাপ ও OTP লগইন সিস্টেমের মাধ্যমে',
      'আপনার ব্র্যান্ডকে করে তুলুন আরও প্রফেশনাল',
      'বিক্রি ও পুনরায় অর্ডার বাড়ান আরও সহজে'
    ],
    button_text: 'অর্ডার করুন',
    sort_order: 2,
    is_active: true,
    created_at: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'pkg_advanced_pro',
    name: 'ADVANCED PACKAGE — ই-কমার্স অ্যাডভান্সড',
    price: 5000,
    color_theme: 'blue',
    is_popular: false,
    badge_text: '',
    detail_badge: 'প্রিমিয়াম ডিজিটাল ব্র্যান্ড সলিউশন',
    highlight_note: 'অল-ইন-ওয়ান!',
    tagline: 'আপনার ব্যবসাকে দিন প্রিমিয়াম ডিজিটাল পরিচয়!',
    description:
      'আপনার ব্র্যান্ডের জন্য তৈরি করুন কাস্টম ডিজাইনের ই-কমার্স ওয়েবসাইট এবং মোবাইল অ্যাপ। অ্যাডভান্সড ফিচার, স্মার্ট নোটিফিকেশন, প্রোডাক্ট ল্যান্ডিং পেজ ও দীর্ঘমেয়াদি টেকনিক্যাল সাপোর্টের মাধ্যমে আপনার অনলাইন ব্যবসাকে আরও উন্নত করুন।',
    features: [
      'ই-কমার্স ওয়েবসাইট',
      'Android মোবাইল অ্যাপ',
      'OTP ও Push Notification',
      'প্রিমিয়াম কাস্টম ডিজাইন',
      'অ্যাডভান্সড ফিচার',
      'প্রোডাক্ট ল্যান্ডিং পেজ',
      'লাইফটাইম টেকনিক্যাল সাপোর্ট',
      'প্রায়োরিটি সাপোর্ট'
    ],
    detail_features: [
      'সম্পূর্ণ ই-কমার্স ওয়েবসাইট',
      'Android মোবাইল অ্যাপ',
      'কাস্টম ও প্রিমিয়াম ডিজাইন',
      'অ্যাডভান্সড ওয়েবসাইট ফিচার',
      'OTP লগইন ও রেজিস্ট্রেশন সিস্টেম',
      'Push Notification',
      'কাস্টমার প্রোফাইল ও অর্ডার সিস্টেম',
      'প্রোডাক্ট ক্যাটাগরি ম্যানেজমেন্ট',
      'প্রোডাক্ট ল্যান্ডিং পেজ',
      'বিশেষ প্রোডাক্টের জন্য আলাদা ল্যান্ডিং পেজ',
      'অফার ও প্রমোশন সেকশন',
      'প্রিমিয়াম সাপোর্ট',
      'লাইফটাইম টেকনিক্যাল সাপোর্ট',
      'প্রায়োরিটি সাপোর্ট'
    ],
    why_title: 'কেন Advanced Package বেছে নেবেন?',
    why_description:
      'আপনার ব্যবসার জন্য একটি স্বতন্ত্র ডিজিটাল ব্র্যান্ড তৈরি করুন। কাস্টম ডিজাইন, প্রোডাক্ট ল্যান্ডিং পেজ ও অ্যাডভান্সড ফিচারের মাধ্যমে কাস্টমারদের কাছে আপনার পণ্য আরও আকর্ষণীয়ভাবে উপস্থাপন করুন। ওয়েবসাইট তৈরি হওয়ার পরও টেকনিক্যাল সহযোগিতার জন্য Bexo BD আপনার পাশে থাকবে।',
    why_points: [
      'আপনার ব্যবসার জন্য একটি স্বতন্ত্র কাস্টম ডিজিটাল ব্র্যান্ড তৈরি করুন',
      'বিশেষ পণ্যের জন্য আলাদা আকর্ষণীয় ল্যান্ডিং পেজ ব্যবহার করুন',
      'অফার, প্রমোশন ও অ্যাডভান্সড ফিচারে বিক্রি বহুগুণে বাড়ান',
      'ওয়েবসাইট তৈরির পরও লাইফটাইম ও প্রায়োরিটি টেকনিক্যাল সাপোর্ট পান'
    ],
    button_text: 'অর্ডার করুন',
    sort_order: 3,
    is_active: true,
    created_at: '2026-01-01T00:00:00.000Z'
  }
];

const PACKAGES_DB_ID = 'ecommerce_website_packages';
const CONFIG_DB_ID = 'ecommerce_website_config';
const PACKAGES_CACHE_KEY = 'bexo_ecommerce_packages_cache_v1';
const CONFIG_CACHE_KEY = 'bexo_ecommerce_config_cache_v1';

let memoryPackagesCache: EcommercePackage[] | null = null;
let memoryConfigCache: EcommercePageConfig | null = null;

function sanitizePackages(raw: unknown): EcommercePackage[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, any> => Boolean(item && typeof item === 'object' && item.name))
    .map((item, idx) => {
      const idStr = String(item.id || `pkg_${Date.now()}_${idx}`);
      const fallbackPreset = INITIAL_ECOMMERCE_PACKAGES.find((p) => p.id === idStr);
      const baseFeatures = Array.isArray(item.features)
        ? item.features.map((f: unknown) => String(f).trim()).filter(Boolean)
        : [];

      const parsedDetailFeatures = Array.isArray(item.detail_features)
        ? item.detail_features.map((f: unknown) => String(f).trim()).filter(Boolean)
        : fallbackPreset?.detail_features
        ? [...fallbackPreset.detail_features]
        : baseFeatures;

      const parsedWhyPoints = Array.isArray(item.why_points)
        ? item.why_points.map((f: unknown) => String(f).trim()).filter(Boolean)
        : fallbackPreset?.why_points
        ? [...fallbackPreset.why_points]
        : [];

      return {
        id: idStr,
        name: String(item.name || '').trim(),
        price: Math.max(0, Number(item.price) || 0),
        original_price: item.original_price ? Math.max(0, Number(item.original_price)) : undefined,
        color_theme:
          item.color_theme === 'red' ||
          item.color_theme === 'emerald' ||
          item.color_theme === 'purple' ||
          item.color_theme === 'blue'
            ? item.color_theme
            : 'blue',
        is_popular: Boolean(item.is_popular),
        badge_text: typeof item.badge_text === 'string' ? item.badge_text.trim() : '',
        features: baseFeatures,
        button_text: typeof item.button_text === 'string' && item.button_text.trim() ? item.button_text.trim() : 'অর্ডার করুন',
        sort_order: Number.isFinite(Number(item.sort_order)) ? Number(item.sort_order) : idx + 1,
        is_active: item.is_active !== false,
        created_at: typeof item.created_at === 'string' ? item.created_at : new Date().toISOString(),
        detail_badge:
          typeof item.detail_badge === 'string'
            ? item.detail_badge.trim()
            : fallbackPreset?.detail_badge || '',
        highlight_note:
          typeof item.highlight_note === 'string'
            ? item.highlight_note.trim()
            : fallbackPreset?.highlight_note || 'সেরা সুযোগ!',
        tagline:
          typeof item.tagline === 'string'
            ? item.tagline.trim()
            : fallbackPreset?.tagline || '',
        description:
          typeof item.description === 'string'
            ? item.description.trim()
            : fallbackPreset?.description || '',
        detail_features: parsedDetailFeatures,
        why_title:
          typeof item.why_title === 'string'
            ? item.why_title.trim()
            : fallbackPreset?.why_title || 'কেন এই প্যাকেজটি নেবেন?',
        why_description:
          typeof item.why_description === 'string'
            ? item.why_description.trim()
            : fallbackPreset?.why_description || '',
        why_points: parsedWhyPoints,
        demo_url: typeof item.demo_url === 'string' ? item.demo_url.trim() : ''
      };
    })
    .sort((a, b) => a.sort_order - b.sort_order);
}

function sanitizePageConfig(raw: unknown): EcommercePageConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_ECOMMERCE_PAGE_CONFIG };
  }
  const r = raw as Record<string, any>;
  return {
    hero_badge: typeof r.hero_badge === 'string' && r.hero_badge.trim() ? r.hero_badge : DEFAULT_ECOMMERCE_PAGE_CONFIG.hero_badge,
    hero_title_prefix: typeof r.hero_title_prefix === 'string' && r.hero_title_prefix.trim() ? r.hero_title_prefix : DEFAULT_ECOMMERCE_PAGE_CONFIG.hero_title_prefix,
    hero_title_highlight: typeof r.hero_title_highlight === 'string' && r.hero_title_highlight.trim() ? r.hero_title_highlight : DEFAULT_ECOMMERCE_PAGE_CONFIG.hero_title_highlight,
    hero_subtitle_line1: typeof r.hero_subtitle_line1 === 'string' && r.hero_subtitle_line1.trim() ? r.hero_subtitle_line1 : DEFAULT_ECOMMERCE_PAGE_CONFIG.hero_subtitle_line1,
    hero_subtitle_highlight: typeof r.hero_subtitle_highlight === 'string' && r.hero_subtitle_highlight.trim() ? r.hero_subtitle_highlight : DEFAULT_ECOMMERCE_PAGE_CONFIG.hero_subtitle_highlight,
    hero_description: typeof r.hero_description === 'string' && r.hero_description.trim() ? r.hero_description : DEFAULT_ECOMMERCE_PAGE_CONFIG.hero_description,
    hero_starting_price_override:
      r.hero_starting_price_override !== undefined && r.hero_starting_price_override !== null && Number(r.hero_starting_price_override) > 0
        ? Number(r.hero_starting_price_override)
        : undefined,
    demo_url: typeof r.demo_url === 'string' ? r.demo_url.trim() : '',
    why_app_title: typeof r.why_app_title === 'string' && r.why_app_title.trim() ? r.why_app_title : DEFAULT_ECOMMERCE_PAGE_CONFIG.why_app_title,
    why_app_points:
      Array.isArray(r.why_app_points) && r.why_app_points.filter((p: unknown) => String(p).trim()).length > 0
        ? r.why_app_points.map((p: unknown) => String(p).trim()).filter(Boolean)
        : [...DEFAULT_ECOMMERCE_PAGE_CONFIG.why_app_points],
    packages_section_title:
      typeof r.packages_section_title === 'string' && r.packages_section_title.trim()
        ? r.packages_section_title
        : DEFAULT_ECOMMERCE_PAGE_CONFIG.packages_section_title,
    steps_section_title:
      typeof r.steps_section_title === 'string' && r.steps_section_title.trim()
        ? r.steps_section_title
        : DEFAULT_ECOMMERCE_PAGE_CONFIG.steps_section_title,
    steps:
      Array.isArray(r.steps) && r.steps.filter((s: unknown) => String(s).trim()).length === 4
        ? r.steps.map((s: unknown) => String(s).trim())
        : [...DEFAULT_ECOMMERCE_PAGE_CONFIG.steps],
    contact_title: typeof r.contact_title === 'string' && r.contact_title.trim() ? r.contact_title : DEFAULT_ECOMMERCE_PAGE_CONFIG.contact_title,
    contact_subtitle: typeof r.contact_subtitle === 'string' && r.contact_subtitle.trim() ? r.contact_subtitle : DEFAULT_ECOMMERCE_PAGE_CONFIG.contact_subtitle,
    whatsapp_number: typeof r.whatsapp_number === 'string' ? r.whatsapp_number.trim() : '',
    messenger_url: typeof r.messenger_url === 'string' ? r.messenger_url.trim() : '',
    phone_number: typeof r.phone_number === 'string' ? r.phone_number.trim() : '',
    updated_at: typeof r.updated_at === 'string' ? r.updated_at : ''
  };
}

export function getCachedEcommercePackages(): EcommercePackage[] {
  if (memoryPackagesCache !== null) return memoryPackagesCache;
  if (typeof window !== 'undefined') {
    try {
      const stored = localStorage.getItem(PACKAGES_CACHE_KEY);
      if (stored !== null) {
        const parsed = sanitizePackages(JSON.parse(stored));
        memoryPackagesCache = parsed;
        return parsed;
      }
    } catch {}
  }
  return INITIAL_ECOMMERCE_PACKAGES.map((p) => ({ ...p, features: [...p.features] }));
}

function setCachedPackages(pkgs: EcommercePackage[]) {
  memoryPackagesCache = pkgs;
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(PACKAGES_CACHE_KEY, JSON.stringify(pkgs));
    } catch {}
  }
}

export function getCachedEcommerceConfig(): EcommercePageConfig {
  if (memoryConfigCache !== null) return memoryConfigCache;
  if (typeof window !== 'undefined') {
    try {
      const stored = localStorage.getItem(CONFIG_CACHE_KEY);
      if (stored) {
        const parsed = sanitizePageConfig(JSON.parse(stored));
        memoryConfigCache = parsed;
        return parsed;
      }
    } catch {}
  }
  return { ...DEFAULT_ECOMMERCE_PAGE_CONFIG };
}

function setCachedConfig(cfg: EcommercePageConfig) {
  memoryConfigCache = cfg;
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(CONFIG_CACHE_KEY, JSON.stringify(cfg));
    } catch {}
  }
}

export async function getEcommercePackages(forceRefresh = false): Promise<EcommercePackage[]> {
  if (!forceRefresh && memoryPackagesCache !== null) {
    return memoryPackagesCache;
  }
  if (!isSupabaseConfigured()) {
    return getCachedEcommercePackages();
  }

  const key = forceRefresh ? `${PACKAGES_DB_ID}_force` : PACKAGES_DB_ID;
  return dedupeInFlight(key, async () => {
    try {
      const data = await getBatchedVideoSettingRow(PACKAGES_DB_ID, forceRefresh);

      if (data && data.premium_group_url) {
        const parsed = sanitizePackages(JSON.parse(data.premium_group_url));
        setCachedPackages(parsed);
        return parsed;
      }

      if (data === null) {
        const initial = INITIAL_ECOMMERCE_PACKAGES.map((p) => ({ ...p, features: [...p.features] }));
        setCachedPackages(initial);
        return initial;
      }
    } catch (err) {
      console.error('Error fetching ecommerce packages:', err);
    }
    return getCachedEcommercePackages();
  });
}

export async function ensureEcommercePackagesSeededInDb(): Promise<void> {
  if (!isSupabaseConfigured()) return;
  try {
    const existing = await getBatchedVideoSettingRow(PACKAGES_DB_ID);
    if (existing === null) {
      await saveEcommercePackages(INITIAL_ECOMMERCE_PACKAGES);
    }
  } catch (err) {
    console.warn('Could not auto-seed initial ecommerce packages in DB:', err);
  }
}

export async function saveEcommercePackages(packages: EcommercePackage[]): Promise<EcommercePackage[]> {
  const sanitized = sanitizePackages(packages);
  setCachedPackages(sanitized);

  const payload = JSON.stringify(sanitized);
  const updatedAt = new Date().toISOString();
  const { error } = await supabase
    .from('video_settings')
    .upsert({
      id: PACKAGES_DB_ID,
      youtube_url: 'ecommerce_packages',
      premium_group_url: payload,
      premium_price: sanitized.length,
      updated_at: updatedAt
    });

  if (error) {
    console.error('Failed saving ecommerce packages:', error);
    throw new Error('প্যাকেজ সংরক্ষণ করতে সমস্যা হয়েছে।');
  }

  await upsertVideoSettingInBatchCache({
    id: PACKAGES_DB_ID,
    youtube_url: 'ecommerce_packages',
    premium_group_url: payload,
    premium_price: sanitized.length,
    updated_at: updatedAt,
  });

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bexo_ecommerce_packages_updated'));
  }
  return sanitized;
}

export async function getEcommercePageConfig(forceRefresh = false): Promise<EcommercePageConfig> {
  if (!forceRefresh && memoryConfigCache !== null) {
    return memoryConfigCache;
  }
  if (!isSupabaseConfigured()) {
    return getCachedEcommerceConfig();
  }

  const key = forceRefresh ? `${CONFIG_DB_ID}_force` : CONFIG_DB_ID;
  return dedupeInFlight(key, async () => {
    try {
      const data = await getBatchedVideoSettingRow(CONFIG_DB_ID, forceRefresh);

      if (data && data.premium_group_url) {
        const parsed = sanitizePageConfig(JSON.parse(data.premium_group_url));
        setCachedConfig(parsed);
        return parsed;
      }

      if (data === null) {
        const def = { ...DEFAULT_ECOMMERCE_PAGE_CONFIG };
        setCachedConfig(def);
        return def;
      }
    } catch (err) {
      console.error('Error fetching ecommerce config:', err);
    }
    return getCachedEcommerceConfig();
  });
}

export async function saveEcommercePageConfig(newConfig: Partial<EcommercePageConfig>): Promise<EcommercePageConfig> {
  const current = await getEcommercePageConfig(true);
  const updated = sanitizePageConfig({
    ...current,
    ...newConfig,
    updated_at: new Date().toISOString()
  });

  setCachedConfig(updated);

  const payload = JSON.stringify(updated);
  const { error } = await supabase
    .from('video_settings')
    .upsert({
      id: CONFIG_DB_ID,
      youtube_url: updated.demo_url || 'ecommerce_config',
      premium_group_url: payload,
      premium_price: updated.hero_starting_price_override || 0,
      updated_at: updated.updated_at
    });

  if (error) {
    console.error('Failed saving ecommerce config:', error);
    throw new Error('পেজ সেটিংস সংরক্ষণ করতে সমস্যা হয়েছে।');
  }

  await upsertVideoSettingInBatchCache({
    id: CONFIG_DB_ID,
    youtube_url: updated.demo_url || 'ecommerce_config',
    premium_group_url: payload,
    premium_price: updated.hero_starting_price_override || 0,
    updated_at: updated.updated_at,
  });

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bexo_ecommerce_config_updated'));
  }
  return updated;
}

interface StoredRequestMeta {
  shop_name?: string;
  package_id?: string;
  package_name?: string;
  package_price?: number;
  preferred_domain?: string;
  message?: string;
  admin_reply?: string;
}

function parseEcommerceRequestRow(row: any): EcommerceWebsiteRequest {
  const pmRaw = String(row.payment_method || '');
  const isInquiry = pmRaw.startsWith('ECOM_INQUIRY|');
  const parts = pmRaw.split('|');

  let meta: StoredRequestMeta = {};
  if (row.admin_note && typeof row.admin_note === 'string') {
    try {
      const parsed = JSON.parse(row.admin_note);
      if (parsed && typeof parsed === 'object') {
        meta = parsed;
      }
    } catch {
      meta = { admin_reply: row.admin_note };
    }
  }

  return {
    id: row.id,
    request_type: isInquiry ? 'inquiry' : 'order',
    user_id: row.user_id || '',
    user_name: row.user_name || '',
    user_phone: row.user_phone || '',
    user_email: row.user_email || '',
    shop_name: meta.shop_name || '',
    package_id: meta.package_id || parts[2] || '',
    package_name: meta.package_name || parts[3] || (isInquiry ? 'ওয়েবসাইট পরামর্শ / কথা বলার অনুরোধ' : ''),
    package_price: Number(meta.package_price ?? row.amount ?? 0),
    preferred_domain: meta.preferred_domain || '',
    message: meta.message || '',
    payment_method: parts[1] || 'কথা বলে পেমেন্ট',
    payment_number: row.payment_number || 'N/A',
    sender_number: row.sender_number || 'N/A',
    trx_id: row.trx_id || 'N/A',
    amount: Number(row.amount || 0),
    status: row.status === 'approved' || row.status === 'rejected' ? row.status : 'pending',
    admin_reply: meta.admin_reply || '',
    created_at: row.created_at || new Date().toISOString(),
    approved_at: row.approved_at || undefined
  };
}

export async function submitEcommerceOrderOrInquiry(params: {
  request_type: 'order' | 'inquiry';
  user_name: string;
  user_phone: string;
  user_email?: string;
  shop_name: string;
  package_id?: string;
  package_name?: string;
  package_price?: number;
  preferred_domain?: string;
  message?: string;
  payment_method?: string;
  payment_number?: string;
  sender_number?: string;
  trx_id?: string;
}): Promise<EcommerceWebsiteRequest> {
  const { data: authData } = await supabase.auth.getUser();
  if (!authData?.user) {
    throw new Error('অর্ডার বা অনুরোধ পাঠাতে অনুগ্রহ করে লগইন করুন।');
  }

  const requestId = `ecom_${params.request_type}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const prefix = params.request_type === 'inquiry' ? 'ECOM_INQUIRY' : 'ECOM_ORDER';
  const cleanMethod = (params.payment_method || 'কথা বলে পেমেন্ট').replace(/\|/g, '/');
  const pkgId = (params.package_id || 'custom').replace(/\|/g, '/');
  const pkgName = (params.package_name || (params.request_type === 'inquiry' ? 'ওয়েবসাইট পরামর্শ' : 'প্যাকেজ')).replace(/\|/g, '/');

  const storedPaymentMethod = `${prefix}|${cleanMethod}|${pkgId}|${pkgName}`;
  const metaPayload: StoredRequestMeta = {
    shop_name: params.shop_name.trim(),
    package_id: params.package_id || '',
    package_name: params.package_name || '',
    package_price: Number(params.package_price || 0),
    preferred_domain: (params.preferred_domain || '').trim(),
    message: (params.message || '').trim(),
    admin_reply: ''
  };

  const nowIso = new Date().toISOString();
  const insertRow = {
    id: requestId,
    user_id: authData.user.id,
    user_name: params.user_name.trim(),
    user_phone: params.user_phone.trim(),
    user_email: (params.user_email || authData.user.email || '').trim(),
    payment_method: storedPaymentMethod,
    payment_number: (params.payment_number || 'N/A').trim(),
    sender_number: (params.sender_number || 'N/A').trim(),
    trx_id: (params.trx_id || 'N/A').trim(),
    amount: Number(params.package_price || 0),
    status: 'pending',
    admin_note: JSON.stringify(metaPayload),
    created_at: nowIso
  };

  const { error } = await supabase.from('premium_video_requests').insert(insertRow);
  if (error) {
    console.error('Failed submitting ecommerce request:', error);
    throw new Error('অনুরোধ জমা দিতে সমস্যা হয়েছে। আবার চেষ্টা করুন।');
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bexo_ecommerce_requests_updated'));
  }

  return parseEcommerceRequestRow(insertRow);
}

export async function getMyEcommerceRequests(userId: string): Promise<EcommerceWebsiteRequest[]> {
  if (!userId) return [];
  const { data, error } = await supabase
    .from('premium_video_requests')
    .select('id, user_id, user_name, user_phone, user_email, payment_method, payment_number, sender_number, trx_id, amount, status, admin_note, created_at, approved_at')
    .eq('user_id', userId)
    .or('payment_method.like.ECOM_ORDER|%,payment_method.like.ECOM_INQUIRY|%')
    .order('created_at', { ascending: false })
    .limit(50);

  if (error) {
    console.error('Error loading my ecommerce requests:', error);
    return [];
  }
  return (data || []).map(parseEcommerceRequestRow);
}

export async function getAllEcommerceRequests(): Promise<EcommerceWebsiteRequest[]> {
  const { data, error } = await supabase
    .from('premium_video_requests')
    .select('id, user_id, user_name, user_phone, user_email, payment_method, payment_number, sender_number, trx_id, amount, status, admin_note, created_at, approved_at')
    .or('payment_method.like.ECOM_ORDER|%,payment_method.like.ECOM_INQUIRY|%')
    .order('created_at', { ascending: false })
    .limit(100);

  if (error) {
    console.error('Error loading all ecommerce requests:', error);
    throw new Error('ই-কমার্স ওয়েবসাইট অর্ডার লোড করতে সমস্যা হয়েছে।');
  }
  return (data || []).map(parseEcommerceRequestRow);
}

export async function updateEcommerceRequest(
  id: string,
  status: 'pending' | 'approved' | 'rejected',
  adminReply?: string
): Promise<void> {
  const { data: existing } = await supabase
    .from('premium_video_requests')
    .select('admin_note')
    .eq('id', id)
    .maybeSingle();

  let meta: StoredRequestMeta = {};
  if (existing?.admin_note) {
    try {
      const parsed = JSON.parse(existing.admin_note);
      if (parsed && typeof parsed === 'object') meta = parsed;
    } catch {}
  }

  if (adminReply !== undefined) {
    meta.admin_reply = adminReply.trim();
  }

  const updatePayload: Record<string, any> = {
    status,
    admin_note: JSON.stringify(meta)
  };
  if (status === 'approved') {
    updatePayload.approved_at = new Date().toISOString();
  }

  const { error } = await supabase
    .from('premium_video_requests')
    .update(updatePayload)
    .eq('id', id);

  if (error) {
    console.error('Error updating ecommerce request:', error);
    throw new Error('স্ট্যাটাস আপডেট করতে সমস্যা হয়েছে।');
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bexo_ecommerce_requests_updated'));
  }
}

export async function deleteEcommerceRequest(id: string): Promise<void> {
  const { error } = await supabase
    .from('premium_video_requests')
    .delete()
    .eq('id', id);

  if (error) {
    console.error('Error deleting ecommerce request:', error);
    throw new Error('অর্ডারটি মুছে ফেলতে সমস্যা হয়েছে।');
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bexo_ecommerce_requests_updated'));
  }
}
