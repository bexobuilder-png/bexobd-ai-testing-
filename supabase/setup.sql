-- Supabase Schema & RLS Policies for Dropshipping Reseller Platform
-- This file contains the schema for the profile table and its row-level security.

-- 1. Create the Profiles table
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID REFERENCES auth.users(id) ON DELETE CASCADE PRIMARY KEY,
  email TEXT NOT NULL,
  personal_name TEXT NOT NULL,
  business_name TEXT NOT NULL,
  mobile_number TEXT NOT NULL,
  whatsapp_number TEXT,
  district TEXT,
  address TEXT,
  avatar_url TEXT,
  role TEXT DEFAULT 'reseller'::text NOT NULL,
  profile_completed BOOLEAN DEFAULT false NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 2. Enable Row Level Security (RLS) on the table
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- 3. Create RLS Policies
-- Users can view their own profile
CREATE POLICY "Users can view own profile"
  ON public.profiles FOR SELECT
  USING ( auth.uid() = id );

-- Users can insert their own profile during registration / onboarding
CREATE POLICY "Users can create own profile"
  ON public.profiles FOR INSERT
  WITH CHECK ( auth.uid() = id );

-- Users can update their own profile
CREATE POLICY "Users can update own profile"
  ON public.profiles FOR UPDATE
  USING ( auth.uid() = id )
  WITH CHECK ( auth.uid() = id );

-- 4. Set up an updated_at trigger
CREATE OR REPLACE FUNCTION update_modified_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ language 'plpgsql';

CREATE TRIGGER update_profiles_modtime
BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE PROCEDURE update_modified_column();

-- 5. Create Storage Buckets (Avatars & Products)
INSERT INTO storage.buckets (id, name, public) 
VALUES ('avatars', 'avatars', true), ('products', 'products', true) 
ON CONFLICT (id) DO NOTHING;

-- Storage policies for avatars
CREATE POLICY "Avatar images are publicly accessible"
ON storage.objects FOR SELECT
USING ( bucket_id = 'avatars' );

CREATE POLICY "Authenticated users can upload avatars"
ON storage.objects FOR INSERT
WITH CHECK ( bucket_id = 'avatars' AND auth.role() = 'authenticated' );

CREATE POLICY "Users can update their own avatar"
ON storage.objects FOR UPDATE
USING ( bucket_id = 'avatars' AND auth.uid() = owner );

-- 6. Create Categories table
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

CREATE POLICY "Active categories are viewable by everyone"
  ON public.categories FOR SELECT
  USING ( is_active = true );

CREATE TRIGGER update_categories_modtime
BEFORE UPDATE ON public.categories
FOR EACH ROW EXECUTE PROCEDURE update_modified_column();

-- 7. Create Products table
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

ALTER TABLE public.products ADD COLUMN IF NOT EXISTS category_name TEXT;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS code TEXT;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS cost_price NUMERIC(10,2) DEFAULT 0;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS stock_quantity INTEGER DEFAULT 100;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS sizes TEXT[] DEFAULT '{}'::TEXT[];
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS colors TEXT[] DEFAULT '{}'::TEXT[];
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS is_verified BOOLEAN DEFAULT false NOT NULL;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS unit TEXT DEFAULT 'Piece';
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS rating NUMERIC(3,1) DEFAULT 5.0;

ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Active products are viewable by authenticated users"
  ON public.products FOR SELECT
  USING ( is_active = true AND auth.role() = 'authenticated' );

CREATE TRIGGER update_products_modtime
BEFORE UPDATE ON public.products
FOR EACH ROW EXECUTE PROCEDURE update_modified_column();

-- Storage policies for products
CREATE POLICY "Product images are publicly accessible"
ON storage.objects FOR SELECT
USING ( bucket_id = 'products' );

-- Insert default categories
INSERT INTO public.categories (name, slug, description) VALUES
('Electronics', 'electronics', 'Electronic gadgets and devices'),
('Gadgets', 'gadgets', 'Smart gadgets and accessories'),
('Furniture', 'furniture', 'Home and office furniture')
ON CONFLICT (slug) DO NOTHING;

-- Insert sample products
INSERT INTO public.products (name, slug, description, category_id, image_url, reseller_price, regular_price, stock_status, is_new, is_boosting, is_saas, is_top_selling) 
SELECT 'Wireless Noise Cancelling Headphones Pro', 'wireless-noise-cancelling-headphones-pro', 'High-quality noise cancelling headphones with 30-hour battery life.', id, 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=500&q=80', 2000, 2500, 'in_stock', true, true, false, true
FROM public.categories WHERE slug = 'electronics'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.products (name, slug, description, category_id, image_url, reseller_price, regular_price, stock_status, is_new, is_boosting, is_saas, is_top_selling) 
SELECT 'Smart Fitness Watch Series 7', 'smart-fitness-watch-series-7', 'Advanced fitness tracking, heart rate monitor, and water resistant.', id, 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=500&q=80', 1500, 1850, 'in_stock', true, false, false, true
FROM public.categories WHERE slug = 'gadgets'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.products (name, slug, description, category_id, image_url, reseller_price, regular_price, stock_status, is_new, is_boosting, is_saas, is_top_selling) 
SELECT 'Ergonomic Office Chair', 'ergonomic-office-chair', 'Comfortable ergonomic chair with lumbar support.', id, 'https://images.unsplash.com/photo-1505843490538-5133c6c7d0e1?w=500&q=80', 3500, 4200, 'low_stock', false, true, false, false
FROM public.categories WHERE slug = 'furniture'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.products (name, slug, description, category_id, image_url, reseller_price, regular_price, stock_status, is_new, is_boosting, is_saas, is_top_selling) 
SELECT 'Cloud Storage 1TB (1 Year)', 'cloud-storage-1tb-1-year', 'Secure cloud storage solution for your digital assets.', NULL, 'https://images.unsplash.com/photo-1544197150-b99a580bb7a8?w=500&q=80', 1000, 1500, 'in_stock', false, false, true, true
ON CONFLICT (slug) DO NOTHING;

