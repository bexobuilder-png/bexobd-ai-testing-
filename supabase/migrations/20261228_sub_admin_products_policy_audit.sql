-- =============================================================================
-- Read-Only Policy & Grant Audit for Sub-Admin Product Permissions (A-Z)
-- Safe to run anytime: SELECT queries only, zero mutations.
-- =============================================================================

-- 1. Helper functions exist and anon cannot execute them
SELECT
  p.fn_signature,
  to_regprocedure(p.fn_signature) IS NOT NULL AS exists_in_db,
  CASE WHEN to_regprocedure(p.fn_signature) IS NOT NULL
    THEN has_function_privilege('anon', p.fn_signature, 'EXECUTE')
    ELSE NULL
  END AS anon_can_execute,
  CASE WHEN to_regprocedure(p.fn_signature) IS NOT NULL
    THEN has_function_privilege('authenticated', p.fn_signature, 'EXECUTE')
    ELSE NULL
  END AS auth_can_execute
FROM (VALUES
  ('public.is_admin()'),
  ('public.is_active_sub_admin()'),
  ('public.has_sub_admin_permission(text)'),
  ('public.get_admin_product_detail_secure(uuid)'),
  ('public.get_reseller_prices_secure(uuid[])'),
  ('public.allocate_product_sku_batch(integer, text)'),
  ('public.allocate_product_sort_order_batch(integer, text, integer)'),
  ('public.bulk_import_products_atomic(jsonb, text)'),
  ('public.delete_products_with_tombstone(uuid[], text)'),
  ('public.delete_category_with_tombstone(text, text, text)')
) AS p(fn_signature);

-- 2. RLS enabled on all product & related tables
SELECT
  t.table_name,
  to_regclass('public.' || t.table_name) IS NOT NULL AS exists_in_db,
  c.relrowsecurity AS rls_enabled
FROM (VALUES
  ('products'),
  ('categories'),
  ('subcategories'),
  ('product_import_jobs'),
  ('product_import_job_rows'),
  ('product_visual_hashes'),
  ('cache_versions'),
  ('sync_logs'),
  ('product_counters'),
  ('catalog_delete_tombstones'),
  ('sub_admin_permissions'),
  ('admin_activity_logs')
) AS t(table_name)
LEFT JOIN pg_class c ON c.oid = to_regclass('public.' || t.table_name)
ORDER BY t.table_name;

-- 3. Active RLS policies for products, related tables, and storage.objects ('products')
SELECT
  schemaname,
  tablename,
  policyname,
  permissive,
  roles,
  cmd,
  qual,
  with_check
FROM pg_policies
WHERE (schemaname = 'public' AND tablename IN (
    'products',
    'categories',
    'subcategories',
    'product_import_jobs',
    'product_import_job_rows',
    'product_visual_hashes',
    'cache_versions',
    'sync_logs',
    'product_counters',
    'catalog_delete_tombstones',
    'sub_admin_permissions'
  ))
  OR (schemaname = 'storage' AND tablename = 'objects' AND (
    policyname ILIKE '%product%' OR COALESCE(qual, '') ILIKE '%products%' OR COALESCE(with_check, '') ILIKE '%products%'
  ))
ORDER BY schemaname, tablename, cmd, policyname;

-- 4. Verify public.products column privileges:
--    Expected: cost_price & reseller_price have NO SELECT for anon/authenticated,
--    while authenticated HAS INSERT and UPDATE privileges (plus DELETE table grant).
SELECT
  grantee,
  column_name,
  privilege_type
FROM information_schema.column_privileges
WHERE table_schema = 'public'
  AND table_name = 'products'
  AND grantee IN ('anon', 'authenticated')
  AND column_name IN ('id', 'name', 'code', 'regular_price', 'reseller_price', 'cost_price', 'image_url', 'sort_order', 'is_active')
ORDER BY column_name, grantee, privilege_type;

-- 5. Verify table-level privileges on products, product_counters, catalog_delete_tombstones
SELECT
  table_name,
  grantee,
  privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND table_name IN ('products', 'categories', 'product_counters', 'catalog_delete_tombstones')
  AND grantee IN ('PUBLIC', 'anon', 'authenticated')
ORDER BY table_name, grantee, privilege_type;

-- 6. Verify existing sub_admin_permissions rows & defaults
SELECT
  column_name,
  column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'sub_admin_permissions'
ORDER BY ordinal_position;

SELECT
  sap.user_id,
  p.email,
  p.role,
  COALESCE(p.account_status, 'active') AS account_status,
  sap.permissions,
  sap.updated_at
FROM public.sub_admin_permissions sap
LEFT JOIN public.profiles p ON p.id = sap.user_id
ORDER BY sap.updated_at DESC;
