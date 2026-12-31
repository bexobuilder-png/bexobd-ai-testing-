-- ==============================================================================
-- Rollback for worker/migrations/20261227_phase3_d1_sync_and_indexes.sql
-- Restores dropped D1 indexes and removes sync_locks table.
-- ==============================================================================

DROP TABLE IF EXISTS sync_locks;

CREATE INDEX IF NOT EXISTS idx_products_cat_active_sort ON products (category_id, is_active, sort_order DESC, id ASC);
CREATE INDEX IF NOT EXISTS idx_products_slug ON products (slug);
CREATE INDEX IF NOT EXISTS idx_products_code ON products (json_extract(payload, '$.code'));
CREATE INDEX IF NOT EXISTS idx_products_active_slug_sort ON products (is_active, slug, sort_order DESC);
CREATE INDEX IF NOT EXISTS idx_categories_sort ON categories (sort_order ASC);
