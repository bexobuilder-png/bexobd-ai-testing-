-- =============================================================================
-- Rollback for: 20261227_phase2_import_and_atomic_allocators.sql
-- Removes Phase 2 RPCs and counter table only. Does NOT alter public.products.
-- =============================================================================

BEGIN;

DROP FUNCTION IF EXISTS public.bulk_import_products_atomic(JSONB, TEXT);
DROP FUNCTION IF EXISTS public.allocate_product_sort_order_batch(INTEGER, TEXT, INTEGER);
DROP FUNCTION IF EXISTS public.allocate_product_sku_batch(INTEGER, TEXT);
DROP TABLE IF EXISTS public.product_counters;
DROP FUNCTION IF EXISTS public.normalize_product_code_key(TEXT);

COMMIT;
