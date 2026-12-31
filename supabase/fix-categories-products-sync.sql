-- =====================================================================================
-- BexoBD: Cross-Device Categories, Subcategories & Products Sync Fix (Idempotent)
-- Run this complete script in your Supabase Dashboard -> SQL Editor
-- =====================================================================================

-- 1. Ensure `public.categories` exists and has strict public-read / admin-write RLS
CREATE TABLE IF NOT EXISTS public.categories (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT,
  is_active BOOLEAN DEFAULT true NOT NULL,
  sort_order INTEGER DEFAULT 0 NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

ALTER TABLE public.categories ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true NOT NULL;
ALTER TABLE public.categories ADD COLUMN IF NOT EXISTS sort_order INTEGER DEFAULT 0 NOT NULL;
ALTER TABLE public.categories ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE public.categories ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL;

CREATE INDEX IF NOT EXISTS idx_categories_slug ON public.categories (slug);
CREATE INDEX IF NOT EXISTS idx_categories_sort_order ON public.categories (sort_order ASC);

ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow all access to categories" ON public.categories;
DROP POLICY IF EXISTS "Allow all access for categories" ON public.categories;
DROP POLICY IF EXISTS "Active categories are viewable by everyone" ON public.categories;
DROP POLICY IF EXISTS "Categories viewable by all or admins" ON public.categories;
DROP POLICY IF EXISTS "Categories viewable by everyone" ON public.categories;
DROP POLICY IF EXISTS "Admins can insert categories" ON public.categories;
DROP POLICY IF EXISTS "Admins can update categories" ON public.categories;
DROP POLICY IF EXISTS "Admins can delete categories" ON public.categories;

CREATE POLICY "Categories viewable by everyone"
  ON public.categories FOR SELECT
  USING (true);

CREATE POLICY "Admins can insert categories"
  ON public.categories FOR INSERT
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can update categories"
  ON public.categories FOR UPDATE
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can delete categories"
  ON public.categories FOR DELETE
  USING (public.is_admin());

-- 2. Create missing `public.subcategories` table (slim catalog metadata without base64 bloat)
CREATE TABLE IF NOT EXISTS public.subcategories (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  sub_id TEXT NOT NULL UNIQUE,
  main_id TEXT NOT NULL,
  name TEXT NOT NULL,
  sub_name TEXT,
  main_name TEXT,
  name_bn TEXT,
  slug TEXT,
  image TEXT DEFAULT '',
  is_main BOOLEAN DEFAULT false NOT NULL,
  is_active BOOLEAN DEFAULT true NOT NULL,
  sort_order INTEGER DEFAULT 0 NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

ALTER TABLE public.subcategories ADD COLUMN IF NOT EXISTS sub_name TEXT;
ALTER TABLE public.subcategories ADD COLUMN IF NOT EXISTS main_name TEXT;
ALTER TABLE public.subcategories ADD COLUMN IF NOT EXISTS name_bn TEXT;
ALTER TABLE public.subcategories ADD COLUMN IF NOT EXISTS slug TEXT;
ALTER TABLE public.subcategories ADD COLUMN IF NOT EXISTS image TEXT DEFAULT '';
ALTER TABLE public.subcategories ADD COLUMN IF NOT EXISTS is_main BOOLEAN DEFAULT false NOT NULL;
ALTER TABLE public.subcategories ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true NOT NULL;
ALTER TABLE public.subcategories ADD COLUMN IF NOT EXISTS sort_order INTEGER DEFAULT 0 NOT NULL;
ALTER TABLE public.subcategories ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL;

CREATE INDEX IF NOT EXISTS idx_subcategories_sub_id ON public.subcategories (sub_id);
CREATE INDEX IF NOT EXISTS idx_subcategories_main_id ON public.subcategories (main_id);
CREATE INDEX IF NOT EXISTS idx_subcategories_sort ON public.subcategories (sort_order ASC);

ALTER TABLE public.subcategories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Subcategories viewable by everyone" ON public.subcategories;
DROP POLICY IF EXISTS "Admins can insert subcategories" ON public.subcategories;
DROP POLICY IF EXISTS "Admins can update subcategories" ON public.subcategories;
DROP POLICY IF EXISTS "Admins can delete subcategories" ON public.subcategories;
DROP POLICY IF EXISTS "Admins can manage subcategories" ON public.subcategories;

CREATE POLICY "Subcategories viewable by everyone"
  ON public.subcategories FOR SELECT
  USING (true);

CREATE POLICY "Admins can insert subcategories"
  ON public.subcategories FOR INSERT
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can update subcategories"
  ON public.subcategories FOR UPDATE
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can delete subcategories"
  ON public.subcategories FOR DELETE
  USING (public.is_admin());

-- 3. Backfill `public.subcategories` from existing `public.categories` rows (so existing custom categories/subs appear immediately on all devices)
INSERT INTO public.subcategories (
  sub_id,
  main_id,
  name,
  sub_name,
  main_name,
  name_bn,
  slug,
  image,
  is_main,
  is_active,
  sort_order
)
SELECT
  c.slug AS sub_id,
  CASE
    WHEN c.slug LIKE '%---%' THEN split_part(c.slug, '---', 1)
    WHEN c.slug LIKE '%--%' THEN split_part(c.slug, '--', 1)
    ELSE c.slug
  END AS main_id,
  COALESCE(
    NULLIF(trim(
      CASE
        WHEN c.description IS NOT NULL AND left(trim(c.description), 1) = '{'
        THEN COALESCE((c.description::jsonb)->>'sub_name', (c.description::jsonb)->>'nameBn', c.name)
        ELSE c.name
      END
    ), ''),
    c.name
  ) AS name,
  COALESCE(
    NULLIF(trim(
      CASE
        WHEN c.description IS NOT NULL AND left(trim(c.description), 1) = '{'
        THEN COALESCE((c.description::jsonb)->>'sub_name', (c.description::jsonb)->>'nameBn', c.name)
        ELSE c.name
      END
    ), ''),
    c.name
  ) AS sub_name,
  CASE
    WHEN c.description IS NOT NULL AND left(trim(c.description), 1) = '{'
    THEN COALESCE((c.description::jsonb)->>'main_name', (c.description::jsonb)->>'nameBn', c.name)
    ELSE c.name
  END AS main_name,
  CASE
    WHEN c.description IS NOT NULL AND left(trim(c.description), 1) = '{'
    THEN COALESCE((c.description::jsonb)->>'nameBn', c.name)
    ELSE c.name
  END AS name_bn,
  c.slug AS slug,
  CASE
    WHEN c.description IS NOT NULL AND left(trim(c.description), 1) = '{' AND length(COALESCE((c.description::jsonb)->>'image', '')) <= 500
    THEN COALESCE((c.description::jsonb)->>'image', '')
    ELSE ''
  END AS image,
  NOT (c.slug LIKE '%--%') AS is_main,
  c.is_active,
  c.sort_order
FROM public.categories c
WHERE COALESCE(trim(c.slug), '') <> ''
ON CONFLICT (sub_id) DO UPDATE SET
  name = EXCLUDED.name,
  sub_name = EXCLUDED.sub_name,
  main_id = EXCLUDED.main_id,
  is_main = EXCLUDED.is_main,
  is_active = EXCLUDED.is_active,
  sort_order = EXCLUDED.sort_order,
  updated_at = timezone('utc'::text, now());

-- 4. Ensure `products` table & policies are consistent
CREATE INDEX IF NOT EXISTS idx_products_category_id ON public.products (category_id);
CREATE INDEX IF NOT EXISTS idx_products_slug ON public.products (slug);
CREATE INDEX IF NOT EXISTS idx_products_sort_order ON public.products (sort_order DESC, created_at DESC);

-- 5. Ensure `cache_versions` table & auto-invalidation triggers cover products, categories, AND subcategories
CREATE TABLE IF NOT EXISTS public.cache_versions (
  key TEXT PRIMARY KEY,
  version BIGINT NOT NULL DEFAULT 1,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

INSERT INTO public.cache_versions (key, version)
VALUES
  ('products', 2),
  ('categories', 2),
  ('banners', 1),
  ('delivery', 1),
  ('video_settings', 1)
ON CONFLICT (key) DO UPDATE SET
  version = CASE
    WHEN public.cache_versions.key IN ('products', 'categories') THEN public.cache_versions.version + 1
    ELSE public.cache_versions.version
  END,
  updated_at = timezone('utc'::text, now());

ALTER TABLE public.cache_versions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can read cache versions" ON public.cache_versions;
CREATE POLICY "Public can read cache versions"
  ON public.cache_versions FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Admins can manage cache versions" ON public.cache_versions;
CREATE POLICY "Admins can manage cache versions"
  ON public.cache_versions FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE OR REPLACE FUNCTION public.bump_cache_version_from_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_key TEXT := TG_ARGV[0];
BEGIN
  INSERT INTO public.cache_versions (key, version, updated_at)
  VALUES (v_key, 2, timezone('utc'::text, now()))
  ON CONFLICT (key) DO UPDATE
  SET version = public.cache_versions.version + 1,
      updated_at = timezone('utc'::text, now());
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_bump_products_cache_version ON public.products;
CREATE TRIGGER trg_bump_products_cache_version
  AFTER INSERT OR UPDATE OR DELETE ON public.products
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.bump_cache_version_from_trigger('products');

DROP TRIGGER IF EXISTS trg_bump_categories_cache_version ON public.categories;
CREATE TRIGGER trg_bump_categories_cache_version
  AFTER INSERT OR UPDATE OR DELETE ON public.categories
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.bump_cache_version_from_trigger('categories');

DROP TRIGGER IF EXISTS trg_bump_subcategories_cache_version ON public.subcategories;
CREATE TRIGGER trg_bump_subcategories_cache_version
  AFTER INSERT OR UPDATE OR DELETE ON public.subcategories
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.bump_cache_version_from_trigger('categories');

-- 6. Safely enable Supabase Realtime on `cache_versions` for instant cross-device invalidation
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'cache_versions'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.cache_versions;
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

-- 7. Ensure Storage buckets (`products` and `site-assets`) are public-read & admin-writable
INSERT INTO storage.buckets (id, name, public)
VALUES ('products', 'products', true), ('site-assets', 'site-assets', true)
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS "Product images are publicly accessible" ON storage.objects;
CREATE POLICY "Product images are publicly accessible"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'products');

DROP POLICY IF EXISTS "Admins can upload product images" ON storage.objects;
CREATE POLICY "Admins can upload product images"
  ON storage.objects FOR INSERT
  WITH CHECK (bucket_id = 'products' AND (public.is_admin() OR auth.role() = 'authenticated'));

DROP POLICY IF EXISTS "Admins can update product images" ON storage.objects;
CREATE POLICY "Admins can update product images"
  ON storage.objects FOR UPDATE
  USING (bucket_id = 'products' AND public.is_admin());

DROP POLICY IF EXISTS "Admins can delete product images" ON storage.objects;
CREATE POLICY "Admins can delete product images"
  ON storage.objects FOR DELETE
  USING (bucket_id = 'products' AND public.is_admin());

DROP POLICY IF EXISTS "Public read access for site-assets" ON storage.objects;
CREATE POLICY "Public read access for site-assets"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'site-assets');

DROP POLICY IF EXISTS "Admins can manage site-assets" ON storage.objects;
CREATE POLICY "Admins can manage site-assets"
  ON storage.objects FOR ALL
  USING (bucket_id = 'site-assets' AND public.is_admin())
  WITH CHECK (bucket_id = 'site-assets' AND public.is_admin());

-- 8. Ensure `sync_logs` table & `force_sync_cache_versions` RPC exist for Admin Sync Logs page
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
