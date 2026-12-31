-- ==============================================================================
-- Cloudflare D1 Phase 3 Migration (bexobd-catalog)
-- Database ID: f3d261e8-2fa9-494d-b2e7-4f75da6c7c21
--
-- 1. Adds distributed sync lease lock table (sync_locks) for single-sync
--    mutual exclusion across all Worker isolates.
-- 2. Drops 5 unused secondary indexes verified via EXPLAIN QUERY PLAN:
--      - idx_products_cat_active_sort  (0 queries; product browsing reads KV)
--      - idx_products_slug             (0 queries; product detail reads KV)
--      - idx_products_code             (0 queries; expensive json_extract index)
--      - idx_products_active_slug_sort (redundant with idx_products_active_sort_id)
--      - idx_categories_sort           (0 queries; covered by idx_categories_active_sort)
--    Keeps the 3 verified-used indexes:
--      - idx_products_active_sort_id   (snapshot query ORDER BY sort_order DESC, id ASC)
--      - idx_categories_active_sort    (active categories ORDER BY sort_order ASC)
--      - idx_categories_kind_sort      (covering index for COUNT(*) WHERE kind='category')
--
-- Rollback: worker/migrations/20261227_phase3_d1_sync_and_indexes.rollback.sql
-- ==============================================================================

CREATE TABLE IF NOT EXISTS sync_locks (
  lock_name TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  acquired_at TEXT NOT NULL,
  heartbeat_at TEXT NOT NULL,
  expires_at_ms INTEGER NOT NULL
);

DROP INDEX IF EXISTS idx_products_cat_active_sort;
DROP INDEX IF EXISTS idx_products_slug;
DROP INDEX IF EXISTS idx_products_code;
DROP INDEX IF EXISTS idx_products_active_slug_sort;
DROP INDEX IF EXISTS idx_categories_sort;
