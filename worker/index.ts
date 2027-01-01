import { handlePostgrestRead } from './postgrestCache';
import { handleAiSupportWorkerRequest } from './aiSupportWorker';
import {
  buildRateLimitHeaders,
  checkSharedD1RateLimit,
  isProductionRuntime,
  parsePositiveIntEnv,
  verifyTurnstileStrict,
} from './rateLimit';
import {
  buildChangeNotificationContent,
  isValidChangeEventType,
  parseDeviceInfo,
  sanitizePlainText,
  type ChangeEventMetadataInput,
  type ChangeNotificationEventType,
} from '../shared/changeNotifications';
import {
  handleBannerMediaRequest,
  handleCatalogBanners,
  handleCatalogCacheStatus,
  handleCatalogCategories,
  handleCatalogPostsList,
  handleCatalogProductDetail,
  handleCatalogProductsList,
  handleCatalogPublicSettings,
  handleCatalogResellerPrices,
  handleCategoryMediaRequest,
  handleProductMediaRequest,
  handleImageCdnRequest,
  handleVideoMediaRequest,
  handleWorkerRobotsTxt,
  handleWorkerSitemapXml,
  refreshCatalogSnapshotMetaFromKv,
  resetCatalogSnapshotMemoryHint,
  runCatalogScheduledTick,
  syncSinglePublicSettingToD1,
  type D1DatabaseLike,
  type ExecutionContextLike,
  type KVNamespaceLike,
} from './catalogAndMedia';
import {
  getManualCatalogSyncStatus,
  isCatalogManualSyncEnabled,
  runManualIncrementalCatalogSync,
  type ManualSyncScope,
} from './manualCatalogSync';
import {
  isCatalogEventSyncEnabled,
  runProductEventSync,
  validateProductEventSyncRequest,
} from './productEventSync';
import {
  DEFAULT_SUB_ADMIN_PERMISSIONS,
  extractSubAdminPermissionsRow,
  type SubAdminPermissionKey,
} from '../shared/subAdminPermissions';

interface AssetsBinding {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface Env {
  ASSETS: AssetsBinding;
  CATALOG_DB?: D1DatabaseLike;
  CATALOG_SNAPSHOT_KV?: KVNamespaceLike;
  RESEND_API_KEY?: string;
  RESEND_WEBHOOK_SECRET?: string;
  EMAIL_WEBHOOK_SECRET?: string;
  EMAIL_FROM?: string;
  RESEND_FROM?: string;
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_ANON_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  GEMINI_API_KEY?: string;
  CATALOG_AUTO_SYNC_ENABLED?: string;
  CATALOG_MANUAL_SYNC_ENABLED?: string;
  CATALOG_EVENT_SYNC_ENABLED?: string;
  ENVIRONMENT?: string;
  TURNSTILE_FAIL_CLOSED?: string;
  SIGNUP_IP_RATE_LIMIT_MAX?: string;
  SIGNUP_EMAIL_RATE_LIMIT_MAX?: string;
  SIGNUP_RATE_LIMIT_WINDOW_SEC?: string;
}

const DEFAULT_SUPABASE_URL = 'https://tblehqhuofxfaqxdfivh.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRibGVocWh1b2Z4ZmFxeGRmaXZoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODY4MTI2MTMsImV4cCI6MjEwMjM4ODYxM30.NM-6-B4RP_WPzNQLBlrhB-uZfNXg2luL21bJ77BQqAc';

const ADMIN_EMAILS = ['bexobuilder@gmail.com', 'bexobd@gmail.com'];
const ADMIN_EMAIL_HISTORY_KEY = 'admin_email_history_v1';
const MAX_STORED_EMAIL_HISTORY = 200;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const REG_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const CANONICAL_HOST = 'https://www.bexobd.online';
const SUPABASE_API_VERSION = '2024-01-01';
const DEFAULT_REG_WA_NUMBER = '8801804462724';
const DEFAULT_REG_WA_MSG =
  'আসসালামু আলাইকুম BexoBD টিম, আমি নতুন অ্যাকাউন্ট তৈরি (রেজিস্ট্রেশন) করতে গিয়ে সমস্যার সম্মুখীন হচ্ছি। দয়া করে আমাকে অ্যাকাউন্ট খুলতে সহায়তা করুন।';

interface SupabaseUser {
  id: string;
  email?: string | null;
  email_confirmed_at?: string | null;
}

function getSupabaseConfig(env: Env): {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
  geminiApiKey: string;
} {
  const rawUrl = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').trim();
  const rawAnon = (env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || '').trim();
  const url = (rawUrl && !rawUrl.includes('placeholder') ? rawUrl : DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
  const anonKey = rawAnon && rawAnon !== 'placeholder' ? rawAnon : DEFAULT_SUPABASE_ANON_KEY;
  const serviceRoleKey = (env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const geminiApiKey = (env.GEMINI_API_KEY || '').trim();
  return { url, anonKey, serviceRoleKey, geminiApiKey };
}

function isAllowedOrigin(originHeader: string, request: Request): boolean {
  try {
    const parsed = new URL(originHeader);
    const host = parsed.hostname.toLowerCase();
    if (host === 'bexobd.online' || host === 'www.bexobd.online') return true;
    const reqHostHeader = request.headers.get('x-forwarded-host') || request.headers.get('host') || '';
    const reqHost = reqHostHeader.split(',')[0].trim().split(':')[0].toLowerCase();
    if (reqHost && host === reqHost) return true;
  } catch {
    return false;
  }
  return false;
}

function buildCorsHeaders(request: Request): Record<string, string> {
  const origin = (request.headers.get('origin') || '').trim();
  if (!origin || !isAllowedOrigin(origin, request)) {
    return {};
  }
  return {
    'Access-Control-Allow-Origin': origin,
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Origin, X-Requested-With, Content-Type, Accept, Authorization, X-Guest-Token',
  };
}

function jsonResponse(
  data: unknown,
  status: number,
  corsHeaders: Record<string, string>
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders,
    },
  });
}

function escapeEmailHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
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
  if (!EMAIL_REGEX.test(cleanEmail)) return '';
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

          <tr>
            <td style="background-color:#ffffff;padding:26px 32px 6px;">
              <h1 style="margin:0;font-size:20px;line-height:1.4;font-weight:700;color:#0f172a;">
                ${safeSubject}
              </h1>
            </td>
          </tr>

          <tr>
            <td style="background-color:#ffffff;padding:16px 32px 28px;">
              ${bodyHtml}
            </td>
          </tr>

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

function generateRandomHex(byteCount = 4): string {
  const bytes = new Uint8Array(byteCount);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function verifyAdminCaller(
  request: Request,
  supabaseConfig: { url: string; anonKey: string }
): Promise<
  | { ok: true; user: SupabaseUser; token: string }
  | { ok: false; status: number; error: string }
> {
  const authHeader = request.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return {
      ok: false,
      status: 401,
      error: 'Unauthorized: Admin authentication required. Pass Authorization: Bearer <session_token>.',
    };
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return {
      ok: false,
      status: 401,
      error: 'Unauthorized: Admin authentication required. Pass Authorization: Bearer <session_token>.',
    };
  }

  const userResp = await fetch(`${supabaseConfig.url}/auth/v1/user`, {
    method: 'GET',
    headers: {
      apikey: supabaseConfig.anonKey,
      Authorization: `Bearer ${token}`,
    },
  });

  if (!userResp.ok) {
    return {
      ok: false,
      status: 401,
      error: 'Invalid or expired admin session. Please log in again.',
    };
  }

  const user = (await userResp.json().catch(() => null)) as SupabaseUser | null;
  if (!user || !user.id) {
    return {
      ok: false,
      status: 401,
      error: 'Invalid or expired admin session. Please log in again.',
    };
  }

  const email = String(user.email || '').toLowerCase().trim();
  if (!user.email_confirmed_at || !ADMIN_EMAILS.includes(email)) {
    return {
      ok: false,
      status: 403,
      error: 'Forbidden: User account is not a verified authorized administrator.',
    };
  }

  // Verify database-side public.is_admin() RPC with the caller's JWT as well
  const rpcResp = await fetch(`${supabaseConfig.url}/rest/v1/rpc/is_admin`, {
    method: 'POST',
    headers: {
      apikey: supabaseConfig.anonKey,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: '{}',
  });

  if (!rpcResp.ok) {
    return {
      ok: false,
      status: 403,
      error: 'Forbidden: User account is not a verified authorized administrator.',
    };
  }

  const isAdminRpcResult = await rpcResp.json().catch(() => false);
  if (isAdminRpcResult !== true) {
    return {
      ok: false,
      status: 403,
      error: 'Forbidden: User account is not a verified authorized administrator.',
    };
  }

  return { ok: true, user, token };
}

/**
 * Verifies either a full main admin (via verifyAdminCaller rules) OR an active
 * sub-admin holding the requested permission key in public.sub_admin_permissions.
 * Supports both Phase 4 JSONB `permissions` column and legacy flat boolean columns.
 * Fails closed (403) on non-staff roles, suspended/banned accounts, or unexpected errors.
 */
async function verifyAdminOrSubAdminPermission(
  request: Request,
  supabaseConfig: { url: string; anonKey: string; serviceRoleKey?: string },
  permissionKey: SubAdminPermissionKey
): Promise<
  | { ok: true; user: SupabaseUser; token: string; role: 'admin' | 'sub_admin' }
  | { ok: false; status: number; error: string }
> {
  const authHeader = request.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return {
      ok: false,
      status: 401,
      error: 'Unauthorized: Authentication required. Pass Authorization: Bearer <session_token>.',
    };
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return {
      ok: false,
      status: 401,
      error: 'Unauthorized: Authentication required. Pass Authorization: Bearer <session_token>.',
    };
  }

  const userResp = await fetch(`${supabaseConfig.url}/auth/v1/user`, {
    method: 'GET',
    headers: {
      apikey: supabaseConfig.anonKey,
      Authorization: `Bearer ${token}`,
    },
  });

  if (!userResp.ok) {
    return {
      ok: false,
      status: 401,
      error: 'Invalid or expired session. Please log in again.',
    };
  }

  const user = (await userResp.json().catch(() => null)) as SupabaseUser | null;
  if (!user || !user.id) {
    return {
      ok: false,
      status: 401,
      error: 'Invalid or expired session. Please log in again.',
    };
  }

  // 1. Main admin fast path (same strict check as verifyAdminCaller)
  const email = String(user.email || '').toLowerCase().trim();
  if (user.email_confirmed_at && ADMIN_EMAILS.includes(email)) {
    const rpcResp = await fetch(`${supabaseConfig.url}/rest/v1/rpc/is_admin`, {
      method: 'POST',
      headers: {
        apikey: supabaseConfig.anonKey,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: '{}',
    });
    if (rpcResp.ok) {
      const isAdminRpcResult = await rpcResp.json().catch(() => false);
      if (isAdminRpcResult === true) {
        return { ok: true, user, token, role: 'admin' };
      }
    }
  }

  // 2. Active sub-admin check with granular permission lookup
  const dbHeaders: Record<string, string> = supabaseConfig.serviceRoleKey
    ? {
        apikey: supabaseConfig.serviceRoleKey,
        Authorization: `Bearer ${supabaseConfig.serviceRoleKey}`,
      }
    : {
        apikey: supabaseConfig.anonKey,
        Authorization: `Bearer ${token}`,
      };

  try {
    const profileResp = await fetch(
      `${supabaseConfig.url}/rest/v1/profiles?select=role,account_status&id=eq.${encodeURIComponent(user.id)}&limit=1`,
      { headers: dbHeaders }
    );
    if (!profileResp.ok) {
      return { ok: false, status: 403, error: 'Forbidden: Unable to verify account role.' };
    }
    const profileRows = (await profileResp.json().catch(() => [])) as Array<{
      role?: string | null;
      account_status?: string | null;
    }>;
    const profile = Array.isArray(profileRows) && profileRows.length > 0 ? profileRows[0] : null;
    if (!profile) {
      return { ok: false, status: 403, error: 'Forbidden: Account profile not found.' };
    }

    const accountStatus = String(profile.account_status || 'active').toLowerCase().trim();
    if (accountStatus === 'banned' || accountStatus === 'suspended') {
      return { ok: false, status: 403, error: 'Forbidden: Account is suspended or banned.' };
    }

    const dbRole = String(profile.role || '').toLowerCase().trim();
    if (dbRole === 'admin' || dbRole === 'administrator') {
      // Require database-side is_admin() confirmation for DB admin role too
      const rpcResp = await fetch(`${supabaseConfig.url}/rest/v1/rpc/is_admin`, {
        method: 'POST',
        headers: {
          apikey: supabaseConfig.anonKey,
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: '{}',
      });
      if (rpcResp.ok && (await rpcResp.json().catch(() => false)) === true) {
        return { ok: true, user, token, role: 'admin' };
      }
      return { ok: false, status: 403, error: 'Forbidden: User account is not a verified authorized administrator.' };
    }

    if (dbRole !== 'sub_admin' && dbRole !== 'subadmin' && dbRole !== 'sub-admin') {
      return {
        ok: false,
        status: 403,
        error: 'Forbidden: Only authorized admins or active sub-admins may access catalog sync.',
      };
    }

    // Read Phase 4 JSONB `permissions` column first
    const encodedUserId = encodeURIComponent(user.id);
    let permResp = await fetch(
      `${supabaseConfig.url}/rest/v1/sub_admin_permissions?select=permissions&user_id=eq.${encodedUserId}&limit=1`,
      { headers: dbHeaders }
    );

    if (!permResp.ok) {
      const errText = await permResp.text().catch(() => '');
      const isMissingPermissionsCol =
        errText.includes('42703') ||
        errText.includes('PGRST204') ||
        /column.*permissions/i.test(errText);

      if (isMissingPermissionsCol) {
        // Fallback to legacy flat boolean column schema
        permResp = await fetch(
          `${supabaseConfig.url}/rest/v1/sub_admin_permissions?select=${encodeURIComponent(permissionKey)}&user_id=eq.${encodedUserId}&limit=1`,
          { headers: dbHeaders }
        );
        if (!permResp.ok) {
          const fbText = await permResp.text().catch(() => '');
          const isMissingTableFb =
            permResp.status === 404 ||
            fbText.includes('PGRST205') ||
            fbText.includes('42P01') ||
            /relation .*sub_admin_permissions.* does not exist/i.test(fbText) ||
            /could not find the table .*sub_admin_permissions/i.test(fbText);
          if (isMissingTableFb && DEFAULT_SUB_ADMIN_PERMISSIONS[permissionKey]) {
            return { ok: true, user, token, role: 'sub_admin' };
          }
          return { ok: false, status: 403, error: 'Forbidden: Unable to verify sub-admin permissions.' };
        }
      } else {
        const isMissingTable =
          permResp.status === 404 ||
          errText.includes('PGRST205') ||
          errText.includes('42P01') ||
          /relation .*sub_admin_permissions.* does not exist/i.test(errText) ||
          /could not find the table .*sub_admin_permissions/i.test(errText);
        if (isMissingTable && DEFAULT_SUB_ADMIN_PERMISSIONS[permissionKey]) {
          return { ok: true, user, token, role: 'sub_admin' };
        }
        return { ok: false, status: 403, error: 'Forbidden: Unable to verify sub-admin permissions.' };
      }
    }

    const permRows = (await permResp.json().catch(() => null)) as Array<Record<string, unknown>> | null;
    if (!Array.isArray(permRows)) {
      return { ok: false, status: 403, error: 'Forbidden: Unable to parse sub-admin permissions.' };
    }

    const resolvedPerms =
      permRows.length > 0 ? extractSubAdminPermissionsRow(permRows[0]) : DEFAULT_SUB_ADMIN_PERMISSIONS;
    if (resolvedPerms[permissionKey] !== true) {
      return {
        ok: false,
        status: 403,
        error: `Forbidden: Missing required sub-admin permission (${permissionKey}).`,
      };
    }

    return { ok: true, user, token, role: 'sub_admin' };
  } catch {
    return { ok: false, status: 403, error: 'Forbidden: Unable to verify sub-admin permissions.' };
  }
}

async function sendViaResend(params: {
  resendApiKey: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  from: string;
  replyTo?: string;
}): Promise<
  | { sent: true; provider: 'resend'; messageId?: string; fromAddress: string }
  | { sent: false; reason: 'DELIVERY_FAILED'; error: string }
> {
  const resendBody: Record<string, unknown> = {
    from: params.from,
    to: [params.to],
    subject: params.subject,
    html: params.html,
    text: params.text,
  };
  if (params.replyTo) {
    resendBody.reply_to = params.replyTo;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 12000);

  try {
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(resendBody),
      signal: controller.signal,
    });

    const respBody = (await resp.json().catch(() => ({}))) as {
      id?: string;
      message?: string;
      error?: string;
    };

    if (resp.ok) {
      return {
        sent: true,
        provider: 'resend',
        messageId: respBody?.id,
        fromAddress: params.from,
      };
    }

    return {
      sent: false,
      reason: 'DELIVERY_FAILED',
      error: respBody?.message || respBody?.error || `Resend HTTP ${resp.status}`,
    };
  } catch (err: any) {
    return {
      sent: false,
      reason: 'DELIVERY_FAILED',
      error: err?.name === 'AbortError' ? 'Resend API request timed out' : err?.message || 'Resend API request failed',
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

async function appendSentEmailHistory(params: {
  supabaseConfig: { url: string; anonKey: string; serviceRoleKey: string };
  adminToken: string;
  historyEntry: Record<string, unknown>;
}): Promise<void> {
  const { url, anonKey, serviceRoleKey } = params.supabaseConfig;
  const authToken = serviceRoleKey || params.adminToken;
  const apiKey = serviceRoleKey || anonKey;
  const entry = params.historyEntry;

  const row = {
    id: String(entry.id || `email_${Date.now()}_${generateRandomHex(4)}`),
    recipient_user_id: entry.recipientUserId ? String(entry.recipientUserId) : null,
    recipient_name: String(entry.recipientName || entry.recipientEmail || ''),
    recipient_email: String(entry.recipientEmail || ''),
    sender_name: String(entry.senderName || ''),
    sender_email: String(entry.senderEmail || ''),
    reply_to: entry.replyTo ? String(entry.replyTo) : null,
    template_id: entry.templateId ? String(entry.templateId) : null,
    template_name: entry.templateName ? String(entry.templateName) : null,
    subject: String(entry.subject || ''),
    body: String(entry.body || ''),
    status: entry.status === 'failed' ? 'failed' : 'sent',
    provider: entry.provider ? String(entry.provider) : null,
    message_id: entry.messageId ? String(entry.messageId) : null,
    error_message: entry.errorMessage ? String(entry.errorMessage) : null,
    sent_by: String(entry.sentBy || 'admin'),
    sent_at: entry.sentAt ? String(entry.sentAt) : new Date().toISOString(),
  };

  const resp = await fetch(`${url}/rest/v1/admin_email_history`, {
    method: 'POST',
    headers: {
      apikey: apiKey,
      Authorization: `Bearer ${authToken}`,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    },
    body: JSON.stringify(row),
  });

  if (!resp.ok) {
    const errBody = await resp.text().catch(() => '');
    throw new Error(`admin_email_history insert failed (HTTP ${resp.status}): ${errBody.slice(0, 200)}`);
  }
}

async function handleAdminEmailSend(request: Request, env: Env): Promise<Response> {
  const corsHeaders = buildCorsHeaders(request);

  try {
    const supabaseConfig = getSupabaseConfig(env);
    const auth = await verifyAdminCaller(request, supabaseConfig);
    if (auth.ok === false) {
      return jsonResponse({ success: false, error: auth.error }, auth.status, corsHeaders);
    }

    let reqBody: Record<string, unknown>;
    try {
      const parsed = await request.json();
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return jsonResponse({ success: false, error: 'Invalid JSON request body.' }, 400, corsHeaders);
      }
      reqBody = parsed as Record<string, unknown>;
    } catch {
      return jsonResponse({ success: false, error: 'Invalid JSON request body.' }, 400, corsHeaders);
    }

    const recipientEmail = String(reqBody.recipientEmail || '')
      .replace(/[\r\n\0\s]/g, '')
      .trim();
    const recipientName = sanitizeHeaderText(String(reqBody.recipientName || ''), 120);
    const recipientUserId = String(reqBody.recipientUserId || '').trim().slice(0, 80) || undefined;

    const senderName = sanitizeHeaderText(String(reqBody.senderName || 'BexoBD Support'), 80) || 'BexoBD Support';
    const senderEmailRaw = String(reqBody.senderEmail || 'support@bexobd.online')
      .replace(/[\r\n\0\s]/g, '')
      .trim();
    const replyToRaw = String(reqBody.replyTo || '')
      .replace(/[\r\n\0\s]/g, '')
      .trim();
    const useEnvFromRelay = Boolean(reqBody.useEnvFromRelay);

    const subject = sanitizeHeaderText(String(reqBody.subject || ''), 240);
    const body = String(reqBody.body || '').slice(0, 15000).trim();
    const templateId = sanitizeHeaderText(String(reqBody.templateId || ''), 80) || undefined;
    const templateName = sanitizeHeaderText(String(reqBody.templateName || 'Custom Email'), 120) || 'Custom Email';

    if (!recipientEmail || !EMAIL_REGEX.test(recipientEmail)) {
      return jsonResponse(
        { success: false, error: 'দয়া করে একটি সঠিক প্রাপক ইমেইল ঠিকানা লিখুন।' },
        400,
        corsHeaders
      );
    }

    if (!EMAIL_REGEX.test(senderEmailRaw)) {
      return jsonResponse(
        { success: false, error: 'প্রেরক ইমেইল ঠিকানাটি সঠিক নয়।' },
        400,
        corsHeaders
      );
    }

    if (replyToRaw && !EMAIL_REGEX.test(replyToRaw)) {
      return jsonResponse(
        { success: false, error: 'Reply-To ইমেইল ঠিকানাটি সঠিক নয়।' },
        400,
        corsHeaders
      );
    }

    if (!subject) {
      return jsonResponse(
        { success: false, error: 'ইমেইলের Subject (বিষয়) লিখুন।' },
        400,
        corsHeaders
      );
    }

    if (!body) {
      return jsonResponse(
        { success: false, error: 'ইমেইলের মূল বার্তা (Body) লিখুন।' },
        400,
        corsHeaders
      );
    }

    const normalizedSenderEmail = isNoReplyEmailAddress(senderEmailRaw)
      ? 'support@bexobd.online'
      : senderEmailRaw;
    const isOwnBexoSender = isBexoDomainEmail(normalizedSenderEmail);
    const effectiveUseRelay = !isOwnBexoSender && useEnvFromRelay;

    const formattedSelectedFrom = buildFormattedFromHeader(senderName, normalizedSenderEmail);
    const envFallbackFrom = sanitizeEnvFromHeader(env.EMAIL_FROM || env.RESEND_FROM || '');

    const actualFromHeader = effectiveUseRelay ? envFallbackFrom : formattedSelectedFrom;
    const actualFromEmail = extractHeaderEmailAddress(actualFromHeader) || normalizedSenderEmail;
    const cleanReplyTo = replyToRaw && !isNoReplyEmailAddress(replyToRaw) ? replyToRaw : '';
    const effectiveReplyTo =
      cleanReplyTo && cleanReplyTo.toLowerCase() !== actualFromEmail.toLowerCase()
        ? cleanReplyTo
        : effectiveUseRelay && normalizedSenderEmail.toLowerCase() !== actualFromEmail.toLowerCase()
        ? normalizedSenderEmail
        : undefined;
    const validReplyTo =
      effectiveReplyTo && EMAIL_REGEX.test(effectiveReplyTo) && !isNoReplyEmailAddress(effectiveReplyTo)
        ? effectiveReplyTo
        : undefined;

    const html = buildOfficialBexoEmailHtml({
      subject,
      body,
      senderName,
      senderEmail: actualFromEmail,
    });

    const resendApiKey = String(env.RESEND_API_KEY || '').trim();
    const delivery: {
      sent: boolean;
      provider?: 'resend';
      messageId?: string;
      fromAddress?: string;
      reason?: 'NOT_CONFIGURED' | 'DELIVERY_FAILED';
      error?: string;
    } = resendApiKey
      ? await sendViaResend({
          resendApiKey,
          to: recipientEmail,
          subject,
          text: body,
          html,
          from: actualFromHeader,
          replyTo: validReplyTo,
        })
      : { sent: false, reason: 'NOT_CONFIGURED' };

    const historyEntry = {
      id: `email_${Date.now()}_${generateRandomHex(4)}`,
      recipientUserId,
      recipientName: recipientName || recipientEmail,
      recipientEmail,
      senderName,
      senderEmail:
        (delivery.sent ? extractHeaderEmailAddress(delivery.fromAddress) : '') || actualFromEmail,
      replyTo: validReplyTo || undefined,
      templateId,
      templateName,
      subject,
      body,
      status: delivery.sent ? ('sent' as const) : ('failed' as const),
      provider: delivery.sent ? delivery.provider : undefined,
      messageId: delivery.sent ? delivery.messageId || undefined : undefined,
      errorMessage: delivery.sent
        ? undefined
        : delivery.reason === 'NOT_CONFIGURED'
        ? 'সার্ভারে RESEND_API_KEY কনফিগার করা নেই।'
        : delivery.error || 'ইমেইল ডেলিভারি ব্যর্থ হয়েছে।',
      sentBy: String(auth.user.email || 'admin'),
      sentAt: new Date().toISOString(),
    };

    try {
      await appendSentEmailHistory({
        supabaseConfig,
        adminToken: auth.token,
        historyEntry,
      });
    } catch (historyErr) {
      console.warn('Non-blocking sent email history persistence note:', historyErr);
    }

    if (!delivery.sent) {
      if (delivery.reason === 'NOT_CONFIGURED') {
        return jsonResponse(
          {
            success: false,
            error:
              'সার্ভারে ইমেইল পাঠানোর সার্ভিস কনফিগার করা নেই। Cloudflare Worker Secrets-এ RESEND_API_KEY সেট করে আবার চেষ্টা করুন।',
            record: historyEntry,
          },
          503,
          corsHeaders
        );
      }

      return jsonResponse(
        {
          success: false,
          error: `ইমেইল পাঠানো ব্যর্থ হয়েছে: ${delivery.error || 'অজানা ত্রুটি'}`,
          record: historyEntry,
        },
        502,
        corsHeaders
      );
    }

    return jsonResponse(
      {
        success: true,
        provider: delivery.provider,
        messageId: delivery.messageId || null,
        from: delivery.fromAddress || actualFromHeader,
        record: historyEntry,
      },
      200,
      corsHeaders
    );
  } catch (err: any) {
    return jsonResponse(
      {
        success: false,
        error: err?.message || 'ইমেইল পাঠাতে সার্ভার ত্রুটি হয়েছে।',
      },
      500,
      corsHeaders
    );
  }
}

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

let cachedRegistrationPolicy: { value: ServerRegistrationPolicy; expiresAt: number } | null = null;
const ipRegistrationMap = new Map<string, IpRegistrationState>();
let regIpTableAvailable: boolean | null = null;

function toBengaliNum(num: number | string): string {
  const bnDigits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return String(num ?? 0).replace(/[0-9]/g, (d) => bnDigits[parseInt(d, 10)] || d);
}

function extractClientIp(request: Request): string {
  const candidates = [
    request.headers.get('cf-connecting-ip'),
    request.headers.get('x-vercel-forwarded-for'),
    request.headers.get('x-real-ip'),
    request.headers.get('x-forwarded-for'),
  ];

  for (const raw of candidates) {
    if (!raw) continue;
    const first = String(raw).split(',')[0];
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

async function getServerRegistrationPolicy(
  supabaseConfig: { url: string; anonKey: string; serviceRoleKey: string },
  forceRefresh = false
): Promise<ServerRegistrationPolicy> {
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
    const authToken = supabaseConfig.serviceRoleKey || supabaseConfig.anonKey;
    const apiKey = supabaseConfig.serviceRoleKey || supabaseConfig.anonKey;
    const resp = await fetch(
      `${supabaseConfig.url}/rest/v1/video_settings?id=eq.site_social_settings&select=premium_group_url&limit=1`,
      {
        method: 'GET',
        headers: {
          apikey: apiKey,
          Authorization: `Bearer ${authToken}`,
        },
      }
    );

    if (resp.ok) {
      const rows = (await resp.json().catch(() => [])) as Array<{ premium_group_url?: string | null }>;
      const row = Array.isArray(rows) ? rows[0] : null;
      if (row?.premium_group_url) {
        const parsed = JSON.parse(row.premium_group_url) as Record<string, unknown>;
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
  policy: ServerRegistrationPolicy,
  supabaseConfig: { url: string; anonKey: string; serviceRoleKey: string }
): Promise<IpRegistrationState> {
  const nowIso = new Date().toISOString();
  let state = ipRegistrationMap.get(ip);

  if (supabaseConfig.serviceRoleKey && regIpTableAvailable !== false) {
    try {
      const resp = await fetch(
        `${supabaseConfig.url}/rest/v1/registration_ip_limits?ip_address=eq.${encodeURIComponent(
          ip
        )}&select=ip_address,otp_attempts,accounts_created,emails_attempted,completed_user_ids,window_started_at,last_attempt_at&limit=1`,
        {
          method: 'GET',
          headers: {
            apikey: supabaseConfig.serviceRoleKey,
            Authorization: `Bearer ${supabaseConfig.serviceRoleKey}`,
          },
        }
      );

      if (!resp.ok) {
        const errBody = (await resp.json().catch(() => ({}))) as { code?: string };
        if (errBody?.code === 'PGRST205' || errBody?.code === '42P01') {
          regIpTableAvailable = false;
        }
      } else {
        regIpTableAvailable = true;
        const rows = (await resp.json().catch(() => [])) as Array<Record<string, unknown>>;
        const data = Array.isArray(rows) ? rows[0] : null;
        if (data) {
          state = {
            ip_address: String(data.ip_address || ip),
            otp_attempts: Number(data.otp_attempts) || 0,
            accounts_created: Number(data.accounts_created) || 0,
            emails_attempted: Array.isArray(data.emails_attempted)
              ? (data.emails_attempted as string[])
              : [],
            completed_user_ids: Array.isArray(data.completed_user_ids)
              ? (data.completed_user_ids as string[])
              : [],
            window_started_at: String(data.window_started_at || nowIso),
            last_attempt_at: String(data.last_attempt_at || nowIso),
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

async function saveIpRegistrationState(
  state: IpRegistrationState,
  supabaseConfig: { url: string; anonKey: string; serviceRoleKey: string }
): Promise<void> {
  if (ipRegistrationMap.size > 10000) {
    const firstKey = ipRegistrationMap.keys().next().value;
    if (firstKey) ipRegistrationMap.delete(firstKey);
  }
  ipRegistrationMap.set(state.ip_address, state);

  if (supabaseConfig.serviceRoleKey && regIpTableAvailable !== false) {
    try {
      const resp = await fetch(
        `${supabaseConfig.url}/rest/v1/registration_ip_limits?on_conflict=ip_address`,
        {
          method: 'POST',
          headers: {
            apikey: supabaseConfig.serviceRoleKey,
            Authorization: `Bearer ${supabaseConfig.serviceRoleKey}`,
            'Content-Type': 'application/json',
            Prefer: 'resolution=merge-duplicates,return=minimal',
          },
          body: JSON.stringify({
            ip_address: state.ip_address,
            otp_attempts: state.otp_attempts,
            accounts_created: state.accounts_created,
            emails_attempted: state.emails_attempted.slice(-20),
            completed_user_ids: state.completed_user_ids.slice(-20),
            window_started_at: state.window_started_at,
            last_attempt_at: state.last_attempt_at,
            updated_at: new Date().toISOString(),
          }),
        }
      );

      if (!resp.ok) {
        const errBody = (await resp.json().catch(() => ({}))) as { code?: string };
        if (errBody?.code === 'PGRST205' || errBody?.code === '42P01') {
          regIpTableAvailable = false;
        }
      }
    } catch {
      // Non-fatal fallback to in-memory ledger
    }
  }
}

function buildRegistrationStatusPayload(
  state: IpRegistrationState,
  policy: ServerRegistrationPolicy,
  turnstileRequired: boolean,
  turnstileConfigured: boolean
) {
  return {
    registrationEnabled: true,
    ipLimitEnabled: false,
    otpAttemptsUsed: state.otp_attempts,
    maxOtpPerIp: policy.maxOtpPerIp,
    remainingOtpAttempts: policy.maxOtpPerIp,
    accountsCreated: state.accounts_created,
    maxAccountsPerIp: policy.maxAccountsPerIp,
    remainingAccounts: policy.maxAccountsPerIp,
    limitWindowHours: policy.limitWindowHours,
    limitExceeded: false,
    limitReason: null,
    whatsappNumber: policy.whatsappNumber,
    whatsappMessage: policy.whatsappMessage,
    turnstileRequired,
    turnstileConfigured,
  };
}

function resolveSafeEmailRedirectUrl(rawUrl: unknown): string {
  const fallback = `${CANONICAL_HOST}/complete-profile`;
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return fallback;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return fallback;
    const host = parsed.hostname.toLowerCase();
    if (host === 'bexobd.online' || host === 'www.bexobd.online') {
      return `${parsed.origin}/complete-profile`;
    }
  } catch {
    // fallback
  }
  return fallback;
}

function extractGoTrueErrorMessage(payload: unknown, fallback: string): string {
  if (payload && typeof payload === 'object') {
    const e = payload as Record<string, unknown>;
    if (typeof e.msg === 'string' && e.msg) return e.msg;
    if (typeof e.message === 'string' && e.message) return e.message;
    if (typeof e.error_description === 'string' && e.error_description) return e.error_description;
    if (typeof e.error === 'string' && e.error) return e.error;
  }
  return fallback;
}

const TURNSTILE_FAIL_MSG = 'যাচাইকরণ ব্যর্থ হয়েছে। আবার চেষ্টা করুন।';
const TURNSTILE_MISCONFIGURED_MSG = 'নিরাপত্তা যাচাইকরণ সার্ভারে কনফিগার করা নেই। অনুগ্রহ করে অ্যাডমিনের সাথে যোগাযোগ করুন।';

function isTurnstileSecretConfigured(secretKeyRaw?: string): boolean {
  return Boolean(String(secretKeyRaw || '').trim());
}

function isWorkerProduction(request: Request, env: Env): boolean {
  let hostname = '';
  try {
    hostname = new URL(request.url).hostname;
  } catch {
    hostname = '';
  }
  return isProductionRuntime({
    environment: env.ENVIRONMENT,
    turnstileFailClosed: env.TURNSTILE_FAIL_CLOSED,
    requestHostname: hostname,
  });
}

async function verifyWorkerTurnstile(
  request: Request,
  env: Env,
  tokenRaw: unknown,
  remoteIp: string
) {
  return verifyTurnstileStrict({
    tokenRaw,
    remoteIp,
    secretKeyRaw: env.TURNSTILE_SECRET_KEY,
    isProduction: isWorkerProduction(request, env),
  });
}

async function supabaseAuthSignUp(
  supabaseConfig: { url: string; anonKey: string },
  email: string,
  password: string,
  emailRedirectTo: string
): Promise<{ user: { id?: string; identities?: unknown[] } | null; errorMessage: string | null }> {
  const endpoint = `${supabaseConfig.url}/auth/v1/signup?redirect_to=${encodeURIComponent(emailRedirectTo)}`;
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      apikey: supabaseConfig.anonKey,
      Authorization: `Bearer ${supabaseConfig.anonKey}`,
      'Content-Type': 'application/json;charset=UTF-8',
      'X-Supabase-Api-Version': SUPABASE_API_VERSION,
    },
    body: JSON.stringify({
      email,
      password,
      data: {},
      gotrue_meta_security: {},
      code_challenge: null,
      code_challenge_method: null,
    }),
  });

  const payload = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
  if (!resp.ok) {
    return {
      user: null,
      errorMessage: extractGoTrueErrorMessage(payload, `Signup failed (HTTP ${resp.status})`),
    };
  }

  const rawUser =
    payload.user && typeof payload.user === 'object'
      ? (payload.user as Record<string, unknown>)
      : typeof payload.id === 'string'
      ? payload
      : null;

  return {
    user: rawUser
      ? {
          id: typeof rawUser.id === 'string' ? rawUser.id : undefined,
          identities: Array.isArray(rawUser.identities) ? rawUser.identities : undefined,
        }
      : null,
    errorMessage: null,
  };
}

async function supabaseAuthResendSignup(
  supabaseConfig: { url: string; anonKey: string },
  email: string,
  emailRedirectTo: string
): Promise<{ errorMessage: string | null }> {
  const endpoint = `${supabaseConfig.url}/auth/v1/resend?redirect_to=${encodeURIComponent(emailRedirectTo)}`;
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      apikey: supabaseConfig.anonKey,
      Authorization: `Bearer ${supabaseConfig.anonKey}`,
      'Content-Type': 'application/json;charset=UTF-8',
      'X-Supabase-Api-Version': SUPABASE_API_VERSION,
    },
    body: JSON.stringify({
      email,
      type: 'signup',
      gotrue_meta_security: {},
      code_challenge: null,
      code_challenge_method: null,
    }),
  });

  if (!resp.ok) {
    const payload = await resp.json().catch(() => ({}));
    return { errorMessage: extractGoTrueErrorMessage(payload, `Resend failed (HTTP ${resp.status})`) };
  }
  return { errorMessage: null };
}

async function supabaseAuthSignInWithOtp(
  supabaseConfig: { url: string; anonKey: string },
  email: string,
  emailRedirectTo: string
): Promise<{ errorMessage: string | null }> {
  const endpoint = `${supabaseConfig.url}/auth/v1/otp?redirect_to=${encodeURIComponent(emailRedirectTo)}`;
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      apikey: supabaseConfig.anonKey,
      Authorization: `Bearer ${supabaseConfig.anonKey}`,
      'Content-Type': 'application/json;charset=UTF-8',
      'X-Supabase-Api-Version': SUPABASE_API_VERSION,
    },
    body: JSON.stringify({
      email,
      data: {},
      create_user: true,
      gotrue_meta_security: {},
      code_challenge: null,
      code_challenge_method: null,
    }),
  });

  if (!resp.ok) {
    const payload = await resp.json().catch(() => ({}));
    return { errorMessage: extractGoTrueErrorMessage(payload, `OTP request failed (HTTP ${resp.status})`) };
  }
  return { errorMessage: null };
}

async function handleRegistrationStatus(request: Request, env: Env): Promise<Response> {
  const corsHeaders = buildCorsHeaders(request);
  try {
    const supabaseConfig = getSupabaseConfig(env);
    const clientIp = extractClientIp(request);
    const policy = await getServerRegistrationPolicy(supabaseConfig);
    const state = await getIpRegistrationState(clientIp, policy, supabaseConfig);
    const configured = isTurnstileSecretConfigured(env.TURNSTILE_SECRET_KEY);
    const required = isWorkerProduction(request, env) || configured;
    const statusPayload = buildRegistrationStatusPayload(state, policy, required, configured);
    return jsonResponse({ success: true, ...statusPayload }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse(
      { success: false, error: err?.message || 'Status lookup failed' },
      500,
      corsHeaders
    );
  }
}

async function handleRegisterOtp(request: Request, env: Env): Promise<Response> {
  const corsHeaders = buildCorsHeaders(request);
  try {
    const supabaseConfig = getSupabaseConfig(env);
    const clientIp = extractClientIp(request);
    const policy = await getServerRegistrationPolicy(supabaseConfig);
    const state = await getIpRegistrationState(clientIp, policy, supabaseConfig);
    const configured = isTurnstileSecretConfigured(env.TURNSTILE_SECRET_KEY);
    const required = isWorkerProduction(request, env) || configured;
    const statusPayload = buildRegistrationStatusPayload(state, policy, required, configured);

    const reqBody = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const actionRaw = String(reqBody?.action || 'signup').trim().toLowerCase();
    const action: 'signup' | 'resend' | 'recover' | 'oauth_check' =
      actionRaw === 'resend' || actionRaw === 'recover' || actionRaw === 'oauth_check'
        ? actionRaw
        : 'signup';

    if (action === 'oauth_check') {
      return jsonResponse({ success: true, allowed: true, ...statusPayload }, 200, corsHeaders);
    }

    const windowSec = parsePositiveIntEnv(env.SIGNUP_RATE_LIMIT_WINDOW_SEC, 900, 60, 86400);
    const ipMax = parsePositiveIntEnv(env.SIGNUP_IP_RATE_LIMIT_MAX, 10, 1, 200);
    const ipRate = await checkSharedD1RateLimit(env.CATALOG_DB, {
      bucketKey: `signup_otp_ip:${clientIp}`,
      limit: ipMax,
      windowSeconds: windowSec,
    });
    const rateHeaders = { ...corsHeaders, ...buildRateLimitHeaders(ipRate) };
    if (!ipRate.allowed) {
      return jsonResponse(
        {
          success: false,
          ...statusPayload,
          error: 'অনেকবার OTP অনুরোধ পাঠানো হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।',
        },
        429,
        rateHeaders
      );
    }

    const turnstileOutcome = await verifyWorkerTurnstile(request, env, reqBody?.turnstileToken, clientIp);
    if (!turnstileOutcome.ok) {
      return jsonResponse(
        {
          success: false,
          ...statusPayload,
          error:
            turnstileOutcome.reason === 'missing_secret_production'
              ? TURNSTILE_MISCONFIGURED_MSG
              : TURNSTILE_FAIL_MSG,
        },
        turnstileOutcome.httpStatus || 403,
        rateHeaders
      );
    }

    const cleanEmail = String(reqBody?.email || '').trim().toLowerCase().slice(0, 160);
    if (!cleanEmail || !REG_EMAIL_REGEX.test(cleanEmail)) {
      return jsonResponse(
        {
          success: false,
          ...statusPayload,
          error: 'সঠিক ইমেইল এড্রেস প্রদান করুন।',
        },
        400,
        rateHeaders
      );
    }

    const emailMax = parsePositiveIntEnv(env.SIGNUP_EMAIL_RATE_LIMIT_MAX, 5, 1, 50);
    const emailRate = await checkSharedD1RateLimit(env.CATALOG_DB, {
      bucketKey: `signup_otp_email:${cleanEmail}`,
      limit: emailMax,
      windowSeconds: windowSec,
    });
    if (!emailRate.allowed) {
      return jsonResponse(
        {
          success: false,
          ...statusPayload,
          error: 'এই ইমেইলে অনেকবার OTP অনুরোধ করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।',
        },
        429,
        { ...corsHeaders, ...buildRateLimitHeaders(emailRate) }
      );
    }

    const emailRedirectTo = resolveSafeEmailRedirectUrl(reqBody?.redirectTo);

    if (action === 'signup') {
      const tempPass = `Bexo!${generateRandomHex(12)}9#A`;
      const { user: signUpUser, errorMessage: signUpErrMsg } = await supabaseAuthSignUp(
        supabaseConfig,
        cleanEmail,
        tempPass,
        emailRedirectTo
      );

      const errMsgLower = (signUpErrMsg || '').toLowerCase();
      const isAlreadyRegistered =
        (signUpUser &&
          Array.isArray(signUpUser.identities) &&
          signUpUser.identities.length === 0) ||
        errMsgLower.includes('already registered') ||
        errMsgLower.includes('already exists') ||
        errMsgLower.includes('user exists');

      if (isAlreadyRegistered) {
        return jsonResponse(
          {
            success: true,
            existingAccount: true,
            email: cleanEmail,
            ...statusPayload,
          },
          200,
          corsHeaders
        );
      }

      if (signUpErrMsg) {
        const isRate =
          errMsgLower.includes('rate limit') || errMsgLower.includes('too many requests');
        return jsonResponse(
          {
            success: false,
            ...statusPayload,
            error: signUpErrMsg,
          },
          isRate ? 429 : 400,
          corsHeaders
        );
      }
    } else if (action === 'recover') {
      const { errorMessage } = await supabaseAuthResendSignup(
        supabaseConfig,
        cleanEmail,
        emailRedirectTo
      );
      if (errorMessage) {
        const errLower = errorMessage.toLowerCase();
        const isRate = errLower.includes('rate limit') || errLower.includes('too many requests');
        return jsonResponse(
          {
            success: false,
            ...statusPayload,
            error: errorMessage,
          },
          isRate ? 429 : 400,
          corsHeaders
        );
      }
    } else {
      // resend
      let { errorMessage } = await supabaseAuthResendSignup(
        supabaseConfig,
        cleanEmail,
        emailRedirectTo
      );
      if (errorMessage) {
        const res2 = await supabaseAuthSignInWithOtp(supabaseConfig, cleanEmail, emailRedirectTo);
        errorMessage = res2.errorMessage;
      }
      if (errorMessage) {
        const errLower = errorMessage.toLowerCase();
        const isRate = errLower.includes('rate limit') || errLower.includes('too many requests');
        return jsonResponse(
          {
            success: false,
            ...statusPayload,
            error: errorMessage,
          },
          isRate ? 429 : 400,
          corsHeaders
        );
      }
    }

    return jsonResponse(
      {
        success: true,
        existingAccount: false,
        otpSent: true,
        email: cleanEmail,
        ...statusPayload,
      },
      200,
      corsHeaders
    );
  } catch (err: any) {
    return jsonResponse(
      {
        success: false,
        error: err?.message || 'OTP পাঠাতে সমস্যা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।',
      },
      500,
      corsHeaders
    );
  }
}

async function handleRegisterComplete(request: Request, env: Env): Promise<Response> {
  const corsHeaders = buildCorsHeaders(request);
  try {
    const authHeader = String(request.headers.get('authorization') || '');
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return jsonResponse(
        { success: false, error: 'অনুগ্রহ করে আগে লগইন বা OTP যাচাই করুন।' },
        401,
        corsHeaders
      );
    }

    const supabaseConfig = getSupabaseConfig(env);
    const userResp = await fetch(`${supabaseConfig.url}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: supabaseConfig.anonKey,
        Authorization: `Bearer ${token}`,
      },
    });

    if (!userResp.ok) {
      return jsonResponse(
        { success: false, error: 'অবৈধ সেশন। অনুগ্রহ করে পুনরায় লগইন করুন।' },
        401,
        corsHeaders
      );
    }

    const userData = (await userResp.json().catch(() => null)) as SupabaseUser | null;
    if (!userData?.id) {
      return jsonResponse(
        { success: false, error: 'অবৈধ সেশন। অনুগ্রহ করে পুনরায় লগইন করুন।' },
        401,
        corsHeaders
      );
    }

    const userId = userData.id;
    const clientIp = extractClientIp(request);
    const policy = await getServerRegistrationPolicy(supabaseConfig);
    const state = await getIpRegistrationState(clientIp, policy, supabaseConfig);
    const configured = isTurnstileSecretConfigured(env.TURNSTILE_SECRET_KEY);
    const required = isWorkerProduction(request, env) || configured;
    const statusPayload = buildRegistrationStatusPayload(state, policy, required, configured);

    let existingProf: { profile_completed?: boolean } | null = null;
    try {
      const profResp = await fetch(
        `${supabaseConfig.url}/rest/v1/profiles?id=eq.${encodeURIComponent(
          userId
        )}&select=profile_completed&limit=1`,
        {
          method: 'GET',
          headers: {
            apikey: supabaseConfig.anonKey,
            Authorization: `Bearer ${token}`,
          },
        }
      );
      if (profResp.ok) {
        const rows = (await profResp.json().catch(() => [])) as Array<{
          profile_completed?: boolean;
        }>;
        existingProf = Array.isArray(rows) ? rows[0] || null : null;
      }
    } catch {
      // ignore profile pre-check failure
    }

    if (existingProf?.profile_completed || state.completed_user_ids.includes(userId)) {
      return jsonResponse(
        { success: true, allowed: true, alreadyCompleted: true, ...statusPayload },
        200,
        corsHeaders
      );
    }

    return jsonResponse({ success: true, allowed: true, ...statusPayload }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse(
      { success: false, error: err?.message || 'Registration check failed' },
      500,
      corsHeaders
    );
  }
}

async function handleAuthLogin(request: Request, env: Env): Promise<Response> {
  const corsHeaders = buildCorsHeaders(request);
  try {
    const supabaseConfig = getSupabaseConfig(env);
    const clientIp = extractClientIp(request);
    const reqBody = (await request.json().catch(() => ({}))) as Record<string, unknown>;

    const loginRate = await checkSharedD1RateLimit(env.CATALOG_DB, {
      bucketKey: `auth_login_ip:${clientIp}`,
      limit: 30,
      windowSeconds: 60,
    });
    if (!loginRate.allowed) {
      return jsonResponse(
        { success: false, error: 'অনেকবার চেষ্টা করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' },
        429,
        { ...corsHeaders, ...buildRateLimitHeaders(loginRate) }
      );
    }

    const turnstileOutcome = await verifyWorkerTurnstile(request, env, reqBody?.turnstileToken, clientIp);
    if (!turnstileOutcome.ok) {
      return jsonResponse(
        {
          success: false,
          error:
            turnstileOutcome.reason === 'missing_secret_production'
              ? TURNSTILE_MISCONFIGURED_MSG
              : TURNSTILE_FAIL_MSG,
        },
        turnstileOutcome.httpStatus || 403,
        corsHeaders
      );
    }

    const actionRaw = String(reqBody?.action || 'password').trim().toLowerCase();
    const action: 'password' | 'otp' = actionRaw === 'otp' ? 'otp' : 'password';
    const cleanEmail = String(reqBody?.email || '').trim().toLowerCase().slice(0, 160);

    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
      return jsonResponse({ success: false, error: 'সঠিক ইমেইল ঠিকানা প্রদান করুন।' }, 400, corsHeaders);
    }

    if (action === 'otp') {
      const emailRedirectTo = resolveSafeEmailRedirectUrl(reqBody?.redirectTo);
      const endpoint = `${supabaseConfig.url}/auth/v1/otp?redirect_to=${encodeURIComponent(emailRedirectTo)}`;
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          apikey: supabaseConfig.anonKey,
          Authorization: `Bearer ${supabaseConfig.anonKey}`,
          'Content-Type': 'application/json;charset=UTF-8',
          'X-Supabase-Api-Version': SUPABASE_API_VERSION,
        },
        body: JSON.stringify({
          email: cleanEmail,
          data: {},
          create_user: false,
          gotrue_meta_security: {},
          code_challenge: null,
          code_challenge_method: null,
        }),
      });
      const payload = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
      if (!resp.ok) {
        return jsonResponse(
          { success: false, error: extractGoTrueErrorMessage(payload, `OTP failed (HTTP ${resp.status})`) },
          resp.status >= 400 && resp.status < 500 ? resp.status : 400,
          corsHeaders
        );
      }
      return jsonResponse({ success: true }, 200, corsHeaders);
    }

    const password = typeof reqBody?.password === 'string' ? reqBody.password : '';
    if (!password) {
      return jsonResponse({ success: false, error: 'ইমেইল এবং পাসওয়ার্ড উভয়ই প্রদান করুন।' }, 400, corsHeaders);
    }

    const resp = await fetch(`${supabaseConfig.url}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: {
        apikey: supabaseConfig.anonKey,
        Authorization: `Bearer ${supabaseConfig.anonKey}`,
        'Content-Type': 'application/json;charset=UTF-8',
        'X-Supabase-Api-Version': SUPABASE_API_VERSION,
      },
      body: JSON.stringify({
        email: cleanEmail,
        password,
        gotrue_meta_security: {},
      }),
    });

    const payload = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
    if (!resp.ok || !payload?.access_token) {
      return jsonResponse(
        {
          success: false,
          error: extractGoTrueErrorMessage(payload, `Login failed (HTTP ${resp.status})`),
        },
        resp.status >= 400 && resp.status < 500 ? resp.status : 401,
        corsHeaders
      );
    }

    const loginUser = payload.user as { id?: string; email?: string | null; user_metadata?: Record<string, any> } | undefined;
    if (loginUser?.id && loginUser?.email) {
      void checkAndNotifyNewDeviceLoginWorker(env, request, {
        id: String(loginUser.id),
        email: String(loginUser.email).trim().toLowerCase(),
        user_metadata: loginUser.user_metadata,
      }).catch(() => {});
    }

    return jsonResponse(
      {
        success: true,
        session: {
          access_token: payload.access_token,
          refresh_token: payload.refresh_token,
          expires_in: payload.expires_in,
          expires_at: payload.expires_at,
          token_type: payload.token_type,
          user: payload.user,
        },
        user: payload.user || null,
      },
      200,
      corsHeaders
    );
  } catch (err: any) {
    return jsonResponse(
      { success: false, error: err?.message || 'লগইন করতে সমস্যা হয়েছে।' },
      500,
      corsHeaders
    );
  }
}

async function handleContactSubmit(request: Request, env: Env): Promise<Response> {
  const corsHeaders = buildCorsHeaders(request);
  try {
    const supabaseConfig = getSupabaseConfig(env);
    const clientIp = extractClientIp(request);
    const reqBody = (await request.json().catch(() => ({}))) as Record<string, unknown>;

    const contactRate = await checkSharedD1RateLimit(env.CATALOG_DB, {
      bucketKey: `contact_ip:${clientIp}`,
      limit: 5,
      windowSeconds: 60,
    });
    if (!contactRate.allowed) {
      return jsonResponse(
        { success: false, error: 'অনেকবার অনুরোধ পাঠানো হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' },
        429,
        { ...corsHeaders, ...buildRateLimitHeaders(contactRate) }
      );
    }

    const turnstileOutcome = await verifyWorkerTurnstile(request, env, reqBody?.turnstileToken, clientIp);
    if (!turnstileOutcome.ok) {
      return jsonResponse(
        {
          success: false,
          error:
            turnstileOutcome.reason === 'missing_secret_production'
              ? TURNSTILE_MISCONFIGURED_MSG
              : TURNSTILE_FAIL_MSG,
        },
        turnstileOutcome.httpStatus || 403,
        corsHeaders
      );
    }

    const name = String(reqBody?.name || '').trim().slice(0, 100);
    const phone = String(reqBody?.phone || '').trim().slice(0, 30);
    const email = String(reqBody?.email || '').trim().slice(0, 120);
    const message = String(reqBody?.message || '').trim().slice(0, 1500);

    if (!name || !phone || !message) {
      return jsonResponse({ success: false, error: 'নাম, মোবাইল নম্বর এবং বার্তা আবশ্যক।' }, 400, corsHeaders);
    }

    const phoneDigits = phone.replace(/\D/g, '');
    if (phoneDigits.length < 10) {
      return jsonResponse({ success: false, error: 'সঠিক মোবাইল নম্বর প্রদান করুন।' }, 400, corsHeaders);
    }

    if (email && !EMAIL_REGEX.test(email)) {
      return jsonResponse({ success: false, error: 'সঠিক ইমেইল ঠিকানা প্রদান করুন।' }, 400, corsHeaders);
    }

    if (supabaseConfig.serviceRoleKey) {
      const resp = await fetch(`${supabaseConfig.url}/rest/v1/admin_notifications`, {
        method: 'POST',
        headers: {
          apikey: supabaseConfig.serviceRoleKey,
          Authorization: `Bearer ${supabaseConfig.serviceRoleKey}`,
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        },
        body: JSON.stringify({
          actor_name: name,
          type: 'contact_inquiry',
          tag: 'MESSAGE',
          entity_type: 'contact_inquiry',
          entity_id: `contact-${Date.now()}`,
          title: 'হোমপেজ থেকে নতুন যোগাযোগ বার্তা',
          body: `${name} · ${message.slice(0, 200)}`,
          url: '/admin/support',
          severity: 'info',
          is_read: false,
        }),
      });
      if (!resp.ok) {
        const errJson = (await resp.json().catch(() => ({}))) as { message?: string };
        return jsonResponse(
          { success: false, error: errJson?.message || 'সার্ভারে মেসেজ সংরক্ষণ করা যায়নি।' },
          500,
          corsHeaders
        );
      }
      return jsonResponse({ success: true }, 200, corsHeaders);
    }

    const rpcResp = await fetch(`${supabaseConfig.url}/rest/v1/rpc/submit_contact_inquiry_public`, {
      method: 'POST',
      headers: {
        apikey: supabaseConfig.anonKey,
        Authorization: `Bearer ${supabaseConfig.anonKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        p_name: name,
        p_phone: phone,
        p_email: email,
        p_message: message,
      }),
    });

    if (!rpcResp.ok) {
      const errJson = (await rpcResp.json().catch(() => ({}))) as { code?: string; message?: string };
      const code = String(errJson?.code || '');
      const msg = String(errJson?.message || '');
      if (code === 'PGRST202' || /submit_contact_inquiry_public/i.test(msg)) {
        return jsonResponse(
          {
            success: false,
            error:
              'যোগাযোগ ফর্মের ডাটাবেজ ফাংশনটি এখনো সক্রিয় করা হয়নি। দয়া করে আমাদের WhatsApp বা হেল্পলাইনে যোগাযোগ করুন।',
          },
          503,
          corsHeaders
        );
      }
      return jsonResponse({ success: false, error: msg || 'সার্ভারে মেসেজ পাঠাতে সমস্যা হয়েছে।' }, 500, corsHeaders);
    }

    return jsonResponse({ success: true }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ success: false, error: err?.message || 'Internal server error' }, 500, corsHeaders);
  }
}

function handleCorsPreflight(request: Request): Response {
  const origin = (request.headers.get('origin') || '').trim();
  if (origin && !isAllowedOrigin(origin, request)) {
    return new Response(null, { status: 403 });
  }
  return new Response(null, {
    status: 204,
    headers: buildCorsHeaders(request),
  });
}

const WORKER_POPCOUNT = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  let c = 0;
  let v = i;
  while (v) {
    c += v & 1;
    v >>= 1;
  }
  WORKER_POPCOUNT[i] = c;
}

interface WorkerVisualFp {
  dhash: Uint8Array;
  centerDhash: Uint8Array;
  gridRgb: Uint8Array;
  centerRgb: Uint8Array;
  hueHist: Float32Array;
}

function decodeWorkerVisualFp(row: any): WorkerVisualFp | null {
  try {
    if (!row?.dhash_b64 || !row?.center_dhash_b64 || !row?.grid_rgb_b64 || !row?.center_rgb_b64) {
      return null;
    }
    const b64ToBytes = (b64: string) => {
      const bin = atob(String(b64));
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      return arr;
    };
    const dhash = b64ToBytes(row.dhash_b64);
    const centerDhash = b64ToBytes(row.center_dhash_b64);
    const gridRgb = b64ToBytes(row.grid_rgb_b64);
    const centerRgb = b64ToBytes(row.center_rgb_b64);
    const hueArr = Array.isArray(row.hue_hist) ? row.hue_hist : [];
    const hueHist = new Float32Array(13);
    for (let i = 0; i < 13; i++) hueHist[i] = Number(hueArr[i]) || 0;
    if (dhash.length < 8 || centerDhash.length < 8) return null;
    return { dhash, centerDhash, gridRgb, centerRgb, hueHist };
  } catch {
    return null;
  }
}

function workerDhashSim(a: Uint8Array, b: Uint8Array): number {
  let diff = 0;
  for (let i = 0; i < 8; i++) diff += WORKER_POPCOUNT[a[i] ^ b[i]];
  return 1 - diff / 64;
}

function workerRgbSim(a: Uint8Array, b: Uint8Array): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let diff = 0;
  for (let i = 0; i < len; i++) diff += Math.abs(a[i] - b[i]);
  return 1 - diff / (len * 255);
}

function workerCosineSim(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  for (let i = 0; i < a.length && i < b.length; i++) dot += a[i] * b[i];
  return Math.max(0, Math.min(1, dot));
}

async function handleVisualSearchWorker(request: Request, env: Env): Promise<Response> {
  const corsHeaders = buildCorsHeaders(request);
  try {
    const supabaseConfig = getSupabaseConfig(env);
    const body = (await request.json().catch(() => ({}))) as Record<string, any>;
    const keyword = String(body?.keyword || '').trim().slice(0, 120).toLowerCase();
    const fileName = String(body?.fileName || '').trim().slice(0, 120).toLowerCase();
    const queryFp = body?.queryFingerprint ? decodeWorkerVisualFp(body.queryFingerprint) : null;

    if (!queryFp && !keyword && !fileName) {
      return jsonResponse({ success: false, error: 'অনুগ্রহ করে প্রোডাক্টের একটি ছবি আপলোড করুন।' }, 400, corsHeaders);
    }

    const headers = {
      apikey: supabaseConfig.serviceRoleKey || supabaseConfig.anonKey,
      Authorization: `Bearer ${supabaseConfig.serviceRoleKey || supabaseConfig.anonKey}`,
    };

    const fileBase = fileName.replace(/\.[^/.]+$/, '').trim();
    const genericTokens = new Set([
      'img', 'image', 'photo', 'pic', 'picture', 'screenshot', 'screen', 'shot',
      'whatsapp', 'wa', 'dsc', 'cam', 'camera', 'received', 'fb', 'download',
      'untitled', 'file', 'media', 'pxl', 'mvimg', 'edited', 'copy', 'snap', 'saved'
    ]);
    const fileTokens = fileBase
      .split(/[\s._-]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 4 && !genericTokens.has(t));
    const hasExactAssetName = fileBase.length >= 5 && (/\d{5,}/.test(fileBase) || fileTokens.length > 0);
    const keywordTokens = keyword.split(/\s+/).filter((t) => t.length >= 2);

    let topMatchIds: string[] = [];

    // 1. Score precomputed hashes if product_visual_hashes table exists
    if (queryFp) {
      const hashResp = await fetch(
        `${supabaseConfig.url}/rest/v1/product_visual_hashes?select=product_id,image_url,dhash_b64,center_dhash_b64,grid_rgb_b64,center_rgb_b64,hue_hist,search_text,image_tokens&limit=4000`,
        { headers }
      );
      if (hashResp.ok) {
        const hashRows = (await hashResp.json().catch(() => [])) as any[];
        if (Array.isArray(hashRows) && hashRows.length > 0) {
          const scored: Array<{ id: string; score: number }> = [];
          for (const row of hashRows) {
            const fp = decodeWorkerVisualFp(row);
            if (!fp || !row?.product_id) continue;
            const searchText = String(row.search_text || '').toLowerCase();
            const imageTokens = String(row.image_tokens || '').toLowerCase();
            const fullDhash = workerDhashSim(queryFp.dhash, fp.dhash);
            const centerDhash = Math.max(
              workerDhashSim(queryFp.centerDhash, fp.centerDhash),
              workerDhashSim(queryFp.dhash, fp.centerDhash),
              workerDhashSim(queryFp.centerDhash, fp.dhash)
            );
            const bestDhash = Math.max(fullDhash, centerDhash);
            const dhashMatch = Math.round(bestDhash * 100);
            let score =
              bestDhash * 40 +
              workerRgbSim(queryFp.centerRgb, fp.centerRgb) * 24 +
              workerRgbSim(queryFp.gridRgb, fp.gridRgb) * 18 +
              workerCosineSim(queryFp.hueHist, fp.hueHist) * 18;
            const exactFileHit =
              hasExactAssetName &&
              (imageTokens.includes(fileBase) ||
                (fileTokens.length > 0 && fileTokens.every((ft) => imageTokens.includes(ft) || searchText.includes(ft))));
            const kwHits = keywordTokens.filter((tk) => searchText.includes(tk)).length;
            if (exactFileHit) score += 45;
            if (keywordTokens.length > 0 && kwHits > 0) score += (kwHits / keywordTokens.length) * 32;
            if ((score >= 70 && dhashMatch >= 58) || dhashMatch >= 78 || (exactFileHit && score >= 72) || (kwHits > 0 && score >= 60)) {
              scored.push({ id: String(row.product_id), score });
            }
          }
          scored.sort((a, b) => b.score - a.score);
          topMatchIds = scored.slice(0, 16).map((s) => s.id);
        }
      }
    }

    const productSelect =
      'id,name,slug,code,description,category_id,category_name,image_url,gallery,regular_price,unit,rating,stock_quantity,stock_status,sizes,colors,is_active,is_new,is_boosting,is_top_selling,sort_order,created_at,updated_at';

    // 2. Fetch matched product details
    if (topMatchIds.length > 0) {
      const idFilter = encodeURIComponent(`(${topMatchIds.join(',')})`);
      const prodResp = await fetch(
        `${supabaseConfig.url}/rest/v1/products?select=${productSelect}&is_active=eq.true&id=in.${idFilter}`,
        { headers }
      );
      if (prodResp.ok) {
        const rows = (await prodResp.json().catch(() => [])) as any[];
        const byId = new Map<string, any>();
        for (const p of rows) {
          byId.set(String(p.id), {
            ...p,
            main_category_id: p.category_id || 'general',
            main_category_name: p.category_name || 'সাধারণ',
            subcategory_id: p.category_id || 'general',
            subcategory_name: p.category_name || 'সাধারণ',
          });
        }
        const ordered = topMatchIds.map((id) => byId.get(id)).filter(Boolean);
        return jsonResponse({ success: true, count: ordered.length, products: ordered }, 200, corsHeaders);
      }
    }

    // 3. Fallback: search by filename tokens or keyword directly in Supabase products
    const searchTerms = Array.from(new Set([...keywordTokens, ...fileTokens])).slice(0, 4);
    if (searchTerms.length > 0) {
      const orClauses = searchTerms
        .map((t) => t.replace(/[%*,()]/g, '').trim())
        .filter((t) => t.length >= 2)
        .flatMap((t) => [`name.ilike.*${t}*`, `image_url.ilike.*${t}*`, `code.ilike.*${t}*`])
        .join(',');
      if (orClauses) {
        const fallbackResp = await fetch(
          `${supabaseConfig.url}/rest/v1/products?select=${productSelect}&is_active=eq.true&or=${encodeURIComponent(`(${orClauses})`)}&limit=16`,
          { headers }
        );
        if (fallbackResp.ok) {
          const rows = (await fallbackResp.json().catch(() => [])) as any[];
          const mapped = (Array.isArray(rows) ? rows : []).map((p) => ({
            ...p,
            main_category_id: p.category_id || 'general',
            main_category_name: p.category_name || 'সাধারণ',
            subcategory_id: p.category_id || 'general',
            subcategory_name: p.category_name || 'সাধারণ',
          }));
          return jsonResponse({ success: true, count: mapped.length, products: mapped }, 200, corsHeaders);
        }
      }
    }

    return jsonResponse({ success: true, count: 0, products: [] }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse(
      { success: false, error: err?.message || 'ছবি দিয়ে সার্চ করতে সমস্যা হয়েছে।' },
      500,
      corsHeaders
    );
  }
}

const EMAIL_WEBHOOK_MAX_SKEW_SECONDS = 300;
const MAX_PROCESSED_WEBHOOK_IDS = 1000;
const MAX_PW_NOTIFY_PER_WINDOW = 5;
const PW_NOTIFY_WINDOW_MS = 15 * 60 * 1000;

const processedEmailWebhookIds = new Set<string>();
const passwordNotifyBuckets = new Map<string, number[]>();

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

function constantTimeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length === 0 || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

function normalizeWebhookSecret(raw: string): string {
  let clean = String(raw || '').trim();
  if (
    (clean.startsWith('"') && clean.endsWith('"')) ||
    (clean.startsWith("'") && clean.endsWith("'"))
  ) {
    clean = clean.slice(1, -1).trim();
  }
  return clean;
}

function decodeBase64ToBytes(b64: string): Uint8Array | null {
  try {
    let normalized = String(b64 || '').replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
    if (!normalized) return null;
    const mod = normalized.length % 4;
    if (mod === 2) normalized += '==';
    else if (mod === 3) normalized += '=';
    else if (mod === 1) return null;
    const bin = atob(normalized);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

function concatBytes(prefix: Uint8Array, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(prefix.length + body.length);
  out.set(prefix, 0);
  out.set(body, prefix.length);
  return out;
}

type SvixVerifyReason =
  | 'ok'
  | 'invalid_timestamp'
  | 'timestamp_out_of_tolerance'
  | 'invalid_secret_format'
  | 'signature_mismatch';

/**
 * Verifies a Svix / Resend webhook signature per spec:
 * - Secret format `whsec_<base64>` -> base64-decode substring after `whsec_` for HMAC-SHA256 key bytes
 * - Signed bytes: UTF-8(`${svix-id}.${svix-timestamp}.`) || exact raw request body bytes
 * - Header `svix-signature`: space-separated `v1,<base64sig>` entries
 * - Timestamp tolerance: ±300s (5 minutes), constant-time byte compare
 *
 * Self-check vector (synthetic key only, verified via Node crypto test):
 *   secret = "whsec_dGVzdC1zZWNyZXQta2V5LTMyLWJ5dGVzLTEyMzQ1Njc="
 *   svix-id = "msg_test123", svix-timestamp = <nowSec>, rawBody = '{"type":"email.sent"}'
 *   HMAC-SHA256(base64_decode(secret.slice(6)), `${id}.${ts}.${rawBody}`) -> base64
 */
async function verifySvixSignature(params: {
  secret: string;
  svixId: string;
  svixTimestamp: string;
  svixSignature: string;
  rawBodyBytes: Uint8Array;
}): Promise<{ ok: boolean; reason: SvixVerifyReason }> {
  const ts = Number(params.svixTimestamp);
  if (!Number.isFinite(ts) || ts <= 0) {
    return { ok: false, reason: 'invalid_timestamp' };
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - ts) > EMAIL_WEBHOOK_MAX_SKEW_SECONDS) {
    return { ok: false, reason: 'timestamp_out_of_tolerance' };
  }

  const trimmedSecret = normalizeWebhookSecret(params.secret);
  const keyBytes = trimmedSecret.startsWith('whsec_')
    ? decodeBase64ToBytes(trimmedSecret.slice(6))
    : new TextEncoder().encode(trimmedSecret);
  if (!keyBytes || keyBytes.length === 0) {
    return { ok: false, reason: 'invalid_secret_format' };
  }

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const prefixBytes = new TextEncoder().encode(`${params.svixId}.${params.svixTimestamp}.`);
  const signedBytes = concatBytes(prefixBytes, params.rawBodyBytes);
  const sigBuf = await crypto.subtle.sign('HMAC', cryptoKey, signedBytes);
  const expectedBytes = new Uint8Array(sigBuf);

  const candidates = params.svixSignature.split(/\s+/).filter(Boolean);
  for (const part of candidates) {
    const commaIdx = part.indexOf(',');
    if (commaIdx <= 0) continue;
    const version = part.slice(0, commaIdx);
    const sigB64 = part.slice(commaIdx + 1);
    if (version !== 'v1' || !sigB64) continue;
    const candidateBytes = decodeBase64ToBytes(sigB64);
    if (candidateBytes && constantTimeEqualBytes(expectedBytes, candidateBytes)) {
      return { ok: true, reason: 'ok' };
    }
  }
  return { ok: false, reason: 'signature_mismatch' };
}

const CHANGE_NOTIFY_WINDOW_MS = 10 * 60 * 1000;
const MAX_CHANGE_NOTIFY_PER_WINDOW = 15;
const MAX_SEEN_CHANGE_IDEMPOTENCY = 1500;
const changeNotifyBuckets = new Map<string, number[]>();
const seenChangeIdempotencyKeys = new Set<string>();
const seenWorkerLoginFingerprints = new Map<string, Set<string>>();
let cachedAdminEmailTemplates: { loadedAt: number; list: Array<{ id?: string; subject?: string; body?: string }> } = {
  loadedAt: 0,
  list: [],
};

function recordChangeNotifyHit(bucketKey: string, maxPerWindow = MAX_CHANGE_NOTIFY_PER_WINDOW): boolean {
  const now = Date.now();
  const cutoff = now - CHANGE_NOTIFY_WINDOW_MS;
  if (changeNotifyBuckets.size > 1500) {
    const firstKey = changeNotifyBuckets.keys().next().value;
    if (firstKey !== undefined) changeNotifyBuckets.delete(firstKey);
  }
  const recent = (changeNotifyBuckets.get(bucketKey) || []).filter((t) => t > cutoff);
  if (recent.length >= maxPerWindow) {
    changeNotifyBuckets.set(bucketKey, recent);
    return false;
  }
  recent.push(now);
  changeNotifyBuckets.set(bucketKey, recent);
  return true;
}

function getIpSubnetKey(ip: string): string {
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

async function loadAdminChangeTemplateOverrideWorker(
  env: Env,
  templateId: string
): Promise<{ subject?: string; body?: string } | null> {
  const now = Date.now();
  if (now - cachedAdminEmailTemplates.loadedAt > 60_000) {
    try {
      const cfg = getSupabaseConfig(env);
      const authKey = cfg.serviceRoleKey || cfg.anonKey;
      const resp = await fetch(
        `${cfg.url}/rest/v1/video_settings?select=premium_group_url&id=eq.admin_email_templates_v1&limit=1`,
        {
          headers: {
            apikey: authKey,
            Authorization: `Bearer ${authKey}`,
          },
        }
      );
      if (resp.ok) {
        const rows = (await resp.json().catch(() => [])) as Array<{ premium_group_url?: string }>;
        const raw = rows?.[0]?.premium_group_url;
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            cachedAdminEmailTemplates = { loadedAt: now, list: parsed };
          }
        }
      }
    } catch {
      // Fallback to built-in default template
    }
  }
  const match = cachedAdminEmailTemplates.list.find((t) => t?.id === templateId);
  if (match && (match.subject || match.body)) {
    return { subject: match.subject, body: match.body };
  }
  return null;
}

async function fetchProfileBasicWorker(
  env: Env,
  userId: string
): Promise<{ email?: string; personal_name?: string; role?: string } | null> {
  const cfg = getSupabaseConfig(env);
  if (!cfg.serviceRoleKey) return null;
  try {
    const resp = await fetch(
      `${cfg.url}/rest/v1/profiles?select=email,personal_name,role&id=eq.${encodeURIComponent(userId)}&limit=1`,
      {
        headers: {
          apikey: cfg.serviceRoleKey,
          Authorization: `Bearer ${cfg.serviceRoleKey}`,
        },
      }
    );
    if (!resp.ok) return null;
    const rows = (await resp.json().catch(() => [])) as Array<{ email?: string; personal_name?: string; role?: string }>;
    return rows?.[0] || null;
  } catch {
    return null;
  }
}

async function checkAndReserveIdempotencyWorker(
  env: Env,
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
  if (seenChangeIdempotencyKeys.has(key)) {
    return false;
  }
  const cfg = getSupabaseConfig(env);
  if (cfg.serviceRoleKey) {
    try {
      const resp = await fetch(`${cfg.url}/rest/v1/user_change_notifications?on_conflict=idempotency_key`, {
        method: 'POST',
        headers: {
          apikey: cfg.serviceRoleKey,
          Authorization: `Bearer ${cfg.serviceRoleKey}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=ignore-duplicates,return=representation',
        },
        body: JSON.stringify({
          user_id: meta.userId,
          event_type: meta.eventType,
          template_id: meta.templateId,
          idempotency_key: key,
          ip_address: meta.ipAddress,
          device_info: meta.deviceInfo,
          summary: meta.summary.slice(0, 280),
        }),
      });
      if (resp.ok) {
        const inserted = (await resp.json().catch(() => null)) as unknown[] | null;
        if (Array.isArray(inserted) && inserted.length === 0) {
          seenChangeIdempotencyKeys.add(key);
          return false;
        }
      }
    } catch {
      // Table may not be migrated yet; fall back to in-memory dedupe
    }
  }
  if (seenChangeIdempotencyKeys.size >= MAX_SEEN_CHANGE_IDEMPOTENCY) {
    const firstKey = seenChangeIdempotencyKeys.values().next().value;
    if (firstKey !== undefined) seenChangeIdempotencyKeys.delete(firstKey);
  }
  seenChangeIdempotencyKeys.add(key);
  return true;
}

async function dispatchUnifiedChangeNotificationWorker(params: {
  env: Env;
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
  const { env, userId, eventType, clientIp, userAgent } = params;
  const primaryEmail = String(params.primaryEmail || '').trim().toLowerCase();
  if (!userId || !EMAIL_REGEX.test(primaryEmail)) {
    return { notified: false, emailSent: false, inAppCreated: false, reason: 'INVALID_TARGET' };
  }

  if (!params.skipRateLimit && !recordChangeNotifyHit(`change_notify:${userId}:${eventType}`, eventType === 'password_changed' ? 5 : MAX_CHANGE_NOTIFY_PER_WINDOW)) {
    return { notified: false, emailSent: false, inAppCreated: false, reason: 'RATE_LIMITED' };
  }

  const nowIso = new Date().toISOString();
  const deviceInfo = parseDeviceInfo(userAgent);
  const rawIdem = sanitizePlainText(params.idempotencyKey, 160);
  const timeBucket = Math.floor(Date.now() / 15_000);
  const actionSig = sanitizePlainText(params.metadata?.action, 40);
  const finalIdemKey = rawIdem
    ? `${userId}:${rawIdem}`
    : `${userId}:${eventType}:${actionSig}:${timeBucket}`;

  // Fetch verified DB profile row for customer name & verified old email (never trust arbitrary client oldEmail)
  const dbProfile = await fetchProfileBasicWorker(env, userId);
  const customerName = sanitizePlainText(params.customerName || dbProfile?.personal_name, 80) || 'প্রিয় গ্রাহক';

  const sanitizedMetadata: ChangeEventMetadataInput = { ...(params.metadata || {}) };
  const recipientEmails = new Set<string>([primaryEmail]);
  if (eventType === 'email_changed') {
    const dbOldEmail = String(dbProfile?.email || '').trim().toLowerCase();
    const candidateOld = String(params.metadata?.oldEmail || '').trim().toLowerCase();
    const verifiedOldEmail =
      dbOldEmail && EMAIL_REGEX.test(dbOldEmail) && dbOldEmail !== primaryEmail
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

  const overrideTemplate = await loadAdminChangeTemplateOverrideWorker(
    env,
    buildChangeNotificationContent({ eventType, ipAddress: clientIp, userAgent, eventTimeIso: nowIso }).templateId
  );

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

  const reserved = await checkAndReserveIdempotencyWorker(env, finalIdemKey, {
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

  const cfg = getSupabaseConfig(env);
  let inAppCreated = false;
  if (cfg.serviceRoleKey) {
    try {
      const notifResp = await fetch(`${cfg.url}/rest/v1/user_notifications`, {
        method: 'POST',
        headers: {
          apikey: cfg.serviceRoleKey,
          Authorization: `Bearer ${cfg.serviceRoleKey}`,
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        },
        body: JSON.stringify({
          user_id: userId,
          type: rendered.inAppType,
          title: rendered.inAppTitle,
          body: rendered.inAppBody,
          entity_type: rendered.entityType,
          entity_id: finalIdemKey.slice(0, 120),
          url: rendered.inAppUrl,
          severity: rendered.inAppSeverity,
          is_read: false,
        }),
      });
      inAppCreated = notifResp.ok;
      if (!notifResp.ok) {
        console.warn('[ChangeNotify] in-app insert failed', { eventType, status: notifResp.status });
      }
    } catch {
      console.warn('[ChangeNotify] in-app insert error', { eventType });
    }
  }

  let emailSent = false;
  let emailReason: string | undefined;
  const resendApiKey = String(env.RESEND_API_KEY || '').trim();
  if (!resendApiKey) {
    emailReason = 'EMAIL_PROVIDER_NOT_CONFIGURED';
  } else {
    const fromRaw = String(env.EMAIL_FROM || env.RESEND_FROM || '').trim();
    const fromEmail = extractHeaderEmailAddress(fromRaw) || 'support@bexobd.online';
    const senderEmail = isBexoDomainEmail(fromEmail) ? fromEmail : 'support@bexobd.online';
    const fromHeader =
      buildFormattedFromHeader(rendered.defaultSenderName, senderEmail) ||
      `${rendered.defaultSenderName} <support@bexobd.online>`;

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
        senderEmail,
      });
      const delivery = await sendViaResend({
        resendApiKey,
        to: toEmail,
        subject: emailContent.emailSubject,
        text: emailContent.emailBody,
        html,
        from: fromHeader,
      });
      if (delivery.sent === false) {
        emailReason = 'DELIVERY_FAILED';
        console.warn('[ChangeNotify] email delivery failed', {
          eventType,
          email: maskEmailForLog(toEmail),
          ip: clientIp,
          error: delivery.error,
        });
      } else {
        emailSent = true;
      }
    }
  }

  // Record delivery status best-effort (never fail caller)
  if (cfg.serviceRoleKey) {
    try {
      await fetch(
        `${cfg.url}/rest/v1/user_change_notifications?idempotency_key=eq.${encodeURIComponent(finalIdemKey)}`,
        {
          method: 'PATCH',
          headers: {
            apikey: cfg.serviceRoleKey,
            Authorization: `Bearer ${cfg.serviceRoleKey}`,
            'Content-Type': 'application/json',
            Prefer: 'return=minimal',
          },
          body: JSON.stringify({
            email_sent: emailSent,
            in_app_created: inAppCreated,
            recipient_count: recipientEmails.size,
          }),
        }
      );
    } catch {
      // Ignore if migration not yet run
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

async function checkAndNotifyNewDeviceLoginWorker(
  env: Env,
  request: Request,
  user: { id: string; email: string; user_metadata?: Record<string, any> }
): Promise<void> {
  const clientIp = sanitizeRecordedIp(extractClientIp(request));
  const userAgent = String(request.headers.get('user-agent') || '').slice(0, 300);
  const deviceInfo = parseDeviceInfo(userAgent);
  const fingerprint = `${deviceInfo}|${getIpSubnetKey(clientIp)}`.slice(0, 160);
  const cfg = getSupabaseConfig(env);

  let isNewDevice = false;

  if (cfg.serviceRoleKey) {
    try {
      const existingResp = await fetch(
        `${cfg.url}/rest/v1/user_login_devices?select=device_fingerprint&user_id=eq.${encodeURIComponent(user.id)}&limit=50`,
        {
          headers: {
            apikey: cfg.serviceRoleKey,
            Authorization: `Bearer ${cfg.serviceRoleKey}`,
          },
        }
      );
      if (existingResp.ok) {
        const rows = (await existingResp.json().catch(() => [])) as Array<{ device_fingerprint?: string }>;
        const known = new Set(rows.map((r) => String(r?.device_fingerprint || '')));
        if (known.size > 0 && !known.has(fingerprint)) {
          isNewDevice = true;
        }
        await fetch(`${cfg.url}/rest/v1/user_login_devices?on_conflict=user_id,device_fingerprint`, {
          method: 'POST',
          headers: {
            apikey: cfg.serviceRoleKey,
            Authorization: `Bearer ${cfg.serviceRoleKey}`,
            'Content-Type': 'application/json',
            Prefer: 'resolution=merge-duplicates,return=minimal',
          },
          body: JSON.stringify({
            user_id: user.id,
            device_fingerprint: fingerprint,
            device_info: deviceInfo,
            last_ip: clientIp,
            last_seen_at: new Date().toISOString(),
          }),
        });
      }
    } catch {
      // Fallback to in-memory tracking below
    }
  } else {
    const known = seenWorkerLoginFingerprints.get(user.id) || new Set<string>();
    if (known.size > 0 && !known.has(fingerprint)) {
      isNewDevice = true;
    }
    known.add(fingerprint);
    seenWorkerLoginFingerprints.set(user.id, known);
  }

  if (isNewDevice) {
    await dispatchUnifiedChangeNotificationWorker({
      env,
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

async function handleUnifiedChangeEventWorker(request: Request, env: Env): Promise<Response> {
  const corsHeaders = buildCorsHeaders(request);
  const authHeader = request.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return jsonResponse({ success: false, error: 'অনুমোদিত লগইন সেশন প্রয়োজন।' }, 401, corsHeaders);
  }
  const jwt = authHeader.slice(7).trim();
  if (!jwt) {
    return jsonResponse({ success: false, error: 'অনুমোদিত লগইন সেশন প্রয়োজন।' }, 401, corsHeaders);
  }

  const supabaseConfig = getSupabaseConfig(env);
  const userResp = await fetch(`${supabaseConfig.url}/auth/v1/user`, {
    headers: {
      apikey: supabaseConfig.anonKey,
      Authorization: `Bearer ${jwt}`,
    },
  });
  if (!userResp.ok) {
    return jsonResponse({ success: false, error: 'সেশনের মেয়াদ শেষ বা অবৈধ।' }, 401, corsHeaders);
  }
  const caller = (await userResp.json().catch(() => null)) as {
    id?: string;
    email?: string | null;
    user_metadata?: Record<string, any>;
  } | null;
  const callerId = String(caller?.id || '').trim();
  const callerEmail = String(caller?.email || '').trim().toLowerCase();
  if (!callerId || !EMAIL_REGEX.test(callerEmail)) {
    return jsonResponse({ success: false, error: 'অবৈধ ইউজার সেশন।' }, 401, corsHeaders);
  }

  const body = (await request.json().catch(() => ({}))) as Record<string, any>;
  const eventTypeRaw = body?.eventType;
  if (!isValidChangeEventType(eventTypeRaw)) {
    return jsonResponse({ success: false, error: 'অবৈধ পরিবর্তন ইভেন্ট টাইপ।' }, 400, corsHeaders);
  }
  const eventType: ChangeNotificationEventType = eventTypeRaw;

  const clientIp = sanitizeRecordedIp(extractClientIp(request));
  const userAgent = String(request.headers.get('user-agent') || '').slice(0, 300);
  const metadata = (body?.metadata && typeof body.metadata === 'object' ? body.metadata : {}) as ChangeEventMetadataInput;
  const idempotencyKey = typeof body?.idempotencyKey === 'string' ? body.idempotencyKey : undefined;

  let targetUserId = callerId;
  let targetEmail = callerEmail;
  let targetName = String(caller?.user_metadata?.personal_name || caller?.user_metadata?.full_name || '');

  if (eventType === 'account_status_changed') {
    const adminAuth = await verifyAdminCaller(request, supabaseConfig);
    if (!adminAuth.ok) {
      return jsonResponse({ success: false, error: 'শুধুমাত্র অ্যাডমিন এই নোটিফিকেশন পাঠাতে পারবেন।' }, 403, corsHeaders);
    }
    const requestedTargetId = String(body?.targetUserId || '').trim();
    if (!requestedTargetId) {
      return jsonResponse({ success: false, error: 'targetUserId প্রয়োজন।' }, 400, corsHeaders);
    }
    const targetProfile = await fetchProfileBasicWorker(env, requestedTargetId);
    if (!targetProfile?.email || !EMAIL_REGEX.test(targetProfile.email)) {
      return jsonResponse({ success: true, notified: false, reason: 'TARGET_EMAIL_NOT_FOUND' }, 200, corsHeaders);
    }
    targetUserId = requestedTargetId;
    targetEmail = targetProfile.email.trim().toLowerCase();
    targetName = targetProfile.personal_name || '';
  }

  const result = await dispatchUnifiedChangeNotificationWorker({
    env,
    userId: targetUserId,
    primaryEmail: targetEmail,
    customerName: targetName,
    eventType,
    metadata,
    clientIp,
    userAgent,
    idempotencyKey,
    skipRateLimit: eventType === 'account_status_changed',
  });

  return jsonResponse({ success: true, ...result }, 200, corsHeaders);
}

/**
 * Backward-compatible wrapper — forwards directly into the unified change-notification handler
 * so old callers never trigger a duplicate direct email send.
 */
async function handlePasswordChangedNotify(request: Request, env: Env): Promise<Response> {
  const corsHeaders = buildCorsHeaders(request);
  const authHeader = request.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return jsonResponse({ success: false, error: 'অনুমোদিত লগইন সেশন প্রয়োজন।' }, 401, corsHeaders);
  }
  const jwt = authHeader.slice(7).trim();
  if (!jwt) {
    return jsonResponse({ success: false, error: 'অনুমোদিত লগইন সেশন প্রয়োজন।' }, 401, corsHeaders);
  }

  const supabaseConfig = getSupabaseConfig(env);
  const userResp = await fetch(`${supabaseConfig.url}/auth/v1/user`, {
    headers: {
      apikey: supabaseConfig.anonKey,
      Authorization: `Bearer ${jwt}`,
    },
  });
  if (!userResp.ok) {
    return jsonResponse({ success: false, error: 'সেশনের মেয়াদ শেষ বা অবৈধ।' }, 401, corsHeaders);
  }
  const user = (await userResp.json().catch(() => null)) as {
    id?: string;
    email?: string | null;
    user_metadata?: Record<string, any>;
  } | null;
  const userId = String(user?.id || '').trim();
  const userEmail = String(user?.email || '').trim().toLowerCase();
  if (!userId || !EMAIL_REGEX.test(userEmail)) {
    return jsonResponse({ success: false, error: 'অবৈধ ইউজার সেশন।' }, 401, corsHeaders);
  }

  const result = await dispatchUnifiedChangeNotificationWorker({
    env,
    userId,
    primaryEmail: userEmail,
    customerName: String(user?.user_metadata?.personal_name || user?.user_metadata?.full_name || ''),
    eventType: 'password_changed',
    metadata: { action: 'changed' },
    clientIp: sanitizeRecordedIp(extractClientIp(request)),
    userAgent: String(request.headers.get('user-agent') || '').slice(0, 300),
  });

  return jsonResponse({ success: true, ...result }, 200, corsHeaders);
}

async function handleEmailWebhook(request: Request, env: Env): Promise<Response> {
  const candidateSecrets = Array.from(
    new Set(
      [env.RESEND_WEBHOOK_SECRET, env.EMAIL_WEBHOOK_SECRET]
        .map((s) => normalizeWebhookSecret(String(s || '')))
        .filter(Boolean)
    )
  );
  if (candidateSecrets.length === 0) {
    return jsonResponse(
      { success: false, error: 'Webhook signing secret is not configured' },
      503,
      {}
    );
  }

  const rawBodyBytes = new Uint8Array(await request.arrayBuffer());
  if (rawBodyBytes.byteLength === 0 || rawBodyBytes.byteLength > 256_000) {
    return jsonResponse({ success: false, error: 'Invalid webhook payload' }, 400, {});
  }
  const rawBody = new TextDecoder().decode(rawBodyBytes);

  const svixId = (
    request.headers.get('svix-id') ||
    request.headers.get('webhook-id') ||
    ''
  ).trim();
  const svixTimestamp = (
    request.headers.get('svix-timestamp') ||
    request.headers.get('webhook-timestamp') ||
    ''
  ).trim();
  const svixSignature = (
    request.headers.get('svix-signature') ||
    request.headers.get('webhook-signature') ||
    ''
  ).trim();
  const sharedHeaderSecret = (request.headers.get('x-webhook-secret') || '').trim();

  let verified = false;
  let failureReason: string = 'missing_headers';
  if (svixId && svixTimestamp && svixSignature) {
    for (const secret of candidateSecrets) {
      const check = await verifySvixSignature({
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
    const enc = new TextEncoder();
    const incoming = enc.encode(sharedHeaderSecret);
    for (const secret of candidateSecrets) {
      if (constantTimeEqualBytes(incoming, enc.encode(secret))) {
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
    return jsonResponse({ success: false, error: 'Invalid webhook signature' }, 401, {});
  }

  let payload: Record<string, any> = {};
  try {
    payload = JSON.parse(rawBody) as Record<string, any>;
  } catch {
    return jsonResponse({ success: false, error: 'Malformed JSON body' }, 400, {});
  }

  const eventType = String(payload?.type || 'unknown').trim().slice(0, 80);
  const data = (payload?.data && typeof payload.data === 'object' ? payload.data : {}) as Record<string, any>;
  const providerMessageId = String(data?.email_id || data?.id || '').trim().slice(0, 120);
  const recipientsRaw = Array.isArray(data?.to) ? data.to : data?.to ? [data.to] : [];
  const primaryRecipient = String(recipientsRaw[0] || data?.email || '').trim().slice(0, 254);
  const maskedRecipient = maskEmailForLog(primaryRecipient);
  const eventId = (svixId || `${eventType}:${providerMessageId || Date.now()}`).slice(0, 160);
  const clientIp = sanitizeRecordedIp(extractClientIp(request));

  if (processedEmailWebhookIds.has(eventId)) {
    return jsonResponse({ success: true, duplicate: true, eventId }, 200, {});
  }

  const supabaseConfig = getSupabaseConfig(env);
  if (!supabaseConfig.serviceRoleKey) {
    console.error('[EmailWebhook] persist failed: SUPABASE_SERVICE_ROLE_KEY missing', {
      eventId,
      eventType,
    });
    return jsonResponse(
      { success: false, error: 'Webhook persistence unavailable' },
      500,
      {}
    );
  }

  let isDuplicate = false;
  try {
    const existingResp = await fetch(
      `${supabaseConfig.url}/rest/v1/email_webhook_events?select=id&provider_event_id=eq.${encodeURIComponent(eventId)}&limit=1`,
      {
        method: 'GET',
        headers: {
          apikey: supabaseConfig.serviceRoleKey,
          Authorization: `Bearer ${supabaseConfig.serviceRoleKey}`,
        },
      }
    );

    if (!existingResp.ok) {
      const errBody = await existingResp.text().catch(() => '');
      let errCode = '';
      let errMsg = errBody.slice(0, 200);
      try {
        const parsedErr = JSON.parse(errBody) as { code?: string; message?: string };
        if (parsedErr?.code) errCode = String(parsedErr.code);
        if (parsedErr?.message) errMsg = String(parsedErr.message).slice(0, 200);
      } catch {
        // Keep raw truncated text
      }
      console.error('[EmailWebhook] DB select failed', {
        status: existingResp.status,
        code: errCode || null,
        message: errMsg || null,
        eventId,
        eventType,
      });
      return jsonResponse(
        { success: false, error: 'Failed to persist webhook event' },
        500,
        {}
      );
    }

    const existingRows = (await existingResp.json().catch(() => null)) as Array<{ id?: string }> | null;
    if (Array.isArray(existingRows) && existingRows.length > 0) {
      isDuplicate = true;
    } else {
      const insertResp = await fetch(
        `${supabaseConfig.url}/rest/v1/email_webhook_events`,
        {
          method: 'POST',
          headers: {
            apikey: supabaseConfig.serviceRoleKey,
            Authorization: `Bearer ${supabaseConfig.serviceRoleKey}`,
            'Content-Type': 'application/json',
            Prefer: 'return=minimal',
          },
          body: JSON.stringify({
            provider: 'resend',
            provider_event_id: eventId,
            event_type: eventType,
            recipient_email: primaryRecipient || null,
            payload,
            request_ip: clientIp && clientIp !== 'unknown' ? clientIp : null,
          }),
        }
      );

      if (insertResp.status === 409) {
        isDuplicate = true;
      } else if (!insertResp.ok) {
        const errBody = await insertResp.text().catch(() => '');
        let errCode = '';
        let errMsg = errBody.slice(0, 200);
        try {
          const parsedErr = JSON.parse(errBody) as { code?: string; message?: string };
          if (parsedErr?.code) errCode = String(parsedErr.code);
          if (parsedErr?.message) errMsg = String(parsedErr.message).slice(0, 200);
        } catch {
          // Keep raw truncated text
        }
        if (errCode === '23505') {
          isDuplicate = true;
        } else {
          console.error('[EmailWebhook] DB insert failed', {
            status: insertResp.status,
            code: errCode || null,
            message: errMsg || null,
            eventId,
            eventType,
          });
          return jsonResponse(
            { success: false, error: 'Failed to persist webhook event' },
            500,
            {}
          );
        }
      }
    }
  } catch (err: any) {
    console.error('[EmailWebhook] DB insert exception', {
      message: String(err?.message || 'unknown').slice(0, 180),
      eventId,
      eventType,
    });
    return jsonResponse(
      { success: false, error: 'Failed to persist webhook event' },
      500,
      {}
    );
  }

  if (processedEmailWebhookIds.size >= MAX_PROCESSED_WEBHOOK_IDS) {
    const firstKey = processedEmailWebhookIds.values().next().value;
    if (firstKey !== undefined) processedEmailWebhookIds.delete(firstKey);
  }
  processedEmailWebhookIds.add(eventId);

  console.info('[EmailWebhook] processed', {
    eventId,
    eventType,
    duplicate: isDuplicate,
    providerMessageId: providerMessageId || null,
    recipient: maskedRecipient,
  });

  return jsonResponse({ success: true, duplicate: isDuplicate, eventId }, 200, {});
}

export default {
  async fetch(request: Request, env: Env, ctx?: ExecutionContextLike): Promise<Response> {
    { const u = new URL(request.url); if (u.pathname.startsWith("/api/sb-read/")) return handlePostgrestRead(request, env as never, (ctx ?? { waitUntil: () => undefined }) as never); }
    const url = new URL(request.url);

    if (url.hostname.toLowerCase() === 'bexobd.online' && !url.pathname.startsWith('/api/')) {
      return Response.redirect(`https://www.bexobd.online${url.pathname}${url.search}`, 301);
    }

    if (url.pathname === '/robots.txt') {
      if (request.method === 'GET' || request.method === 'HEAD') {
        return handleWorkerRobotsTxt(request, url);
      }
      return new Response('Method not allowed', { status: 405 });
    }

    if (url.pathname === '/sitemap.xml' || url.pathname === '/api/sitemap.xml') {
      if (request.method === 'GET' || request.method === 'HEAD') {
        return withCatalogEdgeCache(request, url, ctx, {}, () => handleWorkerSitemapXml(request, url, env, getSupabaseConfig(env), ctx));
      }
      return new Response('Method not allowed', { status: 405 });
    }

    if (url.pathname === '/api/media/banner' || url.pathname.startsWith('/api/media/banner/')) {
      if (request.method === 'OPTIONS') {
        return handleCorsPreflight(request);
      }
      if (request.method === 'GET' || request.method === 'HEAD') {
        return handleBannerMediaRequest(request, url, getSupabaseConfig(env), ctx);
      }
      return new Response('Method not allowed', { status: 405 });
    }

    if (url.pathname === '/api/media/category' || url.pathname.startsWith('/api/media/category/')) {
      if (request.method === 'OPTIONS') {
        return handleCorsPreflight(request);
      }
      if (request.method === 'GET' || request.method === 'HEAD') {
        return handleCategoryMediaRequest(request, url, getSupabaseConfig(env), ctx);
      }
      return new Response('Method not allowed', { status: 405 });
    }

    if (url.pathname.startsWith('/api/media/video/')) {
      if (request.method === 'OPTIONS') {
        return handleCorsPreflight(request);
      }
      if (request.method === 'GET' || request.method === 'HEAD') {
        return handleVideoMediaRequest(request, url, getSupabaseConfig(env));
      }
      return new Response('Method not allowed', { status: 405 });
    }

    if (
      url.pathname === '/api/media/product' ||
      url.pathname.startsWith('/api/media/product/') ||
      url.pathname === '/api/image-proxy'
    ) {
      if (request.method === 'OPTIONS') {
        return handleCorsPreflight(request);
      }
      if (request.method === 'GET' || request.method === 'HEAD') {
        return handleProductMediaRequest(request, url, env, getSupabaseConfig(env), ctx);
      }
      return new Response('Method not allowed', { status: 405 });
    }

    if (url.pathname.startsWith('/cdn/images/')) {
      if (request.method === 'GET' || request.method === 'HEAD') {
        const res = await handleImageCdnRequest(url, env, getSupabaseConfig(env), ctx);
        if (request.method === 'HEAD') {
          return new Response(null, { status: res.status, headers: res.headers });
        }
        return res;
      }
      return new Response('Method not allowed', { status: 405 });
    }

    if (url.pathname === '/api/admin/email/send') {
      if (request.method === 'OPTIONS') {
        return handleCorsPreflight(request);
      }
      if (request.method === 'POST') {
        return handleAdminEmailSend(request, env);
      }
    }

    if (url.pathname === '/api/auth/login') {
      if (request.method === 'OPTIONS') {
        return handleCorsPreflight(request);
      }
      if (request.method === 'POST') {
        return handleAuthLogin(request, env);
      }
      return jsonResponse({ success: false, error: 'Method not allowed' }, 405, buildCorsHeaders(request));
    }

    if (url.pathname === '/api/auth/registration-status') {
      if (request.method === 'OPTIONS') {
        return handleCorsPreflight(request);
      }
      if (request.method === 'GET') {
        return handleRegistrationStatus(request, env);
      }
      return jsonResponse({ success: false, error: 'Method not allowed' }, 405, buildCorsHeaders(request));
    }

    if (url.pathname === '/api/auth/register-otp') {
      if (request.method === 'OPTIONS') {
        return handleCorsPreflight(request);
      }
      if (request.method === 'POST') {
        return handleRegisterOtp(request, env);
      }
      return jsonResponse({ success: false, error: 'Method not allowed' }, 405, buildCorsHeaders(request));
    }

    if (url.pathname === '/api/auth/register-complete') {
      if (request.method === 'OPTIONS') {
        return handleCorsPreflight(request);
      }
      if (request.method === 'POST') {
        return handleRegisterComplete(request, env);
      }
      return jsonResponse({ success: false, error: 'Method not allowed' }, 405, buildCorsHeaders(request));
    }

    if (url.pathname === '/api/notifications/change-event') {
      if (request.method === 'OPTIONS') {
        return handleCorsPreflight(request);
      }
      if (request.method === 'POST') {
        return handleUnifiedChangeEventWorker(request, env);
      }
      return jsonResponse({ success: false, error: 'Method not allowed' }, 405, buildCorsHeaders(request));
    }

    if (url.pathname === '/api/auth/password-changed-notify') {
      if (request.method === 'OPTIONS') {
        return handleCorsPreflight(request);
      }
      if (request.method === 'POST') {
        return handlePasswordChangedNotify(request, env);
      }
      return jsonResponse({ success: false, error: 'Method not allowed' }, 405, buildCorsHeaders(request));
    }

    if (url.pathname === '/api/webhooks/email') {
      if (request.method === 'POST') {
        return handleEmailWebhook(request, env);
      }
      return jsonResponse({ success: false, error: 'Method not allowed' }, 405, {});
    }

    if (url.pathname === '/api/contact') {
      if (request.method === 'OPTIONS') {
        return handleCorsPreflight(request);
      }
      if (request.method === 'POST') {
        return handleContactSubmit(request, env);
      }
      return jsonResponse({ success: false, error: 'Method not allowed' }, 405, buildCorsHeaders(request));
    }

    if (url.pathname === '/api/products/visual-search') {
      if (request.method === 'OPTIONS') {
        return handleCorsPreflight(request);
      }
      if (request.method === 'POST') {
        return handleVisualSearchWorker(request, env);
      }
      return jsonResponse({ success: false, error: 'Method not allowed' }, 405, buildCorsHeaders(request));
    }

    if (url.pathname.startsWith('/api/ai-support') || url.pathname.startsWith('/api/sub-admin/ai-support')) {
      const corsHeaders = buildCorsHeaders(request);
      const aiResponse = await handleAiSupportWorkerRequest(
        request,
        url,
        getSupabaseConfig(env),
        corsHeaders
      );
      if (aiResponse) {
        return aiResponse;
      }
    }

    if (url.pathname === '/api/admin/catalog/sync') {
      const corsHeaders = buildCorsHeaders(request);
      if (request.method === 'OPTIONS') {
        return handleCorsPreflight(request);
      }
      if (request.method !== 'GET' && request.method !== 'POST') {
        return jsonResponse({ success: false, error: 'Method not allowed' }, 405, corsHeaders);
      }

      const supabaseConfig = getSupabaseConfig(env);
      const auth = await verifyAdminOrSubAdminPermission(request, supabaseConfig, 'manage_products');
      if (auth.ok === false) {
        const denied = auth as { ok: false; status: number; error: string };
        return jsonResponse({ success: false, error: denied.error }, denied.status, corsHeaders);
      }

      if (request.method === 'GET') {
        const statusPayload = await getManualCatalogSyncStatus(env);
        return jsonResponse(statusPayload, 200, {
          ...corsHeaders,
          'Cache-Control': 'no-store',
        });
      }

      if (!isCatalogManualSyncEnabled(env)) {
        return jsonResponse(
          {
            success: false,
            error:
              'Manual catalog sync is disabled (CATALOG_MANUAL_SYNC_ENABLED is off). Enable explicitly to run an incremental sync.',
            code: 'CATALOG_MANUAL_SYNC_DISABLED',
          },
          503,
          corsHeaders
        );
      }

      if (!env.CATALOG_DB) {
        return jsonResponse(
          {
            success: false,
            error: 'CATALOG_DB binding is not configured.',
            code: 'D1_NOT_CONFIGURED',
          },
          503,
          corsHeaders
        );
      }
      if (!supabaseConfig.serviceRoleKey) {
        return jsonResponse(
          {
            success: false,
            error: 'SUPABASE_SERVICE_ROLE_KEY is not configured in Worker secrets.',
            code: 'SERVICE_ROLE_MISSING',
          },
          503,
          corsHeaders
        );
      }

      let reqBody: Record<string, unknown> = {};
      try {
        const rawText = await request.text();
        if (rawText && rawText.trim()) {
          const parsed = JSON.parse(rawText);
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            return jsonResponse({ success: false, error: 'Invalid JSON request body' }, 400, corsHeaders);
          }
          reqBody = parsed as Record<string, unknown>;
        }
      } catch {
        return jsonResponse({ success: false, error: 'Invalid JSON request body' }, 400, corsHeaders);
      }

      if (reqBody.mode === 'full') {
        return jsonResponse(
          {
            success: false,
            error: 'Full sync is permanently disabled in Phase 3. Use incremental resumable sync only.',
            code: 'FULL_SYNC_DISABLED',
          },
          400,
          corsHeaders
        );
      }

      if (reqBody.mode !== undefined && reqBody.mode !== 'incremental' && reqBody.mode !== 'backfill_missing') {
        return jsonResponse(
          {
            success: false,
            error: 'Only incremental or backfill_missing sync mode is allowed.',
            code: 'INVALID_SYNC_MODE',
          },
          400,
          corsHeaders
        );
      }
      const missingOnly = reqBody.mode === 'backfill_missing';

      const validScopes = new Set<ManualSyncScope>([
        'tombstones',
        'categories',
        'banners',
        'settings',
        'products',
      ]);
      const scopes = Array.isArray(reqBody.scopes)
        ? (reqBody.scopes as unknown[])
            .map((s) => String(s))
            .filter((s): s is ManualSyncScope => validScopes.has(s as ManualSyncScope))
        : missingOnly
          ? (['products'] as ManualSyncScope[])
          : undefined;

      const clampInt = (val: unknown, min: number, max: number): number | undefined => {
        if (typeof val !== 'number' || !Number.isFinite(val)) return undefined;
        return Math.min(max, Math.max(min, Math.floor(val)));
      };

      const maxRowsPerRun = clampInt(reqBody.maxRowsPerRun, 50, 25_000);
      const maxRequestsPerRun = clampInt(reqBody.maxRequestsPerRun, 2, 40);
      const productPageSize = clampInt(reqBody.productPageSize, 50, 1000);

      const syncResult = await runManualIncrementalCatalogSync(env, supabaseConfig, {
        ctx,
        missingOnly,
        ...(scopes && scopes.length > 0 ? { scopes } : {}),
        ...(maxRowsPerRun !== undefined ? { maxRowsPerRun } : {}),
        ...(maxRequestsPerRun !== undefined ? { maxRequestsPerRun } : {}),
        ...(productPageSize !== undefined ? { productPageSize } : {}),
      });

      if (syncResult.success || syncResult.snapshot_published) {
        await purgeCatalogEdgeCacheEntries(url, ctx).catch(() => 0);
      }

      const httpStatus =
        syncResult.code === 'SYNC_ALREADY_IN_PROGRESS'
          ? 409
          : syncResult.code === 'D1_WRITE_LIMIT'
            ? 429
            : syncResult.code === 'CATALOG_MANUAL_SYNC_DISABLED' ||
                syncResult.code === 'D1_NOT_CONFIGURED' ||
                syncResult.code === 'SERVICE_ROLE_MISSING'
              ? 503
              : syncResult.success || syncResult.sync_status === 'partial'
                ? 200
                : 502;
      return jsonResponse(syncResult, httpStatus, {
        ...corsHeaders,
        'Cache-Control': 'no-store',
      });
    }

    if (url.pathname === '/api/admin/catalog/sync-products') {
      const corsHeaders = buildCorsHeaders(request);
      if (request.method === 'OPTIONS') {
        return handleCorsPreflight(request);
      }
      if (request.method !== 'POST') {
        return jsonResponse({ success: false, error: 'Method not allowed' }, 405, corsHeaders);
      }

      const supabaseConfig = getSupabaseConfig(env);
      const auth = await verifyAdminOrSubAdminPermission(request, supabaseConfig, 'manage_products');
      if (auth.ok === false) {
        const denied = auth as { ok: false; status: number; error: string };
        return jsonResponse({ success: false, error: denied.error }, denied.status, corsHeaders);
      }

      if (!isCatalogEventSyncEnabled(env)) {
        return jsonResponse(
          {
            success: false,
            error:
              'Changed-ID product event sync is disabled (CATALOG_EVENT_SYNC_ENABLED is off).',
            code: 'CATALOG_EVENT_SYNC_DISABLED',
            kv_writes: 0,
            kv_published: false,
            kv_propagation: 'deferred_no_full_rebuild',
          },
          503,
          { ...corsHeaders, 'Cache-Control': 'no-store' }
        );
      }

      if (!env.CATALOG_DB) {
        return jsonResponse(
          {
            success: false,
            error: 'CATALOG_DB binding is not configured.',
            code: 'D1_NOT_CONFIGURED',
          },
          503,
          { ...corsHeaders, 'Cache-Control': 'no-store' }
        );
      }

      if (!supabaseConfig.serviceRoleKey) {
        return jsonResponse(
          {
            success: false,
            error: 'SUPABASE_SERVICE_ROLE_KEY is not configured in Worker secrets.',
            code: 'SERVICE_ROLE_MISSING',
          },
          503,
          { ...corsHeaders, 'Cache-Control': 'no-store' }
        );
      }

      let rawBody: unknown;
      try {
        const rawText = await request.text();
        if (!rawText || !rawText.trim()) {
          return jsonResponse(
            { success: false, error: 'Request body is required', code: 'EMPTY_BODY' },
            400,
            { ...corsHeaders, 'Cache-Control': 'no-store' }
          );
        }
        rawBody = JSON.parse(rawText);
      } catch {
        return jsonResponse(
          { success: false, error: 'Invalid JSON request body', code: 'INVALID_JSON' },
          400,
          { ...corsHeaders, 'Cache-Control': 'no-store' }
        );
      }

      const validated = validateProductEventSyncRequest(rawBody);
      if (validated.ok === false) {
        return jsonResponse(
          { success: false, error: validated.error, code: validated.code },
          400,
          { ...corsHeaders, 'Cache-Control': 'no-store' }
        );
      }

      const eventResult = await runProductEventSync(env, supabaseConfig, validated.value, { ctx });
      if (eventResult.rows_changed > 0 && eventResult.affected_slugs.length > 0) {
        await purgeProductEdgeCacheEntries(url, eventResult.affected_slugs, ctx).catch(() => 0);
      }
      if (eventResult.kv_published) {
        await purgeCatalogEdgeCacheEntries(url, ctx).catch(() => 0);
      }

      const httpStatus =
        eventResult.code === 'D1_WRITE_LIMIT'
          ? 429
          : eventResult.code === 'CATALOG_EVENT_SYNC_DISABLED' ||
              eventResult.code === 'D1_NOT_CONFIGURED' ||
              eventResult.code === 'SERVICE_ROLE_MISSING'
            ? 503
            : eventResult.kv_propagation === 'refresh_failed' || eventResult.sync_status === 'blocked'
              ? 502
              : eventResult.success || eventResult.sync_status === 'partial'
                ? 200
                : 502;
      return jsonResponse(eventResult, httpStatus, {
        ...corsHeaders,
        'Cache-Control': 'no-store',
      });
    }

    if (url.pathname === '/api/admin/invalidate-catalog-cache') {
      const corsHeaders = buildCorsHeaders(request);
      if (request.method === 'OPTIONS') {
        return handleCorsPreflight(request);
      }
      if (request.method !== 'POST') {
        return jsonResponse({ success: false, error: 'Method not allowed' }, 405, corsHeaders);
      }

      const supabaseConfig = getSupabaseConfig(env);
      const auth = await verifyAdminOrSubAdminPermission(request, supabaseConfig, 'manage_products');
      if (auth.ok === false) {
        const denied = auth as { ok: false; status: number; error: string };
        return jsonResponse({ success: false, error: denied.error }, denied.status, corsHeaders);
      }

      resetCatalogSnapshotMemoryHint();
      const version = await refreshCatalogSnapshotMetaFromKv(env, ctx).catch(() => null);
      const purged = await purgeCatalogEdgeCacheEntries(url, ctx).catch(() => 0);

      return jsonResponse(
        { success: true, purged, version },
        200,
        {
          ...corsHeaders,
          'Cache-Control': 'no-store',
        }
      );
    }

    if (url.pathname === '/api/admin/catalog/sync-setting') {
      const corsHeaders = buildCorsHeaders(request);
      if (request.method === 'OPTIONS') {
        return handleCorsPreflight(request);
      }
      if (request.method !== 'POST') {
        return jsonResponse({ success: false, error: 'Method not allowed' }, 405, corsHeaders);
      }

      const supabaseConfig = getSupabaseConfig(env);
      const auth = await verifyAdminOrSubAdminPermission(request, supabaseConfig, 'manage_products');
      if (auth.ok === false) {
        const denied = auth as { ok: false; status: number; error: string };
        return jsonResponse({ success: false, error: denied.error }, denied.status, corsHeaders);
      }

      let body: { key?: unknown } = {};
      try {
        body = (await request.json()) as { key?: unknown };
      } catch {
        return jsonResponse({ success: false, error: 'Invalid JSON body' }, 400, corsHeaders);
      }

      const settingKey = typeof body?.key === 'string' ? body.key.trim() : '';
      if (settingKey !== 'site_entry_popup' && settingKey !== 'site_announcement_ticker') {
        return jsonResponse({ success: false, error: 'Unsupported setting key' }, 400, corsHeaders);
      }

      const syncResult = await syncSinglePublicSettingToD1(env, supabaseConfig, settingKey, ctx);
      await purgeCatalogEdgeCacheEntries(url, ctx).catch(() => 0);

      return jsonResponse(
        syncResult,
        syncResult.success ? 200 : 502,
        {
          ...corsHeaders,
          'Cache-Control': 'no-store',
        }
      );
    }

    if (url.pathname === '/api/catalog/cache-status') {
      const corsHeaders = buildCorsHeaders(request);
      if (request.method === 'OPTIONS') {
        return handleCorsPreflight(request);
      }
      if (request.method === 'GET') {
        return handleCatalogCacheStatus(env, corsHeaders, getSupabaseConfig(env), ctx);
      }
      return jsonResponse({ success: false, error: 'Method not allowed' }, 405, corsHeaders);
    }

    if (url.pathname === '/api/catalog/posts') {
      const corsHeaders = buildCorsHeaders(request);
      if (request.method === 'OPTIONS') {
        return handleCorsPreflight(request);
      }
      if (request.method === 'GET') {
        return withCatalogEdgeCache(request, url, ctx, corsHeaders, () =>
          handleCatalogPostsList(request, url, env, getSupabaseConfig(env), corsHeaders, ctx)
        );
      }
      return jsonResponse({ success: false, error: 'Method not allowed' }, 405, corsHeaders);
    }

    if (url.pathname === '/api/catalog/products') {
      const corsHeaders = buildCorsHeaders(request);
      if (request.method === 'OPTIONS') {
        return handleCorsPreflight(request);
      }
      if (request.method === 'GET') {
        return withCatalogEdgeCache(request, url, ctx, corsHeaders, () => handleCatalogProductsList(request, url, env, getSupabaseConfig(env), corsHeaders, ctx));
      }
      return jsonResponse({ success: false, error: 'Method not allowed' }, 405, corsHeaders);
    }

    if (url.pathname.startsWith('/api/catalog/products/')) {
      const corsHeaders = buildCorsHeaders(request);
      if (request.method === 'OPTIONS') {
        return handleCorsPreflight(request);
      }
      if (request.method === 'GET') {
        const slugOrId = url.pathname.slice('/api/catalog/products/'.length);
        return withCatalogEdgeCache(request, url, ctx, corsHeaders, () => handleCatalogProductDetail(
          slugOrId,
          request,
          env,
          getSupabaseConfig(env),
          corsHeaders,
          ctx
        ));
      }
      return jsonResponse({ success: false, error: 'Method not allowed' }, 405, corsHeaders);
    }

    if (url.pathname === '/api/catalog/categories') {
      const corsHeaders = buildCorsHeaders(request);
      if (request.method === 'OPTIONS') {
        return handleCorsPreflight(request);
      }
      if (request.method === 'GET') {
        return withCatalogEdgeCache(request, url, ctx, corsHeaders, () => handleCatalogCategories(env, getSupabaseConfig(env), corsHeaders, ctx, request));
      }
      return jsonResponse({ success: false, error: 'Method not allowed' }, 405, corsHeaders);
    }

    if (url.pathname === '/api/catalog/banners') {
      const corsHeaders = buildCorsHeaders(request);
      if (request.method === 'OPTIONS') {
        return handleCorsPreflight(request);
      }
      if (request.method === 'GET') {
        return withCatalogEdgeCache(request, url, ctx, corsHeaders, () => handleCatalogBanners(env, getSupabaseConfig(env), corsHeaders, ctx, request));
      }
      return jsonResponse({ success: false, error: 'Method not allowed' }, 405, corsHeaders);
    }

    if (url.pathname === '/api/catalog/public-settings') {
      const corsHeaders = buildCorsHeaders(request);
      if (request.method === 'OPTIONS') {
        return handleCorsPreflight(request);
      }
      if (request.method === 'GET') {
        return withCatalogEdgeCache(request, url, ctx, corsHeaders, () => handleCatalogPublicSettings(env, getSupabaseConfig(env), corsHeaders, ctx, request));
      }
      return jsonResponse({ success: false, error: 'Method not allowed' }, 405, corsHeaders);
    }

    if (url.pathname === '/api/catalog/reseller-prices') {
      const corsHeaders = buildCorsHeaders(request);
      if (request.method === 'OPTIONS') {
        return handleCorsPreflight(request);
      }
      if (request.method === 'POST') {
        return handleCatalogResellerPrices(request, env, getSupabaseConfig(env), corsHeaders);
      }
      return jsonResponse({ success: false, error: 'Method not allowed' }, 405, corsHeaders);
    }

    if (url.pathname.startsWith('/api/')) {
      const corsHeaders = buildCorsHeaders(request);
      if (request.method === 'OPTIONS') {
        return handleCorsPreflight(request);
      }
      return jsonResponse({ success: false, error: 'API route not found' }, 404, corsHeaders);
    }

    const assetResponse = await env.ASSETS.fetch(request);
    const contentType = assetResponse.headers.get('content-type') || '';
    if (contentType.includes('text/html')) {
      const nextHeaders = new Headers(assetResponse.headers);
      nextHeaders.set(
        'Permissions-Policy',
        'camera=(), microphone=(), geolocation=(), publickey-credentials-get=(self), publickey-credentials-create=(self)'
      );
      return new Response(assetResponse.body, {
        status: assetResponse.status,
        statusText: assetResponse.statusText,
        headers: nextHeaders,
      });
    }
    return assetResponse;
  },

  /**
   * Scheduled cron trigger handler:
   * Runs incremental catalog sync shortly after 00:00 UTC daily (and at 6-hour intervals).
   * Automatically bootstraps indexes, refreshes precomputed sync_state totals, and
   * restores source="d1" automatically after the 25 Dec 2026 00:00 UTC reset without manual intervention.
   * NEVER runs full sync from cron.
   */
  async scheduled(
    controller: { cron?: string; scheduledTime?: number; type?: string },
    env: Env,
    ctx?: ExecutionContextLike
  ): Promise<void> {
    const supabaseConfig = getSupabaseConfig(env);
    if (!env.CATALOG_DB && !env.CATALOG_SNAPSHOT_KV) {
      console.warn('[Catalog Cron] Neither CATALOG_DB nor CATALOG_SNAPSHOT_KV is configured; skipping scheduled sync');
      return;
    }
    if (!supabaseConfig.serviceRoleKey) {
      console.log(
        '[Catalog Cron] SUPABASE_SERVICE_ROLE_KEY not set — proceeding with public anon key for sanitized public KV snapshot only'
      );
    }

    const cronTask = (async () => {
      try {
        console.log(`[Catalog Cron] Tick starting (cron="${controller?.cron || 'scheduled'}")`);
        const res = await runCatalogScheduledTick(env as any, supabaseConfig, { ctx }); // scheduled Supabase sync disabled
        console.log('[Catalog Cron] Tick finished:', {
          action: res.action,
          success: res.success,
          sync_status: res.sync_status,
          snapshot_published: res.snapshot_published,
          snapshot_version: res.snapshot_version,
          kv_writes: res.kv_writes,
          rows_read: res.rows_read,
          rows_changed: res.rows_changed,
          rows_written: res.rows_written,
          skipped_unchanged: res.skipped_unchanged,
          snapshot_age_ms: res.snapshot_age_ms,
          ...(res.error ? { error: res.error } : {}),
        });
      } catch (err: any) {
        console.error('[Catalog Cron] Tick error:', err?.message || err);
      }
    })();

    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(cronTask);
    } else {
      await cronTask;
    }
  },
};


// Public catalog reads are served from Cloudflare's edge cache (Cache API)
// so repeat requests do not hit D1/KV or Supabase on every request. Only
// anonymous GET 200 responses are stored; authorised/cookie/guest-token/
// refresh/non-200 bypass. CORS stripped before storage, re-applied per request.
const CATALOG_EDGE_CACHE_CONTROL = 'public, max-age=60, s-maxage=300, stale-while-revalidate=600';
type CatalogCacheLike = { match(r: Request): Promise<Response | undefined>; put(r: Request, res: Response): Promise<void>; delete?(r: Request): Promise<boolean> };
function catalogEdgeCache(): CatalogCacheLike | null { try { return (globalThis as { caches?: { default?: CatalogCacheLike } }).caches?.default ?? null; } catch { return null; } }
function catalogCacheKey(url: URL): Request { const u = new URL(url.toString()); const p = [...u.searchParams.entries()].filter(([n]) => !/^(utm_|fbclid$|gclid$|_t$|timestamp$)/.test(n)).sort(([a, av], [b, bv]) => a === b ? av.localeCompare(bv) : a.localeCompare(b)); u.search = ''; u.hash = ''; for (const [n, v] of p) u.searchParams.append(n, v); return new Request(u.toString(), { method: 'GET' }); }
async function purgeCatalogEdgeCacheEntries(originUrl: URL, ctx?: ExecutionContextLike): Promise<number> {
  const cache = catalogEdgeCache();
  if (!cache || typeof cache.delete !== 'function') return 0;
  const targets = [
    '/api/catalog/categories',
    '/api/catalog/banners',
    '/api/catalog/public-settings',
    '/api/catalog/products',
    '/api/catalog/products?active_only=true',
    '/api/catalog/products?limit=24&offset=0',
    '/api/catalog/products?limit=60&offset=0',
    '/api/catalog/posts',
    '/api/catalog/posts?filter=new&limit=12',
    '/api/catalog/posts?filter=new&limit=20',
    '/api/catalog/posts?filter=all&limit=12',
  ];
  let purged = 0;
  const ops = targets.map(async (pathAndQuery) => {
    try {
      const ok = await cache.delete!(catalogCacheKey(new URL(pathAndQuery, originUrl.origin)));
      if (ok) purged += 1;
    } catch {
      // Best-effort cache purge
    }
  });
  const all = Promise.all(ops);
  if (ctx && typeof ctx.waitUntil === 'function') {
    ctx.waitUntil(all);
  } else {
    await all;
  }
  return purged;
}
async function purgeProductEdgeCacheEntries(
  originUrl: URL,
  slugsOrIds: string[],
  ctx?: ExecutionContextLike
): Promise<number> {
  const cache = catalogEdgeCache();
  if (!cache || typeof cache.delete !== 'function') return 0;
  const uniqueKeys = Array.from(new Set(slugsOrIds.map((s) => s.trim()).filter(Boolean))).slice(0, 100);
  const targets = [
    '/api/catalog/categories',
    ...uniqueKeys.map((k) => `/api/catalog/products/${encodeURIComponent(k)}`),
  ];
  let purged = 0;
  const ops = targets.map(async (pathAndQuery) => {
    try {
      const ok = await cache.delete!(catalogCacheKey(new URL(pathAndQuery, originUrl.origin)));
      if (ok) purged += 1;
    } catch {
      // Best-effort targeted cache purge
    }
  });
  const all = Promise.all(ops);
  if (ctx && typeof ctx.waitUntil === 'function') {
    ctx.waitUntil(all);
  } else {
    await all;
  }
  return purged;
}
function withCatalogCacheHeaders(response: Response, corsHeaders: Record<string, string>, state: 'HIT' | 'MISS' | 'BYPASS'): Response { const h = new Headers(response.headers); for (const n of [...h.keys()]) if (n.startsWith('access-control-')) h.delete(n); h.delete('set-cookie'); h.set('Cache-Control', CATALOG_EDGE_CACHE_CONTROL); h.set('Vary', 'Origin'); h.set('X-Catalog-Cache', state); for (const [n, v] of Object.entries(corsHeaders)) h.set(n, v); return new Response(response.body, { status: response.status, statusText: response.statusText, headers: h }); }
async function hasNonEmptyCategoriesPayload(response: Response): Promise<boolean> {
  try {
    const data = (await response.clone().json().catch(() => null)) as {
      categories?: unknown;
      category_counts?: unknown;
    } | null;
    return Boolean(
      data &&
        Array.isArray(data.categories) &&
        data.categories.length > 0 &&
        Array.isArray(data.category_counts) &&
        data.category_counts.length > 0
    );
  } catch {
    return false;
  }
}

async function hasValidPublicSettingsPayload(response: Response): Promise<boolean> {
  try {
    const data = (await response.clone().json().catch(() => null)) as {
      settings?: Record<string, any>;
    } | null;
    if (!data || !data.settings || typeof data.settings !== 'object' || Array.isArray(data.settings)) {
      return false;
    }
    if (Object.keys(data.settings).length === 0) return false;
    const popup = data.settings.site_entry_popup;
    return Boolean(
      popup &&
        typeof popup === 'object' &&
        typeof popup.premium_group_url === 'string' &&
        popup.premium_group_url.trim().length > 0
    );
  } catch {
    return false;
  }
}

function withCatalogEdgeCache(request: Request, url: URL, ctx: ExecutionContextLike | undefined, corsHeaders: Record<string, string>, produce: () => Promise<Response>): Promise<Response>;
function withCatalogEdgeCache(request: Request, url: URL, ctx: ExecutionContextLike | undefined, corsHeaders: Record<string, string>, produce: () => Promise<Response | null>): Promise<Response | null>;
async function withCatalogEdgeCache(request: Request, url: URL, ctx: ExecutionContextLike | undefined, corsHeaders: Record<string, string>, produce: () => Promise<Response | null>): Promise<Response | null> {
  if (request.method !== 'GET') return produce();
  const isCategoriesPath = url.pathname === '/api/catalog/categories';
  const isPublicSettingsPath = url.pathname === '/api/catalog/public-settings';
  const bypass = request.headers.has('authorization') || request.headers.has('cookie') || request.headers.has('x-guest-token') || url.searchParams.has('refresh') || url.searchParams.get('cache') === 'no';
  const cache = bypass ? null : catalogEdgeCache();
  if (!cache) { const r = await produce(); return r && r.status === 200 ? withCatalogCacheHeaders(r, corsHeaders, 'BYPASS') : r; }
  const key = catalogCacheKey(url);
  try {
    const hit = await cache.match(key);
    const hitValid =
      Boolean(hit) &&
      (!isCategoriesPath || (await hasNonEmptyCategoriesPayload(hit!))) &&
      (!isPublicSettingsPath || (await hasValidPublicSettingsPayload(hit!)));
    if (hit && hitValid) {
      return withCatalogCacheHeaders(hit, corsHeaders, 'HIT');
    }
  } catch {}
  const response = await produce();
  if (!response || response.status !== 200 || response.headers.has('set-cookie')) return response;
  const shouldStore =
    (!isCategoriesPath || (await hasNonEmptyCategoriesPayload(response))) &&
    (!isPublicSettingsPath || (await hasValidPublicSettingsPayload(response)));
  if (shouldStore) {
    const putPromise = cache.put(key, withCatalogCacheHeaders(response.clone(), {}, 'MISS')).catch(() => undefined);
    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(putPromise); else await putPromise;
  }
  return withCatalogCacheHeaders(response, corsHeaders, 'MISS');
}
