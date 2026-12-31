-- ==============================================================================
-- BexoBD: Idempotent Preview & Deduplication Migration for Duplicate Subcategories
-- DO NOT EXECUTE AUTOMATICALLY IN PRODUCTION — REVIEW & RUN MANUALLY IN SQL EDITOR.
-- ==============================================================================
-- What this script does:
--   1. Audits duplicate sibling categories/subcategories matching normalized
--      (parent_key, normalized_name) — e.g., 5 "Electronics devices" rows where 4 are empty.
--   2. Picks a single canonical record per group:
--        Priority: most linked products > is_active = true > lowest sort_order > earliest created_at > lowest id
--   3. Remaps any `public.products.category_id` referencing a duplicate ID to the canonical ID.
--   4. Deletes ONLY verified empty duplicate `public.categories` rows (zero referencing products).
--   5. Deduplicates `public.subcategories` rows by normalized (main_id, name) keeping canonical.
--   6. Emits an exact summary of remapped products and deleted duplicates.
--
-- ==============================================================================
-- ROLLBACK NOTE:
--   - Run Step 0 (Read-only Preview) first, or wrap everything inside a transaction
--     and verify counts before changing `ROLLBACK;` to `COMMIT;`.
--   - Before executing `COMMIT;`, you can snapshot affected tables safely with:
--       CREATE TABLE IF NOT EXISTS public._backup_categories_dedupe AS SELECT * FROM public.categories;
--       CREATE TABLE IF NOT EXISTS public._backup_subcategories_dedupe AS SELECT * FROM public.subcategories;
--       CREATE TABLE IF NOT EXISTS public._backup_products_cat_dedupe AS SELECT id, category_id FROM public.products;
--   - To restore if needed:
--       UPDATE public.products p SET category_id = b.category_id FROM public._backup_products_cat_dedupe b WHERE p.id = b.id;
--       INSERT INTO public.categories SELECT * FROM public._backup_categories_dedupe ON CONFLICT (id) DO NOTHING;
--       INSERT INTO public.subcategories SELECT * FROM public._backup_subcategories_dedupe ON CONFLICT (id) DO NOTHING;
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- STEP 0: READ-ONLY PREVIEW (safe to run standalone before migrating)
-- ------------------------------------------------------------------------------
WITH product_counts AS (
  SELECT category_id, COUNT(*) AS cnt
  FROM public.products
  WHERE category_id IS NOT NULL
  GROUP BY category_id
),
ranked AS (
  SELECT
    c.id,
    c.name,
    c.slug,
    c.is_active,
    c.sort_order,
    c.created_at,
    lower(regexp_replace(btrim(COALESCE(c.name, '')), '\s+', ' ', 'g')) AS norm_name,
    CASE
      WHEN c.slug LIKE '%---%' THEN lower(split_part(c.slug, '---', 1))
      WHEN c.slug LIKE '%--%' THEN lower(split_part(c.slug, '--', 1))
      WHEN c.description IS NOT NULL AND left(btrim(c.description), 1) = '{'
        THEN lower(COALESCE((c.description::jsonb)->>'main_id', ''))
      ELSE ''
    END AS parent_key,
    COALESCE(pc.cnt, 0) AS linked_products,
    ROW_NUMBER() OVER (
      PARTITION BY
        CASE
          WHEN c.slug LIKE '%---%' THEN lower(split_part(c.slug, '---', 1))
          WHEN c.slug LIKE '%--%' THEN lower(split_part(c.slug, '--', 1))
          WHEN c.description IS NOT NULL AND left(btrim(c.description), 1) = '{'
            THEN lower(COALESCE((c.description::jsonb)->>'main_id', ''))
          ELSE ''
        END,
        lower(regexp_replace(btrim(COALESCE(c.name, '')), '\s+', ' ', 'g'))
      ORDER BY
        COALESCE(pc.cnt, 0) DESC,
        COALESCE(c.is_active, true) DESC,
        COALESCE(c.sort_order, 9999) ASC,
        c.created_at ASC NULLS LAST,
        c.id ASC
    ) AS rn
  FROM public.categories c
  LEFT JOIN product_counts pc ON pc.category_id = c.id
  WHERE COALESCE(btrim(c.name), '') <> ''
),
groups_with_dups AS (
  SELECT parent_key, norm_name
  FROM ranked
  GROUP BY parent_key, norm_name
  HAVING COUNT(*) > 1
)
SELECT
  r.parent_key,
  r.norm_name,
  CASE WHEN r.rn = 1 THEN 'KEEP_CANONICAL' ELSE 'MERGE_AND_DELETE_IF_EMPTY' END AS action,
  r.id,
  r.slug,
  r.is_active,
  r.sort_order,
  r.linked_products,
  r.created_at
FROM ranked r
JOIN groups_with_dups g ON g.parent_key = r.parent_key AND g.norm_name = r.norm_name
ORDER BY r.parent_key, r.norm_name, r.rn;

-- ------------------------------------------------------------------------------
-- STEP 1: SAFE IDEMPOTENT MIGRATION (Change ROLLBACK to COMMIT after reviewing)
-- ------------------------------------------------------------------------------
BEGIN;

CREATE TEMP TABLE _cat_dedupe_map ON COMMIT DROP AS
WITH product_counts AS (
  SELECT category_id, COUNT(*) AS cnt
  FROM public.products
  WHERE category_id IS NOT NULL
  GROUP BY category_id
),
ranked AS (
  SELECT
    c.id,
    c.name,
    c.slug,
    lower(regexp_replace(btrim(COALESCE(c.name, '')), '\s+', ' ', 'g')) AS norm_name,
    CASE
      WHEN c.slug LIKE '%---%' THEN lower(split_part(c.slug, '---', 1))
      WHEN c.slug LIKE '%--%' THEN lower(split_part(c.slug, '--', 1))
      WHEN c.description IS NOT NULL AND left(btrim(c.description), 1) = '{'
        THEN lower(COALESCE((c.description::jsonb)->>'main_id', ''))
      ELSE ''
    END AS parent_key,
    COALESCE(pc.cnt, 0) AS linked_products,
    FIRST_VALUE(c.id) OVER (
      PARTITION BY
        CASE
          WHEN c.slug LIKE '%---%' THEN lower(split_part(c.slug, '---', 1))
          WHEN c.slug LIKE '%--%' THEN lower(split_part(c.slug, '--', 1))
          WHEN c.description IS NOT NULL AND left(btrim(c.description), 1) = '{'
            THEN lower(COALESCE((c.description::jsonb)->>'main_id', ''))
          ELSE ''
        END,
        lower(regexp_replace(btrim(COALESCE(c.name, '')), '\s+', ' ', 'g'))
      ORDER BY
        COALESCE(pc.cnt, 0) DESC,
        COALESCE(c.is_active, true) DESC,
        COALESCE(c.sort_order, 9999) ASC,
        c.created_at ASC NULLS LAST,
        c.id ASC
    ) AS canonical_id
  FROM public.categories c
  LEFT JOIN product_counts pc ON pc.category_id = c.id
  WHERE COALESCE(btrim(c.name), '') <> ''
)
SELECT
  id AS duplicate_id,
  canonical_id,
  parent_key,
  norm_name,
  slug AS duplicate_slug,
  linked_products AS initial_linked_products
FROM ranked
WHERE id <> canonical_id;

-- 1a. Remap products from duplicate category IDs to their canonical ID
WITH remapped_products AS (
  UPDATE public.products p
  SET category_id = m.canonical_id,
      updated_at = timezone('utc'::text, now())
  FROM _cat_dedupe_map m
  WHERE p.category_id = m.duplicate_id
    AND m.duplicate_id <> m.canonical_id
  RETURNING p.id AS product_id, m.duplicate_id, m.canonical_id
)
SELECT COUNT(*) AS remapped_product_count FROM remapped_products;

-- 1b. Delete ONLY verified empty duplicate rows in public.categories
WITH deleted_cats AS (
  DELETE FROM public.categories c
  USING _cat_dedupe_map m
  WHERE c.id = m.duplicate_id
    AND NOT EXISTS (
      SELECT 1 FROM public.products p WHERE p.category_id = c.id
    )
  RETURNING c.id, c.name, c.slug, m.canonical_id
)
SELECT COUNT(*) AS deleted_empty_categories_count FROM deleted_cats;

-- 1c. Deduplicate public.subcategories by normalized (main_id, name), keeping
--     rows still referenced by an active public.categories slug or lowest sort_order.
CREATE TEMP TABLE _sub_dedupe_map ON COMMIT DROP AS
WITH sub_ranked AS (
  SELECT
    s.id,
    s.sub_id,
    s.main_id,
    s.slug,
    lower(regexp_replace(btrim(COALESCE(s.name, s.sub_name, '')), '\s+', ' ', 'g')) AS norm_name,
    EXISTS (
      SELECT 1 FROM public.categories c
      WHERE c.slug = s.slug OR c.slug = s.sub_id
    ) AS has_live_category,
    ROW_NUMBER() OVER (
      PARTITION BY
        lower(btrim(COALESCE(s.main_id, ''))),
        lower(regexp_replace(btrim(COALESCE(s.name, s.sub_name, '')), '\s+', ' ', 'g'))
      ORDER BY
        (CASE WHEN EXISTS (SELECT 1 FROM public.categories c WHERE c.slug = s.slug OR c.slug = s.sub_id) THEN 0 ELSE 1 END) ASC,
        COALESCE(s.is_active, true) DESC,
        COALESCE(s.sort_order, 9999) ASC,
        s.created_at ASC NULLS LAST,
        s.id ASC
    ) AS rn
  FROM public.subcategories s
  WHERE COALESCE(s.is_main, false) = false
    AND COALESCE(btrim(COALESCE(s.name, s.sub_name, '')), '') <> ''
)
SELECT id AS duplicate_row_id, sub_id, main_id, norm_name, slug
FROM sub_ranked
WHERE rn > 1
  AND has_live_category = false;

WITH deleted_subs AS (
  DELETE FROM public.subcategories s
  USING _sub_dedupe_map m
  WHERE s.id = m.duplicate_row_id
  RETURNING s.id, s.sub_id, s.main_id, s.name
)
SELECT COUNT(*) AS deleted_empty_subcategories_count FROM deleted_subs;

-- Review output before switching ROLLBACK to COMMIT:
SELECT * FROM _cat_dedupe_map ORDER BY parent_key, norm_name, duplicate_id;

ROLLBACK;
-- Change ROLLBACK above to COMMIT; ONLY after verifying the preview & counts!
