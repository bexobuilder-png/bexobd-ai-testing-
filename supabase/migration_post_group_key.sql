-- ==============================================================================
-- MIGRATION (DO NOT AUTO-EXECUTE): Add explicit `post_group_key` to public.products
-- Purpose: Allow explicitly grouping split photo rows into a single logical post
--          without guessing or accidentally merging unrelated products by name.
-- Run manually ONLY after reviewing `audit_new_posts_readonly.sql`.
-- ==============================================================================

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS post_group_key text;

CREATE INDEX IF NOT EXISTS idx_products_post_group_key
  ON public.products (post_group_key)
  WHERE post_group_key IS NOT NULL AND btrim(post_group_key) <> '';

COMMENT ON COLUMN public.products.post_group_key IS
  'Optional explicit grouping key linking multiple split product rows into one multi-photo post. Leave NULL for normal single-row products with gallery[].';
