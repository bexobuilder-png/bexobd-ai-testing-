-- Product Management Schema & RLS Policies for Supabase
-- Run this in Supabase SQL Editor if required

-- 1. Ensure categories table exists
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

ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;

-- Categories RLS Policies
-- Allow all operations so categories and subcategories can be managed without RLS conflicts
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Active categories are viewable by everyone" ON public.categories;
DROP POLICY IF EXISTS "Categories viewable by all or admins" ON public.categories;
DROP POLICY IF EXISTS "Admins can insert categories" ON public.categories;
DROP POLICY IF EXISTS "Admins can update categories" ON public.categories;
DROP POLICY IF EXISTS "Admins can delete categories" ON public.categories;
DROP POLICY IF EXISTS "Allow all access to categories" ON public.categories;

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

-- 1b. Ensure subcategories table exists for slim hierarchy metadata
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

CREATE INDEX IF NOT EXISTS idx_subcategories_sub_id ON public.subcategories (sub_id);
CREATE INDEX IF NOT EXISTS idx_subcategories_main_id ON public.subcategories (main_id);
CREATE INDEX IF NOT EXISTS idx_subcategories_sort ON public.subcategories (sort_order ASC);

ALTER TABLE public.subcategories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Subcategories viewable by everyone" ON public.subcategories;
DROP POLICY IF EXISTS "Admins can insert subcategories" ON public.subcategories;
DROP POLICY IF EXISTS "Admins can update subcategories" ON public.subcategories;
DROP POLICY IF EXISTS "Admins can delete subcategories" ON public.subcategories;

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

-- 2. Ensure products table exists and has all required columns
CREATE TABLE IF NOT EXISTS public.products (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT,
  category_id UUID REFERENCES public.categories(id) ON DELETE SET NULL,
  category_name TEXT,
  code TEXT,
  image_url TEXT,
  gallery TEXT[] DEFAULT '{}'::TEXT[],
  reseller_price NUMERIC(10,2) NOT NULL DEFAULT 0,
  regular_price NUMERIC(10,2) NOT NULL DEFAULT 0,
  cost_price NUMERIC(10,2) DEFAULT 0,
  stock_quantity INTEGER DEFAULT 100 NOT NULL,
  stock_status TEXT DEFAULT 'in_stock'::text NOT NULL,
  sizes TEXT[] DEFAULT '{}'::TEXT[],
  colors TEXT[] DEFAULT '{}'::TEXT[],
  is_active BOOLEAN DEFAULT true NOT NULL,
  is_new BOOLEAN DEFAULT false NOT NULL,
  is_boosting BOOLEAN DEFAULT false NOT NULL,
  is_saas BOOLEAN DEFAULT false NOT NULL,
  is_verified BOOLEAN DEFAULT false NOT NULL,
  unit TEXT DEFAULT 'Piece',
  rating NUMERIC(3,1) DEFAULT 5.0,
  is_top_selling BOOLEAN DEFAULT false NOT NULL,
  sort_order INTEGER DEFAULT 0 NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Add any missing columns to products table if table already existed with older schema
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS category_name TEXT;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS code TEXT;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS cost_price NUMERIC(10,2) DEFAULT 0;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS stock_quantity INTEGER DEFAULT 100;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS sizes TEXT[] DEFAULT '{}'::TEXT[];
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS colors TEXT[] DEFAULT '{}'::TEXT[];
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS is_verified BOOLEAN DEFAULT false NOT NULL;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS unit TEXT DEFAULT 'Piece';
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS rating NUMERIC(3,1) DEFAULT 5.0;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS is_boosting BOOLEAN DEFAULT false NOT NULL;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS is_top_selling BOOLEAN DEFAULT false NOT NULL;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS is_saas BOOLEAN DEFAULT false NOT NULL;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS sort_order INTEGER DEFAULT 0 NOT NULL;

CREATE INDEX IF NOT EXISTS idx_products_sort_order ON public.products (sort_order DESC, created_at DESC);

-- Enable RLS on products
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

-- Products RLS Policies
DROP POLICY IF EXISTS "Active products are viewable by authenticated users" ON public.products;
DROP POLICY IF EXISTS "Products viewable by authorized users or admins" ON public.products;
DROP POLICY IF EXISTS "Admins can insert products" ON public.products;
DROP POLICY IF EXISTS "Admins can update products" ON public.products;
DROP POLICY IF EXISTS "Admins can delete products" ON public.products;
DROP POLICY IF EXISTS "Allow all access to products" ON public.products;

CREATE POLICY "Products viewable by everyone"
  ON public.products FOR SELECT
  USING (true);

CREATE POLICY "Admins can insert products"
  ON public.products FOR INSERT
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can update products"
  ON public.products FOR UPDATE
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can delete products"
  ON public.products FOR DELETE
  USING (public.is_admin());

-- 3. Storage bucket and policies for product images
INSERT INTO storage.buckets (id, name, public) 
VALUES ('products', 'products', true) 
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Product images are publicly accessible" ON storage.objects;
CREATE POLICY "Product images are publicly accessible"
ON storage.objects FOR SELECT
USING ( bucket_id = 'products' );

DROP POLICY IF EXISTS "Admins can upload product images" ON storage.objects;
CREATE POLICY "Admins can upload product images"
ON storage.objects FOR INSERT
WITH CHECK ( bucket_id = 'products' AND (public.is_admin() OR auth.role() = 'authenticated') );

DROP POLICY IF EXISTS "Admins can update product images" ON storage.objects;
CREATE POLICY "Admins can update product images"
ON storage.objects FOR UPDATE
USING ( bucket_id = 'products' AND public.is_admin() );

DROP POLICY IF EXISTS "Admins can delete product images" ON storage.objects;
CREATE POLICY "Admins can delete product images"
ON storage.objects FOR DELETE
USING ( bucket_id = 'products' AND public.is_admin() );
