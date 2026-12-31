// Edge-cached proxy for anonymous PostgREST reads of public tables.
// Only a Cloudflare cache miss (per unique query, 1h TTL) reaches
// PostgREST. RLS still applies: anon key only, user JWTs rejected.
export interface PostgrestCacheEnv {
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_ANON_KEY?: string;
}
const PUBLIC_TABLES = new Set([
  'products', 'categories', 'subcategories', 'cache_versions',
  'video_settings', 'payment_methods', 'premium_packages', 'site_settings',
  'banners', 'hero_banners', 'announcements', 'entry_popups', 'faqs',
  'pages', 'brands', 'product_videos',
]);
function jwtRole(token: string): string | null {
  try {
    const part = token.split('.')[1];
    if (!part) return null;
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const json = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
    const c = JSON.parse(json) as { role?: string; ref?: string }; return c.role ?? null;
  } catch { return null; }
}
function jsonError(status: number, message: string): Response {
  return new Response(JSON.stringify({ message }), {
    status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}
export async function handlePostgrestRead(
  request: Request, env: PostgrestCacheEnv, ctx: { waitUntil(p: Promise<unknown>): void },
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD')
    return jsonError(405, 'method not allowed');
  const url = new URL(request.url);
  const table = decodeURIComponent(url.pathname.replace('/api/sb-read/', ''));
  if (!PUBLIC_TABLES.has(table)) return jsonError(403, 'table not public');
  if (table === 'products') {
    const rawSelect = (url.searchParams.get('select') || '').replace(/\s+/g, '').toLowerCase();
    if (!rawSelect || rawSelect.includes('*') || rawSelect.includes('cost_price') || rawSelect.includes('reseller_price')) {
      return jsonError(403, 'restricted product columns requested');
    }
  }
  const auth = request.headers.get('authorization') || '';
  const token = auth.replace(/^Bearer +/i, '');
  if (token && jwtRole(token) !== 'anon')
    return jsonError(403, 'authenticated reads are not cached here');
  const apiKey = request.headers.get('apikey') || token;
  let ref = ''; try { ref = JSON.parse(atob((apiKey.split('.')[1] || '').replace(/-/g, '+').replace(/_/g, '/'))).ref || ''; } catch { ref = ''; }
  const derived = /^[a-z0-9]{10,}$/.test(ref) ? 'https://' + ref + '.supabase.co' : '';
  const base = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || derived).replace(/\/$/, '');
  const anon = env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || apiKey;
  if (!base || !anon) return jsonError(503, 'supabase env missing');
  const variant = ['accept', 'prefer', 'range', 'range-unit', 'accept-profile']
    .map((h) => h + '=' + encodeURIComponent(request.headers.get(h) || '')).join('&');
  const cacheKey = new Request('https://sb-read.cache/' + table + '?' +
    url.searchParams.toString() + '&__v=' + variant);
  const cache = (caches as unknown as { default: Cache }).default;
  const hit = await cache.match(cacheKey);
  if (hit) {
    const res = new Response(request.method === 'HEAD' ? null : hit.body, hit);
    res.headers.set('x-sb-read-cache', 'HIT');
    return res;
  }
  const headers = new Headers();
  headers.set('apikey', anon);
  headers.set('authorization', 'Bearer ' + anon);
  for (const h of ['accept', 'prefer', 'range', 'range-unit', 'accept-profile']) {
    const v = request.headers.get(h);
    if (v) headers.set(h, v);
  }
  const upstream = await fetch(
    base + '/rest/v1/' + table + '?' + url.searchParams.toString(),
    { method: 'GET', headers });
  const outHeaders = new Headers();
  for (const h of ['content-type', 'content-range', 'preference-applied']) {
    const v = upstream.headers.get(h);
    if (v) outHeaders.set(h, v);
  }
  const ok = upstream.status === 200 || upstream.status === 206;
  outHeaders.set('cache-control', ok
    ? 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400'
    : 'no-store');
  outHeaders.set('x-sb-read-cache', 'MISS');
  const body = await upstream.arrayBuffer();
  if (ok) ctx.waitUntil(cache.put(cacheKey,
    new Response(body.slice(0), { status: upstream.status, headers: outHeaders })));
  return new Response(request.method === 'HEAD' ? null : body,
    { status: upstream.status, headers: outHeaders });
}
