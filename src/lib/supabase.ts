/// <reference types="vite/client" />
import { createClient } from '@supabase/supabase-js';

const envSupabaseUrl =
  (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_SUPABASE_URL) ||
  (typeof process !== 'undefined' && process.env?.VITE_SUPABASE_URL) ||
  '';
const envSupabaseAnonKey =
  (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_SUPABASE_ANON_KEY) ||
  (typeof process !== 'undefined' && process.env?.VITE_SUPABASE_ANON_KEY) ||
  '';

const DEFAULT_SUPABASE_URL = 'https://tblehqhuofxfaqxdfivh.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRibGVocWh1b2Z4ZmFxeGRmaXZoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODY4MTI2MTMsImV4cCI6MjEwMjM4ODYxM30.NM-6-B4RP_WPzNQLBlrhB-uZfNXg2luL21bJ77BQqAc';

export const supabaseUrl =
  envSupabaseUrl && !envSupabaseUrl.includes('placeholder') ? envSupabaseUrl : DEFAULT_SUPABASE_URL;
export const supabaseAnonKey =
  envSupabaseAnonKey && envSupabaseAnonKey !== 'placeholder' ? envSupabaseAnonKey : DEFAULT_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = (): boolean => {
  return Boolean(
    supabaseUrl &&
      supabaseAnonKey &&
      !supabaseUrl.includes('placeholder') &&
      supabaseAnonKey !== 'placeholder' &&
      supabaseUrl.startsWith('https://') &&
      !supabaseUrl.includes('your-project-id')
  );
};

// ============================================================================
// Global Query Loop Guard + Dev-Only Request Counter
// ============================================================================
const IS_DEV_MODE = Boolean(
  typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.DEV
);

const QUERY_GUARD_WINDOW_MS = 10_000;
const QUERY_GUARD_THRESHOLD = 12;
const queryWindowTracker = new Map<string, number[]>();

export interface DevSupabaseRequestStats {
  totalRequests: number;
  lastRequestAt: number | null;
  lastCaller: string | null;
  byEndpoint: Record<string, number>;
  loopWarnings: number;
}

const devStatsState: DevSupabaseRequestStats = {
  totalRequests: 0,
  lastRequestAt: null,
  lastCaller: null,
  byEndpoint: {},
  loopWarnings: 0,
};

const devStatsListeners = new Set<(stats: DevSupabaseRequestStats) => void>();

function notifyDevStatsListeners(): void {
  if (!IS_DEV_MODE) return;
  const snapshot: DevSupabaseRequestStats = {
    totalRequests: devStatsState.totalRequests,
    lastRequestAt: devStatsState.lastRequestAt,
    lastCaller: devStatsState.lastCaller,
    byEndpoint: { ...devStatsState.byEndpoint },
    loopWarnings: devStatsState.loopWarnings,
  };
  if (typeof window !== 'undefined') {
    (window as any).__BEXO_DEV_REQUESTS__ = snapshot;
  }
  devStatsListeners.forEach((listener) => {
    try {
      listener(snapshot);
    } catch {
      // ignore listener errors
    }
  });
}

export function getDevSupabaseRequestStats(): DevSupabaseRequestStats {
  return {
    totalRequests: devStatsState.totalRequests,
    lastRequestAt: devStatsState.lastRequestAt,
    lastCaller: devStatsState.lastCaller,
    byEndpoint: { ...devStatsState.byEndpoint },
    loopWarnings: devStatsState.loopWarnings,
  };
}

export function resetDevSupabaseRequestStats(): void {
  devStatsState.totalRequests = 0;
  devStatsState.lastRequestAt = null;
  devStatsState.lastCaller = null;
  devStatsState.byEndpoint = {};
  devStatsState.loopWarnings = 0;
  notifyDevStatsListeners();
}

export function subscribeDevSupabaseRequestStats(
  listener: (stats: DevSupabaseRequestStats) => void
): () => void {
  devStatsListeners.add(listener);
  listener(getDevSupabaseRequestStats());
  return () => {
    devStatsListeners.delete(listener);
  };
}

function extractCallerName(): string {
  try {
    const stack = new Error().stack || '';
    const lines = stack
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    for (const line of lines.slice(1)) {
      if (
        !line.includes('supabase.ts') &&
        !line.includes('resilientSupabaseFetch') &&
        !line.includes('@supabase/supabase-js') &&
        !line.includes('node_modules')
      ) {
        return line.replace(/^at\s+/, '').slice(0, 140);
      }
    }
    return lines[2] || 'unknown-caller';
  } catch {
    return 'unknown-caller';
  }
}

function normalizeEndpointKey(urlStr: string, method: string): string {
  try {
    const u = new URL(urlStr);
    const path = u.pathname;
    if (path.includes('/rest/v1/')) {
      const resource = path.split('/rest/v1/')[1] || path;
      const selectParam = u.searchParams.get('select') || '';
      const filterHint = u.searchParams.has('slug') ? ':slug' : '';
      const orHint = u.searchParams.get('or') || '';
      const offsetHint = u.searchParams.get('offset') || '';
      return `${method} ${resource}${filterHint}${selectParam ? `?select=${selectParam.slice(0, 60)}` : ''}${orHint ? `&or=${orHint.slice(0, 40)}` : ''}${offsetHint ? `&offset=${offsetHint}` : ''}`;
    }
    if (path.includes('/auth/v1/')) {
      return `${method} auth/${path.split('/auth/v1/')[1] || ''}`;
    }
    return `${method} ${path}`;
  } catch {
    return `${method} ${urlStr.slice(0, 120)}`;
  }
}

function trackRequestGuardAndDevCounter(urlStr: string, method: string): void {
  const endpointKey = normalizeEndpointKey(urlStr, method);
  const now = Date.now();

  // Global loop guard (active in both dev & prod to catch runaway refetches early)
  const existing = queryWindowTracker.get(endpointKey) || [];
  const recent = existing.filter((ts) => now - ts <= QUERY_GUARD_WINDOW_MS);
  recent.push(now);
  queryWindowTracker.set(endpointKey, recent);

  // Prune stale keys periodically
  if (queryWindowTracker.size > 150) {
    for (const [k, timestamps] of queryWindowTracker.entries()) {
      if (timestamps.every((ts) => now - ts > QUERY_GUARD_WINDOW_MS)) {
        queryWindowTracker.delete(k);
      }
    }
  }

  let callerName: string | null = null;
  if (recent.length > QUERY_GUARD_THRESHOLD) {
    callerName = extractCallerName();
    devStatsState.loopWarnings += 1;
    console.warn(
      `[Supabase Loop Guard] "${endpointKey}" fired ${recent.length} times in 10s! Caller: ${callerName}`
    );
  }

  if (IS_DEV_MODE) {
    devStatsState.totalRequests += 1;
    devStatsState.lastRequestAt = now;
    devStatsState.lastCaller = callerName || endpointKey;
    devStatsState.byEndpoint[endpointKey] = (devStatsState.byEndpoint[endpointKey] || 0) + 1;
    notifyDevStatsListeners();
  }
}

interface JwtPayloadClaims {
  iat?: number;
  exp?: number;
  role?: string;
}

function decodeJwtPayload(token: string): JwtPayloadClaims | null {
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const base64Url = parts[1];
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const jsonStr =
      typeof atob === 'function'
        ? atob(padded)
        : Buffer.from(padded, 'base64').toString('utf8');
    return JSON.parse(jsonStr);
  } catch {
    return null;
  }
}

function getRequestUrlString(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

function getRequestMethod(input: RequestInfo | URL, init?: RequestInit): string {
  if (init?.method) return init.method.toUpperCase();
  if (typeof Request !== 'undefined' && input instanceof Request) {
    return input.method.toUpperCase();
  }
  return 'GET';
}

function buildHeadersWithBearer(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  token: string
): Headers {
  const headers = new Headers(
    init?.headers || (typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined)
  );
  headers.set('Authorization', `Bearer ${token}`);
  if (!headers.has('apikey')) {
    headers.set('apikey', supabaseAnonKey);
  }
  return headers;
}

function fetchWithUpdatedToken(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  token: string
): Promise<Response> {
  const headers = buildHeadersWithBearer(input, init, token);
  if (typeof Request !== 'undefined' && input instanceof Request) {
    return fetch(new Request(input, { headers }));
  }
  return fetch(input, { ...init, headers });
}

let activeRefreshPromise: Promise<string | null> | null = null;
let isClearingBrokenSession = false;

async function refreshAccessTokenOnce(): Promise<string | null> {
  if (activeRefreshPromise) return activeRefreshPromise;
  activeRefreshPromise = (async () => {
    try {
      const { data, error } = await supabase.auth.refreshSession();
      if (error || !data?.session?.access_token) {
        return null;
      }
      return data.session.access_token;
    } catch {
      return null;
    } finally {
      activeRefreshPromise = null;
    }
  })();
  return activeRefreshPromise;
}

// --- Egress guard: stop direct Supabase PostgREST reads ---
// Anon public-table reads go to the Worker edge cache (/api/sb-read),
// so Supabase egress is one cache-miss per unique query per hour.
// Authenticated/private reads are deduped + short-cached in memory.
const SB_PUBLIC_TABLES = new Set(['products','categories','subcategories',
  'cache_versions','video_settings','payment_methods','premium_packages',
  'site_settings','banners','hero_banners','announcements','entry_popups',
  'faqs','pages','brands','product_videos']);
type SbCacheEntry = { at: number; ttl: number; res: Response };
const sbReadCache = new Map<string, SbCacheEntry>();
const sbInflight = new Map<string, Promise<Response>>();
function sbJwtRole(token: string): string | null {
  try { const p = token.split('.')[1]; if (!p) return null;
    const b = p.replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(b + '='.repeat((4 - (b.length % 4)) % 4))).role ?? null;
  } catch { return null; } }
const resilientSupabaseFetch: typeof fetch = async (input, init) => {
  const rawUrl = typeof input === 'string' ? input
    : input instanceof URL ? input.toString() : input.url;
  const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
  let parsed: URL | null = null;
  try { parsed = new URL(rawUrl); } catch { parsed = null; }
  const match = parsed ? parsed.pathname.match(/^\/rest\/v1\/([a-z_]+)$/) : null;
  if ((method !== 'GET' && method !== 'HEAD') || !match || !parsed)
    return resilientSupabaseFetchDirect(input, init);
  const table = match[1];
  const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
  const token = (headers.get('authorization') || '').replace(/^Bearer +/i, '');
  const role = token ? sbJwtRole(token) : null;
  const isAnon = !token || role === 'anon';
  if (isAnon && SB_PUBLIC_TABLES.has(table) && typeof window !== 'undefined') {
    const proxied = '/api/sb-read/' + table + parsed.search;
    return resilientSupabaseFetchDirect(proxied, { ...init, method, headers });
  }
  const ttl = SB_PUBLIC_TABLES.has(table) ? 120000 : 15000;
  const key = method + ' ' + rawUrl + ' ' + token.slice(-24) + ' ' +
    (headers.get('accept') || '') + ' ' + (headers.get('prefer') || '') +
    ' ' + (headers.get('range') || '');
  const cached = sbReadCache.get(key);
  if (cached && Date.now() - cached.at < cached.ttl) return cached.res.clone();
  const pending = sbInflight.get(key);
  if (pending) return (await pending).clone();
  const promise = (async () => {
    const res = await resilientSupabaseFetchDirect(input, init);
    if (res.status === 200 || res.status === 206) {
      if (sbReadCache.size > 200) sbReadCache.clear();
      sbReadCache.set(key, { at: Date.now(), ttl, res: res.clone() });
    }
    return res;
  })();
  sbInflight.set(key, promise);
  try { return (await promise).clone(); }
  finally { sbInflight.delete(key); }
};

const resilientSupabaseFetchDirect: typeof fetch = async (input, init) => {
  const urlStr = getRequestUrlString(input);
  const method = getRequestMethod(input, init);
  trackRequestGuardAndDevCounter(urlStr, method);

  const response = await fetch(input, init);

  // Never intercept Auth endpoints or successful responses
  if (response.ok || urlStr.includes('/auth/v1/')) {
    return response;
  }

  if (response.status !== 401 && response.status !== 403 && response.status !== 400) {
    return response;
  }

  const bodyText = await response.clone().text().catch(() => '');
  const bodyLower = bodyText.toLowerCase();
  const isFutureJwt = bodyText.includes('PGRST303') || bodyLower.includes('jwt issued at future');
  const isExpiredJwt = bodyText.includes('PGRST301') || bodyLower.includes('jwt expired');

  if (!isFutureJwt && !isExpiredJwt) {
    return response;
  }

  console.warn('[SupabaseAuthRetry] Auth error detected, retrying request:', {
    reason: isFutureJwt ? 'future_jwt' : 'expired_jwt',
    status: response.status,
    method,
    path: urlStr.split('?')[0],
  });

  const headers = new Headers(
    init?.headers || (typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined)
  );
  const authHeader = headers.get('Authorization') || headers.get('authorization') || '';
  const currentToken = authHeader.replace(/^Bearer\s+/i, '').trim();
  const isUserToken = Boolean(currentToken && currentToken !== supabaseAnonKey);

  const dateHeader = response.headers.get('date');
  const parsedServerMs = dateHeader ? Date.parse(dateHeader) : NaN;
  const serverNowSec = Number.isFinite(parsedServerMs)
    ? Math.floor(parsedServerMs / 1000)
    : Math.floor(Date.now() / 1000);
  const payload = currentToken ? decodeJwtPayload(currentToken) : null;
  const skewSec = payload?.iat ? payload.iat - serverNowSec : 0;

  if (isFutureJwt && skewSec > 0 && skewSec <= 12) {
    const waitMs = Math.min(5000, Math.max(800, (skewSec + 1) * 1000));
    console.warn(`[SupabaseAuthRetry] Waiting ${waitMs}ms for JWT clock skew (${skewSec}s)`);
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    const skewRetry = await fetch(input, init);
    if (skewRetry.ok) {
      return skewRetry;
    }
  }

  if (isUserToken) {
    console.warn('[SupabaseAuthRetry] Refreshing expired/skewed session token');
    const refreshedToken = await refreshAccessTokenOnce();
    if (refreshedToken && refreshedToken !== currentToken) {
      const refPayload = decodeJwtPayload(refreshedToken);
      const refSkewSec = refPayload?.iat ? refPayload.iat - serverNowSec : 0;
      if (refSkewSec > 0 && refSkewSec <= 12) {
        await new Promise((resolve) =>
          setTimeout(resolve, Math.min(4000, Math.max(800, (refSkewSec + 1) * 1000)))
        );
      }
      const authRetry = await fetchWithUpdatedToken(input, init, refreshedToken);
      if (authRetry.ok) {
        return authRetry;
      }
    }

    if ((method === 'GET' || method === 'HEAD') && urlStr.includes('/rest/v1/')) {
      console.warn('[SupabaseAuthRetry] Falling back to anon key after failed user-token retry');
      const anonRetry = await fetchWithUpdatedToken(input, init, supabaseAnonKey);
      if (isFutureJwt && skewSec > 30 && !isClearingBrokenSession) {
        console.warn(`[SupabaseAuthRetry] Clearing broken future-skewed session (skew=${skewSec}s)`);
        isClearingBrokenSession = true;
        supabase.auth
          .signOut({ scope: 'local' })
          .catch(() => {})
          .finally(() => {
            isClearingBrokenSession = false;
          });
      }
      if (anonRetry.ok) {
        return anonRetry;
      }
    }
  }

  return response;
};

// Single shared Supabase client instance
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
  global: {
    fetch: resilientSupabaseFetch,
  },
});

export function getFriendlyAuthErrorMessage(err: any): string {
  if (!err) return 'একটি অজানা সমস্যা ঘটেছে। অনুগ্রহ করে আবার চেষ্টা করুন।';

  const msg = (err.message || String(err)).toLowerCase();

  if (
    msg.includes('failed to fetch') ||
    msg.includes('network error') ||
    msg.includes('fetch failed') ||
    msg.includes('load failed') ||
    msg.includes('placeholder') ||
    !isSupabaseConfigured()
  ) {
    if (!isSupabaseConfigured()) {
      return 'এই মুহূর্তে সার্ভারে সংযোগ করা যাচ্ছে না। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।';
    }
    return 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি। অনুগ্রহ করে ইন্টারনেট সংযোগ যাচাই করে আবার চেষ্টা করুন।';
  }

  if (msg.includes('user not found') || msg.includes('signups not allowed') || msg.includes('signup') || msg.includes('not found')) {
    return 'এই ইমেইল দিয়ে কোনো একাউন্ট তৈরি করা নেই। দয়া করে সঠিক নিবন্ধিত ইমেইল দিন অথবা নতুন একাউন্ট খুলুন।';
  }

  if (msg.includes('invalid login credentials') || msg.includes('invalid_grant')) {
    return 'আপনার ইমেইল বা পাসওয়ার্ড সঠিক নয় অথবা এই ইমেইলে কোনো একাউন্ট নেই।';
  }

  if (msg.includes('user already registered') || msg.includes('already exists') || msg.includes('already registered')) {
    return 'এই ইমেইল দিয়ে ইতোমধ্যে একাউন্ট খোলা আছে। দয়া করে লগইন করুন।';
  }

  if (msg.includes('email not confirmed')) {
    return 'আপনার ইমেইলটি এখনও ভেরিফাই করা হয়নি। নিচে ওটিপি কোড দিয়ে ভেরিফাই করুন।';
  }

  if (msg.includes('token has expired') || msg.includes('invalid token') || msg.includes('otp expired')) {
    return 'ভুল বা মেয়াদোত্তীর্ণ ওটিপি কোড। অনুগ্রহ করে পুনরায় কোড পাঠান।';
  }

  if (msg.includes('rate limit') || msg.includes('too many requests')) {
    return 'অতিরিক্ত অনুরোধ করা হয়েছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।';
  }

  if (msg.includes('provider is not enabled') || msg.includes('unsupported provider')) {
    return 'এই লগইন পদ্ধতিটি এখন সাময়িকভাবে বন্ধ আছে। অনুগ্রহ করে ইমেইল দিয়ে চেষ্টা করুন।';
  }

  if (msg.includes('error getting user email from external provider')) {
    return 'আপনার Facebook একাউন্টে কোনো ভেরিফাইড ইমেইল পাওয়া যায়নি। অনুগ্রহ করে ইমেইল যুক্ত একাউন্ট ব্যবহার করুন অথবা সরাসরি ইমেইল দিয়ে লগইন করুন।';
  }

  if (msg.includes('redirect_uri') || msg.includes('url blocked') || msg.includes('whitelisted')) {
    return 'সাইন-ইন সম্পন্ন করা যায়নি। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন অথবা ইমেইল দিয়ে লগইন করুন।';
  }

  if (msg.includes('access_denied') || msg.includes('user cancelled') || msg.includes('popup closed') || msg.includes('user_cancelled_login')) {
    return 'সাইন-ইন প্রক্রিয়াটি বাতিল করা হয়েছে।';
  }

  return err.message || 'একটি সমস্যা দেখা দিয়েছে। আবার চেষ্টা করুন।';
}

export function extractOAuthErrorFromUrl(): string | null {
  if (typeof window === 'undefined') return null;

  const searchParams = new URLSearchParams(window.location.search);
  const hashStr = window.location.hash.startsWith('#') ? window.location.hash.slice(1) : window.location.hash;
  const hashParams = new URLSearchParams(hashStr);

  const error = searchParams.get('error') || hashParams.get('error');
  const errorDescription = searchParams.get('error_description') || hashParams.get('error_description');

  if (!error && !errorDescription) return null;

  const rawMessage = (errorDescription || error || '').replace(/\+/g, ' ');
  return getFriendlyAuthErrorMessage({ message: rawMessage });
}
