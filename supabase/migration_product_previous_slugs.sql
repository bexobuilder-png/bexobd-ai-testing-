-- Non-executed migration file: add `previous_slugs` column to `public.products`
-- so if an existing product slug is ever changed, historical links can still resolve.
-- Review manually before running in Supabase SQL Editor.

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS previous_slugs text[] NOT NULL DEFAULT '{}'::text[];

CREATE INDEX IF NOT EXISTS idx_products_previous_slugs_gin
  ON public.products USING gin (previous_slugs);

-- Rollback note:
-- DROP INDEX IF EXISTS public.idx_products_previous_slugs_gin;
-- ALTER TABLE public.products DROP COLUMN IF EXISTS previous_slugs;
