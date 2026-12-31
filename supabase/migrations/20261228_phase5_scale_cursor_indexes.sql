-- =============================================================================
-- BexoBD Phase 5 Migration: Scale Keyset Cursor Indexes (Postgres / Supabase)
-- Matching rollback: 20261228_phase5_scale_cursor_indexes.rollback.sql
--
-- Rules honoured:
--   - NO cron jobs, background workers, automatic sync, or database triggers.
--   - NO changes to CATALOG_AUTO_SYNC_ENABLED or product image URLs.
--   - Idempotent DDL (`CREATE INDEX IF NOT EXISTS`). Safe at 100k+ rows.
-- =============================================================================

BEGIN;

CREATE INDEX IF NOT EXISTS idx_products_keyset_default
  ON public.products (is_active, sort_order DESC, created_at DESC, id ASC);

CREATE INDEX IF NOT EXISTS idx_products_keyset_admin_default
  ON public.products (sort_order DESC, created_at DESC, id ASC);

CREATE INDEX IF NOT EXISTS idx_products_keyset_price_asc
  ON public.products (is_active, regular_price ASC, id ASC);

CREATE INDEX IF NOT EXISTS idx_profiles_keyset_created_id
  ON public.profiles (created_at DESC, id ASC);

CREATE INDEX IF NOT EXISTS idx_withdrawals_keyset_created_id
  ON public.withdrawals (created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_orders_keyset_created_id
  ON public.orders (created_at DESC, id DESC);

COMMIT;
