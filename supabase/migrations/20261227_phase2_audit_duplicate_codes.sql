-- =============================================================================
-- BexoBD Phase 2 Read-Only Audit: Duplicate Product Codes (SKUs)
-- Purpose: Lists all product codes currently shared by more than one product
--          in public.products so the owner can inspect and clean them manually.
--
-- SAFETY:
--   - Strictly READ-ONLY (SELECT only).
--   - Does NOT delete, update, rename, or add any unique constraint.
-- =============================================================================

-- 1. Summary count of duplicate normalized codes (trimmed, case-insensitive, Bengali digits normalized)
WITH normalized AS (
  SELECT
    id,
    name,
    code,
    slug,
    stock_quantity,
    stock_status,
    is_active,
    created_at,
    updated_at,
    lower(
      regexp_replace(
        btrim(translate(COALESCE(code, ''), '০১২৩৪৫৬৭৮৯', '0123456789')),
        '^#',
        ''
      )
    ) AS normalized_code
  FROM public.products
)
SELECT
  COUNT(*) AS duplicate_code_group_count,
  COALESCE(SUM(product_count), 0) AS total_affected_products
FROM (
  SELECT normalized_code, COUNT(*) AS product_count
  FROM normalized
  WHERE normalized_code <> ''
  GROUP BY normalized_code
  HAVING COUNT(*) > 1
) dup;

-- 2. Detailed list of every code used by more than one product (ordered by count desc, then code)
WITH normalized AS (
  SELECT
    id,
    name,
    code,
    slug,
    category_id,
    regular_price,
    stock_quantity,
    stock_status,
    is_active,
    sort_order,
    created_at,
    updated_at,
    lower(
      regexp_replace(
        btrim(translate(COALESCE(code, ''), '০১২৩৪৫৬৭৮৯', '0123456789')),
        '^#',
        ''
      )
    ) AS normalized_code
  FROM public.products
),
dups AS (
  SELECT normalized_code, COUNT(*) AS duplicate_count
  FROM normalized
  WHERE normalized_code <> ''
  GROUP BY normalized_code
  HAVING COUNT(*) > 1
)
SELECT
  d.normalized_code,
  d.duplicate_count,
  array_agg(n.id ORDER BY n.created_at ASC, n.id ASC) AS product_ids,
  array_agg(n.code ORDER BY n.created_at ASC, n.id ASC) AS raw_codes,
  array_agg(n.name ORDER BY n.created_at ASC, n.id ASC) AS product_names,
  array_agg(n.slug ORDER BY n.created_at ASC, n.id ASC) AS slugs,
  array_agg(n.is_active ORDER BY n.created_at ASC, n.id ASC) AS active_flags,
  array_agg(n.stock_quantity ORDER BY n.created_at ASC, n.id ASC) AS stock_quantities,
  array_agg(n.created_at ORDER BY n.created_at ASC, n.id ASC) AS created_timestamps
FROM dups d
JOIN normalized n ON n.normalized_code = d.normalized_code
GROUP BY d.normalized_code, d.duplicate_count
ORDER BY d.duplicate_count DESC, d.normalized_code ASC;

-- 3. Also check products with NULL or blank codes (cannot be matched safely by SKU import)
SELECT
  COUNT(*) AS missing_or_blank_code_count
FROM public.products
WHERE code IS NULL OR btrim(code) = '';
