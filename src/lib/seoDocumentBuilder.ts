import {
  CANONICAL_HOST,
  DEFAULT_OG_IMAGE_URL,
  ROUTE_META_MAP,
  getCanonicalForPath,
  resolveSeoProductImageUrl,
  buildHomeSchemas,
  buildAboutSchemas,
  buildProductsSchemas,
  buildServicesSchemas,
  buildContactSchemas,
  buildFaqSchemas,
  buildLegalSchemas,
  buildBreadcrumbSchema,
  clampProductTitle,
  formatCleanProductMetaDescription,
  getFaqMetaDescription,
} from '../data/seoRoutes.js';
import { buildDynamicFaqData } from '../data/faqData.js';
import { SERVICES_DATA } from '../data/servicesData.js';
import { DEFAULT_MAIN_CATEGORIES } from '../data/defaultCategoriesData.js';
import { buildProductSlug } from './productSlug.js';

export interface ProductRecord {
  id: string;
  name: string;
  code?: string | null;
  description?: string | null;
  image_url?: string | null;
  gallery?: string[] | string | null;
  reseller_price?: number | null;
  stock_status?: string | null;
  updated_at?: string | null;
}

export interface SiteContactSnapshot {
  phone: string;
  whatsapp: string;
  email: string;
  hours?: string;
  officeAddress?: string;
  facebookUrl: string;
  youtubeUrl: string;
  telegramUrl: string;
  deliveryDhaka?: number;
  deliverySubDhaka?: number;
  deliveryOutside?: number;
  withdrawMin?: number;
  withdrawFee?: number;
  withdrawPayoutTime?: string;
}

export const EMPTY_SITE_CONTACT: SiteContactSnapshot = {
  phone: '01804462724',
  whatsapp: '8801804462724',
  email: 'bexobd@gmail.com',
  hours: 'সকাল ৯:০০ টা - রাত ১১:০০ টা (প্রতিদিন)',
  officeAddress: 'ঝিকরগাছা, যশোর, বাংলাদেশ',
  facebookUrl: '',
  youtubeUrl: '',
  telegramUrl: '',
  deliveryDhaka: 70,
  deliverySubDhaka: 100,
  deliveryOutside: 130,
  withdrawMin: 50,
  withdrawFee: 5,
  withdrawPayoutTime: '২৪ ঘণ্টার মধ্যে',
};

function toBengaliDigits(val: number): string {
  const bn = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return String(Math.max(0, Math.round(val))).replace(/\d/g, (d) => bn[Number(d)] ?? d);
}

function resolveSnapshotCharges(contact?: Partial<SiteContactSnapshot>) {
  const dhaka =
    contact?.deliveryDhaka !== undefined &&
    Number.isFinite(Number(contact.deliveryDhaka)) &&
    Number(contact.deliveryDhaka) >= 0
      ? Number(contact.deliveryDhaka)
      : (EMPTY_SITE_CONTACT.deliveryDhaka ?? 70);
  const subDhaka =
    contact?.deliverySubDhaka !== undefined &&
    Number.isFinite(Number(contact.deliverySubDhaka)) &&
    Number(contact.deliverySubDhaka) >= 0
      ? Number(contact.deliverySubDhaka)
      : (EMPTY_SITE_CONTACT.deliverySubDhaka ?? 100);
  const outside =
    contact?.deliveryOutside !== undefined &&
    Number.isFinite(Number(contact.deliveryOutside)) &&
    Number(contact.deliveryOutside) >= 0
      ? Number(contact.deliveryOutside)
      : (EMPTY_SITE_CONTACT.deliveryOutside ?? 130);
  const withdrawMin =
    contact?.withdrawMin !== undefined &&
    Number.isFinite(Number(contact.withdrawMin)) &&
    Number(contact.withdrawMin) >= 0
      ? Number(contact.withdrawMin)
      : (EMPTY_SITE_CONTACT.withdrawMin ?? 50);
  const withdrawFee =
    contact?.withdrawFee !== undefined &&
    Number.isFinite(Number(contact.withdrawFee)) &&
    Number(contact.withdrawFee) >= 0
      ? Number(contact.withdrawFee)
      : (EMPTY_SITE_CONTACT.withdrawFee ?? 5);

  return {
    dhaka,
    subDhaka,
    outside,
    withdrawMin,
    withdrawFee,
    dhakaBn: toBengaliDigits(dhaka),
    subDhakaBn: toBengaliDigits(subDhaka),
    outsideBn: toBengaliDigits(outside),
    withdrawMinBn: toBengaliDigits(withdrawMin),
    withdrawFeeBn: toBengaliDigits(withdrawFee),
  };
}

function buildFaqEntriesFromSnapshot(contact: SiteContactSnapshot) {
  const charges = resolveSnapshotCharges(contact);
  return buildDynamicFaqData({
    call_center_phone: contact.phone,
    call_center_whatsapp: contact.whatsapp,
    call_center_email: contact.email,
    call_center_hours: contact.hours || EMPTY_SITE_CONTACT.hours || '',
    office_address: contact.officeAddress || EMPTY_SITE_CONTACT.officeAddress || '',
    delivery_dhaka: charges.dhaka,
    delivery_sub_dhaka: charges.subDhaka,
    delivery_outside: charges.outside,
    withdraw_min_amount_numeric: charges.withdrawMin,
    withdraw_fee_numeric: charges.withdrawFee,
    withdraw_payout_time: contact.withdrawPayoutTime || EMPTY_SITE_CONTACT.withdrawPayoutTime || '',
  });
}

export interface HeadOptions {
  title: string;
  description: string;
  canonicalUrl?: string;
  lang: 'bn' | 'en';
  robots: 'index, follow' | 'noindex, nofollow';
  ogType?: 'website' | 'product';
  image?: string;
  origin?: string;
  schemas?: Record<string, unknown>[];
}

export function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function serializeJsonLd(payload: Record<string, unknown>): string {
  return JSON.stringify(payload)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function parseGalleryUrls(product: Pick<ProductRecord, 'image_url' | 'gallery'>): string[] {
  let list: string[] = [];
  if (Array.isArray(product.gallery)) {
    list = product.gallery.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
  } else if (typeof product.gallery === 'string' && product.gallery.trim()) {
    try {
      const parsed = JSON.parse(product.gallery);
      if (Array.isArray(parsed)) {
        list = parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
      }
    } catch {
      list = [product.gallery.trim()];
    }
  }
  const combined = [product.image_url, ...list].filter(
    (x): x is string => typeof x === 'string' && x.trim().length > 0
  );
  return Array.from(new Set(combined));
}

function renderNavHeader(): string {
  return `<header class="bexo-pre-header">
  <nav class="bexo-pre-nav" aria-label="প্রধান নেভিগেশন">
    <div class="bexo-pre-brand-group">
      <a class="bexo-pre-brand" href="/">
        <img src="/assets/aistudio/bexo_logo_exact.png" width="40" height="40" decoding="sync" onerror="this.onerror=null;this.src='/favicon-192x192.png';" alt="BexoBD Dropshipping Logo" class="bexo-pre-logo" />
        <span class="bexo-pre-brand-text">
          <span class="bexo-pre-brand-title"><span class="bexo-pre-brand-bexo">Bexo</span><span class="bexo-pre-brand-bd">BD</span></span>
          <span class="bexo-pre-brand-sub">DROPSHIPPING</span>
        </span>
      </a>
      <span class="bexo-pre-spinner-slot" aria-hidden="true"></span>
    </div>
    <ul class="bexo-pre-links">
      <li><a href="/">হোম</a></li>
      <li><a href="/about">আমাদের সম্পর্কে</a></li>
      <li><a href="/products">পণ্যসমূহ</a></li>
      <li><a href="/services">সার্ভিস</a></li>
      <li><a href="/contact">যোগাযোগ</a></li>
    </ul>
    <div class="bexo-pre-actions">
      <a class="bexo-pre-login" href="/login" rel="nofollow">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20 21V19A4 4 0 0 0 16 15H8A4 4 0 0 0 4 19V21" fill="#F1E0CE" stroke="#1B1610" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="7" r="4" fill="#F6C974" stroke="#1B1610" stroke-width="2"/></svg>
        <span>লগইন</span>
      </a>
      <a class="bexo-pre-btn bexo-pre-btn-sm" href="/register" rel="nofollow">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M16 21V19A4 4 0 0 0 12 15H5A4 4 0 0 0 1 19V21" fill="#F1E0CE" stroke="#1B1610" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="8.5" cy="7" r="4" fill="#F6C974" stroke="#1B1610" stroke-width="2"/><line x1="20" y1="8" x2="20" y2="14" stroke="#EF7F3C" stroke-width="2.5" stroke-linecap="round"/><line x1="23" y1="11" x2="17" y2="11" stroke="#EF7F3C" stroke-width="2.5" stroke-linecap="round"/></svg>
        <span>রেজিস্ট্রেশন করুন</span>
      </a>
    </div>
    <div class="bexo-pre-menu-wrap">
      <button type="button" class="bexo-pre-menu-btn" aria-label="মেনু খুলুন" aria-expanded="false">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" x2="20" y1="12" y2="12"/><line x1="4" x2="20" y1="6" y2="6"/><line x1="4" x2="20" y1="18" y2="18"/></svg>
      </button>
    </div>
  </nav>
</header>`;
}

export function buildContactListItemsHtml(contact: SiteContactSnapshot): string[] {
  const items: string[] = [];
  const cleanPhoneHref = contact.phone.replace(/[^\d+]/g, '');
  if (contact.phone && cleanPhoneHref) {
    items.push(
      `<li><a href="tel:${escapeHtml(cleanPhoneHref)}">হেল্পলাইন: ${escapeHtml(contact.phone)}</a></li>`
    );
  }
  const waRaw = contact.whatsapp.replace(/\D/g, '');
  if (contact.whatsapp.startsWith('http')) {
    items.push(
      `<li><a href="${escapeHtml(contact.whatsapp)}" target="_blank" rel="noopener noreferrer">WhatsApp সাপোর্ট</a></li>`
    );
  } else if (waRaw) {
    const fullWa = waRaw.startsWith('88') ? waRaw : `88${waRaw.replace(/^0/, '0')}`;
    items.push(
      `<li><a href="https://wa.me/${escapeHtml(fullWa)}" target="_blank" rel="noopener noreferrer">WhatsApp: ${escapeHtml(contact.whatsapp)}</a></li>`
    );
  }
  if (contact.email) {
    items.push(
      `<li><a href="mailto:${escapeHtml(contact.email)}">ইমেইল: ${escapeHtml(contact.email)}</a></li>`
    );
  }
  const cleanAddress = (contact.officeAddress || '').trim() || 'ঝিকরগাছা, যশোর, বাংলাদেশ';
  const cleanHours = (contact.hours || '').trim() || 'সকাল ৯:০০ টা - রাত ১১:০০ টা (প্রতিদিন)';
  items.push(`<li>অফিসের ঠিকানা: ${escapeHtml(cleanAddress)}</li>`);
  items.push(`<li>সাপোর্ট সময়: ${escapeHtml(cleanHours)}</li>`);
  return items;
}

function renderSiteFooter(contact: SiteContactSnapshot): string {
  const contactItems = buildContactListItemsHtml(contact).join('\n      ');
  return `<footer class="bexo-pre-footer">
  <section>
    <p><strong>BexoBD Dropshipping</strong> — বাংলাদেশের ড্রপশিপিং ও হোলসেল রিসেলিং প্ল্যাটফর্ম। বিনা স্টকে সারা দেশে ৬৪ জেলায় ক্যাশ অন ডেলিভারি সুবিধা ও জিরো রিটার্ন চার্জ।</p>
  </section>
  <nav aria-label="ফুটার নেভিগেশন">
    <h2>দ্রুত লিংক</h2>
    <ul>
      <li><a href="/">হোম</a></li>
      <li><a href="/about">আমাদের সম্পর্কে</a></li>
      <li><a href="/products">পণ্যসমূহ</a></li>
      <li><a href="/services">সার্ভিস</a></li>
    </ul>
    <h2>সহায়তা ও নীতিমালা</h2>
    <ul>
      <li><a href="/faq">সাধারণ জিজ্ঞাসা</a></li>
      <li><a href="/contact">যোগাযোগ</a></li>
      <li><a href="/privacy-policy">গোপনীয়তা নীতিমালা</a></li>
      <li><a href="/terms">ব্যবহারের শর্তাবলী</a></li>
      <li><a href="/register" rel="nofollow">রেজিস্ট্রেশন করুন</a></li>
    </ul>
  </nav>
  <section>
    <h2>যোগাযোগ ও সাপোর্ট</h2>
    <ul>
      ${contactItems}
    </ul>
    <p>© ২০২৬ BexoBD Dropshipping. সর্বস্বত্ব সংরক্ষিত।</p>
  </section>
</footer>`;
}

export type PrerenderRouteKind = 'home' | 'products' | 'product' | 'page' | 'notfound';

function renderBootSkeletonHtml(routeKind: PrerenderRouteKind): string {
  if (routeKind === 'notfound') return '';

  if (routeKind === 'products') {
    const cards = Array.from({ length: 8 })
      .map(
        () => `<div class="bexo-skel-card">
          <div class="bexo-skel-box bexo-skel-thumb"></div>
          <div class="bexo-skel-box bexo-skel-line-md"></div>
          <div class="bexo-skel-box bexo-skel-line-sm"></div>
        </div>`
      )
      .join('');
    return `<div class="bexo-boot-skeleton" aria-busy="true" aria-label="প্রোডাক্ট লোড হচ্ছে">
      <div class="bexo-skel-wrap">
        <div class="bexo-skel-topbar">
          <div class="bexo-skel-box bexo-skel-search"></div>
          <div class="bexo-skel-pill"><span class="bexo-skel-dot"></span><span>প্রোডাক্ট লোড হচ্ছে...</span></div>
        </div>
        <div class="bexo-skel-grid">${cards}</div>
      </div>
    </div>`;
  }

  if (routeKind === 'product') {
    return `<div class="bexo-boot-skeleton" aria-busy="true" aria-label="পণ্যের তথ্য লোড হচ্ছে">
      <div class="bexo-skel-wrap">
        <div class="bexo-skel-detail">
          <div class="bexo-skel-box bexo-skel-hero-img"></div>
          <div class="bexo-skel-detail-info">
            <div class="bexo-skel-pill"><span class="bexo-skel-dot"></span><span>পণ্যের তথ্য লোড হচ্ছে...</span></div>
            <div class="bexo-skel-box bexo-skel-title"></div>
            <div class="bexo-skel-box bexo-skel-line-lg"></div>
            <div class="bexo-skel-stats-row">
              <div class="bexo-skel-box bexo-skel-stat"></div>
              <div class="bexo-skel-box bexo-skel-stat"></div>
              <div class="bexo-skel-box bexo-skel-stat"></div>
            </div>
            <div class="bexo-skel-box bexo-skel-btn"></div>
          </div>
        </div>
      </div>
    </div>`;
  }

  return `<div class="bexo-boot-skeleton" aria-busy="true" aria-label="পেজ লোড হচ্ছে">
    <div class="bexo-skel-wrap">
      <div class="bexo-skel-page-card">
        <div class="bexo-skel-pill"><span class="bexo-skel-dot"></span><span>পেজ লোড হচ্ছে...</span></div>
        <div class="bexo-skel-box bexo-skel-title"></div>
        <div class="bexo-skel-box bexo-skel-line-lg"></div>
        <div class="bexo-skel-box bexo-skel-line-md"></div>
        <div class="bexo-skel-box bexo-skel-banner"></div>
      </div>
    </div>
  </div>`;
}

export function wrapPageBody(
  innerMainHtml: string,
  contact: SiteContactSnapshot = EMPTY_SITE_CONTACT,
  isHomeHero = false,
  routeKind: PrerenderRouteKind = isHomeHero ? 'home' : 'page'
): string {
  const skeletonHtml = renderBootSkeletonHtml(routeKind);
  const hideSeoOnJs = routeKind !== 'notfound';
  return `<div class="bexo-prerender-shell">
<style>
.bexo-prerender-shell{min-height:100vh;background:#f8fafc;color:#0f172a;font-family:'Hind Siliguri','Plus Jakarta Sans',system-ui,-apple-system,sans-serif;line-height:1.65;padding:0 0 64px}
.bexo-prerender-shell a{color:#104b98;text-decoration:none;font-weight:600}
.bexo-prerender-shell a:hover{text-decoration:underline;color:#c2410c}
.bexo-pre-header{position:sticky;top:0;z-index:50;width:100%;background:#ffffff;border-bottom:1px solid #e2e8f0}
.bexo-pre-nav{max-width:1280px;margin:0 auto;padding:0 16px;height:80px;display:flex;align-items:center;justify-content:space-between;gap:12px}
.bexo-pre-brand-group{display:flex;align-items:center;gap:8px;flex-shrink:0}
.bexo-pre-brand{display:inline-flex;align-items:center;gap:10px;min-height:44px;text-decoration:none!important;white-space:nowrap;flex-shrink:0}
.bexo-pre-logo{width:40px;height:40px;border-radius:12px;object-fit:contain;background:#ffffff;padding:4px;box-shadow:0 4px 10px rgba(249,115,22,0.15)}
.bexo-pre-brand-text{display:flex;flex-direction:column;line-height:1.25}
.bexo-pre-brand-title{font-weight:700;font-size:20px;letter-spacing:-0.03em;text-transform:uppercase;color:#0f172a}
.bexo-pre-brand-bexo{color:#c8161d}
.bexo-pre-brand-bd{color:#104b98}
.bexo-pre-brand-sub{font-size:10px;font-weight:500;letter-spacing:0.1em;color:#475569;text-transform:uppercase}
.bexo-pre-spinner-slot{width:24px;height:24px;flex-shrink:0}
.bexo-pre-links{list-style:none;display:none;align-items:center;gap:20px;margin:0;padding:0;font-size:14px}
.bexo-pre-links a{color:#334155;padding:0 6px;min-height:44px;display:inline-flex;align-items:center;white-space:nowrap;font-weight:500}
.bexo-pre-actions{display:none;align-items:center;gap:10px;flex-shrink:0}
.bexo-pre-login{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:44px;padding:8px 16px;border-radius:9999px;border:1px solid #cbd5e1;background:#f8fafc;color:#1e293b!important;font-size:14px;font-weight:600;white-space:nowrap;text-decoration:none!important}
.bexo-pre-menu-wrap{display:flex;align-items:center;gap:8px;flex-shrink:0}
.bexo-pre-menu-btn{min-width:44px;min-height:44px;padding:4px;display:inline-flex;align-items:center;justify-content:center;border-radius:12px;border:none;background:transparent;color:#334155;cursor:pointer}
.bexo-pre-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:48px;padding:12px 24px;border-radius:12px;font-weight:700;font-size:14px;background:#c2410c;color:#ffffff!important;text-decoration:none!important;white-space:nowrap;box-shadow:0 10px 15px -3px rgba(194,65,12,0.2)}
.bexo-pre-btn:hover{background:#9a3412;color:#ffffff!important}
.bexo-pre-btn-sm{min-height:44px;padding:8px 20px;border-radius:9999px;font-size:14px;background:linear-gradient(to right,#c2410c,#b91c1c);box-shadow:0 4px 12px rgba(234,88,12,0.2)}
.bexo-pre-btn-navy{background:#104b98;box-shadow:0 10px 15px -3px rgba(16,75,152,0.2)}
.bexo-pre-btn-navy:hover{background:#0c3a76}
.bexo-pre-btn-secondary{background:#f1f5f9;color:#0f172a!important;border:1px solid #cbd5e1;box-shadow:none}
.bexo-pre-main{max-width:1180px;margin:20px auto 28px;background:#ffffff;border:1px solid #e2e8f0;border-radius:20px;padding:28px 20px;box-shadow:0 6px 24px rgba(15,23,42,0.04)}
.bexo-pre-main.bexo-pre-home{max-width:100%;margin:0;background:transparent;border:none;border-radius:0;padding:0;box-shadow:none}
.bexo-pre-hero-band{background:linear-gradient(to bottom,#f8fafc,#ffffff,#f8fafc);border-bottom:1px solid #e2e8f0;padding:24px 0 32px}
.bexo-pre-hero-container{max-width:1280px;margin:0 auto;padding:0 16px}
.bexo-pre-hero-grid{display:flex;flex-direction:column;align-items:center;text-align:center;padding:8px 0}
.bexo-pre-hero-copy{width:100%;max-width:672px}
.bexo-pre-badge{display:inline-flex;align-items:center;gap:8px;padding:6px 14px;border-radius:9999px;border:1px solid #fed7aa;background:#fff7ed;color:#c2410c;font-size:12px;font-weight:700;letter-spacing:0.025em;margin-bottom:16px}
.bexo-pre-main h1{font-size:28px;line-height:1.25;color:#0f172a;margin:0 0 14px;font-weight:900}
.bexo-pre-main.bexo-pre-home h1{font-size:30px;line-height:1.2;letter-spacing:-0.025em;margin:0 0 16px}
.bexo-hl-orange{color:#c2410c}
.bexo-hl-blue{color:#104b98}
.bexo-pre-main h2{font-size:20px;color:#104b98;margin:24px 0 8px;font-weight:800}
.bexo-pre-main h3{font-size:16px;color:#1e293b;margin:16px 0 6px;font-weight:700}
.bexo-pre-main p,.bexo-pre-main li{color:#334155;font-size:15px}
.bexo-pre-hero-sub{font-size:14px!important;line-height:1.625!important;color:#334155!important;padding:0 8px;margin:0 auto 16px;max-width:576px}
.bexo-pre-cta-row{display:flex;flex-direction:column;align-items:stretch;justify-content:center;gap:12px;padding-top:8px;width:100%;max-width:448px;margin:0 auto 16px}
.bexo-pre-policy{font-size:12px!important;color:#475569!important;margin:0}
.bexo-pre-hero-visual{width:100%;margin-top:24px;display:flex;flex-direction:column;align-items:center;justify-content:center}
.bexo-pre-visual-card{width:100%;max-width:440px;margin:0 auto}
.bexo-pre-visual-head{display:none}
.bexo-pre-svg-slot{width:100%;aspect-ratio:670/480;border-radius:16px;background:linear-gradient(135deg,#FFFBF7,#FFF1E6);display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box}
.bexo-pre-svg-preview{display:inline-flex;align-items:center;gap:8px;padding:8px 14px;border-radius:9999px;background:#ffffff;border:1px solid #fed7aa;color:#104b98;font-size:13px;font-weight:700;box-shadow:0 2px 8px rgba(15,23,42,0.06)}
.bexo-pre-cap-slot{min-height:64px;margin-top:12px;padding:0 4px;display:flex;align-items:flex-start;gap:10px}
.bexo-pre-cap-pill{flex-shrink:0;padding:4px 10px;border-radius:9999px;background:#fff7ed;border:1px solid #fed7aa;color:#c2410c;font-weight:700;font-size:12px}
.bexo-pre-cap-text{margin:0!important;font-weight:600;font-size:14px!important;color:#0f172a!important;line-height:1.375!important}
.bexo-pre-seg-row{display:flex;gap:6px;margin-top:8px;padding:0 4px}
.bexo-pre-seg{flex:1;height:6px;border-radius:9999px;background:#ffedd5;overflow:hidden}
.bexo-pre-stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:24px 0 0}
.bexo-pre-stat-card{background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;padding:20px;text-align:center;box-shadow:0 1px 2px rgba(15,23,42,0.05)}
.bexo-pre-stat-icon{width:40px;height:40px;margin:0 auto 10px;border-radius:9999px;background:#fff7ed;border:1px solid #fed7aa;display:flex;align-items:center;justify-content:center;color:#104b98}
.bexo-pre-stat-val{min-height:28px;display:flex;align-items:center;justify-content:center;font-size:20px;font-weight:800;color:#c2410c;margin-bottom:4px}
.bexo-pre-stat-empty{opacity:0}
.bexo-pre-stat-lbl{font-size:12px;font-weight:600;color:#334155}
.bexo-pre-home-body{max-width:1280px;margin:0 auto;padding:24px 16px 0}
.bexo-pre-home-section{background:#ffffff;border:1px solid #e2e8f0;border-radius:18px;padding:20px 18px;margin-top:16px}
.bexo-pre-footer{max-width:1280px;margin:0 auto;border-top:1px solid #e2e8f0;padding:22px 16px 0;font-size:14px;color:#475569}
.bexo-pre-footer h2{font-size:13px;color:#0f172a;margin:16px 0 8px;font-weight:800}
.bexo-pre-footer ul{list-style:none;padding:0;margin:0 0 12px;display:flex;flex-wrap:wrap;gap:8px 18px}
.bexo-boot-skeleton{display:none}
${hideSeoOnJs ? 'html.bexo-js .bexo-prerender-seo-body{display:none!important}\nhtml.bexo-js .bexo-boot-skeleton{display:block}' : ''}
.bexo-skel-wrap{max-width:1280px;margin:20px auto;padding:0 16px}
.bexo-skel-topbar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;margin-bottom:18px}
.bexo-skel-pill{display:inline-flex;align-items:center;gap:8px;padding:6px 14px;border-radius:9999px;background:#fff7ed;border:1px solid #fed7aa;color:#c2410c;font-size:12px;font-weight:700}
.bexo-skel-dot{width:8px;height:8px;border-radius:9999px;background:#ea580c;animation:bexo-pulse 1s ease-in-out infinite}
.bexo-skel-box{border-radius:12px;background:linear-gradient(90deg,#e2e8f0 25%,#f1f5f9 50%,#e2e8f0 75%);background-size:200% 100%;animation:bexo-shimmer 1.4s ease-in-out infinite}
.bexo-skel-search{height:44px;flex:1;min-width:220px;max-width:460px;border-radius:9999px}
.bexo-skel-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.bexo-skel-card{display:flex;flex-direction:column;gap:8px}
.bexo-skel-thumb{width:100%;aspect-ratio:1/1;border-radius:14px}
.bexo-skel-line-md{height:14px;width:82%;margin:0 auto;border-radius:6px}
.bexo-skel-line-sm{height:12px;width:48%;margin:0 auto;border-radius:6px}
.bexo-skel-line-lg{height:16px;width:92%;border-radius:8px}
.bexo-skel-title{height:28px;width:72%;border-radius:10px}
.bexo-skel-detail{display:grid;grid-template-columns:1fr;gap:20px;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;padding:16px}
.bexo-skel-hero-img{width:100%;aspect-ratio:1/1;border-radius:14px}
.bexo-skel-detail-info{display:flex;flex-direction:column;gap:14px}
.bexo-skel-stats-row{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.bexo-skel-stat{height:42px}
.bexo-skel-btn{height:48px;width:100%;max-width:260px}
.bexo-skel-page-card{background:#ffffff;border:1px solid #e2e8f0;border-radius:18px;padding:24px;display:flex;flex-direction:column;gap:14px}
.bexo-skel-banner{height:200px;width:100%;border-radius:16px}
@keyframes bexo-shimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}
@keyframes bexo-pulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.45;transform:scale(.85)}}
@media (min-width:640px){.bexo-pre-nav{padding:0 24px}.bexo-pre-brand-title{font-size:24px}.bexo-pre-hero-band{padding:24px 0 40px}.bexo-pre-hero-container{padding:0 24px}.bexo-pre-hero-grid{padding:8px 0 16px}.bexo-pre-main.bexo-pre-home h1{font-size:48px}.bexo-pre-hero-sub{font-size:18px!important}.bexo-pre-cta-row{flex-direction:row;align-items:center;gap:16px;max-width:none}.bexo-pre-btn{font-size:16px}.bexo-pre-policy{font-size:14px!important}.bexo-pre-cap-slot{min-height:56px}.bexo-pre-cap-text{font-size:16px!important}.bexo-pre-stats{gap:24px;margin-top:32px}.bexo-pre-stat-card{padding:24px}.bexo-pre-stat-val{min-height:32px;font-size:24px}.bexo-pre-stat-lbl{font-size:14px}.bexo-skel-wrap{padding:0 24px}.bexo-skel-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}}
@media (min-width:768px){.bexo-pre-actions{display:flex}.bexo-pre-stats{grid-template-columns:repeat(4,minmax(0,1fr))}.bexo-skel-grid{grid-template-columns:repeat(4,minmax(0,1fr))}.bexo-skel-detail{grid-template-columns:5fr 7fr;padding:24px}}
@media (min-width:1024px){.bexo-pre-nav{padding:0 32px}.bexo-pre-links{display:flex}.bexo-pre-menu-wrap{display:none}.bexo-pre-hero-band{padding:56px 0 80px}.bexo-pre-hero-container{padding:0 32px}.bexo-pre-hero-grid{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:32px;text-align:left;padding:16px 0 40px}.bexo-pre-hero-copy{grid-column:span 7/span 7;max-width:none}.bexo-pre-main.bexo-pre-home h1{font-size:60px;margin-bottom:24px}.bexo-pre-hero-sub{padding:0;margin:0 0 24px;max-width:none}.bexo-pre-cta-row{justify-content:flex-start;margin:0 0 24px}.bexo-pre-btn{border-radius:9999px;padding:12px 32px}.bexo-pre-btn.bexo-pre-btn-sm{padding:8px 20px}.bexo-pre-hero-visual{grid-column:span 5/span 5;margin-top:0}.bexo-pre-visual-card{max-width:660px;background:#ffffff;border:1px solid #ffedd5;border-radius:24px;padding:20px;box-shadow:0 20px 25px -5px rgba(15,23,42,0.1)}.bexo-pre-visual-head{display:flex;align-items:center;justify-content:space-between;height:44px;margin-bottom:8px;padding:0 4px;font-size:14px;font-weight:700;color:#104b98}.bexo-pre-stat-val{min-height:36px;font-size:30px}.bexo-skel-wrap{padding:0 32px}.bexo-skel-grid{grid-template-columns:repeat(5,minmax(0,1fr))}}
html.dark .bexo-prerender-shell{background:#020617;color:#e2e8f0}
html.dark .bexo-prerender-shell a{color:#fb923c}
html.dark .bexo-pre-header{background:#030712;border-color:rgba(30,41,59,0.8)}
html.dark .bexo-pre-hero-band{background:#030712;border-color:rgba(30,41,59,0.8)}
html.dark .bexo-pre-main,html.dark .bexo-pre-stat-card,html.dark .bexo-pre-home-section,html.dark .bexo-pre-visual-card,html.dark .bexo-skel-detail,html.dark .bexo-skel-page-card{background:#0f172a;border-color:#1e293b}
html.dark .bexo-pre-main.bexo-pre-home{background:transparent;border-color:transparent}
html.dark .bexo-pre-brand-title,html.dark .bexo-pre-main h1{color:#ffffff!important}
html.dark .bexo-pre-brand-bd,html.dark .bexo-hl-blue{color:#60a5fa}
html.dark .bexo-hl-orange,html.dark .bexo-pre-stat-val{color:#fb923c}
html.dark .bexo-pre-brand-sub,html.dark .bexo-pre-stat-lbl,html.dark .bexo-pre-policy{color:#94a3b8!important}
html.dark .bexo-pre-menu-btn{color:#cbd5e1}
html.dark .bexo-pre-links a,html.dark .bexo-pre-login{color:#e2e8f0!important;border-color:#334155;background:#0f172a}
html.dark .bexo-pre-badge,html.dark .bexo-pre-cap-pill,html.dark .bexo-skel-pill{background:rgba(124,45,18,0.4);border-color:rgba(249,115,22,0.3);color:#fdba74}
html.dark .bexo-pre-stat-icon{background:rgba(124,45,18,0.5);border-color:#c2410c;color:#fdba74}
html.dark .bexo-pre-svg-slot{background:#0f172a;border:1px solid #1e293b}
html.dark .bexo-pre-svg-preview{background:#1e293b;border-color:#334155;color:#f8fafc}
html.dark .bexo-pre-cap-text{color:#f1f5f9!important}
html.dark .bexo-pre-seg{background:#1e293b}
html.dark .bexo-pre-main h2,html.dark .bexo-pre-footer h2{color:#f8fafc}
html.dark .bexo-pre-main h3,html.dark .bexo-pre-main p,html.dark .bexo-pre-main li{color:#cbd5e1}
html.dark .bexo-pre-hero-sub{color:#cbd5e1!important}
html.dark .bexo-pre-btn-secondary{background:#1e293b;color:#f8fafc!important;border-color:#334155}
html.dark .bexo-pre-footer{border-top-color:#1e293b;color:#94a3b8}
html.dark .bexo-skel-box{background:linear-gradient(90deg,#1e293b 25%,#334155 50%,#1e293b 75%);background-size:200% 100%}
</style>
${renderNavHeader()}
${skeletonHtml}
<div class="bexo-prerender-seo-body">
<main class="${isHomeHero ? 'bexo-pre-main bexo-pre-home' : 'bexo-pre-main'}">
${innerMainHtml}
</main>
${renderSiteFooter(contact)}
</div>
</div>`;
}

function formatCategoryLabel(c: { name: string; nameBn?: string }): string {
  const bn = (c.nameBn || '').trim();
  const en = (c.name || '').trim();
  if (bn && en && bn !== en) {
    return `${escapeHtml(bn)} (${escapeHtml(en)})`;
  }
  return escapeHtml(bn || en);
}

export function buildStaticBodyForRoute(
  routePath: string,
  products: ProductRecord[] = [],
  contact: SiteContactSnapshot = EMPTY_SITE_CONTACT
): string {
  const charges = resolveSnapshotCharges(contact);
  switch (routePath) {
    case '/':
      return wrapPageBody(`
  <section class="bexo-pre-hero-band">
    <div class="bexo-pre-hero-container">
      <div class="bexo-pre-hero-grid">
        <div class="bexo-pre-hero-copy">
          <div class="bexo-pre-badge">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/><path d="M20 3v4"/><path d="M22 5h-4"/><path d="M4 17v2"/><path d="M5 18H3"/></svg>
            <span>রিসেলার ও ড্রপশিপিং প্ল্যাটফর্ম</span>
          </div>
          <h1>BexoBD: বাংলাদেশের বিশ্বস্ত <span class="bexo-hl-orange">ড্রপশিপিং</span> ও <span class="bexo-hl-blue">রিসেলিং</span> প্ল্যাটফর্ম</h1>
          <p class="bexo-pre-hero-sub">নিজস্ব স্টক বা গুদাম ছাড়াই ফ্রি রেজিস্ট্রেশন করে আপনার ফেসবুক পেজ বা অনলাইন শপে পণ্য বিক্রি শুরু করুন — প্যাকিং ও ক্যাশ অন ডেলিভারি পরিচালনা করবে বেক্সো বিডি (BexoBD)।</p>
          <div class="bexo-pre-cta-row">
            <a class="bexo-pre-btn" href="/register" rel="nofollow">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M16 21V19A4 4 0 0 0 12 15H5A4 4 0 0 0 1 19V21" fill="#F1E0CE" stroke="#1B1610" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="8.5" cy="7" r="4" fill="#F6C974" stroke="#1B1610" stroke-width="2"/><line x1="20" y1="8" x2="20" y2="14" stroke="#EF7F3C" stroke-width="2.5" stroke-linecap="round"/><line x1="23" y1="11" x2="17" y2="11" stroke="#EF7F3C" stroke-width="2.5" stroke-linecap="round"/></svg>
              <span>রেজিস্ট্রেশন করুন</span>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>
            </a>
            <a class="bexo-pre-btn bexo-pre-btn-navy" href="/products">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M21 8L12 3L3 8V16L12 21L21 16V8Z" fill="#F1E0CE" stroke="#1B1610" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M3 8L12 13L21 8" stroke="#1B1610" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 13V21" stroke="#EF7F3C" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
              <span>পণ্যসমূহ দেখুন</span>
            </a>
          </div>
          <p class="bexo-pre-policy">নীতিমালা: প্রথম ২টি অর্ডারে ডেলিভারি চার্জ অগ্রিম ও রিটার্নে কোনো রিটার্ন চার্জ নেই — <a href="/terms">শর্তাবলী</a> ও <a href="/faq">FAQ দেখুন</a>।</p>
        </div>
        <div class="bexo-pre-hero-visual" aria-hidden="true">
          <div class="bexo-pre-visual-card">
            <div class="bexo-pre-visual-head"><span>ড্রপশিপিং কীভাবে কাজ করে</span></div>
            <div class="bexo-pre-svg-slot">
              <span class="bexo-pre-svg-preview">কাস্টমার অর্ডার → BexoBD গুদাম → COD ডেলিভারি → লাভ</span>
            </div>
            <div class="bexo-pre-cap-slot">
              <span class="bexo-pre-cap-pill">ধাপ ১</span>
              <p class="bexo-pre-cap-text">কাস্টমার BUY চাপ দিয়ে অর্ডার করে</p>
            </div>
            <div class="bexo-pre-seg-row">
              <span class="bexo-pre-seg"></span><span class="bexo-pre-seg"></span><span class="bexo-pre-seg"></span><span class="bexo-pre-seg"></span><span class="bexo-pre-seg"></span>
            </div>
          </div>
        </div>
      </div>
      <div class="bexo-pre-stats">
        <div class="bexo-pre-stat-card">
          <div class="bexo-pre-stat-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M21 8L12 3L3 8V16L12 21L21 16V8Z" fill="#F1E0CE" stroke="#1B1610" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M3 8L12 13L21 8" stroke="#1B1610" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 13V21" stroke="#EF7F3C" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg></div>
          <div class="bexo-pre-stat-val bexo-pre-stat-empty" aria-hidden="true">&nbsp;</div>
          <div class="bexo-pre-stat-lbl">সক্রিয় হোলসেল পণ্য</div>
        </div>
        <div class="bexo-pre-stat-card">
          <div class="bexo-pre-stat-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 2L14.5 8.5L21 11L14.5 13.5L12 20L9.5 13.5L3 11L9.5 8.5L12 2Z" fill="#F6C974" stroke="#1B1610" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></div>
          <div class="bexo-pre-stat-val bexo-pre-stat-empty" aria-hidden="true">&nbsp;</div>
          <div class="bexo-pre-stat-lbl">সক্রিয় পণ্য ক্যাটাগরি</div>
        </div>
        <div class="bexo-pre-stat-card">
          <div class="bexo-pre-stat-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="1" y="6" width="13" height="9" rx="1" fill="#F1E0CE" stroke="#1B1610" stroke-width="2"/><path d="M14 9H18L21 12V15H14V9Z" fill="#EF7F3C" stroke="#1B1610" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="5.5" cy="17.5" r="2.5" fill="#F6C974" stroke="#1B1610" stroke-width="2"/><circle cx="16.5" cy="17.5" r="2.5" fill="#F6C974" stroke="#1B1610" stroke-width="2"/></svg></div>
          <div class="bexo-pre-stat-val">${charges.dhakaBn}৳ / ${charges.subDhakaBn}৳ / ${charges.outsideBn}৳</div>
          <div class="bexo-pre-stat-lbl">ঢাকা · সাব-ঢাকা · সারাদেশ COD</div>
        </div>
        <div class="bexo-pre-stat-card">
          <div class="bexo-pre-stat-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" fill="#F6C974" stroke="#1B1610" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></div>
          <div class="bexo-pre-stat-val">${escapeHtml((contact.hours || 'সকাল ৯:০০ টা - রাত ১১:০০ টা (প্রতিদিন)').trim())}</div>
          <div class="bexo-pre-stat-lbl">দৈনিক সাপোর্ট ও অর্ডার সহায়তা</div>
        </div>
      </div>
    </div>
  </section>
  <div class="bexo-pre-home-body">
    <section class="bexo-pre-home-section">
      <h2>বাংলাদেশে BexoBD ড্রপশিপিং ও রিসেলিং যেভাবে কাজ করে</h2>
      <p>আপনি BexoBD ক্যাটালগ থেকে আমাদের যাচাইকৃত পাইকারি পণ্য নির্বাচন করে নিজের ফেসবুক পেজ, ইনস্টাগ্রাম, ই-কমার্স ওয়েবসাইট বা মার্কেটপ্লেসে মার্কেটিং করবেন। কাস্টমার অর্ডার কনফার্ম করলে আপনার BexoBD রিসেলার ড্যাশবোর্ডে কাস্টমারের নাম, মোবাইল নম্বর এবং ডেলিভারি ঠিকানাসহ অর্ডার বুকিং দেবেন। ঝিকরগাছা, যশোর কেন্দ্রীয় ওয়্যারহাউস টিম প্রতিটি পণ্যের মান যাচাই করে আপনার নিজস্ব শপের নামে ইনভয়েস তৈরি ও প্যাকেজিং সম্পন্ন করে কুরিয়ারে পাঠিয়ে দেয়।</p>
      <h3>একই দিনে বুকিং, COD ডেলিভারি ও জিরো রিটার্ন নীতিমালা</h3>
      <p>প্রতিদিন বিকেল ৩টার মধ্যে কনফার্ম হওয়া অর্ডারগুলো একই দিনে কুরিয়ারে বুকিং দেওয়া হয়। ঢাকা সিটির ভেতরে ডেলিভারি চার্জ ${charges.dhakaBn} টাকা (সময় ২৪-৪৮ ঘণ্টা), সাব-ঢাকা ${charges.subDhakaBn} টাকা এবং ঢাকার বাইরে ${charges.outsideBn} টাকা (সময় ৪৮-৭২ ঘণ্টা)। একই ঠিকানায় একাধিক প্রোডাক্ট একটি ডেলিভারি চার্জেই পাঠানো যায়। নতুন রিসেলারদের প্রথম ২টি অর্ডারে ডেলিভারি চার্জ অগ্রিম পরিশোধ করতে হয় (যাচাইকরণের পর অগ্রিম ছাড়াই COD বুকিং সুবিধা)। কোনো পার্সেল কাস্টমার কুরিয়ারের সামনে চেক করে রিসিভ না করলে আলাদা রিটার্ন চার্জ দিতে হয় না। বিস্তারিত নীতিমালা <a href="/faq">সাধারণ জিজ্ঞাসা</a> ও <a href="/terms">শর্তাবলী</a> পেজে দেখুন।</p>
      <h3>প্রফিট মার্জিন ও ওয়ালেট পেমেন্ট উত্তোলন</h3>
      <p>প্রতিটি প্রোডাক্টের নির্ধারিত হোলসেল মূল্যের ওপর আপনি নিজের মতো প্রফিট মার্জিন নির্ধারণ করতে পারেন। কাস্টমার ডেলিভারি ম্যানের সামনে পণ্য দেখে বুঝে নিয়ে মূল্য পরিশোধ করলে এবং ডেলিভারি সম্পন্ন হলে আপনার লাভ BexoBD ওয়ালেটে যুক্ত হয়। ওয়ালেট ব্যালেন্স বিকাশ (bKash), নগদ (Nagad), রকেট (Rocket) বা ব্যাংক অ্যাকাউন্টে উত্তোলন করা যায়।</p>
    </section>
    <section class="bexo-pre-home-section">
      <h2>জনপ্রিয় সার্ভিস ও হোলসেল ক্যাটাগরি</h2>
      <p>আমাদের প্ল্যাটফর্মে রেডিমেড ফ্যাশন, টিশার্ট, পাঞ্জাবি, মেয়েদের পোশাক, ব্যাগ, জুতা, ঘড়ি, স্মার্ট গ্যাজেট এবং ঘরের প্রয়োজনীয় বিভিন্ন ক্যাটাগরি রয়েছে। পাশাপাশি কাস্টম প্রিন্ট ও অটোমেটিক ড্রপশিপিং ই-কমার্স ওয়েবসাইট সেবাও পাবেন।</p>
      <ul>
        ${DEFAULT_MAIN_CATEGORIES.map((c) => `<li><strong>${formatCategoryLabel(c)}</strong> – পাইকারি ও রিসেলিং কালেকশন</li>`).join('\n        ')}
      </ul>
      <p>বিস্তারিত জানতে <a href="/products">পণ্যসমূহ</a>, <a href="/services">সার্ভিস</a>, <a href="/faq">সাধারণ জিজ্ঞাসা (FAQ)</a>, <a href="/about">আমাদের সম্পর্কে</a> এবং <a href="/contact">যোগাযোগ</a> পেজ ভিজিট করুন।</p>
    </section>
  </div>`, contact, true);

    case '/about':
      return wrapPageBody(`
  <h1>BexoBD সম্পর্কে – বাংলাদেশে বিশ্বস্ত ড্রপশিপিং ও রিসেলিং প্ল্যাটফর্ম</h1>
  <p>BexoBD Dropshipping হলো বাংলাদেশভিত্তিক একটি অনলাইন রিসেলিং এবং ড্রপশিপিং প্ল্যাটফর্ম। আমাদের মূল লক্ষ্য হলো দেশের তরুণ উদ্যোক্তা, শিক্ষার্থী, গৃহিণী এবং ক্ষুদ্র ব্যবসায়ীদের কোনো প্রাথমিক পুঁজি বা স্টক ঝুঁকি ছাড়াই নিজস্ব ই-কমার্স ব্যবসা গড়ে তুলতে সহায়তা করা। ঝিকরগাছা, যশোর থেকে আমাদের কেন্দ্রীয় ওয়্যারহাউস ও অপারেশন টিম সারা দেশের রিসেলারদের জন্য সাপ্লাই চেইন পরিচালনা করে।</p>
  <section>
    <h2>আমাদের মিশন: ঝুঁকিহীন ড্রপশিপিং ও সাপ্লাই চেইন</h2>
    <p>বাংলাদেশে অনলাইন ব্যবসা শুরু করতে গিয়ে অনেকেই নির্ভরযোগ্য পাইকারি সাপ্লায়ার, মানসম্মত পণ্য সোর্সিং, ব্র্যান্ডেড প্যাকেজিং এবং সময়মতো কুরিয়ার ডেলিভারি নিয়ে সমস্যায় পড়েন। BexoBD সরাসরি আমদানিকারক ও প্রস্তুতকারকদের সাথে কাজ করে যাচাইকৃত পাইকারি পণ্য সরবরাহ করে। প্রতিটি অর্ডার শিপমেন্টের আগে আমাদের কোয়ালিটি কন্ট্রোল টিম পণ্য পরীক্ষা করে আপনার শপের নিজস্ব ইনভয়েসসহ প্যাকিং সম্পন্ন করে।</p>
    <h3>সারা বাংলাদেশে ৬৪ জেলায় COD ডেলিভারি ও জিরো রিটার্ন চার্জ</h3>
    <p>আমরা দেশের ৬৪ জেলায় ক্যাশ অন ডেলিভারি সাপোর্ট দিয়ে থাকি। ঢাকা সিটির ভেতরে ডেলিভারি চার্জ ${charges.dhakaBn} টাকা (সময় ২৪-৪৮ ঘণ্টা), সাব-ঢাকা ${charges.subDhakaBn} টাকা এবং ঢাকার বাইরে ডেলিভারি চার্জ ${charges.outsideBn} টাকা (সময় ৪৮-৭২ ঘণ্টা)। প্রতিদিন বিকেল ৩টার মধ্যে কনফার্ম হওয়া অর্ডার একই দিনে কুরিয়ারে বুকিং দেওয়া হয়। নতুন রিসেলারদের ট্রাস্ট ভেরিফিকেশনের জন্য প্রথম ২টি অর্ডারে ডেলিভারি চার্জ অগ্রিম দেওয়ার পর থেকে বিনা অগ্রিমে অর্ডার পাঠানো যায়। কুরিয়ারের সামনে পণ্য চেক করে রিসিভ না করলে আলাদা রিটার্ন চার্জ দিতে হয় না।</p>
    <h3>প্রফিট ওয়ালেট, ই-কমার্স টুলস ও রিসেলার সাপোর্ট</h3>
    <p>রিসেলাররা কুরিয়ার রিটার্ন ট্র্যাকিং, ডেলিভারি স্ট্যাটাস এবং লাভের হিসাব রিয়েল-টাইমে ড্যাশবোর্ডে দেখতে পারেন। ডেলিভারি সম্পন্ন হওয়ার পর প্রফিট ওয়ালেটে যুক্ত হয় এবং বিকাশ, নগদ, রকেট বা ব্যাংকে উত্তোলন করা যায়। সাপোর্ট টিম ${(contact.hours || 'সকাল ৯:০০ টা - রাত ১১:০০ টা (প্রতিদিন)')} পর্যন্ত টিকেট, ফোন ও WhatsApp-এ সহায়তা দেয়।</p>
    <p>আরও জানতে <a href="/products">পণ্যসমূহ</a>, <a href="/services">সার্ভিস</a>, <a href="/faq">সাধারণ জিজ্ঞাসা</a> এবং <a href="/contact">যোগাযোগ</a> পেজ দেখুন।</p>
  </section>`, contact);

    case '/products': {
      const productSnippets =
        products.length > 0
          ? `<ul>${products
              .slice(0, 30)
              .map(
                (p) =>
                  `<li><a href="/products/${escapeHtml(buildProductSlug(p))}">${escapeHtml(p.name)}</a></li>`
              )
              .join('')}</ul>`
          : '';
      return wrapPageBody(`
  <h1>হোলসেল প্রোডাক্ট ক্যাটালগ – BexoBD Dropshipping Bangladesh</h1>
  <p>BexoBD হোলসেল প্রোডাক্ট ক্যাটালগে আমাদের যাচাইকৃত ড্রপশিপিং ও রিসেলিং পণ্যসমূহের ক্যাটাগরি দেখতে পাবেন। কোনো অগ্রিম স্টক না কিনেই আপনি বাংলাদেশের ৬৪ জেলায় ক্যাশ অন ডেলিভারি সুবিধায় বিক্রি করতে পারবেন। রিসেলার অ্যাকাউন্টে লগইন করে প্রতিটি পণ্যের পাইকারি দাম, লাইভ স্টক, সাইজ ও কালার ভ্যারিয়েশন দেখতে পাবেন।</p>
  <section>
    <h2>পাইকারি ও ড্রপশিপিং ক্যাটাগরি সমূহ</h2>
    <p>বেক্সো বিডিতে ছেলেদের টিশার্ট, ড্রপসোল্ডার, পলো শার্ট, পাঞ্জাবি, মেয়েদের ফ্যাশন, থ্রি পিস, শাড়ি, ব্যাগ, জুতা, ঘড়ি, কসমেটিকস, স্মার্ট গ্যাজেট এবং ঘরের নিত্যপ্রয়োজনীয় সামগ্রী পাওয়া যায়।</p>
    <ul>
      ${DEFAULT_MAIN_CATEGORIES.map((c) => `<li><strong>${formatCategoryLabel(c)}</strong> – বাংলাদেশের সেরা হোলসেল ও রিসেলিং কালেকশন।</li>`).join('\n      ')}
    </ul>
    ${productSnippets}
  </section>
  <section>
    <h2>ডেলিভারি চার্জ ও জিরো রিটার্ন সুরক্ষা</h2>
    <p>প্রতিটি প্রোডাক্টে রয়েছে যাচাইকৃত কোয়ালিটি। অর্ডার বুকিংয়ের পর প্রতিদিন বিকেল ৩টার মধ্যে কনফার্ম হওয়া পার্সেল একই দিনে আমাদের ঝিকরগাছা, যশোর কেন্দ্রীয় ওয়্যারহাউস থেকে প্যাকিং করে কুরিয়ারে পাঠানো হয়। ঢাকা সিটির ভেতরে ডেলিভারি চার্জ ${charges.dhakaBn} টাকা (২৪-৪৮ ঘণ্টা), সাব-ঢাকা ${charges.subDhakaBn} টাকা এবং ঢাকার বাইরে ${charges.outsideBn} টাকা (৪৮-৭২ ঘণ্টা)। প্রথম ২টি অর্ডারের পর অগ্রিম ডেলিভারি চার্জ ছাড়াই অর্ডার পাঠানো যায় এবং কাস্টমার কুরিয়ারের সামনে পণ্য চেক করে না নিলে আলাদা রিটার্ন চার্জ আরোপ করা হয় না।</p>
    <p>সফল ডেলিভারির পর আপনার লাভ রিসেলার ওয়ালেটে জমা হয়, যা বিকাশ, নগদ বা রকেটের মাধ্যমে উত্তোলনযোগ্য। বিস্তারিত জানতে <a href="/faq">সাধারণ জিজ্ঞাসা (FAQ)</a>, <a href="/services">সার্ভিস</a> অথবা <a href="/contact">যোগাযোগ</a> পেজ ভিজিট করুন।</p>
  </section>`, contact, false, 'products');
    }

    case '/services':
      return wrapPageBody(`
  <h1>আমাদের ড্রপশিপিং ও রিসেলিং সার্ভিসসমূহ – BexoBD Bangladesh</h1>
  <p>BexoBD Dropshipping বাংলাদেশে অনলাইন উদ্যোক্তা, রিসেলার, ডিজিটাল মার্কেটার ও সরবরাহকারীদের জন্য এক ছাতার নিচে সম্পূর্ণ ই-কমার্স ও ড্রপশিপিং ইকোসিস্টেম পরিচালনা করে। বিনা পুঁজিতে হোলসেল পণ্য সোর্সিং থেকে শুরু করে সারাদেশে ক্যাশ অন ডেলিভারি (COD delivery Bangladesh), কাস্টম প্রিন্ট, অটোমেটিক ই-কমার্স ওয়েবসাইট এবং প্রফিট ওয়ালেট পেমেন্ট পর্যন্ত প্রতিটি ধাপ পেশাদারভাবে সম্পন্ন হয়।</p>
  <section>
    <h2>BexoBD রিসেলিং ও বিজনেস সার্ভিসের তালিকা</h2>
    ${SERVICES_DATA.map(
      (svc) => `    <article>
      <h3>${escapeHtml(svc.modalTitle)}</h3>
      <p>${escapeHtml(svc.description.replace(/\s+/g, ' '))}</p>
    </article>`
    ).join('\n')}
  </section>
  <section>
    <h2>সারা বাংলাদেশে পূর্ণাঙ্গ অর্ডার ফুলফিলমেন্ট ও সাপোর্ট</h2>
    <p>পণ্য সোর্সিং, কোয়ালিটি চেক, আপনার শপের নামে কাস্টম ব্র্যান্ডেড ইনভয়েস ও প্যাকেজিং, ৬৪ জেলায় COD delivery Bangladesh (ঢাকায় ${charges.dhakaBn} টাকা, সাব-ঢাকা ${charges.subDhakaBn} টাকা, ঢাকার বাইরে ${charges.outsideBn} টাকা), প্রতিদিন বিকেল ৩টা পর্যন্ত একই দিনে কুরিয়ার বুকিং ও বিকাশ, নগদ বা রকেটে দ্রুত প্রফিট পেআউট—সবকিছু এক প্ল্যাটফর্ম থেকেই পরিচালিত হয়। বিস্তারিত জানতে <a href="/faq">FAQ</a>, <a href="/products">প্রোডাক্ট ক্যাটালগ</a> বা <a href="/contact">যোগাযোগ</a> পেজ দেখুন।</p>
  </section>`, contact);

    case '/contact': {
      const contactListItems = buildContactListItemsHtml(contact).join('\n      ');
      return wrapPageBody(`
  <h1>যোগাযোগ করুন – BexoBD Dropshipping Bangladesh Support</h1>
  <p>বাংলাদেশে ড্রপশিপিং ও রিসেলিং (dropshipping Bangladesh এবং reselling Bangladesh) সংক্রান্ত যেকোনো প্রশ্ন, হোলসেল অর্ডার কনফার্মেশন, ৬৪ জেলায় COD ডেলিভারি ট্র্যাকিং, রিসেলার অ্যাকাউন্ট ভেরিফিকেশন অথবা বিকাশ ও নগদ প্রফিট পেআউট সংক্রান্ত সহায়তার জন্য আমাদের অফিসিয়াল সাপোর্ট টিমের সাথে সরাসরি যোগাযোগ করুন।</p>
  <section>
    <h2>অফিসিয়াল হেল্পলাইন, WhatsApp, ইমেইল ও ঠিকানা</h2>
    <p>ঝিকরগাছা, যশোর (Jhikargachha, Jashore, Bangladesh) থেকে আমাদের কেন্দ্রীয় ওয়্যারহাউস ও কাস্টমার সাপোর্ট টিম প্রতিদিন রিসেলার এবং ভেন্ডরদের সহায়তা দিয়ে আসছে।</p>
    <ul>
      ${contactListItems}
    </ul>
    <h3>কল সেন্টার, ড্যাশবোর্ড সাপোর্ট টিকেট ও WhatsApp সহায়তা</h3>
    <p>নতুন উদ্যোক্তা বা সক্রিয় রিসেলার হিসেবে আপনার যদি কোনো প্রোডাক্টের স্টক, সাইজ, কালার ভ্যারিয়েশন বা হোলসেল মূল্য সম্পর্কে জানার প্রয়োজন হয়, তবে আমাদের লাইভ সাপোর্ট চ্যানেল অথবা কন্টাক্ট ফর্মের মাধ্যমে যোগাযোগ করতে পারেন। পাশাপাশি ড্যাশবোর্ডে লগইন করে সাপোর্ট টিকেট ওপেন করলে আপনার অর্ডার বা পেমেন্ট সমস্যার দ্রুত সমাধান দেওয়া হয়।</p>
    <h3>অর্ডার, কুরিয়ার ডেলিভারি ও পেমেন্ট সহায়তা নির্দেশিকা</h3>
    <p>কোনো অর্ডার বা ইনভয়েস সংক্রান্ত সহায়তা চাইলে অনুগ্রহ করে আপনার অর্ডার নম্বর (INV আইডি) এবং কাস্টমারের মোবাইল নম্বর প্রস্তুত রাখুন। প্রতিদিন বিকেল ৩টার মধ্যে কনফার্ম হওয়া অর্ডার একই দিনে কুরিয়ারে বুকিং হয় এবং ঢাকায় ২৪-৪৮ ঘণ্টায় (${charges.dhakaBn} টাকা), সাব-ঢাকা ${charges.subDhakaBn} টাকা ও ঢাকার বাইরে ৪৮-৭২ ঘণ্টায় (${charges.outsideBn} টাকা) হোম ডেলিভারি সম্পন্ন হয়। কুরিয়ার রিটার্ন আপডেট, ঠিকানা সংশোধন বা পেমেন্ট উইথড্রয়াল সংক্রান্ত অনুরোধ একই কার্যদিবসে যাচাই করে সমাধান করা হয়।</p>
    <h3>অফিস সময় ও নতুন রিসেলার অনবোর্ডিং সহায়তা</h3>
    <p>আমাদের অফিসিয়াল সাপোর্ট ডেস্ক ${(contact.hours || 'সকাল ৯:০০ টা - রাত ১১:০০ টা (প্রতিদিন)')} নতুন ও অভিজ্ঞ রিসেলারদের জন্য সক্রিয় থাকে। একাউন্ট ভেরিফিকেশন, প্রথম ২টি অর্ডারের অগ্রিম ডেলিভারি চার্জ প্রসেস কিংবা ড্যাশবোর্ড ব্যবহারের যেকোনো দিকনির্দেশনার জন্য নির্দ্বিধায় যোগাযোগ করুন।</p>
    <h3>ভেন্ডরশিপ, কাস্টম প্রিন্ট ও ই-কমার্স ওয়েবসাইট অনুসন্ধান</h3>
    <p>আপনি যদি প্রোডাক্টের প্রস্তুতকারক বা আমদানিকারক হিসেবে BexoBD প্ল্যাটফর্মে ভেন্ডর হতে চান, কিংবা নিজস্ব ব্র্যান্ডের অটোমেটিক ড্রপশিপিং ওয়েবসাইট প্যাকেজ বা কাস্টম প্রিন্ট সার্ভিস নিতে চান, তাহলে কন্টাক্ট ফর্ম অথবা লাইভ সাপোর্টের মাধ্যমে বার্তা পাঠান। সাধারণ প্রশ্নের দ্রুত উত্তরের জন্য <a href="/faq">সাধারণ জিজ্ঞাসা (FAQ)</a>, <a href="/products">প্রোডাক্ট ক্যাটালগ</a>, <a href="/about">আমাদের সম্পর্কে</a> এবং <a href="/services">সার্ভিসসমূহ</a> পেজ ভিজিট করুন।</p>
  </section>`, contact);
    }

    case '/faq':
      return wrapPageBody(`
  <h1>সাধারণ জিজ্ঞাসা (FAQ) – বাংলাদেশে ড্রপশিপিং ও COD ডেলিভারি</h1>
  <p>BexoBD Dropshipping Bangladesh প্ল্যাটফর্মে বিনা পুঁজিতে ড্রপশিপিং, হোলসেল রিসেলিং, অর্ডার বুকিং সময়সীমা, সারা দেশে ক্যাশ অন ডেলিভারি (COD delivery Bangladesh) চার্জ, জিরো রিটার্ন নীতিমালা এবং প্রফিট উইথড্রয়াল সম্পর্কে সচরাচর জিজ্ঞাসিত সকল প্রশ্ন ও অফিসিয়াল উত্তর নিচে দেওয়া হলো।</p>
  <section>
    <h2>ড্রপশিপিং ও রিসেলিং প্রশ্নোত্তর</h2>
    ${buildFaqEntriesFromSnapshot(contact)
      .map(
        (item) => `    <article>
      <h3>${escapeHtml(item.q)}</h3>
      <p>${escapeHtml(item.a)}</p>
    </article>`
      )
      .join('\n')}
  </section>
  <section>
    <h2>অতিরিক্ত নীতিমালা ও সাপোর্ট তথ্য</h2>
    <p>নতুন রিসেলাররা প্রথমে ২টি অর্ডারের ডেলিভারি চার্জ অগ্রিম পরিশোধ করে ট্রাস্ট ভেরিফিকেশন সম্পন্ন করার পর বিনা অগ্রিমে ৬৪ জেলায় ক্যাশ অন ডেলিভারি (COD) অর্ডার পাঠাতে পারবেন। প্রতিদিন বিকেল ৩টার মধ্যে কনফার্ম হওয়া অর্ডার একই দিনে কুরিয়ারে বুকিং হয় এবং কোনো রিটার্ন চার্জ কাটা হয় না। আরও জানতে <a href="/privacy-policy">প্রাইভেসি পলিসি</a>, <a href="/terms">শর্তাবলী</a>, <a href="/products">প্রোডাক্ট ক্যাটালগ</a> এবং <a href="/contact">যোগাযোগ</a> পেজ ভিজিট করুন।</p>
  </section>`, contact);

    case '/privacy-policy':
      return wrapPageBody(`
  <h1>প্রাইভেসি পলিসি (Privacy Policy) – BexoBD Dropshipping Bangladesh</h1>
  <p>BexoBD Dropshipping-এ আপনার এবং আপনার কাস্টমারদের ব্যক্তিগত তথ্যের সুরক্ষা আমাদের সর্বোচ্চ অগ্রাধিকার। এই প্রাইভেসি পলিসিতে বিস্তারিতভাবে বর্ণনা করা হয়েছে যে আমরা বাংলাদেশের ড্রপশিপিং ও রিসেলিং (dropshipping Bangladesh এবং reselling Bangladesh) সেবা পরিচালনার জন্য কীভাবে রিসেলার, ভেন্ডর ও কাস্টমারের তথ্য সংগ্রহ, ব্যবহার ও সুরক্ষিতভাবে সংরক্ষণ করি।</p>
  <section>
    <h2>১. সংগৃহীত তথ্যের ধরন ও ব্যবহার</h2>
    <p>রিসেলার অ্যাকাউন্ট তৈরি ও পরিচালনা, ৬৪ জেলায় ক্যাশ অন ডেলিভারি (COD delivery Bangladesh) অর্ডার প্রসেসিং এবং বিকাশ, নগদ বা রকেট প্রফিট উইথড্রয়াল সম্পন্ন করার জন্য আমরা রিসেলারের নাম, সচল মোবাইল নম্বর, ইমেইল ঠিকানা, অনলাইন শপ বা ফেসবুক পেজের নাম, জেলা, থানা, ডেলিভারি ঠিকানা এবং কাস্টমারের অর্ডার তথ্য সংগ্রহ করি। শুধুমাত্র অনুমোদিত কুরিয়ার পার্টনারদের মাধ্যমে পার্সেল ডেলিভারি সম্পন্ন করার জন্য প্রয়োজনীয় কাস্টমার ঠিকানা ও ফোন নম্বর ব্যবহার করা হয়। আপনার প্রোফাইল ও ওয়ালেট সুরক্ষিত রাখতে ফোন ও ইমেইল যাচাইকরণ প্রক্রিয়া অনুসরণ করা হয়।</p>
    <h2>২. তথ্যের ব্যবহার ও ডেটা নিরাপত্তা ব্যবস্থা</h2>
    <p>প্রতিদিন বিকেল ৩টার মধ্যে কনফার্ম হওয়া অর্ডার আমাদের ঝিকরগাছা, যশোর (Jhikargachha, Jashore, Bangladesh) ও কেন্দ্রীয় ওয়্যারহাউস থেকে আপনার শপের নামে ইনভয়েস তৈরি ও কুরিয়ার বুকিং দেওয়ার কাজে আপনার প্রদত্ত তথ্য ব্যবহৃত হয়। ঢাকা সিটির ভেতরে ডেলিভারি চার্জ ${charges.dhakaBn} টাকা (২৪-৪৮ ঘণ্টা), সাব-ঢাকা ${charges.subDhakaBn} টাকা এবং ঢাকার বাইরে ডেলিভারি চার্জ ${charges.outsideBn} টাকা (৪৮-৭২ ঘণ্টা)। বেক্সো বিডি কখনোই কোনো রিসেলারের বা গ্রাহকের ব্যক্তিগত ডাটা তৃতীয় পক্ষের বিজ্ঞাপনদাতা বা অননুমোদিত প্রতিষ্ঠানের কাছে বিক্রি বা সরবরাহ করে না।</p>
    <h3>সেশন, কুকিজ ও ইনভয়েস ভেরিফিকেশন সুরক্ষা</h3>
    <p>আপনার ড্যাশবোর্ড লগইন সেশন নিরাপদ রাখতে এনক্রিপ্টেড অথেনটিকেশন টোকেন এবং প্রয়োজনীয় ব্রাউজার স্টোরেজ (যেমন থিম পছন্দ ও অর্ডার কার্ট) ব্যবহৃত হয়। অফিসিয়াল ইনভয়েস ভেরিফিকেশন সিস্টেমে গ্রাহকের সংবেদনশীল তথ্য সর্বসাধারণের কাছ থেকে সুরক্ষিত রাখা হয় এবং প্রতিটি প্রোফাইল ও ওয়ালেট লেনদেন কঠোর অ্যাক্সেস কন্ট্রোল নীতিমালা দিয়ে নিয়ন্ত্রিত হয়। কুরিয়ার পার্টনারদের কাছে শুধুমাত্র ডেলিভারি সম্পন্ন করার প্রয়োজনীয় পার্সেল তথ্য পাঠানো হয় এবং সকল ট্রানজেকশন লগ নিরাপদ সার্ভারে সংরক্ষিত থাকে।</p>
    <h2>৩. রিসেলারদের অধিকার ও যোগাযোগ</h2>
    <p>আপনি যেকোনো সময় আপনার ড্যাশবোর্ডের প্রোফাইল সেটিংস থেকে ব্যক্তিগত বা শপের তথ্য হালনাগাদ করতে পারবেন। তথ্য সুরক্ষা, ডেটা আপডেট, পাসওয়ার্ড নিরাপত্তা বা অ্যাকাউন্ট সম্পর্কিত যেকোনো অনুরোধের জন্য আমাদের <a href="/contact">যোগাযোগ পেজ</a> অথবা ড্যাশবোর্ড সাপোর্ট টিকেটের মাধ্যমে যোগাযোগ করুন। আরও জানতে <a href="/terms">শর্তাবলী</a> এবং <a href="/faq">সাধারণ জিজ্ঞাসা (FAQ)</a> দেখুন।</p>
  </section>`, contact);

    case '/terms':
      return wrapPageBody(`
  <h1>শর্তাবলী (Terms &amp; Conditions) – BexoBD Dropshipping Bangladesh</h1>
  <p>BexoBD Dropshipping ওয়েবসাইট, রিসেলার ড্যাশবোর্ড ও হোলসেল সেবা ব্যবহারের মাধ্যমে আপনি নিচের শর্তাবলী ও নীতিমালাতে সম্মতি প্রদান করছেন। এই শর্তাবলী বাংলাদেশে ড্রপশিপিং, রিসেলিং (dropshipping Bangladesh এবং reselling Bangladesh), ৬৪ জেলায় ক্যাশ অন ডেলিভারি (COD delivery Bangladesh) এবং প্রফিট উত্তোলনের ক্ষেত্রে প্রযোজ্য।</p>
  <section>
    <h2>১. অর্ডার প্রসেসিং ও ক্যাশ অন ডেলিভারি (COD) নীতিমালা</h2>
    <p>BexoBD প্ল্যাটফর্মে কোনো অগ্রিম পণ্য স্টক না কিনেই রিসেলাররা নির্ধারিত পাইকারি মূল্যে অর্ডার সাবমিট করতে পারেন। ঢাকা সিটির মধ্যে ক্যাশ অন ডেলিভারি চার্জ ${charges.dhakaBn} টাকা (সময় ২৪-৪৮ ঘণ্টা), সাব-ঢাকা ${charges.subDhakaBn} টাকা এবং ঢাকার বাইরে ${charges.outsideBn} টাকা (সময় ৪৮-৭২ ঘণ্টা)। একই ঠিকানায় একাধিক প্রোডাক্ট একটি ডেলিভারি চার্জেই পাঠানো যায়। প্রতিদিন বিকেল ৩টার মধ্যে কনফার্ম হওয়া অর্ডার আমাদের ঝিকরগাছা, যশোর (Jhikargachha, Jashore, Bangladesh) ও কেন্দ্রীয় ওয়্যারহাউস থেকে একই দিনে কুরিয়ারে বুকিং দেওয়া হয়; বিকেল ৩টার পরের অর্ডার পরবর্তী কার্যদিবসে প্রসেস হয়।</p>
    <h3>নতুন রিসেলার ট্রাস্ট ভেরিফিকেশন নিয়ম</h3>
    <p>নতুন রিসেলারদের প্রথম ২টি অর্ডারের ক্ষেত্রে ডেলিভারি চার্জ অগ্রিম পরিশোধ করতে হয়। ২টি অর্ডার সফলভাবে ডেলিভারি সম্পন্ন হওয়ার পর আর কোনো অগ্রিম ডেলিভারি চার্জ ছাড়াই সম্পূর্ণ ক্যাশ অন ডেলিভারিতে ৬৪ জেলায় অর্ডার প্লেস করা যায়। এতে কুরিয়ার নেটওয়ার্কে ভুয়া অর্ডার প্রতিরোধ ও রিসেলার অ্যাকাউন্টের বিশ্বাসযোগ্যতা নিশ্চিত হয়।</p>
    <h2>২. জিরো রিটার্ন চার্জ ও প্রোডাক্ট চেকিং নিয়ম</h2>
    <p>বেক্সো বিডিতে সেলারদের ওপর কোনো প্রকার রিটার্ন চার্জ আরোপ করা হয় না। কাস্টমার পার্সেল রিসিভ না করলে তা বিনা চার্জে আমাদের ওয়্যারহাউজে ফেরত আসে। তবে ডেলিভারির সময় কাস্টমারকে অবশ্যই ডেলিভারি ম্যানের সামনে পণ্য যাচাই করে বুঝে নিতে হবে; ডেলিভারি ম্যান চলে যাওয়ার পর কুরিয়ারের মাধ্যমে কোনো অভিযোগ গ্রহণযোগ্য নয়। কোনো ত্রুটিপূর্ণ পণ্য পাওয়া গেলে ডেলিভারি ম্যানের উপস্থিতিতে প্রমাণসহ সাপোর্ট টিকেটে জানালে দ্রুত রিপ্লেসমেন্ট সহায়তা দেওয়া হয়।</p>
    <h2>৩. প্রফিট নির্ধারণ, ওয়ালেট পেমেন্ট ও অ্যাকাউন্ট ব্যবহার</h2>
    <p>প্রতিটি প্রোডাক্টের পাইকারি মূল্যের চেয়ে কম দামে অর্ডার সাবমিট করা যাবে না এবং ডেলিভারির পূর্বে মিথ্যা তথ্য দিয়ে কোনো পার্সেল বুকিং দেওয়া যাবে না। অর্ডার সফলভাবে ডেলিভারি হওয়ার পর প্রফিট আপনার রিসেলার ওয়ালেটে যুক্ত হয়, যা যাচাই শেষে বিকাশ, নগদ, রকেট বা ব্যাংক অ্যাকাউন্টে উত্তোলনযোগ্য। ভুয়া বা প্রতারণামূলক অর্ডার প্রদান করলে BexoBD অ্যাকাউন্ট স্থগিত করার অধিকার সংরক্ষণ করে। যেকোনো সহায়তার জন্য <a href="/contact">যোগাযোগ</a> পেজ অথবা ড্যাশবোর্ড সাপোর্ট টিকেটে বার্তা পাঠান।</p>
  </section>`, contact);

    default:
      return wrapPageBody(`<h1>BexoBD Dropshipping Bangladesh</h1><p>Explore wholesale dropshipping products in Bangladesh across 64 districts with COD delivery.</p>`, contact);
  }
}

export function buildProductDetailBody(
  product: ProductRecord,
  ogImageUrl: string,
  cleanDesc: string,
  contact: SiteContactSnapshot = EMPTY_SITE_CONTACT
): string {
  const charges = resolveSnapshotCharges(contact);
  const safeName = escapeHtml(product.name);
  const cleanCode = (product.code || '').replace(/^(?:sku\s*:\s*|#)+/i, '').trim();
  const shortId = product.id.slice(0, 8);
  const refBadge = cleanCode ? `#${escapeHtml(cleanCode)} (${escapeHtml(shortId)})` : `#${escapeHtml(shortId)}`;
  const priceLine = `<p><strong>পণ্য রেফারেন্স:</strong> ${refBadge} | <strong>স্টক অবস্থা:</strong> ${product.stock_status === 'out_of_stock' ? 'স্টক নেই' : 'স্টক আছে'} | <strong>ডেলিভারি:</strong> সারা দেশে ক্যাশ অন ডেলিভারি (COD)</p>`;
  const safeRawDesc = escapeHtml(
    (product.description || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );

  return wrapPageBody(`
  <h1>${safeName} (${refBadge}) – হোলসেল ও ড্রপশিপিং পণ্য</h1>
  <figure>
    <img src="${escapeHtml(ogImageUrl)}" alt="${safeName} (${refBadge})" width="1200" height="630" loading="eager" fetchpriority="high" />
  </figure>
  ${priceLine}
  <p>${escapeHtml(cleanDesc)}</p>
  ${safeRawDesc ? `<section><h2>পণ্যের বিস্তারিত বিবরণ</h2><p>${safeRawDesc}</p></section>` : ''}
  <section>
    <h2>বাংলাদেশে ড্রপশিপিং ও ক্যাশ অন ডেলিভারি (COD) সুবিধা</h2>
    <p>BexoBD Dropshipping-এর মাধ্যমে আপনি কোনো অগ্রিম স্টক ছাড়াই ${safeName} (${refBadge}) বিক্রি করতে পারবেন। প্রতিটি অর্ডার আমাদের ঝিকরগাছা, যশোর কেন্দ্রীয় ওয়্যারহাউসে কোয়ালিটি যাচাই করে আপনার শপের নিজস্ব ব্র্যান্ডেড ইনভয়েসসহ কুরিয়ারে পাঠানো হয়।</p>
    <p>ঢাকা সিটির ভেতরে ডেলিভারি চার্জ ${charges.dhakaBn} টাকা (সময় ২৪-৪৮ ঘণ্টা), সাব-ঢাকা ${charges.subDhakaBn} টাকা এবং ঢাকার বাইরে ডেলিভারি চার্জ ${charges.outsideBn} টাকা (সময় ৪৮-৭২ ঘণ্টা)। প্রতিদিন বিকেল ৩টার মধ্যে কনফার্ম হওয়া অর্ডার একই দিনে কুরিয়ারে বুকিং দেওয়া হয় এবং কোনো কাস্টমার কুরিয়ারের সামনে পণ্য চেক করে রিসিভ না করলে আলাদা রিটার্ন চার্জ দিতে হয় না।</p>
    <h3>কিভাবে রিসেলার হিসেবে অর্ডার করবেন</h3>
    <p>বিনা পুঁজিতে আপনার ফেসবুক পেজ, ই-কমার্স ওয়েবসাইট বা অনলাইন শপ থেকে কাস্টমারের অর্ডার সংগ্রহ করে রিসেলার ড্যাশবোর্ড থেকে সরাসরি অর্ডার সাবমিট করতে পারবেন। অর্ডার ডেলিভারি সম্পন্ন হলে আপনার নির্ধারিত প্রফিট ওয়ালেটে যুক্ত হবে এবং বিকাশ, নগদ, রকেট বা ব্যাংক অ্যাকাউন্টে উত্তোলন করতে পারবেন।</p>
    <p>রিসেলার অ্যাকাউন্টে লগইন বা রেজিস্ট্রেশন করে <a href="/products">পণ্যসমূহ</a> ক্যাটালগ থেকে এই পণ্যটির বিস্তারিত তথ্য দেখে অর্ডার করতে পারবেন। কোনো প্রশ্ন থাকলে <a href="/faq">সাধারণ জিজ্ঞাসা (FAQ)</a> দেখুন অথবা <a href="/contact">যোগাযোগ</a> পেজে সাপোর্ট টিমের সাথে কথা বলুন।</p>
  </section>`, contact, false, 'product');
}

export function buildNotFoundBody(contact: SiteContactSnapshot = EMPTY_SITE_CONTACT): string {
  return wrapPageBody(`
  <style>
    .bexo-ssr-tv-stage{display:flex;flex-direction:column;align-items:center;text-align:center}
    .bexo-ssr-tv-wrap{position:relative;isolation:isolate;display:flex;align-items:center;justify-content:center;font-size:clamp(9.5px,2.7vw,14px);width:30em;height:25em;max-width:100%;margin:0 auto;user-select:none}
    .bexo-ssr-tv-main{display:flex;flex-direction:column;align-items:center;justify-content:center;margin-top:4em}
    .bexo-ssr-antenna{position:relative;width:5em;height:5em;border-radius:50%;border:2px solid #000;background:#f27405;margin-bottom:-6em;z-index:-1}
    .bexo-ssr-antenna-sh{position:absolute;top:0;left:0;width:50px;height:56px;margin-left:1.68em;border-radius:45%;transform:rotate(140deg);border:4px solid transparent;box-shadow:inset 0 16px #a85103,inset 0 16px 1px 1px #a85103}
    .bexo-ssr-a1{position:relative;top:-102%;left:-130%;width:12em;height:5.5em;border-radius:50px;background:linear-gradient(#171717,#171717,#353535,#353535,#171717);transform:rotate(-29deg);clip-path:polygon(50% 0,49% 100%,52% 100%)}
    .bexo-ssr-a2{position:relative;top:-210%;left:-10%;width:12em;height:4em;border-radius:50px;background:linear-gradient(#171717,#171717,#353535,#353535,#171717);margin-right:5em;clip-path:polygon(47% 0,47% 0,34% 34%,54% 25%,32% 100%,29% 96%,49% 32%,30% 38%);transform:rotate(-8deg)}
    .bexo-ssr-tv{position:relative;width:17em;height:9em;margin-top:3em;border-radius:15px;background:#d36604;display:flex;justify-content:center;border:2px solid #1d0e01;box-shadow:inset .2em .2em #e69635}
    .bexo-ssr-disp{display:flex;align-items:center;align-self:center;justify-content:center;border-radius:15px;box-shadow:3.5px 3.5px 0 #e69635}
    .bexo-ssr-scr1{width:11em;height:7.75em;display:flex;align-items:center;justify-content:center;border-radius:10px}
    .bexo-ssr-scr{width:13em;height:7.85em;border:2px solid #1d0e01;background:repeating-radial-gradient(#000 0 .0001%,#fff 0 .0002%) 50% 0/2500px 2500px,repeating-conic-gradient(#000 0 .0001%,#fff 0 .0002%) 60% 60%/2500px 2500px;background-blend-mode:difference;animation:bexo-ssr-b .2s infinite alternate;border-radius:10px;z-index:99;display:flex;align-items:center;justify-content:center;font-weight:800;letter-spacing:.12em}
    @keyframes bexo-ssr-b{100%{background-position:50% 0,60% 50%}}
    .bexo-ssr-nf{background:#000;padding:.12em .45em;font-size:.72em;color:#fff;border-radius:5px;z-index:10}
    .bexo-ssr-btns{width:4.25em;align-self:center;height:8em;background:#e69635;border:2px solid #1d0e01;padding:.6em;border-radius:10px;display:flex;align-items:center;justify-content:center;flex-direction:column;row-gap:.75em;box-shadow:3px 3px 0 #e69635}
    .bexo-ssr-b1,.bexo-ssr-b2{width:1.65em;height:1.65em;border-radius:50%;background:#7f5934;border:2px solid #000;box-shadow:inset 2px 2px 1px #b49577,-2px 0 #513721,-2px 0 0 1px #000}
    .bexo-ssr-bot{position:relative;width:100%;display:flex;align-items:center;justify-content:center;column-gap:8.7em}
    .bexo-ssr-leg{height:1em;width:2em;border:2px solid #171717;background:#4d4d4d;margin-top:-.15em;z-index:-1}
    .bexo-ssr-bar{position:absolute;height:.15em;width:17.5em;background:#171717;margin-top:.8em}
    .bexo-ssr-bg404{position:absolute;display:flex;column-gap:6em;z-index:-5;margin-bottom:2em;align-items:center;justify-content:center;opacity:.22;pointer-events:none}
    .bexo-ssr-bg404 div{transform:scaleY(24.5) scaleX(9)}
  </style>
  <div class="bexo-ssr-tv-stage">
    <div class="bexo-ssr-tv-wrap" aria-hidden="true">
      <div class="bexo-ssr-tv-main">
        <div class="bexo-ssr-antenna">
          <div class="bexo-ssr-antenna-sh"></div>
          <div class="bexo-ssr-a1"></div>
          <div class="bexo-ssr-a2"></div>
        </div>
        <div class="bexo-ssr-tv">
          <div class="bexo-ssr-disp"><div class="bexo-ssr-scr1"><div class="bexo-ssr-scr"><span class="bexo-ssr-nf">NOT FOUND</span></div></div></div>
          <div class="bexo-ssr-btns"><div class="bexo-ssr-b1"></div><div class="bexo-ssr-b2"></div></div>
        </div>
        <div class="bexo-ssr-bot"><div class="bexo-ssr-leg"></div><div class="bexo-ssr-leg"></div><div class="bexo-ssr-bar"></div></div>
      </div>
      <div class="bexo-ssr-bg404"><div>4</div><div>0</div><div>4</div></div>
    </div>
    <h1>404 – পেজটি খুঁজে পাওয়া যায়নি (Page Not Found)</h1>
    <p>দুঃখিত, আপনি যে পেজটি খুঁজছেন তা পাওয়া যায়নি বা ঠিকানাটি পরিবর্তন হয়েছে। নিচের বাটনগুলো থেকে আমাদের হোমপেজ অথবা প্রোডাক্ট ক্যাটালগে ফিরে যান।</p>
    <div class="bexo-pre-cta-row">
      <a class="bexo-pre-btn" href="/">হোমপেজে ফিরে যান</a>
      <a class="bexo-pre-btn bexo-pre-btn-secondary" href="/products">প্রোডাক্ট ক্যাটালগ দেখুন</a>
    </div>
  </div>`, contact, false, 'notfound');
}

export function stripManageableHeadTags(html: string): string {
  return html
    .replace(/<title[^>]*>[\s\S]*?<\/title>\s*/gi, '')
    .replace(/<meta\s+name="description"[^>]*>\s*/gi, '')
    .replace(/<meta\s+name="robots"[^>]*>\s*/gi, '')
    .replace(/<link\s+rel="canonical"[^>]*>\s*/gi, '')
    .replace(/<link\s+rel="alternate"\s+hreflang="[^"]*"[^>]*>\s*/gi, '')
    .replace(/<meta\s+property="og:[^"]*"[^>]*>\s*/gi, '')
    .replace(/<meta\s+name="twitter:[^"]*"[^>]*>\s*/gi, '')
    .replace(/<script\s+type="application\/ld\+json"[^>]*>[\s\S]*?<\/script>\s*/gi, '')
    .replace(/<noscript>[\s\S]*?<\/noscript>\s*/gi, '');
}

export function renderHeadTags(opts: HeadOptions): string {
  const safeTitle = escapeHtml(opts.title);
  const safeDesc = escapeHtml(opts.description);
  const activeOrigin = (opts.origin || CANONICAL_HOST).replace(/\/+$/, '');
  const shareImageRaw = opts.image || `${activeOrigin}/og.png` || DEFAULT_OG_IMAGE_URL;
  const shareImage = escapeHtml(shareImageRaw);
  const ogImageType = /\.jpe?g(\?|$)/i.test(shareImageRaw)
    ? 'image/jpeg'
    : /\.webp(\?|$)/i.test(shareImageRaw)
    ? 'image/webp'
    : 'image/png';
  const ogLocale = opts.lang === 'en' ? 'en_US' : 'bn_BD';
  const altLocale = opts.lang === 'en' ? 'bn_BD' : 'en_US';
  const safeCanonical = opts.canonicalUrl ? escapeHtml(opts.canonicalUrl) : '';

  const lines: string[] = [
    `<title data-rh="true">${safeTitle}</title>`,
    `<meta name="description" content="${safeDesc}" data-rh="true" />`,
    `<meta name="robots" content="${opts.robots}" data-rh="true" />`,
  ];

  if (safeCanonical && opts.robots === 'index, follow') {
    lines.push(
      `<link rel="canonical" href="${safeCanonical}" data-rh="true" />`,
      `<link rel="alternate" hreflang="${opts.lang === 'en' ? 'en-BD' : 'bn-BD'}" href="${safeCanonical}" data-rh="true" />`,
      `<link rel="alternate" hreflang="x-default" href="${safeCanonical}" data-rh="true" />`
    );
  }

  lines.push(
    `<meta property="og:type" content="${opts.ogType || 'website'}" data-rh="true" />`,
    `<meta property="og:site_name" content="BexoBD Dropshipping" data-rh="true" />`,
    ...(safeCanonical && opts.robots === 'index, follow'
      ? [`<meta property="og:url" content="${safeCanonical}" data-rh="true" />`]
      : []),
    `<meta property="og:title" content="${safeTitle}" data-rh="true" />`,
    `<meta property="og:description" content="${safeDesc}" data-rh="true" />`,
    `<meta property="og:locale" content="${ogLocale}" data-rh="true" />`,
    `<meta property="og:locale:alternate" content="${altLocale}" data-rh="true" />`,
    `<meta property="og:image" content="${shareImage}" data-rh="true" />`,
    `<meta property="og:image:secure_url" content="${shareImage}" data-rh="true" />`,
    `<meta property="og:image:type" content="${ogImageType}" data-rh="true" />`,
    `<meta property="og:image:width" content="1200" data-rh="true" />`,
    `<meta property="og:image:height" content="630" data-rh="true" />`,
    `<meta property="og:image:alt" content="${safeTitle}" data-rh="true" />`,
    `<meta name="twitter:card" content="summary_large_image" data-rh="true" />`,
    ...(safeCanonical && opts.robots === 'index, follow'
      ? [`<meta name="twitter:url" content="${safeCanonical}" data-rh="true" />`]
      : []),
    `<meta name="twitter:title" content="${safeTitle}" data-rh="true" />`,
    `<meta name="twitter:description" content="${safeDesc}" data-rh="true" />`,
    `<meta name="twitter:image" content="${shareImage}" data-rh="true" />`,
    `<meta name="twitter:image:alt" content="${safeTitle}" data-rh="true" />`
  );

  for (const schemaObj of opts.schemas || []) {
    lines.push(`<script type="application/ld+json" data-rh="true">${serializeJsonLd(schemaObj)}</script>`);
  }

  return lines.map((line) => `    ${line}`).join('\n');
}

export function buildPrerenderedDocument(
  templateHtml: string,
  headOpts: HeadOptions,
  rootBodyHtml: string
): string {
  let doc = stripManageableHeadTags(templateHtml);
  doc = doc.replace(/<html\s+lang="[^"]*"/, `<html lang="${headOpts.lang}"`);

  const injectedHead = renderHeadTags(headOpts);
  doc = doc.replace('<head>', `<head>\n${injectedHead}`);

  // Replace empty or existing root container cleanly before JS mounts
  if (/<div id="root"([^>]*)>\s*<\/div>/i.test(doc)) {
    doc = doc.replace(
      /<div id="root"([^>]*)>\s*<\/div>/i,
      `<div id="root"$1>${rootBodyHtml}</div>`
    );
  } else {
    doc = doc.replace(
      /<div id="root"([^>]*)>[\s\S]*?<\/div>(\s*(?:<noscript|<script|<\/body))/i,
      `<div id="root"$1>${rootBodyHtml}</div>$2`
    );
  }

  return doc;
}

export function getSchemasForStaticRoute(
  routePath: string,
  products: ProductRecord[] = [],
  contact: SiteContactSnapshot = EMPTY_SITE_CONTACT
): Record<string, unknown>[] {
  const schemaContact = {
    phone: contact.phone,
    email: contact.email,
    sameAs: [contact.facebookUrl, contact.youtubeUrl, contact.telegramUrl].filter(Boolean),
  };

  switch (routePath) {
    case '/':
      return buildHomeSchemas(schemaContact);
    case '/about':
      return buildAboutSchemas();
    case '/products':
      return buildProductsSchemas(
        products.map((p) => ({
          id: p.id,
          name: p.name,
          image_url: resolveSeoProductImageUrl(p.image_url, p.id, 'gallery', 0),
          stock_status: p.stock_status || undefined,
        }))
      );
    case '/services':
      return buildServicesSchemas();
    case '/contact':
      return buildContactSchemas(schemaContact);
    case '/faq':
      return buildFaqSchemas(buildFaqEntriesFromSnapshot(contact));
    case '/privacy-policy':
      return buildLegalSchemas('/privacy-policy');
    case '/terms':
      return buildLegalSchemas('/terms');
    default:
      return [];
  }
}

export function buildStaticRouteDocument(
  templateHtml: string,
  routePath: string,
  products: ProductRecord[] = [],
  contact: SiteContactSnapshot = EMPTY_SITE_CONTACT,
  origin: string = CANONICAL_HOST
): string | null {
  const meta = ROUTE_META_MAP[routePath];
  if (!meta) return null;
  const charges = resolveSnapshotCharges(contact);
  const schemas = getSchemasForStaticRoute(routePath, products, contact);
  const bodyHtml = buildStaticBodyForRoute(routePath, products, contact);
  const description =
    routePath === '/faq'
      ? getFaqMetaDescription({
          deliveryDhaka: charges.dhaka,
          deliverySubDhaka: charges.subDhaka,
          deliveryOutside: charges.outside,
        })
      : meta.description;
  return buildPrerenderedDocument(
    templateHtml,
    {
      title: meta.title,
      description,
      canonicalUrl: getCanonicalForPath(routePath, origin),
      lang: meta.lang,
      robots: 'index, follow',
      ogType: 'website',
      origin,
      schemas,
    },
    bodyHtml
  );
}

export function buildProductDocument(
  templateHtml: string,
  product: ProductRecord,
  contact: SiteContactSnapshot = EMPTY_SITE_CONTACT,
  origin: string = CANONICAL_HOST
): string {
  const activeOrigin = origin.replace(/\/+$/, '');
  const productSlug = buildProductSlug(product);
  const canonicalUrl = `${activeOrigin}/products/${productSlug}`;
  const title = clampProductTitle(product.name, {
    code: product.code,
    id: product.id,
  });
  const description = formatCleanProductMetaDescription(
    product.name,
    product.description,
    undefined,
    155,
    {
      code: product.code,
      id: product.id,
    }
  );
  const rawUrls = parseGalleryUrls(product);
  const ogImageUrl = resolveSeoProductImageUrl(
    rawUrls[0] || product.image_url,
    product.id,
    'og',
    0,
    activeOrigin
  );
  const gallerySeoUrls = rawUrls.map((u, idx) =>
    resolveSeoProductImageUrl(u, product.id, 'gallery', idx, activeOrigin)
  );
  const uniqueSchemaImages = Array.from(
    new Set(gallerySeoUrls.length > 0 ? gallerySeoUrls : [ogImageUrl])
  );

  const cleanSku = (product.code || '').replace(/^(?:sku\s*:\s*|#)+/i, '').trim();
  const shortProductId = product.id.slice(0, 8);
  const productSchema: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    description,
    url: canonicalUrl,
    image: uniqueSchemaImages,
    ...(cleanSku ? { sku: cleanSku } : {}),
    ...(shortProductId ? { productID: shortProductId } : {}),
    brand: {
      '@type': 'Brand',
      name: 'BexoBD',
    },
  };

  const breadcrumb = buildBreadcrumbSchema([
    { name: 'হোম', path: '/' },
    { name: 'পণ্যসমূহ', path: '/products' },
    { name: product.name, path: `/products/${productSlug}` },
  ]);

  return buildPrerenderedDocument(
    templateHtml,
    {
      title,
      description,
      canonicalUrl,
      lang: 'bn',
      robots: 'index, follow',
      ogType: 'product',
      image: ogImageUrl,
      origin: activeOrigin,
      schemas: [productSchema, breadcrumb],
    },
    buildProductDetailBody(product, ogImageUrl, description, contact)
  );
}

export function buildNotFoundDocument(
  templateHtml: string,
  contact: SiteContactSnapshot = EMPTY_SITE_CONTACT,
  origin: string = CANONICAL_HOST
): string {
  return buildPrerenderedDocument(
    templateHtml,
    {
      title: 'পেজটি পাওয়া যায়নি (404) | BexoBD Dropshipping',
      description:
        'দুঃখিত, আপনার খোঁজা পেজটি পাওয়া যায়নি। BexoBD Dropshipping বাংলাদেশের হোলসেল পণ্য ক্যাটালগ অথবা হোম পেজে ফিরে যান।',
      lang: 'bn',
      robots: 'noindex, nofollow',
      ogType: 'website',
      origin,
      schemas: [],
    },
    buildNotFoundBody(contact)
  );
}

export function buildAppShellDocument(
  templateHtml: string,
  origin: string = CANONICAL_HOST
): string {
  return buildPrerenderedDocument(
    templateHtml,
    {
      title: 'BexoBD Dropshipping',
      description: 'BexoBD Dropshipping reseller and store management workspace.',
      lang: 'bn',
      robots: 'noindex, nofollow',
      ogType: 'website',
      origin,
      schemas: [],
    },
    ''
  );
}
