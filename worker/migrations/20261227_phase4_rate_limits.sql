-- ==============================================================================
-- Cloudflare D1 Phase 4 Migration (bexobd-catalog)
-- Database ID: f3d261e8-2fa9-494d-b2e7-4f75da6c7c21
--
-- Shared rate limit table used across ALL Worker instances for write-sensitive
-- public endpoints (signup OTP, login, contact form).
-- Intentionally has ZERO secondary indexes to keep D1 writes = 1 row write per
-- rate-limited request (never used on public catalog GET reads).
--
-- Rollback: worker/migrations/20261227_phase4_rate_limits.rollback.sql
-- ==============================================================================

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket_key TEXT PRIMARY KEY,
  request_count INTEGER NOT NULL DEFAULT 0,
  window_start_ms INTEGER NOT NULL,
  expires_at_ms INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);
