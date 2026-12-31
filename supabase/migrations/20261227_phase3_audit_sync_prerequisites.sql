-- =============================================================================
-- BexoBD Phase 3 Read-Only Audit: Sync Prerequisites & Egress Measurement
-- Safe to run on production (SELECT only, zero writes, zero locks).
-- =============================================================================

-- 1. Product count, NULL updated_at count, active count, average JSON payload size
SELECT
  COUNT(*) AS total_products,
  COUNT(*) FILTER (WHERE is_active IS DISTINCT FROM false) AS active_products,
  COUNT(*) FILTER (WHERE updated_at IS NULL) AS null_updated_at_products,
  ROUND(AVG(octet_length(row_to_json(p)::text))::numeric, 0) AS avg_full_row_bytes
FROM public.products p;

-- 2. Average storefront-column row size (excludes cost_price, matches Worker sync select)
SELECT
  ROUND(AVG(octet_length(jsonb_build_object(
    'id', id,
    'name', name,
    'slug', slug,
    'code', code,
    'category_id', category_id,
    'image_url', image_url,
    'reseller_price', reseller_price,
    'regular_price', regular_price,
    'stock_status', stock_status,
    'is_new', is_new,
    'is_boosting', is_boosting,
    'is_top_selling', is_top_selling,
    'is_verified', is_verified,
    'unit', unit,
    'rating', rating,
    'sort_order', sort_order,
    'stock_quantity', stock_quantity,
    'sizes', sizes,
    'colors', colors,
    'is_active', is_active,
    'gallery', gallery,
    'description', description,
    'created_at', created_at,
    'updated_at', updated_at
  )::text))::numeric, 0) AS avg_storefront_row_bytes,
  COUNT(*) AS sample_count
FROM public.products;

-- 3. Check existing indexes on public.products
SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public' AND tablename = 'products'
ORDER BY indexname;

-- 4. Check existing categories / subcategories counts
SELECT 'categories' AS table_name, COUNT(*) AS row_count FROM public.categories
UNION ALL
SELECT 'products' AS table_name, COUNT(*) AS row_count FROM public.products;

-- 5. Confirm Phase 3 tombstone table & RPC presence (after applying migration)
SELECT
  to_regclass('public.catalog_delete_tombstones') AS tombstones_table,
  to_regprocedure('public.delete_products_with_tombstone(uuid[],text)') AS delete_products_rpc,
  to_regprocedure('public.delete_category_with_tombstone(text,text,text)') AS delete_category_rpc;
