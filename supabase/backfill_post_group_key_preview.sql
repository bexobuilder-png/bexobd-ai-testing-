-- ==============================================================================
-- PREVIEW-ONLY BACKFILL (DO NOT AUTO-EXECUTE)
-- Identifies strong multi-signal split-photo candidates for `post_group_key`.
-- Guardrail: NEVER merges rows by name alone. Requires:
--   1. Non-empty normalized name + exact same category_id, AND
--   2. Distinct image URLs (split photos), AND
--   3. EITHER exact same created_at minute OR exact same code prefix.
-- Step A (below) is strictly READ-ONLY. Review every row before uncommenting Step B.
-- ==============================================================================

-- STEP A: READ-ONLY PREVIEW
WITH normalized AS (
  SELECT
    id,
    name,
    lower(regexp_replace(btrim(COALESCE(name, '')), '\s+', ' ', 'g')) AS norm_name,
    COALESCE(category_id::text, '') AS cat_key,
    date_trunc('minute', created_at) AS created_minute,
    CASE
      WHEN btrim(COALESCE(code, '')) ~ '^[A-Za-z0-9]+[-_][0-9]+$'
        THEN regexp_replace(btrim(code), '[-_][0-9]+$', '')
      ELSE ''
    END AS code_prefix,
    COALESCE(btrim(image_url), '') AS clean_image_url,
    post_group_key
  FROM public.products
  WHERE COALESCE(is_active, true) = true
    AND COALESCE(is_new, false) = true
    AND COALESCE(slug, '') <> 'freelance_service'
    AND (post_group_key IS NULL OR btrim(post_group_key) = '')
),
candidate_groups AS (
  SELECT
    norm_name,
    cat_key,
    created_minute,
    code_prefix,
    'grp_' || md5(norm_name || '|' || cat_key || '|' || COALESCE(code_prefix, '') || '|' || created_minute::text) AS proposed_key,
    COUNT(*) AS member_count,
    COUNT(DISTINCT clean_image_url) AS distinct_photo_count,
    array_agg(id ORDER BY id) AS member_ids
  FROM normalized
  WHERE norm_name <> ''
    AND cat_key <> ''
    AND clean_image_url <> ''
    AND (created_minute IS NOT NULL OR code_prefix <> '')
  GROUP BY norm_name, cat_key, created_minute, code_prefix
  HAVING COUNT(*) > 1
     AND COUNT(DISTINCT clean_image_url) > 1
)
SELECT
  proposed_key,
  norm_name,
  cat_key,
  code_prefix,
  created_minute,
  member_count,
  distinct_photo_count,
  member_ids
FROM candidate_groups
ORDER BY member_count DESC, created_minute DESC NULLS LAST;

-- STEP B: COMMENTED-OUT IDEMPOTENT UPDATE TEMPLATE
-- Only uncomment and execute manually after verifying Step A output line-by-line!
/*
WITH normalized AS (
  SELECT
    id,
    lower(regexp_replace(btrim(COALESCE(name, '')), '\s+', ' ', 'g')) AS norm_name,
    COALESCE(category_id::text, '') AS cat_key,
    date_trunc('minute', created_at) AS created_minute,
    CASE
      WHEN btrim(COALESCE(code, '')) ~ '^[A-Za-z0-9]+[-_][0-9]+$'
        THEN regexp_replace(btrim(code), '[-_][0-9]+$', '')
      ELSE ''
    END AS code_prefix,
    COALESCE(btrim(image_url), '') AS clean_image_url,
    post_group_key
  FROM public.products
  WHERE COALESCE(is_active, true) = true
    AND COALESCE(is_new, false) = true
    AND COALESCE(slug, '') <> 'freelance_service'
    AND (post_group_key IS NULL OR btrim(post_group_key) = '')
),
candidate_groups AS (
  SELECT
    norm_name,
    cat_key,
    created_minute,
    code_prefix,
    'grp_' || md5(norm_name || '|' || cat_key || '|' || COALESCE(code_prefix, '') || '|' || created_minute::text) AS proposed_key
  FROM normalized
  WHERE norm_name <> ''
    AND cat_key <> ''
    AND clean_image_url <> ''
    AND (created_minute IS NOT NULL OR code_prefix <> '')
  GROUP BY norm_name, cat_key, created_minute, code_prefix
  HAVING COUNT(*) > 1
     AND COUNT(DISTINCT clean_image_url) > 1
),
targets AS (
  SELECT n.id, g.proposed_key
  FROM normalized n
  JOIN candidate_groups g
    ON n.norm_name = g.norm_name
   AND n.cat_key = g.cat_key
   AND n.created_minute = g.created_minute
   AND n.code_prefix = g.code_prefix
)
UPDATE public.products p
SET post_group_key = t.proposed_key
FROM targets t
WHERE p.id = t.id
  AND (p.post_group_key IS NULL OR btrim(p.post_group_key) = '');
*/

-- STEP C: READ-ONLY LOW-RES URL REVIEW (Do NOT bulk-rewrite image URLs!)
SELECT
  id,
  name,
  code,
  image_url,
  gallery
FROM public.products
WHERE COALESCE(is_active, true) = true
  AND (
    image_url LIKE '%_S_%'
    OR image_url LIKE '%_thumb.webp%'
    OR gallery::text LIKE '%_S_%'
    OR gallery::text LIKE '%_thumb.webp%'
  )
ORDER BY created_at DESC NULLS LAST
LIMIT 100;
