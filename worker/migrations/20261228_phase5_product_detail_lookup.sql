-- ==============================================================================
-- Cloudflare D1 Phase 5 Migration (bexobd-catalog)
-- Database ID: f3d261e8-2fa9-494d-b2e7-4f75da6c7c21
--
-- Adds selective on-demand product detail lookup support so
-- `/api/catalog/products/:slugOrId` and `/api/media/product/:id/:variant`
-- resolve a single product via PK / partial index (1-2 rows read) without
-- scanning the full product snapshot array.
--
-- Note: SQLite / D1 does not support `ADD COLUMN IF NOT EXISTS`.
-- If `code_lower` was already added automatically by `ensureD1Schema` /
-- `ensureMinimalD1Tables` (which check PRAGMA table_info first), run only the
-- UPDATE + CREATE INDEX statements below (or run backfill + indexes safely).
--
-- Rollback: worker/migrations/20261228_phase5_product_detail_lookup.rollback.sql
-- ==============================================================================

ALTER TABLE products ADD COLUMN code_lower TEXT;

UPDATE products
SET code_lower = LOWER(TRIM(json_extract(payload, '$.code')))
WHERE code_lower IS NULL
  AND json_extract(payload, '$.code') IS NOT NULL
  AND TRIM(json_extract(payload, '$.code')) != '';

CREATE INDEX IF NOT EXISTS idx_products_lookup_slug_p5
  ON products (slug)
  WHERE slug IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_products_lookup_code_p5
  ON products (code_lower)
  WHERE code_lower IS NOT NULL;
