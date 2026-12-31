-- =============================================================================
-- BexoBD Phase 2 Migration: Atomic SKU/sort_order Allocation & Safe Bulk Import
-- Matching rollback: 20261227_phase2_import_and_atomic_allocators.rollback.sql
-- Read-only audit:   20261227_phase2_audit_duplicate_codes.sql
--
-- Rules honoured:
--   - NO new cron, background job, automatic sync, or database trigger.
--   - NO changes to CATALOG_AUTO_SYNC_ENABLED or product image URLs (saved verbatim).
--   - NO DELETE, NO RENAME, and NO UNIQUE constraint on public.products.code
--     (live DB currently has 40 duplicate codes pending owner cleanup).
--   - Compatible with Phase 1 column-level REVOKE on cost_price / reseller_price.
--   - Idempotent DDL (safe to re-run).
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Helper: Normalize product SKU/code identically to client TypeScript
--    (trims whitespace, strips leading '#', converts Bengali digits, lowercases)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.normalize_product_code_key(p_raw TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT lower(
    regexp_replace(
      btrim(translate(COALESCE(p_raw, ''), '০১২৩৪৫৬৭৮৯', '0123456789')),
      '^#',
      ''
    )
  );
$$;

ALTER FUNCTION public.normalize_product_code_key(TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.normalize_product_code_key(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.normalize_product_code_key(TEXT) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Counter state table (accessed ONLY by SECURITY DEFINER RPCs; no public access)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_counters (
  counter_key TEXT PRIMARY KEY,
  prefix TEXT NOT NULL DEFAULT '',
  pad_width INTEGER NOT NULL DEFAULT 6,
  last_value BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

ALTER TABLE public.product_counters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.product_counters FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. Atomic SKU batch allocator
--    Uses pg_advisory_xact_lock + product_counters + full scan of public.products
--    (fixes client-side .limit(300) race condition and duplicate allocation).
-- -----------------------------------------------------------------------------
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

  -- Serialize all SKU allocations for the duration of this transaction
  PERFORM pg_advisory_xact_lock(hashtext('bexobd_product_sku_alloc'));

  -- Normalize optional explicit start code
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
    -- Choose dominant numeric-suffix prefix across ALL products (no 300-row limit)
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

  -- Snapshot all existing normalized codes to skip collisions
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

  -- Persist high-water mark so future allocations advance monotonically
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

-- -----------------------------------------------------------------------------
-- 4. Atomic sort_order batch allocator
--    Eliminates client-side MAX(sort_order)/MIN(sort_order) race conditions.
-- -----------------------------------------------------------------------------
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

    -- First item gets the highest sort_order so imported order is preserved top-down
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

-- -----------------------------------------------------------------------------
-- 5. Atomic CSV/JSON Bulk Import RPC
--    - Requires stable SKU (code). Never generates identity from a random slug.
--    - Default mode = 'skip' (leaves existing SKUs untouched).
--    - Optional mode = 'update' (updates ONLY columns listed in present_columns).
--    - Preserves stock_quantity = 0 as 0.
--    - Saves image_url and gallery verbatim (no URL rewriting).
--    - Refuses to guess/overwrite if a SKU matches >1 existing product (the 40 dupes).
--    - Allocates sort_order atomically for newly inserted products.
-- -----------------------------------------------------------------------------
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
  IF auth.role() <> 'service_role' AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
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

  -- Serialize import writes against SKU & sort_order allocation
  PERFORM pg_advisory_xact_lock(hashtext('bexobd_product_sku_alloc'));
  PERFORM pg_advisory_xact_lock(hashtext('bexobd_product_sort_order_alloc'));

  -- Determine placement direction for new rows without explicit sort_order
  IF jsonb_array_length(p_rows) > 0 THEN
    IF lower(COALESCE(p_rows->0->>'display_placement', '')) = 'bottom' THEN
      v_direction := 'bottom';
    END IF;
  END IF;

  -- Pre-allocate atomic sort_orders for rows that are likely new and lack explicit sort_order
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

    -- 1. Require stable SKU/code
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

    -- 2. Reject duplicate SKU inside the same batch payload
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

    -- 3. Match existing products strictly by normalized SKU/code
    SELECT COALESCE(array_agg(id ORDER BY created_at ASC, id ASC), ARRAY[]::UUID[])
    INTO v_existing_ids
    FROM public.products
    WHERE public.normalize_product_code_key(code) = v_code_key;

    v_existing_count := COALESCE(array_length(v_existing_ids, 1), 0);

    -- 4. Duplicate codes already in DB (do not guess or delete)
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

    -- 5. Single existing product found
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

      -- Update mode: update ONLY allowlisted columns explicitly present in this row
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

      -- Only execute UPDATE if at least one column besides updated_at is present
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

    -- 6. New product insertion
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

    -- Deterministic SKU-derived slug (never random!)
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

    -- Preserve exact image URLs verbatim (only btrim)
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

    -- Explicit stock_quantity = 0 MUST stay 0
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

COMMIT;

-- =============================================================================
-- Post-migration verification queries (read-only):
--   1. Confirm RPCs exist and anon cannot execute them:
--      SELECT has_function_privilege('anon', 'public.bulk_import_products_atomic(jsonb, text)', 'EXECUTE'); -- false
--      SELECT has_function_privilege('anon', 'public.allocate_product_sku_batch(integer, text)', 'EXECUTE'); -- false
--      SELECT has_function_privilege('anon', 'public.allocate_product_sort_order_batch(integer, text, integer)', 'EXECUTE'); -- false
--   2. Confirm product_counters has RLS enabled and no public grants:
--      SELECT relrowsecurity FROM pg_class WHERE oid = 'public.product_counters'::regclass; -- true
--   3. Confirm NO unique constraint was added to public.products(code):
--      SELECT conname FROM pg_constraint WHERE conrelid = 'public.products'::regclass AND contype = 'u';
-- =============================================================================
