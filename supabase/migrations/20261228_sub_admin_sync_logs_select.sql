-- =============================================================================
-- BexoBD Sub-Admin Sync Logs SELECT Policy (Products/Categories/Subcategories Only)
-- Matching rollback: 20261228_sub_admin_sync_logs_select.rollback.sql
--
-- Scope:
--   - Allows active sub-admins holding `manage_products` permission to SELECT
--     ONLY product/category/subcategory rows from public.sync_logs so the
--     /sub-admin/sync page shows the same recent product sync events as admin.
--   - Keeps DELETE, UPDATE, and non-product sync logs (e.g. force_sync, banners,
--     delivery, video_settings) strictly main-admin-only.
--   - Does NOT touch products, product_counters, catalog_delete_tombstones,
--     cost_price/reseller_price locks, triggers, crons, or sync flags.
--   - Standalone & idempotent (safe to run before or after
--     20261228_sub_admin_products_full_access.sql).
-- =============================================================================

BEGIN;

-- 1. Ensure helper functions exist if this migration is run standalone
DO $$
BEGIN
  IF to_regprocedure('public.is_active_sub_admin()') IS NULL THEN
    EXECUTE $fn$
      CREATE FUNCTION public.is_active_sub_admin()
      RETURNS BOOLEAN
      LANGUAGE sql
      STABLE
      SECURITY DEFINER
      SET search_path = public, auth, pg_temp
      AS $body$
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
      $body$;
    $fn$;
    ALTER FUNCTION public.is_active_sub_admin() OWNER TO postgres;
    REVOKE ALL ON FUNCTION public.is_active_sub_admin() FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.is_active_sub_admin() TO authenticated, service_role;
  END IF;

  IF to_regprocedure('public.has_sub_admin_permission(text)') IS NULL THEN
    EXECUTE $fn$
      CREATE FUNCTION public.has_sub_admin_permission(p_permission_key TEXT)
      RETURNS BOOLEAN
      LANGUAGE plpgsql
      STABLE
      SECURITY DEFINER
      SET search_path = public, auth, pg_temp
      AS $body$
      DECLARE
        v_key TEXT := lower(btrim(COALESCE(p_permission_key, '')));
        v_perms JSONB;
        v_has_jsonb BOOLEAN;
        v_flat_val BOOLEAN;
      BEGIN
        IF auth.uid() IS NULL THEN RETURN FALSE; END IF;
        IF public.is_admin() THEN RETURN TRUE; END IF;
        IF NOT public.is_active_sub_admin() THEN RETURN FALSE; END IF;
        IF v_key NOT IN (
          'manage_products', 'bulk_import_products', 'bulk_delete_products',
          'manage_category_groups', 'view_orders', 'view_users',
          'manage_support', 'manage_ai_support'
        ) THEN
          RETURN FALSE;
        END IF;
        IF to_regclass('public.sub_admin_permissions') IS NULL THEN RETURN TRUE; END IF;
        SELECT EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'sub_admin_permissions' AND column_name = 'permissions'
        ) INTO v_has_jsonb;
        IF v_has_jsonb THEN
          SELECT s.permissions INTO v_perms FROM public.sub_admin_permissions s WHERE s.user_id = auth.uid() LIMIT 1;
          IF NOT FOUND OR v_perms IS NULL THEN RETURN TRUE; END IF;
          IF jsonb_typeof(v_perms -> v_key) = 'boolean' THEN RETURN (v_perms ->> v_key)::BOOLEAN; END IF;
          RETURN TRUE;
        END IF;
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'sub_admin_permissions' AND column_name = v_key
        ) THEN
          EXECUTE format('SELECT %I FROM public.sub_admin_permissions WHERE user_id = $1 LIMIT 1', v_key)
          INTO v_flat_val USING auth.uid();
          IF v_flat_val IS NULL THEN RETURN TRUE; END IF;
          RETURN v_flat_val;
        END IF;
        RETURN TRUE;
      END;
      $body$;
    $fn$;
    ALTER FUNCTION public.has_sub_admin_permission(TEXT) OWNER TO postgres;
    REVOKE ALL ON FUNCTION public.has_sub_admin_permission(TEXT) FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.has_sub_admin_permission(TEXT) TO authenticated, service_role;
  END IF;
END $$;

-- 2. Scoped SELECT policy on public.sync_logs (no DELETE/UPDATE, no non-product rows)
DO $$
BEGIN
  IF to_regclass('public.sync_logs') IS NOT NULL THEN
    ALTER TABLE public.sync_logs ENABLE ROW LEVEL SECURITY;
    GRANT SELECT ON public.sync_logs TO authenticated;

    DROP POLICY IF EXISTS "Sub-admins can view product sync logs" ON public.sync_logs;
    CREATE POLICY "Sub-admins can view product sync logs"
      ON public.sync_logs
      FOR SELECT
      TO authenticated
      USING (
        entity_type IN ('products', 'categories', 'subcategories')
        AND public.has_sub_admin_permission('manage_products')
      );
  END IF;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
