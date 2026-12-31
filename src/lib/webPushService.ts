import { supabase } from './supabase';

const PUSH_DISMISSED_AT_KEY = 'bexo_push_prompt_dismissed_at';
const PUSH_PROMPT_PENDING_KEY = 'bexo_push_prompt_pending_at';
const PUSH_SYNC_STATE_KEY = 'bexo_push_sync_state_v1';
const DISMISS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
const PENDING_OPPORTUNITY_TTL_MS = 15 * 1000;
const PUSH_SYNC_OK_TTL_MS = 12 * 60 * 60 * 1000;
const PUSH_SYNC_BLOCKED_TTL_MS = 24 * 60 * 60 * 1000;

interface StoredPushSyncState {
  userId: string;
  endpoint: string;
  status: 'ok' | 'blocked';
  at: number;
}

let inFlightPushSync: Promise<SyncWebPushResult> | null = null;

function readPushSyncState(): StoredPushSyncState | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(PUSH_SYNC_STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredPushSyncState>;
    if (
      typeof parsed?.userId === 'string' &&
      typeof parsed?.endpoint === 'string' &&
      (parsed?.status === 'ok' || parsed?.status === 'blocked') &&
      typeof parsed?.at === 'number'
    ) {
      return parsed as StoredPushSyncState;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writePushSyncState(state: StoredPushSyncState | null): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (!state) {
      localStorage.removeItem(PUSH_SYNC_STATE_KEY);
    } else {
      localStorage.setItem(PUSH_SYNC_STATE_KEY, JSON.stringify(state));
    }
  } catch {
    // ignore storage errors
  }
}

function isForbiddenOrRlsError(error: any): boolean {
  if (!error) return false;
  const code = String(error?.code || '');
  const status = Number(error?.status || 0);
  const msg = String(error?.message || '').toLowerCase();
  return (
    status === 403 ||
    code === '42501' ||
    code === 'PGRST301' ||
    msg.includes('row-level security') ||
    msg.includes('permission denied') ||
    msg.includes('forbidden')
  );
}

type PushPromptListener = () => void;
const promptListeners = new Set<PushPromptListener>();

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)')?.matches === true ||
    (window.navigator as any)?.standalone === true
  );
}

export function getPushPermissionState(): NotificationPermission | 'unsupported' {
  if (!isWebPushSupported()) return 'unsupported';
  return Notification.permission;
}

export function wasPushPromptRecentlyDismissed(): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    const raw = localStorage.getItem(PUSH_DISMISSED_AT_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    return Number.isFinite(ts) && Date.now() - ts < DISMISS_COOLDOWN_MS;
  } catch {
    return false;
  }
}

export function dismissPushPromptForCooldown(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(PUSH_DISMISSED_AT_KEY, String(Date.now()));
  } catch {
    // ignore storage errors
  }
  clearPendingPushPromptOpportunity();
}

export function clearPendingPushPromptOpportunity(): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.removeItem(PUSH_PROMPT_PENDING_KEY);
  } catch {
    // ignore storage errors
  }
}

export function consumePendingPushPromptOpportunity(): boolean {
  if (typeof sessionStorage === 'undefined') return false;
  try {
    const raw = sessionStorage.getItem(PUSH_PROMPT_PENDING_KEY);
    if (!raw) return false;
    sessionStorage.removeItem(PUSH_PROMPT_PENDING_KEY);
    const ts = Number(raw);
    return Number.isFinite(ts) && Date.now() - ts < PENDING_OPPORTUNITY_TTL_MS;
  } catch {
    return false;
  }
}

export function triggerPushPromptOpportunity(): void {
  if (typeof window === 'undefined') return;
  if (wasPushPromptRecentlyDismissed()) return;
  const perm = getPushPermissionState();
  if (perm === 'granted') return;

  try {
    sessionStorage.setItem(PUSH_PROMPT_PENDING_KEY, String(Date.now()));
  } catch {
    // ignore storage errors
  }

  promptListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // ignore listener errors
    }
  });
}

export function subscribePushPromptOpportunity(listener: PushPromptListener): () => void {
  promptListeners.add(listener);
  return () => {
    promptListeners.delete(listener);
  };
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function ensureServiceWorkerReady(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  try {
    await navigator.serviceWorker.register('/sw.js');
    return await navigator.serviceWorker.ready;
  } catch (err) {
    console.warn('Service worker registration note:', err);
    return null;
  }
}

function serializeSubscription(sub: PushSubscription) {
  const json = sub.toJSON();
  const p256dh = json?.keys?.p256dh || '';
  const auth = json?.keys?.auth || '';
  if (!sub.endpoint || !p256dh || !auth) {
    return null;
  }
  return {
    endpoint: sub.endpoint,
    keys: { p256dh, auth },
  };
}

async function persistPushSubscription(
  userId: string,
  isAdmin: boolean,
  sub: PushSubscription
): Promise<{ saved: boolean; forbidden: boolean }> {
  const serialized = serializeSubscription(sub);
  if (!serialized) return { saved: false, forbidden: false };

  const userAgent =
    typeof navigator !== 'undefined' ? String(navigator.userAgent || '').slice(0, 300) : '';

  const { error } = await supabase.from('push_subscriptions').upsert(
    {
      user_id: userId,
      is_admin: isAdmin,
      endpoint: serialized.endpoint,
      keys: serialized.keys,
      user_agent: userAgent,
      last_seen_at: new Date().toISOString(),
    },
    { onConflict: 'endpoint' }
  );

  if (error) {
    const forbidden = isForbiddenOrRlsError(error);
    writePushSyncState({
      userId,
      endpoint: serialized.endpoint,
      status: 'blocked',
      at: Date.now(),
    });
    if (forbidden) {
      console.debug('[BexoBD push] subscription write blocked by policy; suppressing retries for 24h.');
    } else {
      console.warn('Failed to save push subscription:', error.message || error);
    }
    return { saved: false, forbidden };
  }

  writePushSyncState({
    userId,
    endpoint: serialized.endpoint,
    status: 'ok',
    at: Date.now(),
  });
  return { saved: true, forbidden: false };
}

export interface SubscribeWebPushResult {
  ok: boolean;
  permission: NotificationPermission | 'unsupported';
  reason?: 'unsupported' | 'missing_vapid' | 'denied' | 'dismissed' | 'sw_error' | 'db_error';
}

export async function subscribeToWebPush(
  userId: string,
  isAdmin = false
): Promise<SubscribeWebPushResult> {
  if (!isWebPushSupported()) {
    return { ok: false, permission: 'unsupported', reason: 'unsupported' };
  }

  const vapidPublicKey = String(import.meta.env.VITE_VAPID_PUBLIC_KEY || '').trim();
  if (!vapidPublicKey) {
    console.warn('VAPID public key is not configured; browser push subscription skipped.');
    return { ok: false, permission: Notification.permission, reason: 'missing_vapid' };
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }

  if (permission === 'denied') {
    return { ok: false, permission, reason: 'denied' };
  }
  if (permission !== 'granted') {
    return { ok: false, permission, reason: 'dismissed' };
  }

  const reg = await ensureServiceWorkerReady();
  if (!reg) {
    return { ok: false, permission, reason: 'sw_error' };
  }

  try {
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
      });
    }

    // Explicit user action clears previous cooldown and retries once
    writePushSyncState(null);
    const { saved } = await persistPushSubscription(userId, isAdmin, sub);
    clearPendingPushPromptOpportunity();
    return saved
      ? { ok: true, permission }
      : { ok: false, permission, reason: 'db_error' };
  } catch (err) {
    console.warn('Error subscribing to Web Push:', err);
    return { ok: false, permission, reason: 'sw_error' };
  }
}

export type SyncWebPushReason =
  | 'ok'
  | 'no-user'
  | 'unsupported'
  | 'permission-not-granted'
  | 'missing-vapid'
  | 'sw-error'
  | 'db-error';

export interface SyncWebPushResult {
  ok: boolean;
  permission: NotificationPermission | 'unsupported';
  reason: SyncWebPushReason;
}

export async function syncWebPushSubscription(
  userId: string,
  isAdmin = false
): Promise<SyncWebPushResult> {
  if (!userId) return { ok: false, permission: 'unsupported', reason: 'no-user' };
  if (!isWebPushSupported()) return { ok: false, permission: 'unsupported', reason: 'unsupported' };

  const permission = Notification.permission;
  if (permission !== 'granted') {
    return { ok: false, permission, reason: 'permission-not-granted' };
  }

  if (inFlightPushSync) return inFlightPushSync;

  inFlightPushSync = (async (): Promise<SyncWebPushResult> => {
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const sessionUserId = sessionData?.session?.user?.id;
      if (!sessionUserId || sessionUserId !== userId) {
        return { ok: false, permission, reason: 'no-user' };
      }

      const reg = await ensureServiceWorkerReady();
      if (!reg) {
        return { ok: false, permission, reason: 'sw-error' };
      }

      let sub = await reg.pushManager.getSubscription();
      const vapidPublicKey = String(import.meta.env.VITE_VAPID_PUBLIC_KEY || '').trim();
      if (!sub && vapidPublicKey) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
        });
      }
      if (!sub) {
        return { ok: false, permission, reason: 'missing-vapid' };
      }

      // Skip automatic re-upsert if already synced recently or blocked by policy (prevents 403 retry spam)
      const lastState = readPushSyncState();
      if (lastState && lastState.userId === userId && lastState.endpoint === sub.endpoint) {
        const age = Date.now() - lastState.at;
        if (lastState.status === 'ok' && age < PUSH_SYNC_OK_TTL_MS) {
          return { ok: true, permission, reason: 'ok' };
        }
        if (lastState.status === 'blocked' && age < PUSH_SYNC_BLOCKED_TTL_MS) {
          return { ok: false, permission, reason: 'db-error' };
        }
      }

      const { saved } = await persistPushSubscription(userId, isAdmin, sub);
      if (!saved) {
        return { ok: false, permission, reason: 'db-error' };
      }
      return { ok: true, permission, reason: 'ok' };
    } catch (err) {
      console.warn('[BexoBD push] sync error:', err);
      return { ok: false, permission, reason: 'sw-error' };
    } finally {
      inFlightPushSync = null;
    }
  })();

  return inFlightPushSync;
}

export async function unsubscribeWebPush(userId?: string | null): Promise<void> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

  try {
    const reg = await navigator.serviceWorker.getRegistration('/sw.js');
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    if (sub?.endpoint && userId) {
      await supabase
        .from('push_subscriptions')
        .delete()
        .eq('user_id', userId)
        .eq('endpoint', sub.endpoint);
    }
    if (sub) {
      await sub.unsubscribe().catch(() => {});
    }
    writePushSyncState(null);
  } catch (err) {
    console.warn('Web Push unsubscribe note:', err);
  }
}

export async function sendTestWebPush(): Promise<{
  ok: boolean;
  sent?: number;
  failed?: number;
  pruned?: number;
  reason?: string;
  error?: string;
}> {
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const token = session?.access_token;
    if (!token) {
      return { ok: false, error: 'লগইন সেশন পাওয়া যায়নি।' };
    }

    const res = await fetch('/api/push/test', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
    });
    const data = await res.json().catch(() => ({}));
    return {
      ok: Boolean(res.ok && data?.ok),
      sent: data?.sent,
      failed: data?.failed,
      pruned: data?.pruned,
      reason: data?.reason,
      error: data?.error,
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'টেস্ট পুশ পাঠাতে সমস্যা হয়েছে।' };
  }
}
