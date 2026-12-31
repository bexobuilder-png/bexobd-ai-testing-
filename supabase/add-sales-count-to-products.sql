-- =====================================================================================
-- BexoBD: Add missing 'sales_count' column to products table (Optional Migration)
-- =====================================================================================
-- If you want database-level sales counting tracked per product:
-- Open your Supabase Dashboard -> SQL Editor -> New Query -> Paste this & Click Run.
-- =====================================================================================

ALTER TABLE public.products ADD COLUMN IF NOT EXISTS sales_count INTEGER NOT NULL DEFAULT 0;

-- Optional index for faster sorting if sales_count is heavily queried in the future:
CREATE INDEX IF NOT EXISTS idx_products_sales_count ON public.products (sales_count DESC NULLS LAST);
