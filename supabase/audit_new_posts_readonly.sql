-- ==============================================================================
-- READ-ONLY DIAGNOSTIC AUDIT: "নতুন পোস্ট" / New-Post Products & Image Quality
-- SAFE TO RUN MANUALLY: Contains SELECT statements ONLY. Zero mutations.
-- ==============================================================================

-- 1. Detailed list of recent new-post products (inspect raw shapes)
SELECT
  id,
  name,
  code,
  category_id,
  is_new,
  is_active,
  created_at,
  image_url,
  pg_typeof(gallery) AS gallery_pg_type,
  CASE
    WHEN gallery IS NULL THEN 'null'
    WHEN btrim(gallery::text) IN ('', '[]', '{}') THEN 'empty'
    WHEN left(btrim(gallery::text), 1) = '[' THEN 'json_array'
    WHEN left(btrim(gallery::text), 1) = '{' THEN 'pg_array'
    ELSE 'text_or_csv'
  END AS gallery_shape,
  gallery
FROM public.products
WHERE COALESCE(is_active, true) = true
  AND COALESCE(is_new, false) = true
  AND COALESCE(slug, '') <> 'freelance_service'
ORDER BY created_at DESC NULLS LAST, id ASC
LIMIT 200;

-- 2. Summary counts by gallery shape across new-post products
SELECT
  CASE
    WHEN gallery IS NULL THEN 'null'
    WHEN btrim(gallery::text) IN ('', '[]', '{}') THEN 'empty'
    WHEN left(btrim(gallery::text), 1) = '[' THEN 'json_array'
    WHEN left(btrim(gallery::text), 1) = '{' THEN 'pg_array'
    ELSE 'text_or_csv'
  END AS gallery_shape,
  COUNT(*) AS row_count,
  COUNT(*) FILTER (WHERE COALESCE(btrim(image_url), '') = '') AS missing_image_url
FROM public.products
WHERE COALESCE(is_active, true) = true
  AND COALESCE(is_new, false) = true
  AND COALESCE(slug, '') <> 'freelance_service'
GROUP BY 1
ORDER BY row_count DESC;

-- 3. Detect likely duplicate / split-photo rows of the same product
--    (same normalized name + category_id, OR same created_at minute + category_id,
--     OR same code prefix + category_id)
WITH base AS (
  SELECT
    id,
    name,
    lower(regexp_replace(btrim(COALESCE(name, '')), '\s+', ' ', 'g')) AS norm_name,
    COALESCE(category_id::text, '') AS cat_key,
    COALESCE(btrim(code), '') AS clean_code,
    CASE
      WHEN btrim(COALESCE(code, '')) ~ '^[A-Za-z0-9]+[-_][0-9]+$'
        THEN regexp_replace(btrim(code), '[-_][0-9]+$', '')
      ELSE btrim(COALESCE(code, ''))
    END AS code_prefix,
    date_trunc('minute', created_at) AS created_minute,
    image_url,
    gallery
  FROM public.products
  WHERE COALESCE(is_active, true) = true
    AND COALESCE(is_new, false) = true
    AND COALESCE(slug, '') <> 'freelance_service'
)
SELECT
  'same_name_and_category' AS signal_type,
  norm_name AS signal_key,
  cat_key,
  COUNT(*) AS row_count,
  COUNT(DISTINCT image_url) AS distinct_images,
  min(created_at_text) AS first_seen,
  array_agg(id ORDER BY id) AS sample_ids,
  array_agg(code ORDER BY id) AS sample_codes
FROM (
  SELECT b.*, b.created_minute::text AS created_at_text, b.clean_code AS code
  FROM base b
) s
WHERE norm_name <> ''
GROUP BY norm_name, cat_key
HAVING COUNT(*) > 1

UNION ALL

SELECT
  'same_category_and_minute' AS signal_type,
  created_minute::text AS signal_key,
  cat_key,
  COUNT(*) AS row_count,
  COUNT(DISTINCT image_url) AS distinct_images,
  created_minute::text AS first_seen,
  array_agg(id ORDER BY id) AS sample_ids,
  array_agg(clean_code ORDER BY id) AS sample_codes
FROM base
WHERE created_minute IS NOT NULL
GROUP BY created_minute, cat_key
HAVING COUNT(*) > 1

UNION ALL

SELECT
  'same_code_prefix_and_category' AS signal_type,
  code_prefix AS signal_key,
  cat_key,
  COUNT(*) AS row_count,
  COUNT(DISTINCT image_url) AS distinct_images,
  min(created_minute::text) AS first_seen,
  array_agg(id ORDER BY id) AS sample_ids,
  array_agg(clean_code ORDER BY id) AS sample_codes
FROM base
WHERE code_prefix <> ''
GROUP BY code_prefix, cat_key
HAVING COUNT(*) > 1
ORDER BY signal_type, row_count DESC
LIMIT 200;

-- 4. Detect stored low-quality / thumbnail image URLs (READ-ONLY review — NEVER bulk-rewrite!)
SELECT
  'primary_image_url' AS column_name,
  CASE
    WHEN image_url LIKE '%_S_%' THEN 'contains__S_'
    WHEN image_url LIKE '%_thumb.webp%' THEN 'contains__thumb.webp'
    WHEN image_url ~ '[?&]w=(?:[1-3]?[0-9]{2}|400)(?:&|$)' THEN 'small_w_param'
    WHEN image_url LIKE '%/api/media/%' THEN 'stored_proxy_path'
    ELSE 'other'
  END AS url_pattern,
  COUNT(*) AS row_count,
  (array_agg(id ORDER BY created_at DESC NULLS LAST))[1:5] AS sample_ids,
  (array_agg(image_url ORDER BY created_at DESC NULLS LAST))[1:5] AS sample_urls
FROM public.products
WHERE COALESCE(is_active, true) = true
  AND (
    image_url LIKE '%_S_%'
    OR image_url LIKE '%_thumb.webp%'
    OR image_url ~ '[?&]w=(?:[1-3]?[0-9]{2}|400)(?:&|$)'
    OR image_url LIKE '%/api/media/%'
  )
GROUP BY 1, 2

UNION ALL

SELECT
  'gallery' AS column_name,
  CASE
    WHEN gallery::text LIKE '%_S_%' THEN 'contains__S_'
    WHEN gallery::text LIKE '%_thumb.webp%' THEN 'contains__thumb.webp'
    WHEN gallery::text ~ '[?&]w=(?:[1-3]?[0-9]{2}|400)(?:&|$)' THEN 'small_w_param'
    WHEN gallery::text LIKE '%/api/media/%' THEN 'stored_proxy_path'
    ELSE 'other'
  END AS url_pattern,
  COUNT(*) AS row_count,
  (array_agg(id ORDER BY created_at DESC NULLS LAST))[1:5] AS sample_ids,
  (array_agg(left(gallery::text, 240) ORDER BY created_at DESC NULLS LAST))[1:5] AS sample_urls
FROM public.products
WHERE COALESCE(is_active, true) = true
  AND gallery IS NOT NULL
  AND (
    gallery::text LIKE '%_S_%'
    OR gallery::text LIKE '%_thumb.webp%'
    OR gallery::text ~ '[?&]w=(?:[1-3]?[0-9]{2}|400)(?:&|$)'
    OR gallery::text LIKE '%/api/media/%'
  )
GROUP BY 1, 2
ORDER BY row_count DESC;

-- 5. Read-only audit: missing/empty main image_url and small thumbnail breakdown per category
SELECT
  COALESCE(p.category_id::text, '(null)') AS category_id,
  COALESCE(c.name, p.category_name, 'Uncategorized') AS category_label,
  COUNT(*) AS total_products,
  COUNT(*) FILTER (WHERE COALESCE(p.is_active, true) = true) AS active_products,
  COUNT(*) FILTER (WHERE COALESCE(btrim(p.image_url), '') = '') AS missing_main_image,
  COUNT(*) FILTER (WHERE COALESCE(p.is_active, true) = true AND COALESCE(btrim(p.image_url), '') = '') AS active_missing_main_image,
  COUNT(*) FILTER (WHERE p.image_url LIKE '%_S_%' OR p.image_url LIKE '%_thumb.webp%') AS thumbnail_main_image,
  (array_agg(p.id ORDER BY p.created_at DESC NULLS LAST)
    FILTER (WHERE COALESCE(btrim(p.image_url), '') = ''))[1:10] AS sample_missing_ids
FROM public.products p
LEFT JOIN public.categories c ON c.id = p.category_id
GROUP BY 1, 2
HAVING COUNT(*) FILTER (WHERE COALESCE(btrim(p.image_url), '') = '') > 0
    OR COUNT(*) FILTER (WHERE p.image_url LIKE '%_S_%' OR p.image_url LIKE '%_thumb.webp%') > 0
ORDER BY active_missing_main_image DESC, missing_main_image DESC, total_products DESC;

-- 6. Read-only audit: duplicate product SKU / codes (raw & normalized)
SELECT
  UPPER(regexp_replace(btrim(COALESCE(code, '')), '^#|\s+', '', 'g')) AS normalized_code,
  COUNT(*) AS product_count,
  array_agg(id ORDER BY created_at ASC NULLS LAST, id ASC) AS product_ids,
  array_agg(code ORDER BY created_at ASC NULLS LAST, id ASC) AS raw_codes,
  array_agg(name ORDER BY created_at ASC NULLS LAST, id ASC) AS product_names,
  array_agg(COALESCE(is_active, true) ORDER BY created_at ASC NULLS LAST, id ASC) AS active_flags
FROM public.products
WHERE COALESCE(btrim(code), '') <> ''
GROUP BY 1
HAVING COUNT(*) > 1
ORDER BY product_count DESC, normalized_code ASC;

-- 7. Read-only audit: duplicate categories & subcategories by normalized name/parent
--    (e.g., "Electronics devices" with empty duplicate rows)
WITH cat_counts AS (
  SELECT category_id, COUNT(*) AS product_count
  FROM public.products
  WHERE category_id IS NOT NULL
  GROUP BY category_id
),
cat_enriched AS (
  SELECT
    c.id,
    c.name,
    c.slug,
    c.is_active,
    c.sort_order,
    c.created_at,
    lower(regexp_replace(btrim(COALESCE(c.name, '')), '\s+', ' ', 'g')) AS norm_name,
    CASE
      WHEN c.slug LIKE '%---%' THEN split_part(c.slug, '---', 1)
      WHEN c.slug LIKE '%--%' THEN split_part(c.slug, '--', 1)
      ELSE ''
    END AS parent_slug_prefix,
    COALESCE(cc.product_count, 0) AS product_count
  FROM public.categories c
  LEFT JOIN cat_counts cc ON cc.category_id = c.id
)
SELECT
  norm_name,
  parent_slug_prefix,
  COUNT(*) AS duplicate_records,
  COUNT(*) FILTER (WHERE product_count = 0) AS empty_records,
  SUM(product_count) AS total_linked_products,
  array_agg(id ORDER BY product_count DESC, is_active DESC, sort_order ASC, created_at ASC) AS category_ids,
  array_agg(slug ORDER BY product_count DESC, is_active DESC, sort_order ASC, created_at ASC) AS category_slugs,
  array_agg(product_count ORDER BY product_count DESC, is_active DESC, sort_order ASC, created_at ASC) AS per_id_product_counts
FROM cat_enriched
WHERE norm_name <> ''
GROUP BY norm_name, parent_slug_prefix
HAVING COUNT(*) > 1
ORDER BY duplicate_records DESC, norm_name ASC;

-- 8. Read-only audit: mutually-exclusive order counts vs conflicting order_status/delivery_status
WITH classified AS (
  SELECT
    id,
    order_number,
    order_status,
    delivery_status,
    CASE
      WHEN lower(COALESCE(order_status, '') || ' ' || COALESCE(delivery_status, '')) LIKE '%return%' THEN 'returned'
      WHEN lower(COALESCE(order_status, '') || ' ' || COALESCE(delivery_status, '')) LIKE '%cancel%' THEN 'cancelled'
      WHEN lower(COALESCE(order_status, '')) LIKE '%deliver%'
        OR lower(COALESCE(order_status, '')) LIKE '%complete%'
        OR lower(COALESCE(delivery_status, '')) LIKE '%deliver%'
        OR lower(COALESCE(delivery_status, '')) LIKE '%complete%' THEN 'delivered'
      WHEN lower(COALESCE(order_status, '')) LIKE '%ship%'
        OR lower(COALESCE(order_status, '')) LIKE '%transit%' THEN 'shipped'
      WHEN lower(COALESCE(order_status, '')) LIKE '%process%'
        OR lower(COALESCE(order_status, '')) LIKE '%confirm%' THEN 'processing'
      ELSE 'pending'
    END AS canonical_bucket
  FROM public.orders
)
SELECT
  canonical_bucket,
  COUNT(*) AS order_count,
  COUNT(*) FILTER (
    WHERE NULLIF(btrim(COALESCE(order_status, '')), '') IS NOT NULL
      AND NULLIF(btrim(COALESCE(delivery_status, '')), '') IS NOT NULL
      AND lower(btrim(order_status)) <> lower(btrim(delivery_status))
  ) AS status_mismatch_rows
FROM classified
GROUP BY ROLLUP (canonical_bucket)
ORDER BY canonical_bucket NULLS FIRST;

