import {
  CANONICAL_HOST,
  PUBLIC_INDEXABLE_ROUTES,
  getCanonicalForPath,
  normalizeSiteOrigin,
  resolveSeoProductImageUrl,
  type SeoRouteMeta,
} from '../data/seoRoutes.js';
import { buildProductSlug } from './productSlug.js';

export interface SitemapProductInput {
  id: string;
  slug?: string | null;
  name?: string | null;
  image_url?: string | null;
  updated_at?: string | null;
}

export interface SitemapUrlEntry {
  loc: string;
  lastmod: string;
  imageUrl?: string;
  imageTitle?: string;
}

export interface SitemapBuildOptions {
  origin?: string;
  routes?: SeoRouteMeta[];
  products?: SitemapProductInput[];
  includeProductImages?: boolean;
  maxUrls?: number;
}

export interface SitemapBuildResult {
  xml: string;
  totalUrls: number;
  staticCount: number;
  serviceCount: number;
  productCount: number;
  latestProductDate: string;
  urls: SitemapUrlEntry[];
}

const DISALLOWED_SITEMAP_PREFIXES = [
  '/api',
  '/admin',
  '/dashboard',
  '/login',
  '/register',
  '/complete-profile',
  '/auth',
  '/forgot-password',
  '/reset-password',
  '/verify-invoice',
  '/customize-print',
  '/vendor-zone',
  '/cart',
  '/orders',
  '/my-orders',
  '/withdraw',
  '/withdrawals',
  '/cashout',
  '/cash-out',
  '/cashput',
  '/payout',
  '/add-balance',
  '/addbalance',
  '/recharge',
  '/settings',
  '/profile',
  '/passive-income',
  '/ad-account',
  '/balance-statement',
  '/sales-profit',
  '/sales',
  '/support',
  '/support-center',
  '/tickets',
  '/subscriptions',
  '/sales-guideline',
  '/ecommerce-website',
];

const SITEMAP_PROTOCOL_MAX_URLS = 50_000;

export function escapeXml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function isIndexablePublicPath(rawPath: string): boolean {
  const clean = `/${String(rawPath || '').replace(/^\/+|\/+$/g, '')}`.toLowerCase();
  if (clean === '/') return true;
  return !DISALLOWED_SITEMAP_PREFIXES.some(
    (prefix) => clean === prefix || clean.startsWith(`${prefix}/`)
  );
}

function formatIsoDate(value?: string | null, fallbackDate?: string): string {
  const fallback = fallbackDate || new Date().toISOString().split('T')[0];
  if (!value) return fallback;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return fallback;
  return parsed.toISOString().split('T')[0];
}

export function buildSitemap(options: SitemapBuildOptions = {}): SitemapBuildResult {
  const origin = normalizeSiteOrigin(options.origin || CANONICAL_HOST);
  const routes = options.routes || PUBLIC_INDEXABLE_ROUTES;
  const products = options.products || [];
  const includeProductImages = options.includeProductImages ?? true;
  const maxUrls = Math.min(
    SITEMAP_PROTOCOL_MAX_URLS,
    Math.max(1, options.maxUrls ?? SITEMAP_PROTOCOL_MAX_URLS)
  );

  const today = new Date().toISOString().split('T')[0];
  let latestProductDate = routes.find((r) => r.path === '/products')?.lastmod || today;

  for (const prod of products) {
    if (!prod?.updated_at) continue;
    const candidate = formatIsoDate(prod.updated_at, '');
    if (candidate && candidate > latestProductDate) {
      latestProductDate = candidate;
    }
  }

  const seenLocs = new Set<string>();
  const urls: SitemapUrlEntry[] = [];
  let staticCount = 0;
  let serviceCount = 0;
  let productCount = 0;

  for (const route of routes) {
    if (urls.length >= maxUrls) break;
    if (!isIndexablePublicPath(route.path)) continue;

    const loc = getCanonicalForPath(route.path, origin);
    if (seenLocs.has(loc)) continue;
    seenLocs.add(loc);

    const lastmod =
      route.path === '/products'
        ? latestProductDate
        : formatIsoDate(route.lastmod, today);

    urls.push({
      loc,
      lastmod,
    });

    staticCount += 1;
    if (route.path === '/services') {
      serviceCount += 1;
    }
  }

  for (const product of products) {
    if (urls.length >= maxUrls) break;
    const rawId = String(product?.id || '').trim();
    if (!rawId) continue;

    const slug = buildProductSlug({ id: rawId, name: product.name });
    const productPath = `/products/${encodeURIComponent(slug)}`;
    if (!isIndexablePublicPath(productPath)) continue;

    const loc = `${origin}${productPath}`;
    if (seenLocs.has(loc)) continue;
    seenLocs.add(loc);

    const lastmod = formatIsoDate(product.updated_at, latestProductDate);
    const imageUrl =
      includeProductImages && product.image_url
        ? resolveSeoProductImageUrl(product.image_url, rawId, 'gallery', 0, origin)
        : undefined;

    urls.push({
      loc,
      lastmod,
      imageUrl,
      imageTitle: product.name ? product.name.replace(/\s+/g, ' ').trim() : undefined,
    });
    productCount += 1;
  }

  const hasAnyImage = urls.some((u) => Boolean(u.imageUrl));
  const urlsetOpen = hasAnyImage
    ? '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">'
    : '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">';

  const urlBlocks = urls.map((entry) => {
    const lines = [
      '  <url>',
      `    <loc>${escapeXml(entry.loc)}</loc>`,
      `    <lastmod>${escapeXml(entry.lastmod)}</lastmod>`,
      ...(entry.imageUrl
        ? [
            '    <image:image>',
            `      <image:loc>${escapeXml(entry.imageUrl)}</image:loc>`,
            ...(entry.imageTitle
              ? [`      <image:title>${escapeXml(entry.imageTitle)}</image:title>`]
              : []),
            '    </image:image>',
          ]
        : []),
      '  </url>',
    ];
    return lines.join('\n');
  });

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
${urlsetOpen}
${urlBlocks.join('\n')}
</urlset>
`;

  return {
    xml,
    totalUrls: urls.length,
    staticCount,
    serviceCount,
    productCount,
    latestProductDate,
    urls,
  };
}

export function buildSitemapXml(options: SitemapBuildOptions = {}): string {
  return buildSitemap(options).xml;
}
