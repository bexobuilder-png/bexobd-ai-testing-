import { useLayoutEffect } from 'react';
import { Helmet } from 'react-helmet-async';
import { CANONICAL_HOST } from '../data/seoRoutes';
import { getHdProductImageUrl } from '../lib/imageOptimizer';

export const SITE_ORIGIN = CANONICAL_HOST;
export const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/og.png`;

export function resolveActiveSiteOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    const host = window.location.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0') {
      return window.location.origin.replace(/\/+$/, '');
    }
    return CANONICAL_HOST;
  }
  const envUrl = (import.meta.env?.VITE_SITE_URL as string | undefined)?.trim();
  if (envUrl) {
    try {
      const host = new URL(envUrl).hostname.toLowerCase();
      if (host === 'localhost' || host === '127.0.0.1') {
        return envUrl.replace(/\/+$/, '');
      }
    } catch {}
  }
  return CANONICAL_HOST;
}

export interface SEOProps {
  title: string;
  description: string;
  path?: string;
  image?: string;
  noindex?: boolean;
  lang?: 'bn' | 'en';
  type?: 'website' | 'product' | 'article';
  schema?: Record<string, unknown> | Record<string, unknown>[];
}

export function buildCanonicalUrl(path?: string): string {
  const origin = resolveActiveSiteOrigin();
  const rawPath =
    path !== undefined
      ? path
      : typeof window !== 'undefined'
      ? window.location.pathname
      : '/';
  if (!rawPath || rawPath === '/') {
    return `${origin}/`;
  }
  const normalized = '/' + rawPath.replace(/^\/+|\/+$/g, '');
  return `${origin}${normalized}`;
}

function serializeJsonLd(payload: Record<string, unknown>): string {
  return JSON.stringify(payload)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export default function SEO({
  title,
  description,
  path,
  image,
  noindex = false,
  lang = 'bn',
  type = 'website',
  schema,
}: SEOProps) {
  const origin = resolveActiveSiteOrigin();
  const canonicalUrl = buildCanonicalUrl(path);
  const normalizedImageInput = image ? getHdProductImageUrl(image) : '';
  const safeShareCandidate =
    normalizedImageInput && !normalizedImageInput.toLowerCase().includes('supabase.co')
      ? normalizedImageInput.startsWith('/')
        ? `${origin}${normalizedImageInput}`
        : normalizedImageInput
      : '';
  const shareImage = safeShareCandidate || `${origin}/og.png`;
  const ogImageType = /\.jpe?g(\?|$)/i.test(shareImage)
    ? 'image/jpeg'
    : /\.webp(\?|$)/i.test(shareImage)
    ? 'image/webp'
    : 'image/png';
  const ogLocale = lang === 'en' ? 'en_US' : 'bn_BD';
  const ogAlternateLocale = lang === 'en' ? 'bn_BD' : 'en_US';
  const robotsContent = noindex ? 'noindex, nofollow' : 'index, follow';
  const schemas = schema ? (Array.isArray(schema) ? schema : [schema]) : [];

  useLayoutEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.lang = lang;
    // react-helmet-async v3 on React 19 uses native hoisting without removing static [data-rh="true"] tags
    const staleStaticHeadTags = document.head.querySelectorAll('[data-rh="true"]');
    staleStaticHeadTags.forEach((node) => {
      node.remove();
    });
  }, [title, description, canonicalUrl, noindex, lang, shareImage, type]);

  return (
    <Helmet htmlAttributes={{ lang }}>
      <title>{title}</title>
      <meta name="description" content={description} />
      <meta name="robots" content={robotsContent} />

      {!noindex && (
        <>
          <link rel="canonical" href={canonicalUrl} />
          <link rel="alternate" hrefLang={lang === 'en' ? 'en-BD' : 'bn-BD'} href={canonicalUrl} />
          <link rel="alternate" hrefLang="x-default" href={canonicalUrl} />
        </>
      )}

      {/* Open Graph */}
      <meta property="og:type" content={type} />
      <meta property="og:site_name" content="BexoBD Dropshipping" />
      <meta property="og:url" content={canonicalUrl} />
      <meta property="og:title" content={title} />
      <meta property="og:description" content={description} />
      <meta property="og:locale" content={ogLocale} />
      <meta property="og:locale:alternate" content={ogAlternateLocale} />
      <meta property="og:image" content={shareImage} />
      <meta property="og:image:secure_url" content={shareImage} />
      <meta property="og:image:type" content={ogImageType} />
      <meta property="og:image:width" content="1200" />
      <meta property="og:image:height" content="630" />
      <meta property="og:image:alt" content={title} />

      {/* Twitter Card */}
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:url" content={canonicalUrl} />
      <meta name="twitter:title" content={title} />
      <meta name="twitter:description" content={description} />
      <meta name="twitter:image" content={shareImage} />
      <meta name="twitter:image:alt" content={title} />

      {/* Structured Data (JSON-LD) */}
      {schemas.map((entry, idx) => (
        <script key={idx} type="application/ld+json">
          {serializeJsonLd(entry)}
        </script>
      ))}
    </Helmet>
  );
}
