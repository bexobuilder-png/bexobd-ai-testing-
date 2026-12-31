-- =============================================================================
-- Rollback for 20261228_sub_admin_products_full_access.sql
-- Restores Phase 1-4 admin-only policies, RPC auth checks, and default JSONB
-- permissions (bulk_import_products: false, bulk_delete_products: false).
-- Drops public.has_sub_admin_permission(TEXT).
-- Safe to run without deleting any product, category, or order data.
-- =============================================================================

BEGIN;

-- 1. Restore public.products admin-only policies (keep Phase 1 SELECT column lockdown)
DROP POLICY IF EXISTS "Admins can view all products" ON public.products;
CREATE POLICY "Admins can view all products"
  ON public.products
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "Admins can insert products" ON public.products;
CREATE POLICY "Admins can insert products"
  ON public.products
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can update products" ON public.products;
CREATE POLICY "Admins can update products"
  ON public.products
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can delete products" ON public.products;
CREATE POLICY "Admins can delete products"
  ON public.products
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- 2. Restore public.categories & public.subcategories admin-only write policies
DROP POLICY IF EXISTS "Admins can insert categories" ON public.categories;
CREATE POLICY "Admins can insert categories"
  ON public.categories
  FOR INSERT
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can update categories" ON public.categories;
CREATE POLICY "Admins can update categories"
  ON public.categories
  FOR UPDATE
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can delete categories" ON public.categories;
CREATE POLICY "Admins can delete categories"
  ON public.categories
  FOR DELETE
  USING (public.is_admin());

DO $$
BEGIN
  IF to_regclass('public.subcategories') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Admins can insert subcategories" ON public.subcategories;
    CREATE POLICY "Admins can insert subcategories"
      ON public.subcategories
      FOR INSERT
      WITH CHECK (public.is_admin());

    DROP POLICY IF EXISTS "Admins can update subcategories" ON public.subcategories;
    CREATE POLICY "Admins can update subcategories"
      ON public.subcategories
      FOR UPDATE
      USING (public.is_admin())
      WITH CHECK (public.is_admin());

    DROP POLICY IF EXISTS "Admins can delete subcategories" ON public.subcategories;
    CREATE POLICY "Admins can delete subcategories"
      ON public.subcategories
      FOR DELETE
      USING (public.is_admin());
  END IF;
END $$;

-- 3. Restore product_import_jobs & product_import_job_rows admin-only policies
DO $$
BEGIN
  IF to_regclass('public.product_import_jobs') IS NOT NULL THEN
    DROP POLICY IF EXISTS "product_import_jobs_admin_all" ON public.product_import_jobs;
    CREATE POLICY "product_import_jobs_admin_all"
      ON public.product_import_jobs
      FOR ALL
      TO authenticated
      USING (public.is_admin())
      WITH CHECK (public.is_admin());
  END IF;

  IF to_regclass('public.product_import_job_rows') IS NOT NULL THEN
    DROP POLICY IF EXISTS "product_import_job_rows_admin_all" ON public.product_import_job_rows;
    CREATE POLICY "product_import_job_rows_admin_all"
      ON public.product_import_job_rows
      FOR ALL
      TO authenticated
      USING (public.is_admin())
      WITH CHECK (public.is_admin());
  END IF;
END $$;

-- 4. Restore product_visual_hashes, remove sub-admin cache_versions & sync_logs policies
DO $$
BEGIN
  IF to_regclass('public.product_visual_hashes') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Admins can manage visual hashes" ON public.product_visual_hashes;
    CREATE POLICY "Admins can manage visual hashes"
      ON public.product_visual_hashes
      FOR ALL
      USING (public.is_admin())
      WITH CHECK (public.is_admin());
  END IF;

  IF to_regclass('public.cache_versions') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Sub-admins can manage product cache versions" ON public.cache_versions;
  END IF;

  IF to_regclass('public.sync_logs') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Sub-admins can insert product sync logs" ON public.sync_logs;
  END IF;
END $$;

-- 5. Restore storage.objects 'products' bucket policies
DO $$
BEGIN
  IF to_regclass('storage.objects') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Admins can upload product images" ON storage.objects;
    CREATE POLICY "Admins can upload product images"
      ON storage.objects
      FOR INSERT
      WITH CHECK (bucket_id = 'products' AND (public.is_admin() OR auth.role() = 'authenticated'));

    DROP POLICY IF EXISTS "Admins can update product images" ON storage.objects;
    CREATE POLICY "Admins can update product images"
      ON storage.objects
      FOR UPDATE
      USING (bucket_id = 'products' AND public.is_admin());

    DROP POLICY IF EXISTS "Admins can delete product images" ON storage.objects;
    CREATE POLICY "Admins can delete product images"
      ON storage.objects
      FOR DELETE
      USING (bucket_id = 'products' AND public.is_admin());
  END IF;
END $$;

-- 6. Restore sub_admin_permissions default JSONB (bulk ops default false)
DO $$
BEGIN
  IF to_regclass('public.sub_admin_permissions') IS NOT NULL AND EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'sub_admin_permissions'
      AND column_name = 'permissions'
  ) THEN
    ALTER TABLE public.sub_admin_permissions
      ALTER COLUMN permissions SET DEFAULT '{
        "manage_products": true,
        "bulk_import_products": false,
        "bulk_delete_products": false,
        "manage_category_groups": true,
        "view_orders": true,
        "view_users": true,
        "manage_support": true,
        "manage_ai_support": true
      }'::jsonb;
  END IF;
END $$;

-- 7. Restore Phase 1-3 admin-only checks on SECURITY DEFINER RPCs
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
    AND (COALESCE(p.is_active, FALSE) = TRUE OR public.is_admin());
END;
$$;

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
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;

  SELECT to_jsonb(p) INTO v_row
  FROM public.products p
  WHERE p.id = p_product_id;

  RETURN v_row;
END;
$$;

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
  IF auth.role() <> 'service_role' AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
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
  IF auth.role() <> 'service_role' AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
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

-- 8. Immediately revert has_sub_admin_permission() to strict admin-only so
--    bulk_import_products_atomic, delete_products_with_tombstone, and
--    delete_category_with_tombstone revert to admin-only inside this same TX
--    without ever throwing "function does not exist".
--    (After optionally re-running Phase 2 & Phase 3 migrations, you may safely
--     run: DROP FUNCTION IF EXISTS public.has_sub_admin_permission(TEXT);)
CREATE OR REPLACE FUNCTION public.has_sub_admin_permission(p_permission_key TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT public.is_admin();
$$;

ALTER FUNCTION public.has_sub_admin_permission(TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.has_sub_admin_permission(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_sub_admin_permission(TEXT) TO authenticated, service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
