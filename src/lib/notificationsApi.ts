import { supabase } from './supabase';import { sanitizeHref } from './urlSafety';

export type NotificationSeverity =
  | 'info'
  | 'important'
  | 'offer'
  | 'alert'
  | 'success'
  | 'warning'
  | 'error';

export type AdminNotificationPriority = 'info' | 'important' | 'offer' | 'alert';

export interface UserNotification {
  id: string;
  user_id: string;
  type: string;
  title: string;
  body: string;
  entity_type: string | null;
  entity_id: string | null;
  url: string;
  icon: string | null;
  severity: NotificationSeverity;
  is_read: boolean;
  created_at: string;
}

export interface AdminNotification {
  id: string;
  actor_id: string | null;
  actor_name: string | null;
  type: string;
  tag: string;
  title: string;
  body: string;
  entity_type: string | null;
  entity_id: string | null;
  url: string;
  icon: string | null;
  severity: string;
  is_read: boolean;
  created_at: string;
}

export interface AdminSentNotificationRecord {
  id: string;
  targetType: 'all' | 'user';
  targetUserId?: string;
  targetUserName?: string;
  targetUserEmail?: string;
  title: string;
  message: string;
  priority: AdminNotificationPriority;
  actionUrl?: string;
  recipientCount: number;
  createdAt: string;
  /** Push service accepted count (Web Push confirms acceptance only, not device display/open). */
  pushSentCount?: number;
  pushTotalCount?: number;
}

export interface PushDeliveryDayStat {
  day: string;
  queued: number;
  sent: number;
  failed: number;
  pruned: number;
  gave_up: number;
  total: number;
  success_rate: number | null;
}

export function normalizeUserNotificationRow(raw: any): UserNotification {
  return {
    id: String(raw.id),
    user_id: String(raw.user_id),
    type: String(raw.type || 'general'),
    title: String(raw.title || 'নোটিফিকেশন'),
    body: String(raw.body || ''),
    entity_type: raw.entity_type ? String(raw.entity_type) : null,
    entity_id: raw.entity_id ? String(raw.entity_id) : null,
    url: sanitizeHref(String(raw.url || '/dashboard'), '/dashboard'),
    icon: raw.icon ? String(raw.icon) : null,
    severity: (raw.severity || 'info') as NotificationSeverity,
    is_read: Boolean(raw.is_read),
    created_at: String(raw.created_at || new Date().toISOString()),
  };
}

export async function fetchUserNotifications(
  userId: string,
  limit = 30
): Promise<UserNotification[]> {
  if (!userId) return [];

  const { data, error } = await supabase
    .from('user_notifications')
    .select('id, user_id, type, title, body, entity_type, entity_id, url, icon, severity, is_read, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) {
    throw error;
  }

  return (data || []).map(normalizeUserNotificationRow);
}

export async function markUserNotificationRead(
  notificationId: string,
  userId: string
): Promise<void> {
  if (!notificationId || !userId) return;

  const { error } = await supabase
    .from('user_notifications')
    .update({ is_read: true })
    .eq('id', notificationId)
    .eq('user_id', userId)
    .eq('is_read', false);

  if (error) {
    throw error;
  }
}

export async function markAllUserNotificationsRead(userId: string): Promise<void> {
  if (!userId) return;

  const { error } = await supabase
    .from('user_notifications')
    .update({ is_read: true })
    .eq('user_id', userId)
    .eq('is_read', false);

  if (error) {
    throw error;
  }
}

export async function sendAdminUserNotification(input: {
  targetType: 'all' | 'user';
  targetUserId?: string;
  targetUserName?: string;
  targetUserEmail?: string;
  title: string;
  message: string;
  priority: AdminNotificationPriority;
  actionUrl?: string;
}): Promise<AdminSentNotificationRecord> {
  const cleanTitle = input.title.trim();
  const cleanMessage = input.message.trim();
  const cleanUrl = sanitizeHref(input.actionUrl, '/dashboard').startsWith('/') ? sanitizeHref(input.actionUrl, '/dashboard') : '/dashboard';

  const { data, error } = await supabase.rpc('admin_send_user_notification', {
    p_target_type: input.targetType,
    p_target_user_id: input.targetType === 'user' ? input.targetUserId || null : null,
    p_title: cleanTitle,
    p_body: cleanMessage,
    p_severity: input.priority,
    p_url: cleanUrl,
  });

  if (error) {
    throw error;
  }

  const batchId = String((data as any)?.batch_id || `batch-${Date.now()}`);
  const insertedCount = Number((data as any)?.inserted_count ?? (input.targetType === 'user' ? 1 : 0));

  return {
    id: batchId,
    targetType: input.targetType,
    targetUserId: input.targetUserId,
    targetUserName: input.targetUserName,
    targetUserEmail: input.targetUserEmail,
    title: cleanTitle,
    message: cleanMessage,
    priority: input.priority,
    actionUrl: cleanUrl === '/dashboard' ? '' : cleanUrl,
    recipientCount: insertedCount,
    createdAt: new Date().toISOString(),
  };
}

export async function fetchAdminPushDeliveryStats(days = 7): Promise<PushDeliveryDayStat[]> {
  const { data, error } = await supabase.rpc('admin_get_push_delivery_stats', {
    p_days: days,
  });
  if (error) {
    throw error;
  }
  return ((data as any[]) || []).map((row) => ({
    day: String(row.day || ''),
    queued: Number(row.queued ?? 0),
    sent: Number(row.sent ?? 0),
    failed: Number(row.failed ?? 0),
    pruned: Number(row.pruned ?? 0),
    gave_up: Number(row.gave_up ?? 0),
    total: Number(row.total ?? 0),
    success_rate: row.success_rate !== null && row.success_rate !== undefined ? Number(row.success_rate) : null,
  }));
}

export async function fetchAdminSentNotificationsHistory(
  limit = 60
): Promise<AdminSentNotificationRecord[]> {
  const { data, error } = await supabase.rpc('admin_get_sent_notifications_history', {
    p_limit: limit,
  });

  if (error) {
    throw error;
  }

  const records: AdminSentNotificationRecord[] = ((data as any[]) || []).map((row) => ({
    id: String(row.batch_id),
    targetType: row.target_type === 'user' ? 'user' : 'all',
    targetUserId: row.target_user_id ? String(row.target_user_id) : undefined,
    targetUserName: row.target_user_name ? String(row.target_user_name) : undefined,
    targetUserEmail: row.target_user_email ? String(row.target_user_email) : undefined,
    title: String(row.title || ''),
    message: String(row.body || ''),
    priority: (row.severity || 'info') as AdminNotificationPriority,
    actionUrl: row.url && row.url !== '/dashboard' ? String(row.url) : '',
    recipientCount: Number(row.recipient_count ?? 1),
    createdAt: String(row.created_at || new Date().toISOString()),
  }));

  if (records.length > 0) {
    try {
      const batchIds = records.map((r) => r.id).filter(Boolean);
      const { data: pushRows, error: pushErr } = await supabase.rpc(
        'admin_get_push_batch_delivery_counts',
        { p_batch_ids: batchIds }
      );
      if (!pushErr && Array.isArray(pushRows)) {
        const countsByBatch = new Map<string, { sent: number; total: number }>();
        for (const row of pushRows as any[]) {
          if (row?.batch_id) {
            countsByBatch.set(String(row.batch_id), {
              sent: Number(row.sent_count ?? 0),
              total: Number(row.total_count ?? 0),
            });
          }
        }
        for (const rec of records) {
          const match = countsByBatch.get(rec.id);
          if (match) {
            rec.pushSentCount = match.sent;
            rec.pushTotalCount = match.total;
          }
        }
      }
    } catch {
      // Non-blocking: push_retry_tracking RPC may not be applied yet in older environments
    }
  }

  return records;
}

export async function deleteAdminSentNotificationBatch(batchId: string): Promise<void> {
  if (!batchId) return;
  const { error } = await supabase.rpc('admin_delete_sent_notification_batch', {
    p_batch_id: batchId,
  });
  if (error) {
    throw error;
  }
}

export function formatRelativeTimeBn(isoDate: string): string {
  const ts = new Date(isoDate).getTime();
  if (!Number.isFinite(ts)) return 'এইমাত্র';

  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  const toBn = (n: number) =>
    String(n).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)] || d);

  if (diffSec < 60) return 'এইমাত্র';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${toBn(diffMin)} মিনিট আগে`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${toBn(diffHour)} ঘণ্টা আগে`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return `${toBn(diffDay)} দিন আগে`;

  return new Date(ts).toLocaleDateString('bn-BD', {
    day: 'numeric',
    month: 'short',
  });
}
