-- =============================================================================
-- BexoBD Phase 3 Migration: Delete Tombstones, Delete RPCs, Keyset Index
-- Matching rollback: 20261227_phase3_sync_tombstones_and_delete_rpcs.rollback.sql
-- Read-only audit:   20261227_phase3_audit_sync_prerequisites.sql
--
-- Rules honoured:
--   - NO new database triggers.
--   - NO cron jobs, background workers, or automatic sync.
--   - NO changes to CATALOG_AUTO_SYNC_ENABLED or product image URLs.
--   - NO deletion/modification of existing catalog data.
--   - Compatible with Phase 1 column-level REVOKE on cost_price / reseller_price.
--   - Idempotent DDL (safe to re-run).
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Keyset pagination index on public.products (updated_at ASC, id ASC)
--    Accelerates resumable manual incremental sync without offset scans.
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_products_updated_at_id
  ON public.products (updated_at ASC, id ASC);

-- -----------------------------------------------------------------------------
-- 2. Delete Tombstones table (written ONLY by admin delete RPCs, NO triggers)
--    Worker reads tombstones via keyset cursor (deleted_at ASC, id ASC) using
--    service_role and removes matching rows from Cloudflare D1 and KV.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.catalog_delete_tombstones (
  id BIGSERIAL PRIMARY KEY,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('product', 'category', 'subcategory', 'banner')),
  entity_id TEXT NOT NULL,
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  deleted_by UUID NULL,
  reason TEXT NULL
);

CREATE INDEX IF NOT EXISTS idx_catalog_delete_tombstones_cursor
  ON public.catalog_delete_tombstones (deleted_at ASC, id ASC);

CREATE INDEX IF NOT EXISTS idx_catalog_delete_tombstones_entity
  ON public.catalog_delete_tombstones (entity_type, entity_id);

ALTER TABLE public.catalog_delete_tombstones ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.catalog_delete_tombstones FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.catalog_delete_tombstones TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.catalog_delete_tombstones_id_seq TO service_role;

-- -----------------------------------------------------------------------------
-- 3. Admin RPC: delete_products_with_tombstone
--    Atomically deletes product row(s) and records tombstones in the same TX.
--    No trigger required. Safe with bulk deletes (max 500 IDs per call).
-- -----------------------------------------------------------------------------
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
  IF auth.role() <> 'service_role' AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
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

-- -----------------------------------------------------------------------------
-- 4. Admin RPC: delete_category_with_tombstone
--    Deletes a category or subcategory by slug/sub_id (and records a tombstone).
--    If FK-referenced in public.categories (SQLSTATE 23503), soft-deactivates
--    (is_active = false, updated_at = now()) so incremental sync removes it.
-- -----------------------------------------------------------------------------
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
  IF auth.role() <> 'service_role' AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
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
