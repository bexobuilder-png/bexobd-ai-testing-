-- =============================================================================
-- Rollback for 20261227_phase3_sync_tombstones_and_delete_rpcs.sql
-- Removes Phase 3 delete RPCs, tombstone table, and keyset index.
-- Does NOT touch any product, category, or order rows.
-- =============================================================================

BEGIN;

DROP FUNCTION IF EXISTS public.delete_category_with_tombstone(TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.delete_products_with_tombstone(UUID[], TEXT);
DROP TABLE IF EXISTS public.catalog_delete_tombstones;
DROP INDEX IF EXISTS public.idx_products_updated_at_id;

COMMIT;
