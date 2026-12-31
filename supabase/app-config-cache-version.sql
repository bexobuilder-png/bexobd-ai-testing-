-- =====================================================================================
-- BexoBD: `app_config.cache_version` Migration & Reactive Realtime Triggers
-- Run this script in Supabase Dashboard -> SQL Editor (idempotent / safe to re-run).
-- =====================================================================================

-- 1. Create singleton `public.app_config` table
CREATE TABLE IF NOT EXISTS public.app_config (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 2. Add `cache_version` column to `public.app_config`
ALTER TABLE public.app_config
  ADD COLUMN IF NOT EXISTS cache_version BIGINT NOT NULL DEFAULT 1;

ALTER TABLE public.app_config
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL;

-- Ensure singleton configuration row exists
INSERT INTO public.app_config (id, cache_version)
VALUES (1, 1)
ON CONFLICT (id) DO NOTHING;

-- 3. Configure Row Level Security (public read for Realtime/clients, admin-only writes)
ALTER TABLE public.app_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can read app_config" ON public.app_config;
CREATE POLICY "Public can read app_config"
  ON public.app_config FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Admins can manage app_config" ON public.app_config;
CREATE POLICY "Admins can manage app_config"
  ON public.app_config FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 4. Trigger function to atomically increment `app_config.cache_version`
CREATE OR REPLACE FUNCTION public.increment_app_config_cache_version()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.app_config (id, cache_version, updated_at)
  VALUES (1, 2, timezone('utc'::text, now()))
  ON CONFLICT (id) DO UPDATE
  SET cache_version = public.app_config.cache_version + 1,
      updated_at = timezone('utc'::text, now());
  RETURN NULL;
END;
$$;

-- 5. Triggers on `public.products` and `public.categories` (statement-level for bulk-write efficiency)
DROP TRIGGER IF EXISTS trg_app_config_cache_version_products ON public.products;
CREATE TRIGGER trg_app_config_cache_version_products
  AFTER INSERT OR UPDATE OR DELETE ON public.products
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.increment_app_config_cache_version();

DROP TRIGGER IF EXISTS trg_app_config_cache_version_categories ON public.categories;
CREATE TRIGGER trg_app_config_cache_version_categories
  AFTER INSERT OR UPDATE OR DELETE ON public.categories
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.increment_app_config_cache_version();

-- Also attach trigger to `public.subcategories` if present
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'subcategories'
  ) THEN
    EXECUTE 'DROP TRIGGER IF EXISTS trg_app_config_cache_version_subcategories ON public.subcategories';
    EXECUTE 'CREATE TRIGGER trg_app_config_cache_version_subcategories
      AFTER INSERT OR UPDATE OR DELETE ON public.subcategories
      FOR EACH STATEMENT
      EXECUTE FUNCTION public.increment_app_config_cache_version()';
  END IF;
END $$;

-- 6. Admin RPC to manually invalidate global cache_version in `app_config`
CREATE OR REPLACE FUNCTION public.invalidate_global_cache_version(
  p_actor_email TEXT DEFAULT NULL
)
RETURNS TABLE (cache_version BIGINT, updated_at TIMESTAMP WITH TIME ZONE)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now TIMESTAMP WITH TIME ZONE := timezone('utc'::text, now());
  v_new_ver BIGINT;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: Admin privileges required';
  END IF;

  INSERT INTO public.app_config (id, cache_version, updated_at)
  VALUES (1, 2, v_now)
  ON CONFLICT (id) DO UPDATE
  SET cache_version = public.app_config.cache_version + 1,
      updated_at = v_now
  RETURNING public.app_config.cache_version INTO v_new_ver;

  -- Keep granular `cache_versions` rows aligned if table exists
  BEGIN
    INSERT INTO public.cache_versions (key, version, updated_at)
    VALUES
      ('products', v_new_ver, v_now),
      ('categories', v_new_ver, v_now),
      ('banners', v_new_ver, v_now),
      ('delivery', v_new_ver, v_now),
      ('video_settings', v_new_ver, v_now)
    ON CONFLICT (key) DO UPDATE
    SET version = GREATEST(public.cache_versions.version + 1, EXCLUDED.version),
        updated_at = v_now;
  EXCEPTION WHEN undefined_table THEN
    NULL;
  END;

  -- Record audit entry in `sync_logs` if table exists
  BEGIN
    INSERT INTO public.sync_logs (
      entity_type,
      action,
      status,
      target_name,
      details,
      cache_version,
      actor_email,
      source
    ) VALUES (
      'force_sync',
      'force_sync',
      'success',
      'All Connected Devices (app_config)',
      'অ্যাডমিন হেডার থেকে Force Sync চালানো হয়েছে (app_config cache_version v' || v_new_ver || ')',
      v_new_ver,
      COALESCE(NULLIF(TRIM(p_actor_email), ''), auth.jwt() ->> 'email'),
      'admin_header_force_sync'
    );
  EXCEPTION WHEN undefined_table THEN
    NULL;
  END;

  cache_version := v_new_ver;
  updated_at := v_now;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.invalidate_global_cache_version(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.invalidate_global_cache_version(TEXT) TO authenticated;

-- 7. Enable Supabase Realtime broadcasts on `public.app_config`
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'app_config'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.app_config;
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

NOTIFY pgrst, 'reload schema';
