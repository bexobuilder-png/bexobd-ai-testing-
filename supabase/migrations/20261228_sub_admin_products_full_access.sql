-- =============================================================================
-- BexoBD Sub-Admin Full Product Permissions Migration (A-Z, Products Only)
-- Fixes: 'new row violates row-level security policy for table "products"'
-- Matching rollback: 20261228_sub_admin_products_full_access.rollback.sql
-- Policy audit:      20261228_sub_admin_products_policy_audit.sql
--
-- Scope:
--   - Grants active sub-admins full A-Z access to PRODUCTS ONLY:
--     add, edit, single/bulk delete, bulk import/resume, categories/subcategories,
--     status, sort_order, exact image URLs, reseller_price/cost_price writes,
--     product image uploads, product/category cache_versions, product sync_logs.
--   - Keeps orders, users, support, wallet, settings, site-assets, video_settings,
--     admin_email_history, and other main-admin-only areas strictly unchanged.
--   - Preserves Phase 1 SELECT column lockdown on cost_price & reseller_price.
--   - Keeps product_counters & catalog_delete_tombstones revoked from PUBLIC/anon/authenticated.
--   - Defaults manage_products, bulk_import_products, bulk_delete_products = true
--     for sub-admins and updates existing sub_admin_permissions rows.
--
-- Rules honoured:
--   - NO triggers, NO cron jobs, NO auto/manual sync changes.
--   - NO UNIQUE constraint on public.products.code (existing duplicate codes untouched).
--   - NO image URL rewriting (saved verbatim).
--   - Idempotent DDL (safe to re-run).
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Ensure active sub-admin helper exists (same contract as Phase 4)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_active_sub_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL THEN FALSE
    ELSE EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND lower(btrim(COALESCE(p.role, ''))) IN ('sub_admin', 'subadmin', 'sub-admin')
        AND lower(btrim(COALESCE(p.account_status, 'active'))) NOT IN ('suspended', 'banned')
    )
  END;
$$;

ALTER FUNCTION public.is_active_sub_admin() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_active_sub_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_active_sub_admin() TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Update sub_admin_permissions defaults & existing rows
--    Supports Phase 4 JSONB schema (`permissions` column) and defensively
--    handles legacy flat boolean columns if present.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_has_jsonb BOOLEAN;
  v_default_json JSONB := '{
    "manage_products": true,
    "bulk_import_products": true,
    "bulk_delete_products": true,
    "manage_category_groups": true,
    "view_orders": true,
    "view_users": true,
    "manage_support": true,
    "manage_ai_support": true
  }'::jsonb;
BEGIN
  IF to_regclass('public.sub_admin_permissions') IS NULL THEN
    CREATE TABLE public.sub_admin_permissions (
      user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
      permissions JSONB NOT NULL DEFAULT '{
        "manage_products": true,
        "bulk_import_products": true,
        "bulk_delete_products": true,
        "manage_category_groups": true,
        "view_orders": true,
        "view_users": true,
        "manage_support": true,
        "manage_ai_support": true
      }'::jsonb,
      updated_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
    );
  END IF;

  ALTER TABLE public.sub_admin_permissions ENABLE ROW LEVEL SECURITY;

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'sub_admin_permissions'
      AND column_name = 'permissions'
  ) INTO v_has_jsonb;

  IF v_has_jsonb THEN
    ALTER TABLE public.sub_admin_permissions
      ALTER COLUMN permissions SET DEFAULT '{
        "manage_products": true,
        "bulk_import_products": true,
        "bulk_delete_products": true,
        "manage_category_groups": true,
        "view_orders": true,
        "view_users": true,
        "manage_support": true,
        "manage_ai_support": true
      }'::jsonb;

    -- Enable all 3 product permissions on existing sub_admin_permissions rows
    -- while preserving every other non-product permission flag as-is.
    UPDATE public.sub_admin_permissions
    SET permissions = COALESCE(permissions, v_default_json) || jsonb_build_object(
          'manage_products', true,
          'bulk_import_products', true,
          'bulk_delete_products', true
        ),
        updated_at = timezone('utc', now())
    WHERE COALESCE((permissions->>'manage_products')::boolean, false) IS DISTINCT FROM true
       OR COALESCE((permissions->>'bulk_import_products')::boolean, false) IS DISTINCT FROM true
       OR COALESCE((permissions->>'bulk_delete_products')::boolean, false) IS DISTINCT FROM true;

    -- Ensure every existing active sub-admin has a row (no-op if already present).
    INSERT INTO public.sub_admin_permissions (user_id, permissions, updated_at)
    SELECT p.id, v_default_json, timezone('utc', now())
    FROM public.profiles p
    WHERE lower(btrim(COALESCE(p.role, ''))) IN ('sub_admin', 'subadmin', 'sub-admin')
      AND lower(btrim(COALESCE(p.account_status, 'active'))) NOT IN ('suspended', 'banned')
    ON CONFLICT (user_id) DO NOTHING;
  ELSE
    -- Defensive fallback for legacy flat-column schema
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sub_admin_permissions' AND column_name = 'manage_products') THEN
      ALTER TABLE public.sub_admin_permissions ALTER COLUMN manage_products SET DEFAULT true;
      UPDATE public.sub_admin_permissions SET manage_products = true WHERE manage_products IS DISTINCT FROM true;
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sub_admin_permissions' AND column_name = 'bulk_import_products') THEN
      ALTER TABLE public.sub_admin_permissions ALTER COLUMN bulk_import_products SET DEFAULT true;
      UPDATE public.sub_admin_permissions SET bulk_import_products = true WHERE bulk_import_products IS DISTINCT FROM true;
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sub_admin_permissions' AND column_name = 'bulk_delete_products') THEN
      ALTER TABLE public.sub_admin_permissions ALTER COLUMN bulk_delete_products SET DEFAULT true;
      UPDATE public.sub_admin_permissions SET bulk_delete_products = true WHERE bulk_delete_products IS DISTINCT FROM true;
    END IF;
  END IF;
END $$;

REVOKE ALL ON TABLE public.sub_admin_permissions FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.sub_admin_permissions TO authenticated;
GRANT ALL ON TABLE public.sub_admin_permissions TO service_role;

-- -----------------------------------------------------------------------------
-- 3. Permission helper for RLS & SECURITY DEFINER RPCs
--    Returns true for admins, false for unauthenticated/non-staff/suspended,
--    reads sub_admin_permissions JSONB (or legacy flat column defensively).
--    Only the 8 allowlisted permission keys default to true when no row exists.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_sub_admin_permission(p_permission_key TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_key TEXT := lower(btrim(COALESCE(p_permission_key, '')));
  v_perms JSONB;
  v_has_jsonb BOOLEAN;
  v_flat_val BOOLEAN;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN FALSE;
  END IF;

  IF public.is_admin() THEN
    RETURN TRUE;
  END IF;

  IF NOT public.is_active_sub_admin() THEN
    RETURN FALSE;
  END IF;

  IF v_key NOT IN (
    'manage_products',
    'bulk_import_products',
    'bulk_delete_products',
    'manage_category_groups',
    'view_orders',
    'view_users',
    'manage_support',
    'manage_ai_support'
  ) THEN
    RETURN FALSE;
  END IF;

  IF to_regclass('public.sub_admin_permissions') IS NULL THEN
    RETURN TRUE;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'sub_admin_permissions'
      AND column_name = 'permissions'
  ) INTO v_has_jsonb;

  IF v_has_jsonb THEN
    SELECT s.permissions
    INTO v_perms
    FROM public.sub_admin_permissions s
    WHERE s.user_id = auth.uid()
    LIMIT 1;

    IF NOT FOUND OR v_perms IS NULL THEN
      RETURN TRUE;
    END IF;

    IF jsonb_typeof(v_perms -> v_key) = 'boolean' THEN
      RETURN (v_perms ->> v_key)::BOOLEAN;
    END IF;

    RETURN TRUE;
  END IF;

  -- Legacy flat-column fallback (safe: v_key is strictly allowlisted above)
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'sub_admin_permissions'
      AND column_name = v_key
  ) THEN
    EXECUTE format('SELECT %I FROM public.sub_admin_permissions WHERE user_id = $1 LIMIT 1', v_key)
    INTO v_flat_val
    USING auth.uid();

    IF v_flat_val IS NULL THEN
      RETURN TRUE;
    END IF;
    RETURN v_flat_val;
  END IF;

  RETURN TRUE;
END;
$$;

ALTER FUNCTION public.has_sub_admin_permission(TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.has_sub_admin_permission(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_sub_admin_permission(TEXT) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4. public.products RLS policies & column-safe grants
--    Fixes: 'new row violates row-level security policy for table "products"'
--    Preserves Phase 1 SELECT lockdown on cost_price & reseller_price.
-- -----------------------------------------------------------------------------
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  v_safe_cols TEXT;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position)
  INTO v_safe_cols
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'products'
    AND column_name NOT IN ('cost_price', 'reseller_price');

  IF v_safe_cols IS NULL OR v_safe_cols = '' THEN
    RAISE EXCEPTION 'Could not resolve safe SELECT columns for public.products';
  END IF;

  REVOKE SELECT ON public.products FROM PUBLIC, anon, authenticated;
  EXECUTE format('GRANT SELECT (%s) ON public.products TO anon, authenticated', v_safe_cols);
END $$;

-- Full write privileges on all columns (incl. reseller_price & cost_price), gated by RLS below.
GRANT INSERT, UPDATE, DELETE ON public.products TO authenticated;
GRANT ALL ON public.products TO service_role;

DROP POLICY IF EXISTS "Admins can view all products" ON public.products;
CREATE POLICY "Admins can view all products"
  ON public.products
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR public.has_sub_admin_permission('manage_products')
  );

DROP POLICY IF EXISTS "Admins can insert products" ON public.products;
CREATE POLICY "Admins can insert products"
  ON public.products
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_admin()
    OR public.has_sub_admin_permission('manage_products')
  );

DROP POLICY IF EXISTS "Admins can update products" ON public.products;
CREATE POLICY "Admins can update products"
  ON public.products
  FOR UPDATE
  TO authenticated
  USING (
    public.is_admin()
    OR public.has_sub_admin_permission('manage_products')
  )
  WITH CHECK (
    public.is_admin()
    OR public.has_sub_admin_permission('manage_products')
  );

DROP POLICY IF EXISTS "Admins can delete products" ON public.products;
CREATE POLICY "Admins can delete products"
  ON public.products
  FOR DELETE
  TO authenticated
  USING (
    public.is_admin()
    OR public.has_sub_admin_permission('manage_products')
    OR public.has_sub_admin_permission('bulk_delete_products')
  );

-- -----------------------------------------------------------------------------
-- 5. Categories & Subcategories RLS policies + grants
-- -----------------------------------------------------------------------------
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.categories TO authenticated;
GRANT ALL ON public.categories TO service_role;

DROP POLICY IF EXISTS "Admins can insert categories" ON public.categories;
CREATE POLICY "Admins can insert categories"
  ON public.categories
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_admin()
    OR public.has_sub_admin_permission('manage_products')
    OR public.has_sub_admin_permission('manage_category_groups')
  );

DROP POLICY IF EXISTS "Admins can update categories" ON public.categories;
CREATE POLICY "Admins can update categories"
  ON public.categories
  FOR UPDATE
  TO authenticated
  USING (
    public.is_admin()
    OR public.has_sub_admin_permission('manage_products')
    OR public.has_sub_admin_permission('manage_category_groups')
  )
  WITH CHECK (
    public.is_admin()
    OR public.has_sub_admin_permission('manage_products')
    OR public.has_sub_admin_permission('manage_category_groups')
  );

DROP POLICY IF EXISTS "Admins can delete categories" ON public.categories;
CREATE POLICY "Admins can delete categories"
  ON public.categories
  FOR DELETE
  TO authenticated
  USING (
    public.is_admin()
    OR public.has_sub_admin_permission('manage_products')
    OR public.has_sub_admin_permission('manage_category_groups')
  );

DO $$
BEGIN
  IF to_regclass('public.subcategories') IS NOT NULL THEN
    ALTER TABLE public.subcategories ENABLE ROW LEVEL SECURITY;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.subcategories TO authenticated;
    GRANT ALL ON public.subcategories TO service_role;

    DROP POLICY IF EXISTS "Admins can insert subcategories" ON public.subcategories;
    CREATE POLICY "Admins can insert subcategories"
      ON public.subcategories
      FOR INSERT
      TO authenticated
      WITH CHECK (
        public.is_admin()
        OR public.has_sub_admin_permission('manage_products')
        OR public.has_sub_admin_permission('manage_category_groups')
      );

    DROP POLICY IF EXISTS "Admins can update subcategories" ON public.subcategories;
    CREATE POLICY "Admins can update subcategories"
      ON public.subcategories
      FOR UPDATE
      TO authenticated
      USING (
        public.is_admin()
        OR public.has_sub_admin_permission('manage_products')
        OR public.has_sub_admin_permission('manage_category_groups')
      )
      WITH CHECK (
        public.is_admin()
        OR public.has_sub_admin_permission('manage_products')
        OR public.has_sub_admin_permission('manage_category_groups')
      );

    DROP POLICY IF EXISTS "Admins can delete subcategories" ON public.subcategories;
    CREATE POLICY "Admins can delete subcategories"
      ON public.subcategories
      FOR DELETE
      TO authenticated
      USING (
        public.is_admin()
        OR public.has_sub_admin_permission('manage_products')
        OR public.has_sub_admin_permission('manage_category_groups')
      );
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 6. Product Import Jobs & Job Rows RLS policies
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.product_import_jobs') IS NOT NULL THEN
    ALTER TABLE public.product_import_jobs ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS "product_import_jobs_admin_all" ON public.product_import_jobs;
    CREATE POLICY "product_import_jobs_admin_all"
      ON public.product_import_jobs
      FOR ALL
      TO authenticated
      USING (
        public.is_admin()
        OR public.has_sub_admin_permission('bulk_import_products')
      )
      WITH CHECK (
        public.is_admin()
        OR public.has_sub_admin_permission('bulk_import_products')
      );
  END IF;

  IF to_regclass('public.product_import_job_rows') IS NOT NULL THEN
    ALTER TABLE public.product_import_job_rows ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS "product_import_job_rows_admin_all" ON public.product_import_job_rows;
    CREATE POLICY "product_import_job_rows_admin_all"
      ON public.product_import_job_rows
      FOR ALL
      TO authenticated
      USING (
        public.is_admin()
        OR public.has_sub_admin_permission('bulk_import_products')
      )
      WITH CHECK (
        public.is_admin()
        OR public.has_sub_admin_permission('bulk_import_products')
      );
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 7. Guarded product-support tables: visual hashes, cache_versions, sync_logs
--    - cache_versions: sub-admin scoped strictly to ('products', 'categories')
--    - sync_logs: sub-admin INSERT ONLY for ('products', 'categories', 'subcategories')
--    - product_counters & catalog_delete_tombstones remain locked down (RPC-only)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.product_visual_hashes') IS NOT NULL THEN
    ALTER TABLE public.product_visual_hashes ENABLE ROW LEVEL SECURITY;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_visual_hashes TO authenticated;
    GRANT ALL ON public.product_visual_hashes TO service_role;

    DROP POLICY IF EXISTS "Admins can manage visual hashes" ON public.product_visual_hashes;
    CREATE POLICY "Admins can manage visual hashes"
      ON public.product_visual_hashes
      FOR ALL
      TO authenticated
      USING (
        public.is_admin()
        OR public.has_sub_admin_permission('manage_products')
      )
      WITH CHECK (
        public.is_admin()
        OR public.has_sub_admin_permission('manage_products')
      );
  END IF;

  IF to_regclass('public.cache_versions') IS NOT NULL THEN
    ALTER TABLE public.cache_versions ENABLE ROW LEVEL SECURITY;
    GRANT SELECT, INSERT, UPDATE ON public.cache_versions TO authenticated;
    GRANT ALL ON public.cache_versions TO service_role;

    DROP POLICY IF EXISTS "Sub-admins can manage product cache versions" ON public.cache_versions;
    CREATE POLICY "Sub-admins can manage product cache versions"
      ON public.cache_versions
      FOR ALL
      TO authenticated
      USING (
        key IN ('products', 'categories')
        AND (
          public.has_sub_admin_permission('manage_products')
          OR public.has_sub_admin_permission('manage_category_groups')
        )
      )
      WITH CHECK (
        key IN ('products', 'categories')
        AND (
          public.has_sub_admin_permission('manage_products')
          OR public.has_sub_admin_permission('manage_category_groups')
        )
      );
  END IF;

  IF to_regclass('public.sync_logs') IS NOT NULL THEN
    ALTER TABLE public.sync_logs ENABLE ROW LEVEL SECURITY;
    GRANT INSERT ON public.sync_logs TO authenticated;
    GRANT ALL ON public.sync_logs TO service_role;

    -- SELECT and DELETE stay strictly main-admin-only.
    DROP POLICY IF EXISTS "Sub-admins can insert product sync logs" ON public.sync_logs;
    CREATE POLICY "Sub-admins can insert product sync logs"
      ON public.sync_logs
      FOR INSERT
      TO authenticated
      WITH CHECK (
        entity_type IN ('products', 'categories', 'subcategories')
        AND (
          public.has_sub_admin_permission('manage_products')
          OR public.has_sub_admin_permission('bulk_import_products')
          OR public.has_sub_admin_permission('bulk_delete_products')
          OR public.has_sub_admin_permission('manage_category_groups')
        )
      );
  END IF;

  IF to_regclass('public.product_counters') IS NOT NULL THEN
    ALTER TABLE public.product_counters ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON TABLE public.product_counters FROM PUBLIC, anon, authenticated;
  END IF;

  IF to_regclass('public.catalog_delete_tombstones') IS NOT NULL THEN
    ALTER TABLE public.catalog_delete_tombstones ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON TABLE public.catalog_delete_tombstones FROM PUBLIC, anon, authenticated;
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 8. Storage bucket 'products' policies (product images only; site-assets unchanged)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('storage.objects') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Admins can upload product images" ON storage.objects;
    CREATE POLICY "Admins can upload product images"
      ON storage.objects
      FOR INSERT
      TO authenticated
      WITH CHECK (
        bucket_id = 'products'
        AND (
          public.is_admin()
          OR public.has_sub_admin_permission('manage_products')
        )
      );

    DROP POLICY IF EXISTS "Admins can update product images" ON storage.objects;
    CREATE POLICY "Admins can update product images"
      ON storage.objects
      FOR UPDATE
      TO authenticated
      USING (
        bucket_id = 'products'
        AND (
          public.is_admin()
          OR public.has_sub_admin_permission('manage_products')
        )
      )
      WITH CHECK (
        bucket_id = 'products'
        AND (
          public.is_admin()
          OR public.has_sub_admin_permission('manage_products')
        )
      );

    DROP POLICY IF EXISTS "Admins can delete product images" ON storage.objects;
    CREATE POLICY "Admins can delete product images"
      ON storage.objects
      FOR DELETE
      TO authenticated
      USING (
        bucket_id = 'products'
        AND (
          public.is_admin()
          OR public.has_sub_admin_permission('manage_products')
        )
      );
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 9. SECURITY DEFINER RPCs (exact signatures & bodies preserved; auth widened
--    only for active sub-admins with matching product permissions)
-- -----------------------------------------------------------------------------

-- 9a. get_reseller_prices_secure(UUID[])
CREATE OR REPLACE FUNCTION public.get_reseller_prices_secure(
  p_product_ids UUID[]
)
RETURNS TABLE (
  id UUID,
  reseller_price NUMERIC(10,2)
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN;
  END IF;

  IF NOT public.is_active_account() THEN
    RETURN;
  END IF;

  IF p_product_ids IS NULL OR array_length(p_product_ids, 1) IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT p.id, p.reseller_price
  FROM public.products p
  WHERE p.id = ANY(p_product_ids[1:500])
    AND (
      COALESCE(p.is_active, FALSE) = TRUE
      OR public.is_admin()
      OR public.has_sub_admin_permission('manage_products')
    );
END;
$$;

ALTER FUNCTION public.get_reseller_prices_secure(UUID[]) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_reseller_prices_secure(UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_reseller_prices_secure(UUID[]) TO authenticated, service_role;

-- 9b. get_admin_product_detail_secure(UUID)
CREATE OR REPLACE FUNCTION public.get_admin_product_detail_secure(
  p_product_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_row JSONB;
BEGIN
  IF auth.role() <> 'service_role'
     AND NOT public.is_admin()
     AND NOT public.has_sub_admin_permission('manage_products') THEN
    RAISE EXCEPTION 'Admin or sub-admin product permission required.';
  END IF;

  SELECT to_jsonb(p) INTO v_row
  FROM public.products p
  WHERE p.id = p_product_id;

  RETURN v_row;
END;
$$;

ALTER FUNCTION public.get_admin_product_detail_secure(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_admin_product_detail_secure(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_product_detail_secure(UUID) TO authenticated, service_role;

-- 9c. allocate_product_sku_batch(INTEGER, TEXT)
CREATE OR REPLACE FUNCTION public.allocate_product_sku_batch(
  p_count INTEGER DEFAULT 1,
  p_preferred_start TEXT DEFAULT NULL
)
RETURNS TEXT[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_count INTEGER := GREATEST(1, LEAST(COALESCE(p_count, 1), 1000));
  v_clean_start TEXT;
  v_prefix TEXT := 'PRD-';
  v_pad_width INTEGER := 4;
  v_start_num BIGINT := 1001;
  v_stored_last BIGINT := 0;
  v_db_max BIGINT := 0;
  v_candidate_num BIGINT;
  v_candidate TEXT;
  v_counter_key TEXT;
  v_result TEXT[] := ARRAY[]::TEXT[];
  v_match TEXT[];
  v_used_keys TEXT[];
  v_is_first_explicit BOOLEAN := FALSE;
  i INTEGER;
BEGIN
  IF auth.role() <> 'service_role'
     AND NOT public.is_admin()
     AND NOT public.has_sub_admin_permission('manage_products')
     AND NOT public.has_sub_admin_permission('bulk_import_products') THEN
    RAISE EXCEPTION 'Admin or sub-admin product permission required.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('bexobd_product_sku_alloc'));

  v_clean_start := regexp_replace(
    btrim(translate(COALESCE(p_preferred_start, ''), '০১২৩৪৫৬৭৮৯', '0123456789')),
    '^#',
    ''
  );

  IF v_clean_start <> '' THEN
    v_match := regexp_match(v_clean_start, '^(.*?)(\d+)$');
    IF v_match IS NOT NULL THEN
      v_prefix := upper(COALESCE(v_match[1], ''));
      v_start_num := v_match[2]::BIGINT;
      v_pad_width := GREATEST(length(v_match[2]), 1);
      v_is_first_explicit := TRUE;
    ELSE
      v_prefix := upper(v_clean_start) || '-';
      v_start_num := 1;
      v_pad_width := 1;
    END IF;
  ELSE
    SELECT
      upper(COALESCE(m[1], '')),
      MAX(m[2]::BIGINT),
      MAX(length(m[2]))
    INTO v_prefix, v_db_max, v_pad_width
    FROM (
      SELECT regexp_match(
        regexp_replace(
          btrim(translate(COALESCE(code, ''), '০১২৩৪৫৬৭৮৯', '0123456789')),
          '^#',
          ''
        ),
        '^(.*?)(\d+)$'
      ) AS m
      FROM public.products
      WHERE code IS NOT NULL AND btrim(code) <> ''
    ) s
    WHERE m IS NOT NULL
      AND length(m[2]) <= 15
    GROUP BY upper(COALESCE(m[1], ''))
    ORDER BY COUNT(*) DESC, MAX(m[2]::BIGINT) DESC
    LIMIT 1;

    IF v_prefix IS NULL THEN
      v_prefix := 'PRD-';
      v_db_max := 1000;
      v_pad_width := 4;
    END IF;
    v_start_num := COALESCE(v_db_max, 0) + 1;
  END IF;

  v_counter_key := 'sku_serial:' || v_prefix;

  SELECT last_value, GREATEST(v_pad_width, pad_width)
  INTO v_stored_last, v_pad_width
  FROM public.product_counters
  WHERE counter_key = v_counter_key
  FOR UPDATE;

  IF NOT FOUND THEN
    v_stored_last := 0;
  END IF;

  IF NOT v_is_first_explicit THEN
    v_candidate_num := GREATEST(v_start_num, v_stored_last + 1);
  ELSE
    v_candidate_num := v_start_num;
  END IF;

  SELECT COALESCE(array_agg(DISTINCT public.normalize_product_code_key(code)), ARRAY[]::TEXT[])
  INTO v_used_keys
  FROM public.products
  WHERE code IS NOT NULL AND btrim(code) <> '';

  FOR i IN 1..v_count LOOP
    LOOP
      v_candidate := v_prefix || lpad(v_candidate_num::TEXT, GREATEST(v_pad_width, length(v_candidate_num::TEXT)), '0');
      IF NOT (public.normalize_product_code_key(v_candidate) = ANY(v_used_keys)) THEN
        EXIT;
      END IF;
      v_candidate_num := v_candidate_num + 1;
    END LOOP;

    v_result := array_append(v_result, v_candidate);
    v_used_keys := array_append(v_used_keys, public.normalize_product_code_key(v_candidate));
    v_candidate_num := v_candidate_num + 1;
  END LOOP;

  INSERT INTO public.product_counters (counter_key, prefix, pad_width, last_value, updated_at)
  VALUES (
    v_counter_key,
    v_prefix,
    v_pad_width,
    GREATEST(v_stored_last, v_candidate_num - 1),
    timezone('utc', now())
  )
  ON CONFLICT (counter_key) DO UPDATE SET
    pad_width = GREATEST(public.product_counters.pad_width, EXCLUDED.pad_width),
    last_value = GREATEST(public.product_counters.last_value, EXCLUDED.last_value),
    updated_at = timezone('utc', now());

  RETURN v_result;
END;
$$;

ALTER FUNCTION public.allocate_product_sku_batch(INTEGER, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.allocate_product_sku_batch(INTEGER, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.allocate_product_sku_batch(INTEGER, TEXT) TO authenticated, service_role;

-- 9d. allocate_product_sort_order_batch(INTEGER, TEXT, INTEGER)
CREATE OR REPLACE FUNCTION public.allocate_product_sort_order_batch(
  p_count INTEGER DEFAULT 1,
  p_direction TEXT DEFAULT 'top',
  p_step INTEGER DEFAULT 10
)
RETURNS INTEGER[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_count INTEGER := GREATEST(1, LEAST(COALESCE(p_count, 1), 1000));
  v_dir TEXT := lower(btrim(COALESCE(p_direction, 'top')));
  v_step INTEGER := GREATEST(1, LEAST(COALESCE(p_step, 10), 1000));
  v_stored_last BIGINT;
  v_db_edge BIGINT;
  v_start BIGINT;
  v_end BIGINT;
  v_result INTEGER[] := ARRAY[]::INTEGER[];
  i INTEGER;
BEGIN
  IF auth.role() <> 'service_role'
     AND NOT public.is_admin()
     AND NOT public.has_sub_admin_permission('manage_products')
     AND NOT public.has_sub_admin_permission('bulk_import_products') THEN
    RAISE EXCEPTION 'Admin or sub-admin product permission required.';
  END IF;

  IF v_dir NOT IN ('top', 'bottom') THEN
    RAISE EXCEPTION 'Invalid direction "%". Expected "top" or "bottom".', p_direction;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('bexobd_product_sort_order_alloc'));

  IF v_dir = 'top' THEN
    SELECT COALESCE(MAX(sort_order), 0) INTO v_db_edge FROM public.products;
    SELECT last_value INTO v_stored_last
    FROM public.product_counters
    WHERE counter_key = 'sort_order_top'
    FOR UPDATE;
    v_stored_last := COALESCE(v_stored_last, 0);

    v_start := GREATEST(0, v_db_edge, v_stored_last) + v_step;
    v_end := v_start + (v_count - 1);

    FOR i IN 0..(v_count - 1) LOOP
      v_result := array_append(v_result, (v_end - i)::INTEGER);
    END LOOP;

    INSERT INTO public.product_counters (counter_key, prefix, pad_width, last_value, updated_at)
    VALUES ('sort_order_top', '', 1, v_end, timezone('utc', now()))
    ON CONFLICT (counter_key) DO UPDATE SET
      last_value = GREATEST(public.product_counters.last_value, EXCLUDED.last_value),
      updated_at = timezone('utc', now());
  ELSE
    SELECT COALESCE(MIN(sort_order), 0) INTO v_db_edge FROM public.products;
    SELECT last_value INTO v_stored_last
    FROM public.product_counters
    WHERE counter_key = 'sort_order_bottom'
    FOR UPDATE;
    v_stored_last := COALESCE(v_stored_last, 0);

    v_start := LEAST(0, v_db_edge, v_stored_last) - v_step;
    v_end := v_start - (v_count - 1);

    FOR i IN 0..(v_count - 1) LOOP
      v_result := array_append(v_result, (v_start - i)::INTEGER);
    END LOOP;

    INSERT INTO public.product_counters (counter_key, prefix, pad_width, last_value, updated_at)
    VALUES ('sort_order_bottom', '', 1, v_end, timezone('utc', now()))
    ON CONFLICT (counter_key) DO UPDATE SET
      last_value = LEAST(public.product_counters.last_value, EXCLUDED.last_value),
      updated_at = timezone('utc', now());
  END IF;

  RETURN v_result;
END;
$$;

ALTER FUNCTION public.allocate_product_sort_order_batch(INTEGER, TEXT, INTEGER) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.allocate_product_sort_order_batch(INTEGER, TEXT, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.allocate_product_sort_order_batch(INTEGER, TEXT, INTEGER) TO authenticated, service_role;

-- 9e. bulk_import_products_atomic(JSONB, TEXT)
CREATE OR REPLACE FUNCTION public.bulk_import_products_atomic(
  p_rows JSONB,
  p_mode TEXT DEFAULT 'skip'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_mode TEXT := lower(btrim(COALESCE(p_mode, 'skip')));
  v_row JSONB;
  v_row_num INTEGER;
  v_idx INTEGER := 0;
  v_code TEXT;
  v_code_key TEXT;
  v_present TEXT[];
  v_seen_keys TEXT[] := ARRAY[]::TEXT[];
  v_existing_ids UUID[];
  v_existing_count INTEGER;
  v_target_id UUID;
  v_slug TEXT;
  v_base_slug TEXT;
  v_slug_attempt INTEGER;
  v_name TEXT;
  v_stock_qty INTEGER;
  v_sort_order INTEGER;
  v_sort_alloc INTEGER[];
  v_new_count INTEGER := 0;
  v_sort_cursor INTEGER := 1;
  v_direction TEXT := 'top';
  v_inserted_count INTEGER := 0;
  v_updated_count INTEGER := 0;
  v_skipped_count INTEGER := 0;
  v_error_count INTEGER := 0;
  v_results JSONB := '[]'::JSONB;
  v_products JSONB := '[]'::JSONB;
  v_saved_row RECORD;
  v_gallery TEXT[];
  v_sizes TEXT[];
  v_colors TEXT[];
  v_img TEXT;
  v_set_clauses TEXT[];
  v_cat_id UUID;
BEGIN
  IF auth.role() <> 'service_role'
     AND NOT public.is_admin()
     AND NOT public.has_sub_admin_permission('bulk_import_products') THEN
    RAISE EXCEPTION 'Bulk import permission required.';
  END IF;

  IF v_mode NOT IN ('skip', 'update') THEN
    RAISE EXCEPTION 'Invalid import mode "%". Expected "skip" or "update".', p_mode;
  END IF;

  IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'p_rows must be a JSON array.';
  END IF;

  IF jsonb_array_length(p_rows) > 500 THEN
    RAISE EXCEPTION 'Maximum 500 rows per atomic import batch (received %).', jsonb_array_length(p_rows);
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('bexobd_product_sku_alloc'));
  PERFORM pg_advisory_xact_lock(hashtext('bexobd_product_sort_order_alloc'));

  IF jsonb_array_length(p_rows) > 0 THEN
    IF lower(COALESCE(p_rows->0->>'display_placement', '')) = 'bottom' THEN
      v_direction := 'bottom';
    END IF;
  END IF;

  FOR v_row IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
    v_code_key := public.normalize_product_code_key(COALESCE(v_row->>'code', ''));
    IF v_code_key = '' THEN
      CONTINUE;
    END IF;
    SELECT COALESCE(array_agg(id), ARRAY[]::UUID[]) INTO v_existing_ids
    FROM public.products
    WHERE public.normalize_product_code_key(code) = v_code_key;

    v_present := ARRAY(SELECT jsonb_array_elements_text(COALESCE(v_row->'present_columns', '[]'::JSONB)));
    IF array_length(v_existing_ids, 1) IS NULL AND NOT ('sort_order' = ANY(v_present)) THEN
      v_new_count := v_new_count + 1;
    END IF;
  END LOOP;

  IF v_new_count > 0 THEN
    v_sort_alloc := public.allocate_product_sort_order_batch(v_new_count, v_direction, 10);
  END IF;

  FOR v_row IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
    v_idx := v_idx + 1;
    v_row_num := COALESCE((v_row->>'row_number')::INTEGER, v_idx);
    v_code := btrim(translate(COALESCE(v_row->>'code', ''), '০১২৩৪৫৬৭৮৯', '0123456789'));
    v_code_key := public.normalize_product_code_key(v_code);

    IF v_code_key = '' THEN
      v_error_count := v_error_count + 1;
      v_results := v_results || jsonb_build_object(
        'row_number', v_row_num,
        'code', v_code,
        'status', 'error',
        'message', 'Missing required SKU/code.'
      );
      CONTINUE;
    END IF;

    IF v_code_key = ANY(v_seen_keys) THEN
      v_error_count := v_error_count + 1;
      v_results := v_results || jsonb_build_object(
        'row_number', v_row_num,
        'code', v_code,
        'status', 'error',
        'message', format('Duplicate SKU "%s" inside import batch.', v_code)
      );
      CONTINUE;
    END IF;
    v_seen_keys := array_append(v_seen_keys, v_code_key);

    v_present := ARRAY(SELECT jsonb_array_elements_text(COALESCE(v_row->'present_columns', '[]'::JSONB)));

    SELECT COALESCE(array_agg(id ORDER BY created_at ASC, id ASC), ARRAY[]::UUID[])
    INTO v_existing_ids
    FROM public.products
    WHERE public.normalize_product_code_key(code) = v_code_key;

    v_existing_count := COALESCE(array_length(v_existing_ids, 1), 0);

    IF v_existing_count > 1 THEN
      IF v_mode = 'skip' THEN
        v_skipped_count := v_skipped_count + 1;
        v_results := v_results || jsonb_build_object(
          'row_number', v_row_num,
          'code', v_code,
          'status', 'skipped',
          'message', format('Skipped: SKU "%s" already exists (%s duplicate rows in DB).', v_code, v_existing_count)
        );
      ELSE
        v_error_count := v_error_count + 1;
        v_results := v_results || jsonb_build_object(
          'row_number', v_row_num,
          'code', v_code,
          'status', 'error',
          'message', format('Ambiguous SKU "%s": matches %s existing products. Clean duplicates before updating.', v_code, v_existing_count)
        );
      END IF;
      CONTINUE;
    END IF;

    IF v_existing_count = 1 THEN
      IF v_mode = 'skip' THEN
        v_skipped_count := v_skipped_count + 1;
        v_results := v_results || jsonb_build_object(
          'row_number', v_row_num,
          'code', v_code,
          'status', 'skipped',
          'message', format('Skipped existing SKU "%s".', v_code)
        );
        CONTINUE;
      END IF;

      v_target_id := v_existing_ids[1];
      v_set_clauses := ARRAY['updated_at = timezone(''utc'', now())'];

      IF 'name' = ANY(v_present) AND btrim(COALESCE(v_row->>'name', '')) <> '' THEN
        v_set_clauses := array_append(v_set_clauses, format('name = %L', btrim(v_row->>'name')));
      END IF;
      IF 'description' = ANY(v_present) THEN
        v_set_clauses := array_append(v_set_clauses, format('description = %L', COALESCE(v_row->>'description', '')));
      END IF;
      IF 'category_id' = ANY(v_present) AND COALESCE(v_row->>'category_id', '') ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
        v_cat_id := (v_row->>'category_id')::UUID;
        v_set_clauses := array_append(v_set_clauses, format('category_id = %L::uuid', v_cat_id));
      END IF;
      IF 'reseller_price' = ANY(v_present) AND jsonb_typeof(v_row->'reseller_price') = 'number' THEN
        v_set_clauses := array_append(v_set_clauses, format('reseller_price = %s::numeric', (v_row->>'reseller_price')::NUMERIC));
      END IF;
      IF 'regular_price' = ANY(v_present) AND jsonb_typeof(v_row->'regular_price') = 'number' THEN
        v_set_clauses := array_append(v_set_clauses, format('regular_price = %s::numeric', (v_row->>'regular_price')::NUMERIC));
      END IF;
      IF 'cost_price' = ANY(v_present) AND jsonb_typeof(v_row->'cost_price') = 'number' THEN
        v_set_clauses := array_append(v_set_clauses, format('cost_price = %s::numeric', (v_row->>'cost_price')::NUMERIC));
      END IF;
      IF 'stock_quantity' = ANY(v_present) AND jsonb_typeof(v_row->'stock_quantity') = 'number' THEN
        v_stock_qty := GREATEST(0, (v_row->>'stock_quantity')::INTEGER);
        v_set_clauses := array_append(v_set_clauses, format('stock_quantity = %s::integer', v_stock_qty));
      END IF;
      IF 'stock_status' = ANY(v_present) AND (v_row->>'stock_status') IN ('in_stock', 'low_stock', 'out_of_stock') THEN
        v_set_clauses := array_append(v_set_clauses, format('stock_status = %L', v_row->>'stock_status'));
      END IF;
      IF 'image_url' = ANY(v_present) THEN
        v_img := btrim(COALESCE(v_row->>'image_url', ''));
        v_set_clauses := array_append(v_set_clauses, format('image_url = %L', v_img));
      END IF;
      IF 'gallery' = ANY(v_present) AND jsonb_typeof(v_row->'gallery') = 'array' THEN
        SELECT COALESCE(array_agg(btrim(val)), ARRAY[]::TEXT[])
        INTO v_gallery
        FROM jsonb_array_elements_text(v_row->'gallery') AS val
        WHERE btrim(val) <> '';
        v_set_clauses := array_append(v_set_clauses, format('gallery = %L::text[]', v_gallery));
      END IF;
      IF 'sizes' = ANY(v_present) AND jsonb_typeof(v_row->'sizes') = 'array' THEN
        SELECT COALESCE(array_agg(btrim(val)), ARRAY[]::TEXT[])
        INTO v_sizes
        FROM jsonb_array_elements_text(v_row->'sizes') AS val
        WHERE btrim(val) <> '';
        v_set_clauses := array_append(v_set_clauses, format('sizes = %L::text[]', v_sizes));
      END IF;
      IF 'colors' = ANY(v_present) AND jsonb_typeof(v_row->'colors') = 'array' THEN
        SELECT COALESCE(array_agg(btrim(val)), ARRAY[]::TEXT[])
        INTO v_colors
        FROM jsonb_array_elements_text(v_row->'colors') AS val
        WHERE btrim(val) <> '' AND lower(btrim(val)) <> 'default';
        v_set_clauses := array_append(v_set_clauses, format('colors = %L::text[]', v_colors));
      END IF;
      IF 'is_active' = ANY(v_present) AND jsonb_typeof(v_row->'is_active') = 'boolean' THEN
        v_set_clauses := array_append(v_set_clauses, format('is_active = %s::boolean', (v_row->>'is_active')::BOOLEAN));
      END IF;
      IF 'is_new' = ANY(v_present) AND jsonb_typeof(v_row->'is_new') = 'boolean' THEN
        v_set_clauses := array_append(v_set_clauses, format('is_new = %s::boolean', (v_row->>'is_new')::BOOLEAN));
      END IF;
      IF 'is_boosting' = ANY(v_present) AND jsonb_typeof(v_row->'is_boosting') = 'boolean' THEN
        v_set_clauses := array_append(v_set_clauses, format('is_boosting = %s::boolean', (v_row->>'is_boosting')::BOOLEAN));
      END IF;
      IF 'is_top_selling' = ANY(v_present) AND jsonb_typeof(v_row->'is_top_selling') = 'boolean' THEN
        v_set_clauses := array_append(v_set_clauses, format('is_top_selling = %s::boolean', (v_row->>'is_top_selling')::BOOLEAN));
      END IF;
      IF 'is_verified' = ANY(v_present) AND jsonb_typeof(v_row->'is_verified') = 'boolean' THEN
        v_set_clauses := array_append(v_set_clauses, format('is_verified = %s::boolean', (v_row->>'is_verified')::BOOLEAN));
      END IF;
      IF 'unit' = ANY(v_present) AND btrim(COALESCE(v_row->>'unit', '')) <> '' THEN
        v_set_clauses := array_append(v_set_clauses, format('unit = %L', btrim(v_row->>'unit')));
      END IF;
      IF 'rating' = ANY(v_present) AND jsonb_typeof(v_row->'rating') = 'number' THEN
        v_set_clauses := array_append(v_set_clauses, format('rating = %s::numeric', (v_row->>'rating')::NUMERIC));
      END IF;
      IF 'sort_order' = ANY(v_present) AND jsonb_typeof(v_row->'sort_order') = 'number' THEN
        v_set_clauses := array_append(v_set_clauses, format('sort_order = %s::integer', (v_row->>'sort_order')::INTEGER));
      END IF;

      IF array_length(v_set_clauses, 1) > 1 THEN
        EXECUTE format(
          'UPDATE public.products SET %s WHERE id = %L::uuid RETURNING id, name, code, image_url, regular_price, stock_status, stock_quantity, category_id, slug, sizes, is_active, sort_order, created_at',
          array_to_string(v_set_clauses, ', '),
          v_target_id
        ) INTO v_saved_row;

        v_updated_count := v_updated_count + 1;
        v_products := v_products || to_jsonb(v_saved_row);
        v_results := v_results || jsonb_build_object(
          'row_number', v_row_num,
          'code', v_code,
          'status', 'updated',
          'message', format('Updated SKU "%s".', v_code)
        );
      ELSE
        v_skipped_count := v_skipped_count + 1;
        v_results := v_results || jsonb_build_object(
          'row_number', v_row_num,
          'code', v_code,
          'status', 'skipped',
          'message', format('Skipped SKU "%s": no updatable columns supplied.', v_code)
        );
      END IF;

      CONTINUE;
    END IF;

    v_name := btrim(COALESCE(v_row->>'name', ''));
    IF v_name = '' THEN
      v_error_count := v_error_count + 1;
      v_results := v_results || jsonb_build_object(
        'row_number', v_row_num,
        'code', v_code,
        'status', 'error',
        'message', format('Missing required product name for new SKU "%s".', v_code)
      );
      CONTINUE;
    END IF;

    v_base_slug := btrim(COALESCE(v_row->>'slug', ''));
    IF v_base_slug = '' THEN
      v_base_slug := 'sku-' || regexp_replace(regexp_replace(v_code_key, '[^a-z0-9]+', '-', 'g'), '^-+|-+$', '', 'g');
    END IF;
    IF v_base_slug = 'sku-' OR v_base_slug = '' THEN
      v_base_slug := 'sku-' || substr(md5(v_code_key), 1, 12);
    END IF;

    v_slug := v_base_slug;
    v_slug_attempt := 1;
    WHILE EXISTS (SELECT 1 FROM public.products WHERE slug = v_slug) LOOP
      v_slug_attempt := v_slug_attempt + 1;
      v_slug := v_base_slug || '-' || v_slug_attempt::TEXT;
    END LOOP;

    -- Exact image URLs preserved verbatim (only btrim)
    v_img := btrim(COALESCE(v_row->>'image_url', ''));
    IF 'gallery' = ANY(v_present) AND jsonb_typeof(v_row->'gallery') = 'array' THEN
      SELECT COALESCE(array_agg(btrim(val)), ARRAY[]::TEXT[])
      INTO v_gallery
      FROM jsonb_array_elements_text(v_row->'gallery') AS val
      WHERE btrim(val) <> '';
    ELSIF v_img <> '' THEN
      v_gallery := ARRAY[v_img];
    ELSE
      v_gallery := ARRAY[]::TEXT[];
    END IF;

    IF 'sizes' = ANY(v_present) AND jsonb_typeof(v_row->'sizes') = 'array' THEN
      SELECT COALESCE(array_agg(btrim(val)), ARRAY[]::TEXT[])
      INTO v_sizes
      FROM jsonb_array_elements_text(v_row->'sizes') AS val
      WHERE btrim(val) <> '';
    ELSE
      v_sizes := ARRAY[]::TEXT[];
    END IF;

    IF 'colors' = ANY(v_present) AND jsonb_typeof(v_row->'colors') = 'array' THEN
      SELECT COALESCE(array_agg(btrim(val)), ARRAY[]::TEXT[])
      INTO v_colors
      FROM jsonb_array_elements_text(v_row->'colors') AS val
      WHERE btrim(val) <> '' AND lower(btrim(val)) <> 'default';
    ELSE
      v_colors := ARRAY[]::TEXT[];
    END IF;

    IF 'stock_quantity' = ANY(v_present) AND jsonb_typeof(v_row->'stock_quantity') = 'number' THEN
      v_stock_qty := GREATEST(0, (v_row->>'stock_quantity')::INTEGER);
    ELSE
      v_stock_qty := 100;
    END IF;

    IF 'sort_order' = ANY(v_present) AND jsonb_typeof(v_row->'sort_order') = 'number' THEN
      v_sort_order := (v_row->>'sort_order')::INTEGER;
    ELSE
      v_sort_order := COALESCE(v_sort_alloc[v_sort_cursor], 0);
      v_sort_cursor := v_sort_cursor + 1;
    END IF;

    v_cat_id := NULL;
    IF 'category_id' = ANY(v_present) AND COALESCE(v_row->>'category_id', '') ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
      v_cat_id := (v_row->>'category_id')::UUID;
    ELSIF COALESCE(v_row->>'default_category_id', '') ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
      v_cat_id := (v_row->>'default_category_id')::UUID;
    END IF;

    INSERT INTO public.products (
      name,
      slug,
      code,
      description,
      category_id,
      reseller_price,
      regular_price,
      cost_price,
      stock_quantity,
      stock_status,
      image_url,
      gallery,
      sizes,
      colors,
      is_active,
      is_new,
      is_boosting,
      is_top_selling,
      is_saas,
      is_verified,
      unit,
      rating,
      sort_order
    )
    VALUES (
      v_name,
      v_slug,
      v_code,
      COALESCE(v_row->>'description', ''),
      v_cat_id,
      CASE WHEN 'reseller_price' = ANY(v_present) AND jsonb_typeof(v_row->'reseller_price') = 'number' THEN (v_row->>'reseller_price')::NUMERIC ELSE 0 END,
      CASE WHEN 'regular_price' = ANY(v_present) AND jsonb_typeof(v_row->'regular_price') = 'number' THEN (v_row->>'regular_price')::NUMERIC ELSE 0 END,
      CASE WHEN 'cost_price' = ANY(v_present) AND jsonb_typeof(v_row->'cost_price') = 'number' THEN (v_row->>'cost_price')::NUMERIC ELSE 0 END,
      v_stock_qty,
      CASE WHEN 'stock_status' = ANY(v_present) AND (v_row->>'stock_status') IN ('in_stock', 'low_stock', 'out_of_stock') THEN v_row->>'stock_status' ELSE 'in_stock' END,
      v_img,
      v_gallery,
      v_sizes,
      v_colors,
      CASE WHEN 'is_active' = ANY(v_present) AND jsonb_typeof(v_row->'is_active') = 'boolean' THEN (v_row->>'is_active')::BOOLEAN ELSE TRUE END,
      CASE WHEN 'is_new' = ANY(v_present) AND jsonb_typeof(v_row->'is_new') = 'boolean' THEN (v_row->>'is_new')::BOOLEAN ELSE FALSE END,
      CASE WHEN 'is_boosting' = ANY(v_present) AND jsonb_typeof(v_row->'is_boosting') = 'boolean' THEN (v_row->>'is_boosting')::BOOLEAN ELSE FALSE END,
      CASE WHEN 'is_top_selling' = ANY(v_present) AND jsonb_typeof(v_row->'is_top_selling') = 'boolean' THEN (v_row->>'is_top_selling')::BOOLEAN ELSE FALSE END,
      FALSE,
      CASE WHEN 'is_verified' = ANY(v_present) AND jsonb_typeof(v_row->'is_verified') = 'boolean' THEN (v_row->>'is_verified')::BOOLEAN ELSE FALSE END,
      CASE WHEN 'unit' = ANY(v_present) AND btrim(COALESCE(v_row->>'unit', '')) <> '' THEN btrim(v_row->>'unit') ELSE 'Piece' END,
      CASE WHEN 'rating' = ANY(v_present) AND jsonb_typeof(v_row->'rating') = 'number' THEN (v_row->>'rating')::NUMERIC ELSE 5 END,
      v_sort_order
    )
    RETURNING id, name, code, image_url, regular_price, stock_status, stock_quantity, category_id, slug, sizes, is_active, sort_order, created_at
    INTO v_saved_row;

    v_inserted_count := v_inserted_count + 1;
    v_products := v_products || to_jsonb(v_saved_row);
    v_results := v_results || jsonb_build_object(
      'row_number', v_row_num,
      'code', v_code,
      'status', 'inserted',
      'message', format('Inserted SKU "%s" (sort_order=%s).', v_code, v_sort_order)
    );
  END LOOP;

  RETURN jsonb_build_object(
    'inserted_count', v_inserted_count,
    'updated_count', v_updated_count,
    'skipped_count', v_skipped_count,
    'error_count', v_error_count,
    'results', v_results,
    'products', v_products
  );
END;
$$;

ALTER FUNCTION public.bulk_import_products_atomic(JSONB, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.bulk_import_products_atomic(JSONB, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bulk_import_products_atomic(JSONB, TEXT) TO authenticated, service_role;

-- 9f. delete_products_with_tombstone(UUID[], TEXT)
--     Single-ID delete allowed with manage_products; multi-ID delete requires bulk_delete_products.
CREATE OR REPLACE FUNCTION public.delete_products_with_tombstone(
  p_product_ids UUID[],
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_clean_ids UUID[];
  v_deleted_ids UUID[];
  v_now TIMESTAMPTZ := timezone('utc', now());
  v_reason TEXT := NULLIF(left(btrim(COALESCE(p_reason, '')), 200), '');
BEGIN
  IF auth.role() <> 'service_role'
     AND NOT public.is_admin()
     AND NOT public.has_sub_admin_permission('manage_products')
     AND NOT public.has_sub_admin_permission('bulk_delete_products') THEN
    RAISE EXCEPTION 'Product delete permission required.';
  END IF;

  IF p_product_ids IS NULL OR array_length(p_product_ids, 1) IS NULL THEN
    RETURN jsonb_build_object(
      'success', true,
      'deleted_count', 0,
      'deleted_ids', '[]'::jsonb,
      'tombstones_written', 0
    );
  END IF;

  SELECT array_agg(DISTINCT x)
  INTO v_clean_ids
  FROM unnest(p_product_ids) AS x
  WHERE x IS NOT NULL;

  IF v_clean_ids IS NULL OR array_length(v_clean_ids, 1) IS NULL THEN
    RETURN jsonb_build_object(
      'success', true,
      'deleted_count', 0,
      'deleted_ids', '[]'::jsonb,
      'tombstones_written', 0
    );
  END IF;

  IF array_length(v_clean_ids, 1) > 1
     AND auth.role() <> 'service_role'
     AND NOT public.is_admin()
     AND NOT public.has_sub_admin_permission('bulk_delete_products') THEN
    RAISE EXCEPTION 'Bulk delete permission required for multiple products.';
  END IF;

  IF array_length(v_clean_ids, 1) > 500 THEN
    RAISE EXCEPTION 'Maximum 500 product IDs allowed per delete_products_with_tombstone call.';
  END IF;

  WITH deleted AS (
    DELETE FROM public.products
    WHERE id = ANY(v_clean_ids)
    RETURNING id
  ),
  inserted_tombstones AS (
    INSERT INTO public.catalog_delete_tombstones (entity_type, entity_id, deleted_at, deleted_by, reason)
    SELECT 'product', d.id::text, v_now, v_actor, v_reason
    FROM deleted d
    RETURNING entity_id
  )
  SELECT array_agg(id) INTO v_deleted_ids FROM deleted;

  RETURN jsonb_build_object(
    'success', true,
    'deleted_count', COALESCE(array_length(v_deleted_ids, 1), 0),
    'deleted_ids', COALESCE(to_jsonb(v_deleted_ids), '[]'::jsonb),
    'tombstones_written', COALESCE(array_length(v_deleted_ids, 1), 0)
  );
END;
$$;

ALTER FUNCTION public.delete_products_with_tombstone(UUID[], TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.delete_products_with_tombstone(UUID[], TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_products_with_tombstone(UUID[], TEXT) TO authenticated, service_role;

-- 9g. delete_category_with_tombstone(TEXT, TEXT, TEXT)
CREATE OR REPLACE FUNCTION public.delete_category_with_tombstone(
  p_entity_type TEXT,
  p_identifier TEXT,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_type TEXT := lower(btrim(COALESCE(p_entity_type, '')));
  v_ident TEXT := btrim(COALESCE(p_identifier, ''));
  v_now TIMESTAMPTZ := timezone('utc', now());
  v_reason TEXT := NULLIF(left(btrim(COALESCE(p_reason, '')), 200), '');
  v_deleted_cat_ids TEXT[] := ARRAY[]::TEXT[];
  v_soft_deactivated BOOLEAN := FALSE;
  v_tombstones INTEGER := 0;
  v_sub_deleted TEXT[] := ARRAY[]::TEXT[];
BEGIN
  IF auth.role() <> 'service_role'
     AND NOT public.is_admin()
     AND NOT public.has_sub_admin_permission('manage_products')
     AND NOT public.has_sub_admin_permission('manage_category_groups') THEN
    RAISE EXCEPTION 'Category management permission required.';
  END IF;

  IF v_type NOT IN ('category', 'subcategory') THEN
    RAISE EXCEPTION 'Invalid entity_type. Must be category or subcategory.';
  END IF;

  IF v_ident = '' THEN
    RAISE EXCEPTION 'Identifier is required.';
  END IF;

  BEGIN
    WITH del_cat AS (
      DELETE FROM public.categories
      WHERE slug = v_ident
      RETURNING id::text AS cat_id
    )
    SELECT COALESCE(array_agg(cat_id), ARRAY[]::TEXT[])
    INTO v_deleted_cat_ids
    FROM del_cat;

    IF array_length(v_deleted_cat_ids, 1) IS NOT NULL THEN
      INSERT INTO public.catalog_delete_tombstones (entity_type, entity_id, deleted_at, deleted_by, reason)
      SELECT 'category', cid, v_now, v_actor, v_reason
      FROM unnest(v_deleted_cat_ids) AS cid;
      v_tombstones := v_tombstones + array_length(v_deleted_cat_ids, 1);
    END IF;
  EXCEPTION
    WHEN foreign_key_violation THEN
      UPDATE public.categories
      SET is_active = false, updated_at = v_now
      WHERE slug = v_ident;
      v_soft_deactivated := TRUE;
  END;

  IF to_regclass('public.subcategories') IS NOT NULL THEN
    WITH del_sub AS (
      DELETE FROM public.subcategories
      WHERE sub_id = v_ident
      RETURNING sub_id::text AS sid
    )
    SELECT COALESCE(array_agg(sid), ARRAY[]::TEXT[])
    INTO v_sub_deleted
    FROM del_sub;

    IF array_length(v_sub_deleted, 1) IS NOT NULL THEN
      INSERT INTO public.catalog_delete_tombstones (entity_type, entity_id, deleted_at, deleted_by, reason)
      SELECT 'subcategory', 'sub:' || sid, v_now, v_actor, v_reason
      FROM unnest(v_sub_deleted) AS sid;
      v_tombstones := v_tombstones + array_length(v_sub_deleted, 1);
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'entity_type', v_type,
    'identifier', v_ident,
    'soft_deactivated', v_soft_deactivated,
    'deleted_category_ids', COALESCE(to_jsonb(v_deleted_cat_ids), '[]'::jsonb),
    'deleted_subcategory_ids', COALESCE(to_jsonb(v_sub_deleted), '[]'::jsonb),
    'tombstones_written', v_tombstones
  );
END;
$$;

ALTER FUNCTION public.delete_category_with_tombstone(TEXT, TEXT, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.delete_category_with_tombstone(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_category_with_tombstone(TEXT, TEXT, TEXT) TO authenticated, service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
