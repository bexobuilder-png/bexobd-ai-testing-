/**
 * URL Safety & External Navigation Helpers
 * Prevents javascript:, data:, vbscript:, and protocol-relative (//) open redirects.
 */

const SAFE_EXTERNAL_PROTOCOLS = new Set(['http:', 'https:']);
const SAFE_DIRECT_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:']);

/**
 * Sanitizes dynamic URLs before assigning to <a href>, window.location.href, or window.open.
 * Allows relative app routes starting with "/" (excluding "//"), or explicit http/https/mailto/tel links.
 * Falls back to `fallback` (default "#") when invalid or unsafe.
 */
export function sanitizeHref(rawUrl: string | undefined | null, fallback = '#'): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return fallback;

  // Allow safe in-app relative routes (must start with single '/')
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
      return fallback;
    }
    return trimmed;
  }

  // Strip ASCII control characters / whitespace obfuscation before scheme check
  const normalized = trimmed.replace(/[\u0000-\u001f\u007f]+/g, '');
  try {
    const parsed = new URL(normalized);
    if (!SAFE_DIRECT_PROTOCOLS.has(parsed.protocol)) {
      return fallback;
    }
    return parsed.href;
  } catch {
    return fallback;
  }
}

/**
 * Validates that a URL is strictly http(s):// before opening in a new tab/window.
 */
export function sanitizeExternalUrl(rawUrl: string | undefined | null, fallback = ''): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return fallback;
  const normalized = trimmed.replace(/[\u0000-\u001f\u007f]+/g, '');
  try {
    const parsed = new URL(normalized);
    if (!SAFE_EXTERNAL_PROTOCOLS.has(parsed.protocol)) {
      return fallback;
    }
    return parsed.href;
  } catch {
    return fallback;
  }
}

/**
 * Safely opens an external http(s) URL in a new tab with noopener,noreferrer.
 */
export function safeOpenExternal(rawUrl: string | undefined | null, fallbackUrl = ''): boolean {
  const safeUrl = sanitizeExternalUrl(rawUrl, fallbackUrl ? sanitizeExternalUrl(fallbackUrl, '') : '');
  if (!safeUrl || typeof window === 'undefined') return false;
  window.open(safeUrl, '_blank', 'noopener,noreferrer');
  return true;
}

/**
 * Safely initiates a mailto: or tel: action from dynamic settings without unvalidated URL schemes.
 */
export function safeOpenMailto(rawEmail: string | undefined | null, subject = ''): void {
  const cleanEmail = String(rawEmail || '').trim().replace(/[\r\n<>]/g, '');
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || typeof window === 'undefined') {
    return;
  }
  const query = subject ? `?subject=${encodeURIComponent(subject)}` : '';
  window.location.href = `mailto:${cleanEmail}${query}`;
}

export function safeOpenTel(rawPhone: string | undefined | null): void {
  const cleanPhone = String(rawPhone || '').replace(/[^+\d-]/g, '');
  if (!cleanPhone || typeof window === 'undefined') return;
  window.location.href = `tel:${cleanPhone}`;
}
