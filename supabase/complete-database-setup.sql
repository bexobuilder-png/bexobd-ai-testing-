-- =====================================================================================
-- BexoBD: Complete Database Setup & Pending Migrations (Master Script)
-- =====================================================================================
-- Instructions:
-- 1. Open your Supabase Dashboard -> Project -> SQL Editor
-- 2. Click "New Query", paste this entire script, and click "Run"
-- 3. This script is fully idempotent (safe to run multiple times without losing any data)
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- 1. PROFILES TABLE & ADMIN PRIVILEGES
-- -------------------------------------------------------------------------------------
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
  account_status TEXT DEFAULT 'active'::text NOT NULL,
  profile_completed BOOLEAN DEFAULT false NOT NULL,
  wallet_balance NUMERIC(10,2) DEFAULT 0 NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Ensure all new columns exist on profiles
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS account_status TEXT DEFAULT 'active'::text NOT NULL;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS wallet_balance NUMERIC(10,2) DEFAULT 0 NOT NULL;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS whatsapp_number TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS district TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS address TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS thana TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS union_area TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS facebook_page TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS facebook_url TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS business_description TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS seller_code TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS account_type TEXT DEFAULT 'regular_seller';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS verification_status TEXT DEFAULT 'verified';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS notification_preferences JSONB DEFAULT '{"order_updates": true, "balance_payout": true, "product_announcements": true, "marketing_promos": false}'::jsonb;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS referred_by_code TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS referral_code TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS order_count INTEGER DEFAULT 0;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_seller BOOLEAN DEFAULT false;

-- Admin Check Function (Designated Admin: bexobuilder@gmail.com)
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles 
    WHERE id = auth.uid() AND lower(email) = 'bexobuilder@gmail.com'
  );
$$ LANGUAGE sql SECURITY DEFINER;

-- Enable RLS on profiles
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own profile" ON public.profiles;
DROP POLICY IF EXISTS "Users can view own profile or admins view all" ON public.profiles;
CREATE POLICY "Users can view own profile or admins view all"
  ON public.profiles FOR SELECT
  USING ( auth.uid() = id OR public.is_admin() );

DROP POLICY IF EXISTS "Users can create own profile" ON public.profiles;
CREATE POLICY "Users can create own profile"
  ON public.profiles FOR INSERT
  WITH CHECK ( auth.uid() = id );

DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
DROP POLICY IF EXISTS "Users can update own profile or admins update all" ON public.profiles;
CREATE POLICY "Users can update own profile or admins update all"
  ON public.profiles FOR UPDATE
  USING ( auth.uid() = id OR public.is_admin() )
  WITH CHECK ( auth.uid() = id OR public.is_admin() );

-- Protect admin role from unauthorized alteration
CREATE OR REPLACE FUNCTION public.protect_admin_fields()
RETURNS TRIGGER AS $$
BEGIN
  IF NOT public.is_admin() THEN
    NEW.role = OLD.role;
    NEW.account_status = OLD.account_status;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS protect_admin_fields_trigger ON public.profiles;
CREATE TRIGGER protect_admin_fields_trigger
BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE PROCEDURE public.protect_admin_fields();

-- Set bexobuilder@gmail.com as Admin
UPDATE public.profiles
SET role = 'admin', account_status = 'active'
WHERE lower(email) = 'bexobuilder@gmail.com';

-- Automatic Profile Initialization Trigger for OAuth (Facebook / Google) & Email Signups
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
DECLARE
  v_name TEXT;
  v_avatar TEXT;
  v_email TEXT;
  v_role TEXT;
BEGIN
  v_email := COALESCE(NEW.email, NEW.raw_user_meta_data->>'email', '');
  v_name := COALESCE(
    NEW.raw_user_meta_data->>'personal_name',
    NEW.raw_user_meta_data->>'full_name',
    NEW.raw_user_meta_data->>'name',
    ''
  );
  v_avatar := COALESCE(
    NEW.raw_user_meta_data->>'avatar_url',
    NEW.raw_user_meta_data->>'picture',
    NULL
  );
  v_role := CASE WHEN lower(v_email) = 'bexobuilder@gmail.com' THEN 'admin' ELSE 'reseller' END;

  INSERT INTO public.profiles (
    id,
    email,
    personal_name,
    business_name,
    mobile_number,
    avatar_url,
    role,
    account_status,
    profile_completed
  )
  VALUES (
    NEW.id,
    v_email,
    v_name,
    CASE WHEN v_name != '' THEN v_name || ' Store' ELSE '' END,
    COALESCE(NEW.phone, NEW.raw_user_meta_data->>'mobile_number', ''),
    v_avatar,
    v_role,
    'active',
    CASE WHEN v_role = 'admin' THEN true ELSE false END
  )
  ON CONFLICT (id) DO UPDATE SET
    email = CASE WHEN public.profiles.email = '' THEN EXCLUDED.email ELSE public.profiles.email END,
    personal_name = CASE WHEN public.profiles.personal_name = '' THEN EXCLUDED.personal_name ELSE public.profiles.personal_name END,
    avatar_url = COALESCE(public.profiles.avatar_url, EXCLUDED.avatar_url);

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE PROCEDURE public.handle_new_user();

-- -------------------------------------------------------------------------------------
-- 2. STORAGE BUCKETS (Avatars & Products)
-- -------------------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public) 
VALUES ('avatars', 'avatars', true), ('products', 'products', true) 
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Avatar images are publicly accessible" ON storage.objects;
CREATE POLICY "Avatar images are publicly accessible"
ON storage.objects FOR SELECT
USING ( bucket_id = 'avatars' );

DROP POLICY IF EXISTS "Authenticated users can upload avatars" ON storage.objects;
CREATE POLICY "Authenticated users can upload avatars"
ON storage.objects FOR INSERT
WITH CHECK ( bucket_id = 'avatars' AND auth.role() = 'authenticated' );

DROP POLICY IF EXISTS "Users can update their own avatar" ON storage.objects;
CREATE POLICY "Users can update their own avatar"
ON storage.objects FOR UPDATE
USING ( bucket_id = 'avatars' AND auth.uid() = owner );

-- -------------------------------------------------------------------------------------
-- 3. CATEGORIES & PRODUCTS CATALOG
-- -------------------------------------------------------------------------------------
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

DROP POLICY IF EXISTS "Allow all access to categories" ON public.categories;
DROP POLICY IF EXISTS "Allow all access for categories" ON public.categories;
DROP POLICY IF EXISTS "Categories viewable by everyone" ON public.categories;
CREATE POLICY "Categories viewable by everyone"
  ON public.categories FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Admins can insert categories" ON public.categories;
CREATE POLICY "Admins can insert categories"
  ON public.categories FOR INSERT
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can update categories" ON public.categories;
CREATE POLICY "Admins can update categories"
  ON public.categories FOR UPDATE
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can delete categories" ON public.categories;
CREATE POLICY "Admins can delete categories"
  ON public.categories FOR DELETE
  USING (public.is_admin());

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

-- Ensure all product columns exist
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

ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow all access to products" ON public.products;
DROP POLICY IF EXISTS "Allow all access for products" ON public.products;
DROP POLICY IF EXISTS "Products viewable by authorized users or admins" ON public.products;
DROP POLICY IF EXISTS "Products viewable by everyone" ON public.products;
CREATE POLICY "Products viewable by everyone"
  ON public.products FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Admins can insert products" ON public.products;
CREATE POLICY "Admins can insert products"
  ON public.products FOR INSERT
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can update products" ON public.products;
CREATE POLICY "Admins can update products"
  ON public.products FOR UPDATE
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can delete products" ON public.products;
CREATE POLICY "Admins can delete products"
  ON public.products FOR DELETE
  USING (public.is_admin());

-- -------------------------------------------------------------------------------------
-- 4. ORDERS & ORDER ITEMS
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.orders (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  order_number TEXT NOT NULL UNIQUE,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  total_items INTEGER NOT NULL DEFAULT 0,
  product_subtotal NUMERIC(10,2) NOT NULL DEFAULT 0,
  delivery_charge NUMERIC(10,2) NOT NULL DEFAULT 0,
  discount NUMERIC(10,2) NOT NULL DEFAULT 0,
  total_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL,
  payment_status TEXT NOT NULL DEFAULT 'Pending',
  order_status TEXT NOT NULL DEFAULT 'Pending',
  delivery_status TEXT NOT NULL DEFAULT 'Not Processed',
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  delivery_address TEXT NOT NULL,
  delivery_district TEXT NOT NULL,
  delivery_area TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own orders" ON public.orders;
CREATE POLICY "Users can view own orders"
  ON public.orders FOR SELECT
  USING ( auth.uid() = user_id OR public.is_admin() );

DROP POLICY IF EXISTS "Users can create own orders" ON public.orders;
CREATE POLICY "Users can create own orders"
  ON public.orders FOR INSERT
  WITH CHECK ( auth.uid() = user_id );

DROP POLICY IF EXISTS "Users can update own orders" ON public.orders;
CREATE POLICY "Users can update own orders"
  ON public.orders FOR UPDATE
  USING ( auth.uid() = user_id OR public.is_admin() )
  WITH CHECK ( auth.uid() = user_id OR public.is_admin() );

CREATE TABLE IF NOT EXISTS public.order_items (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  order_id UUID REFERENCES public.orders(id) ON DELETE CASCADE NOT NULL,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  product_name TEXT NOT NULL,
  product_image TEXT,
  category_name TEXT,
  subcategory_name TEXT,
  quantity INTEGER NOT NULL DEFAULT 1,
  unit_price NUMERIC(10,2) NOT NULL DEFAULT 0,
  subtotal NUMERIC(10,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own order items" ON public.order_items;
CREATE POLICY "Users can view own order items"
  ON public.order_items FOR SELECT
  USING ( EXISTS (SELECT 1 FROM public.orders WHERE id = order_items.order_id AND (user_id = auth.uid() OR public.is_admin())) );

DROP POLICY IF EXISTS "Users can create own order items" ON public.order_items;
CREATE POLICY "Users can create own order items"
  ON public.order_items FOR INSERT
  WITH CHECK ( EXISTS (SELECT 1 FROM public.orders WHERE id = order_items.order_id AND user_id = auth.uid()) );

-- Safe optional columns on orders & order_items
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS profit NUMERIC(10,2) DEFAULT 0;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS reseller_profit NUMERIC(10,2) DEFAULT 0;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS wholesale_subtotal NUMERIC(10,2) DEFAULT 0;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS notes TEXT;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS advance_delivery_charge BOOLEAN DEFAULT false;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS delivery_area TEXT;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS courier_name TEXT;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS tracking_id TEXT;

ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS wholesale_price NUMERIC(10,2) DEFAULT 0;
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS selling_price NUMERIC(10,2) DEFAULT 0;
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS profit NUMERIC(10,2) DEFAULT 0;

-- -------------------------------------------------------------------------------------
-- 5. SUPPORT TICKETS & MESSAGES
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.support_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  ticket_number TEXT NOT NULL UNIQUE,
  subject TEXT NOT NULL,
  category TEXT NOT NULL,
  priority TEXT NOT NULL CHECK (priority IN ('high', 'medium', 'low')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own tickets" ON public.support_tickets;
CREATE POLICY "Users can view their own tickets"
  ON public.support_tickets FOR SELECT
  USING ( auth.uid() = user_id OR public.is_admin() );

DROP POLICY IF EXISTS "Users can create their own tickets" ON public.support_tickets;
CREATE POLICY "Users can create their own tickets"
  ON public.support_tickets FOR INSERT
  WITH CHECK ( auth.uid() = user_id );

DROP POLICY IF EXISTS "Users can update their own tickets" ON public.support_tickets;
CREATE POLICY "Users can update their own tickets"
  ON public.support_tickets FOR UPDATE
  USING ( auth.uid() = user_id OR public.is_admin() )
  WITH CHECK ( auth.uid() = user_id OR public.is_admin() );

CREATE TABLE IF NOT EXISTS public.support_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sender TEXT NOT NULL CHECK (sender IN ('user', 'support')),
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view messages for their tickets" ON public.support_messages;
CREATE POLICY "Users can view messages for their tickets"
  ON public.support_messages FOR SELECT
  USING ( 
    EXISTS (
      SELECT 1 FROM public.support_tickets 
      WHERE support_tickets.id = support_messages.ticket_id 
      AND (support_tickets.user_id = auth.uid() OR public.is_admin())
    )
  );

DROP POLICY IF EXISTS "Users can insert messages to their tickets" ON public.support_messages;
CREATE POLICY "Users can insert messages to their tickets"
  ON public.support_messages FOR INSERT
  WITH CHECK ( 
    EXISTS (
      SELECT 1 FROM public.support_tickets 
      WHERE support_tickets.id = support_messages.ticket_id 
      AND (support_tickets.user_id = auth.uid() OR public.is_admin())
    )
  );

-- -------------------------------------------------------------------------------------
-- 6. WITHDRAWALS & PAYOUT ACCOUNTS (Bank & MFS Accounts)
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.withdrawals (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  amount NUMERIC(10,2) NOT NULL,
  payment_method TEXT NOT NULL,
  account_number TEXT NOT NULL,
  account_type TEXT DEFAULT 'Personal',
  bank_name TEXT,
  bank_branch TEXT,
  account_holder TEXT,
  status TEXT DEFAULT 'Pending' CHECK (status IN ('Pending', 'Processing', 'Completed', 'Rejected')),
  admin_note TEXT,
  trx_id TEXT,
  is_passive BOOLEAN DEFAULT false,
  biometric_verified BOOLEAN DEFAULT false,
  biometric_verified_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

ALTER TABLE public.withdrawals ADD COLUMN IF NOT EXISTS is_passive BOOLEAN DEFAULT false;
ALTER TABLE public.withdrawals ADD COLUMN IF NOT EXISTS biometric_verified BOOLEAN DEFAULT false;
ALTER TABLE public.withdrawals ADD COLUMN IF NOT EXISTS biometric_verified_at TIMESTAMP WITH TIME ZONE;

CREATE INDEX IF NOT EXISTS idx_withdrawals_user_created 
  ON public.withdrawals (user_id, created_at DESC);

ALTER TABLE public.withdrawals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own withdrawals" ON public.withdrawals;
CREATE POLICY "Users can view own withdrawals"
  ON public.withdrawals FOR SELECT
  USING ( auth.uid() = user_id OR public.is_admin() );

DROP POLICY IF EXISTS "Users can insert own withdrawals" ON public.withdrawals;
CREATE POLICY "Users can insert own withdrawals"
  ON public.withdrawals FOR INSERT
  WITH CHECK ( auth.uid() = user_id );

DROP POLICY IF EXISTS "Admins can manage all withdrawals" ON public.withdrawals;
CREATE POLICY "Admins can manage all withdrawals"
  ON public.withdrawals FOR ALL
  USING ( public.is_admin() )
  WITH CHECK ( public.is_admin() );

-- Saved Payout Accounts (bKash / Nagad / Rocket / Bank)
CREATE TABLE IF NOT EXISTS public.payout_accounts (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  account_type TEXT NOT NULL, -- 'bKash', 'Nagad', 'Rocket', 'Bank'
  account_number TEXT NOT NULL,
  bank_name TEXT,
  account_holder TEXT,
  branch_name TEXT,
  is_default BOOLEAN DEFAULT false,
  status TEXT DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  biometric_credential_id TEXT,
  biometric_verified BOOLEAN DEFAULT false,
  verified_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

ALTER TABLE public.payout_accounts ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'active';
ALTER TABLE public.payout_accounts ADD COLUMN IF NOT EXISTS biometric_credential_id TEXT;
ALTER TABLE public.payout_accounts ADD COLUMN IF NOT EXISTS biometric_verified BOOLEAN DEFAULT false;
ALTER TABLE public.payout_accounts ADD COLUMN IF NOT EXISTS verified_at TIMESTAMP WITH TIME ZONE;

CREATE INDEX IF NOT EXISTS idx_payout_accounts_user 
  ON public.payout_accounts (user_id, created_at DESC);

ALTER TABLE public.payout_accounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own payout accounts" ON public.payout_accounts;
CREATE POLICY "Users can view own payout accounts"
  ON public.payout_accounts FOR SELECT
  USING ( auth.uid() = user_id OR public.is_admin() );

DROP POLICY IF EXISTS "Users can insert own payout accounts" ON public.payout_accounts;
CREATE POLICY "Users can insert own payout accounts"
  ON public.payout_accounts FOR INSERT
  WITH CHECK ( auth.uid() = user_id );

DROP POLICY IF EXISTS "Users can update own payout accounts" ON public.payout_accounts;
CREATE POLICY "Users can update own payout accounts"
  ON public.payout_accounts FOR UPDATE
  USING ( auth.uid() = user_id OR public.is_admin() )
  WITH CHECK ( auth.uid() = user_id OR public.is_admin() );

DROP POLICY IF EXISTS "Users can delete own payout accounts" ON public.payout_accounts;
CREATE POLICY "Users can delete own payout accounts"
  ON public.payout_accounts FOR DELETE
  USING ( auth.uid() = user_id OR public.is_admin() );

-- -------------------------------------------------------------------------------------
-- 7. WALLET TRANSACTIONS & DYNAMIC LEDGER
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.wallet_transactions (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  trx_type TEXT NOT NULL CHECK (trx_type IN ('credit', 'debit')),
  amount NUMERIC(10,2) NOT NULL,
  running_balance NUMERIC(10,2) NOT NULL DEFAULT 0,
  title TEXT NOT NULL,
  details TEXT,
  reference_id TEXT,
  reference_type TEXT,
  status TEXT DEFAULT 'completed',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_wallet_transactions_user_created 
  ON public.wallet_transactions (user_id, created_at DESC);

ALTER TABLE public.wallet_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own transactions" ON public.wallet_transactions;
CREATE POLICY "Users can view own transactions"
  ON public.wallet_transactions FOR SELECT
  USING ( auth.uid() = user_id OR public.is_admin() );

DROP POLICY IF EXISTS "Users can insert own transactions" ON public.wallet_transactions;
CREATE POLICY "Users can insert own transactions"
  ON public.wallet_transactions FOR INSERT
  WITH CHECK ( auth.uid() = user_id OR public.is_admin() );

DROP POLICY IF EXISTS "Admins can manage all transactions" ON public.wallet_transactions;
CREATE POLICY "Admins can manage all transactions"
  ON public.wallet_transactions FOR ALL
  USING ( public.is_admin() )
  WITH CHECK ( public.is_admin() );

-- -------------------------------------------------------------------------------------
-- 8. VIDEO SETTINGS, PAYMENT METHODS & PREMIUM / RECHARGE REQUESTS
-- (Supports: Premium Video Requests, Freelance Orders, Mobile Recharge & Wifi Bills)
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.video_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  youtube_url TEXT NOT NULL DEFAULT 'https://www.youtube.com',
  premium_group_url TEXT NOT NULL DEFAULT '',
  premium_price NUMERIC NOT NULL DEFAULT 500,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

INSERT INTO public.video_settings (id, youtube_url, premium_group_url, premium_price)
VALUES ('default', 'https://www.youtube.com', '', 500)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.payment_methods (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  number TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'Personal',
  instruction TEXT DEFAULT '',
  is_active BOOLEAN DEFAULT true NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

INSERT INTO public.payment_methods (id, name, number, type, instruction, is_active)
VALUES 
  ('pm-bkash-1', 'bKash', '01613071344', 'Personal', 'বিকাশ সেন্ড মানি (Send Money) করে TrxID দিন।', true),
  ('pm-nagad-1', 'Nagad', '01613071344', 'Personal', 'নগদ সেন্ড মানি (Send Money) করে TrxID দিন।', true),
  ('pm-mcash-1', 'mCash', '01613071344', 'Personal', 'এমক্যাশ সেন্ড মানি করে TrxID দিন।', true)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.premium_video_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  user_name TEXT NOT NULL,
  user_phone TEXT NOT NULL,
  user_email TEXT DEFAULT '',
  payment_method TEXT NOT NULL,
  payment_number TEXT NOT NULL,
  sender_number TEXT NOT NULL,
  trx_id TEXT NOT NULL,
  amount NUMERIC NOT NULL DEFAULT 500,
  status TEXT NOT NULL DEFAULT 'pending', -- 'pending', 'approved', 'rejected'
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
  approved_at TIMESTAMP WITH TIME ZONE,
  admin_note TEXT DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_premium_video_user 
  ON public.premium_video_requests (user_id, created_at DESC);

ALTER TABLE public.video_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_methods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.premium_video_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can manage video settings" ON public.video_settings;
CREATE POLICY "Admins can manage video settings" 
  ON public.video_settings FOR ALL 
  USING (public.is_admin()) 
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Anyone can view course settings" ON public.video_settings;
CREATE POLICY "Anyone can view course settings" 
  ON public.video_settings FOR SELECT 
  USING (id = 'course');

CREATE OR REPLACE FUNCTION public.get_video_settings_secure()
RETURNS TABLE (
  youtube_url TEXT,
  premium_group_url TEXT,
  premium_price NUMERIC,
  updated_at TIMESTAMP WITH TIME ZONE
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_admin BOOLEAN;
  v_approved BOOLEAN;
  v_settings public.video_settings%ROWTYPE;
BEGIN
  SELECT * INTO v_settings FROM public.video_settings WHERE id = 'default';
  v_is_admin := public.is_admin();

  IF v_is_admin THEN
    RETURN QUERY SELECT v_settings.youtube_url, v_settings.premium_group_url, v_settings.premium_price, v_settings.updated_at;
    RETURN;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.premium_video_requests
    WHERE user_id = auth.uid()::text AND status = 'approved'
  ) INTO v_approved;

  IF v_approved THEN
    RETURN QUERY SELECT v_settings.youtube_url, v_settings.premium_group_url, v_settings.premium_price, v_settings.updated_at;
  ELSE
    RETURN QUERY SELECT v_settings.youtube_url, ''::TEXT, v_settings.premium_price, v_settings.updated_at;
  END IF;
END;
$$;

DROP POLICY IF EXISTS "Anyone can view active payment methods" ON public.payment_methods;
CREATE POLICY "Anyone can view active payment methods" 
  ON public.payment_methods FOR SELECT 
  USING (true);

DROP POLICY IF EXISTS "Admins can manage payment methods" ON public.payment_methods;
CREATE POLICY "Admins can manage payment methods" 
  ON public.payment_methods FOR ALL 
  USING (public.is_admin()) 
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Users can create premium video request" ON public.premium_video_requests;
CREATE POLICY "Users can create premium video request" 
  ON public.premium_video_requests FOR INSERT 
  WITH CHECK (auth.role() = 'authenticated' AND auth.uid()::text = user_id);

DROP POLICY IF EXISTS "Users can view own request or admins view all" ON public.premium_video_requests;
CREATE POLICY "Users can view own request or admins view all" 
  ON public.premium_video_requests FOR SELECT 
  USING (auth.uid()::text = user_id OR public.is_admin());

DROP POLICY IF EXISTS "Admins can update request" ON public.premium_video_requests;
CREATE POLICY "Admins can update request" 
  ON public.premium_video_requests FOR UPDATE 
  USING (public.is_admin()) 
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can delete request" ON public.premium_video_requests;
CREATE POLICY "Admins can delete request" 
  ON public.premium_video_requests FOR DELETE 
  USING (public.is_admin());

-- -------------------------------------------------------------------------------------
-- 11. BEXO BD MOBILE RECHARGE & WIFI BILLS
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.mobile_recharges (
  id TEXT PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  user_name TEXT NOT NULL,
  user_email TEXT DEFAULT '',
  recipient_number TEXT NOT NULL,
  operator TEXT NOT NULL,
  sim_type TEXT DEFAULT 'Prepaid' NOT NULL,
  amount NUMERIC(10,2) NOT NULL,
  commission NUMERIC(10,2) DEFAULT 0 NOT NULL,
  cashback NUMERIC(10,2) DEFAULT 0 NOT NULL,
  payment_source TEXT DEFAULT 'WALLET' NOT NULL,
  sender_number TEXT,
  trx_id TEXT,
  status TEXT DEFAULT 'pending' NOT NULL,
  admin_note TEXT DEFAULT '',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
  approved_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX IF NOT EXISTS idx_mobile_recharges_user ON public.mobile_recharges (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mobile_recharges_status ON public.mobile_recharges (status);

CREATE TABLE IF NOT EXISTS public.wifi_bills (
  id TEXT PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  user_name TEXT NOT NULL,
  user_email TEXT DEFAULT '',
  isp_name TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  bill_month TEXT NOT NULL,
  amount NUMERIC(10,2) NOT NULL,
  payment_source TEXT DEFAULT 'WALLET' NOT NULL,
  sender_number TEXT,
  trx_id TEXT,
  notes TEXT DEFAULT '',
  status TEXT DEFAULT 'pending' NOT NULL,
  admin_note TEXT DEFAULT '',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
  approved_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX IF NOT EXISTS idx_wifi_bills_user ON public.wifi_bills (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wifi_bills_status ON public.wifi_bills (status);

ALTER TABLE public.mobile_recharges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wifi_bills ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can insert own recharge" ON public.mobile_recharges;
CREATE POLICY "Users can insert own recharge"
  ON public.mobile_recharges FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can view own recharges or admins view all" ON public.mobile_recharges;
CREATE POLICY "Users can view own recharges or admins view all"
  ON public.mobile_recharges FOR SELECT
  USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "Admins can update recharge requests" ON public.mobile_recharges;
CREATE POLICY "Admins can update recharge requests"
  ON public.mobile_recharges FOR UPDATE
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can delete recharge requests" ON public.mobile_recharges;
CREATE POLICY "Admins can delete recharge requests"
  ON public.mobile_recharges FOR DELETE
  USING (public.is_admin());

DROP POLICY IF EXISTS "Users can insert own wifi bill" ON public.wifi_bills;
CREATE POLICY "Users can insert own wifi bill"
  ON public.wifi_bills FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can view own wifi bills or admins view all" ON public.wifi_bills;
CREATE POLICY "Users can view own wifi bills or admins view all"
  ON public.wifi_bills FOR SELECT
  USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "Admins can update wifi bill requests" ON public.wifi_bills;
CREATE POLICY "Admins can update wifi bill requests"
  ON public.wifi_bills FOR UPDATE
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can delete wifi bill requests" ON public.wifi_bills;
CREATE POLICY "Admins can delete wifi bill requests"
  ON public.wifi_bills FOR DELETE
  USING (public.is_admin());

-- -------------------------------------------------------------------------------------
-- 12. SUPABASE REALTIME PUBLICATION FOR DASHBOARD NOTIFICATIONS
-- -------------------------------------------------------------------------------------
DO $$
DECLARE
  t TEXT;
  realtime_tables TEXT[] := ARRAY[
    'orders',
    'wallet_transactions',
    'withdrawals',
    'premium_video_requests',
    'support_tickets',
    'support_messages'
  ];
BEGIN
  FOREACH t IN ARRAY realtime_tables LOOP
    BEGIN
      IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = t
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
      END IF;
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';

-- -------------------------------------------------------------------------------------
-- SETUP COMPLETE
-- -------------------------------------------------------------------------------------
