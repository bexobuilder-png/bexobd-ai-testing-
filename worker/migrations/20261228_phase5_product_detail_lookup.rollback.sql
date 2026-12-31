-- ==============================================================================
-- Rollback for worker/migrations/20261228_phase5_product_detail_lookup.sql
-- ==============================================================================

DROP INDEX IF EXISTS idx_products_lookup_code_p5;
DROP INDEX IF EXISTS idx_products_lookup_slug_p5;
ALTER TABLE products DROP COLUMN code_lower;
