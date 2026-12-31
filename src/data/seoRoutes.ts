import { FAQ_DATA, type FaqEntry } from './faqData.js';
import { SERVICES_DATA } from './servicesData.js';
import { DEFAULT_MAIN_CATEGORIES } from './defaultCategoriesData.js';
import { buildProductSlug, shortIdFromUuid } from '../lib/productSlug.js';

export const CANONICAL_HOST = 'https://www.bexobd.online';
export const DEFAULT_OG_IMAGE_URL = `${CANONICAL_HOST}/og.png`;

export function normalizeSiteOrigin(origin?: string | null): string {
  const clean = (origin || '').trim().replace(/\/+$/, '');
  if (!clean) return CANONICAL_HOST;
  try {
    const parsed = new URL(clean);
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'bexobd.online' ||
      host === 'www.bexobd.online' ||
      host.endsWith('.vercel.app')
    ) {
      return CANONICAL_HOST;
    }
    return parsed.origin;
  } catch {
    return CANONICAL_HOST;
  }
}

export interface BreadcrumbCrumb {
  name: string;
  path: string;
}

export interface SeoRouteMeta {
  path: string;
  title: string;
  description: string;
  lang: 'bn' | 'en';
  lastmod: string;
  breadcrumbName?: string;
}

export interface SeoPolicySnapshot {
  deliveryDhaka?: number;
  deliverySubDhaka?: number;
  deliveryOutside?: number;
  withdrawMin?: number;
  withdrawFee?: number;
}

function toBnDigits(value: number): string {
  const bn = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return String(Math.max(0, Math.round(value))).replace(/\d/g, (d) => bn[Number(d)] ?? d);
}

export function getFaqMetaDescription(policy?: SeoPolicySnapshot): string {
  const dhaka =
    policy?.deliveryDhaka !== undefined && Number.isFinite(Number(policy.deliveryDhaka)) && Number(policy.deliveryDhaka) >= 0
      ? Number(policy.deliveryDhaka)
      : 70;
  const subDhaka =
    policy?.deliverySubDhaka !== undefined && Number.isFinite(Number(policy.deliverySubDhaka)) && Number(policy.deliverySubDhaka) >= 0
      ? Number(policy.deliverySubDhaka)
      : 100;
  const outside =
    policy?.deliveryOutside !== undefined && Number.isFinite(Number(policy.deliveryOutside)) && Number(policy.deliveryOutside) >= 0
      ? Number(policy.deliveryOutside)
      : 130;

  return `BexoBD ড্রপশিপিং FAQ: ঢাকায় ${toBnDigits(dhaka)}৳, সাব-ঢাকা ${toBnDigits(subDhaka)}৳ ও বাইরে ${toBnDigits(outside)}৳ ডেলিভারি, বিকেল ৩টা বুকিং, প্রথম ২ অর্ডার, রিটার্ন ও প্রফিট উইথড্র।`;
}

export const PUBLIC_INDEXABLE_ROUTES: SeoRouteMeta[] = [
  {
    path: '/',
    title: 'ড্রপশিপিং ও রিসেলিং বাংলাদেশ | BexoBD Dropshipping',
    description:
      'বিনা পুঁজিতে বাংলাদেশে ড্রপশিপিং ও হোলসেল রিসেলিং শুরু করুন BexoBD-তে। যাচাইকৃত পণ্য, সারাদেশে ৬৪ জেলায় COD ডেলিভারি ও জিরো রিটার্ন চার্জ সুবিধা।',
    lang: 'bn',
    lastmod: '2026-11-28',
    breadcrumbName: 'হোম',
  },
  {
    path: '/about',
    title: 'আমাদের সম্পর্কে ও ওয়্যারহাউস | BexoBD Dropshipping',
    description:
      'BexoBD Dropshipping বাংলাদেশ সম্পর্কে জানুন: ঝিকরগাছা, যশোর কেন্দ্রীয় ওয়্যারহাউস, পণ্যের মান যাচাই, ৬৪ জেলায় ক্যাশ অন ডেলিভারি ও রিসেলার পেমেন্ট সিস্টেম।',
    lang: 'bn',
    lastmod: '2026-11-28',
    breadcrumbName: 'আমাদের সম্পর্কে',
  },
  {
    path: '/products',
    title: 'হোলসেল প্রোডাক্ট ক্যাটালগ | BexoBD Dropshipping',
    description:
      'BexoBD হোলসেল ক্যাটালগে ফ্যাশন, টিশার্ট, পাঞ্জাবি, ব্যাগ, জুতা, ঘড়ি ও স্মার্ট গ্যাজেটের সকল ক্যাটাগরি দেখুন। বিনা স্টকে সারাদেশে COD ডেলিভারি সুবিধা।',
    lang: 'bn',
    lastmod: '2026-11-28',
    breadcrumbName: 'পণ্যসমূহ',
  },
  {
    path: '/services',
    title: 'ড্রপশিপিং ও বিজনেস সার্ভিস | BexoBD Dropshipping',
    description:
      'বাংলাদেশে BexoBD সার্ভিস: বিনা পুঁজিতে ড্রপশিপিং, পাইকারি সাপ্লাই, ৬৪ জেলায় COD ডেলিভারি, অটোমেটিক ই-কমার্স ওয়েবসাইট, কাস্টম প্রিন্ট ও রিসেলার সাপোর্ট।',
    lang: 'bn',
    lastmod: '2026-11-28',
    breadcrumbName: 'সার্ভিস',
  },
  {
    path: '/contact',
    title: 'যোগাযোগ ও রিসেলার সাপোর্ট | BexoBD Dropshipping',
    description:
      'BexoBD হেল্পলাইন (01804462724), WhatsApp, ইমেইল ও ঝিকরগাছা, যশোর অফিসে যোগাযোগ করুন। সাপোর্ট: সকাল ৯:০০ টা - রাত ১১:০০ টা (প্রতিদিন)।',
    lang: 'bn',
    lastmod: '2026-11-28',
    breadcrumbName: 'যোগাযোগ',
  },
  {
    path: '/faq',
    title: 'সাধারণ জিজ্ঞাসা (FAQ) ও নীতিমালা | BexoBD Dropshipping',
    description: getFaqMetaDescription(),
    lang: 'bn',
    lastmod: '2026-11-28',
    breadcrumbName: 'সাধারণ জিজ্ঞাসা (FAQ)',
  },
  {
    path: '/privacy-policy',
    title: 'গোপনীয়তা নীতিমালা (Privacy) | BexoBD Dropshipping',
    description:
      'BexoBD Dropshipping Bangladesh-এর গোপনীয়তা নীতিমালা পড়ুন। রিসেলার অ্যাকাউন্ট, কাস্টমার ডেলিভারি ঠিকানা, অর্ডার রেকর্ড ও পেমেন্ট তথ্যের নিরাপত্তা ব্যবস্থা জানুন।',
    lang: 'bn',
    lastmod: '2026-11-28',
    breadcrumbName: 'গোপনীয়তা নীতিমালা',
  },
  {
    path: '/terms',
    title: 'ব্যবহারের শর্তাবলী (Terms) | BexoBD Dropshipping',
    description:
      'BexoBD Dropshipping Bangladesh-এর শর্তাবলী: COD অর্ডার প্রসেসিং, প্রথম ২ অর্ডার অগ্রিম ডেলিভারি চার্জ, জিরো রিটার্ন নিয়ম, কাস্টমার চেকিং ও প্রফিট উইথড্রয়াল।',
    lang: 'bn',
    lastmod: '2026-11-28',
    breadcrumbName: 'ব্যবহারের শর্তাবলী',
  },
];

export const ROUTE_META_MAP: Record<string, SeoRouteMeta> = Object.fromEntries(
  PUBLIC_INDEXABLE_ROUTES.map((route) => [route.path, route])
);

export function getCanonicalForPath(path: string, origin: string = CANONICAL_HOST): string {
  const base = normalizeSiteOrigin(origin);
  if (!path || path === '/') return `${base}/`;
  return `${base}/${path.replace(/^\/+|\/+$/g, '')}`;
}

export function isOwnSupabaseStorageUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  return url.includes('supabase.co/storage/v1/object/public/');
}

export function resolveSeoProductImageUrl(
  rawUrl: string | undefined | null,
  productId: string,
  mode: 'og' | 'gallery' = 'og',
  index = 0,
  origin: string = CANONICAL_HOST
): string {
  const base = normalizeSiteOrigin(origin);
  const cleanId = encodeURIComponent(productId);
  const trimmed = (rawUrl || '').trim();

  if (!trimmed) return `${base}/og.png`;
  if (trimmed.startsWith(`${base}/api/media/product/`)) return trimmed;

  if (mode === 'og') {
    return `${base}/api/media/product/${cleanId}/og.jpg`;
  }

  return `${base}/api/media/product/${cleanId}/${index}.webp`;
}

export interface ProductTitleOptions {
  code?: string | null;
  id?: string | null;
}

export function buildProductVariantTag(options?: ProductTitleOptions): string {
  const cleanCode = (options?.code || '')
    .replace(/^(?:sku\s*:\s*|#)+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  const shortId = shortIdFromUuid(options?.id);
  const shortId4 = shortId ? shortId.slice(0, 4) : '';

  if (cleanCode && shortId4) {
    return ` (#${cleanCode} · ${shortId4})`;
  }
  if (cleanCode) {
    return ` (#${cleanCode})`;
  }
  if (shortId) {
    return ` (#${shortId})`;
  }
  return '';
}

function clampProductNameFragment(rawName: string, maxLen: number): string {
  const clean = (rawName || '').replace(/\s+/g, ' ').trim() || 'পাইকারি পণ্য';
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, Math.max(12, maxLen));
  const lastSpace = sliced.lastIndexOf(' ');
  let rawTrimmed = lastSpace > 10 ? sliced.slice(0, lastSpace) : sliced;
  const lastOpenParen = rawTrimmed.lastIndexOf('(');
  const lastCloseParen = rawTrimmed.lastIndexOf(')');
  if (lastOpenParen > 8 && lastOpenParen > lastCloseParen) {
    rawTrimmed = rawTrimmed.slice(0, lastOpenParen);
  }
  return rawTrimmed.replace(/[\s,;:(\-–—/|]+$/, '').trim() || rawTrimmed.trim();
}

export function clampProductTitle(
  rawName: string,
  options?: ProductTitleOptions
): string {
  const clean = (rawName || '').replace(/\s+/g, ' ').trim() || 'পাইকারি পণ্য';
  const variantTag = buildProductVariantTag(options);
  const brandSuffix = variantTag ? ' | BexoBD' : ' | BexoBD Dropshipping';
  const fullSuffix = `${variantTag}${brandSuffix}`;
  const maxTotalLen = 70;

  if (clean.length + fullSuffix.length <= maxTotalLen) {
    return `${clean}${fullSuffix}`;
  }

  const maxNameLen = Math.max(12, maxTotalLen - fullSuffix.length);
  const trimmedWord = clampProductNameFragment(clean, maxNameLen);
  return `${trimmedWord}${fullSuffix}`;
}

export function formatCleanProductMetaDescription(
  name: string,
  rawDesc?: string | null,
  resellerPrice?: number | null,
  maxLen = 155,
  options?: ProductTitleOptions
): string {
  const cleanName = (name || 'পাইকারি পণ্য').replace(/\s+/g, ' ').trim();
  const variantTag = buildProductVariantTag(options);
  const maxNameLen = variantTag
    ? Math.max(24, Math.min(72, maxLen - variantTag.length - 45))
    : 85;
  const displayName = clampProductNameFragment(cleanName, maxNameLen);
  const prefix = `${displayName}${variantTag}`;

  let cleaned = (rawDesc || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
    .replace(/[📌🧵⚖️🪡👕🧥✋🎨❄️✨🌡️📏🔹📐•▪●★☆|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.toLowerCase().startsWith(cleanName.toLowerCase())) {
    cleaned = cleaned.slice(cleanName.length).replace(/^[\s\-–:,|।]+/, '').trim();
  } else {
    const parenMatch = cleanName.match(/\(([^()]{4,})\)\s*$/);
    if (parenMatch) {
      const subName = parenMatch[1].trim();
      if (subName && cleaned.toLowerCase().startsWith(subName.toLowerCase())) {
        cleaned = cleaned.slice(subName.length).replace(/^[\s\-–:,|।]+/, '').trim();
      }
    }
  }

  const pricePart =
    typeof resellerPrice === 'number' && resellerPrice > 0
      ? ` রিসেলার মূল্য ৳${resellerPrice}।`
      : '';

  const fallback = `${prefix}।${pricePart} BexoBD Dropshipping বাংলাদেশ থেকে ৬৪ জেলায় ক্যাশ অন ডেলিভারিতে অর্ডার করুন।`;
  let candidate =
    cleaned.length >= 40
      ? `${prefix} — ${cleaned}। BexoBD Dropshipping থেকে COD ডেলিভারিতে অর্ডার করুন।`
      : fallback;

  candidate = candidate.replace(/\s+/g, ' ').replace(/\.{2,}|…/g, '.').trim();

  if (candidate.length <= maxLen) {
    return candidate;
  }

  const windowStr = candidate.slice(0, maxLen);
  const minSentenceIdx = Math.max(95, prefix.length + 1);
  const minSpaceIdx = Math.max(80, prefix.length);

  let bestSentenceEnd = -1;
  for (let i = windowStr.length - 1; i >= minSentenceIdx; i--) {
    const ch = windowStr[i];
    if (ch === '.' || ch === '।' || ch === '!' || ch === '?') {
      bestSentenceEnd = i + 1;
      break;
    }
  }
  if (bestSentenceEnd > 0) {
    return windowStr.slice(0, bestSentenceEnd).trim();
  }

  const lastSpace = windowStr.lastIndexOf(' ');
  const cut = (lastSpace >= minSpaceIdx ? windowStr.slice(0, lastSpace) : windowStr).trim();
  return cut.replace(/[,;:\-–—/|]+$/, '').trim();
}

export function buildBreadcrumbSchema(crumbs: BreadcrumbCrumb[]): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((c, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: c.name,
      item: getCanonicalForPath(c.path),
    })),
  };
}

export interface SeoContactSettingsInput {
  phone?: string | null;
  email?: string | null;
  sameAs?: string[] | null;
}

export function buildHomeSchemas(contact?: SeoContactSettingsInput): Record<string, unknown>[] {
  const cleanPhone = (contact?.phone || '').trim();
  const cleanEmail = (contact?.email || '').trim();
  const sameAsList = (contact?.sameAs || []).map((u) => u.trim()).filter(Boolean);

  return [
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      '@id': `${CANONICAL_HOST}/#organization`,
      name: 'BexoBD Dropshipping',
      alternateName: ['BexoBD', 'Bexo BD'],
      url: `${CANONICAL_HOST}/`,
      logo: {
        '@type': 'ImageObject',
        url: `${CANONICAL_HOST}/logo.png`,
        contentUrl: `${CANONICAL_HOST}/logo.png`,
        caption: 'BexoBD Logo',
      },
      image: DEFAULT_OG_IMAGE_URL,
      description: PUBLIC_INDEXABLE_ROUTES[0].description,
      address: {
        '@type': 'PostalAddress',
        addressLocality: 'Jhikargachha',
        addressRegion: 'Jashore',
        addressCountry: 'BD',
      },
      areaServed: {
        '@type': 'Country',
        name: 'Bangladesh',
      },
      contactPoint: {
        '@type': 'ContactPoint',
        ...(cleanPhone ? { telephone: cleanPhone } : {}),
        ...(cleanEmail ? { email: cleanEmail } : {}),
        url: `${CANONICAL_HOST}/contact`,
        contactType: 'customer service',
        areaServed: 'BD',
        availableLanguage: ['Bengali', 'English'],
      },
      ...(sameAsList.length > 0 ? { sameAs: sameAsList } : {}),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      '@id': `${CANONICAL_HOST}/#website`,
      name: 'BexoBD Dropshipping',
      alternateName: 'BexoBD',
      url: `${CANONICAL_HOST}/`,
      inLanguage: ['bn-BD', 'en-BD'],
      publisher: {
        '@id': `${CANONICAL_HOST}/#organization`,
      },
      potentialAction: {
        '@type': 'SearchAction',
        target: `${CANONICAL_HOST}/products?search={search_term_string}`,
        'query-input': 'required name=search_term_string',
      },
    },
  ];
}

export function buildAboutSchemas(): Record<string, unknown>[] {
  const meta = ROUTE_META_MAP['/about'];
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'AboutPage',
      name: meta.title,
      url: getCanonicalForPath('/about'),
      description: meta.description,
      inLanguage: 'bn-BD',
      isPartOf: {
        '@type': 'WebSite',
        url: `${CANONICAL_HOST}/`,
        name: 'BexoBD Dropshipping',
      },
    },
    buildBreadcrumbSchema([
      { name: 'হোম', path: '/' },
      { name: 'আমাদের সম্পর্কে', path: '/about' },
    ]),
  ];
}

export function buildProductsSchemas(
  realProducts: Array<{ id: string; name: string; image_url?: string; reseller_price?: number; stock_status?: string }> = []
): Record<string, unknown>[] {
  const meta = ROUTE_META_MAP['/products'];
  const listItems =
    realProducts.length > 0
      ? realProducts.slice(0, 20).map((p, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          name: p.name,
          url: `${CANONICAL_HOST}/products/${buildProductSlug({ id: p.id, name: p.name })}`,
          ...(p.image_url
            ? { image: resolveSeoProductImageUrl(p.image_url, p.id, 'gallery', 0) }
            : {}),
        }))
      : DEFAULT_MAIN_CATEGORIES.map((cat, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          name: cat.nameBn || cat.name,
          url: `${CANONICAL_HOST}/products`,
        }));

  return [
    {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: meta.title,
      url: getCanonicalForPath('/products'),
      description: meta.description,
      inLanguage: 'bn-BD',
      mainEntity: {
        '@type': 'ItemList',
        name: 'BexoBD হোলসেল ও ড্রপশিপিং ক্যাটালগ',
        numberOfItems: listItems.length,
        itemListElement: listItems,
      },
      isPartOf: {
        '@type': 'WebSite',
        url: `${CANONICAL_HOST}/`,
        name: 'BexoBD Dropshipping',
      },
    },
    buildBreadcrumbSchema([
      { name: 'হোম', path: '/' },
      { name: 'পণ্যসমূহ', path: '/products' },
    ]),
  ];
}

export function buildServicesSchemas(): Record<string, unknown>[] {
  const meta = ROUTE_META_MAP['/services'];
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: meta.title,
      url: getCanonicalForPath('/services'),
      description: meta.description,
      inLanguage: 'bn-BD',
      mainEntity: {
        '@type': 'ItemList',
        name: 'BexoBD ড্রপশিপিং ও রিসেলিং সার্ভিসসমূহ',
        numberOfItems: SERVICES_DATA.length,
        itemListElement: SERVICES_DATA.map((svc, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          item: {
            '@type': 'Service',
            name: svc.title,
            description: svc.description,
            areaServed: {
              '@type': 'Country',
              name: 'Bangladesh',
            },
            provider: {
              '@type': 'Organization',
              name: 'BexoBD Dropshipping',
              url: `${CANONICAL_HOST}/`,
            },
          },
        })),
      },
      isPartOf: {
        '@type': 'WebSite',
        url: `${CANONICAL_HOST}/`,
        name: 'BexoBD Dropshipping',
      },
    },
    buildBreadcrumbSchema([
      { name: 'হোম', path: '/' },
      { name: 'সার্ভিস', path: '/services' },
    ]),
  ];
}

export function buildContactSchemas(contact?: SeoContactSettingsInput): Record<string, unknown>[] {
  const meta = ROUTE_META_MAP['/contact'];
  const cleanPhone = (contact?.phone || '').trim();
  const cleanEmail = (contact?.email || '').trim();

  return [
    {
      '@context': 'https://schema.org',
      '@type': 'ContactPage',
      name: meta.title,
      url: getCanonicalForPath('/contact'),
      description: meta.description,
      inLanguage: 'bn-BD',
      mainEntity: {
        '@type': 'Organization',
        name: 'BexoBD Dropshipping',
        url: `${CANONICAL_HOST}/`,
        ...(cleanPhone ? { telephone: cleanPhone } : {}),
        ...(cleanEmail ? { email: cleanEmail } : {}),
        address: {
          '@type': 'PostalAddress',
          addressLocality: 'Jhikargachha',
          addressRegion: 'Jashore',
          addressCountry: 'BD',
        },
      },
    },
    buildBreadcrumbSchema([
      { name: 'হোম', path: '/' },
      { name: 'যোগাযোগ', path: '/contact' },
    ]),
  ];
}

export function buildFaqSchemas(faqEntries: FaqEntry[] = FAQ_DATA): Record<string, unknown>[] {
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      inLanguage: 'bn-BD',
      mainEntity: faqEntries.map((item) => ({
        '@type': 'Question',
        name: item.q,
        acceptedAnswer: {
          '@type': 'Answer',
          text: item.a,
        },
      })),
    },
    buildBreadcrumbSchema([
      { name: 'হোম', path: '/' },
      { name: 'সাধারণ জিজ্ঞাসা (FAQ)', path: '/faq' },
    ]),
  ];
}

export function buildLegalSchemas(path: '/privacy-policy' | '/terms'): Record<string, unknown>[] {
  const meta = ROUTE_META_MAP[path];
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: meta.title,
      url: getCanonicalForPath(path),
      description: meta.description,
      inLanguage: 'bn-BD',
      isPartOf: {
        '@type': 'WebSite',
        url: `${CANONICAL_HOST}/`,
        name: 'BexoBD Dropshipping',
      },
    },
    buildBreadcrumbSchema([
      { name: 'হোম', path: '/' },
      { name: meta.breadcrumbName || path, path },
    ]),
  ];
}
