import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import {
  CANONICAL_HOST,
  PUBLIC_INDEXABLE_ROUTES,
  type SeoRouteMeta,
} from '../src/data/seoRoutes.js';
import { buildSitemapXml } from '../src/lib/sitemapBuilder.js';
import {
  EMPTY_SITE_CONTACT,
  buildAppShellDocument,
  buildNotFoundDocument,
  buildProductDocument,
  buildStaticRouteDocument,
  type ProductRecord,
  type SiteContactSnapshot,
} from '../src/lib/seoDocumentBuilder.js';
import { buildProductSlug } from '../src/lib/productSlug.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.resolve(ROOT_DIR, 'dist');
const PUBLIC_DIR = path.resolve(ROOT_DIR, 'public');

const DEFAULT_SUPABASE_URL = 'https://tblehqhuofxfaqxdfivh.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRibGVocWh1b2Z4ZmFxeGRmaXZoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODY4MTI2MTMsImV4cCI6MjEwMjM4ODYxM30.NM-6-B4RP_WPzNQLBlrhB-uZfNXg2luL21bJ77BQqAc';

function getSupabaseRestCredentials() {
  const supabaseUrl =
    process.env.VITE_SUPABASE_URL && !process.env.VITE_SUPABASE_URL.includes('placeholder')
      ? process.env.VITE_SUPABASE_URL
      : DEFAULT_SUPABASE_URL;
  const supabaseAnonKey =
    process.env.VITE_SUPABASE_ANON_KEY && process.env.VITE_SUPABASE_ANON_KEY !== 'placeholder'
      ? process.env.VITE_SUPABASE_ANON_KEY
      : DEFAULT_SUPABASE_ANON_KEY;
  return { supabaseUrl: supabaseUrl.replace(/\/+$/, ''), supabaseAnonKey };
}

async function fetchSiteSocialSettings(): Promise<SiteContactSnapshot> {
  const { supabaseUrl, supabaseAnonKey } = getSupabaseRestCredentials();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const endpoint = `${supabaseUrl}/rest/v1/video_settings?id=eq.site_social_settings&select=youtube_url,premium_group_url`;
    const res = await fetch(endpoint, {
      headers: {
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${supabaseAnonKey}`,
      },
      signal: controller.signal,
    });
    if (!res.ok) return EMPTY_SITE_CONTACT;
    const rows = (await res.json()) as Array<{ youtube_url?: string | null; premium_group_url?: string | null }>;
    const row = Array.isArray(rows) ? rows[0] : null;
    if (!row?.premium_group_url) return EMPTY_SITE_CONTACT;

    const parsed = JSON.parse(row.premium_group_url) as Record<string, unknown>;
    const parseNonNeg = (raw: unknown, fallback: number) => {
      const n = Number(raw);
      return raw !== null && raw !== undefined && raw !== '' && Number.isFinite(n) && n >= 0 ? n : fallback;
    };
    return {
      phone: typeof parsed.call_center_phone === 'string' ? parsed.call_center_phone.trim() : '',
      whatsapp: typeof parsed.call_center_whatsapp === 'string' ? parsed.call_center_whatsapp.trim() : '',
      email: typeof parsed.call_center_email === 'string' ? parsed.call_center_email.trim() : '',
      hours: typeof parsed.call_center_hours === 'string' && parsed.call_center_hours.trim() ? parsed.call_center_hours.trim() : EMPTY_SITE_CONTACT.hours,
      officeAddress: typeof parsed.office_address === 'string' && parsed.office_address.trim() ? parsed.office_address.trim() : EMPTY_SITE_CONTACT.officeAddress,
      facebookUrl: typeof parsed.facebook_url === 'string' ? parsed.facebook_url.trim() : '',
      youtubeUrl:
        typeof parsed.youtube_url === 'string' && parsed.youtube_url.trim()
          ? parsed.youtube_url.trim()
          : typeof row.youtube_url === 'string'
          ? row.youtube_url.trim()
          : '',
      telegramUrl: typeof parsed.telegram_group_url === 'string' ? parsed.telegram_group_url.trim() : '',
      deliveryDhaka: parseNonNeg(parsed.delivery_dhaka, EMPTY_SITE_CONTACT.deliveryDhaka ?? 70),
      deliverySubDhaka: parseNonNeg(parsed.delivery_sub_dhaka, EMPTY_SITE_CONTACT.deliverySubDhaka ?? 100),
      deliveryOutside: parseNonNeg(parsed.delivery_outside, EMPTY_SITE_CONTACT.deliveryOutside ?? 130),
      withdrawMin: parseNonNeg(parsed.withdraw_min_amount_numeric, EMPTY_SITE_CONTACT.withdrawMin ?? 50),
      withdrawFee: parseNonNeg(parsed.withdraw_fee_numeric, EMPTY_SITE_CONTACT.withdrawFee ?? 5),
      withdrawPayoutTime:
        typeof parsed.withdraw_payout_time === 'string' && parsed.withdraw_payout_time.trim()
          ? parsed.withdraw_payout_time.trim()
          : EMPTY_SITE_CONTACT.withdrawPayoutTime,
    };
  } catch {
    return EMPTY_SITE_CONTACT;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchActiveProducts(): Promise<ProductRecord[]> {
  const { supabaseUrl, supabaseAnonKey } = getSupabaseRestCredentials();

  const baseEndpoint = `${supabaseUrl}/rest/v1/products?is_active=eq.true&select=id,name,code,description,image_url,gallery,stock_status,updated_at&order=updated_at.desc,id.asc`;
  const allRows: ProductRecord[] = [];
  const pageSize = 500;
  const maxPages = 10;

  for (let page = 0; page < maxPages; page++) {
    const offset = page * pageSize;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);

    try {
      const endpoint = `${baseEndpoint}&limit=${pageSize}&offset=${offset}`;
      const res = await fetch(endpoint, {
        headers: {
          apikey: supabaseAnonKey,
          Authorization: `Bearer ${supabaseAnonKey}`,
        },
        signal: controller.signal,
      });
      if (!res.ok) break;
      const rows = (await res.json()) as ProductRecord[];
      if (!Array.isArray(rows) || rows.length === 0) break;
      allRows.push(...rows);
      if (rows.length < pageSize) break;
    } catch {
      break;
    } finally {
      clearTimeout(timeout);
    }
  }

  if (allRows.length >= pageSize * maxPages) {
    console.warn(
      `[prerender-seo] Warning: Active product fetch reached the ${pageSize * maxPages} limit. Remaining products will fall back to dynamic SSR until the limit or sitemap index is expanded.`
    );
  }

  return allRows;
}

function writeHtmlForRoute(routePath: string, html: string) {
  if (routePath === '/') {
    fs.writeFileSync(path.resolve(DIST_DIR, 'index.html'), html, 'utf-8');
    return;
  }
  const cleanRel = routePath.replace(/^\/+|\/+$/g, '');
  const flatFile = path.resolve(DIST_DIR, `${cleanRel}.html`);
  fs.mkdirSync(path.dirname(flatFile), { recursive: true });
  fs.writeFileSync(flatFile, html, 'utf-8');
}

function generateSitemapXml(routes: SeoRouteMeta[], products: ProductRecord[]): string {
  return buildSitemapXml({
    origin: CANONICAL_HOST,
    routes,
    products: products.map((p) => ({
      id: p.id,
      name: p.name,
      image_url: p.image_url,
      updated_at: p.updated_at,
    })),
    includeProductImages: true,
  });
}

async function main() {
  const baseTemplatePath = path.resolve(DIST_DIR, 'index.html');
  if (!fs.existsSync(baseTemplatePath)) {
    throw new Error('dist/index.html not found. Run vite build before prerender-seo.');
  }

  const baseTemplate = fs.readFileSync(baseTemplatePath, 'utf-8');

  // Preserve clean SPA app-shell.html (empty #root, noindex, no HomePage canonical or prerendered DOM)
  const appShellHtml = buildAppShellDocument(baseTemplate, CANONICAL_HOST);
  fs.writeFileSync(path.resolve(DIST_DIR, 'app-shell.html'), appShellHtml, 'utf-8');

  const [activeProducts, siteContact] = await Promise.all([
    fetchActiveProducts(),
    fetchSiteSocialSettings(),
  ]);

  // 1. Prerender all static public indexable routes
  for (const route of PUBLIC_INDEXABLE_ROUTES) {
    const fullHtml = buildStaticRouteDocument(
      baseTemplate,
      route.path,
      activeProducts,
      siteContact,
      CANONICAL_HOST
    );
    if (fullHtml) {
      writeHtmlForRoute(route.path, fullHtml);
    }
  }

  // 2. Prerender ALL public active product detail pages using readable slug URLs
  for (const product of activeProducts) {
    const html = buildProductDocument(baseTemplate, product, siteContact, CANONICAL_HOST);
    writeHtmlForRoute(`/products/${buildProductSlug(product)}`, html);
  }

  // 3. Build static 404.html for unknown URLs (noindex, links to / and /products)
  const notFoundHtml = buildNotFoundDocument(baseTemplate, siteContact, CANONICAL_HOST);
  fs.writeFileSync(path.resolve(DIST_DIR, '404.html'), notFoundHtml, 'utf-8');

  // 4. Write sitemap.xml to both dist/ and public/
  const sitemapXml = generateSitemapXml(PUBLIC_INDEXABLE_ROUTES, activeProducts);
  fs.writeFileSync(path.resolve(DIST_DIR, 'sitemap.xml'), sitemapXml, 'utf-8');
  if (fs.existsSync(PUBLIC_DIR)) {
    fs.writeFileSync(path.resolve(PUBLIC_DIR, 'sitemap.xml'), sitemapXml, 'utf-8');
  }

  console.log(
    `[prerender-seo] Generated ${PUBLIC_INDEXABLE_ROUTES.length} static routes, ${activeProducts.length} product pages, dist/404.html, and sitemap.xml (${PUBLIC_INDEXABLE_ROUTES.length + activeProducts.length} URLs).`
  );
}

main().catch((err) => {
  console.error('[prerender-seo] Failed:', err);
  process.exit(1);
});
