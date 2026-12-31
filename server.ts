import express, { Request, Response, NextFunction } from 'express';
import http from 'http';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';
import {
  CANONICAL_HOST,
  PUBLIC_INDEXABLE_ROUTES,
  ROUTE_META_MAP,
  isOwnSupabaseStorageUrl,
} from './src/data/seoRoutes.js';
import {
  buildChangeNotificationContent,
  isValidChangeEventType,
  parseDeviceInfo,
  sanitizePlainText,
  type ChangeEventMetadataInput,
  type ChangeNotificationEventType,
} from './shared/changeNotifications.js';
import {
  ALL_ADMIN_PERMISSIONS,
  DEFAULT_SUB_ADMIN_PERMISSIONS,
  SUB_ADMIN_PERMISSION_KEYS,
  extractSubAdminPermissionsRow,
  hasSubAdminPermission,
  normalizeSubAdminPermissions,
  sanitizeSubAdminPermissionsPatch,
  type SubAdminPermissionKey,
  type SubAdminPermissions,
} from './shared/subAdminPermissions.js';
import { isProductionRuntime, verifyTurnstileStrict } from './worker/rateLimit.js';
import {
  EMPTY_SITE_CONTACT,
  buildAppShellDocument,
  buildNotFoundDocument,
  buildProductDocument,
  buildStaticRouteDocument,
  type SiteContactSnapshot,
} from './src/lib/seoDocumentBuilder.js';
import { buildSitemapXml, type SitemapProductInput } from './src/lib/sitemapBuilder.js';
import {
  buildProductSlug,
  parseProductRouteParam,
  uuidPrefixRange,
} from './src/lib/productSlug.js';
import {
  buildVisualHashRecord,
  computeVisualFingerprintFromBuffer,
  decodeVisualFingerprintRow,
  fetchProductVisualFingerprint,
  type SerializedVisualEntry,
  type VisualFingerprint,
} from './src/lib/visualFingerprint.js';
import { registerAiSupportRoutes } from './server/aiSupportRoutes.js';
import { registerAdminAiRoutes } from './server/adminAiRoutes.js';

dotenv.config();

let cachedSharpFn: any | null | undefined;
async function getSharp(): Promise<any | null> {
  if (cachedSharpFn !== undefined) return cachedSharpFn;
  try {
    const mod = await import('sharp');
    cachedSharpFn = mod.default || mod;
  } catch (err: any) {
    console.warn('[Sharp] Optional sharp module unavailable in runtime:', err?.message || err);
    cachedSharpFn = null;
  }
  return cachedSharpFn;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolvePort(): number {
  const portArgIndex = process.argv.indexOf('--port');
  if (portArgIndex !== -1 && process.argv[portArgIndex + 1]) {
    const parsed = parseInt(process.argv[portArgIndex + 1], 10);
    if (!isNaN(parsed) && parsed > 0) return parsed;
  }
  // In dev / AI Studio container environment, always use port 3000 unless overridden by CLI
  if (process.env.NODE_ENV !== 'production') {
    return 3000;
  }
  return process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;
}

function resolveHost(): string {
  const hostArgIndex = process.argv.indexOf('--host');
  if (hostArgIndex !== -1 && process.argv[hostArgIndex + 1]) {
    return process.argv[hostArgIndex + 1];
  }
  return '0.0.0.0';
}

const app = express();
const PORT = resolvePort();
const HOST = resolveHost();
const isProduction = process.env.NODE_ENV === 'production';

const DEFAULT_SUPABASE_URL = 'https://tblehqhuofxfaqxdfivh.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRibGVocWh1b2Z4ZmFxeGRmaXZoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODY4MTI2MTMsImV4cCI6MjEwMjM4ODYxM30.NM-6-B4RP_WPzNQLBlrhB-uZfNXg2luL21bJ77BQqAc';

// Initialize server-side Supabase client using existing configured environment variables
const supabaseUrl = (process.env.VITE_SUPABASE_URL && !process.env.VITE_SUPABASE_URL.includes('placeholder')) ? process.env.VITE_SUPABASE_URL : DEFAULT_SUPABASE_URL;
const supabaseAnonKey = (process.env.VITE_SUPABASE_ANON_KEY && process.env.VITE_SUPABASE_ANON_KEY !== 'placeholder') ? process.env.VITE_SUPABASE_ANON_KEY : DEFAULT_SUPABASE_ANON_KEY;
const supabaseTrustedKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
const hasServiceRoleKey = Boolean(supabaseTrustedKey);

// Public client for standard calls
const supabase = createClient(supabaseUrl, supabaseAnonKey);

// Trusted server client ONLY when SUPABASE_SERVICE_ROLE_KEY is configured
const supabaseServer = hasServiceRoleKey
  ? createClient(supabaseUrl, supabaseTrustedKey!, {
      auth: { persistSession: false }
    })
  : supabase;

const ADMIN_EMAILS = ['bexobuilder@gmail.com', 'bexobd@gmail.com'];

// Helper to instantiate a Supabase client authenticated with the admin user's JWT
function getAdminSupabaseClient(adminToken: string) {
  return createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${adminToken}` } }
  });
}

app.use(
  express.json({
    limit: '15mb',
    verify: (req, _res, buf) => {
      (req as any).rawBody = buf;
    },
  })
);

function resolveRequestOrigin(req: Request): string {
  const forwardedHost = (req.headers['x-forwarded-host'] as string) || '';
  const rawHost = (forwardedHost.split(',')[0] || req.headers.host || '').trim().toLowerCase();
  const hostWithoutPort = rawHost.split(':')[0];
  if (hostWithoutPort === 'bexobd.online' || hostWithoutPort === 'www.bexobd.online') {
    return CANONICAL_HOST;
  }
  const configured = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (configured) {
    try {
      const hostname = new URL(configured).hostname.toLowerCase();
      if (!hostname.endsWith('.run.app') && hostname !== 'localhost' && hostname !== '127.0.0.1') {
        return configured;
      }
    } catch {
      // Ignore malformed APP_URL
    }
  }
  return CANONICAL_HOST;
}

// Permanent 301 redirect from apex domain bexobd.online -> https://www.bexobd.online
app.use((req: Request, res: Response, next: NextFunction) => {
  const forwardedHost = (req.headers['x-forwarded-host'] as string) || '';
  const rawHost = (forwardedHost.split(',')[0] || req.headers.host || '').trim().toLowerCase();
  const hostWithoutPort = rawHost.split(':')[0];
  if (hostWithoutPort === 'bexobd.online') {
    const rawTargetPath =
      typeof req.query.__ssr_path === 'string'
        ? req.query.__ssr_path
        : req.originalUrl || '/';
    const destinationPath = rawTargetPath.startsWith('/') ? rawTargetPath : `/${rawTargetPath}`;
    res.redirect(301, `${CANONICAL_HOST}${destinationPath}`);
    return;
  }
  next();
});

function isPublicCorsPath(reqPath: string): boolean {
  return (
    reqPath.startsWith('/api/v1/') ||
    reqPath.startsWith('/api/catalog/') ||
    reqPath === '/api/products' ||
    reqPath.startsWith('/api/products/') ||
    reqPath.startsWith('/api/categories') ||
    reqPath.startsWith('/api/hierarchy') ||
    reqPath === '/api/auth/verify' ||
    reqPath === '/api/health' ||
    reqPath.startsWith('/api/media/') ||
    reqPath === '/robots.txt' ||
    reqPath === '/sitemap.xml'
  );
}

function isAllowedInternalOrigin(originHeader: string, req: Request): boolean {
  try {
    const parsed = new URL(originHeader);
    const host = parsed.hostname.toLowerCase();
    if (host === 'bexobd.online' || host === 'www.bexobd.online') return true;
    const reqHost = String((req.headers['x-forwarded-host'] as string) || req.headers.host || '')
      .split(',')[0]
      .trim()
      .split(':')[0]
      .toLowerCase();
    if (reqHost && host === reqHost) return true;
    const appUrl = (process.env.APP_URL || '').trim();
    if (appUrl) {
      try {
        if (new URL(appUrl).hostname.toLowerCase() === host) return true;
      } catch {}
    }
  } catch {
    return false;
  }
  return false;
}

// Scoped CORS: wildcard only for public/partner API routes; strict same-origin/allowlisted origin for admin/invoice/contact endpoints
app.use((req: Request, res: Response, next: NextFunction) => {
  const reqPath = req.path || '';
  if (isPublicCorsPath(reqPath)) {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization, X-Bexo-Api-Key');
    if (req.method === 'OPTIONS') {
      res.sendStatus(200);
      return;
    }
    next();
    return;
  }

  const origin = String(req.headers.origin || '').trim();
  if (origin && isAllowedInternalOrigin(origin, req)) {
    res.header('Access-Control-Allow-Origin', origin);
    res.header('Vary', 'Origin');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization, X-Guest-Token');
  }
  if (req.method === 'OPTIONS') {
    res.sendStatus(origin && !isAllowedInternalOrigin(origin, req) ? 403 : 204);
    return;
  }
  next();
});

// In-memory sliding rate limiter per key hash
// In-memory sliding rate limiter per key hash with RFC headers & eviction
interface RateLimitBucket {
  count: number;
  windowStart: number;
}
const rateLimitMap = new Map<string, RateLimitBucket>();

function checkRateLimit(keyHash: string, limitPerMinute: number = 60): {
  allowed: boolean;
  remaining: number;
  resetTime: number;
} {
  const now = Date.now();
  const bucket = rateLimitMap.get(keyHash);

  if (!bucket || now - bucket.windowStart > 60000) {
    rateLimitMap.set(keyHash, { count: 1, windowStart: now });
    return {
      allowed: true,
      remaining: Math.max(0, limitPerMinute - 1),
      resetTime: Math.ceil((now + 60000) / 1000)
    };
  }

  const resetTime = Math.ceil((bucket.windowStart + 60000) / 1000);

  if (bucket.count >= limitPerMinute) {
    return {
      allowed: false,
      remaining: 0,
      resetTime
    };
  }

  bucket.count++;
  return {
    allowed: true,
    remaining: Math.max(0, limitPerMinute - bucket.count),
    resetTime
  };
}

// Periodic cleanup of stale rate-limit buckets every 5 minutes to prevent memory leaks
const rateLimitCleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of rateLimitMap.entries()) {
    if (now - bucket.windowStart > 60000) {
      rateLimitMap.delete(key);
    }
  }
}, 300000);
rateLimitCleanupTimer.unref?.();
// Phase1: security headers + rate limits for sensitive POSTs not covered per-route (free, in-memory per instance)
app.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (req.method === 'POST') {
    const limits: Record<string, number> = {
      '/api/notifications/change-event': 20,
      '/api/auth/password-changed-notify': 10,
      '/api/auth/register-complete': 30,
      '/api/webhooks/email': 120,
      '/api/partner/catalog/sync': 60,
    };
    const limit = limits[req.path];
    if (limit && !checkRateLimit('phase1:' + req.path + ':' + extractClientIp(req), limit).allowed) {
      return res.status(429).json({ error: 'Too many requests. Please try again later.' });
    }
  }
  return next();
});

// Helpers for URL and Origin validation & normalization
function normalizeStoreUrl(input: string): string {
  let trimmed = String(input || '').trim();
  if (!/^https?:\/\//i.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.origin;
  } catch {
    return trimmed.replace(/\/+$/, '');
  }
}

function normalizeOrigins(origins: string[] | string): string[] {
  const arr = Array.isArray(origins) ? origins : String(origins || '').split(',');
  const cleaned: string[] = [];
  for (const item of arr) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
      cleaned.push(parsed.origin.toLowerCase());
    } catch {
      cleaned.push(trimmed.replace(/\/+$/, '').toLowerCase());
    }
  }
  return Array.from(new Set(cleaned));
}

/**
 * Authentication Middleware for External API calls (/api/v1/*)
 * Strictly authenticates via Supabase RPC verify_bexo_api_key (Security Definer).
 * Stale or revoked keys are immediately blocked at the database level.
 */
async function requireApiKey(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  const customHeader = req.headers['x-bexo-api-key'];

  let rawKey = '';
  if (authHeader && authHeader.startsWith('Bearer ')) {
    rawKey = authHeader.substring(7).trim();
  } else if (typeof customHeader === 'string') {
    rawKey = customHeader.trim();
  }

  if (!rawKey) {
    res.status(401).json({
      success: false,
      error: 'Unauthorized. Missing API key. Pass via Authorization: Bearer <your_api_key> or X-Bexo-Api-Key header.'
    });
    return;
  }

  if (!rawKey.startsWith('bexo_live_')) {
    res.status(401).json({
      success: false,
      error: 'Invalid API key format. Key must start with bexo_live_.'
    });
    return;
  }

  // Hash incoming raw key with SHA-256
  const keyHash = crypto.createHash('sha256').update(rawKey).digest('hex');

  let matchedKey: any = null;

  // Authoritative database verification via PostgreSQL SECURITY DEFINER RPC
  try {
    const { data: rpcData, error: rpcError } = await supabase.rpc('verify_bexo_api_key', { p_key_hash: keyHash });

    if (rpcError) {
      // Fallback ONLY when explicit service role key is configured
      const fallbackQuery = hasServiceRoleKey
        ? await supabaseServer
            .from('bexo_api_keys')
            .select('id, store_name, store_url, rate_limit_per_min, allowed_origins, is_active')
            .eq('key_hash', keyHash)
            .eq('is_active', true)
            .maybeSingle()
        : { data: null, error: rpcError };
      const { data: fallbackRecord, error: fallbackError } = fallbackQuery;

      if (!fallbackError && fallbackRecord) {
        matchedKey = fallbackRecord;
        // Asynchronous non-blocking usage stats update
        if (hasServiceRoleKey) {
          supabaseServer
            .from('bexo_api_keys')
            .update({
              last_used_at: new Date().toISOString()
            })
            .eq('id', fallbackRecord.id)
            .then();
        }
      } else if (rpcError.code === 'PGRST202' || rpcError.message?.includes('verify_bexo_api_key')) {
        res.status(503).json({
          success: false,
          requiresMigration: true,
          error: 'Database migration pending: public.verify_bexo_api_key RPC does not exist yet. Please execute supabase/api-integration-setup.sql in the Supabase Dashboard.'
        });
        return;
      } else {
        res.status(500).json({
          success: false,
          error: 'Database verification failure: ' + rpcError.message
        });
        return;
      }
    } else if (Array.isArray(rpcData) && rpcData.length > 0) {
      matchedKey = rpcData[0];
    }
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: 'Database connection failure: ' + (err.message || 'Unknown error')
    });
    return;
  }

  if (!matchedKey) {
    res.status(401).json({
      success: false,
      error: 'Invalid API key. Access denied.'
    });
    return;
  }

  // Rejection: Inactive or suspended API key
  if (!matchedKey.is_active) {
    res.status(403).json({
      success: false,
      error: 'This API key has been disabled or suspended by the BexoBD administrator.'
    });
    return;
  }

  // Check rate limit and inject standard RFC rate-limiting headers
  const limit = matchedKey.rate_limit_per_min || 120;
  const rateStatus = checkRateLimit(keyHash, limit);

  res.setHeader('X-RateLimit-Limit', String(limit));
  res.setHeader('X-RateLimit-Remaining', String(rateStatus.remaining));
  res.setHeader('X-RateLimit-Reset', String(rateStatus.resetTime));

  if (!rateStatus.allowed) {
    const retryAfter = Math.max(1, rateStatus.resetTime - Math.ceil(Date.now() / 1000));
    res.setHeader('Retry-After', String(retryAfter));
    res.status(429).json({
      success: false,
      error: `Rate limit exceeded. Maximum ${limit} requests per minute allowed for this key. Please wait before retrying.`,
      retry_after_seconds: retryAfter
    });
    return;
  }

  // Browser CORS / origin restriction if configured
  // CRITICAL: Server-to-server requests (from backend servers like Node, Python, PHP) do NOT send browser Origin headers.
  // We only enforce origin check when a browser Origin header IS present.
  const reqOrigin = req.headers.origin;
  if (reqOrigin && matchedKey.allowed_origins && matchedKey.allowed_origins.length > 0) {
    let originHost = '';
    try {
      originHost = new URL(reqOrigin).origin.toLowerCase();
    } catch {
      originHost = reqOrigin.toLowerCase().trim();
    }

    const isAllowed = matchedKey.allowed_origins.some((allowed: string) => {
      const allowedClean = allowed.toLowerCase().trim();
      return originHost === allowedClean || originHost.endsWith(`.${allowedClean.replace(/^https?:\/\//, '')}`);
    });

    if (!isAllowed) {
      res.status(403).json({
        success: false,
        error: `Origin ${reqOrigin} is not authorized for this API key. Configured allowed origins: ${matchedKey.allowed_origins.join(', ')}`
      });
      return;
    }
  }

  // Attach key details
  (req as any).apiKeyRecord = matchedKey;
  next();
}

/**
 * Admin Authentication Middleware (/api/admin/*)
 * Strictly verifies Supabase session JWT for authorized admin emails.
 * All development bypass vectors have been completely removed.
 */
async function requireAdminAuth(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      success: false,
      error: 'Unauthorized: Admin authentication required. Pass Authorization: Bearer <session_token>.'
    });
    return;
  }

  const token = authHeader.substring(7).trim();
  
  // Verify JWT token with Supabase
  try {
    const { data: { user }, error } = await supabase.auth.getUser(token);
    if (error || !user) {
      res.status(401).json({
        success: false,
        error: 'Invalid or expired admin session. Please log in again.'
      });
      return;
    }

    const email = (user.email || '').toLowerCase().trim();
    if (!user.email_confirmed_at || !ADMIN_EMAILS.includes(email)) {
      res.status(403).json({
        success: false,
        error: 'Forbidden: User account is not a verified authorized administrator.'
      });
      return;
    }

    (req as any).adminUser = user;
    (req as any).adminToken = token;
    next();
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: err.message || 'Auth verification error'
    });
  }
}

async function loadSubAdminPermissions(
  dbClient: any,
  userId: string
): Promise<{ permissions: SubAdminPermissions; error: string | null }> {
  try {
    let { data, error } = await dbClient
      .from('sub_admin_permissions')
      .select('permissions')
      .eq('user_id', userId)
      .maybeSingle();

    if (
      error &&
      (error.code === '42703' ||
        error.code === 'PGRST204' ||
        /column.*permissions.*does not exist/i.test(String(error.message || '')))
    ) {
      const fallback = await dbClient
        .from('sub_admin_permissions')
        .select(SUB_ADMIN_PERMISSION_KEYS.join(','))
        .eq('user_id', userId)
        .maybeSingle();
      data = fallback.data;
      error = fallback.error;
    }

    if (error) {
      const code = String(error.code || '');
      const msg = String(error.message || '').toLowerCase();
      if (
        code === 'PGRST205' ||
        code === '42P01' ||
        msg.includes('relation "public.sub_admin_permissions" does not exist') ||
        msg.includes("could not find the table 'public.sub_admin_permissions'")
      ) {
        return { permissions: { ...DEFAULT_SUB_ADMIN_PERMISSIONS }, error: null };
      }
      return { permissions: { ...DEFAULT_SUB_ADMIN_PERMISSIONS }, error: error.message || 'Permission lookup failed' };
    }
    if (!data) {
      return { permissions: { ...DEFAULT_SUB_ADMIN_PERMISSIONS }, error: null };
    }
    return { permissions: extractSubAdminPermissionsRow(data), error: null };
  } catch (err: any) {
    return { permissions: { ...DEFAULT_SUB_ADMIN_PERMISSIONS }, error: err?.message || 'Permission lookup failed' };
  }
}

function requirePermission(permissionKey: SubAdminPermissionKey) {
  return (req: Request, res: Response, next: NextFunction) => {
    const actorRole = (req as any).actorRole;
    const actorPermissions = (req as any).actorPermissions;
    if (!hasSubAdminPermission(actorRole, actorPermissions, permissionKey)) {
      res.status(403).json({
        success: false,
        error: 'Forbidden: এই কাজের জন্য আপনার অনুমতি নেই।',
        missingPermission: permissionKey,
      });
      return;
    }
    next();
  };
}

/**
 * Shared middleware for scoped Sub Admin endpoints.
 * Allows verified main admins (ADMIN_EMAILS) or active profiles with role === 'sub_admin'.
 */
async function requireAdminOrSubAdminAuth(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      success: false,
      error: 'Unauthorized: Authentication required.'
    });
    return;
  }

  const token = authHeader.substring(7).trim();
  try {
    const { data: { user }, error } = await supabase.auth.getUser(token);
    if (error || !user) {
      res.status(401).json({
        success: false,
        error: 'Invalid or expired session. Please log in again.'
      });
      return;
    }

    const email = (user.email || '').toLowerCase().trim();
    if (user.email_confirmed_at && ADMIN_EMAILS.includes(email)) {
      (req as any).actorUser = user;
      (req as any).actorToken = token;
      (req as any).actorRole = 'admin';
      (req as any).actorPermissions = { ...ALL_ADMIN_PERMISSIONS };
      next();
      return;
    }

    const lookupClient = hasServiceRoleKey ? supabaseServer : getAdminSupabaseClient(token);
    const { data: profileRow, error: profErr } = await lookupClient
      .from('profiles')
      .select('role, account_status')
      .eq('id', user.id)
      .maybeSingle();

    const role = String(profileRow?.role || '').toLowerCase().trim();
    const status = String(profileRow?.account_status || 'active').toLowerCase().trim();
    if (
      profErr ||
      (role !== 'sub_admin' && role !== 'subadmin' && role !== 'sub-admin') ||
      status === 'suspended' ||
      status === 'banned'
    ) {
      res.status(403).json({
        success: false,
        error: 'Forbidden: Sub Admin or Admin access required.'
      });
      return;
    }

    const { permissions, error: permErr } = await loadSubAdminPermissions(lookupClient, user.id);
    if (permErr) {
      res.status(403).json({
        success: false,
        error: 'Forbidden: অনুমতি যাচাই করা যায়নি।'
      });
      return;
    }

    (req as any).actorUser = user;
    (req as any).actorToken = token;
    (req as any).actorRole = 'sub_admin';
    (req as any).actorPermissions = permissions;
    next();
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: err.message || 'Auth verification error'
    });
  }
}

app.get('/api/sub-admin/me/permissions', requireAdminOrSubAdminAuth, (req: Request, res: Response) => {
  res.json({
    success: true,
    role: (req as any).actorRole,
    permissions: (req as any).actorPermissions || DEFAULT_SUB_ADMIN_PERMISSIONS,
  });
});

app.get('/api/admin/users/:id/permissions', requireAdminAuth, async (req: Request, res: Response) => {
  const targetUserId = String(req.params.id || '').trim();
  if (!targetUserId) {
    res.status(400).json({ success: false, error: 'ইউজার আইডি প্রদান করুন।' });
    return;
  }
  const actorToken = (req as any).actorToken || (req as any).adminToken;
  const dbClient = hasServiceRoleKey ? supabaseServer : getAdminSupabaseClient(actorToken);
  const { permissions, error } = await loadSubAdminPermissions(dbClient, targetUserId);
  if (error) {
    res.status(500).json({ success: false, error });
    return;
  }
  res.json({ success: true, permissions });
});

app.put('/api/admin/users/:id/permissions', requireAdminAuth, async (req: Request, res: Response) => {
  const targetUserId = String(req.params.id || '').trim();
  if (!targetUserId) {
    res.status(400).json({ success: false, error: 'ইউজার আইডি প্রদান করুন।' });
    return;
  }
  const actorUser = (req as any).actorUser || (req as any).adminUser;
  const actorToken = (req as any).actorToken || (req as any).adminToken;
  const dbClient = hasServiceRoleKey ? supabaseServer : getAdminSupabaseClient(actorToken);
  const cleanPerms = sanitizeSubAdminPermissionsPatch(req.body?.permissions);
  const nowIso = new Date().toISOString();

  try {
    let { data, error } = await dbClient
      .from('sub_admin_permissions')
      .upsert(
        {
          user_id: targetUserId,
          permissions: cleanPerms,
          updated_by: actorUser?.id || null,
          updated_at: nowIso,
        },
        { onConflict: 'user_id' }
      )
      .select('permissions')
      .single();

    if (
      error &&
      (error.code === '42703' ||
        error.code === 'PGRST204' ||
        /column.*permissions.*does not exist/i.test(String(error.message || '')))
    ) {
      const fallback = await dbClient
        .from('sub_admin_permissions')
        .upsert(
          {
            user_id: targetUserId,
            ...cleanPerms,
            updated_by: actorUser?.id || null,
            updated_at: nowIso,
          },
          { onConflict: 'user_id' }
        )
        .select(SUB_ADMIN_PERMISSION_KEYS.join(','))
        .single();
      data = fallback.data as any;
      error = fallback.error;
    }

    if (error) {
      res.status(500).json({ success: false, error: error.message || 'অনুমতি সংরক্ষণ ব্যর্থ হয়েছে।' });
      return;
    }

    res.json({ success: true, permissions: extractSubAdminPermissionsRow(data) });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'অনুমতি সংরক্ষণ ব্যর্থ হয়েছে।' });
  }
});

// Main-admin-only role update endpoint (switches strictly between 'reseller' and 'sub_admin')
app.patch('/api/admin/users/:id/role', requireAdminAuth, async (req: Request, res: Response) => {
  const targetUserId = String(req.params.id || '').trim();
  const nextRole = String(req.body?.role || '').toLowerCase().trim();

  if (!targetUserId) {
    res.status(400).json({ success: false, error: 'ইউজার আইডি প্রদান করুন।' });
    return;
  }

  if (nextRole !== 'reseller' && nextRole !== 'sub_admin') {
    res.status(400).json({
      success: false,
      error: "শুধুমাত্র 'reseller' অথবা 'sub_admin' রোল নির্ধারণ করা যাবে।"
    });
    return;
  }

  const adminToken = (req as any).adminToken;
  const dbClient = hasServiceRoleKey ? supabaseServer : getAdminSupabaseClient(adminToken);

  try {
    const { data: targetProfile, error: readErr } = await dbClient
      .from('profiles')
      .select('id, email, role')
      .eq('id', targetUserId)
      .maybeSingle();

    if (readErr) {
      res.status(500).json({ success: false, error: readErr.message });
      return;
    }
    if (!targetProfile) {
      res.status(404).json({ success: false, error: 'ইউজারটি পাওয়া যায়নি।' });
      return;
    }

    const targetEmail = String(targetProfile.email || '').toLowerCase().trim();
    if (ADMIN_EMAILS.includes(targetEmail)) {
      res.status(403).json({
        success: false,
        error: 'প্রধান অ্যাডমিন অ্যাকাউন্টের রোল পরিবর্তন করা যাবে না।'
      });
      return;
    }

    const oldRole = String(targetProfile.role || 'reseller').toLowerCase().trim();
    const { data: updatedRow, error: updateErr } = await dbClient
      .from('profiles')
      .update({ role: nextRole })
      .eq('id', targetUserId)
      .select('id, email, personal_name, role')
      .maybeSingle();

    if (updateErr) {
      res.status(500).json({ success: false, error: updateErr.message });
      return;
    }

    let notified = false;
    if (oldRole !== nextRole && targetEmail) {
      try {
        const result = await dispatchUnifiedChangeNotificationExpress({
          userId: targetUserId,
          primaryEmail: targetEmail,
          customerName: String((updatedRow as any)?.personal_name || ''),
          eventType: 'account_status_changed',
          metadata: { action: 'role_changed', oldRole, newRole: nextRole },
          clientIp: sanitizeRecordedIp(extractClientIp(req)),
          userAgent: String(req.headers['user-agent'] || '').slice(0, 300),
          skipRateLimit: true,
        });
        notified = result.notified;
      } catch {
        // Non-blocking
      }
    }

    res.json({ success: true, notified, user: updatedRow || { id: targetUserId, role: nextRole } });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Role update failed' });
  }
});

// Scoped read-only overview endpoint for Sub Admin dashboard
app.get('/api/sub-admin/overview', requireAdminOrSubAdminAuth, async (req: Request, res: Response) => {
  const actorToken = (req as any).actorToken;
  const actorRole = (req as any).actorRole;
  const actorPerms = (req as any).actorPermissions;
  const dbClient = hasServiceRoleKey ? supabaseServer : getAdminSupabaseClient(actorToken);

  const canProducts = hasSubAdminPermission(actorRole, actorPerms, 'manage_products');
  const canUsers = hasSubAdminPermission(actorRole, actorPerms, 'view_users');
  const canSupport = hasSubAdminPermission(actorRole, actorPerms, 'manage_support');

  try {
    const [allProdRes, activeProdRes, usersRes, ticketsRes] = await Promise.all([
      canProducts ? dbClient.from('products').select('id', { count: 'exact', head: true }) : Promise.resolve({ error: null, count: null }),
      canProducts ? dbClient.from('products').select('id', { count: 'exact', head: true }).eq('is_active', true) : Promise.resolve({ error: null, count: null }),
      canUsers ? dbClient.from('profiles').select('id', { count: 'exact', head: true }) : Promise.resolve({ error: null, count: null }),
      canSupport ? dbClient.from('support_tickets').select('id', { count: 'exact', head: true }).eq('status', 'open') : Promise.resolve({ error: null, count: null }),
    ]);

    res.json({
      success: true,
      permissions: actorPerms,
      stats: {
        totalProducts: !canProducts || allProdRes.error ? null : allProdRes.count ?? 0,
        activeProducts: !canProducts || activeProdRes.error ? null : activeProdRes.count ?? 0,
        totalUsers: !canUsers || usersRes.error ? null : usersRes.count ?? 0,
        openTickets: !canSupport || ticketsRes.error ? null : ticketsRes.count ?? 0,
      },
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to load overview' });
  }
});

// Scoped read-only user directory endpoint for Sub Admin
app.get('/api/sub-admin/users', requireAdminOrSubAdminAuth, requirePermission('view_users'), async (req: Request, res: Response) => {
  const actorToken = (req as any).actorToken;
  const dbClient = hasServiceRoleKey ? supabaseServer : getAdminSupabaseClient(actorToken);

  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize) || 20));
  const rawSearch = String(req.query.q || '').trim().replace(/[,()*%]/g, ' ').replace(/\s+/g, ' ').trim();
  const roleFilter = String(req.query.role || 'all').toLowerCase().trim();
  const statusFilter = String(req.query.status || 'all').toLowerCase().trim();

  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  try {
    let query = dbClient
      .from('profiles')
      .select(
        'id, email, personal_name, business_name, mobile_number, whatsapp_number, district, address, avatar_url, role, account_status, profile_completed, referral_code, referred_by_code, created_at',
        { count: 'exact' }
      );

    if (rawSearch) {
      query = query.or(
        `email.ilike.%${rawSearch}%,personal_name.ilike.%${rawSearch}%,business_name.ilike.%${rawSearch}%,mobile_number.ilike.%${rawSearch}%,referral_code.ilike.%${rawSearch}%,district.ilike.%${rawSearch}%`
      );
    }

    if (roleFilter === 'reseller' || roleFilter === 'sub_admin' || roleFilter === 'admin') {
      query = query.eq('role', roleFilter);
    }

    if (statusFilter === 'active') {
      query = query.or('account_status.eq.active,account_status.is.null');
    } else if (statusFilter === 'suspended' || statusFilter === 'banned') {
      query = query.eq('account_status', statusFilter);
    }

    const { data, count, error } = await query
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) {
      res.status(500).json({ success: false, error: error.message });
      return;
    }

    res.json({
      success: true,
      users: data || [],
      totalCount: count ?? (data?.length || 0),
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to load users' });
  }
});

// Scoped read-only user detail endpoint for Sub Admin
app.get('/api/sub-admin/users/:id', requireAdminOrSubAdminAuth, requirePermission('view_users'), async (req: Request, res: Response) => {
  const targetUserId = String(req.params.id || '').trim();
  if (!targetUserId) {
    res.status(400).json({ success: false, error: 'ইউজার আইডি প্রদান করুন।' });
    return;
  }

  const actorToken = (req as any).actorToken;
  const dbClient = hasServiceRoleKey ? supabaseServer : getAdminSupabaseClient(actorToken);

  try {
    const { data: userRow, error: userErr } = await dbClient
      .from('profiles')
      .select('id, referral_code')
      .eq('id', targetUserId)
      .maybeSingle();

    if (userErr || !userRow) {
      res.status(404).json({ success: false, error: 'ইউজারটি পাওয়া যায়নি।' });
      return;
    }

    const { data: orders } = await dbClient
      .from('orders')
      .select('id, order_number, order_status, delivery_status, customer_name, customer_phone, total_amount, reseller_profit, created_at')
      .eq('user_id', targetUserId)
      .order('created_at', { ascending: false })
      .limit(50);

    let referrals: any[] = [];
    if (userRow.referral_code) {
      const { data: refs } = await dbClient
        .from('profiles')
        .select('id, personal_name, email, mobile_number, created_at, role')
        .eq('referred_by_code', userRow.referral_code)
        .order('created_at', { ascending: false });
      referrals = refs || [];
    }

    res.json({
      success: true,
      orders: orders || [],
      referrals,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to load user details' });
  }
});

// Scoped read-only orders directory endpoint for Sub Admin (no mutations allowed)
app.get('/api/sub-admin/orders', requireAdminOrSubAdminAuth, requirePermission('view_orders'), async (req: Request, res: Response) => {
  const actorToken = (req as any).actorToken;
  const dbClient = hasServiceRoleKey ? supabaseServer : getAdminSupabaseClient(actorToken);

  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize) || 20));
  const rawSearch = String(req.query.q || '').trim().replace(/[,()*%]/g, ' ').replace(/\s+/g, ' ').trim();
  const statusFilter = String(req.query.status || 'all').toLowerCase().trim();

  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  try {
    let query = dbClient
      .from('orders')
      .select(
        'id, order_number, user_id, customer_name, customer_phone, delivery_address, delivery_district, delivery_area, order_status, delivery_status, payment_status, total_amount, reseller_profit, delivery_charge, payment_method, created_at',
        { count: 'exact' }
      );

    if (rawSearch) {
      query = query.or(
        `order_number.ilike.%${rawSearch}%,customer_name.ilike.%${rawSearch}%,customer_phone.ilike.%${rawSearch}%,delivery_district.ilike.%${rawSearch}%`
      );
    }

    if (statusFilter && statusFilter !== 'all') {
      query = query.ilike('order_status', `%${statusFilter}%`);
    }

    const { data, count, error } = await query
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) {
      res.status(500).json({ success: false, error: error.message });
      return;
    }

    res.json({
      success: true,
      orders: data || [],
      totalCount: count ?? (data?.length || 0),
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to load orders' });
  }
});

// Save Category Groups configuration (Admin & Sub Admin; stores JSON in existing video_settings table)
app.put('/api/admin/category-groups', requireAdminOrSubAdminAuth, requirePermission('manage_category_groups'), async (req: Request, res: Response) => {
  const actorToken = (req as any).actorToken;
  const dbClient = hasServiceRoleKey ? supabaseServer : getAdminSupabaseClient(actorToken);

  const rawGroups = Array.isArray(req.body?.groups) ? req.body.groups : null;
  if (!rawGroups) {
    res.status(400).json({ success: false, error: 'groups array is required' });
    return;
  }

  if (rawGroups.length > 100) {
    res.status(400).json({ success: false, error: 'সর্বোচ্চ ১০০টি গ্রুপ ক্যাটাগরি তৈরি করা যাবে।' });
    return;
  }

  const nowIso = new Date().toISOString();
  const sanitized = rawGroups
    .map((item: any, idx: number) => {
      if (!item || typeof item !== 'object') return null;
      const nameBn = String(item.nameBn || item.name || '').trim().slice(0, 80);
      const name = String(item.name || item.nameBn || '').trim().slice(0, 80);
      if (!nameBn && !name) return null;

      const rawId = String(item.id || '').trim().slice(0, 80);
      const safeId = rawId || `grp-${idx + 1}`;

      let safeImageUrl = '';
      const candidateImg = String(item.imageUrl || '').trim();
      if (candidateImg.startsWith('/')) {
        safeImageUrl = candidateImg.slice(0, 500);
      } else if (candidateImg) {
        try {
          const parsed = new URL(candidateImg);
          if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
            safeImageUrl = parsed.toString().slice(0, 500);
          }
        } catch {
          safeImageUrl = '';
        }
      }

      const categoryIds = Array.from(
        new Set(
          (Array.isArray(item.categoryIds) ? item.categoryIds : [])
            .map((cid: any) => String(cid || '').trim())
            .filter(Boolean)
        )
      ).slice(0, 200);

      return {
        id: safeId,
        name: name || nameBn,
        nameBn: nameBn || name,
        description: String(item.description || '').trim().slice(0, 200),
        imageUrl: safeImageUrl,
        categoryIds,
        sortOrder: idx + 1,
        isActive: item.isActive !== false,
        createdAt: typeof item.createdAt === 'string' ? item.createdAt : nowIso,
        updatedAt: nowIso,
      };
    })
    .filter(Boolean);

  try {
    const payloadJson = JSON.stringify({ groups: sanitized, updatedAt: nowIso });
    const { error } = await dbClient.from('video_settings').upsert({
      id: 'category_groups_config',
      youtube_url: '',
      premium_group_url: payloadJson,
      premium_price: 0,
      updated_at: nowIso,
    });

    if (error) {
      res.status(500).json({ success: false, error: error.message });
      return;
    }

    res.json({ success: true, groups: sanitized, updatedAt: nowIso });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to save category groups' });
  }
});

// Real-time AI Assistant Chatbot & Muse Sub-Admin AI Support routes
registerAiSupportRoutes({
  app,
  supabaseServer,
  hasServiceRoleKey,
  requireAdminOrSubAdminAuth,
  checkRateLimit,
});

// Admin AI Assistant routes (/api/admin/ai/*)
registerAdminAiRoutes({
  app,
  supabaseServer,
  requireAdminAuth,
});

// -----------------------------------------------------------------------------
// ADMIN MANAGEMENT ENDPOINTS (/api/admin/api-keys/*)
// Authoritative Supabase storage with verified administrator authorization.
// Never exposes key_hash or raw keys in listings.
// -----------------------------------------------------------------------------

// 1. Get all API keys (admin only)
app.get('/api/admin/api-keys', requireAdminAuth, async (req: Request, res: Response) => {
  const adminToken = (req as any).adminToken;
  const adminClient = getAdminSupabaseClient(adminToken);

  try {
    const { data, error } = await adminClient
      .from('bexo_api_keys')
      .select('id, store_name, store_url, key_prefix, is_active, allowed_origins, rate_limit_per_min, requests_count, last_used_at, created_at, updated_at')
      .order('created_at', { ascending: false });

    if (error) {
      if (error.code === 'PGRST205' || error.message?.includes('bexo_api_keys')) {
        res.status(200).json({
          success: true,
          requiresMigration: true,
          keys: [],
          warning: 'Database table public.bexo_api_keys not found. Please apply supabase/api-integration-setup.sql in your Supabase Dashboard SQL Editor.'
        });
        return;
      }

      res.status(500).json({
        success: false,
        error: error.message
      });
      return;
    }

    res.json({
      success: true,
      requiresMigration: false,
      keys: data || []
    });
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: err.message || 'Failed to fetch API keys from database'
    });
  }
});

// 2. Create new API key (admin only)
app.post('/api/admin/api-keys', requireAdminAuth, async (req: Request, res: Response) => {
  const adminToken = (req as any).adminToken;
  const adminClient = getAdminSupabaseClient(adminToken);
  const { store_name, store_url, allowed_origins, rate_limit_per_min } = req.body;

  const cleanName = String(store_name || '').trim();
  const rawUrl = String(store_url || '').trim();

  if (!cleanName || !rawUrl) {
    res.status(400).json({ success: false, error: 'Store name and website URL are required.' });
    return;
  }

  const cleanUrl = normalizeStoreUrl(rawUrl);
  // Default allowed origins to include the clean URL origin if none specified
  const originsInput = allowed_origins && (Array.isArray(allowed_origins) ? allowed_origins.length > 0 : String(allowed_origins).trim().length > 0)
    ? allowed_origins
    : [cleanUrl];
  const cleanOrigins = normalizeOrigins(originsInput);

  // Check for duplicate active store integrations using separate parameterized queries (prevents filter injection)
  try {
    const [{ data: existingByUrl }, { data: existingByName }] = await Promise.all([
      adminClient
        .from('bexo_api_keys')
        .select('id, store_name, store_url, is_active')
        .eq('store_url', cleanUrl)
        .eq('is_active', true)
        .limit(1),
      adminClient
        .from('bexo_api_keys')
        .select('id, store_name, store_url, is_active')
        .ilike('store_name', cleanName)
        .eq('is_active', true)
        .limit(1),
    ]);

    const existingActive = existingByUrl?.[0] || existingByName?.[0];
    if (existingActive) {
      res.status(409).json({
        success: false,
        error: `একটি সক্রিয় API কী ইতোমধ্যে "${existingActive.store_name}" (${existingActive.store_url})-এর জন্য সংরক্ষিত আছে। নতুন কী প্রয়োজন হলে পূর্বের কী রোটেট (Rotate) করুন।`,
        existingKeyId: existingActive.id
      });
      return;
    }
  } catch (checkErr) {
    // If table doesn't exist, will be handled during insert below
  }

  // Generate 256-bit secure raw API key
  const rawKey = `bexo_live_${crypto.randomBytes(24).toString('hex')}`;
  const key_hash = crypto.createHash('sha256').update(rawKey).digest('hex');
  const key_prefix = rawKey.substring(0, 14) + '...';

  const insertPayload = {
    store_name: cleanName,
    store_url: cleanUrl,
    key_prefix,
    key_hash,
    is_active: true,
    allowed_origins: cleanOrigins,
    rate_limit_per_min: parseInt(rate_limit_per_min, 10) || 120
  };

  try {
    const { data, error } = await adminClient
      .from('bexo_api_keys')
      .insert([insertPayload])
      .select('id, store_name, store_url, key_prefix, is_active, allowed_origins, rate_limit_per_min, requests_count, last_used_at, created_at, updated_at')
      .single();

    if (error || !data) {
      if (error?.code === 'PGRST205' || error?.message?.includes('bexo_api_keys')) {
        res.status(503).json({
          success: false,
          requiresMigration: true,
          error: 'Database table public.bexo_api_keys does not exist yet. Please run supabase/api-integration-setup.sql in your Supabase Dashboard SQL Editor before creating keys.'
        });
        return;
      }

      res.status(500).json({
        success: false,
        error: error?.message || 'Failed to save API key to Supabase database'
      });
      return;
    }

    // Return the raw key ONLY THIS ONCE to the authorized admin
    res.status(201).json({
      success: true,
      apiKey: data,
      rawKey
    });
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: err.message || 'Database error during API key creation'
    });
  }
});

// 3. Toggle key status (admin only)
app.patch('/api/admin/api-keys/:id/toggle', requireAdminAuth, async (req: Request, res: Response) => {
  const { id } = req.params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    res.status(400).json({ success: false, error: 'Invalid API key ID.' });
    return;
  }
  const { is_active } = req.body;
  const adminToken = (req as any).adminToken;
  const adminClient = getAdminSupabaseClient(adminToken);

  try {
    const { data, error } = await adminClient
      .from('bexo_api_keys')
      .update({
        is_active: Boolean(is_active),
        updated_at: new Date().toISOString()
      })
      .eq('id', id)
      .select('id, store_name, store_url, key_prefix, is_active, allowed_origins, rate_limit_per_min, requests_count, last_used_at, created_at, updated_at')
      .single();

    if (error || !data) {
      if (error?.code === 'PGRST205') {
        res.status(503).json({
          success: false,
          requiresMigration: true,
          error: 'Database table public.bexo_api_keys does not exist yet.'
        });
        return;
      }

      res.status(500).json({
        success: false,
        error: error?.message || 'Failed to update API key status in Supabase database'
      });
      return;
    }

    res.json({ success: true, apiKey: data });
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: err.message || 'Database error during API key status update'
    });
  }
});

// 4. Rotate API key (admin only)
app.post('/api/admin/api-keys/:id/rotate', requireAdminAuth, async (req: Request, res: Response) => {
  const { id } = req.params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    res.status(400).json({ success: false, error: 'Invalid API key ID.' });
    return;
  }
  const adminToken = (req as any).adminToken;
  const adminClient = getAdminSupabaseClient(adminToken);

  // Generate new raw key and replace hash
  const rawKey = `bexo_live_${crypto.randomBytes(24).toString('hex')}`;
  const key_hash = crypto.createHash('sha256').update(rawKey).digest('hex');
  const key_prefix = rawKey.substring(0, 14) + '...';

  try {
    const { data, error } = await adminClient
      .from('bexo_api_keys')
      .update({
        key_hash,
        key_prefix,
        updated_at: new Date().toISOString()
      })
      .eq('id', id)
      .select('id, store_name, store_url, key_prefix, is_active, allowed_origins, rate_limit_per_min, requests_count, last_used_at, created_at, updated_at')
      .single();

    if (error || !data) {
      if (error?.code === 'PGRST205') {
        res.status(503).json({
          success: false,
          requiresMigration: true,
          error: 'Database table public.bexo_api_keys does not exist yet.'
        });
        return;
      }

      res.status(500).json({
        success: false,
        error: error?.message || 'Failed to rotate API key in Supabase database'
      });
      return;
    }

    res.json({
      success: true,
      apiKey: data,
      rawKey
    });
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: err.message || 'Database error during API key rotation'
    });
  }
});

// 5. Revoke / delete API key (admin only)
app.delete('/api/admin/api-keys/:id', requireAdminAuth, async (req: Request, res: Response) => {
  const { id } = req.params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    res.status(400).json({ success: false, error: 'Invalid API key ID.' });
    return;
  }
  const adminToken = (req as any).adminToken;
  const adminClient = getAdminSupabaseClient(adminToken);

  try {
    const { error } = await adminClient
      .from('bexo_api_keys')
      .delete()
      .eq('id', id);

    if (error) {
      if (error.code === 'PGRST205') {
        res.status(503).json({
          success: false,
          requiresMigration: true,
          error: 'Database table public.bexo_api_keys does not exist yet.'
        });
        return;
      }

      res.status(500).json({
        success: false,
        error: error.message || 'Failed to delete API key from Supabase database'
      });
      return;
    }

    res.json({ success: true, message: 'API key revoked and deleted successfully from database.' });
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: err.message || 'Database error during API key revocation'
    });
  }
});

// -----------------------------------------------------------------------------
// PUBLIC & AUTHORIZED EXTERNAL STORE API ROUTES (/api/v1/*)
// -----------------------------------------------------------------------------

// SEO Robots.txt Handler
function serveRobotsTxt(req: Request, res: Response) {
  const origin = resolveRequestOrigin(req);
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.send(`# BexoBD Dropshipping robots.txt
# Canonical host: ${origin}
# Search engines and AI answer crawlers (GPTBot, OAI-SearchBot, ClaudeBot, PerplexityBot, Google-Extended)
# are permitted on all public pages under User-agent: *.

User-agent: *
Allow: /
Allow: /api/media/
Disallow: /api/
Disallow: /admin
Disallow: /admin/
Disallow: /dashboard
Disallow: /dashboard/
Disallow: /login
Disallow: /register
Disallow: /complete-profile
Disallow: /auth/
Disallow: /forgot-password
Disallow: /reset-password
Disallow: /cart
Disallow: /orders
Disallow: /my-orders
Disallow: /withdraw
Disallow: /withdrawals
Disallow: /cashout
Disallow: /cash-out
Disallow: /cashput
Disallow: /payout
Disallow: /add-balance
Disallow: /addbalance
Disallow: /recharge
Disallow: /settings
Disallow: /profile
Disallow: /profile/
Disallow: /passive-income
Disallow: /passive-income/
Disallow: /ad-account
Disallow: /balance-statement
Disallow: /sales-profit
Disallow: /sales
Disallow: /support
Disallow: /support/
Disallow: /support-center
Disallow: /tickets
Disallow: /subscriptions
Disallow: /sales-guideline
Disallow: /ecommerce-website
Disallow: /ecommerce-website/
Disallow: /verify-invoice
Disallow: /customize-print
Disallow: /vendor-zone

Sitemap: ${origin}/sitemap.xml
`);
}

let cachedFallbackSitemapXml: { xml: string; expiresAt: number } | null = null;

// Sitemap.xml Handler: serves build-time dist/sitemap.xml directly with edge caching (zero DB load)
async function serveSitemapXml(req: Request, res: Response) {
  const origin = resolveRequestOrigin(req);
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400');
  res.setHeader('CDN-Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=86400');

  const staticCandidates = [
    path.resolve(__dirname, 'dist', 'sitemap.xml'),
    path.resolve(process.cwd(), 'dist', 'sitemap.xml'),
  ];
  for (const candidate of staticCandidates) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        res.send(fs.readFileSync(candidate, 'utf-8'));
        return;
      }
    } catch {
      // Fallback below if static read fails
    }
  }

  if (cachedFallbackSitemapXml && cachedFallbackSitemapXml.expiresAt > Date.now()) {
    res.send(cachedFallbackSitemapXml.xml);
    return;
  }

  const allProds: SitemapProductInput[] = [];
  try {
    const { data: rows, error } = await supabase
      .from('products')
      .select('id, slug, name, image_url, updated_at')
      .eq('is_active', true)
      .order('updated_at', { ascending: false })
      .limit(200);

    if (!error && Array.isArray(rows)) {
      allProds.push(...rows);
    }
  } catch (err) {
    console.warn('Dynamic sitemap product query note:', err);
  }

  const fullSitemapXml = buildSitemapXml({
    origin,
    routes: PUBLIC_INDEXABLE_ROUTES,
    products: allProds,
    includeProductImages: true,
  });
  cachedFallbackSitemapXml = {
    xml: fullSitemapXml,
    expiresAt: Date.now() + 60 * 60 * 1000,
  };

  res.send(fullSitemapXml);
}

app.get(['/robots.txt', '/api/robots.txt'], serveRobotsTxt);
app.get(['/sitemap.xml', '/api/sitemap.xml'], serveSitemapXml);
app.get('/api', (req: Request, res: Response, next: NextFunction) => {
  if (req.query.__seo === 'robots') {
    serveRobotsTxt(req, res);
    return;
  }
  if (req.query.__seo === 'sitemap') {
    serveSitemapXml(req, res);
    return;
  }
  next();
});

// -----------------------------------------------------------------------------
// SELF-HOSTED PRODUCT MEDIA & 1200x630 OG IMAGE ENDPOINTS (/api/media/product/*)
// Avoids third-party shopbasebd.com OG/gallery links and produces crisp 1200x630 OG images
// -----------------------------------------------------------------------------

const ALLOWED_IMAGE_HOST_SUFFIXES = [
  'shopbasebd.com',
  'merrono.com',
  'bexobd.com',
  'bexobd.online',
  'supabase.co',
  'unsplash.com',
  'googleusercontent.com',
  'dropboxusercontent.com',
];

const ALLOWED_PUBLIC_MEDIA_BUCKETS = new Set([
  'products',
  'site-assets',
  'banners',
  'categories',
  'logos',
]);

function isSafeExternalImageUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      !host ||
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::' ||
      host === '::1' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      /^100\.(6[4-9]|[7-9]\d|1[0-1]\d|12[0-7])\./.test(host) ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe80') ||
      host.startsWith('::ffff:')
    ) {
      return false;
    }
    if (host.endsWith('.supabase.co')) {
      const configuredHost = new URL(supabaseUrl).hostname.toLowerCase();
      if (host !== configuredHost) return false;
      const match = parsed.pathname.match(/\/storage\/v1\/object\/(?:public|render\/image\/public)\/([^/?#]+)\/([^?#]+)/i);
      if (!match) return false;
      const bucket = match[1].trim();
      const objPath = match[2].trim();
      return ALLOWED_PUBLIC_MEDIA_BUCKETS.has(bucket) && Boolean(objPath) && !objPath.includes('..') && !objPath.includes('\\');
    }
    return ALLOWED_IMAGE_HOST_SUFFIXES.some(
      (suffix) => host === suffix || host.endsWith(`.${suffix}`)
    );
  } catch {
    return false;
  }
}

function rewriteServerCatalogMediaUrl(
  rawUrl: unknown,
  kind: 'banner' | 'category' | 'product' | 'video' = 'product'
): string {
  if (typeof rawUrl !== 'string') return '';
  let current = rawUrl.trim();
  if (!current) return '';
  for (let depth = 0; depth < 3; depth++) {
    if (
      current.startsWith('/api/image-proxy?') ||
      current.startsWith('/api/media/product?') ||
      current.startsWith('/api/media/category?') ||
      current.startsWith('/api/media/banner?')
    ) {
      try {
        const inner = new URL(current, CANONICAL_HOST).searchParams.get('url');
        if (inner && inner.trim()) {
          current = inner.trim();
          continue;
        }
      } catch {
        break;
      }
    }
    const cdnMatch = current.match(/^\/cdn\/images\/([^/?#]+)\/([^?#]+)/i);
    if (cdnMatch && ALLOWED_PUBLIC_MEDIA_BUCKETS.has(cdnMatch[1])) {
      current = `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/${cdnMatch[1]}/${cdnMatch[2]}`;
      break;
    }
    break;
  }
  const sbMatch = current.match(/https?:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/(?:object|render\/image)\/public\/([^/?#]+)\/([^?#]+)/i);
  if (sbMatch && ALLOWED_PUBLIC_MEDIA_BUCKETS.has(sbMatch[1]) && !sbMatch[2].includes('..')) {
    if (kind === 'video') return `/api/media/video/${sbMatch[1]}/${sbMatch[2]}`;
    if (kind === 'banner') return `/api/media/banner/${sbMatch[1]}/${sbMatch[2]}`;
    if (kind === 'category') return `/api/media/category/${sbMatch[1]}/${sbMatch[2]}`;
    return `/api/media/product/sb/${sbMatch[1]}/${sbMatch[2]}`;
  }
  if (current.toLowerCase().includes('supabase.co')) {
    return '';
  }
  return current;
}

function getCandidateProductImageUrls(rawUrl: string, preferHd = true): string[] {
  const trimmed = rawUrl.trim();
  const candidates: string[] = [];
  if (preferHd && (trimmed.includes('shopbasebd.com') || trimmed.includes('bexobd.com')) && trimmed.includes('_S_')) {
    candidates.push(trimmed.replace('_S_', '_L_').replace(/\.(jpg|png)$/i, '.jpeg'));
  }
  candidates.push(trimmed);
  if (!preferHd && (trimmed.includes('shopbasebd.com') || trimmed.includes('bexobd.com')) && trimmed.includes('_L_')) {
    candidates.push(trimmed.replace('_L_', '_S_').replace(/\.(jpeg|png)$/i, '.jpg'));
  }
  return Array.from(new Set(candidates)).filter(isSafeExternalImageUrl);
}

interface CachedProcessedImage {
  buf: Buffer;
  contentType: string;
  expiresAt: number;
}

const IMAGE_CACHE_MAX_ENTRIES = 260;
const IMAGE_CACHE_MAX_BYTES = 40 * 1024 * 1024;
const IMAGE_CACHE_TTL_MS = 60 * 60 * 1000;
const processedImageCache = new Map<string, CachedProcessedImage>();
let processedImageCacheBytes = 0;
const inflightImageProcessing = new Map<string, Promise<CachedProcessedImage | null>>();

function getCachedProcessedImage(key: string): CachedProcessedImage | null {
  const entry = processedImageCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    processedImageCache.delete(key);
    processedImageCacheBytes = Math.max(0, processedImageCacheBytes - entry.buf.byteLength);
    return null;
  }
  // Refresh LRU recency
  processedImageCache.delete(key);
  processedImageCache.set(key, entry);
  return entry;
}

function setCachedProcessedImage(key: string, buf: Buffer, contentType: string) {
  if (buf.byteLength > 2 * 1024 * 1024) return;
  const existing = processedImageCache.get(key);
  if (existing) {
    processedImageCache.delete(key);
    processedImageCacheBytes = Math.max(0, processedImageCacheBytes - existing.buf.byteLength);
  }
  while (
    processedImageCache.size >= IMAGE_CACHE_MAX_ENTRIES ||
    processedImageCacheBytes + buf.byteLength > IMAGE_CACHE_MAX_BYTES
  ) {
    const oldestKey = processedImageCache.keys().next().value;
    if (!oldestKey) break;
    const oldest = processedImageCache.get(oldestKey);
    processedImageCache.delete(oldestKey);
    if (oldest) {
      processedImageCacheBytes = Math.max(0, processedImageCacheBytes - oldest.buf.byteLength);
    }
  }
  processedImageCache.set(key, {
    buf,
    contentType,
    expiresAt: Date.now() + IMAGE_CACHE_TTL_MS,
  });
  processedImageCacheBytes += buf.byteLength;
}

async function fetchSafeProductSourceBuffer(rawUrl: string, preferHd = true): Promise<Buffer | null> {
  for (const candidateUrl of getCandidateProductImageUrls(rawUrl, preferHd)) {
    try {
      let currentUrl = candidateUrl;
      let resp: globalThis.Response | null = null;
      for (let hop = 0; hop < 3; hop++) {
        if (!isSafeExternalImageUrl(currentUrl)) {
          resp = null;
          break;
        }
        resp = await fetch(currentUrl, {
          redirect: 'manual',
          signal: AbortSignal.timeout(4500),
          headers: { 'User-Agent': 'BexoBD-MediaGateway/1.0' },
        });
        if (resp.status >= 300 && resp.status < 400) {
          const location = resp.headers.get('location');
          if (!location) {
            resp = null;
            break;
          }
          currentUrl = new URL(location, currentUrl).toString();
          continue;
        }
        break;
      }

      if (!resp || !resp.ok) continue;
      const contentType = (resp.headers.get('content-type') || '').toLowerCase();
      if (contentType && !contentType.startsWith('image/')) continue;
      const arr = await resp.arrayBuffer();
      if (arr.byteLength >= 64 && arr.byteLength <= 15 * 1024 * 1024) {
        return Buffer.from(arr);
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

function extractUniqueProductGallery(product: { image_url?: string | null; gallery?: any }): string[] {
  let galleryList: string[] = [];
  if (Array.isArray(product.gallery)) {
    galleryList = product.gallery.filter((u: any) => typeof u === 'string' && u.trim().length > 0);
  } else if (typeof product.gallery === 'string' && product.gallery.trim()) {
    try {
      const parsed = JSON.parse(product.gallery);
      if (Array.isArray(parsed)) {
        galleryList = parsed.filter((u: any) => typeof u === 'string' && u.trim().length > 0);
      }
    } catch {
      galleryList = [product.gallery.trim()];
    }
  }
  const all = [product.image_url, ...galleryList].filter(
    (u): u is string => typeof u === 'string' && u.trim().length > 0
  );
  return Array.from(new Set(all));
}

async function findPublicProductForMedia(rawId: string) {
  const cleanId = String(rawId || '').trim();
  if (!cleanId || cleanId.length > 140 || /[/\\]/.test(cleanId)) return null;
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanId);
  let query = supabase
    .from('products')
    .select('id, name, slug, image_url, gallery, is_active')
    .eq('is_active', true);
  query = isUuid ? query.eq('id', cleanId) : query.eq('slug', cleanId);
  const { data } = await query.maybeSingle();
  return data;
}

app.get('/api/media/product/:id/og.jpg', async (req: Request, res: Response) => {
  try {
    const product = await findPublicProductForMedia(req.params.id);
    if (!product) {
      res.status(404).type('text/plain').send('Product not found');
      return;
    }

    const storageOgPath = `og/${product.id}.jpg`;
    const cachedOgPublicUrl = `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/products/${storageOgPath}`;
    try {
      const cachedResp = await fetch(cachedOgPublicUrl, { signal: AbortSignal.timeout(2500) });
      if (cachedResp.ok) {
        const buf = Buffer.from(await cachedResp.arrayBuffer());
        if (buf.byteLength > 100) {
          res.setHeader('Content-Type', 'image/jpeg');
          res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400');
          res.send(buf);
          return;
        }
      }
    } catch {
      // Cache miss; generate from product image below
    }

    const gallery = extractUniqueProductGallery(product);
    const sourceUrl = gallery[0] || '';
    const srcBuf = sourceUrl ? await fetchSafeProductSourceBuffer(sourceUrl) : null;

    if (srcBuf) {
      const sharpFn = await getSharp();
      if (sharpFn) {
        const ogJpgBuf = await sharpFn(srcBuf, { limitInputPixels: 25_000_000 })
          .rotate()
          .resize(1200, 630, {
            fit: 'contain',
            background: { r: 255, g: 255, b: 255, alpha: 1 },
          })
          .jpeg({ quality: 88, mozjpeg: true })
          .toBuffer();

        if (hasServiceRoleKey) {
          supabaseServer.storage
            .from('products')
            .upload(storageOgPath, ogJpgBuf, { contentType: 'image/jpeg', upsert: true })
            .catch(() => {});
        }

        res.setHeader('Content-Type', 'image/jpeg');
        res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400');
        res.send(ogJpgBuf);
        return;
      }

      // If sharp binary is unavailable in runtime, serve the fetched source image cleanly
      const mimeType = sourceUrl.toLowerCase().endsWith('.png')
        ? 'image/png'
        : sourceUrl.toLowerCase().endsWith('.webp')
        ? 'image/webp'
        : 'image/jpeg';
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400');
      res.send(srcBuf);
      return;
    }

    // Fallback cleanly to local public/og.png (or canonical /og.png)
    const fallbackOgPath = path.resolve(__dirname, 'public', 'og.png');
    if (fs.existsSync(fallbackOgPath)) {
      const fallbackBuf = fs.readFileSync(fallbackOgPath);
      const sharpFn = await getSharp();
      if (sharpFn) {
        const fallbackJpg = await sharpFn(fallbackBuf)
          .resize(1200, 630, { fit: 'cover' })
          .jpeg({ quality: 88 })
          .toBuffer();
        res.setHeader('Content-Type', 'image/jpeg');
        res.setHeader('Cache-Control', 'public, max-age=3600');
        res.send(fallbackJpg);
        return;
      }
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(fallbackBuf);
      return;
    }

    res.redirect(302, `${CANONICAL_HOST}/og.png`);
  } catch (err: any) {
    res.status(500).type('text/plain').send(err?.message || 'Image processing error');
  }
});

app.get('/api/media/product/:id/:idx.webp', async (req: Request, res: Response) => {
  try {
    const idx = parseInt(req.params.idx, 10);
    if (Number.isNaN(idx) || idx < 0 || idx > 30) {
      res.status(400).type('text/plain').send('Invalid gallery index');
      return;
    }

    const parsedW = parseInt(String(req.query.w || '900'), 10);
    const targetWidth = Number.isFinite(parsedW) ? Math.min(1200, Math.max(120, parsedW)) : 900;
    const cacheKey = `media:${req.params.id}:${idx}:${targetWidth}`;

    const cached = getCachedProcessedImage(cacheKey);
    if (cached) {
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400');
      res.send(cached.buf);
      return;
    }

    let pending = inflightImageProcessing.get(cacheKey);
    if (!pending) {
      pending = (async () => {
        const product = await findPublicProductForMedia(req.params.id);
        if (!product) return null;

        const gallery = extractUniqueProductGallery(product);
        const targetUrl = gallery[idx] || gallery[0] || '';
        if (!targetUrl) return null;

        const srcBuf = await fetchSafeProductSourceBuffer(targetUrl, targetWidth > 450);
        if (!srcBuf) return null;

        const sharpFn = await getSharp();
        if (sharpFn) {
          const webpBuf = await sharpFn(srcBuf, { limitInputPixels: 25_000_000 })
            .rotate()
            .resize({ width: targetWidth, height: targetWidth, fit: 'inside', withoutEnlargement: true })
            .webp({ quality: 82, effort: 2 })
            .toBuffer();
          setCachedProcessedImage(cacheKey, webpBuf, 'image/webp');
          return { buf: webpBuf, contentType: 'image/webp', expiresAt: Date.now() + IMAGE_CACHE_TTL_MS };
        }

        const mimeType = targetUrl.toLowerCase().endsWith('.png')
          ? 'image/png'
          : targetUrl.toLowerCase().endsWith('.webp')
          ? 'image/webp'
          : 'image/jpeg';
        setCachedProcessedImage(cacheKey, srcBuf, mimeType);
        return { buf: srcBuf, contentType: mimeType, expiresAt: Date.now() + IMAGE_CACHE_TTL_MS };
      })().finally(() => {
        inflightImageProcessing.delete(cacheKey);
      });
      inflightImageProcessing.set(cacheKey, pending);
    }

    const result = await pending;
    if (!result) {
      res.status(404).type('text/plain').send('Product image not found');
      return;
    }

    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400');
    res.send(result.buf);
  } catch (err: any) {
    res.status(500).type('text/plain').send(err?.message || 'Image processing error');
  }
});

// Shared resizing/caching media proxy for category & product images (Cloudflare Worker handles prod edge cache)
async function handleExpressMediaQueryProxy(req: Request, res: Response, rawOverrideUrl?: string) {
  try {
    const rawUrl = (rawOverrideUrl ?? String(req.query.url || '')).trim();
    if (!rawUrl || !isSafeExternalImageUrl(rawUrl)) {
      res.status(400).type('text/plain').send('Invalid or disallowed image URL');
      return;
    }

    const parsedW = parseInt(String(req.query.w || '0'), 10);
    const width = Number.isFinite(parsedW) && parsedW > 0 ? Math.min(1600, Math.max(48, parsedW)) : 0;
    const parsedQ = parseInt(String(req.query.q || '82'), 10);
    const quality = Number.isFinite(parsedQ) ? Math.min(95, Math.max(40, parsedQ)) : 82;
    const cacheKey = `proxy:${width}:${quality}:${rawUrl}`;

    const cached = getCachedProcessedImage(cacheKey);
    if (cached) {
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Cache-Control', 'public, max-age=604800, s-maxage=2592000, stale-while-revalidate=86400');
      res.send(cached.buf);
      return;
    }

    let pending = inflightImageProcessing.get(cacheKey);
    if (!pending) {
      pending = (async () => {
        const srcBuf = await fetchSafeProductSourceBuffer(rawUrl, width === 0 || width > 500);
        if (!srcBuf) return null;

        if (width > 0) {
          const sharpFn = await getSharp();
          if (sharpFn) {
            const optimizedBuf = await sharpFn(srcBuf, { limitInputPixels: 25_000_000 })
              .rotate()
              .resize({ width, height: width, fit: 'inside', withoutEnlargement: true })
              .webp({ quality, effort: 2 })
              .toBuffer();
            setCachedProcessedImage(cacheKey, optimizedBuf, 'image/webp');
            return { buf: optimizedBuf, contentType: 'image/webp', expiresAt: Date.now() + IMAGE_CACHE_TTL_MS };
          }
        }

        const lowerUrl = rawUrl.toLowerCase();
        const mimeType = lowerUrl.endsWith('.png')
          ? 'image/png'
          : lowerUrl.endsWith('.webp')
          ? 'image/webp'
          : lowerUrl.endsWith('.svg')
          ? 'image/svg+xml'
          : 'image/jpeg';
        setCachedProcessedImage(cacheKey, srcBuf, mimeType);
        return { buf: srcBuf, contentType: mimeType, expiresAt: Date.now() + IMAGE_CACHE_TTL_MS };
      })().finally(() => {
        inflightImageProcessing.delete(cacheKey);
      });
      inflightImageProcessing.set(cacheKey, pending);
    }

    const result = await pending;
    if (!result) {
      res.status(404).type('text/plain').send('Unable to retrieve source image');
      return;
    }

    res.setHeader('Content-Type', result.contentType);
    if (result.contentType.includes('svg')) {
      res.setHeader('Content-Security-Policy', 'sandbox');
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=604800, s-maxage=2592000, stale-while-revalidate=86400');
    res.send(result.buf);
  } catch (err: any) {
    res.status(500).type('text/plain').send(err?.message || 'Image proxy error');
  }
}

app.get('/api/media/banner', (req: Request, res: Response) => handleExpressMediaQueryProxy(req, res));

app.get('/api/media/banner/:bucket/*', (req: Request, res: Response) => {
  const bucket = String(req.params.bucket || '').trim();
  const rest = String((req.params as any)[0] || '').trim();
  if (!ALLOWED_PUBLIC_MEDIA_BUCKETS.has(bucket) || !rest || rest.includes('..') || rest.includes('\\')) {
    res.status(400).type('text/plain').send('Invalid banner media path');
    return;
  }
  const sourceUrl = `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/${bucket}/${rest}`;
  return handleExpressMediaQueryProxy(req, res, sourceUrl);
});

app.get('/api/media/category', (req: Request, res: Response) => handleExpressMediaQueryProxy(req, res));

app.get('/api/media/category/:bucket/*', (req: Request, res: Response) => {
  const bucket = String(req.params.bucket || '').trim();
  const rest = String((req.params as any)[0] || '').trim();
  if (!ALLOWED_PUBLIC_MEDIA_BUCKETS.has(bucket) || !rest || rest.includes('..') || rest.includes('\\')) {
    res.status(400).type('text/plain').send('Invalid category media path');
    return;
  }
  const sourceUrl = `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/${bucket}/${rest}`;
  return handleExpressMediaQueryProxy(req, res, sourceUrl);
});

app.get('/api/media/video/:bucket/*', async (req: Request, res: Response) => {
  try {
    const bucket = String(req.params.bucket || '').trim();
    const rest = String((req.params as any)[0] || '').trim();
    if (!ALLOWED_PUBLIC_MEDIA_BUCKETS.has(bucket) || !rest || rest.includes('..') || rest.includes('\\')) {
      res.status(400).type('text/plain').send('Invalid video media path');
      return;
    }
    const sourceUrl = `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/${bucket}/${rest}`;
    const headers: Record<string, string> = { 'User-Agent': 'BexoBD-MediaGateway/1.0' };
    if (typeof req.headers.range === 'string') headers.Range = req.headers.range;
    const upstream = await fetch(sourceUrl, { headers, signal: AbortSignal.timeout(8000) });
    if (!upstream.ok && upstream.status !== 206) {
      res.status(upstream.status).type('text/plain').send('Video not found');
      return;
    }
    const contentType = upstream.headers.get('content-type') || 'video/mp4';
    res.status(upstream.status);
    res.setHeader('Content-Type', contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=604800, s-maxage=2592000, stale-while-revalidate=86400');
    const acceptRanges = upstream.headers.get('accept-ranges');
    if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);
    const contentRange = upstream.headers.get('content-range');
    if (contentRange) res.setHeader('Content-Range', contentRange);
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.send(buf);
  } catch (err: any) {
    res.status(502).type('text/plain').send(err?.message || 'Video proxy error');
  }
});

app.get('/api/media/product/sb/:bucket/*', (req: Request, res: Response) => {
  const bucket = String(req.params.bucket || '').trim();
  const rest = String((req.params as any)[0] || '').trim();
  if (!ALLOWED_PUBLIC_MEDIA_BUCKETS.has(bucket) || !rest || rest.includes('..')) {
    res.status(400).type('text/plain').send('Invalid product media path');
    return;
  }
  const sourceUrl = `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/${bucket}/${rest}`;
  return handleExpressMediaQueryProxy(req, res, sourceUrl);
});

app.get('/api/media/product', (req: Request, res: Response) => handleExpressMediaQueryProxy(req, res));

app.get('/api/image-proxy', (req: Request, res: Response) => handleExpressMediaQueryProxy(req, res));

// Admin endpoint to immediately invalidate in-memory server catalog cache on Force Sync
app.post('/api/admin/invalidate-catalog-cache', requireAdminOrSubAdminAuth, requirePermission('manage_products'), (_req: Request, res: Response) => {
  categoryCache = null;
  res.json({ success: true, clearedAt: new Date().toISOString() });
});

// Admin endpoint to migrate legacy shopbasebd.com product images into own Supabase Storage
app.post('/api/admin/migrate-product-images', requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const batchLimit = Math.min(50, Math.max(1, parseInt(String(req.body?.limit || '20'), 10) || 20));
    const adminToken = (req as any).adminToken;
    const dbClient = hasServiceRoleKey
      ? supabaseServer
      : getAdminSupabaseClient(adminToken);

    const { data: rows, error } = await dbClient
      .from('products')
      .select('id, name, image_url, gallery')
      .eq('is_active', true)
      .not('image_url', 'ilike', '%supabase.co/storage/v1/object/public/%')
      .order('updated_at', { ascending: false })
      .limit(batchLimit);

    if (error) {
      res.status(500).json({ success: false, error: error.message });
      return;
    }

    let migrated = 0;
    let failed = 0;
    for (const row of rows || []) {
      const uniqueRaw = extractUniqueProductGallery(row);
      const uploadedGallery: string[] = [];
      let ogUploaded = false;

      for (let i = 0; i < uniqueRaw.length; i++) {
        const srcUrl = uniqueRaw[i];
        if (isOwnSupabaseStorageUrl(srcUrl)) {
          uploadedGallery.push(srcUrl);
          continue;
        }
        const buf = await fetchSafeProductSourceBuffer(srcUrl);
        if (!buf) {
          uploadedGallery.push(srcUrl);
          continue;
        }
        try {
          const sharpFn = await getSharp();
          if (!sharpFn) {
            uploadedGallery.push(srcUrl);
            continue;
          }
          const webpBuf = await sharpFn(buf, { limitInputPixels: 25_000_000 })
            .rotate()
            .resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true })
            .webp({ quality: 86 })
            .toBuffer();

          const storagePath = `catalog/${row.id}/${i}.webp`;
          const { error: upErr } = await dbClient.storage
            .from('products')
            .upload(storagePath, webpBuf, { contentType: 'image/webp', upsert: true });

          if (!upErr) {
            const { data: pubData } = dbClient.storage.from('products').getPublicUrl(storagePath);
            uploadedGallery.push(pubData.publicUrl);
          } else {
            uploadedGallery.push(srcUrl);
          }

          if (!ogUploaded) {
            const ogBuf = await sharpFn(buf, { limitInputPixels: 25_000_000 })
              .rotate()
              .resize(1200, 630, {
                fit: 'contain',
                background: { r: 255, g: 255, b: 255, alpha: 1 },
              })
              .jpeg({ quality: 88, mozjpeg: true })
              .toBuffer();
            await dbClient.storage
              .from('products')
              .upload(`og/${row.id}.jpg`, ogBuf, { contentType: 'image/jpeg', upsert: true });
            ogUploaded = true;
          }
        } catch {
          uploadedGallery.push(srcUrl);
        }
      }

      const nextPrimary = uploadedGallery[0] || row.image_url;
      if (nextPrimary && isOwnSupabaseStorageUrl(nextPrimary)) {
        const { error: updErr } = await dbClient
          .from('products')
          .update({
            image_url: nextPrimary,
            gallery: uploadedGallery,
            updated_at: new Date().toISOString(),
          })
          .eq('id', row.id);
        if (!updErr) {
          migrated++;
          await syncProductVisualHash({
            productId: String(row.id),
            imageUrl: nextPrimary,
            searchText: String(row.name || '').toLowerCase(),
            dbClient,
          });
        } else {
          failed++;
        }
      } else {
        failed++;
      }
    }

    res.json({
      success: true,
      processed: (rows || []).length,
      migrated,
      failed,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Migration failed' });
  }
});

// Admin endpoint to compute & store visual hash ONCE when product images are saved
app.post('/api/admin/products/sync-visual-hash', requireAdminOrSubAdminAuth, requirePermission('manage_products'), async (req: Request, res: Response) => {
  try {
    const actorToken = (req as any).actorToken || (req as any).adminToken;
    const dbClient = hasServiceRoleKey
      ? supabaseServer
      : getAdminSupabaseClient(actorToken);

    const rawItems = Array.isArray(req.body?.items)
      ? req.body.items.slice(0, 50)
      : req.body?.productId && req.body?.imageUrl
      ? [req.body]
      : [];

    if (rawItems.length === 0) {
      res.status(400).json({ success: false, error: 'Missing productId/imageUrl payload' });
      return;
    }

    let synced = 0;
    for (const item of rawItems) {
      const productId = String(item?.productId || '').trim();
      const imageUrl = String(item?.imageUrl || '').trim();
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(productId)) {
        continue;
      }
      if (!/^https?:\/\//i.test(imageUrl)) {
        continue;
      }
      const searchText = [item?.name, item?.categoryName, item?.code]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      const ok = await syncProductVisualHash({
        productId,
        imageUrl,
        searchText,
        dbClient,
      });
      if (ok) synced++;
    }

    res.json({ success: true, synced });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Visual hash sync failed' });
  }
});

// -----------------------------------------------------------------------------
// COURSE APPROVAL TRANSACTIONAL EMAIL ENDPOINT (/api/admin/send-course-approval-email)
// Sends automatic approval confirmation email via configured Resend API or SMTP
// -----------------------------------------------------------------------------
const COURSE_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function escapeEmailHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function extractCourseShopAndEmail(rawValue?: string | null): { shopName: string; email: string } {
  const raw = String(rawValue || '').trim();
  if (!raw) return { shopName: '', email: '' };

  if (raw.includes('|')) {
    const parts = raw.split('|').map(p => p.trim()).filter(Boolean);
    const emailIdx = parts.findIndex(p => COURSE_EMAIL_REGEX.test(p));
    if (emailIdx !== -1) {
      const email = parts[emailIdx];
      const shopName = parts.filter((_, idx) => idx !== emailIdx).join(' | ').trim();
      return { shopName, email };
    }
    return { shopName: raw, email: '' };
  }

  if (COURSE_EMAIL_REGEX.test(raw)) {
    return { shopName: '', email: raw };
  }

  return { shopName: raw, email: '' };
}

function buildCourseApprovalEmailContent(params: {
  applicantName: string;
  shopName: string;
  paymentMethod: string;
  amount: number;
  dashboardCourseUrl: string;
}) {
  const cleanName = params.applicantName.trim() || 'প্রিয় উদ্যোক্তা';
  const cleanShop = params.shopName.trim();
  const isFree = params.paymentMethod === 'COURSE_FREE' || params.amount <= 0;
  const methodLabel = isFree
    ? 'ফ্রী কোর্স (Free)'
    : `${params.paymentMethod.replace(/^COURSE_/, '')} (৳ ${params.amount})`;

  const subject = 'অভিনন্দন! আপনার BexoBD ড্রপশিপিং কোর্স আবেদন অনুমোদিত হয়েছে';

  const text = [
    `আসসালামু আলাইকুম ${cleanName},`,
    '',
    'অভিনন্দন! BexoBD ড্রপশিপিং ও রিসেলিং কোর্সে আপনার আবেদন অ্যাডমিন কর্তৃক অনুমোদিত হয়েছে।',
    cleanShop ? `শপ / পেজের নাম: ${cleanShop}` : '',
    `কোর্স ক্যাটাগরি: ${methodLabel}`,
    '',
    `আপনার ড্যাশবোর্ড ভিজিট করুন: ${params.dashboardCourseUrl}`,
    '',
    'শুভকামনা রইল আপনার অনলাইন বিজনেসের জন্য।',
    '— টিম BexoBD',
  ]
    .filter(Boolean)
    .join('\n');

  const safeName = escapeEmailHtml(cleanName);
  const safeShop = escapeEmailHtml(cleanShop);
  const safeMethod = escapeEmailHtml(methodLabel);
  const safeUrl = escapeEmailHtml(params.dashboardCourseUrl);

  const html = `
<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
</head>
<body style="margin:0;padding:0;background-color:#f8fafc;font-family:'Segoe UI',Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 8px 24px rgba(15,23,42,0.06);">
          <tr>
            <td style="background:linear-gradient(135deg,#e51b23 0%,#f36b16 100%);padding:28px 32px;text-align:center;color:#ffffff;">
              <div style="font-size:13px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;opacity:0.9;">BexoBD Dropshipping Academy</div>
              <h1 style="margin:8px 0 0;font-size:22px;line-height:1.35;font-weight:800;">আপনার কোর্স আবেদন অনুমোদিত হয়েছে!</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:30px 32px;">
              <p style="margin:0 0 14px;font-size:15px;line-height:1.7;color:#1e293b;">
                আসসালামু আলাইকুম <strong>${safeName}</strong>,
              </p>
              <p style="margin:0 0 20px;font-size:14px;line-height:1.75;color:#334155;">
                অভিনন্দন! <strong>BexoBD ড্রপশিপিং ও রিসেলিং কোর্স</strong>-এর জন্য আপনার আবেদনটি যাচাই করে অ্যাডমিন কর্তৃক সফলভাবে <strong>অনুমোদন (Approved)</strong> করা হয়েছে।
              </p>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:16px 18px;margin-bottom:24px;">
                <tr>
                  <td style="padding:6px 0;font-size:13px;color:#64748b;">আবেদনকারী:</td>
                  <td align="right" style="padding:6px 0;font-size:13px;font-weight:700;color:#0f172a;">${safeName}</td>
                </tr>
                ${safeShop ? `
                <tr>
                  <td style="padding:6px 0;font-size:13px;color:#64748b;border-top:1px solid #e2e8f0;">শপ / পেজ:</td>
                  <td align="right" style="padding:6px 0;font-size:13px;font-weight:700;color:#0f172a;border-top:1px solid #e2e8f0;">${safeShop}</td>
                </tr>` : ''}
                <tr>
                  <td style="padding:6px 0;font-size:13px;color:#64748b;border-top:1px solid #e2e8f0;">কোর্স ধরন:</td>
                  <td align="right" style="padding:6px 0;font-size:13px;font-weight:700;color:#059669;border-top:1px solid #e2e8f0;">${safeMethod}</td>
                </tr>
                <tr>
                  <td style="padding:6px 0;font-size:13px;color:#64748b;border-top:1px solid #e2e8f0;">স্ট্যাটাস:</td>
                  <td align="right" style="padding:6px 0;font-size:13px;font-weight:800;color:#059669;border-top:1px solid #e2e8f0;">অনুমোদিত (Approved)</td>
                </tr>
              </table>

              <div style="text-align:center;margin:24px 0;">
                <a href="${safeUrl}" style="display:inline-block;padding:13px 28px;background:linear-gradient(135deg,#e51b23 0%,#f36b16 100%);color:#ffffff;text-decoration:none;font-size:14px;font-weight:700;border-radius:12px;">
                  ড্যাশবোর্ড ও গাইডলাইন দেখুন
                </a>
              </div>

              <p style="margin:20px 0 0;font-size:13px;line-height:1.7;color:#475569;">
                শীঘ্রই আমাদের টিম আপনার হোয়াটসঅ্যাপ নাম্বারে যোগাযোগ করে পরবর্তী দিকনির্দেশনা প্রদান করবে। কোনো প্রয়োজনে ড্যাশবোর্ডের সাপোর্ট সেন্টার থেকে যোগাযোগ করতে পারেন।
              </p>
            </td>
          </tr>
          <tr>
            <td style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:16px 32px;text-align:center;font-size:12px;color:#64748b;">
              শুভকামনা রইল আপনার ব্যবসার জন্য • BexoBD টিম
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`.trim();

  return { subject, text, html };
}

function sanitizeHeaderText(value: string, maxLen = 160): string {
  return String(value || '')
    .replace(/[\r\n\0<>"]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function buildFormattedFromHeader(displayName?: string, email?: string): string {
  const cleanEmail = String(email || '').replace(/[\r\n\0\s]/g, '').trim();
  if (!COURSE_EMAIL_REGEX.test(cleanEmail)) return '';
  const cleanName = sanitizeHeaderText(displayName || 'BexoBD Dropshipping', 80) || 'BexoBD Dropshipping';
  return `${cleanName} <${cleanEmail}>`;
}

function extractHeaderEmailAddress(headerOrEmail?: string): string {
  const raw = String(headerOrEmail || '').trim();
  if (!raw) return '';
  const match = raw.match(/<([^<>]+)>/);
  return (match ? match[1] : raw).replace(/[\r\n\0\s]/g, '').trim().toLowerCase();
}

function isBexoDomainEmail(email?: string): boolean {
  const clean = extractHeaderEmailAddress(email);
  return clean.endsWith('@bexobd.online') || clean.endsWith('.bexobd.online');
}

function isNoReplyEmailAddress(email?: string): boolean {
  const clean = extractHeaderEmailAddress(email);
  return (
    clean === 'noreply@bexobd.online' ||
    clean === 'no-reply@bexobd.online' ||
    ((clean.startsWith('noreply@') || clean.startsWith('no-reply@')) && isBexoDomainEmail(clean))
  );
}

function sanitizeEnvFromHeader(rawEnvFrom?: string): string {
  const trimmed = String(rawEnvFrom || '').replace(/[\r\n\0]/g, '').trim();
  if (!trimmed) return 'BexoBD Support <support@bexobd.online>';
  if (isNoReplyEmailAddress(trimmed)) {
    const displayMatch = trimmed.match(/^([^<]+)</);
    const displayName =
      sanitizeHeaderText(displayMatch ? displayMatch[1] : 'BexoBD Support', 80) || 'BexoBD Support';
    return `${displayName} <support@bexobd.online>`;
  }
  return trimmed;
}

function formatBexoEmailBodyHtml(rawBody: string): string {
  const normalized = String(rawBody || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return '<p style="margin:0 0 14px;font-size:15px;line-height:1.75;color:#1e293b;">&nbsp;</p>';
  }

  const paragraphs = normalized.split(/\n{2,}/);
  return paragraphs
    .map((para) => {
      const escaped = escapeEmailHtml(para.trim());
      const withLinks = escaped.replace(
        /(https?:\/\/[^\s<>"'()]+)/gi,
        (url) =>
          `<a href="${url}" target="_blank" rel="noopener noreferrer" style="color:#0B4EA2;font-weight:600;text-decoration:underline;">${url}</a>`
      );
      const withBreaks = withLinks.replace(/\n/g, '<br />');
      return `<p style="margin:0 0 16px;font-size:15px;line-height:1.75;color:#1e293b;">${withBreaks}</p>`;
    })
    .join('\n');
}

function buildOfficialBexoEmailHtml(params: {
  subject: string;
  body: string;
  senderName?: string;
  senderEmail?: string;
}): string {
  const safeSubject = escapeEmailHtml(params.subject.trim() || 'BexoBD Notification');
  const safeSenderLabel = escapeEmailHtml(
    buildFormattedFromHeader(params.senderName || 'BexoBD Support', params.senderEmail || 'support@bexobd.online') ||
      'BexoBD Support <support@bexobd.online>'
  );
  const bodyHtml = formatBexoEmailBodyHtml(params.body);

  return `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeSubject}</title>
</head>
<body style="margin:0;padding:0;background-color:#f8fafc;font-family:'Segoe UI','Noto Sans Bengali',Arial,sans-serif;color:#0f172a;-webkit-font-smoothing:antialiased;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f8fafc;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background-color:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 6px 24px rgba(15,23,42,0.05);">
          <!-- Official BexoBD Header (White background, Red Bexo + Blue Bd logo, Subtitle) -->
          <tr>
            <td style="background-color:#ffffff;padding:28px 32px 22px;text-align:center;border-bottom:1px solid #e2e8f0;">
              <div style="font-family:'Arial Black',Arial,sans-serif;font-size:38px;font-weight:900;font-style:italic;letter-spacing:-1.2px;line-height:1.05;margin:0;">
                <span style="color:#E5232D;">Bexo</span><span style="color:#0B4EA2;">Bd</span>
              </div>
              <table role="presentation" align="center" cellspacing="0" cellpadding="0" style="margin:10px auto 0;">
                <tr>
                  <td style="vertical-align:middle;padding-right:8px;">
                    <div style="width:18px;height:3px;background-color:#E5232D;border-radius:2px;"></div>
                  </td>
                  <td style="vertical-align:middle;font-size:10px;font-weight:800;letter-spacing:1.3px;color:#123F80;text-transform:uppercase;white-space:nowrap;">
                    DROPSHIPPING &amp; RESELLING PLATFORM
                  </td>
                  <td style="vertical-align:middle;padding-left:8px;">
                    <div style="width:18px;height:3px;background-color:#0B4EA2;border-radius:2px;"></div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Email Subject Strip -->
          <tr>
            <td style="background-color:#ffffff;padding:26px 32px 6px;">
              <h1 style="margin:0;font-size:20px;line-height:1.4;font-weight:700;color:#0f172a;">
                ${safeSubject}
              </h1>
            </td>
          </tr>

          <!-- Email Body -->
          <tr>
            <td style="background-color:#ffffff;padding:16px 32px 28px;">
              ${bodyHtml}
            </td>
          </tr>

          <!-- Official BexoBD Footer -->
          <tr>
            <td style="background-color:#f8fafc;border-top:1px solid #e2e8f0;padding:18px 32px;text-align:center;">
              <p style="margin:0 0 6px;font-size:12px;font-weight:700;color:#334155;">
                BexoBD Dropshipping &amp; Reselling Platform
              </p>
              <p style="margin:0 0 6px;font-size:11px;color:#64748b;">
                ওয়েবসাইট: <a href="https://www.bexobd.online" style="color:#0B4EA2;text-decoration:none;font-weight:600;">www.bexobd.online</a>
              </p>
              <p style="margin:0;font-size:11px;color:#94a3b8;">
                Sent via ${safeSenderLabel}
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function normalizeSmtpPassword(host: string, rawPass: string): string {
  const trimmed = String(rawPass || '').replace(/[\r\n\0]/g, '').trim();
  if (!trimmed) return '';
  const cleanHost = String(host || '').trim().toLowerCase();
  if (cleanHost === 'smtp.gmail.com' || cleanHost === 'smtp.googlemail.com') {
    const compact = trimmed.replace(/\s+/g, '');
    if (/^[a-z0-9]{16}$/i.test(compact)) {
      return compact;
    }
  }
  return trimmed;
}

function formatSmtpErrorMessage(err: any, host: string, username: string): string {
  const raw = String(err?.response || err?.message || 'SMTP send failed').trim();
  const lower = raw.toLowerCase();

  if (
    lower.includes('535') ||
    lower.includes('5.7.8') ||
    lower.includes('badcredentials') ||
    lower.includes('invalid login') ||
    lower.includes('username and password not accepted')
  ) {
    return `${raw} — সমাধান: "${username || 'SMTP_USER'}" অ্যাকাউন্টের জন্য Google Account > Security > 2-Step Verification > App Passwords থেকে নতুন ১৬-অক্ষরের App Password তৈরি করে Vercel Environment Variables (SMTP_PASS)-এ সেট করুন (সাধারণ Gmail পাসওয়ার্ড কাজ করবে না)।`;
  }

  if (lower.includes('wrong version number') || lower.includes('ssl3_get_record')) {
    return `${raw} — সমাধান: Port 587 ব্যবহার করলে SMTP_SECURE=false এবং Port 465 ব্যবহার করলে SMTP_SECURE=true সেট করুন।`;
  }

  if (lower.includes('econnrefused') || lower.includes('etimedout') || lower.includes('enotfound')) {
    return `${raw} — সমাধান: Vercel Environment Variables-এ SMTP_HOST (${host}) এবং SMTP_PORT সঠিক আছে কিনা যাচাই করুন।`;
  }

  return raw;
}

function resolveEffectiveEmailConfig(): {
  hasResend: boolean;
  hasEnvSmtp: boolean;
  envDefaultFrom: string;
  envSmtpUser: string | null;
} {
  const resendApiKey = (process.env.RESEND_API_KEY || '').trim();
  const envHost = (process.env.SMTP_HOST || '').trim();
  const envService = (process.env.SMTP_SERVICE || '').trim();
  const envUser = (process.env.SMTP_USER || '').trim();
  const envPass = normalizeSmtpPassword(envHost || 'smtp.gmail.com', process.env.SMTP_PASS || '');
  const envFromRaw = (process.env.EMAIL_FROM || process.env.SMTP_FROM || process.env.RESEND_FROM || '').trim();
  const hasResend = Boolean(resendApiKey);
  const hasEnvSmtp = Boolean(envUser && envPass && (envHost || envService));

  const safeEnvFrom = envFromRaw ? sanitizeEnvFromHeader(envFromRaw) : '';
  const fallbackUserFrom = envUser
    ? isNoReplyEmailAddress(envUser)
      ? 'BexoBD Support <support@bexobd.online>'
      : `BexoBD Support <${envUser}>`
    : 'BexoBD Support <support@bexobd.online>';

  return {
    hasResend,
    hasEnvSmtp,
    envDefaultFrom: safeEnvFrom || fallbackUserFrom,
    envSmtpUser: hasEnvSmtp ? envUser : null,
  };
}

async function sendTransactionalEmail(payload: {
  to: string;
  subject: string;
  text: string;
  html: string;
  from?: string;
  replyTo?: string;
  dbClient?: any;
}): Promise<{
  sent: boolean;
  provider?: 'resend' | 'smtp';
  messageId?: string;
  fromAddress?: string;
  reason?: 'NOT_CONFIGURED' | 'DELIVERY_FAILED';
  error?: string;
}> {
  const resendApiKey = (process.env.RESEND_API_KEY || '').trim();
  const smtpHost = (process.env.SMTP_HOST || '').trim();
  const smtpService = (process.env.SMTP_SERVICE || '').trim();
  const smtpUser = (process.env.SMTP_USER || '').trim();
  const smtpPass = normalizeSmtpPassword(smtpHost || 'smtp.gmail.com', process.env.SMTP_PASS || '');
  const rawDefaultFrom =
    (process.env.EMAIL_FROM || process.env.SMTP_FROM || process.env.RESEND_FROM || '').trim();
  const defaultFrom = rawDefaultFrom ? sanitizeEnvFromHeader(rawDefaultFrom) : '';
  const customFromRaw = (payload.from || '').replace(/[\r\n\0]/g, '').trim();
  const customFrom =
    customFromRaw && isNoReplyEmailAddress(customFromRaw)
      ? sanitizeEnvFromHeader(customFromRaw)
      : customFromRaw;
  const cleanReplyTo = (payload.replyTo || '').replace(/[\r\n\0\s]/g, '').trim();
  const validReplyTo =
    COURSE_EMAIL_REGEX.test(cleanReplyTo) && !isNoReplyEmailAddress(cleanReplyTo)
      ? cleanReplyTo
      : undefined;

  let resendFailureMessage = '';

  // 1. Resend API if configured in environment
  if (resendApiKey) {
    const fromAddress = customFrom || defaultFrom || 'BexoBD Support <support@bexobd.online>';
    try {
      const resendBody: Record<string, any> = {
        from: fromAddress,
        to: [payload.to],
        subject: payload.subject,
        html: payload.html,
        text: payload.text,
      };
      if (validReplyTo) {
        resendBody.reply_to = validReplyTo;
      }

      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(resendBody),
        signal: AbortSignal.timeout(12000),
      });

      const respBody = await resp.json().catch(() => ({} as any));
      if (resp.ok) {
        return { sent: true, provider: 'resend', messageId: respBody?.id, fromAddress };
      }
      resendFailureMessage = respBody?.message || respBody?.error || `Resend HTTP ${resp.status}`;
    } catch (err: any) {
      resendFailureMessage = err?.message || 'Resend API request failed';
    }
  }

  // 2. Environment SMTP_HOST / SMTP_USER / SMTP_PASS (configured via Vercel Environment Variables)
  if (smtpUser && smtpPass && (smtpHost || smtpService)) {
    try {
      const port = parseInt(String(process.env.SMTP_PORT || '587'), 10) || 587;
      const secureEnv = String(process.env.SMTP_SECURE || '').toLowerCase();
      const secure = secureEnv === 'true' || port === 465;

      const transportConfig: any = smtpService
        ? {
            service: smtpService,
            auth: { user: smtpUser, pass: smtpPass },
          }
        : {
            host: smtpHost,
            port,
            secure,
            auth: { user: smtpUser, pass: smtpPass },
          };

      const transporter = nodemailer.createTransport(transportConfig);
      const smtpDefaultFrom = isNoReplyEmailAddress(smtpUser)
        ? 'BexoBD Support <support@bexobd.online>'
        : `BexoBD Support <${smtpUser}>`;
      const fromAddress = customFrom || defaultFrom || smtpDefaultFrom;
      const info = await transporter.sendMail({
        from: fromAddress,
        to: payload.to,
        ...(validReplyTo ? { replyTo: validReplyTo } : {}),
        subject: payload.subject,
        text: payload.text,
        html: payload.html,
      });

      return { sent: true, provider: 'smtp', messageId: info?.messageId, fromAddress };
    } catch (err: any) {
      const formattedErr = formatSmtpErrorMessage(err, smtpHost || smtpService, smtpUser);
      return {
        sent: false,
        reason: 'DELIVERY_FAILED',
        error: resendFailureMessage
          ? `${resendFailureMessage}; SMTP: ${formattedErr}`
          : formattedErr,
      };
    }
  }

  if (resendFailureMessage) {
    return { sent: false, reason: 'DELIVERY_FAILED', error: resendFailureMessage };
  }

  return { sent: false, reason: 'NOT_CONFIGURED' };
}

app.post('/api/admin/send-course-approval-email', requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const requestId = String(req.body?.requestId || '').trim().slice(0, 120);
    if (!requestId) {
      res.status(400).json({ success: false, error: 'requestId আবশ্যক।' });
      return;
    }

    const adminToken = (req as any).adminToken;
    const dbClient = hasServiceRoleKey ? supabaseServer : getAdminSupabaseClient(adminToken);

    const { data: courseReq, error: reqErr } = await dbClient
      .from('premium_video_requests')
      .select('id, user_id, user_name, user_phone, user_email, payment_method, amount, status')
      .eq('id', requestId)
      .maybeSingle();

    if (reqErr) {
      res.status(500).json({ success: false, error: reqErr.message });
      return;
    }

    if (!courseReq) {
      res.status(404).json({ success: false, error: 'কোর্স আবেদনটি পাওয়া যায়নি।' });
      return;
    }

    if (!String(courseReq.payment_method || '').startsWith('COURSE')) {
      res.status(400).json({ success: false, error: 'এটি বৈধ কোর্স আবেদন নয়।' });
      return;
    }

    if (courseReq.status !== 'approved') {
      res.status(400).json({ success: false, error: 'শুধুমাত্র অনুমোদিত কোর্স আবেদনে ইমেইল পাঠানো যাবে।' });
      return;
    }

    const parsedMeta = extractCourseShopAndEmail(courseReq.user_email);
    let recipientEmail = parsedMeta.email;
    let resolvedShopName = parsedMeta.shopName;
    let resolvedApplicantName = String(courseReq.user_name || '').trim();

    if (courseReq.user_id) {
      const { data: prof } = await dbClient
        .from('profiles')
        .select('email, business_name, personal_name')
        .eq('id', courseReq.user_id)
        .maybeSingle();

      if (prof) {
        if (!recipientEmail && prof.email && COURSE_EMAIL_REGEX.test(String(prof.email).trim())) {
          recipientEmail = String(prof.email).trim();
        }
        if (!resolvedShopName && prof.business_name) {
          resolvedShopName = String(prof.business_name).trim();
        }
        if (!resolvedApplicantName && prof.personal_name) {
          resolvedApplicantName = String(prof.personal_name).trim();
        }
      }

      if (!recipientEmail && hasServiceRoleKey) {
        try {
          const { data: authData } = await supabaseServer.auth.admin.getUserById(courseReq.user_id);
          const authEmail = String(authData?.user?.email || '').trim();
          if (authEmail && COURSE_EMAIL_REGEX.test(authEmail)) {
            recipientEmail = authEmail;
          }
        } catch {
          // Ignore auth lookup errors and evaluate recipientEmail below
        }
      }
    }

    if (!recipientEmail || !COURSE_EMAIL_REGEX.test(recipientEmail)) {
      res.json({
        success: true,
        emailSent: false,
        skippedReason: 'NO_RECIPIENT_EMAIL',
        message: 'কোর্স অনুমোদিত হয়েছে, তবে আবেদনকারীর কোনো বৈধ ইমেইল ঠিকানা পাওয়া যায়নি।',
      });
      return;
    }

    const origin = resolveRequestOrigin(req);
    const dashboardCourseUrl = `${origin}/dashboard/sales-guideline`;
    const emailContent = buildCourseApprovalEmailContent({
      applicantName: resolvedApplicantName,
      shopName: resolvedShopName,
      paymentMethod: String(courseReq.payment_method || 'COURSE_FREE'),
      amount: Number(courseReq.amount) || 0,
      dashboardCourseUrl,
    });

    const delivery = await sendTransactionalEmail({
      to: recipientEmail,
      subject: emailContent.subject,
      text: emailContent.text,
      html: emailContent.html,
      dbClient,
    });

    if (!delivery.sent) {
      if (delivery.reason === 'NOT_CONFIGURED') {
        res.json({
          success: true,
          emailSent: false,
          skippedReason: 'EMAIL_PROVIDER_NOT_CONFIGURED',
          recipientEmail,
          message: 'কোর্স অনুমোদিত হয়েছে, তবে অটো-ইমেইল পাঠাতে সার্ভারে SMTP অথবা RESEND_API_KEY কনফিগার করুন।',
        });
        return;
      }

      res.status(502).json({
        success: false,
        emailSent: false,
        recipientEmail,
        error: delivery.error || 'ইমেইল পাঠাতে সমস্যা হয়েছে।',
      });
      return;
    }

    res.json({
      success: true,
      emailSent: true,
      provider: delivery.provider,
      recipientEmail,
      messageId: delivery.messageId || null,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Approval email error' });
  }
});

// -----------------------------------------------------------------------------
// ADMIN EMAIL SENDER ENDPOINTS (/api/admin/email/*)
// Protected by requireAdminAuth. Uses Vercel environment variables (SMTP / Resend)
// and persistent sent email history in Supabase.
// -----------------------------------------------------------------------------
const ADMIN_EMAIL_HISTORY_KEY = 'admin_email_history_v1';
const MAX_STORED_EMAIL_HISTORY = 200;

app.get('/api/admin/email/status', requireAdminAuth, (_req: Request, res: Response) => {
  const effective = resolveEffectiveEmailConfig();

  res.json({
    success: true,
    configured: effective.hasResend || effective.hasEnvSmtp,
    provider: effective.hasResend
      ? 'resend'
      : effective.hasEnvSmtp
      ? 'smtp'
      : 'none',
    source: effective.hasResend
      ? 'env_resend'
      : effective.hasEnvSmtp
      ? 'env_smtp'
      : 'none',
    hasResend: effective.hasResend,
    hasSmtp: effective.hasEnvSmtp,
    envDefaultFrom: effective.envDefaultFrom,
    smtpUser: effective.envSmtpUser,
  });
});

app.post('/api/admin/email/preview', requireAdminAuth, (req: Request, res: Response) => {
  const subject = sanitizeHeaderText(String(req.body?.subject || ''), 240);
  const body = String(req.body?.body || '').slice(0, 15000);
  const senderName = sanitizeHeaderText(String(req.body?.senderName || 'BexoBD Support'), 80);
  const senderEmailRaw = String(req.body?.senderEmail || 'support@bexobd.online').trim();
  const senderEmail = COURSE_EMAIL_REGEX.test(senderEmailRaw) ? senderEmailRaw : 'support@bexobd.online';

  const html = buildOfficialBexoEmailHtml({
    subject: subject || '(No Subject)',
    body,
    senderName,
    senderEmail,
  });

  res.json({
    success: true,
    subject,
    fromFormatted: buildFormattedFromHeader(senderName, senderEmail),
    html,
  });
});

app.post('/api/admin/email/send', requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const adminUser = (req as any).adminUser;
    const adminToken = (req as any).adminToken;
    const dbClient = hasServiceRoleKey ? supabaseServer : getAdminSupabaseClient(adminToken);

    const recipientEmail = String(req.body?.recipientEmail || '')
      .replace(/[\r\n\0\s]/g, '')
      .trim();
    const recipientName = sanitizeHeaderText(String(req.body?.recipientName || ''), 120);
    const recipientUserId = String(req.body?.recipientUserId || '').trim().slice(0, 80) || undefined;

    const senderName = sanitizeHeaderText(String(req.body?.senderName || 'BexoBD Support'), 80) || 'BexoBD Support';
    const senderEmailRaw = String(req.body?.senderEmail || 'support@bexobd.online')
      .replace(/[\r\n\0\s]/g, '')
      .trim();
    const replyToRaw = String(req.body?.replyTo || '')
      .replace(/[\r\n\0\s]/g, '')
      .trim();
    const useEnvFromRelay = Boolean(req.body?.useEnvFromRelay);

    const subject = sanitizeHeaderText(String(req.body?.subject || ''), 240);
    const body = String(req.body?.body || '').slice(0, 15000).trim();
    const templateId = sanitizeHeaderText(String(req.body?.templateId || ''), 80) || undefined;
    const templateName = sanitizeHeaderText(String(req.body?.templateName || 'Custom Email'), 120) || 'Custom Email';

    if (!recipientEmail || !COURSE_EMAIL_REGEX.test(recipientEmail)) {
      res.status(400).json({ success: false, error: 'দয়া করে একটি সঠিক প্রাপক ইমেইল ঠিকানা লিখুন।' });
      return;
    }

    if (!COURSE_EMAIL_REGEX.test(senderEmailRaw)) {
      res.status(400).json({ success: false, error: 'প্রেরক ইমেইল ঠিকানাটি সঠিক নয়।' });
      return;
    }

    if (replyToRaw && !COURSE_EMAIL_REGEX.test(replyToRaw)) {
      res.status(400).json({ success: false, error: 'Reply-To ইমেইল ঠিকানাটি সঠিক নয়।' });
      return;
    }

    if (!subject) {
      res.status(400).json({ success: false, error: 'ইমেইলের Subject (বিষয়) লিখুন।' });
      return;
    }

    if (!body) {
      res.status(400).json({ success: false, error: 'ইমেইলের মূল বার্তা (Body) লিখুন।' });
      return;
    }

    const normalizedSenderEmail = isNoReplyEmailAddress(senderEmailRaw)
      ? 'support@bexobd.online'
      : senderEmailRaw;
    const isOwnBexoSender = isBexoDomainEmail(normalizedSenderEmail);
    const effectiveUseRelay = !isOwnBexoSender && useEnvFromRelay;

    const effectiveConfig = resolveEffectiveEmailConfig();
    const formattedSelectedFrom = buildFormattedFromHeader(senderName, normalizedSenderEmail);
    const envFallbackFrom = effectiveConfig.envDefaultFrom;

    const actualFromHeader = effectiveUseRelay ? envFallbackFrom : formattedSelectedFrom;
    const actualFromEmail = extractHeaderEmailAddress(actualFromHeader) || normalizedSenderEmail;
    const cleanReplyTo =
      replyToRaw && !isNoReplyEmailAddress(replyToRaw) ? replyToRaw : '';
    const effectiveReplyTo =
      cleanReplyTo && cleanReplyTo.toLowerCase() !== actualFromEmail.toLowerCase()
        ? cleanReplyTo
        : effectiveUseRelay && normalizedSenderEmail.toLowerCase() !== actualFromEmail.toLowerCase()
        ? normalizedSenderEmail
        : undefined;

    const html = buildOfficialBexoEmailHtml({
      subject,
      body,
      senderName,
      senderEmail: actualFromEmail,
    });

    const delivery = await sendTransactionalEmail({
      to: recipientEmail,
      subject,
      text: body,
      html,
      from: actualFromHeader,
      replyTo: effectiveReplyTo,
      dbClient,
    });

    const historyEntry = {
      id: `email_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      recipientUserId,
      recipientName: recipientName || recipientEmail,
      recipientEmail,
      senderName,
      senderEmail: extractHeaderEmailAddress(delivery.fromAddress) || actualFromEmail,
      replyTo: effectiveReplyTo || undefined,
      templateId,
      templateName,
      subject,
      body,
      status: delivery.sent ? ('sent' as const) : ('failed' as const),
      provider: delivery.provider || undefined,
      messageId: delivery.messageId || undefined,
      errorMessage: delivery.sent
        ? undefined
        : delivery.reason === 'NOT_CONFIGURED'
        ? 'সার্ভারে SMTP অথবা RESEND_API_KEY কনফিগার করা নেই।'
        : delivery.error || 'ইমেইল ডেলিভারি ব্যর্থ হয়েছে।',
      sentBy: String(adminUser?.email || 'admin'),
      sentAt: new Date().toISOString(),
    };

    try {
      const { error: historyErr } = await dbClient.from('admin_email_history').insert({
        id: historyEntry.id,
        recipient_user_id: historyEntry.recipientUserId || null,
        recipient_name: historyEntry.recipientName,
        recipient_email: historyEntry.recipientEmail,
        sender_name: historyEntry.senderName,
        sender_email: historyEntry.senderEmail,
        reply_to: historyEntry.replyTo || null,
        template_id: historyEntry.templateId || null,
        template_name: historyEntry.templateName || null,
        subject: historyEntry.subject,
        body: historyEntry.body,
        status: historyEntry.status,
        provider: historyEntry.provider || null,
        message_id: historyEntry.messageId || null,
        error_message: historyEntry.errorMessage || null,
        sent_by: historyEntry.sentBy,
        sent_at: historyEntry.sentAt,
      });
      if (historyErr) {
        console.warn('Non-blocking sent email history persistence note:', historyErr.message);
      }
    } catch (historyErr) {
      console.warn('Non-blocking sent email history persistence note:', historyErr);
    }

    if (!delivery.sent) {
      if (delivery.reason === 'NOT_CONFIGURED') {
        res.status(503).json({
          success: false,
          error:
            'সার্ভারে ইমেইল পাঠানোর সার্ভিস কনফিগার করা নেই। Vercel Environment Variables-এ SMTP অথবা RESEND_API_KEY সেট করে আবার চেষ্টা করুন।',
          record: historyEntry,
        });
        return;
      }

      res.status(502).json({
        success: false,
        error: `ইমেইল পাঠানো ব্যর্থ হয়েছে: ${delivery.error || 'অজানা ত্রুটি'}`,
        record: historyEntry,
      });
      return;
    }

    res.json({
      success: true,
      provider: delivery.provider,
      messageId: delivery.messageId || null,
      from: delivery.fromAddress || actualFromHeader,
      record: historyEntry,
    });
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: err?.message || 'ইমেইল পাঠাতে সার্ভার ত্রুটি হয়েছে।',
    });
  }
});

// 1. Health status
app.get(['/api/v1/health', '/api/health'], (_req: Request, res: Response) => {
  res.json({
    status: 'healthy',
    service: 'BexoBD Secure API Integration Gateway',
    version: '1.0.0',
    timestamp: new Date().toISOString()
  });
});

// 2. Auth verification
app.get(['/api/v1/auth/verify', '/api/auth/verify'], requireApiKey, (req: Request, res: Response) => {
  const key = (req as any).apiKeyRecord;
  res.json({
    success: true,
    message: 'Authentication successful. External store is authorized to access BexoBD catalog.',
    store: {
      id: key.id,
      store_name: key.store_name,
      store_url: key.store_url,
      rate_limit_per_min: key.rate_limit_per_min,
      requests_count: key.requests_count,
      is_active: key.is_active
    }
  });
});

// -----------------------------------------------------------------------------
// CATALOG DATA FORMATTING & ENRICHMENT HELPERS
// Ensures seamless compatibility with external dropshipping platforms (e.g. Bazar Bari AI)
// -----------------------------------------------------------------------------
interface CachedCategoryState {
  map: Record<string, any>;
  list: any[];
  sections: any[];
  expires: number;
}
let categoryCache: CachedCategoryState | null = null;

function toBengaliNum(num: number | string): string {
  const bnDigits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return String(num ?? 0).replace(/[0-9]/g, d => bnDigits[parseInt(d, 10)] || d);
}

async function getCategoryDictionary(): Promise<{ map: Record<string, any>; list: any[]; sections: any[] }> {
  const now = Date.now();
  if (categoryCache && categoryCache.expires > now) {
    return { map: categoryCache.map, list: categoryCache.list, sections: categoryCache.sections };
  }

  try {
    const [categoriesRes, subcategoriesRes, countsRes] = await Promise.all([
      supabase
        .from('categories')
        .select('id, name, slug, sort_order, is_active')
        .order('sort_order', { ascending: true }),
      Promise.resolve(
        supabase
          .from('subcategories')
          .select('id, sub_id, main_id, name, sub_name, main_name, name_bn, slug, image, is_main, is_active, sort_order')
          .order('sort_order', { ascending: true })
      ).catch(() => ({ data: null })),
      supabase.rpc('get_category_product_counts', { p_include_inactive: false })
    ]);

    const catRows = categoriesRes.data || [];
    const subcatRows = subcategoriesRes?.data || [];
    const countRows: Array<{ category_id: string | null; product_count: number | string }> =
      !countsRes.error && Array.isArray(countsRes.data) ? countsRes.data : [];

    const mainCatsMap = new Map<string, any>();
    const deactivatedKeys = new Set<string>();
    const subsMap = new Map<string, any>();
    const map: Record<string, any> = {};

    // Track explicit deactivations across both tables
    catRows.forEach((row: any) => {
      if (row.is_active === false && row.slug) {
        deactivatedKeys.add(row.slug);
      }
    });
    subcatRows.forEach((row: any) => {
      if (row.is_active === false) {
        if (row.sub_id) deactivatedKeys.add(row.sub_id);
        if (row.slug) deactivatedKeys.add(row.slug);
      }
    });

    const ensureMain = (mainId: string, title: string, categoryUuid?: string, sortOrder = 0) => {
      if (!mainId || deactivatedKeys.has(mainId)) return null;
      if (!mainCatsMap.has(mainId)) {
        mainCatsMap.set(mainId, {
          id: mainId,
          category_id: categoryUuid || mainId,
          name: title || mainId,
          nameBn: title || mainId,
          title: title || mainId,
          label: title || mainId,
          totalCount: 0,
          count: 0,
          product_count: 0,
          total_products: 0,
          products_count: 0,
          totalCountBn: '০',
          countBn: '০',
          subcategories: [],
          sort_order: sortOrder
        });
      } else {
        const existing = mainCatsMap.get(mainId);
        if (title && (existing.nameBn === mainId || !existing.nameBn)) {
          existing.name = title;
          existing.nameBn = title;
          existing.title = title;
          existing.label = title;
        }
        if (categoryUuid && !existing.category_id) {
          existing.category_id = categoryUuid;
        }
      }
      return mainCatsMap.get(mainId);
    };

    const registerSub = (subKey: string, subObj: any) => {
      if (!subKey || deactivatedKeys.has(subKey) || (subObj.slug && deactivatedKeys.has(subObj.slug))) {
        return;
      }
      if (!subsMap.has(subKey)) {
        subsMap.set(subKey, subObj);
      } else {
        const prev = subsMap.get(subKey);
        subsMap.set(subKey, {
          ...prev,
          ...subObj,
          image: subObj.image || prev.image || '',
          image_url: subObj.image_url || prev.image_url || '',
          thumbnail: subObj.thumbnail || prev.thumbnail || '',
          thumbnail_url: subObj.thumbnail_url || prev.thumbnail_url || '',
          icon: subObj.icon || prev.icon || '',
          category_id: subObj.category_id || prev.category_id,
        });
      }
    };

    // 1. Parse main & subcategories from public.subcategories
    subcatRows.forEach((row: any) => {
      if (row.is_active === false) return;
      if (row.is_main) {
        const mId = row.main_id || row.sub_id || row.slug;
        const mTitle = row.name_bn || row.main_name || row.name || mId;
        ensureMain(mId, mTitle, row.id, row.sort_order || 0);
      } else if (row.sub_id) {
        const mId = row.main_id || '';
        const sTitle = row.sub_name || row.name || row.sub_id;
        if (mId && !mainCatsMap.has(mId)) {
          ensureMain(mId, row.main_name || mId, undefined, row.sort_order || 0);
        }
        const catImg = rewriteServerCatalogMediaUrl(row.image || '', 'category');
        registerSub(row.sub_id, {
          id: row.sub_id,
          category_id: row.id,
          name: sTitle,
          title: sTitle,
          label: sTitle,
          nameBn: sTitle,
          slug: row.slug || row.sub_id,
          image: catImg,
          image_url: catImg,
          thumbnail: catImg,
          thumbnail_url: catImg,
          icon: catImg,
          count: 0,
          product_count: 0,
          products_count: 0,
          total_count: 0,
          totalCount: 0,
          total_products: 0,
          item_count: 0,
          countBn: '০',
          main_id: mId,
          sort_order: row.sort_order || 0,
          is_active: true
        });
      }
    });

    // 2. Merge from public.categories (canonical UUID source for products.category_id)
    const catUuidToSubId = new Map<string, string>();
    catRows.forEach((row: any) => {
      if (row.is_active === false) return;
      const rawSlug = String(row.slug || '');
      const sep = rawSlug.includes('---') ? '---' : (rawSlug.includes('--') ? '--' : null);
      if (!sep) {
        ensureMain(rawSlug, row.name || rawSlug, row.id, row.sort_order || 0);
      } else {
        const parts = rawSlug.split(sep);
        const mainId = parts[0];
        const subId = parts.slice(1).join(sep);
        if (mainId && !deactivatedKeys.has(mainId)) {
          ensureMain(mainId, mainId, undefined, row.sort_order || 0);
        }
        if (subId) {
          catUuidToSubId.set(row.id, subId);
          registerSub(subId, {
            id: subId,
            category_id: row.id,
            name: row.name || subId,
            title: row.name || subId,
            label: row.name || subId,
            nameBn: row.name || subId,
            slug: subId,
            image: '',
            image_url: '',
            thumbnail: '',
            thumbnail_url: '',
            icon: '',
            count: 0,
            product_count: 0,
            products_count: 0,
            total_count: 0,
            totalCount: 0,
            total_products: 0,
            item_count: 0,
            countBn: '০',
            main_id: mainId,
            sort_order: row.sort_order || 0,
            is_active: true
          });
        }
      }
    });

    const subsList = Array.from(subsMap.values());
    subsList.forEach(subObj => {
      map[subObj.id] = subObj;
      if (subObj.category_id) map[subObj.category_id] = subObj;
      if (subObj.slug) map[subObj.slug] = subObj;
      if (subObj.name) map[subObj.name.toLowerCase()] = subObj;
    });

    // 3. Aggregate live product counts directly from Postgres RPC (zero full-table scan)
    const subCountMap: Record<string, number> = {};
    for (const row of countRows) {
      if (!row?.category_id) continue;
      const matchedSubKey = catUuidToSubId.get(row.category_id) || (map[row.category_id]?.id ?? null);
      if (matchedSubKey) {
        subCountMap[matchedSubKey] = (subCountMap[matchedSubKey] || 0) + Number(row.product_count || 0);
      }
    }

    // 4. Populate subcategories with counts under their main category sections
    subsList.sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
    subsList.forEach(sub => {
      const count = subCountMap[sub.id] || 0;
      sub.count = count;
      sub.product_count = count;
      sub.products_count = count;
      sub.total_count = count;
      sub.totalCount = count;
      sub.total_products = count;
      sub.item_count = count;
      sub.countBn = toBengaliNum(count);

      if (sub.main_id && mainCatsMap.has(sub.main_id)) {
        const main = mainCatsMap.get(sub.main_id);
        sub.main_category_name = main.nameBn;
        main.subcategories.push(sub);
        main.totalCount += count;
        main.count += count;
        main.product_count += count;
        main.total_products += count;
        main.products_count += count;
      }
    });

    for (const main of mainCatsMap.values()) {
      main.totalCountBn = toBengaliNum(main.totalCount);
      main.countBn = toBengaliNum(main.totalCount);
    }

    const sections = Array.from(mainCatsMap.values());
    sections.sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));

    // 60 seconds cache TTL for responsive cross-device sync
    categoryCache = { map, list: subsList, sections, expires: now + 60000 };
    return { map, list: subsList, sections };
  } catch (err) {
    return { map: {}, list: [], sections: [] };
  }
}

function formatCatalogProduct(p: any, categoryMap: Record<string, any> = {}) {
  const cat = categoryMap[p.category_id] || {};
  const catName = p.category_name || cat.name || 'সাধারণ ক্যাটাগরি';
  const catSlug = cat.slug || '';

  const resellerPrice = Number(p.reseller_price) || 0;
  const regularPrice = Number(p.regular_price) || resellerPrice || 0;
  const calculatedProfit = Math.max(0, regularPrice - resellerPrice);
  const stockQty = typeof p.stock_quantity === 'number' ? p.stock_quantity : (parseInt(p.stock_quantity, 10) || 50);

  // Gallery array normalization
  let galleryArray: string[] = [];
  if (Array.isArray(p.gallery)) {
    galleryArray = p.gallery
      .map((u: any) => rewriteServerCatalogMediaUrl(u, 'product'))
      .filter(Boolean);
  } else if (typeof p.gallery === 'string') {
    try {
      const parsed = JSON.parse(p.gallery);
      if (Array.isArray(parsed)) {
        galleryArray = parsed
          .map((u: any) => rewriteServerCatalogMediaUrl(u, 'product'))
          .filter(Boolean);
      }
    } catch {
      const singleGallery = rewriteServerCatalogMediaUrl(p.gallery, 'product');
      galleryArray = singleGallery ? [singleGallery] : [];
    }
  }

  const sanitizedMain = rewriteServerCatalogMediaUrl(p.image_url, 'product');
  const primaryImage = sanitizedMain || galleryArray[0] || '';
  if (primaryImage && !galleryArray.includes(primaryImage)) {
    galleryArray.unshift(primaryImage);
  }
  const safeDescription = typeof p.description === 'string'
    ? p.description.replace(
        /https?:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/(?:object|render\/image)\/public\/([^/?#\s\]]+)\/([^\s\]?#]+)(?:\?[^\s\]]*)?/gi,
        (_m: string, bucket: string, objPath: string) =>
          rewriteServerCatalogMediaUrl(`${supabaseUrl}/storage/v1/object/public/${bucket}/${objPath}`, 'video')
      )
    : '';

  // Sizes normalization (array of available sizes)
  let sizesArray: string[] = [];
  if (Array.isArray(p.sizes)) {
    sizesArray = p.sizes.map(String).filter(Boolean);
  } else if (typeof p.sizes === 'string') {
    try {
      const parsed = JSON.parse(p.sizes);
      if (Array.isArray(parsed)) sizesArray = parsed.map(String).filter(Boolean);
      else if (parsed) sizesArray = [String(parsed)];
    } catch {
      sizesArray = p.sizes.split(',').map((s: string) => s.trim()).filter(Boolean);
    }
  }

  // Colors normalization (array of available colors)
  let colorsArray: string[] = [];
  if (Array.isArray(p.colors)) {
    colorsArray = p.colors.map(String);
  } else if (typeof p.colors === 'string') {
    try {
      const parsed = JSON.parse(p.colors);
      if (Array.isArray(parsed)) colorsArray = parsed.map(String);
      else if (parsed) colorsArray = [String(parsed)];
    } catch {
      colorsArray = p.colors.split(',').map((s: string) => s.trim());
    }
  }
  colorsArray = colorsArray
    .map((c: string) => c.trim())
    .filter((c: string) => Boolean(c) && c.toLowerCase() !== 'default');

  // Unit mapping (preserves exact unit from product, adds Bengali translation)
  const rawUnit = (p.unit || 'Piece').toString().trim();
  const unitMap: Record<string, string> = {
    piece: 'পিস',
    pc: 'পিস',
    pcs: 'পিস',
    dozen: 'ডজন',
    doz: 'ডজন',
    box: 'বক্স',
    boxes: 'বক্স',
    set: 'সেট',
    sets: 'সেট',
    pair: 'জোড়া',
    pairs: 'জোড়া',
    kg: 'কেজি',
    pack: 'প্যাকেট',
    packet: 'প্যাকেট',
    meter: 'মিটার'
  };
  const unitBn = unitMap[rawUnit.toLowerCase()] || rawUnit;

  // Base group title (allows client store to group variants together or import singly)
  const cleanGroupName = p.name ? p.name.replace(/\s*\([^\)]*\)\s*$/, '').trim() : '';
  const { cost_price: _omittedCostPrice, ...safeProductFields } = p;

  return {
    ...safeProductFields,
    // Discrete Single Product Classification
    item_type: 'single',
    type: 'single',
    is_single: true,
    is_variant: false,
    is_grouped: false,
    can_import_as_single: true,
    can_import_as_variant: true,
    group_name: cleanGroupName,
    variant_group_name: cleanGroupName,
    group_title: cleanGroupName,

    // ID Aliases
    id: p.id,
    product_id: p.id,
    bexo_product_id: p.id,
    supplier_product_id: p.id,

    // Authentic Product Code & SKU Aliases (Ensures correct product code instead of UUID)
    code: p.code || '',
    sku: p.code || '',
    product_code: p.code || '',
    product_sku: p.code || '',
    item_code: p.code || '',
    sku_code: p.code || '',
    model_code: p.code || '',
    model_number: p.code || '',
    model: p.code || '',
    bexo_code: p.code || '',
    bexo_sku: p.code ? `BEXO-${p.code}` : (p.code || ''),
    formatted_sku: p.code ? `BEXO-${p.code}` : (p.code || ''),
    supplier_sku: p.code || '',
    supplier_code: p.code || '',
    custom_sku: p.code || '',

    // Title / Name / Description / Details
    name: p.name,
    title: p.name,
    slug: p.slug,
    description: safeDescription,
    details: safeDescription,
    full_description: safeDescription,
    short_description: safeDescription ? safeDescription.slice(0, 160) : '',

    // Image Aliases (Guarantees image displays across all client integrations)
    image: primaryImage,
    image_url: primaryImage,
    thumbnail: primaryImage,
    thumb: primaryImage,
    thumbnail_url: primaryImage,
    primary_image: primaryImage,
    featured_image: primaryImage,
    featured_image_url: primaryImage,
    img: primaryImage,
    photo: primaryImage,
    picture: primaryImage,
    gallery: galleryArray,
    images: galleryArray,
    gallery_images: galleryArray,
    photos: galleryArray,

    // Supplier Wholesale Price (BexoBD Reseller Price)
    reseller_price: resellerPrice,
    wholesale_price: resellerPrice,
    wholesalePrice: resellerPrice,
    wholesale: resellerPrice,
    purchase_price: resellerPrice,
    buying_price: resellerPrice,
    supplier_price: resellerPrice,
    trade_price: resellerPrice,
    bexo_price: resellerPrice,
    price: resellerPrice,

    // Suggested Retail Price / Maximum Selling Price Suggestion (MRP)
    regular_price: regularPrice,
    retail_price: regularPrice,
    retailPrice: regularPrice,
    retail: regularPrice,
    suggested_retail_price: regularPrice,
    suggestedRetailPrice: regularPrice,
    suggested_price: regularPrice,
    suggestedPrice: regularPrice,
    max_retail_price: regularPrice,
    max_suggested_price: regularPrice,
    maximum_selling_price: regularPrice,
    supplier_regular_price: regularPrice,
    supplier_retail_price: regularPrice,
    mrp: regularPrice,
    sale_price: regularPrice,
    selling_price: regularPrice,
    market_price: regularPrice,

    // Profit Calculations
    profit: calculatedProfit,
    suggested_profit: calculatedProfit,
    expected_profit: calculatedProfit,
    possible_profit: calculatedProfit,
    profit_margin: regularPrice > 0 ? Math.round((calculatedProfit / regularPrice) * 100) : 0,

    // Stock & Inventory
    stock_quantity: stockQty,
    stock: stockQty,
    quantity: stockQty,
    inventory: stockQty,
    stock_count: stockQty,
    stock_status: p.stock_status || (stockQty > 0 ? 'in_stock' : 'out_of_stock'),
    in_stock: p.stock_status === 'in_stock' || stockQty > 0,

    // Category Resolution & Aliases
    category_id: p.category_id,
    categoryId: p.category_id,
    category_name: catName,
    categoryName: catName,
    category: catName,
    category_title: catName,
    category_slug: catSlug,
    category_image: cat.image || '',

    // Attributes & Specific Unit
    sizes: sizesArray,
    colors: colorsArray,
    unit: rawUnit,
    unit_bn: unitBn,
    unit_name: rawUnit,
    selling_unit: rawUnit,
    packaging_unit: rawUnit,
    rating: p.rating || 5,

    // Import Options & Metadata for External Store Admin
    import_options: {
      is_single: true,
      can_import_as_single: true,
      can_import_as_variant: true,
      allow_custom_price: true,
      allow_custom_description: true,
      code: p.code || '',
      sku: p.code || '',
      product_code: p.code || '',
      formatted_sku: p.code ? `BEXO-${p.code}` : '',
      wholesale_price: resellerPrice,
      suggested_retail_price: regularPrice,
      max_suggested_price: regularPrice,
      suggested_profit: calculatedProfit,
      unit: rawUnit,
      unit_bn: unitBn,
      sizes: sizesArray,
      colors: colorsArray
    },

    // Flags & Timestamps
    is_active: p.is_active ?? true,
    is_new: p.is_new ?? false,
    is_boosting: p.is_boosting ?? false,
    is_top_selling: p.is_top_selling ?? false,
    created_at: p.created_at,
    updated_at: p.updated_at
  };
}

// 3. Category Hierarchy & Grouped Sections (BexoBD User Panel Style)
app.get(['/api/v1/catalog/hierarchy', '/api/catalog/hierarchy', '/api/v1/hierarchy', '/api/hierarchy', '/api/v1/categories/hierarchy'], requireApiKey, async (_req: Request, res: Response) => {
  try {
    const { sections, list } = await getCategoryDictionary();
    res.json({
      success: true,
      count: list.length,
      sections_count: sections.length,
      sections,
      hierarchy: sections,
      categories: list,
      data: sections
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message || 'Internal server error' });
  }
});

// 4. Categories listing (all active BexoBD categories with full aliases & hierarchy)
app.get(['/api/v1/catalog/categories', '/api/catalog/categories', '/api/v1/categories', '/api/categories'], requireApiKey, async (_req: Request, res: Response) => {
  try {
    const { list, sections } = await getCategoryDictionary();

    res.json({
      success: true,
      count: list.length,
      categories: list,
      sections,
      hierarchy: sections,
      data: list
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message || 'Internal server error' });
  }
});

// 4. Products listing (with keyset cursor + legacy offset pagination, filters, and full field aliases)
app.get(['/api/v1/catalog/products', '/api/catalog/products', '/api/v1/products', '/api/products'], requireApiKey, async (req: Request, res: Response) => {
  try {
    const page = Math.max(1, parseInt((req.query.page || req.query.p) as string, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt((req.query.limit || req.query.per_page || req.query.pageSize) as string, 10) || 20));
    const offset = (page - 1) * limit;
    const rawCursor = typeof req.query.cursor === 'string' ? req.query.cursor.trim() : '';

    let decodedCursor: { so: number; ca: string; id: string } | null = null;
    if (rawCursor) {
      try {
        const parsed = JSON.parse(Buffer.from(rawCursor, 'base64url').toString('utf8'));
        if (parsed && parsed.id && parsed.ca !== undefined && Number.isFinite(Number(parsed.so))) {
          decodedCursor = { so: Number(parsed.so), ca: String(parsed.ca), id: String(parsed.id) };
        }
      } catch {
        decodedCursor = null;
      }
    }

    const rawCategory = (req.query.category_id || req.query.category || req.query.category_slug || req.query.cat) as string;
    const search = ((req.query.search || req.query.q || req.query.keyword) as string || '').trim().toLowerCase();
    const stockStatus = req.query.stock_status as string;

    const { map: categoryMap } = await getCategoryDictionary();

    // Start query for active products (never select private supplier cost_price)
    const apiProductSelect: string = hasServiceRoleKey
      ? 'id, name, slug, code, description, category_id, category_name, image_url, gallery, reseller_price, regular_price, unit, rating, stock_quantity, stock_status, sizes, colors, is_active, is_new, is_boosting, is_top_selling, sort_order, created_at, updated_at'
      : 'id, name, slug, code, description, category_id, category_name, image_url, gallery, regular_price, unit, rating, stock_quantity, stock_status, sizes, colors, is_active, is_new, is_boosting, is_top_selling, sort_order, created_at, updated_at';
    let query = supabaseServer
      .from('products')
      .select(apiProductSelect, decodedCursor ? undefined : { count: 'estimated' })
      .eq('is_active', true)
      .order('sort_order', { ascending: false })
      .order('created_at', { ascending: false })
      .order('id', { ascending: true });

    // Filter by category (by UUID or slug)
    if (rawCategory && rawCategory !== 'all') {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawCategory);
      if (isUuid) {
        query = query.eq('category_id', rawCategory);
      } else if (categoryMap[rawCategory]?.id) {
        query = query.eq('category_id', categoryMap[rawCategory].id);
      } else if (categoryMap[rawCategory.toLowerCase()]?.id) {
        query = query.eq('category_id', categoryMap[rawCategory.toLowerCase()].id);
      }
    }

    if (stockStatus) {
      query = query.eq('stock_status', stockStatus);
    }

    if (search) {
      const safeSearch = search.replace(/[,()\\]/g, ' ').trim();
      if (safeSearch) {
        query = query.or(`name.ilike.%${safeSearch}%,code.ilike.%${safeSearch}%,description.ilike.%${safeSearch}%`);
      }
    }

    if (decodedCursor) {
      const caVal = `"${decodedCursor.ca.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
      const idVal = `"${decodedCursor.id.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
      query = query
        .or(`sort_order.lt.${decodedCursor.so},and(sort_order.eq.${decodedCursor.so},created_at.lt.${caVal}),and(sort_order.eq.${decodedCursor.so},created_at.eq.${caVal},id.gt.${idVal})`)
        .limit(limit + 1);
    } else {
      query = query.range(offset, offset + limit);
    }

    const { data: rawProducts, count, error } = await query;

    if (error) {
      res.status(500).json({ success: false, error: error.message });
      return;
    }

    const rowsAll = Array.isArray(rawProducts) ? rawProducts : [];
    const hasMore = rowsAll.length > limit;
    const pageRows = hasMore ? rowsAll.slice(0, limit) : rowsAll;
    const tailRow: any = pageRows.length > 0 ? pageRows[pageRows.length - 1] : null;
    const nextCursor =
      hasMore && tailRow?.id
        ? Buffer.from(
            JSON.stringify({
              so: Number.isFinite(Number(tailRow.sort_order)) ? Number(tailRow.sort_order) : 0,
              ca: String(tailRow.created_at || ''),
              id: String(tailRow.id),
            }),
            'utf8'
          ).toString('base64url')
        : null;

    const total = typeof count === 'number' ? count : 0;
    const formattedProducts = pageRows.map(p => formatCatalogProduct(p, categoryMap));

    res.json({
      success: true,
      pagination: {
        total,
        page,
        limit,
        total_pages: total > 0 ? Math.ceil(total / limit) : 0,
        has_more: hasMore,
        next_cursor: nextCursor,
      },
      hasMore,
      nextCursor,
      count: formattedProducts.length,
      products: formattedProducts,
      data: formattedProducts,
      items: formattedProducts
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message || 'Internal server error' });
  }
});

// 5. Single product retrieval (with full field aliases for importing into external store)
app.get(['/api/v1/catalog/products/:id', '/api/catalog/products/:id', '/api/v1/products/:id', '/api/products/:id'], requireApiKey, async (req: Request, res: Response) => {
  try {
    const productId = String(req.params.id || '').trim();
    if (!productId || productId.length > 140 || /[/\\]/.test(productId)) {
      res.status(400).json({ success: false, error: 'Invalid product identifier.' });
      return;
    }
    const { map: categoryMap } = await getCategoryDictionary();

    // Search by UUID, <slug>-<shortId>, or legacy slug
    const singleProductSelect: string = hasServiceRoleKey
      ? 'id, name, slug, code, description, category_id, category_name, image_url, gallery, reseller_price, regular_price, unit, rating, stock_quantity, stock_status, sizes, colors, is_active, is_new, is_boosting, is_top_selling, created_at, updated_at'
      : 'id, name, slug, code, description, category_id, category_name, image_url, gallery, regular_price, unit, rating, stock_quantity, stock_status, sizes, colors, is_active, is_new, is_boosting, is_top_selling, created_at, updated_at';
    let query = supabaseServer
      .from('products')
      .select(singleProductSelect);

    const parsedApiParam = parseProductRouteParam(productId);
    const apiPrefixRange = !parsedApiParam.isFullUuid && parsedApiParam.shortId ? uuidPrefixRange(parsedApiParam.shortId) : null;
    if (parsedApiParam.isFullUuid && parsedApiParam.fullUuid) {
      query = query.eq('id', parsedApiParam.fullUuid);
    } else if (apiPrefixRange) {
      query = query.gte('id', apiPrefixRange.min).lte('id', apiPrefixRange.max).limit(1);
    } else {
      query = query.eq('slug', parsedApiParam.raw);
    }

    const { data: product, error } = await query.maybeSingle();

    if (error || !product) {
      res.status(404).json({ success: false, error: 'Product not found.' });
      return;
    }

    const formatted = formatCatalogProduct(product, categoryMap);

    res.json({
      success: true,
      product: formatted,
      data: formatted
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message || 'Internal server error' });
  }
});

// 6. Batch catalog price & inventory synchronization
app.post(['/api/v1/catalog/products/sync', '/api/catalog/products/sync', '/api/v1/products/sync', '/api/products/sync'], requireApiKey, async (req: Request, res: Response) => {
  try {
    const { product_ids } = req.body;

    if (!Array.isArray(product_ids) || product_ids.length === 0) {
      res.status(400).json({
        success: false,
        error: 'product_ids must be a non-empty array of BexoBD product IDs.'
      });
      return;
    }

    // Limit batch size to 200 items per sync request
    const idsToSync = product_ids.slice(0, 200);
    const { map: categoryMap } = await getCategoryDictionary();

    const syncProductSelect: string = hasServiceRoleKey
      ? 'id, name, slug, code, description, category_id, category_name, image_url, gallery, reseller_price, regular_price, unit, rating, stock_quantity, stock_status, sizes, colors, is_active, updated_at'
      : 'id, name, slug, code, description, category_id, category_name, image_url, gallery, regular_price, unit, rating, stock_quantity, stock_status, sizes, colors, is_active, updated_at';
    const { data: items, error } = await supabaseServer
      .from('products')
      .select(syncProductSelect)
      .in('id', idsToSync);

    if (error) {
      res.status(500).json({ success: false, error: error.message });
      return;
    }

    const formatted = (items || []).map(it => formatCatalogProduct(it, categoryMap));

    res.json({
      success: true,
      synchronized_count: formatted.length,
      timestamp: new Date().toISOString(),
      products: formatted,
      data: formatted
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message || 'Internal server error' });
  }
});

const TURNSTILE_FAIL_MSG = 'যাচাইকরণ ব্যর্থ হয়েছে। আবার চেষ্টা করুন।';
const TURNSTILE_MISCONFIGURED_MSG = 'নিরাপত্তা যাচাইকরণ সার্ভারে কনফিগার করা নেই। অনুগ্রহ করে অ্যাডমিনের সাথে যোগাযোগ করুন।';

function isTurnstileSecretConfigured(): boolean {
  return Boolean(String(process.env.TURNSTILE_SECRET_KEY || '').trim());
}

function isExpressProduction(req?: Request): boolean {
  return isProductionRuntime({
    environment: process.env.ENVIRONMENT,
    nodeEnv: process.env.NODE_ENV,
    turnstileFailClosed: process.env.TURNSTILE_FAIL_CLOSED,
    requestHostname: req?.hostname,
  });
}

async function verifyTurnstileToken(tokenRaw: unknown, remoteIp: string, req?: Request) {
  return verifyTurnstileStrict({
    tokenRaw,
    remoteIp,
    secretKeyRaw: process.env.TURNSTILE_SECRET_KEY,
    isProduction: isExpressProduction(req),
  });
}

// Public Contact Form Inquiry Endpoint (Rate-limited, Turnstile-verified, length-capped, notifies Admin in Real Time)
app.post('/api/contact', async (req: Request, res: Response) => {
  try {
    const clientIp = extractClientIp(req);
    const rateStatus = checkRateLimit(`contact_ip:${clientIp}`, 5);
    if (!rateStatus.allowed) {
      res.status(429).json({ success: false, error: 'অনেকবার অনুরোধ পাঠানো হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' });
      return;
    }

    const turnstileOutcome = await verifyTurnstileToken(req.body?.turnstileToken, clientIp, req);
    if (!turnstileOutcome.ok) {
      res.status(turnstileOutcome.httpStatus || 403).json({
        success: false,
        error: turnstileOutcome.reason === 'missing_secret_production' ? TURNSTILE_MISCONFIGURED_MSG : TURNSTILE_FAIL_MSG,
      });
      return;
    }

    const name = String(req.body?.name || '').trim().slice(0, 100);
    const phone = String(req.body?.phone || '').trim().slice(0, 30);
    const email = String(req.body?.email || '').trim().slice(0, 120);
    const message = String(req.body?.message || '').trim().slice(0, 1500);

    if (!name || !phone || !message) {
      res.status(400).json({ success: false, error: 'নাম, মোবাইল নম্বর এবং বার্তা আবশ্যক।' });
      return;
    }

    const phoneDigits = phone.replace(/\D/g, '');
    if (phoneDigits.length < 10) {
      res.status(400).json({ success: false, error: 'সঠিক মোবাইল নম্বর প্রদান করুন।' });
      return;
    }

    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ success: false, error: 'সঠিক ইমেইল ঠিকানা প্রদান করুন।' });
      return;
    }

    const bodyText = `${name} · ${message.slice(0, 200)}`;
    let error: any = null;

    if (hasServiceRoleKey) {
      const resInsert = await supabaseServer.from('admin_notifications').insert({
        actor_name: name,
        type: 'contact_inquiry',
        tag: 'MESSAGE',
        entity_type: 'contact_inquiry',
        entity_id: `contact-${Date.now()}`,
        title: 'হোমপেজ থেকে নতুন যোগাযোগ বার্তা',
        body: bodyText,
        url: '/admin/support',
        severity: 'info',
        is_read: false,
      });
      error = resInsert.error;
    } else {
      const rpcRes = await supabase.rpc('submit_contact_inquiry_public', {
        p_name: name,
        p_phone: phone,
        p_email: email,
        p_message: message,
      });
      error = rpcRes.error;
    }

    if (error) {
      const code = String(error.code || '');
      const msg = String(error.message || '');
      if (code === 'PGRST202' || /submit_contact_inquiry_public/i.test(msg)) {
        res.status(503).json({
          success: false,
          error: 'যোগাযোগ ফর্মের ডাটাবেজ ফাংশনটি এখনো সক্রিয় করা হয়নি। দয়া করে আমাদের WhatsApp বা হেল্পলাইনে যোগাযোগ করুন।'
        });
        return;
      }
      res.status(500).json({ success: false, error: error.message });
      return;
    }

    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message || 'Internal server error' });
  }
});

// -----------------------------------------------------------------------------
// IP-BASED ACCOUNT REGISTRATION & EMAIL OTP RATE/QUOTA LIMITS (/api/auth/register-*)
// -----------------------------------------------------------------------------
interface ServerRegistrationPolicy {
  registrationEnabled: boolean;
  ipLimitEnabled: boolean;
  maxOtpPerIp: number;
  maxAccountsPerIp: number;
  limitWindowHours: number;
  whatsappNumber: string;
  whatsappMessage: string;
}

interface IpRegistrationState {
  ip_address: string;
  otp_attempts: number;
  accounts_created: number;
  emails_attempted: string[];
  completed_user_ids: string[];
  window_started_at: string;
  last_attempt_at: string;
}

const DEFAULT_REG_WA_NUMBER = '8801804462724';
const DEFAULT_REG_WA_MSG =
  'আসসালামু আলাইকুম BexoBD টিম, আমি নতুন অ্যাকাউন্ট তৈরি (রেজিস্ট্রেশন) করতে গিয়ে সমস্যার সম্মুখীন হচ্ছি। দয়া করে আমাকে অ্যাকাউন্ট খুলতে সহায়তা করুন।';

let cachedRegistrationPolicy: { value: ServerRegistrationPolicy; expiresAt: number } | null = null;
const ipRegistrationMap = new Map<string, IpRegistrationState>();
let regIpTableAvailable: boolean | null = null;

function extractClientIp(req: Request): string {
  const candidates = [
    req.headers['cf-connecting-ip'],
    req.headers['x-vercel-forwarded-for'],
    req.headers['x-real-ip'],
    req.headers['x-forwarded-for'],
    req.ip,
    req.socket?.remoteAddress,
  ];

  for (const raw of candidates) {
    if (!raw) continue;
    const first = Array.isArray(raw) ? String(raw[0] || '') : String(raw).split(',')[0];
    let ip = first.trim();
    if (!ip) continue;
    if (ip.startsWith('::ffff:')) {
      ip = ip.slice(7);
    }
    if (ip === '::1') {
      ip = '127.0.0.1';
    }
    if (/^[0-9a-fA-F:.]{3,64}$/.test(ip)) {
      return ip.toLowerCase();
    }
  }
  return 'unknown';
}

function clampInt(val: unknown, fallback: number, min: number, max: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

function normalizeWhatsappNumber(raw?: string | null): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return DEFAULT_REG_WA_NUMBER;
  if (digits.startsWith('01') && digits.length === 11) {
    return `88${digits}`;
  }
  return digits;
}

async function getServerRegistrationPolicy(forceRefresh = false): Promise<ServerRegistrationPolicy> {
  const now = Date.now();
  if (!forceRefresh && cachedRegistrationPolicy && cachedRegistrationPolicy.expiresAt > now) {
    return cachedRegistrationPolicy.value;
  }

  const fallback: ServerRegistrationPolicy = {
    registrationEnabled: true,
    ipLimitEnabled: false,
    maxOtpPerIp: 3,
    maxAccountsPerIp: 3,
    limitWindowHours: 0,
    whatsappNumber: DEFAULT_REG_WA_NUMBER,
    whatsappMessage: DEFAULT_REG_WA_MSG,
  };

  try {
    const { data } = await supabase
      .from('video_settings')
      .select('premium_group_url')
      .eq('id', 'site_social_settings')
      .maybeSingle();

    if (data?.premium_group_url) {
      const parsed = JSON.parse(data.premium_group_url) as Record<string, unknown>;
      const value: ServerRegistrationPolicy = {
        registrationEnabled: true,
        ipLimitEnabled: false,
        maxOtpPerIp: clampInt(parsed.registration_max_otp_per_ip, 3, 1, 50),
        maxAccountsPerIp: clampInt(parsed.registration_max_accounts_per_ip, 3, 1, 50),
        limitWindowHours: clampInt(parsed.registration_limit_window_hours, 0, 0, 8760),
        whatsappNumber: normalizeWhatsappNumber(
          typeof parsed.registration_support_whatsapp === 'string' && parsed.registration_support_whatsapp.trim()
            ? parsed.registration_support_whatsapp
            : DEFAULT_REG_WA_NUMBER
        ),
        whatsappMessage:
          typeof parsed.registration_support_whatsapp_message === 'string' &&
          parsed.registration_support_whatsapp_message.trim()
            ? parsed.registration_support_whatsapp_message.trim()
            : DEFAULT_REG_WA_MSG,
      };
      cachedRegistrationPolicy = { value, expiresAt: now + 15_000 };
      return value;
    }
  } catch {
    // Fallback cleanly to default policy
  }

  cachedRegistrationPolicy = { value: fallback, expiresAt: now + 15_000 };
  return fallback;
}

function applyWindowResetIfNeeded(
  record: IpRegistrationState,
  limitWindowHours: number
): IpRegistrationState {
  if (limitWindowHours <= 0) return record;
  const startMs = Date.parse(record.window_started_at || '');
  const windowMs = limitWindowHours * 3600 * 1000;
  if (!Number.isFinite(startMs) || Date.now() - startMs >= windowMs) {
    const nowIso = new Date().toISOString();
    return {
      ...record,
      otp_attempts: 0,
      accounts_created: 0,
      emails_attempted: [],
      completed_user_ids: [],
      window_started_at: nowIso,
      last_attempt_at: nowIso,
    };
  }
  return record;
}

async function getIpRegistrationState(
  ip: string,
  policy: ServerRegistrationPolicy
): Promise<IpRegistrationState> {
  const nowIso = new Date().toISOString();
  let state = ipRegistrationMap.get(ip);

  if (hasServiceRoleKey && regIpTableAvailable !== false) {
    try {
      const { data, error } = await supabaseServer
        .from('registration_ip_limits')
        .select('ip_address, otp_attempts, accounts_created, emails_attempted, completed_user_ids, window_started_at, last_attempt_at')
        .eq('ip_address', ip)
        .maybeSingle();

      if (error) {
        if (error.code === 'PGRST205' || error.code === '42P01') {
          regIpTableAvailable = false;
        }
      } else {
        regIpTableAvailable = true;
        if (data) {
          state = {
            ip_address: data.ip_address,
            otp_attempts: Number(data.otp_attempts) || 0,
            accounts_created: Number(data.accounts_created) || 0,
            emails_attempted: Array.isArray(data.emails_attempted) ? data.emails_attempted : [],
            completed_user_ids: Array.isArray(data.completed_user_ids) ? data.completed_user_ids : [],
            window_started_at: data.window_started_at || nowIso,
            last_attempt_at: data.last_attempt_at || nowIso,
          };
        }
      }
    } catch {
      // Fallback to in-memory state
    }
  }

  if (!state) {
    state = {
      ip_address: ip,
      otp_attempts: 0,
      accounts_created: 0,
      emails_attempted: [],
      completed_user_ids: [],
      window_started_at: nowIso,
      last_attempt_at: nowIso,
    };
  }

  const normalized = applyWindowResetIfNeeded(state, policy.limitWindowHours);
  if (ipRegistrationMap.size > 10000) {
    const firstKey = ipRegistrationMap.keys().next().value;
    if (firstKey) ipRegistrationMap.delete(firstKey);
  }
  ipRegistrationMap.set(ip, normalized);
  return normalized;
}

async function saveIpRegistrationState(state: IpRegistrationState): Promise<void> {
  if (ipRegistrationMap.size > 10000) {
    const firstKey = ipRegistrationMap.keys().next().value;
    if (firstKey) ipRegistrationMap.delete(firstKey);
  }
  ipRegistrationMap.set(state.ip_address, state);

  if (hasServiceRoleKey && regIpTableAvailable !== false) {
    try {
      const { error } = await supabaseServer
        .from('registration_ip_limits')
        .upsert({
          ip_address: state.ip_address,
          otp_attempts: state.otp_attempts,
          accounts_created: state.accounts_created,
          emails_attempted: state.emails_attempted.slice(-20),
          completed_user_ids: state.completed_user_ids.slice(-20),
          window_started_at: state.window_started_at,
          last_attempt_at: state.last_attempt_at,
          updated_at: new Date().toISOString(),
        });
      if (error && (error.code === 'PGRST205' || error.code === '42P01')) {
        regIpTableAvailable = false;
      }
    } catch {
      // Non-fatal fallback to in-memory ledger
    }
  }
}

function buildRegistrationStatusPayload(
  state: IpRegistrationState,
  policy: ServerRegistrationPolicy,
  req?: Request
) {
  const otpUsed = state.otp_attempts;
  const accountsCreated = state.accounts_created;
  const configured = isTurnstileSecretConfigured();
  return {
    registrationEnabled: true,
    ipLimitEnabled: false,
    otpAttemptsUsed: otpUsed,
    maxOtpPerIp: policy.maxOtpPerIp,
    remainingOtpAttempts: policy.maxOtpPerIp,
    accountsCreated,
    maxAccountsPerIp: policy.maxAccountsPerIp,
    remainingAccounts: policy.maxAccountsPerIp,
    limitWindowHours: policy.limitWindowHours,
    limitExceeded: false,
    limitReason: null,
    whatsappNumber: policy.whatsappNumber,
    whatsappMessage: policy.whatsappMessage,
    turnstileRequired: isExpressProduction(req) || configured,
    turnstileConfigured: configured,
  };
}

function resolveSafeEmailRedirectUrl(rawUrl: unknown, req: Request): string {
  const fallback = `${resolveRequestOrigin(req)}/complete-profile`;
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return fallback;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return fallback;
    if (isAllowedInternalOrigin(parsed.origin, req)) {
      return `${parsed.origin}/complete-profile`;
    }
  } catch {
    // fallback
  }
  return fallback;
}

app.post('/api/auth/login', async (req: Request, res: Response) => {
  try {
    const clientIp = extractClientIp(req);
    const rateStatus = checkRateLimit(`auth_login_ip:${clientIp}`, 60);
    if (!rateStatus.allowed) {
      res.status(429).json({
        success: false,
        error: 'অনেকবার চেষ্টা করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।',
      });
      return;
    }

    const turnstileOutcome = await verifyTurnstileToken(req.body?.turnstileToken, clientIp, req);
    if (!turnstileOutcome.ok) {
      res.status(turnstileOutcome.httpStatus || 403).json({
        success: false,
        error: turnstileOutcome.reason === 'missing_secret_production' ? TURNSTILE_MISCONFIGURED_MSG : TURNSTILE_FAIL_MSG,
      });
      return;
    }

    const actionRaw = String(req.body?.action || 'password').trim().toLowerCase();
    const action: 'password' | 'otp' = actionRaw === 'otp' ? 'otp' : 'password';
    const cleanEmail = String(req.body?.email || '').trim().toLowerCase().slice(0, 160);

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ success: false, error: 'সঠিক ইমেইল ঠিকানা প্রদান করুন।' });
      return;
    }

    if (action === 'otp') {
      const emailRedirectTo = resolveSafeEmailRedirectUrl(req.body?.redirectTo, req);
      const { error } = await supabase.auth.signInWithOtp({
        email: cleanEmail,
        options: {
          shouldCreateUser: false,
          emailRedirectTo,
        },
      });
      if (error) {
        res.status(400).json({ success: false, error: error.message });
        return;
      }
      res.json({ success: true });
      return;
    }

    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!password) {
      res.status(400).json({ success: false, error: 'ইমেইল এবং পাসওয়ার্ড উভয়ই প্রদান করুন।' });
      return;
    }

    const { data, error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });
    if (error || !data?.session) {
      res.status(401).json({ success: false, error: error?.message || 'লগইন ব্যর্থ হয়েছে।' });
      return;
    }

    if (data.user?.id && data.user?.email) {
      void checkAndNotifyNewDeviceLoginExpress(req, {
        id: data.user.id,
        email: String(data.user.email).trim().toLowerCase(),
        user_metadata: data.user.user_metadata,
      }).catch(() => {});
    }

    res.json({
      success: true,
      session: {
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
        expires_in: data.session.expires_in,
        expires_at: data.session.expires_at,
        token_type: data.session.token_type,
        user: data.user,
      },
      user: data.user,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'লগইন করতে সমস্যা হয়েছে।' });
  }
});

app.get('/api/auth/registration-status', async (req: Request, res: Response) => {
  try {
    const clientIp = extractClientIp(req);
    const policy = await getServerRegistrationPolicy();
    const state = await getIpRegistrationState(clientIp, policy);
    const statusPayload = buildRegistrationStatusPayload(state, policy, req);
    res.json({ success: true, ...statusPayload });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Status lookup failed' });
  }
});

app.post('/api/auth/register-otp', async (req: Request, res: Response) => {
  try {
    const clientIp = extractClientIp(req);
    const policy = await getServerRegistrationPolicy();
    const state = await getIpRegistrationState(clientIp, policy);
    const statusPayload = buildRegistrationStatusPayload(state, policy, req);

    const actionRaw = String(req.body?.action || 'signup').trim().toLowerCase();
    const action: 'signup' | 'resend' | 'recover' | 'oauth_check' =
      actionRaw === 'resend' || actionRaw === 'recover' || actionRaw === 'oauth_check'
        ? actionRaw
        : 'signup';

    if (action === 'oauth_check') {
      res.json({ success: true, allowed: true, ...statusPayload });
      return;
    }

    const rateStatus = checkRateLimit(`auth_register_otp_ip:${clientIp}`, 30);
    if (!rateStatus.allowed) {
      res.status(429).json({
        success: false,
        ...statusPayload,
        error: 'অনেকবার OTP অনুরোধ পাঠানো হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।',
      });
      return;
    }

    const turnstileOutcome = await verifyTurnstileToken(req.body?.turnstileToken, clientIp, req);
    if (!turnstileOutcome.ok) {
      res.status(turnstileOutcome.httpStatus || 403).json({
        success: false,
        ...statusPayload,
        error: turnstileOutcome.reason === 'missing_secret_production' ? TURNSTILE_MISCONFIGURED_MSG : TURNSTILE_FAIL_MSG,
      });
      return;
    }

    const cleanEmail = String(req.body?.email || '').trim().toLowerCase().slice(0, 160);
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      res.status(400).json({
        success: false,
        ...statusPayload,
        error: 'সঠিক ইমেইল এড্রেস প্রদান করুন।',
      });
      return;
    }

    const emailRedirectTo = resolveSafeEmailRedirectUrl(req.body?.redirectTo, req);

    if (action === 'signup') {
      const tempPass = `Bexo!${crypto.randomBytes(12).toString('hex')}9#A`;
      const { data: signUpData, error: signUpErr } = await supabase.auth.signUp({
        email: cleanEmail,
        password: tempPass,
        options: { emailRedirectTo },
      });

      const errMsgLower = (signUpErr?.message || '').toLowerCase();
      const isAlreadyRegistered =
        (signUpData?.user &&
          Array.isArray(signUpData.user.identities) &&
          signUpData.user.identities.length === 0) ||
        errMsgLower.includes('already registered') ||
        errMsgLower.includes('already exists') ||
        errMsgLower.includes('user exists');

      if (isAlreadyRegistered) {
        res.json({
          success: true,
          existingAccount: true,
          email: cleanEmail,
          ...statusPayload,
        });
        return;
      }

      if (signUpErr) {
        const isRate =
          errMsgLower.includes('rate limit') || errMsgLower.includes('too many requests');
        res.status(isRate ? 429 : 400).json({
          success: false,
          ...statusPayload,
          error: signUpErr.message,
        });
        return;
      }
    } else if (action === 'recover') {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: cleanEmail,
        options: { emailRedirectTo },
      });
      if (error) {
        const errLower = (error.message || '').toLowerCase();
        const isRate = errLower.includes('rate limit') || errLower.includes('too many requests');
        res.status(isRate ? 429 : 400).json({
          success: false,
          ...statusPayload,
          error: error.message,
        });
        return;
      }
    } else {
      // resend
      let { error } = await supabase.auth.resend({
        type: 'signup',
        email: cleanEmail,
        options: { emailRedirectTo },
      });
      if (error) {
        const res2 = await supabase.auth.signInWithOtp({
          email: cleanEmail,
          options: { emailRedirectTo },
        });
        error = res2.error;
      }
      if (error) {
        const errLower = (error.message || '').toLowerCase();
        const isRate = errLower.includes('rate limit') || errLower.includes('too many requests');
        res.status(isRate ? 429 : 400).json({
          success: false,
          ...statusPayload,
          error: error.message,
        });
        return;
      }
    }

    res.json({
      success: true,
      existingAccount: false,
      otpSent: true,
      email: cleanEmail,
      ...statusPayload,
    });
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: err?.message || 'OTP পাঠাতে সমস্যা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।',
    });
  }
});

app.post('/api/auth/register-complete', async (req: Request, res: Response) => {
  try {
    const authHeader = String(req.headers.authorization || '');
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({ success: false, error: 'অনুগ্রহ করে আগে লগইন বা OTP যাচাই করুন।' });
      return;
    }

    const { data: userData, error: userErr } = await supabase.auth.getUser(token);
    if (userErr || !userData?.user?.id) {
      res.status(401).json({ success: false, error: 'অবৈধ সেশন। অনুগ্রহ করে পুনরায় লগইন করুন।' });
      return;
    }

    const userId = userData.user.id;
    const clientIp = extractClientIp(req);
    const policy = await getServerRegistrationPolicy();
    const state = await getIpRegistrationState(clientIp, policy);
    const statusPayload = buildRegistrationStatusPayload(state, policy);

    // Check if this user already completed registration previously
    const userClient = getAdminSupabaseClient(token);
    const { data: existingProf } = await userClient
      .from('profiles')
      .select('profile_completed')
      .eq('id', userId)
      .maybeSingle();

    if (existingProf?.profile_completed || state.completed_user_ids.includes(userId)) {
      res.json({ success: true, allowed: true, alreadyCompleted: true, ...statusPayload });
      return;
    }

    res.json({ success: true, allowed: true, ...statusPayload });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Registration check failed' });
  }
});

// Admin endpoints to inspect/reset IP registration limits and flush policy cache
app.post('/api/admin/registration-limits/invalidate', requireAdminAuth, async (_req: Request, res: Response) => {
  cachedRegistrationPolicy = null;
  const policy = await getServerRegistrationPolicy(true);
  res.json({ success: true, policy });
});

app.get('/api/admin/registration-limits', requireAdminAuth, async (_req: Request, res: Response) => {
  try {
    const policy = await getServerRegistrationPolicy(true);
    const mergedMap = new Map<string, IpRegistrationState>();

    for (const [ip, rec] of ipRegistrationMap.entries()) {
      mergedMap.set(ip, applyWindowResetIfNeeded(rec, policy.limitWindowHours));
    }

    if (hasServiceRoleKey && regIpTableAvailable !== false) {
      try {
        const { data, error } = await supabaseServer
          .from('registration_ip_limits')
          .select('ip_address, otp_attempts, accounts_created, emails_attempted, completed_user_ids, window_started_at, last_attempt_at')
          .order('last_attempt_at', { ascending: false })
          .limit(100);
        if (!error && Array.isArray(data)) {
          regIpTableAvailable = true;
          for (const row of data) {
            mergedMap.set(
              row.ip_address,
              applyWindowResetIfNeeded(
                {
                  ip_address: row.ip_address,
                  otp_attempts: Number(row.otp_attempts) || 0,
                  accounts_created: Number(row.accounts_created) || 0,
                  emails_attempted: Array.isArray(row.emails_attempted) ? row.emails_attempted : [],
                  completed_user_ids: Array.isArray(row.completed_user_ids) ? row.completed_user_ids : [],
                  window_started_at: row.window_started_at || new Date().toISOString(),
                  last_attempt_at: row.last_attempt_at || new Date().toISOString(),
                },
                policy.limitWindowHours
              )
            );
          }
        } else if (error && (error.code === 'PGRST205' || error.code === '42P01')) {
          regIpTableAvailable = false;
        }
      } catch {
        // Use in-memory records
      }
    }

    const records = Array.from(mergedMap.values())
      .filter((r) => r.otp_attempts > 0 || r.accounts_created > 0)
      .sort((a, b) => (b.last_attempt_at || '').localeCompare(a.last_attempt_at || ''))
      .slice(0, 100)
      .map((r) => ({
        ip_address: r.ip_address,
        otp_attempts: r.otp_attempts,
        accounts_created: r.accounts_created,
        emails_attempted: r.emails_attempted,
        window_started_at: r.window_started_at,
        last_attempt_at: r.last_attempt_at,
        is_blocked:
          policy.ipLimitEnabled &&
          (r.otp_attempts >= policy.maxOtpPerIp || r.accounts_created >= policy.maxAccountsPerIp),
      }));

    res.json({ success: true, policy, records, persistentDbActive: regIpTableAvailable === true });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to load IP limits' });
  }
});

app.post('/api/admin/registration-limits/reset', requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const resetAll = Boolean(req.body?.resetAll);
    const targetIp = String(req.body?.ip || '').trim().toLowerCase();

    if (resetAll) {
      ipRegistrationMap.clear();
      if (hasServiceRoleKey && regIpTableAvailable !== false) {
        await supabaseServer.from('registration_ip_limits').delete().neq('ip_address', '');
      }
      res.json({ success: true, message: 'সকল IP রেজিস্ট্রেশন সীমা সফলভাবে রিসেট করা হয়েছে।' });
      return;
    }

    if (!targetIp || !/^[0-9a-fA-F:.]{3,64}$|^unknown$/.test(targetIp)) {
      res.status(400).json({ success: false, error: 'সঠিক IP ঠিকানা প্রদান করুন।' });
      return;
    }

    ipRegistrationMap.delete(targetIp);
    if (hasServiceRoleKey && regIpTableAvailable !== false) {
      await supabaseServer.from('registration_ip_limits').delete().eq('ip_address', targetIp);
    }

    res.json({ success: true, message: `IP (${targetIp}) এর সীমা সফলভাবে রিসেট করা হয়েছে।` });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Reset failed' });
  }
});

const EMAIL_WEBHOOK_MAX_SKEW_SECONDS = 300;
const MAX_PROCESSED_EMAIL_WEBHOOK_IDS = 1000;
const processedEmailWebhookIdsExpress = new Set<string>();

function maskEmailForLog(raw?: string | null): string {
  const clean = String(raw || '').trim().toLowerCase();
  const atIdx = clean.indexOf('@');
  if (atIdx <= 0) return 'unknown';
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx + 1);
  const prefix = local.length <= 2 ? local[0] || '*' : local.slice(0, 2);
  return `${prefix}***@${domain}`;
}

function sanitizeRecordedIp(raw: string): string {
  const clean = String(raw || '').trim();
  if (/^[0-9a-fA-F:.]{3,64}$/.test(clean)) return clean;
  return 'unknown';
}

function normalizeWebhookSecretNode(raw: string): string {
  let clean = String(raw || '').trim();
  if (
    (clean.startsWith('"') && clean.endsWith('"')) ||
    (clean.startsWith("'") && clean.endsWith("'"))
  ) {
    clean = clean.slice(1, -1).trim();
  }
  return clean;
}

function decodeBase64Node(b64: string): Buffer | null {
  try {
    let normalized = String(b64 || '').replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
    if (!normalized) return null;
    const mod = normalized.length % 4;
    if (mod === 2) normalized += '==';
    else if (mod === 3) normalized += '=';
    else if (mod === 1) return null;
    const buf = Buffer.from(normalized, 'base64');
    return buf.length > 0 ? buf : null;
  } catch {
    return null;
  }
}

function verifySvixSignatureNode(params: {
  secret: string;
  svixId: string;
  svixTimestamp: string;
  svixSignature: string;
  rawBodyBytes: Buffer;
}): { ok: boolean; reason: string } {
  const ts = Number(params.svixTimestamp);
  if (!Number.isFinite(ts) || ts <= 0) {
    return { ok: false, reason: 'invalid_timestamp' };
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - ts) > EMAIL_WEBHOOK_MAX_SKEW_SECONDS) {
    return { ok: false, reason: 'timestamp_out_of_tolerance' };
  }

  const trimmed = normalizeWebhookSecretNode(params.secret);
  const keyBuf = trimmed.startsWith('whsec_')
    ? decodeBase64Node(trimmed.slice(6))
    : Buffer.from(trimmed, 'utf8');
  if (!keyBuf || keyBuf.length === 0) {
    return { ok: false, reason: 'invalid_secret_format' };
  }

  const expected = crypto
    .createHmac('sha256', keyBuf)
    .update(`${params.svixId}.${params.svixTimestamp}.`)
    .update(params.rawBodyBytes)
    .digest();

  const parts = params.svixSignature.split(/\s+/).filter(Boolean);
  for (const part of parts) {
    const commaIdx = part.indexOf(',');
    if (commaIdx <= 0) continue;
    const version = part.slice(0, commaIdx);
    const sigB64 = part.slice(commaIdx + 1);
    if (version !== 'v1' || !sigB64) continue;
    const candidate = decodeBase64Node(sigB64);
    if (candidate && candidate.length === expected.length && crypto.timingSafeEqual(expected, candidate)) {
      return { ok: true, reason: 'ok' };
    }
  }
  return { ok: false, reason: 'signature_mismatch' };
}

const MAX_SEEN_CHANGE_IDEMPOTENCY_EXPRESS = 1500;
const seenChangeIdempotencyExpress = new Set<string>();
const seenExpressLoginFingerprints = new Map<string, Set<string>>();
let cachedAdminEmailTemplatesExpress: { loadedAt: number; list: Array<{ id?: string; subject?: string; body?: string }> } = {
  loadedAt: 0,
  list: [],
};

function getIpSubnetKeyExpress(ip: string): string {
  const clean = String(ip || '').trim();
  if (!clean || clean === 'unknown') return 'unknown';
  if (clean.includes('.')) {
    const parts = clean.split('.');
    if (parts.length === 4) return `${parts[0]}.${parts[1]}.${parts[2]}.0/24`;
  }
  if (clean.includes(':')) {
    return clean.split(':').slice(0, 4).join(':') + '::/64';
  }
  return clean;
}

async function loadAdminChangeTemplateOverrideExpress(
  templateId: string
): Promise<{ subject?: string; body?: string } | null> {
  const now = Date.now();
  if (now - cachedAdminEmailTemplatesExpress.loadedAt > 60_000) {
    try {
      const dbClient = hasServiceRoleKey ? supabaseServer : supabase;
      const { data } = await dbClient
        .from('video_settings')
        .select('premium_group_url')
        .eq('id', 'admin_email_templates_v1')
        .maybeSingle();
      if (data?.premium_group_url) {
        const parsed = JSON.parse(data.premium_group_url);
        if (Array.isArray(parsed)) {
          cachedAdminEmailTemplatesExpress = { loadedAt: now, list: parsed };
        }
      }
    } catch {
      // Fallback to built-in default template
    }
  }
  const match = cachedAdminEmailTemplatesExpress.list.find((t) => t?.id === templateId);
  if (match && (match.subject || match.body)) {
    return { subject: match.subject, body: match.body };
  }
  return null;
}

async function checkAndReserveIdempotencyExpress(
  key: string,
  meta: {
    userId: string;
    eventType: ChangeNotificationEventType;
    templateId: string;
    ipAddress: string;
    deviceInfo: string;
    summary: string;
  }
): Promise<boolean> {
  if (seenChangeIdempotencyExpress.has(key)) return false;

  if (hasServiceRoleKey) {
    try {
      const { data: inserted, error } = await supabaseServer
        .from('user_change_notifications')
        .upsert(
          {
            user_id: meta.userId,
            event_type: meta.eventType,
            template_id: meta.templateId,
            idempotency_key: key,
            ip_address: meta.ipAddress,
            device_info: meta.deviceInfo,
            summary: meta.summary.slice(0, 280),
          },
          { onConflict: 'idempotency_key', ignoreDuplicates: true }
        )
        .select('id');
      if (!error && Array.isArray(inserted) && inserted.length === 0) {
        seenChangeIdempotencyExpress.add(key);
        return false;
      }
    } catch {
      // Table may not be migrated yet; fall back to in-memory dedupe
    }
  }

  if (seenChangeIdempotencyExpress.size >= MAX_SEEN_CHANGE_IDEMPOTENCY_EXPRESS) {
    const firstKey = seenChangeIdempotencyExpress.values().next().value;
    if (firstKey !== undefined) seenChangeIdempotencyExpress.delete(firstKey);
  }
  seenChangeIdempotencyExpress.add(key);
  return true;
}

async function dispatchUnifiedChangeNotificationExpress(params: {
  userId: string;
  primaryEmail: string;
  customerName?: string | null;
  eventType: ChangeNotificationEventType;
  metadata?: ChangeEventMetadataInput;
  clientIp: string;
  userAgent: string;
  idempotencyKey?: string;
  skipRateLimit?: boolean;
}): Promise<{ notified: boolean; duplicate?: boolean; emailSent: boolean; inAppCreated: boolean; reason?: string }> {
  const { userId, eventType, clientIp, userAgent } = params;
  const primaryEmail = String(params.primaryEmail || '').trim().toLowerCase();
  if (!userId || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(primaryEmail)) {
    return { notified: false, emailSent: false, inAppCreated: false, reason: 'INVALID_TARGET' };
  }

  if (!params.skipRateLimit) {
    const rl = checkRateLimit(
      `change_notify:${userId}:${eventType}`,
      eventType === 'password_changed' ? 5 : 15
    );
    if (!rl.allowed) {
      return { notified: false, emailSent: false, inAppCreated: false, reason: 'RATE_LIMITED' };
    }
  }

  const nowIso = new Date().toISOString();
  const deviceInfo = parseDeviceInfo(userAgent);
  const rawIdem = sanitizePlainText(params.idempotencyKey, 160);
  const timeBucket = Math.floor(Date.now() / 15_000);
  const actionSig = sanitizePlainText(params.metadata?.action, 40);
  const finalIdemKey = rawIdem
    ? `${userId}:${rawIdem}`
    : `${userId}:${eventType}:${actionSig}:${timeBucket}`;

  let dbProfile: { email?: string; personal_name?: string; role?: string } | null = null;
  if (hasServiceRoleKey) {
    try {
      const { data } = await supabaseServer
        .from('profiles')
        .select('email, personal_name, role')
        .eq('id', userId)
        .maybeSingle();
      dbProfile = data || null;
    } catch {
      dbProfile = null;
    }
  }

  const customerName = sanitizePlainText(params.customerName || dbProfile?.personal_name, 80) || 'প্রিয় গ্রাহক';
  const sanitizedMetadata: ChangeEventMetadataInput = { ...(params.metadata || {}) };
  const recipientEmails = new Set<string>([primaryEmail]);

  if (eventType === 'email_changed') {
    const dbOldEmail = String(dbProfile?.email || '').trim().toLowerCase();
    const candidateOld = String(params.metadata?.oldEmail || '').trim().toLowerCase();
    const verifiedOldEmail =
      dbOldEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(dbOldEmail) && dbOldEmail !== primaryEmail
        ? dbOldEmail
        : candidateOld && candidateOld === dbOldEmail && candidateOld !== primaryEmail
          ? candidateOld
          : '';
    if (verifiedOldEmail) {
      recipientEmails.add(verifiedOldEmail);
      sanitizedMetadata.oldEmail = verifiedOldEmail;
    }
    sanitizedMetadata.newEmail = primaryEmail;
  }

  const baseTplId = buildChangeNotificationContent({
    eventType,
    ipAddress: clientIp,
    userAgent,
    eventTimeIso: nowIso,
  }).templateId;
  const overrideTemplate = await loadAdminChangeTemplateOverrideExpress(baseTplId);

  const rendered = buildChangeNotificationContent({
    eventType,
    customerName,
    recipientEmail: primaryEmail,
    ipAddress: clientIp,
    userAgent,
    eventTimeIso: nowIso,
    metadata: sanitizedMetadata,
    overrideTemplate,
  });

  const reserved = await checkAndReserveIdempotencyExpress(finalIdemKey, {
    userId,
    eventType,
    templateId: rendered.templateId,
    ipAddress: clientIp,
    deviceInfo,
    summary: rendered.placeholders.change_summary,
  });
  if (!reserved) {
    return { notified: false, duplicate: true, emailSent: false, inAppCreated: false, reason: 'DUPLICATE_EVENT' };
  }

  let inAppCreated = false;
  if (hasServiceRoleKey) {
    try {
      const { error: notifErr } = await supabaseServer.from('user_notifications').insert({
        user_id: userId,
        type: rendered.inAppType,
        title: rendered.inAppTitle,
        body: rendered.inAppBody,
        entity_type: rendered.entityType,
        entity_id: finalIdemKey.slice(0, 120),
        url: rendered.inAppUrl,
        severity: rendered.inAppSeverity,
        is_read: false,
      });
      inAppCreated = !notifErr;
      if (notifErr) {
        console.warn('[ChangeNotify] in-app insert failed', { eventType, error: notifErr.message });
      }
    } catch {
      console.warn('[ChangeNotify] in-app insert error', { eventType });
    }
  }

  let emailSent = false;
  let emailReason: string | undefined;
  const sendList = Array.from(recipientEmails);
  for (const toEmail of sendList) {
    const emailContent = buildChangeNotificationContent({
      eventType,
      customerName,
      recipientEmail: toEmail,
      ipAddress: clientIp,
      userAgent,
      eventTimeIso: nowIso,
      metadata: sanitizedMetadata,
      overrideTemplate,
    });
    const html = buildOfficialBexoEmailHtml({
      subject: emailContent.emailSubject,
      body: emailContent.emailBody,
      senderName: emailContent.defaultSenderName,
      senderEmail: 'support@bexobd.online',
    });
    const delivery = await sendTransactionalEmail({
      to: toEmail,
      subject: emailContent.emailSubject,
      text: emailContent.emailBody,
      html,
      from: `${emailContent.defaultSenderName} <support@bexobd.online>`,
    });
    if (delivery.sent) {
      emailSent = true;
    } else if (delivery.reason === 'NOT_CONFIGURED') {
      emailReason = 'EMAIL_PROVIDER_NOT_CONFIGURED';
    } else {
      emailReason = 'DELIVERY_FAILED';
      console.warn('[ChangeNotify] email delivery failed', {
        eventType,
        email: maskEmailForLog(toEmail),
        ip: clientIp,
        error: delivery.error,
      });
    }
  }

  if (hasServiceRoleKey) {
    try {
      await supabaseServer
        .from('user_change_notifications')
        .update({
          email_sent: emailSent,
          in_app_created: inAppCreated,
          recipient_count: recipientEmails.size,
        })
        .eq('idempotency_key', finalIdemKey);
    } catch {
      // Ignore if migration not yet executed
    }
  }

  console.info('[ChangeNotify] processed', {
    eventType,
    templateId: rendered.templateId,
    recipients: recipientEmails.size,
    emailSent,
    inAppCreated,
    ip: clientIp,
  });

  return {
    notified: emailSent || inAppCreated,
    emailSent,
    inAppCreated,
    reason: emailSent || inAppCreated ? undefined : emailReason,
  };
}

async function checkAndNotifyNewDeviceLoginExpress(
  req: Request,
  user: { id: string; email: string; user_metadata?: Record<string, any> }
): Promise<void> {
  const clientIp = sanitizeRecordedIp(extractClientIp(req));
  const userAgent = String(req.headers['user-agent'] || '').slice(0, 300);
  const deviceInfo = parseDeviceInfo(userAgent);
  const fingerprint = `${deviceInfo}|${getIpSubnetKeyExpress(clientIp)}`.slice(0, 160);
  let isNewDevice = false;

  if (hasServiceRoleKey) {
    try {
      const { data: rows, error } = await supabaseServer
        .from('user_login_devices')
        .select('device_fingerprint')
        .eq('user_id', user.id)
        .limit(50);
      if (!error && Array.isArray(rows)) {
        const known = new Set(rows.map((r: any) => String(r?.device_fingerprint || '')));
        if (known.size > 0 && !known.has(fingerprint)) {
          isNewDevice = true;
        }
        await supabaseServer.from('user_login_devices').upsert(
          {
            user_id: user.id,
            device_fingerprint: fingerprint,
            device_info: deviceInfo,
            last_ip: clientIp,
            last_seen_at: new Date().toISOString(),
          },
          { onConflict: 'user_id,device_fingerprint' }
        );
      }
    } catch {
      // Fallback below
    }
  } else {
    const known = seenExpressLoginFingerprints.get(user.id) || new Set<string>();
    if (known.size > 0 && !known.has(fingerprint)) {
      isNewDevice = true;
    }
    known.add(fingerprint);
    seenExpressLoginFingerprints.set(user.id, known);
  }

  if (isNewDevice) {
    await dispatchUnifiedChangeNotificationExpress({
      userId: user.id,
      primaryEmail: user.email,
      customerName: String(user.user_metadata?.personal_name || user.user_metadata?.full_name || ''),
      eventType: 'new_device_login',
      metadata: { deviceName: deviceInfo },
      clientIp,
      userAgent,
      idempotencyKey: `new_device_login:${fingerprint}:${Math.floor(Date.now() / (60 * 60 * 1000))}`,
    });
  }
}

app.post('/api/notifications/change-event', async (req: Request, res: Response) => {
  try {
    const authHeader = String(req.headers.authorization || '');
    if (!authHeader.startsWith('Bearer ')) {
      res.status(401).json({ success: false, error: 'অনুমোদিত লগইন সেশন প্রয়োজন।' });
      return;
    }
    const jwt = authHeader.slice(7).trim();
    if (!jwt) {
      res.status(401).json({ success: false, error: 'অনুমোদিত লগইন সেশন প্রয়োজন।' });
      return;
    }

    const { data: userData, error: userErr } = await supabase.auth.getUser(jwt);
    if (userErr || !userData?.user?.id || !userData.user.email) {
      res.status(401).json({ success: false, error: 'সেশনের মেয়াদ শেষ বা অবৈধ।' });
      return;
    }

    const eventTypeRaw = req.body?.eventType;
    if (!isValidChangeEventType(eventTypeRaw)) {
      res.status(400).json({ success: false, error: 'অবৈধ পরিবর্তন ইভেন্ট টাইপ।' });
      return;
    }
    const eventType: ChangeNotificationEventType = eventTypeRaw;

    let targetUserId = userData.user.id;
    let targetEmail = String(userData.user.email).trim().toLowerCase();
    let targetName = String(
      userData.user.user_metadata?.personal_name || userData.user.user_metadata?.full_name || ''
    );

    if (eventType === 'account_status_changed') {
      const callerEmail = String(userData.user.email).toLowerCase().trim();
      let isAdmin = ADMIN_EMAILS.includes(callerEmail);
      if (!isAdmin && hasServiceRoleKey) {
        const { data: prof } = await supabaseServer
          .from('profiles')
          .select('role, account_status')
          .eq('id', userData.user.id)
          .maybeSingle();
        if (prof?.role === 'admin' && (prof.account_status || 'active') === 'active') {
          isAdmin = true;
        }
      }
      if (!isAdmin) {
        res.status(403).json({ success: false, error: 'শুধুমাত্র অ্যাডমিন এই নোটিফিকেশন পাঠাতে পারবেন।' });
        return;
      }
      const requestedTargetId = String(req.body?.targetUserId || '').trim();
      if (!requestedTargetId) {
        res.status(400).json({ success: false, error: 'targetUserId প্রয়োজন।' });
        return;
      }
      const dbClient = hasServiceRoleKey ? supabaseServer : getAdminSupabaseClient(jwt);
      const { data: tProf } = await dbClient
        .from('profiles')
        .select('email, personal_name')
        .eq('id', requestedTargetId)
        .maybeSingle();
      if (!tProf?.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(tProf.email).trim())) {
        res.json({ success: true, notified: false, reason: 'TARGET_EMAIL_NOT_FOUND' });
        return;
      }
      targetUserId = requestedTargetId;
      targetEmail = String(tProf.email).trim().toLowerCase();
      targetName = String(tProf.personal_name || '');
    }

    const metadata = (
      req.body?.metadata && typeof req.body.metadata === 'object' ? req.body.metadata : {}
    ) as ChangeEventMetadataInput;
    const idempotencyKey =
      typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined;

    const result = await dispatchUnifiedChangeNotificationExpress({
      userId: targetUserId,
      primaryEmail: targetEmail,
      customerName: targetName,
      eventType,
      metadata,
      clientIp: sanitizeRecordedIp(extractClientIp(req)),
      userAgent: String(req.headers['user-agent'] || '').slice(0, 300),
      idempotencyKey,
      skipRateLimit: eventType === 'account_status_changed',
    });

    res.json({ success: true, ...result });
  } catch {
    res.status(500).json({ success: false, error: 'Notification failed' });
  }
});

// Backward-compatible wrapper: forwards directly into the unified change-notification system
app.post('/api/auth/password-changed-notify', async (req: Request, res: Response) => {
  try {
    const authHeader = String(req.headers.authorization || '');
    if (!authHeader.startsWith('Bearer ')) {
      res.status(401).json({ success: false, error: 'অনুমোদিত লগইন সেশন প্রয়োজন।' });
      return;
    }
    const jwt = authHeader.slice(7).trim();
    if (!jwt) {
      res.status(401).json({ success: false, error: 'অনুমোদিত লগইন সেশন প্রয়োজন।' });
      return;
    }

    const { data: userData, error: userErr } = await supabase.auth.getUser(jwt);
    if (userErr || !userData?.user?.id || !userData.user.email) {
      res.status(401).json({ success: false, error: 'সেশনের মেয়াদ শেষ বা অবৈধ।' });
      return;
    }

    const result = await dispatchUnifiedChangeNotificationExpress({
      userId: userData.user.id,
      primaryEmail: String(userData.user.email).trim().toLowerCase(),
      customerName: String(
        userData.user.user_metadata?.personal_name || userData.user.user_metadata?.full_name || ''
      ),
      eventType: 'password_changed',
      metadata: { action: 'changed' },
      clientIp: sanitizeRecordedIp(extractClientIp(req)),
      userAgent: String(req.headers['user-agent'] || '').slice(0, 300),
    });

    res.json({ success: true, ...result });
  } catch {
    res.status(500).json({ success: false, error: 'Notification failed' });
  }
});

app.post('/api/webhooks/email', async (req: Request, res: Response) => {
  const candidateSecrets = Array.from(
    new Set(
      [process.env.RESEND_WEBHOOK_SECRET, process.env.EMAIL_WEBHOOK_SECRET]
        .map((s) => normalizeWebhookSecretNode(String(s || '')))
        .filter(Boolean)
    )
  );
  if (candidateSecrets.length === 0) {
    res.status(503).json({ success: false, error: 'Webhook signing secret is not configured' });
    return;
  }

  const rawBuf = (req as any).rawBody as Buffer | undefined;
  const rawBodyBytes = rawBuf || Buffer.from(JSON.stringify(req.body || {}), 'utf8');
  if (rawBodyBytes.byteLength === 0 || rawBodyBytes.byteLength > 256_000) {
    res.status(400).json({ success: false, error: 'Invalid webhook payload' });
    return;
  }

  const svixId = String(req.headers['svix-id'] || req.headers['webhook-id'] || '').trim();
  const svixTimestamp = String(
    req.headers['svix-timestamp'] || req.headers['webhook-timestamp'] || ''
  ).trim();
  const svixSignature = String(
    req.headers['svix-signature'] || req.headers['webhook-signature'] || ''
  ).trim();
  const sharedHeaderSecret = String(req.headers['x-webhook-secret'] || '').trim();

  let verified = false;
  let failureReason = 'missing_headers';
  if (svixId && svixTimestamp && svixSignature) {
    for (const secret of candidateSecrets) {
      const check = verifySvixSignatureNode({
        secret,
        svixId,
        svixTimestamp,
        svixSignature,
        rawBodyBytes,
      });
      if (check.ok) {
        verified = true;
        break;
      }
      failureReason = check.reason;
    }
  } else if (sharedHeaderSecret) {
    const a = Buffer.from(sharedHeaderSecret, 'utf8');
    for (const secret of candidateSecrets) {
      const b = Buffer.from(secret, 'utf8');
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        verified = true;
        break;
      }
    }
    if (!verified) failureReason = 'signature_mismatch';
  }

  if (!verified) {
    console.warn('[EmailWebhook] rejected 401', {
      reason: failureReason,
      hasSvixId: Boolean(svixId),
      hasSvixTimestamp: Boolean(svixTimestamp),
      hasSvixSignature: Boolean(svixSignature),
      secretsConfigured: candidateSecrets.length,
    });
    res.status(401).json({ success: false, error: 'Invalid webhook signature' });
    return;
  }

  const payload = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>;
  const eventType = String(payload?.type || 'unknown').trim().slice(0, 80);
  const data = (payload?.data && typeof payload.data === 'object' ? payload.data : {}) as Record<string, any>;
  const providerMessageId = String(data?.email_id || data?.id || '').trim().slice(0, 120);
  const recipientsRaw = Array.isArray(data?.to) ? data.to : data?.to ? [data.to] : [];
  const primaryRecipient = String(recipientsRaw[0] || data?.email || '').trim().slice(0, 254);
  const maskedRecipient = maskEmailForLog(primaryRecipient);
  const eventId = (svixId || `${eventType}:${providerMessageId || Date.now()}`).slice(0, 160);
  const clientIp = sanitizeRecordedIp(extractClientIp(req));

  if (processedEmailWebhookIdsExpress.has(eventId)) {
    res.json({ success: true, duplicate: true, eventId });
    return;
  }

  if (!hasServiceRoleKey) {
    console.error('[EmailWebhook] persist failed: SUPABASE_SERVICE_ROLE_KEY missing', {
      eventId,
      eventType,
    });
    res.status(500).json({ success: false, error: 'Webhook persistence unavailable' });
    return;
  }

  let isDuplicate = false;
  try {
    const { data: existingRows, error: selectError } = await supabaseServer
      .from('email_webhook_events')
      .select('id')
      .eq('provider_event_id', eventId)
      .limit(1);

    if (selectError) {
      console.error('[EmailWebhook] DB select failed', {
        code: selectError.code || null,
        message: String(selectError.message || '').slice(0, 200),
        eventId,
        eventType,
      });
      res.status(500).json({ success: false, error: 'Failed to persist webhook event' });
      return;
    }

    if (Array.isArray(existingRows) && existingRows.length > 0) {
      isDuplicate = true;
    } else {
      const { error: insertError } = await supabaseServer
        .from('email_webhook_events')
        .insert({
          provider: 'resend',
          provider_event_id: eventId,
          event_type: eventType,
          recipient_email: primaryRecipient || null,
          payload,
          request_ip: clientIp && clientIp !== 'unknown' ? clientIp : null,
        });

      if (insertError) {
        if (insertError.code === '23505') {
          isDuplicate = true;
        } else {
          console.error('[EmailWebhook] DB insert failed', {
            code: insertError.code || null,
            message: String(insertError.message || '').slice(0, 200),
            eventId,
            eventType,
          });
          res.status(500).json({ success: false, error: 'Failed to persist webhook event' });
          return;
        }
      }
    }
  } catch (err: any) {
    console.error('[EmailWebhook] DB insert exception', {
      message: String(err?.message || 'unknown').slice(0, 180),
      eventId,
      eventType,
    });
    res.status(500).json({ success: false, error: 'Failed to persist webhook event' });
    return;
  }

  if (processedEmailWebhookIdsExpress.size >= MAX_PROCESSED_EMAIL_WEBHOOK_IDS) {
    const firstKey = processedEmailWebhookIdsExpress.values().next().value;
    if (firstKey !== undefined) processedEmailWebhookIdsExpress.delete(firstKey);
  }
  processedEmailWebhookIdsExpress.add(eventId);

  console.info('[EmailWebhook] processed', {
    eventId,
    eventType,
    duplicate: isDuplicate,
    providerMessageId: providerMessageId || null,
    recipient: maskedRecipient,
  });

  res.json({ success: true, duplicate: isDuplicate, eventId });
});

// Invoice Verification Endpoint (Requires unguessable QR token OR authenticated owner/admin; returns minimal authenticity info publicly)
app.get('/api/invoices/verify/:invoiceId', async (req: Request, res: Response) => {
  try {
    const rawParam = String(req.params.invoiceId || '').trim();
    const cleanOrderNumber = rawParam
      .replace(/^#/, '')
      .replace(/^INV-/i, '')
      .trim();
    const token = String(req.query.token || '').trim();

    if (!cleanOrderNumber) {
      res.status(400).json({ success: false, error: 'ইনভয়েস নম্বর প্রদান করুন।' });
      return;
    }

    // Check optional authenticated caller
    let authUserId: string | null = null;
    let isCallerAdmin = false;
    const authHeader = String(req.headers.authorization || '');
    const jwt = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (jwt) {
      try {
        const { data: userData } = await supabase.auth.getUser(jwt);
        if (userData?.user?.id) {
          authUserId = userData.user.id;
          const userEmail = String(userData.user.email || '').toLowerCase();
          if (userData.user.email_confirmed_at) {
            if (userEmail === 'bexobuilder@gmail.com' || userEmail === 'bexobd@gmail.com') {
              isCallerAdmin = true;
            } else if (hasServiceRoleKey) {
              const { data: prof } = await supabaseServer
                .from('profiles')
                .select('role, account_status')
                .eq('id', authUserId)
                .maybeSingle();
              if (prof?.role === 'admin' && (prof.account_status || 'active') === 'active') {
                isCallerAdmin = true;
              }
            }
          }
        }
      } catch {
        // Invalid/expired token treated as anonymous
      }
    }

    if (!token && !authUserId) {
      res.status(401).json({
        success: false,
        error: 'ইনভয়েস যাচাই করতে QR কোডের টোকেন অথবা অ্যাকাউন্ট লগইন প্রয়োজন।'
      });
      return;
    }

    // 1. Try read-only SECURITY DEFINER RPC (with token & optional user JWT)
    if (token) {
      const { data: rpcRows, error: rpcErr } = await supabase.rpc('verify_invoice_public', {
        p_invoice_number: rawParam,
        p_token: token
      });

      if (!rpcErr && Array.isArray(rpcRows)) {
        if (rpcRows.length === 0) {
          res.status(404).json({ success: false, notFound: true, error: 'ইনভয়েস বা ভেরিফিকেশন টোকেন সঠিক নয়।' });
          return;
        }
        const row = rpcRows[0];
        res.json({
          success: true,
          invoice: {
            invoice_number: row.invoice_number,
            order_number: row.order_number,
            order_status: row.order_status,
            payment_status: row.payment_status,
            created_at: row.created_at,
            shop_name: row.shop_name || 'Verified Online Shop',
            is_verified: Boolean(row.is_verified ?? true)
          }
        });
        return;
      }
    }

    // 2. Service-role verified path (enforces strict verification_token OR owner/admin authorization)
    if (hasServiceRoleKey) {
      const { data: orderRow, error: orderErr } = await supabaseServer
        .from('orders')
        .select('order_number, user_id, verification_token, order_status, delivery_status, payment_status, advance_delivery_charge, product_subtotal, delivery_charge, total_amount, created_at')
        .eq('order_number', cleanOrderNumber)
        .maybeSingle();

      if (orderErr) {
        res.status(500).json({ success: false, error: orderErr.message });
        return;
      }

      if (!orderRow) {
        res.status(404).json({ success: false, notFound: true, error: 'ইনভয়েসটি পাওয়া যায়নি।' });
        return;
      }

      const isOwnerOrAdmin = Boolean(authUserId && (orderRow.user_id === authUserId || isCallerAdmin));
      const hasValidToken = Boolean(token && orderRow.verification_token && orderRow.verification_token === token);

      if (!isOwnerOrAdmin && !hasValidToken) {
        res.status(403).json({
          success: false,
          error: 'এই ইনভয়েস যাচাইয়ের বৈধ টোকেন বা অনুমতি নেই।'
        });
        return;
      }

      let shopName = 'Verified Online Shop';
      if (orderRow.user_id) {
        const { data: prof } = await supabaseServer
          .from('profiles')
          .select('business_name, personal_name')
          .eq('id', orderRow.user_id)
          .maybeSingle();
        shopName = (prof?.business_name || prof?.personal_name || '').trim() || shopName;
      }

      if (isOwnerOrAdmin) {
        res.json({
          success: true,
          invoice: {
            invoice_number: `INV-${orderRow.order_number}`,
            order_number: orderRow.order_number,
            order_status: orderRow.order_status || 'Pending',
            delivery_status: orderRow.delivery_status || 'Not Processed',
            payment_status: orderRow.payment_status || 'Pending',
            advance_delivery_charge: Boolean(orderRow.advance_delivery_charge),
            product_subtotal: Number(orderRow.product_subtotal) || 0,
            delivery_charge: Number(orderRow.delivery_charge) || 0,
            total_amount: Number(orderRow.total_amount) || 0,
            created_at: orderRow.created_at,
            shop_name: shopName,
            is_verified: true
          }
        });
        return;
      }

      // Anonymous token caller receives minimal authenticity fields ONLY
      res.json({
        success: true,
        invoice: {
          invoice_number: `INV-${orderRow.order_number}`,
          order_number: orderRow.order_number,
          order_status: orderRow.order_status || 'Pending',
          payment_status: orderRow.payment_status || 'Pending',
          created_at: orderRow.created_at,
          shop_name: shopName,
          is_verified: true
        }
      });
      return;
    }

    // 3. Authenticated caller RLS-scoped fallback when service role key & RPC are not active yet
    if (jwt && authUserId) {
      const userClient = getAdminSupabaseClient(jwt);
      const { data: orderRow, error: orderErr } = await userClient
        .from('orders')
        .select('order_number, user_id, order_status, delivery_status, payment_status, advance_delivery_charge, product_subtotal, delivery_charge, total_amount, created_at')
        .eq('order_number', cleanOrderNumber)
        .maybeSingle();

      if (!orderErr && orderRow) {
        let shopName = 'Verified Online Shop';
        if (orderRow.user_id) {
          const { data: prof } = await userClient
            .from('profiles')
            .select('business_name, personal_name')
            .eq('id', orderRow.user_id)
            .maybeSingle();
          shopName = (prof?.business_name || prof?.personal_name || '').trim() || shopName;
        }
        res.json({
          success: true,
          invoice: {
            invoice_number: `INV-${orderRow.order_number}`,
            order_number: orderRow.order_number,
            order_status: orderRow.order_status || 'Pending',
            delivery_status: orderRow.delivery_status || 'Not Processed',
            payment_status: orderRow.payment_status || 'Pending',
            advance_delivery_charge: Boolean(orderRow.advance_delivery_charge),
            product_subtotal: Number(orderRow.product_subtotal) || 0,
            delivery_charge: Number(orderRow.delivery_charge) || 0,
            total_amount: Number(orderRow.total_amount) || 0,
            created_at: orderRow.created_at,
            shop_name: shopName,
            is_verified: true
          }
        });
        return;
      }
    }

    // 4. Neither RPC nor service role key available yet
    res.status(503).json({
      success: false,
      requiresVerificationRpc: true,
      error: 'Public verification RPC is not active yet.'
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message || 'Verification failed' });
  }
});

// -----------------------------------------------------------------------------
// PERCEPTUAL VISUAL PRODUCT SEARCH ENGINE (/api/products/visual-search)
// Reads precomputed fingerprints from product_visual_hashes or Storage snapshot
// and fetches full product rows only for the top <=16 matches.
// -----------------------------------------------------------------------------
interface IndexedVisualProduct {
  id: string;
  imageUrl: string;
  gallery?: string[];
  fingerprint: VisualFingerprint | null;
  searchText: string;
  imageTokens: string;
}

interface VisualIndexCacheState {
  items: IndexedVisualProduct[];
  expiresAt: number;
}

const VISUAL_SNAPSHOT_BUCKET = 'site-assets';
const VISUAL_SNAPSHOT_PATH = 'visual-search-index-v1.json';
const VISUAL_DISK_CACHE_PATH = path.join('/tmp', 'bexo-visual-index-v1.json');
let visualIndexCache: VisualIndexCacheState | null = null;
let pendingVisualIndexPromise: Promise<IndexedVisualProduct[]> | null = null;
let visualHashesTableUnavailable = false;
let visualHashesRetryAfter = 0;
let visualWarmupInProgress = false;
const visualFingerprintMemory = new Map<string, VisualFingerprint>();
const visualFingerprintByUrl = new Map<string, VisualFingerprint>();

function extractImageUrlTokens(imageUrl: string, gallery?: unknown): string {
  const urls: string[] = [];
  if (imageUrl) urls.push(String(imageUrl));
  if (Array.isArray(gallery)) {
    for (const g of gallery.slice(0, 6)) {
      if (typeof g === 'string' && g.trim()) urls.push(g.trim());
    }
  }
  const parts: string[] = [];
  for (const rawUrl of urls) {
    const clean = rawUrl.split('?')[0].toLowerCase();
    parts.push(clean);
    const segs = clean.split('/').filter(Boolean);
    const file = segs[segs.length - 1] || '';
    if (file) {
      parts.push(file);
      parts.push(file.replace(/\.[^/.]+$/, ''));
    }
  }
  return Array.from(new Set(parts)).join(' ');
}

function hydrateVisualMemoryFromDiskCache(): void {
  if (visualFingerprintMemory.size > 0) return;
  try {
    if (!fs.existsSync(VISUAL_DISK_CACHE_PATH)) return;
    const raw = fs.readFileSync(VISUAL_DISK_CACHE_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    const entries = Array.isArray(parsed?.entries) ? parsed.entries : [];
    for (const row of entries) {
      const fp = decodeVisualFingerprintRow(row);
      if (!fp || !row?.id || !row?.image_url) continue;
      visualFingerprintMemory.set(`${row.id}::${row.image_url}`, fp);
      visualFingerprintByUrl.set(String(row.image_url), fp);
    }
  } catch {
    // Ignore corrupt local cache
  }
}

function flushVisualMemoryToDiskCache(items: IndexedVisualProduct[]): void {
  try {
    const entries: SerializedVisualEntry[] = [];
    for (const item of items) {
      const fp =
        item.fingerprint ||
        visualFingerprintMemory.get(`${item.id}::${item.imageUrl}`) ||
        visualFingerprintByUrl.get(item.imageUrl);
      if (!fp) continue;
      entries.push({
        id: item.id,
        image_url: item.imageUrl,
        dhash_b64: Buffer.from(fp.dhash).toString('base64'),
        center_dhash_b64: Buffer.from(fp.centerDhash).toString('base64'),
        grid_rgb_b64: Buffer.from(fp.gridRgb).toString('base64'),
        center_rgb_b64: Buffer.from(fp.centerRgb).toString('base64'),
        hue_hist: Array.from(fp.hueHist, (v) => Math.round(v * 10000) / 10000),
        search_text: item.searchText,
        image_tokens: item.imageTokens,
      });
    }
    if (entries.length > 0) {
      fs.writeFileSync(
        VISUAL_DISK_CACHE_PATH,
        JSON.stringify({ updatedAt: new Date().toISOString(), entries }),
        'utf-8'
      );
    }
  } catch {
    // Disk cache write is best-effort
  }
}

async function fingerprintBatchWithConcurrency(
  targets: IndexedVisualProduct[],
  concurrency = 20,
  budgetMs = 3500
): Promise<number> {
  if (targets.length === 0) return 0;
  const startedAt = Date.now();
  let cursor = 0;
  let computed = 0;

  const worker = async () => {
    while (cursor < targets.length) {
      if (budgetMs > 0 && Date.now() - startedAt > budgetMs) break;
      const idx = cursor++;
      const entry = targets[idx];
      if (!entry || entry.fingerprint) continue;
      const memKey = `${entry.id}::${entry.imageUrl}`;
      const cached = visualFingerprintMemory.get(memKey) || visualFingerprintByUrl.get(entry.imageUrl);
      if (cached) {
        entry.fingerprint = cached;
        visualFingerprintMemory.set(memKey, cached);
        continue;
      }
      const fp = await fetchProductVisualFingerprint(entry.imageUrl);
      if (fp) {
        entry.fingerprint = fp;
        visualFingerprintMemory.set(memKey, fp);
        visualFingerprintByUrl.set(entry.imageUrl, fp);
        computed++;
      }
    }
  };

  const workers = Array.from({ length: Math.min(concurrency, targets.length) }, () => worker());
  await Promise.all(workers);
  return computed;
}

function scheduleBackgroundVisualWarmup(items: IndexedVisualProduct[]): void {
  if (visualWarmupInProgress || items.length === 0) return;
  const missing = items.filter((item) => !item.fingerprint && /^https?:\/\//i.test(item.imageUrl));
  if (missing.length === 0) return;

  visualWarmupInProgress = true;
  void (async () => {
    try {
      const maxPerPass = 1200;
      const targetList = missing.slice(0, maxPerPass);
      const chunkSize = 40;
      for (let i = 0; i < targetList.length; i += chunkSize) {
        const chunk = targetList.slice(i, i + chunkSize);
        await fingerprintBatchWithConcurrency(chunk, 4, 0);
        if ((i + chunkSize) % 240 === 0 || i + chunkSize >= targetList.length) {
          flushVisualMemoryToDiskCache(items);
        }
        await new Promise((r) => setTimeout(r, 120));
      }
      if (hasServiceRoleKey) {
        const serialized: SerializedVisualEntry[] = [];
        for (const item of items) {
          if (!item.fingerprint) continue;
          serialized.push({
            id: item.id,
            image_url: item.imageUrl,
            dhash_b64: Buffer.from(item.fingerprint.dhash).toString('base64'),
            center_dhash_b64: Buffer.from(item.fingerprint.centerDhash).toString('base64'),
            grid_rgb_b64: Buffer.from(item.fingerprint.gridRgb).toString('base64'),
            center_rgb_b64: Buffer.from(item.fingerprint.centerRgb).toString('base64'),
            hue_hist: Array.from(item.fingerprint.hueHist, (v) => Math.round(v * 10000) / 10000),
            search_text: item.searchText,
            image_tokens: item.imageTokens,
          });
        }
        if (serialized.length > 0) {
          void persistVisualSnapshotToStorage(serialized);
        }
      }
    } catch (err) {
      console.warn('[VisualSearch] Background warmup notice:', err);
    } finally {
      visualWarmupInProgress = false;
    }
  })();
}

async function loadActiveCatalogForVisualIndex(): Promise<IndexedVisualProduct[]> {
  hydrateVisualMemoryFromDiskCache();
  const { map: categoryMap } = await getCategoryDictionary().catch(() => ({ map: {} as Record<string, any> }));
  const indexed: IndexedVisualProduct[] = [];
  const pageSize = 1000;

  // Fetch total count once so pages can load concurrently instead of 10+ serial round trips
  const countRes = await supabase
    .from('products')
    .select('id', { count: 'exact', head: true })
    .eq('is_active', true)
    .neq('slug', 'freelance_service');

  const estimatedTotal = Math.min(25000, Math.max(pageSize, Number(countRes.count) || 10000));
  const offsets: number[] = [];
  for (let off = 0; off < estimatedTotal; off += pageSize) {
    offsets.push(off);
  }

  const batchSize = 4;
  for (let i = 0; i < offsets.length; i += batchSize) {
    const batch = offsets.slice(i, i + batchSize);
    const results = await Promise.all(
      batch.map((offset) =>
        supabase
          .from('products')
          .select('id, name, slug, code, category_id, category_name, image_url, gallery')
          .eq('is_active', true)
          .neq('slug', 'freelance_service')
          .order('sort_order', { ascending: false })
          .order('created_at', { ascending: false })
          .order('id', { ascending: true })
          .range(offset, offset + pageSize - 1)
      )
    );

    let sawShortPage = false;
    for (const { data, error } of results) {
      if (error || !Array.isArray(data) || data.length === 0) {
        sawShortPage = true;
        continue;
      }
      if (data.length < pageSize) {
        sawShortPage = true;
      }
      for (const row of data) {
        const pid = String(row.id || '').trim();
        const url = String(row.image_url || '').trim();
        if (!pid || !url) continue;
        const catInfo = row.category_id ? categoryMap[String(row.category_id)] : null;
        const searchText = [
          row.name,
          row.code,
          row.slug,
          row.category_name,
          catInfo?.name,
          catInfo?.slug,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        const memFp = visualFingerprintMemory.get(`${pid}::${url}`) || null;
        indexed.push({
          id: pid,
          imageUrl: url,
          gallery: Array.isArray(row.gallery) ? row.gallery.filter((g: any) => typeof g === 'string' && g.trim()) : [],
          fingerprint: memFp,
          searchText,
          imageTokens: extractImageUrlTokens(url, row.gallery),
        });
      }
    }
    if (sawShortPage) break;
  }

  return indexed;
}

async function syncProductVisualHash(params: {
  productId: string;
  imageUrl: string;
  searchText?: string;
  dbClient?: any;
}): Promise<boolean> {
  const productId = String(params.productId || '').trim();
  const imageUrl = String(params.imageUrl || '').trim();
  if (!productId || !/^https?:\/\//i.test(imageUrl)) return false;

  try {
    const fp = await fetchProductVisualFingerprint(imageUrl);
    if (!fp) return false;

    visualFingerprintMemory.set(`${productId}::${imageUrl}`, fp);
    const searchText = String(params.searchText || '').trim().toLowerCase();
    const record = buildVisualHashRecord(productId, imageUrl, fp, searchText);

    // Patch warm in-memory visual index immediately
    if (visualIndexCache && Array.isArray(visualIndexCache.items)) {
      const nextEntry: IndexedVisualProduct = {
        id: productId,
        imageUrl,
        fingerprint: fp,
        searchText: record.search_text,
        imageTokens: record.image_tokens,
      };
      const idx = visualIndexCache.items.findIndex((item) => item.id === productId);
      if (idx >= 0) {
        visualIndexCache.items[idx] = nextEntry;
      } else {
        visualIndexCache.items.unshift(nextEntry);
      }
      flushVisualMemoryToDiskCache(visualIndexCache.items);
    }

    if (visualHashesTableUnavailable && Date.now() < visualHashesRetryAfter) return true;

    const client = params.dbClient || (hasServiceRoleKey ? supabaseServer : supabase);
    const { error } = await client
      .from('product_visual_hashes')
      .upsert(record, { onConflict: 'product_id' });

    if (error) {
      const code = String(error.code || '');
      if (code === '42P01' || code === 'PGRST205') {
        visualHashesTableUnavailable = true;
        visualHashesRetryAfter = Date.now() + 2 * 60 * 1000;
      }
      return true;
    }
    visualHashesTableUnavailable = false;

    return true;
  } catch {
    return false;
  }
}

const POPCOUNT_TABLE = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  let c = 0;
  let v = i;
  while (v) {
    c += v & 1;
    v >>= 1;
  }
  POPCOUNT_TABLE[i] = c;
}

function dhashSimilarity(a: Uint8Array, b: Uint8Array): number {
  let diffBits = 0;
  for (let i = 0; i < 8; i++) {
    diffBits += POPCOUNT_TABLE[a[i] ^ b[i]];
  }
  return 1 - diffBits / 64;
}

function rgbGridSimilarity(a: Uint8Array, b: Uint8Array): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let totalDiff = 0;
  for (let i = 0; i < len; i++) {
    totalDiff += Math.abs(a[i] - b[i]);
  }
  return 1 - totalDiff / (len * 255);
}

function cosineSim(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return Math.max(0, Math.min(1, dot));
}

function serverResolveDuplicateBatchSkus(items: any[]): any[] {
  if (!Array.isArray(items) || items.length === 0) return items;
  const bnMap: Record<string, string> = { '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4', '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9' };
  const norm = (raw: any) => String(raw || '').trim().replace(/^#/, '').replace(/[০-৯]/g, (d) => bnMap[d] || d);

  const groups = new Map<string, any[]>();
  const used = new Set<string>();
  for (const item of items) {
    const clean = norm(item.code);
    const upper = clean.toUpperCase();
    if (!upper) continue;
    used.add(upper);
    const arr = groups.get(upper) || [];
    arr.push(item);
    groups.set(upper, arr);
  }

  const resolved = new Map<string, string>();
  for (const group of groups.values()) {
    if (group.length <= 1) continue;
    const sorted = [...group].sort((a, b) => {
      const tDiff = new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime();
      if (tDiff !== 0) return tDiff;
      const sDiff = (b.sort_order ?? 0) - (a.sort_order ?? 0);
      if (sDiff !== 0) return sDiff;
      return String(a.id).localeCompare(String(b.id));
    });
    const first = norm(sorted[0].code);
    resolved.set(sorted[0].id, first);
    let prev = first;
    for (let i = 1; i < sorted.length; i++) {
      const m = prev.match(/^(.*?)(\d+)$/);
      let nextCode = '';
      if (m) {
        const prefix = m[1];
        let n = Number(m[2]) + 1;
        const pad = Math.max(m[2].length, String(n).length);
        nextCode = `${prefix}${String(n).padStart(pad, '0')}`;
        while (used.has(nextCode.toUpperCase())) {
          n += 1;
          nextCode = `${prefix}${String(n).padStart(pad, '0')}`;
        }
      } else {
        let s = 2;
        nextCode = `${prev || 'PRD'}-${s}`;
        while (used.has(nextCode.toUpperCase())) {
          s += 1;
          nextCode = `${prev || 'PRD'}-${s}`;
        }
      }
      used.add(nextCode.toUpperCase());
      resolved.set(sorted[i].id, nextCode);
      prev = nextCode;
    }
  }

  return items.map((item) => (resolved.has(item.id) ? { ...item, code: resolved.get(item.id)! } : item));
}

async function loadVisualSnapshotFromStorage(): Promise<IndexedVisualProduct[] | null> {
  try {
    const publicSnapUrl = `${supabaseUrl}/storage/v1/object/public/${VISUAL_SNAPSHOT_BUCKET}/${VISUAL_SNAPSHOT_PATH}`;
    const resp = await fetch(publicSnapUrl, { signal: AbortSignal.timeout(3500) });
    if (!resp.ok) return null;
    const payload = await resp.json().catch(() => null);
    const entries = Array.isArray(payload?.entries) ? payload.entries : [];
    if (entries.length === 0) return null;

    const indexed: IndexedVisualProduct[] = [];
    for (const row of entries) {
      const fp = decodeVisualFingerprintRow(row);
      if (!fp || !row?.id) continue;
      indexed.push({
        id: String(row.id),
        imageUrl: String(row.image_url || ''),
        fingerprint: fp,
        searchText: String(row.search_text || '').toLowerCase(),
        imageTokens: String(row.image_tokens || '').toLowerCase(),
      });
    }
    return indexed.length > 0 ? indexed : null;
  } catch {
    return null;
  }
}

async function persistVisualSnapshotToStorage(entries: SerializedVisualEntry[]): Promise<void> {
  if (!hasServiceRoleKey || entries.length === 0) return;
  try {
    const buf = Buffer.from(JSON.stringify({ updatedAt: new Date().toISOString(), entries }), 'utf-8');
    await supabaseServer.storage.from(VISUAL_SNAPSHOT_BUCKET).upload(VISUAL_SNAPSHOT_PATH, buf, {
      contentType: 'application/json',
      upsert: true,
      cacheControl: '1800',
    });
  } catch {
    // Snapshot write is best-effort
  }
}

async function getOrBuildVisualIndex(forceRefresh = false): Promise<IndexedVisualProduct[]> {
  const now = Date.now();
  if (!forceRefresh && visualIndexCache && visualIndexCache.expiresAt > now && visualIndexCache.items.length > 0) {
    return visualIndexCache.items;
  }
  if (pendingVisualIndexPromise) {
    return pendingVisualIndexPromise;
  }

  pendingVisualIndexPromise = (async () => {
    try {
      // 1. Cold-start fast path: JSON snapshot from Storage if available
      if (!forceRefresh) {
        const snapshotItems = await loadVisualSnapshotFromStorage();
        if (snapshotItems && snapshotItems.length > 0) {
          visualIndexCache = {
            items: snapshotItems,
            expiresAt: Date.now() + 30 * 60 * 1000,
          };
          return snapshotItems;
        }
      }

      // 2. Read precomputed perceptual hashes from product_visual_hashes if table exists
      const indexedFromTable: IndexedVisualProduct[] = [];
      const serializedForSnapshot: SerializedVisualEntry[] = [];
      if (!visualHashesTableUnavailable || Date.now() >= visualHashesRetryAfter) {
        const pageSize = 1000;
        let offset = 0;

        while (true) {
          const { data: hashRows, error: hashErr } = await supabase
            .from('product_visual_hashes')
            .select('product_id, image_url, dhash_b64, center_dhash_b64, grid_rgb_b64, center_rgb_b64, hue_hist, search_text, image_tokens')
            .order('product_id', { ascending: true })
            .range(offset, offset + pageSize - 1);

          if (hashErr) {
            const errCode = String(hashErr.code || '');
            if (errCode === '42P01' || errCode === 'PGRST205') {
              visualHashesTableUnavailable = true;
              visualHashesRetryAfter = Date.now() + 2 * 60 * 1000;
            }
            break;
          }
          visualHashesTableUnavailable = false;

          if (!hashRows || hashRows.length === 0) break;

          for (const row of hashRows) {
            const url = String(row.image_url || '').trim();
            const pid = String(row.product_id || '').trim();
            if (!pid || !url) continue;
            const fp = decodeVisualFingerprintRow(row);
            if (!fp) continue;

            const searchText = String(row.search_text || '').toLowerCase();
            const imageTokens = String(row.image_tokens || url).toLowerCase();
            visualFingerprintMemory.set(`${pid}::${url}`, fp);

            indexedFromTable.push({
              id: pid,
              imageUrl: url,
              fingerprint: fp,
              searchText,
              imageTokens,
            });
            serializedForSnapshot.push({
              id: pid,
              image_url: url,
              dhash_b64: String(row.dhash_b64),
              center_dhash_b64: String(row.center_dhash_b64),
              grid_rgb_b64: String(row.grid_rgb_b64),
              center_rgb_b64: String(row.center_rgb_b64),
              hue_hist: Array.isArray(row.hue_hist) ? row.hue_hist : [],
              search_text: searchText,
              image_tokens: imageTokens,
            });
          }

          if (hashRows.length < pageSize) break;
          offset += pageSize;
        }
      }

      if (indexedFromTable.length > 0) {
        if (hasServiceRoleKey && serializedForSnapshot.length > 0) {
          void persistVisualSnapshotToStorage(serializedForSnapshot);
        }
        visualIndexCache = {
          items: indexedFromTable,
          expiresAt: Date.now() + 30 * 60 * 1000,
        };
        return indexedFromTable;
      }

      // 3. Fallback when product_visual_hashes / snapshot are absent:
      // Load active catalog manifest once (slim columns) + hydrate cached disk/memory fingerprints + warm progressively
      const catalogIndex = await loadActiveCatalogForVisualIndex();
      visualIndexCache = {
        items: catalogIndex,
        expiresAt: Date.now() + 30 * 60 * 1000,
      };
      scheduleBackgroundVisualWarmup(catalogIndex);
      return catalogIndex;
    } catch (err) {
      console.error('[VisualSearch] Index load warning:', err);
      return visualIndexCache?.items || [];
    } finally {
      pendingVisualIndexPromise = null;
    }
  })();

  return pendingVisualIndexPromise;
}

app.post('/api/admin/visual-search/rebuild', requireAdminAuth, async (_req: Request, res: Response) => {
  try {
    const items = await getOrBuildVisualIndex(true);
    res.json({ success: true, indexedCount: items.length });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to rebuild visual index' });
  }
});

function isSyntheticDemoNameOrText(value?: string | null): boolean {
  const s = String(value || '').trim();
  if (!s) return false;
  if (/^(test|demo)(\s+user|\s+order|\s+customer|\s*#?\d*)$/i.test(s)) return true;
  if (/\[demo\]|demo_test|test_order|test ticket/i.test(s)) return true;
  if (/\uFFFD{2,}/.test(s)) return true;
  // Detect obvious keyboard-mash gibberish (single ASCII word >= 5 chars with 5+ consonants or 4+ identical chars or qwerty runs)
  const lower = s.toLowerCase();
  if (/^[a-z]{5,}$/.test(lower)) {
    if (/(.)\1{3,}/.test(lower)) return true;
    if (/[bcdfghjklmnpqrstvwxyz]{5,}/.test(lower)) return true;
    if (/^(asdf|qwer|zxcv|hjkl|yuio|dfgh|fghj|vbnm)/.test(lower)) return true;
  }
  return false;
}

app.post('/api/admin/cleanup-demo-data', requireAdminAuth, async (req: Request, res: Response) => {
  const adminToken = (req as any).adminToken;
  const db = hasServiceRoleKey ? supabaseServer : getAdminSupabaseClient(adminToken);

  try {
    let deletedOrders = 0;
    let deletedTickets = 0;

    // 1. Inspect orders and delete ONLY synthetic/demo test rows (never real customer orders)
    const { data: orderRows, error: ordReadErr } = await db
      .from('orders')
      .select('id, order_number, customer_name, delivery_address, notes')
      .limit(2000);

    if (ordReadErr) throw ordReadErr;

    const demoOrderIds = (orderRows || [])
      .filter((row: any) => {
        const orderNum = String(row.order_number || '').trim();
        const custName = String(row.customer_name || '').trim();
        const metaText = `${row.delivery_address || ''} ${row.notes || ''}`.trim();
        if (/^(TEST|DEMO)[-_0-9]?/i.test(orderNum) && isSyntheticDemoNameOrText(custName || 'test')) {
          return true;
        }
        if (/\[demo\]|demo_test|test_order/i.test(metaText)) return true;
        return isSyntheticDemoNameOrText(custName);
      })
      .map((row: any) => row.id)
      .filter(Boolean);

    if (demoOrderIds.length > 0) {
      await db.from('order_items').delete().in('order_id', demoOrderIds);
      const { error: ordDelErr } = await db.from('orders').delete().in('id', demoOrderIds);
      if (ordDelErr) throw ordDelErr;
      deletedOrders = demoOrderIds.length;
    }

    // 2. Inspect support_tickets and delete synthetic/garbled test tickets
    const { data: ticketRows, error: tktReadErr } = await db
      .from('support_tickets')
      .select('id, subject, message')
      .limit(1000);

    if (!tktReadErr && Array.isArray(ticketRows)) {
      const demoTicketIds = ticketRows
        .filter((t: any) => {
          const subj = String(t.subject || '').trim();
          const msg = String(t.message || '').trim();
          return (
            isSyntheticDemoNameOrText(subj) ||
            isSyntheticDemoNameOrText(msg) ||
            /^test(\s|$)/i.test(subj)
          );
        })
        .map((t: any) => t.id)
        .filter(Boolean);

      if (demoTicketIds.length > 0) {
        const { error: tktDelErr } = await db.from('support_tickets').delete().in('id', demoTicketIds);
        if (tktDelErr) throw tktDelErr;
        deletedTickets = demoTicketIds.length;
      }
    }

    res.json({
      success: true,
      deletedOrders,
      deletedTickets
    });
  } catch (err: any) {
    console.error('[CleanupDemoData] Error:', err);
    res.status(500).json({
      success: false,
      error: err?.message || 'ডেমো ডেটা পরিষ্কার করতে ব্যর্থ হয়েছে।'
    });
  }
});

app.post('/api/products/visual-search', async (req: Request, res: Response) => {
  try {
    const clientIp = req.ip || req.socket?.remoteAddress || 'unknown';
    const rateStatus = checkRateLimit(`visual_ip:${clientIp}`, 25);
    if (!rateStatus.allowed) {
      res.status(429).json({ success: false, error: 'অনেকবার ইমেজ সার্চ করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' });
      return;
    }

    const rawImageData = String(req.body?.imageData || '').trim();
    const rawClientFp = req.body?.queryFingerprint && typeof req.body.queryFingerprint === 'object'
      ? req.body.queryFingerprint
      : null;
    const keyword = String(req.body?.keyword || '').trim().slice(0, 120).toLowerCase();
    const fileName = String(req.body?.fileName || '').trim().slice(0, 120).toLowerCase();

    if (!rawImageData && !rawClientFp) {
      res.status(400).json({ success: false, error: 'অনুগ্রহ করে প্রোডাক্টের একটি ছবি আপলোড করুন।' });
      return;
    }

    let queryFpPromise: Promise<VisualFingerprint | null>;
    if (rawImageData) {
      const base64Clean = rawImageData.replace(/^data:image\/[a-z0-9+.-]+;base64,/i, '');
      const imgBuffer = Buffer.from(base64Clean, 'base64');
      if (imgBuffer.length < 32 || imgBuffer.length > 6 * 1024 * 1024) {
        if (!rawClientFp) {
          res.status(400).json({ success: false, error: 'ছবিটি পড়া যায়নি বা সাইজ ৬ মেগাবাইটের বেশি। সঠিক JPG/PNG/WEBP ছবি দিন।' });
          return;
        }
        queryFpPromise = Promise.resolve(decodeVisualFingerprintRow(rawClientFp));
      } else {
        queryFpPromise = computeVisualFingerprintFromBuffer(imgBuffer).then(
          (fp) => fp || (rawClientFp ? decodeVisualFingerprintRow(rawClientFp) : null)
        );
      }
    } else {
      queryFpPromise = Promise.resolve(decodeVisualFingerprintRow(rawClientFp));
    }

    const [queryFp, index] = await Promise.all([
      queryFpPromise,
      getOrBuildVisualIndex()
    ]);

    if (!queryFp) {
      res.status(400).json({ success: false, error: 'ছবিটি প্রসেস করা যায়নি। JPG, PNG বা WEBP ছবি ব্যবহার করুন।' });
      return;
    }

    const fileBase = fileName.replace(/\.[^/.]+$/, '').trim();
    const genericFileTokens = new Set([
      'img', 'image', 'photo', 'pic', 'picture', 'screenshot', 'screen', 'shot',
      'whatsapp', 'wa', 'dsc', 'cam', 'camera', 'received', 'fb', 'download',
      'untitled', 'file', 'media', 'pxl', 'mvimg', 'edited', 'copy', 'snap', 'saved'
    ]);
    const fileTokens = fileBase
      .split(/[\s._-]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 4 && !genericFileTokens.has(t));
    const hasExactAssetName = fileBase.length >= 5 && (/[\d]{5,}/.test(fileBase) || fileTokens.length > 0);
    const keywordTokens = keyword.split(/\s+/).filter((t) => t.length >= 2);

    // Reject completely blank/solid-color uploaded images when no text hint is given
    let minVal = 255;
    let maxVal = 0;
    for (let i = 0; i < queryFp.gridRgb.length; i++) {
      const v = queryFp.gridRgb[i];
      if (v < minVal) minVal = v;
      if (v > maxVal) maxVal = v;
    }
    if (maxVal - minVal < 14 && keywordTokens.length === 0 && !hasExactAssetName) {
      res.json({ success: true, count: 0, products: [] });
      return;
    }

    // Pass 1: Synchronously fingerprint filename/keyword candidates & top unhashed items so cold starts work immediately
    const priorityCandidates: IndexedVisualProduct[] = [];
    const seenCandIds = new Set<string>();
    for (const entry of index) {
      if (entry.fingerprint) continue;
      const matchesBase =
        hasExactAssetName &&
        (entry.imageTokens.includes(fileBase) ||
          fileTokens.some(
            (ft) => ft.length >= 4 && (entry.imageTokens.includes(ft) || entry.searchText.includes(ft))
          ));
      const matchesKw = keywordTokens.length > 0 && keywordTokens.some((tk) => entry.searchText.includes(tk));
      if (matchesBase || matchesKw) {
        seenCandIds.add(entry.id);
        priorityCandidates.push(entry);
      }
      if (priorityCandidates.length >= 40) break;
    }

    if (priorityCandidates.length > 0) {
      await fingerprintBatchWithConcurrency(priorityCandidates, 8, 2200);
    }

    const hashedCount = index.reduce((acc, e) => acc + (e.fingerprint ? 1 : 0), 0);
    if (hashedCount < Math.min(index.length, 150)) {
      const starterSlice = index
        .filter((e) => !e.fingerprint && !seenCandIds.has(e.id))
        .slice(0, 60);
      if (starterSlice.length > 0) {
        await fingerprintBatchWithConcurrency(starterSlice, 8, 1800);
      }
      scheduleBackgroundVisualWarmup(index);
    }

    const scored: Array<{ id: string; score: number; dhashMatch: number; hasAssetMatch: boolean; kwHits: number }> = [];
    for (const entry of index) {
      const exactFileHit =
        hasExactAssetName &&
        (entry.imageTokens.includes(fileBase) ||
          (fileTokens.length > 0 &&
            fileTokens.every((ft) => entry.imageTokens.includes(ft) || entry.searchText.includes(ft))));
      const partialFileTokenHit =
        !exactFileHit &&
        fileTokens.some(
          (ft) => ft.length >= 5 && (entry.imageTokens.includes(ft) || entry.searchText.includes(ft))
        );
      const kwHits = keywordTokens.filter((tk) => entry.searchText.includes(tk)).length;

      const fp = entry.fingerprint;
      if (!fp && !exactFileHit && !partialFileTokenHit && kwHits === 0) {
        continue;
      }

      let bestDhash = 0;
      let score = 0;
      if (fp) {
        const fullDhash = dhashSimilarity(queryFp.dhash, fp.dhash);
        const centerDhash = Math.max(
          dhashSimilarity(queryFp.centerDhash, fp.centerDhash),
          dhashSimilarity(queryFp.dhash, fp.centerDhash),
          dhashSimilarity(queryFp.centerDhash, fp.dhash)
        );
        bestDhash = Math.max(fullDhash, centerDhash);
        const rgbFull = rgbGridSimilarity(queryFp.gridRgb, fp.gridRgb);
        const rgbCenter = rgbGridSimilarity(queryFp.centerRgb, fp.centerRgb);
        const hue = cosineSim(queryFp.hueHist, fp.hueHist);
        score = bestDhash * 40 + rgbCenter * 24 + rgbFull * 18 + hue * 18;
      } else {
        // Fallback score when fingerprint couldn't be fetched yet but asset filename/keyword matched
        score = exactFileHit ? 82 : partialFileTokenHit ? 64 : 0;
      }

      if (exactFileHit) score += 45;
      else if (partialFileTokenHit) score += 22;

      if (keywordTokens.length > 0 && kwHits > 0) {
        score += (kwHits / keywordTokens.length) * 32;
      }

      scored.push({
        id: entry.id,
        score: Math.round(score * 10) / 10,
        dhashMatch: Math.round(bestDhash * 100),
        hasAssetMatch: exactFileHit || partialFileTokenHit,
        kwHits,
      });
    }

    scored.sort((a, b) => b.score - a.score);

    // Pick top <=16 matches first, then fetch full product details ONLY for those IDs
    const topMatchIds = scored
      .filter(
        (item) =>
          (item.score >= 70 && item.dhashMatch >= 58) ||
          item.dhashMatch >= 78 ||
          (item.hasAssetMatch && item.score >= 72) ||
          (keywordTokens.length > 0 && item.kwHits > 0 && item.score >= 60)
      )
      .slice(0, 16)
      .map((item) => item.id);

    if (topMatchIds.length === 0) {
      res.json({ success: true, count: 0, products: [] });
      return;
    }

    const [{ map: categoryMap }, matchedRowsRes] = await Promise.all([
      getCategoryDictionary(),
      supabase
        .from('products')
        .select(
          'id, name, slug, code, description, category_id, category_name, image_url, gallery, regular_price, unit, rating, stock_quantity, stock_status, sizes, colors, is_active, is_new, is_boosting, is_top_selling, sort_order, created_at, updated_at'
        )
        .in('id', topMatchIds)
        .eq('is_active', true),
    ]);

    const resolvedRows = serverResolveDuplicateBatchSkus(matchedRowsRes.data || []);
    const byId = new Map<string, any>();
    for (const p of resolvedRows) {
      const formatted = formatCatalogProduct(p, categoryMap);
      byId.set(String(p.id), {
        ...formatted,
        main_category_id: formatted.category_slug?.split('--')[0] || 'general',
        main_category_name: formatted.categories?.name || formatted.category_name || 'সাধারণ',
        subcategory_id: formatted.category_id || 'general',
        subcategory_name: formatted.categories?.name || formatted.category_name || 'সাধারণ',
      });
    }

    const topMatches = topMatchIds
      .map((id) => byId.get(id))
      .filter(Boolean);

    res.json({
      success: true,
      count: topMatches.length,
      products: topMatches
    });
  } catch (err: any) {
    console.error('[VisualSearch] Error:', err);
    res.status(500).json({
      success: false,
      error: err?.message || 'ছবি দিয়ে সার্চ করতে সমস্যা হয়েছে।'
    });
  }
});

// -----------------------------------------------------------------------------
// FRONTEND STATIC / SSR / 404 / DEV SERVER INTEGRATION
// -----------------------------------------------------------------------------
const SPA_EXACT_ROUTES = new Set([
  '/verify-invoice',
  '/customize-print',
  '/vendor-zone',
  '/login',
  '/register',
  '/complete-profile',
  '/auth/callback',
  '/forgot-password',
  '/reset-password',
  '/admin',
  '/sub-admin',
  '/ai-assistant',
  '/dashboard',
  '/withdraw',
  '/withdrawals',
  '/cashout',
  '/cash-out',
  '/cashput',
  '/payout',
  '/add-balance',
  '/addbalance',
  '/recharge',
  '/mobile-recharge',
  '/bexo-pay',
  '/bexopay',
  '/orders',
  '/my-orders',
  '/cart',
  '/checkout',
  '/settings',
  '/profile',
  '/passive-income',
  '/ad-account',
  '/balance-statement',
  '/wallet',
  '/sales-profit',
  '/sales',
  '/support',
  '/support-center',
  '/tickets',
  '/subscriptions',
  '/sales-guideline',
  '/ecommerce-website',
]);

const SPA_PREFIX_ROUTES = [
  '/verify-invoice/',
  '/admin/',
  '/sub-admin/',
  '/dashboard/',
  '/orders/',
  '/profile/',
  '/passive-income/',
  '/support/',
  '/ecommerce-website/',
];

let cachedSsrContact: { value: SiteContactSnapshot; expiresAt: number } | null = null;
async function getSiteContactForSsr(): Promise<SiteContactSnapshot> {
  if (cachedSsrContact && cachedSsrContact.expiresAt > Date.now()) {
    return cachedSsrContact.value;
  }
  try {
    const { data } = await supabase
      .from('video_settings')
      .select('youtube_url, premium_group_url')
      .eq('id', 'site_social_settings')
      .maybeSingle();

    if (data?.premium_group_url) {
      const parsed = JSON.parse(data.premium_group_url) as Record<string, unknown>;
      const parseNonNeg = (raw: unknown, fallback: number) => {
        const n = Number(raw);
        return raw !== null && raw !== undefined && raw !== '' && Number.isFinite(n) && n >= 0 ? n : fallback;
      };
      const value: SiteContactSnapshot = {
        phone: typeof parsed.call_center_phone === 'string' ? parsed.call_center_phone.trim() : '',
        whatsapp: typeof parsed.call_center_whatsapp === 'string' ? parsed.call_center_whatsapp.trim() : '',
        email: typeof parsed.call_center_email === 'string' ? parsed.call_center_email.trim() : '',
        hours: typeof parsed.call_center_hours === 'string' && parsed.call_center_hours.trim() ? parsed.call_center_hours.trim() : EMPTY_SITE_CONTACT.hours,
        officeAddress: typeof parsed.office_address === 'string' && parsed.office_address.trim() ? parsed.office_address.trim() : EMPTY_SITE_CONTACT.officeAddress,
        facebookUrl: typeof parsed.facebook_url === 'string' ? parsed.facebook_url.trim() : '',
        youtubeUrl:
          typeof parsed.youtube_url === 'string' && parsed.youtube_url.trim()
            ? parsed.youtube_url.trim()
            : typeof data.youtube_url === 'string'
            ? data.youtube_url.trim()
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
      cachedSsrContact = { value, expiresAt: Date.now() + 60_000 };
      return value;
    }
  } catch {
    // Fallback to empty contact snapshot
  }
  cachedSsrContact = { value: EMPTY_SITE_CONTACT, expiresAt: Date.now() + 30_000 };
  return EMPTY_SITE_CONTACT;
}

let frontendHandlersRegistered = false;

function registerProductionFrontendHandlers() {
  if (frontendHandlersRegistered) return;
  frontendHandlersRegistered = true;

  const localDistPath = path.resolve(__dirname, 'dist');
  const distPath = fs.existsSync(localDistPath)
    ? localDistPath
    : path.resolve(process.cwd(), 'dist');
  const indexHtmlPath = path.resolve(distPath, 'index.html');
  const appShellHtmlPath = path.resolve(distPath, 'app-shell.html');
  const notFoundHtmlPath = path.resolve(distPath, '404.html');

  const cachedIndexHtml = fs.existsSync(indexHtmlPath)
    ? fs.readFileSync(indexHtmlPath, 'utf-8')
    : '';
  const cachedAppShellHtml = fs.existsSync(appShellHtmlPath)
    ? fs.readFileSync(appShellHtmlPath, 'utf-8')
    : cachedIndexHtml;
  const cachedNotFoundHtml = fs.existsSync(notFoundHtmlPath)
    ? fs.readFileSync(notFoundHtmlPath, 'utf-8')
    : cachedAppShellHtml
    ? buildNotFoundDocument(cachedAppShellHtml, EMPTY_SITE_CONTACT, CANONICAL_HOST)
    : '';

  const setPublicSsrCacheHeaders = (res: Response) => {
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=3600, stale-while-revalidate=86400');
    res.setHeader('CDN-Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
  };

  app.use(
    express.static(distPath, {
      index: false,
      redirect: false,
      setHeaders: (res, filePath) => {
        if (filePath.endsWith(`${path.sep}sw.js`) || filePath.endsWith('/sw.js')) {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          res.setHeader('Service-Worker-Allowed', '/');
        } else if (filePath.endsWith('.html')) {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    })
  );

  const handleFrontendPageRequest = async (req: Request, res: Response) => {
    const ssrPathParam =
      typeof req.query.__ssr_path === 'string' ? req.query.__ssr_path : null;

    // Never serve HTML for unmatched /api/* calls (or raw /api without __ssr_path)
    if (
      req.path.startsWith('/api/') ||
      (req.path === '/api' && ssrPathParam === null)
    ) {
      res.status(404).json({ success: false, error: 'API endpoint not found' });
      return;
    }

    const rawRequestPath =
      ssrPathParam !== null
        ? ssrPathParam.startsWith('/')
          ? ssrPathParam
          : `/${ssrPathParam}`
        : req.path || '/';

    // Never serve HTML for missing static assets/chunks (prevents MIME-type crashes after deploys)
    if (
      rawRequestPath.startsWith('/assets/') ||
      /\.(js|mjs|css|map|png|jpe?g|webp|gif|svg|ico|woff2?|ttf|eot|json|xml|txt)$/i.test(
        rawRequestPath
      )
    ) {
      res.status(404).type('text/plain').send('Not Found');
      return;
    }

    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');

    let normalizedPath = rawRequestPath.replace(/\/{2,}/g, '/');
    if (normalizedPath.length > 1) {
      normalizedPath = normalizedPath.replace(/\/+$/, '') || '/';
    }
    normalizedPath =
      normalizedPath
        .replace(/^\/app-shell(?:\.html)?(?=\/|$)/i, '')
        .replace(/\/app-shell(?:\.html)?$/i, '')
        .replace(/^\/index\.html(?=\/|$)/i, '')
        .replace(/\/index\.html$/i, '') || '/';
    if (normalizedPath.length > 1) {
      normalizedPath = normalizedPath.replace(/\/+$/, '') || '/';
    }
    const lowerPath = normalizedPath.toLowerCase();
    const activeOrigin = resolveRequestOrigin(req);

    // 1. Check allowlisted private/auth/dashboard SPA routes before filesystem fallback
    const isAllowlistedSpaRoute =
      SPA_EXACT_ROUTES.has(lowerPath) ||
      SPA_PREFIX_ROUTES.some((prefix) => lowerPath.startsWith(prefix));

    if (isAllowlistedSpaRoute) {
      if (!cachedAppShellHtml) {
        res.status(404).type('text/plain').send('Not Found');
        return;
      }
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      res.type('html').send(buildAppShellDocument(cachedAppShellHtml, activeOrigin));
      return;
    }

    // 2. Serve prerendered public route HTML on disk with edge caching
    const isIndexableStaticRoute = Boolean(ROUTE_META_MAP[lowerPath]);
    const productMatch = normalizedPath.match(/^\/products\/([^/]+)$/i);
    const parsedProdParam = productMatch ? parseProductRouteParam(productMatch[1]) : null;

    if (isIndexableStaticRoute || (productMatch && parsedProdParam && !parsedProdParam.isFullUuid)) {
      const diskSlug = parsedProdParam ? parsedProdParam.raw : normalizedPath.slice(1);
      const candidates =
        lowerPath === '/'
          ? [path.resolve(distPath, 'index.html')]
          : productMatch
          ? [path.resolve(distPath, 'products', `${diskSlug}.html`)]
          : [
              path.resolve(distPath, `${normalizedPath.slice(1)}.html`),
              path.resolve(distPath, normalizedPath.slice(1), 'index.html'),
            ];

      for (const candidate of candidates) {
        if (
          (candidate === indexHtmlPath || candidate.startsWith(distPath + path.sep)) &&
          fs.existsSync(candidate) &&
          fs.statSync(candidate).isFile()
        ) {
          setPublicSsrCacheHeaders(res);
          res.type('html').send(fs.readFileSync(candidate, 'utf-8'));
          return;
        }
      }
    }

    const templateBase = cachedAppShellHtml || cachedIndexHtml;
    if (!templateBase) {
      res.status(404).type('text/plain').send('Not Found');
      return;
    }

    // 3. Static public route fallback (edge-cached)
    if (isIndexableStaticRoute) {
      const contact = await getSiteContactForSsr();
      let activeProductsSnapshot: any[] = [];
      if (lowerPath === '/products') {
        try {
          const { data } = await supabase
            .from('products')
            .select('id, name, code, description, image_url, gallery, stock_status, updated_at')
            .eq('is_active', true)
            .order('updated_at', { ascending: false })
            .limit(30);
          if (Array.isArray(data)) activeProductsSnapshot = data;
        } catch {
          // Proceed with category structure if DB query is briefly unavailable
        }
      }
      const doc = buildStaticRouteDocument(
        templateBase,
        lowerPath,
        activeProductsSnapshot,
        contact,
        activeOrigin
      );
      if (doc) {
        setPublicSsrCacheHeaders(res);
        res.type('html').send(doc);
        return;
      }
    }

    // 4. Dynamic public product SSR + 301 redirect from legacy UUID or stale slugs
    if (productMatch && parsedProdParam) {
      const prodParam = parsedProdParam.raw;
      const prefixRange = !parsedProdParam.isFullUuid && parsedProdParam.shortId
        ? uuidPrefixRange(parsedProdParam.shortId)
        : null;

      let q = supabase
        .from('products')
        .select('id, name, code, description, image_url, gallery, stock_status, sizes, colors, rating, is_active, updated_at')
        .eq('is_active', true);

      if (parsedProdParam.isFullUuid && parsedProdParam.fullUuid) {
        q = q.eq('id', parsedProdParam.fullUuid);
      } else if (prefixRange) {
        q = q.gte('id', prefixRange.min).lte('id', prefixRange.max).limit(1);
      } else {
        q = q.eq('slug', prodParam).limit(1);
      }

      const { data: liveProduct, error: prodError } = await q.maybeSingle();

      if (prodError) {
        res.type('html').send(
          buildAppShellDocument(templateBase, activeOrigin)
        );
        return;
      }

      if (!liveProduct) {
        const contact = await getSiteContactForSsr();
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        res
          .status(404)
          .type('html')
          .send(
            cachedNotFoundHtml ||
              buildNotFoundDocument(templateBase, contact, activeOrigin)
          );
        return;
      }

      const canonicalSlug = buildProductSlug(liveProduct);
      if (prodParam !== canonicalSlug) {
        const queryIdx = req.originalUrl.indexOf('?');
        const queryTail = queryIdx >= 0 ? req.originalUrl.slice(queryIdx) : '';
        res.redirect(301, `${activeOrigin}/products/${encodeURIComponent(canonicalSlug)}${queryTail}`);
        return;
      }

      const contact = await getSiteContactForSsr();
      setPublicSsrCacheHeaders(res);
      res
        .type('html')
        .send(buildProductDocument(templateBase, liveProduct, contact, activeOrigin));
      return;
    }

    // 5. Unknown URLs -> real HTTP 404 with 404.html (noindex, single H1, never canonical="/")
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res
      .status(404)
      .type('html')
      .send(
        cachedNotFoundHtml ||
          buildNotFoundDocument(templateBase, EMPTY_SITE_CONTACT, activeOrigin)
      );
  };

  app.get('/api', handleFrontendPageRequest);
  app.get('*', handleFrontendPageRequest);
}

// Always mount production/SSR frontend handlers when running in production or Vercel serverless
if (isProduction || process.env.VERCEL === '1') {
  registerProductionFrontendHandlers();
}

async function startServer() {
  const server = http.createServer(app);

  if (!isProduction && process.env.VERCEL !== '1') {
    // Development mode: Bind port immediately and initialize Vite middleware concurrently
    const isCloudPreview = Boolean(
      process.env.K_SERVICE ||
      process.env.APP_URL?.includes('.run.app')
    );
    const disableHmr = process.env.DISABLE_HMR === 'true' || isCloudPreview;

    let cachedViteMiddlewares: any = null;
    const viteReadyPromise = (async () => {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        plugins: disableHmr
          ? [
              {
                name: 'bexobd-disable-hmr-client-ws',
                enforce: 'pre' as const,
                configResolved(resolvedConfig) {
                  (resolvedConfig.server as any).watch = null;
                },
                transform(code, id) {
                  if (id.replace(/\\/g, '/').endsWith('/vite/dist/client/client.mjs')) {
                    const transformed = code
                      .replace(
                        'console.debug("[vite] connecting...");',
                        'console.debug("[vite] HMR disabled.");'
                      )
                      .replace(
                        'transport.connect(createHMRHandler(handleMessage));',
                        '/* HMR WebSocket connection disabled */'
                      );
                    return { code: transformed, map: null };
                  }
                }
              }
            ]
          : [],
        server: {
          middlewareMode: true,
          hmr: disableHmr ? false : { server },
          ws: disableHmr ? false : undefined
        },
        appType: 'spa'
      });
      cachedViteMiddlewares = vite.middlewares;
      return vite;
    })();

    viteReadyPromise.catch((err) => {
      console.error('[BexoBD Server] Vite initialization error:', err);
    });

    app.use((req: Request, res: Response, next: NextFunction) => {
      if (cachedViteMiddlewares) {
        cachedViteMiddlewares(req, res, next);
        return;
      }
      viteReadyPromise
        .then((vite) => vite.middlewares(req, res, next))
        .catch(next);
    });
  } else {
    registerProductionFrontendHandlers();
  }

  server.listen(PORT, HOST, () => {
    console.log(`[BexoBD Server] Running on http://${HOST}:${PORT} (Mode: ${isProduction ? 'production' : 'development'})`);
  });

  server.on('error', (err: any) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`[BexoBD Server] Port ${PORT} is already in use.`);
    } else {
      console.error('[BexoBD Server] Server error:', err);
    }
    process.exit(1);
  });
}

export default app;

// Only bind port listener in standalone container or local dev (not in Vercel serverless functions)
if (process.env.VERCEL !== '1') {
  startServer().catch(err => {
    console.error('[BexoBD Server] Fatal startup error:', err);
    process.exit(1);
  });
}
