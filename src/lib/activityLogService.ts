import { supabase, isSupabaseConfigured } from './supabase';
import { toBengaliNumber } from '../data/categoryCatalog';

export type ActivityEventType =
  | 'login'
  | 'logout'
  | 'order_placed'
  | 'wallet_change'
  | 'ticket_created'
  | 'profile_updated';

export type ClientLoggableActivityEvent = 'login' | 'logout' | 'profile_updated';

const CLIENT_LOGGABLE_SET = new Set<ActivityEventType>([
  'login',
  'logout',
  'profile_updated',
]);

const WHITELISTED_META_KEYS = new Set(['section', 'fields', 'method', 'source']);
const LOGIN_SESSION_STORAGE_PREFIX = 'bexo_activity_logged_iat_';

function isMissingRelationOrRpcError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    code === '42883' ||
    code === 'PGRST202' ||
    msg.includes('user_activity_log') && msg.includes('does not exist')
  );
}

/**
 * Safely extracts JWT `iat` (or `session_id`) from a Supabase access token without leaking credentials.
 */
export function extractSessionIat(accessToken?: string | null): string {
  if (!accessToken || typeof accessToken !== 'string') return 'active';
  try {
    const parts = accessToken.split('.');
    if (parts.length < 2) return 'active';
    const base64Url = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (base64Url.length % 4)) % 4;
    const padded = base64Url + '='.repeat(padLen);
    const decoded = atob(padded);
    const payload = JSON.parse(decoded) as { iat?: number; session_id?: string };
    if (payload?.session_id && typeof payload.session_id === 'string') {
      return `${payload.session_id}:${payload.iat ?? ''}`;
    }
    if (typeof payload?.iat === 'number') {
      return String(payload.iat);
    }
    return 'active';
  } catch {
    return 'active';
  }
}

export function clearActivityLoginMarker(userId?: string | null): void {
  if (typeof window === 'undefined' || typeof sessionStorage === 'undefined') return;
  try {
    if (userId) {
      sessionStorage.removeItem(`${LOGIN_SESSION_STORAGE_PREFIX}${userId}`);
    } else {
      Object.keys(sessionStorage).forEach((k) => {
        if (k.startsWith(LOGIN_SESSION_STORAGE_PREFIX)) {
          sessionStorage.removeItem(k);
        }
      });
    }
  } catch {
    // ignore storage errors
  }
}

function sanitizeActivityMeta(meta?: Record<string, unknown>): Record<string, unknown> {
  if (!meta || typeof meta !== 'object') return {};
  const clean: Record<string, unknown> = {};
  Object.entries(meta).forEach(([key, val]) => {
    if (!WHITELISTED_META_KEYS.has(key) || val === undefined || val === null) return;
    if (Array.isArray(val)) {
      clean[key] = val
        .map((item) => String(item).trim().slice(0, 64))
        .filter(Boolean)
        .slice(0, 20);
    } else if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
      clean[key] = typeof val === 'string' ? val.trim().slice(0, 120) : val;
    }
  });
  return clean;
}

const inFlightLoginMarks = new Set<string>();

/**
 * Records lightweight client-side activity (`login`, `logout`, `profile_updated`) to public.user_activity_log.
 * Login events are deduplicated once per session via sessionStorage keyed by access-token `iat`.
 * Never throws or blocks user flows if the migration has not been run yet or network is offline.
 */
export async function logActivity(
  userId: string | undefined | null,
  eventType: ClientLoggableActivityEvent,
  meta?: Record<string, unknown>,
  options?: { accessToken?: string | null }
): Promise<void> {
  if (!userId || !isSupabaseConfigured()) return;
  if (!CLIENT_LOGGABLE_SET.has(eventType)) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

  const storageKey = `${LOGIN_SESSION_STORAGE_PREFIX}${userId}`;
  let sessionMarker = '';

  if (eventType === 'login') {
    sessionMarker = extractSessionIat(options?.accessToken);
    if (inFlightLoginMarks.has(`${userId}:${sessionMarker}`)) return;
    try {
      if (typeof sessionStorage !== 'undefined' && sessionStorage.getItem(storageKey) === sessionMarker) {
        return;
      }
    } catch {
      // continue if sessionStorage unavailable
    }
    inFlightLoginMarks.add(`${userId}:${sessionMarker}`);
  } else if (eventType === 'logout') {
    clearActivityLoginMarker(userId);
  }

  try {
    const { error } = await supabase.from('user_activity_log').insert({
      user_id: userId,
      event_type: eventType,
      meta: sanitizeActivityMeta(meta),
    });

    if (error) {
      if (!isMissingRelationOrRpcError(error)) {
        console.warn('[BexoBD activity] insert skipped:', error.message);
      }
      return;
    }

    if (eventType === 'login' && sessionMarker) {
      try {
        if (typeof sessionStorage !== 'undefined') {
          sessionStorage.setItem(storageKey, sessionMarker);
        }
      } catch {
        // ignore storage errors
      }
    }
  } catch {
    // non-fatal background logging
  } finally {
    if (eventType === 'login' && sessionMarker) {
      inFlightLoginMarks.delete(`${userId}:${sessionMarker}`);
    }
  }
}

export function formatDhakaDateTime(iso?: string | null): string {
  if (!iso) return 'কখনো না';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'কখনো না';
  try {
    return new Intl.DateTimeFormat('bn-BD', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(date);
  } catch {
    return date.toLocaleString('bn-BD');
  }
}

export function formatRelativeDhakaTime(iso?: string | null): {
  text: string;
  tooltip: string;
  tone: 'emerald' | 'blue' | 'amber' | 'zinc';
} {
  if (!iso) {
    return { text: 'কখনো না', tooltip: 'কোনো লগইন বা অ্যাক্টিভিটি পাওয়া যায়নি', tone: 'zinc' };
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return { text: 'কখনো না', tooltip: 'কোনো লগইন বা অ্যাক্টিভিটি পাওয়া যায়নি', tone: 'zinc' };
  }

  const tooltip = `${formatDhakaDateTime(iso)} (Dhaka UTC+6)`;
  const diffMs = Date.now() - date.getTime();
  if (diffMs < 0) {
    return { text: 'এইমাত্র', tooltip, tone: 'emerald' };
  }

  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) {
    return { text: 'এইমাত্র', tooltip, tone: 'emerald' };
  }
  if (diffMin < 60) {
    return { text: `${toBengaliNumber(diffMin)} মিনিট আগে`, tooltip, tone: 'emerald' };
  }

  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) {
    return { text: `${toBengaliNumber(diffHours)} ঘণ্টা আগে`, tooltip, tone: 'blue' };
  }

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) {
    return { text: `${toBengaliNumber(diffDays)} দিন আগে`, tooltip, tone: 'amber' };
  }

  const diffMonths = Math.floor(diffDays / 30);
  if (diffMonths < 12) {
    return { text: `${toBengaliNumber(diffMonths)} মাস আগে`, tooltip, tone: 'zinc' };
  }

  const diffYears = Math.floor(diffDays / 365);
  return { text: `${toBengaliNumber(diffYears)} বছর আগে`, tooltip, tone: 'zinc' };
}

export const ACTIVITY_EVENT_META: Record<
  ActivityEventType,
  { label: string; badgeClass: string }
> = {
  login: {
    label: 'লগইন',
    badgeClass: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/60',
  },
  logout: {
    label: 'লগআউট',
    badgeClass: 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700',
  },
  order_placed: {
    label: 'অর্ডার প্লেস',
    badgeClass: 'bg-orange-50 dark:bg-orange-950/40 text-[#c2410c] dark:text-orange-400 border-orange-200 dark:border-orange-900/60',
  },
  wallet_change: {
    label: 'ওয়ালেট পরিবর্তন',
    badgeClass: 'bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-400 border-teal-200 dark:border-teal-900/60',
  },
  ticket_created: {
    label: 'সাপোর্ট টিকিট',
    badgeClass: 'bg-blue-50 dark:bg-blue-950/40 text-[#104b98] dark:text-blue-400 border-blue-200 dark:border-blue-900/60',
  },
  profile_updated: {
    label: 'প্রোফাইল আপডেট',
    badgeClass: 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-900/60',
  },
};
