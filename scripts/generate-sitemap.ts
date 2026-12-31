import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import {
  CANONICAL_HOST,
  PUBLIC_INDEXABLE_ROUTES,
  normalizeSiteOrigin,
} from '../src/data/seoRoutes.js';
import { SERVICES_DATA } from '../src/data/servicesData.js';
import { buildSitemap, type SitemapProductInput } from '../src/lib/sitemapBuilder.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.resolve(ROOT_DIR, 'public');
const DIST_DIR = path.resolve(ROOT_DIR, 'dist');

const DEFAULT_SUPABASE_URL = 'https://tblehqhuofxfaqxdfivh.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRibGVocWh1b2Z4ZmFxeGRmaXZoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODY4MTI2MTMsImV4cCI6MjEwMjM4ODYxM30.NM-6-B4RP_WPzNQLBlrhB-uZfNXg2luL21bJ77BQqAc';

interface CliOptions {
  origin: string;
  outPath: string | null;
  dryRun: boolean;
  includeImages: boolean;
  strict: boolean;
}

function resolveDefaultOrigin(): string {
  const candidates = [process.env.VITE_SITE_URL, process.env.APP_URL];
  for (const candidate of candidates) {
    const clean = (candidate || '').trim().replace(/\/+$/, '');
    if (!clean) continue;
    try {
      const hostname = new URL(clean).hostname.toLowerCase();
      if (
        hostname.endsWith('.run.app') ||
        hostname === 'localhost' ||
        hostname === '127.0.0.1'
      ) {
        continue;
      }
      return clean;
    } catch {
      continue;
    }
  }
  return CANONICAL_HOST;
}

function parseCliArgs(argv: string[]): CliOptions {
  let origin = resolveDefaultOrigin();
  let outPath: string | null = null;
  let dryRun = false;
  let includeImages = true;
  let strict = false;

  for (const arg of argv) {
    if (arg.startsWith('--origin=')) {
      origin = arg.slice('--origin='.length);
    } else if (arg.startsWith('--out=')) {
      outPath = arg.slice('--out='.length).trim() || null;
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--no-images') {
      includeImages = false;
    } else if (arg === '--strict') {
      strict = true;
    }
  }

  return {
    origin: normalizeSiteOrigin(origin),
    outPath,
    dryRun,
    includeImages,
    strict,
  };
}

function getSupabaseCredentials() {
  const supabaseUrl =
    process.env.VITE_SUPABASE_URL &&
    !process.env.VITE_SUPABASE_URL.includes('placeholder')
      ? process.env.VITE_SUPABASE_URL
      : DEFAULT_SUPABASE_URL;
  const supabaseAnonKey =
    process.env.VITE_SUPABASE_ANON_KEY &&
    process.env.VITE_SUPABASE_ANON_KEY !== 'placeholder'
      ? process.env.VITE_SUPABASE_ANON_KEY
      : DEFAULT_SUPABASE_ANON_KEY;

  return {
    supabaseUrl: supabaseUrl.replace(/\/+$/, ''),
    supabaseAnonKey,
  };
}

export async function fetchAllIndexableProducts(
  strict = false
): Promise<SitemapProductInput[]> {
  const { supabaseUrl, supabaseAnonKey } = getSupabaseCredentials();
  const baseEndpoint = `${supabaseUrl}/rest/v1/products?is_active=eq.true&select=id,slug,name,image_url,updated_at&order=updated_at.desc`;
  const allProducts: SitemapProductInput[] = [];
  const pageSize = 500;
  const maxPages = 100;

  for (let page = 0; page < maxPages; page++) {
    const offset = page * pageSize;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);

    try {
      const res = await fetch(`${baseEndpoint}&limit=${pageSize}&offset=${offset}`, {
        headers: {
          apikey: supabaseAnonKey,
          Authorization: `Bearer ${supabaseAnonKey}`,
        },
        signal: controller.signal,
      });

      if (!res.ok) {
        const msg = `Supabase returned HTTP ${res.status} on products page ${page + 1}`;
        if (strict) throw new Error(msg);
        console.warn(`[generate-sitemap] Warning: ${msg}`);
        break;
      }

      const rows = (await res.json()) as SitemapProductInput[];
      if (!Array.isArray(rows) || rows.length === 0) break;

      allProducts.push(...rows);
      if (rows.length < pageSize) break;
    } catch (err) {
      if (strict) throw err;
      console.warn(
        '[generate-sitemap] Product fetch interrupted; indexing fetched products so far:',
        err instanceof Error ? err.message : String(err)
      );
      break;
    } finally {
      clearTimeout(timeout);
    }
  }

  return allProducts;
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const products = await fetchAllIndexableProducts(opts.strict);

  const result = buildSitemap({
    origin: opts.origin,
    routes: PUBLIC_INDEXABLE_ROUTES,
    products,
    includeProductImages: opts.includeImages,
  });

  if (opts.dryRun) {
    console.log(
      `[generate-sitemap] Dry run complete for ${opts.origin}: ${result.totalUrls} total URLs (${result.staticCount} public/service routes covering ${SERVICES_DATA.length} services, ${result.productCount} active products, latest product update ${result.latestProductDate}).`
    );
    return;
  }

  const outputTargets: string[] = [];
  if (opts.outPath) {
    outputTargets.push(path.resolve(ROOT_DIR, opts.outPath));
  } else {
    if (fs.existsSync(PUBLIC_DIR)) {
      outputTargets.push(path.resolve(PUBLIC_DIR, 'sitemap.xml'));
    }
    if (fs.existsSync(DIST_DIR)) {
      outputTargets.push(path.resolve(DIST_DIR, 'sitemap.xml'));
    }
  }

  for (const target of outputTargets) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, result.xml, 'utf-8');
  }

  console.log(
    `[generate-sitemap] Indexed ${result.totalUrls} URLs (${result.staticCount} public routes incl. /services [${SERVICES_DATA.length} services] & /products, ${result.productCount} product detail pages) -> ${outputTargets.map((t) => path.relative(ROOT_DIR, t)).join(', ')}`
  );
}

main().catch((err) => {
  console.error('[generate-sitemap] Failed:', err);
  process.exit(1);
});
