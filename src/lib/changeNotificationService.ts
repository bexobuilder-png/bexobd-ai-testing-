import { supabase } from './supabase';
import type {
  ChangeNotificationEventType,
  ChangeEventMetadataInput,
} from '../../shared/changeNotifications';

export type { ChangeNotificationEventType, ChangeEventMetadataInput };

export interface ChangeEventDispatchInput {
  eventType: ChangeNotificationEventType;
  metadata?: ChangeEventMetadataInput;
  /** Optional explicit idempotency key (generated safely if omitted). */
  idempotencyKey?: string;
  /** Admin-only: target user ID for `account_status_changed`. */
  targetUserId?: string;
}

export interface ChangeEventDispatchResult {
  success: boolean;
  notified: boolean;
  duplicate?: boolean;
  reason?: string;
}

function buildClientIdempotencyKey(eventType: string, metadata?: ChangeEventMetadataInput): string {
  const action = String(metadata?.action || '').trim().toLowerCase();
  const bucket = Math.floor(Date.now() / 10_000); // 10-second burst deduplication
  const fieldsSig = Array.isArray(metadata?.fields)
    ? metadata!.fields!.slice().sort().join(',').slice(0, 60)
    : '';
  return `${eventType}:${action}:${fieldsSig}:${bucket}`;
}

/**
 * Single unified client dispatcher for ALL user account/security/payout change notifications.
 * Calls POST /api/notifications/change-event with the user's Bearer JWT.
 * Failures NEVER block the user's primary action, but are logged as warnings.
 */
export async function notifyChangeEvent(
  input: ChangeEventDispatchInput
): Promise<ChangeEventDispatchResult> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    if (!token) {
      return { success: false, notified: false, reason: 'NO_SESSION' };
    }

    const body: Record<string, unknown> = {
      eventType: input.eventType,
      metadata: input.metadata || {},
      idempotencyKey: input.idempotencyKey || buildClientIdempotencyKey(input.eventType, input.metadata),
    };
    if (input.targetUserId) {
      body.targetUserId = input.targetUserId;
    }

    const resp = await fetch('/api/notifications/change-event', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    const json = (await resp.json().catch(() => ({}))) as Record<string, any>;
    if (!resp.ok) {
      console.warn('[ChangeNotify] server returned non-OK', {
        eventType: input.eventType,
        status: resp.status,
        reason: json?.error || json?.reason || 'HTTP_ERROR',
      });
      return {
        success: false,
        notified: false,
        reason: String(json?.error || json?.reason || `HTTP_${resp.status}`),
      };
    }

    return {
      success: Boolean(json?.success ?? true),
      notified: Boolean(json?.notified),
      duplicate: Boolean(json?.duplicate),
      reason: typeof json?.reason === 'string' ? json.reason : undefined,
    };
  } catch (err: any) {
    console.warn('[ChangeNotify] dispatch failed (non-blocking)', {
      eventType: input.eventType,
      message: err?.message || 'NETWORK_ERROR',
    });
    return { success: false, notified: false, reason: 'NETWORK_ERROR' };
  }
}
