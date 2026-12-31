-- =====================================================================================
-- BexoBD: Admin Egress Optimization, pg_trgm Search Indexes & Category Count RPC
-- Run this script once in Supabase Dashboard -> SQL Editor
-- Safe & idempotent (can be re-run without breaking existing data).
-- =====================================================================================

-- 1. Enable trigram extension for fast ILIKE '%...%' searches on name & code
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 2. Trigram GIN indexes on products.name and products.code (no full-table seq scan)
CREATE INDEX IF NOT EXISTS idx_products_name_trgm
  ON public.products USING gin (name gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_products_code_trgm
  ON public.products USING gin (code gin_trgm_ops);

-- 3. B-tree indexes for category counts, slug uniqueness lookups, and paginated sorting
CREATE INDEX IF NOT EXISTS idx_products_category_active
  ON public.products (category_id, is_active);

CREATE INDEX IF NOT EXISTS idx_products_slug_btree
  ON public.products (slug);

CREATE INDEX IF NOT EXISTS idx_products_sort_created
  ON public.products (sort_order DESC, created_at DESC);

-- 4. Postgres RPC: returns product counts per category_id without downloading product rows
--    SECURITY INVOKER ensures caller RLS policies are strictly respected.
DROP FUNCTION IF EXISTS public.get_category_product_counts(boolean);

CREATE OR REPLACE FUNCTION public.get_category_product_counts(
  p_include_inactive boolean DEFAULT false
)
RETURNS TABLE (
  category_id uuid,
  product_count bigint
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT
    p.category_id,
    COUNT(*)::bigint AS product_count
  FROM public.products AS p
  WHERE (p.slug IS DISTINCT FROM 'freelance_service')
    AND (p_include_inactive OR COALESCE(p.is_active, true) = true)
  GROUP BY p.category_id;
$$;

REVOKE ALL ON FUNCTION public.get_category_product_counts(boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_category_product_counts(boolean) TO anon, authenticated;

-- 5. Ensure products cache_versions trigger is STATEMENT-LEVEL (fires once per batch, not per row)
CREATE OR REPLACE FUNCTION public.bump_cache_version_from_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_key TEXT := COALESCE(TG_ARGV[0], 'products');
BEGIN
  INSERT INTO public.cache_versions (key, version, updated_at)
  VALUES (v_key, 2, timezone('utc'::text, now()))
  ON CONFLICT (key) DO UPDATE
  SET version = public.cache_versions.version + 1,
      updated_at = timezone('utc'::text, now());
  RETURN NULL;
END;
$$;

-- Drop any legacy per-row or duplicate triggers before ensuring the statement-level trigger
DROP TRIGGER IF EXISTS products_cache_version_trigger ON public.products;
DROP TRIGGER IF EXISTS trg_products_cache_version ON public.products;
DROP TRIGGER IF EXISTS trg_bump_products_cache_version ON public.products;

CREATE TRIGGER trg_bump_products_cache_version
  AFTER INSERT OR UPDATE OR DELETE ON public.products
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.bump_cache_version_from_trigger('products');

-- Update planner stats and refresh PostgREST schema cache
ANALYZE public.products;
NOTIFY pgrst, 'reload schema';
