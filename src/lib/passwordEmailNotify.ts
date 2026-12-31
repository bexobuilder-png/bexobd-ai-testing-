import { notifyChangeEvent } from './changeNotificationService';

const CANONICAL_RESET_REDIRECT = 'https://www.bexobd.online/reset-password';

/**
 * Resolves a safe password-reset redirect URL, restricting to trusted BexoBD origins
 * or the current origin in local development.
 */
export function getSafePasswordResetRedirectUrl(): string {
  if (typeof window === 'undefined') return CANONICAL_RESET_REDIRECT;
  try {
    const { origin, hostname } = window.location;
    const host = hostname.toLowerCase();
    if (
      host === 'www.bexobd.online' ||
      host === 'bexobd.online' ||
      host === 'localhost' ||
      host === '127.0.0.1'
    ) {
      return `${origin.replace(/\/+$/, '')}/reset-password`;
    }
  } catch {
    // Fallback to canonical URL
  }
  return CANONICAL_RESET_REDIRECT;
}

/**
 * Migrated into the unified change-notification system.
 * Delegates to POST /api/notifications/change-event so no duplicate emails/notifications are sent.
 */
export async function notifyPasswordChanged(
  action: 'changed' | 'reset' = 'changed'
): Promise<void> {
  await notifyChangeEvent({
    eventType: 'password_changed',
    metadata: { action },
  });
}
