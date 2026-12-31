import type { D1DatabaseLike } from './catalogAndMedia';

export interface SharedRateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtUnix: number;
  retryAfterSeconds: number;
  backend: 'd1' | 'memory-fallback';
}

export interface RateLimitConfig {
  bucketKey: string;
  limit: number;
  windowSeconds: number;
  nowMs?: number;
}

const memoryFallbackBuckets = new Map<string, { count: number; windowStartMs: number; expiresAtMs: number }>();

function checkMemoryFallbackRateLimit(cfg: RateLimitConfig, nowMs: number): SharedRateLimitResult {
  const windowMs = Math.max(1, cfg.windowSeconds) * 1000;
  const existing = memoryFallbackBuckets.get(cfg.bucketKey);

  if (!existing || nowMs >= existing.expiresAtMs) {
    const expiresAtMs = nowMs + windowMs;
    if (memoryFallbackBuckets.size > 10_000) {
      const oldestKey = memoryFallbackBuckets.keys().next().value;
      if (oldestKey) memoryFallbackBuckets.delete(oldestKey);
    }
    memoryFallbackBuckets.set(cfg.bucketKey, { count: 1, windowStartMs: nowMs, expiresAtMs });
    return {
      allowed: true,
      limit: cfg.limit,
      remaining: Math.max(0, cfg.limit - 1),
      resetAtUnix: Math.ceil(expiresAtMs / 1000),
      retryAfterSeconds: 0,
      backend: 'memory-fallback',
    };
  }

  const nextCount = existing.count + 1;
  existing.count = nextCount;
  const allowed = nextCount <= cfg.limit;
  const retryAfterSeconds = allowed ? 0 : Math.max(1, Math.ceil((existing.expiresAtMs - nowMs) / 1000));
  return {
    allowed,
    limit: cfg.limit,
    remaining: Math.max(0, cfg.limit - nextCount),
    resetAtUnix: Math.ceil(existing.expiresAtMs / 1000),
    retryAfterSeconds,
    backend: 'memory-fallback',
  };
}

/**
 * Shared atomic rate limiter across ALL Cloudflare Worker instances using D1 `rate_limits`.
 * - Single PK UPSERT = 1 D1 row write per call (no secondary indexes).
 * - Only invoked on write-sensitive public endpoints (signup OTP, login, contact), NEVER on catalog reads.
 * - Falls back cleanly to isolate memory ONLY if D1 binding is absent or rate_limits migration hasn't run yet.
 */
export async function checkSharedD1RateLimit(
  db: D1DatabaseLike | undefined,
  cfg: RateLimitConfig
): Promise<SharedRateLimitResult> {
  const nowMs = cfg.nowMs ?? Date.now();
  const safeLimit = Math.max(1, Math.floor(cfg.limit));
  const safeWindowSec = Math.max(1, Math.floor(cfg.windowSeconds));
  const windowMs = safeWindowSec * 1000;
  const newExpiresAtMs = nowMs + windowMs;
  const nowIso = new Date(nowMs).toISOString();

  if (!db) {
    return checkMemoryFallbackRateLimit({ ...cfg, limit: safeLimit, windowSeconds: safeWindowSec }, nowMs);
  }

  try {
    const row = await db
      .prepare(
        `INSERT INTO rate_limits (bucket_key, request_count, window_start_ms, expires_at_ms, updated_at)
         VALUES (?1, 1, ?2, ?3, ?4)
         ON CONFLICT(bucket_key) DO UPDATE SET
           request_count = CASE
             WHEN rate_limits.expires_at_ms <= ?2 THEN 1
             ELSE rate_limits.request_count + 1
           END,
           window_start_ms = CASE
             WHEN rate_limits.expires_at_ms <= ?2 THEN ?2
             ELSE rate_limits.window_start_ms
           END,
           expires_at_ms = CASE
             WHEN rate_limits.expires_at_ms <= ?2 THEN ?3
             ELSE rate_limits.expires_at_ms
           END,
           updated_at = ?4
         RETURNING request_count, expires_at_ms`
      )
      .bind(cfg.bucketKey, nowMs, newExpiresAtMs, nowIso)
      .first<{ request_count?: number; expires_at_ms?: number }>();

    const count = Number(row?.request_count ?? 1);
    const expiresAtMs = Number(row?.expires_at_ms ?? newExpiresAtMs);
    const allowed = count <= safeLimit;
    const retryAfterSeconds = allowed ? 0 : Math.max(1, Math.ceil((expiresAtMs - nowMs) / 1000));

    return {
      allowed,
      limit: safeLimit,
      remaining: Math.max(0, safeLimit - count),
      resetAtUnix: Math.ceil(expiresAtMs / 1000),
      retryAfterSeconds,
      backend: 'd1',
    };
  } catch (err: any) {
    const msg = String(err?.message || '').toLowerCase();
    // Graceful pre-migration fallback so deploys before D1 SQL apply never hard-crash auth
    if (msg.includes('no such table') || msg.includes('rate_limits')) {
      console.warn('[RateLimit] D1 rate_limits table missing; using temporary memory fallback.');
    } else {
      console.warn('[RateLimit] D1 rate limit error; using temporary memory fallback:', err?.message || err);
    }
    return checkMemoryFallbackRateLimit({ ...cfg, limit: safeLimit, windowSeconds: safeWindowSec }, nowMs);
  }
}

export function buildRateLimitHeaders(result: SharedRateLimitResult): Record<string, string> {
  const headers: Record<string, string> = {
    'X-RateLimit-Limit': String(result.limit),
    'X-RateLimit-Remaining': String(result.remaining),
    'X-RateLimit-Reset': String(result.resetAtUnix),
    'X-RateLimit-Backend': result.backend,
  };
  if (!result.allowed && result.retryAfterSeconds > 0) {
    headers['Retry-After'] = String(result.retryAfterSeconds);
  }
  return headers;
}

export function parsePositiveIntEnv(raw: unknown, fallback: number, min: number, max: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

export interface TurnstileVerificationOutcome {
  ok: boolean;
  reason?: 'missing_secret_production' | 'missing_token' | 'verification_failed' | 'network_error';
  httpStatus?: 403 | 503;
}

export function isProductionRuntime(params: {
  environment?: string;
  nodeEnv?: string;
  turnstileFailClosed?: string;
  requestHostname?: string;
}): boolean {
  if (String(params.turnstileFailClosed || '').toLowerCase().trim() === 'true') return true;
  if (String(params.turnstileFailClosed || '').toLowerCase().trim() === 'false') return false;

  const envFlag = String(params.environment || params.nodeEnv || '').toLowerCase().trim();
  if (envFlag === 'production' || envFlag === 'prod') return true;
  if (envFlag === 'development' || envFlag === 'dev' || envFlag === 'test') return false;

  const host = String(params.requestHostname || '').toLowerCase().trim();
  if (!host) return true; // Unknown host defaults to production fail-closed
  if (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.local')) return false;
  return true;
}

export async function verifyTurnstileStrict(params: {
  tokenRaw: unknown;
  remoteIp: string;
  secretKeyRaw?: string;
  isProduction: boolean;
  fetchImpl?: typeof fetch;
}): Promise<TurnstileVerificationOutcome> {
  const secretKey = String(params.secretKeyRaw || '').trim();
  if (!secretKey) {
    if (params.isProduction) {
      return {
        ok: false,
        reason: 'missing_secret_production',
        httpStatus: 503,
      };
    }
    return { ok: true };
  }

  const token = typeof params.tokenRaw === 'string' ? params.tokenRaw.trim() : '';
  if (!token) {
    return { ok: false, reason: 'missing_token', httpStatus: 403 };
  }

  const doFetch = params.fetchImpl || fetch;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);

  try {
    const form = new URLSearchParams();
    form.set('secret', secretKey);
    form.set('response', token);
    if (params.remoteIp && params.remoteIp !== 'unknown') {
      form.set('remoteip', params.remoteIp);
    }

    const resp = await doFetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
      signal: controller.signal,
    });

    if (!resp.ok) {
      return { ok: false, reason: 'verification_failed', httpStatus: 403 };
    }
    const data = (await resp.json().catch(() => null)) as { success?: boolean } | null;
    if (data?.success === true) {
      return { ok: true };
    }
    return { ok: false, reason: 'verification_failed', httpStatus: 403 };
  } catch {
    return { ok: false, reason: 'network_error', httpStatus: 403 };
  } finally {
    clearTimeout(timeoutId);
  }
}

export function resetMemoryRateLimitsForTest(): void {
  memoryFallbackBuckets.clear();
}
