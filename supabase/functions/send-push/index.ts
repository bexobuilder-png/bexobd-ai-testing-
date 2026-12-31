// @ts-nocheck
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import webpush from 'npm:web-push@3.6.7';

const VAPID_PUBLIC_KEY = Deno.env.get('VAPID_PUBLIC_KEY') ?? '';
const VAPID_PRIVATE_KEY = Deno.env.get('VAPID_PRIVATE_KEY') ?? '';
const VAPID_SUBJECT = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:support@bexobd.com';
const PUSH_WEBHOOK_SECRET = Deno.env.get('PUSH_WEBHOOK_SECRET') ?? '';
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

// Maximum 4 total attempts: 1 initial send + 3 retries (1m, 5m, 15m).
const MAX_ATTEMPTS = 4;
const RETRY_BACKOFF_MS_BY_ATTEMPT: Record<number, number> = {
  1: 1 * 60 * 1000,   // retry 1 after 1 minute
  2: 5 * 60 * 1000,   // retry 2 after 5 minutes
  3: 15 * 60 * 1000,  // retry 3 after 15 minutes
};

function constantTimeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}

function buildPushPayloadBody(table: 'user_notifications' | 'admin_notifications', record: any): string {
  const fallbackUrl = table === 'admin_notifications' ? '/admin' : '/dashboard';
  return JSON.stringify({
    title: String(record.title || (table === 'admin_notifications' ? 'BexoBD Admin' : 'BexoBD')),
    body: String(record.body || ''),
    url: String(record.url || fallbackUrl),
    tag:
      record.entity_type && record.entity_id
        ? `${record.entity_type}:${record.entity_id}`
        : `notif:${record.id || Date.now()}`,
    icon: '/favicon-192x192.png',
    badge: '/favicon-48x48.png',
  });
}

function formatShortError(err: any): string {
  const statusCode = Number(err?.statusCode ?? err?.status ?? 0);
  const rawMsg = String(err?.body || err?.message || 'Push delivery error')
    .replace(/\s+/g, ' ')
    .trim();
  const shortMsg = rawMsg.slice(0, 220);
  return statusCode > 0 ? `${statusCode}: ${shortMsg}` : shortMsg;
}

function computeNextRetryAt(nextAttempts: number): string | null {
  const delayMs = RETRY_BACKOFF_MS_BY_ATTEMPT[nextAttempts];
  if (!delayMs) return null;
  return new Date(Date.now() + delayMs).toISOString();
}

function isFcmAndroidEndpoint(endpoint: unknown): boolean {
  return typeof endpoint === 'string' && endpoint.startsWith('fcm:');
}

if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
}

const supabaseAdmin =
  SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY
    ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
    : null;

/**
 * Honest delivery tracking note:
 * Web Push confirms only that the push service accepted the payload ('sent').
 * It cannot confirm that the device displayed the notification or the user opened it.
 */
async function deliverToSubscription(params: {
  logId: string;
  currentAttempts: number;
  sub: { id: string; endpoint?: string | null; keys?: { p256dh?: string; auth?: string } | null } | null;
  pushBody: string;
  expiredSubIds: string[];
}): Promise<'sent' | 'pruned' | 'failed_retry' | 'gave_up' | 'skipped_fcm'> {
  const { logId, currentAttempts, sub, pushBody, expiredSubIds } = params;

  if (sub && isFcmAndroidEndpoint(sub.endpoint)) {
    // Android app rows use fcm: endpoints with keys {}; skip silently and never delete them.
    return 'skipped_fcm';
  }

  if (!sub || !sub.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) {
    if (sub?.id) expiredSubIds.push(sub.id);
    await supabaseAdmin
      .from('push_delivery_log')
      .update({
        status: 'pruned',
        next_retry_at: null,
        last_error: sub ? 'Missing endpoint or VAPID keys' : 'Subscription no longer exists',
        updated_at: new Date().toISOString(),
      })
      .eq('id', logId);
    return 'pruned';
  }

  const nextAttempts = currentAttempts + 1;

  try {
    await webpush.sendNotification(
      {
        endpoint: sub.endpoint,
        keys: {
          p256dh: sub.keys.p256dh,
          auth: sub.keys.auth,
        },
      },
      pushBody,
      { TTL: 86400 }
    );

    await supabaseAdmin
      .from('push_delivery_log')
      .update({
        status: 'sent',
        attempts: nextAttempts,
        next_retry_at: null,
        last_error: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', logId);

    return 'sent';
  } catch (err: any) {
    const statusCode = Number(err?.statusCode ?? err?.status ?? 0);
    const errText = formatShortError(err);

    if (statusCode === 404 || statusCode === 410) {
      expiredSubIds.push(sub.id);
      await supabaseAdmin
        .from('push_delivery_log')
        .update({
          status: 'pruned',
          attempts: nextAttempts,
          next_retry_at: null,
          last_error: errText,
          updated_at: new Date().toISOString(),
        })
        .eq('id', logId);
      return 'pruned';
    }

    console.error(`Web Push delivery error (${statusCode}) for ${sub.id}:`, err?.body || err?.message);

    const reachedMax = nextAttempts >= MAX_ATTEMPTS;
    const nextRetryAt = reachedMax ? null : computeNextRetryAt(nextAttempts);

    await supabaseAdmin
      .from('push_delivery_log')
      .update({
        status: reachedMax ? 'gave_up' : 'failed',
        attempts: nextAttempts,
        next_retry_at: nextRetryAt,
        last_error: errText,
        updated_at: new Date().toISOString(),
      })
      .eq('id', logId);

    return reachedMax ? 'gave_up' : 'failed_retry';
  }
}

async function handleRetryBatch(): Promise<Response> {
  // Atomically claim up to 100 due rows via FOR UPDATE SKIP LOCKED (sets next_retry_at = null)
  const { data: claimedRows, error: claimError } = await supabaseAdmin.rpc('claim_due_push_retries', {
    p_limit: 100,
  });

  if (claimError) {
    console.error('Error claiming due push retries:', claimError);
    return new Response(JSON.stringify({ error: 'Failed to claim due push retries' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (!claimedRows || claimedRows.length === 0) {
    return new Response(
      JSON.stringify({ retry: true, processed: 0, sent: 0, failed: 0, pruned: 0, queued_for_retry: 0 }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const subIds = Array.from(
    new Set(claimedRows.map((r: any) => r.subscription_id).filter(Boolean))
  );
  const userNotifIds = Array.from(
    new Set(
      claimedRows
        .filter((r: any) => r.notification_table === 'user_notifications')
        .map((r: any) => r.notification_id)
        .filter(Boolean)
    )
  );
  const adminNotifIds = Array.from(
    new Set(
      claimedRows
        .filter((r: any) => r.notification_table === 'admin_notifications')
        .map((r: any) => r.notification_id)
        .filter(Boolean)
    )
  );

  const [subsRes, userNotifsRes, adminNotifsRes] = await Promise.all([
    subIds.length > 0
      ? supabaseAdmin.from('push_subscriptions').select('id, user_id, endpoint, keys').in('id', subIds)
      : Promise.resolve({ data: [], error: null }),
    userNotifIds.length > 0
      ? supabaseAdmin
          .from('user_notifications')
          .select('id, title, body, url, entity_type, entity_id')
          .in('id', userNotifIds)
      : Promise.resolve({ data: [], error: null }),
    adminNotifIds.length > 0
      ? supabaseAdmin
          .from('admin_notifications')
          .select('id, title, body, url, entity_type, entity_id')
          .in('id', adminNotifIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const subMap = new Map<string, any>((subsRes.data || []).map((s: any) => [s.id, s]));
  const userNotifMap = new Map<string, any>((userNotifsRes.data || []).map((n: any) => [n.id, n]));
  const adminNotifMap = new Map<string, any>((adminNotifsRes.data || []).map((n: any) => [n.id, n]));

  let sent = 0;
  let failed = 0;
  let pruned = 0;
  let queuedForRetry = 0;
  const expiredSubIds: string[] = [];

  await Promise.allSettled(
    claimedRows.map(async (row: any) => {
      const notifTable = row.notification_table as 'user_notifications' | 'admin_notifications';
      const notifRecord =
        notifTable === 'user_notifications'
          ? userNotifMap.get(row.notification_id)
          : adminNotifMap.get(row.notification_id);

      if (!notifRecord) {
        failed += 1;
        await supabaseAdmin
          .from('push_delivery_log')
          .update({
            status: 'gave_up',
            next_retry_at: null,
            last_error: 'Notification row no longer exists',
            updated_at: new Date().toISOString(),
          })
          .eq('id', row.log_id);
        return;
      }

      const sub = row.subscription_id ? subMap.get(row.subscription_id) ?? null : null;
      const pushBody = buildPushPayloadBody(notifTable, notifRecord);

      const outcome = await deliverToSubscription({
        logId: row.log_id,
        currentAttempts: Number(row.attempts ?? 0),
        sub,
        pushBody,
        expiredSubIds,
      });

      if (outcome === 'sent') sent += 1;
      else if (outcome === 'pruned') pruned += 1;
      else if (outcome === 'failed_retry') {
        failed += 1;
        queuedForRetry += 1;
      } else if (outcome === 'gave_up') {
        failed += 1;
      }
    })
  );

  if (expiredSubIds.length > 0) {
    const { error: delError } = await supabaseAdmin
      .from('push_subscriptions')
      .delete()
      .in('id', Array.from(new Set(expiredSubIds)));
    if (delError) {
      console.error('Failed to prune expired push_subscriptions:', delError);
    }
  }

  return new Response(
    JSON.stringify({
      retry: true,
      processed: claimedRows.length,
      sent,
      failed,
      pruned,
      queued_for_retry: queuedForRetry,
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204 });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (!PUSH_WEBHOOK_SECRET) {
    return new Response(JSON.stringify({ error: 'PUSH_WEBHOOK_SECRET is not configured' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const providedSecret = req.headers.get('x-webhook-secret') ?? '';
  if (!constantTimeEqual(providedSecret, PUSH_WEBHOOK_SECRET)) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (!supabaseAdmin || !VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
    return new Response(JSON.stringify({ error: 'Push service environment is not configured' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  let payload: any;
  try {
    payload = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON payload' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (payload?.retry === true) {
    return await handleRetryBatch();
  }

  const eventType = String(payload?.type ?? '').toUpperCase();
  const table = String(payload?.table ?? '').toLowerCase();
  const record = payload?.record;

  if (eventType !== 'INSERT' || !record) {
    return new Response(JSON.stringify({ skipped: true, reason: 'non_insert_event' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (table !== 'user_notifications' && table !== 'admin_notifications') {
    return new Response(JSON.stringify({ skipped: true, reason: 'unsupported_table' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (!record.id) {
    return new Response(JSON.stringify({ skipped: true, reason: 'missing_notification_id' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  let subQuery = supabaseAdmin
    .from('push_subscriptions')
    .select('id, user_id, endpoint, keys');

  if (table === 'user_notifications') {
    if (!record.user_id) {
      return new Response(JSON.stringify({ skipped: true, reason: 'missing_user_id' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    subQuery = subQuery.eq('user_id', record.user_id);
  } else {
    subQuery = subQuery.eq('is_admin', true);
    if (record.actor_id) {
      subQuery = subQuery.neq('user_id', record.actor_id);
    }
  }

  const { data: subscriptions, error: subError } = await subQuery;
  if (subError) {
    console.error('Error querying push_subscriptions:', subError);
    return new Response(JSON.stringify({ error: 'Failed to load subscriptions' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // Android app rows use endpoint 'fcm:...' with keys {}; skip them silently, never delete them.
  const webSubscriptions = (subscriptions || []).filter(
    (sub: any) => !isFcmAndroidEndpoint(sub?.endpoint)
  );

  if (webSubscriptions.length === 0) {
    return new Response(
      JSON.stringify({ sent: 0, failed: 0, pruned: 0, queued_for_retry: 0 }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }

  // Idempotency: insert 'queued' rows (attempts = 0) BEFORE sending, ON CONFLICT DO NOTHING.
  // Only newly inserted rows are returned and sent, preventing duplicate webhook double-rings.
  const logSeeds = webSubscriptions.map((sub: any) => ({
    notification_table: table,
    notification_id: record.id,
    subscription_id: sub.id,
    user_id: sub.user_id ?? record.user_id ?? null,
    status: 'queued',
    attempts: 0,
  }));

  const { data: insertedLogs, error: logInsertError } = await supabaseAdmin
    .from('push_delivery_log')
    .upsert(logSeeds, {
      onConflict: 'notification_table,notification_id,subscription_id',
      ignoreDuplicates: true,
    })
    .select('id, subscription_id, attempts');

  if (logInsertError) {
    console.error('Error inserting push_delivery_log:', logInsertError);
    return new Response(JSON.stringify({ error: 'Failed to queue push delivery log' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (!insertedLogs || insertedLogs.length === 0) {
    return new Response(
      JSON.stringify({ sent: 0, failed: 0, pruned: 0, queued_for_retry: 0, deduplicated: true }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const subById = new Map<string, any>(webSubscriptions.map((s: any) => [s.id, s]));
  const pushBody = buildPushPayloadBody(table as 'user_notifications' | 'admin_notifications', record);

  let sent = 0;
  let failed = 0;
  let pruned = 0;
  let queuedForRetry = 0;
  const expiredSubIds: string[] = [];

  await Promise.allSettled(
    insertedLogs.map(async (logRow: any) => {
      const sub = subById.get(logRow.subscription_id) ?? null;
      const outcome = await deliverToSubscription({
        logId: logRow.id,
        currentAttempts: Number(logRow.attempts ?? 0),
        sub,
        pushBody,
        expiredSubIds,
      });

      if (outcome === 'sent') sent += 1;
      else if (outcome === 'pruned') pruned += 1;
      else if (outcome === 'failed_retry') {
        failed += 1;
        queuedForRetry += 1;
      } else if (outcome === 'gave_up') {
        failed += 1;
      }
    })
  );

  if (expiredSubIds.length > 0) {
    const { error: delError } = await supabaseAdmin
      .from('push_subscriptions')
      .delete()
      .in('id', Array.from(new Set(expiredSubIds)));
    if (delError) {
      console.error('Failed to prune expired push_subscriptions:', delError);
    }
  }

  return new Response(
    JSON.stringify({
      sent,
      failed,
      pruned,
      queued_for_retry: queuedForRetry,
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }
  );
});
