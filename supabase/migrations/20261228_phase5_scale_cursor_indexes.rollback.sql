-- =============================================================================
-- Rollback for 20261228_phase5_scale_cursor_indexes.sql
-- =============================================================================

BEGIN;

DROP INDEX IF EXISTS public.idx_orders_keyset_created_id;
DROP INDEX IF EXISTS public.idx_withdrawals_keyset_created_id;
DROP INDEX IF EXISTS public.idx_profiles_keyset_created_id;
DROP INDEX IF EXISTS public.idx_products_keyset_price_asc;
DROP INDEX IF EXISTS public.idx_products_keyset_admin_default;
DROP INDEX IF EXISTS public.idx_products_keyset_default;

COMMIT;
