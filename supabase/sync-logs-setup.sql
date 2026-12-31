-- ============================================================================
-- BexoBD: Sync Logs Table, RLS, & Force Sync RPC Migration
-- Run this in Supabase Dashboard -> SQL Editor (safe to run multiple times).
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Create `public.sync_logs` table for tracking category/product/cache sync events
CREATE TABLE IF NOT EXISTS public.sync_logs (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  entity_type TEXT NOT NULL,
  action TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'success',
  target_name TEXT,
  details TEXT,
  cache_version BIGINT,
  actor_email TEXT,
  source TEXT DEFAULT 'admin',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sync_logs_created_at
  ON public.sync_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sync_logs_entity_status
  ON public.sync_logs (entity_type, status, created_at DESC);

ALTER TABLE public.sync_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can view sync logs" ON public.sync_logs;
CREATE POLICY "Admins can view sync logs"
  ON public.sync_logs FOR SELECT
  USING (public.is_admin());

DROP POLICY IF EXISTS "Admins can insert sync logs" ON public.sync_logs;
CREATE POLICY "Admins can insert sync logs"
  ON public.sync_logs FOR INSERT
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can delete sync logs" ON public.sync_logs;
CREATE POLICY "Admins can delete sync logs"
  ON public.sync_logs FOR DELETE
  USING (public.is_admin());

-- 2. RPC to bump all cache_versions atomically and record a Force Sync event
CREATE OR REPLACE FUNCTION public.force_sync_cache_versions(
  p_keys TEXT[] DEFAULT ARRAY['products', 'categories', 'banners', 'delivery', 'video_settings'],
  p_actor_email TEXT DEFAULT NULL
)
RETURNS TABLE (key TEXT, version BIGINT, updated_at TIMESTAMP WITH TIME ZONE)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_key TEXT;
  v_new_ver BIGINT;
  v_now TIMESTAMP WITH TIME ZONE := timezone('utc'::text, now());
  v_max_ver BIGINT := 1;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: Admin privileges required';
  END IF;

  FOREACH v_key IN ARRAY p_keys LOOP
    INSERT INTO public.cache_versions (key, version, updated_at)
    VALUES (v_key, 2, v_now)
    ON CONFLICT (key) DO UPDATE
    SET version = public.cache_versions.version + 1,
        updated_at = v_now
    RETURNING public.cache_versions.version INTO v_new_ver;

    IF v_new_ver > v_max_ver THEN
      v_max_ver := v_new_ver;
    END IF;

    key := v_key;
    version := v_new_ver;
    updated_at := v_now;
    RETURN NEXT;
  END LOOP;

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
    'All User Devices & Storefront',
    'Triggered remote cache invalidation across ' || array_to_string(p_keys, ', '),
    v_max_ver,
    COALESCE(NULLIF(TRIM(p_actor_email), ''), auth.jwt() ->> 'email'),
    'admin_force_sync'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.force_sync_cache_versions(TEXT[], TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.force_sync_cache_versions(TEXT[], TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
