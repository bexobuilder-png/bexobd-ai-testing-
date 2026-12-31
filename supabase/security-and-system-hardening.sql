-- =====================================================================================
-- BexoBD: Security Hardening, Atomic Financial RPCs & Database Consistency Migration
-- =====================================================================================
-- Run this script in Supabase Dashboard -> SQL Editor -> New Query -> Run.
-- Safe to run multiple times (fully idempotent).
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- 1. UNIFIED ADMIN CHECK (Strict JWT + Profile + Verified Email)
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL THEN FALSE
    ELSE EXISTS (
      SELECT 1
      FROM auth.users u
      LEFT JOIN public.profiles p ON p.id = u.id
      WHERE u.id = auth.uid()
        AND u.email_confirmed_at IS NOT NULL
        AND (
          lower(COALESCE(u.email, '')) IN ('bexobuilder@gmail.com', 'bexobd@gmail.com')
          OR (
            COALESCE(p.role, '') = 'admin'
            AND COALESCE(p.account_status, 'active') = 'active'
          )
        )
    )
  END;
$$;

ALTER FUNCTION public.is_admin() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated, service_role;

-- -------------------------------------------------------------------------------------
-- 2. SCHEMA COLUMNS & PASSIVE INCOME DEFAULT SETTINGS
-- -------------------------------------------------------------------------------------
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS sales_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS profit NUMERIC(10,2) DEFAULT 0;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS reseller_profit NUMERIC(10,2) DEFAULT 0;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS wholesale_subtotal NUMERIC(10,2) DEFAULT 0;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS notes TEXT;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS advance_delivery_charge BOOLEAN DEFAULT false;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS verification_token TEXT;
ALTER TABLE public.orders ALTER COLUMN verification_token SET DEFAULT replace(gen_random_uuid()::text, '-', '');
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS wholesale_price NUMERIC(10,2) DEFAULT 0;
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS selling_price NUMERIC(10,2) DEFAULT 0;
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS profit NUMERIC(10,2) DEFAULT 0;
ALTER TABLE public.withdrawals ADD COLUMN IF NOT EXISTS is_passive BOOLEAN DEFAULT false;
ALTER TABLE public.withdrawals ADD COLUMN IF NOT EXISTS biometric_verified BOOLEAN DEFAULT false;
ALTER TABLE public.withdrawals ADD COLUMN IF NOT EXISTS biometric_verified_at TIMESTAMP WITH TIME ZONE;

-- Backfill unguessable verification tokens for any existing orders
UPDATE public.orders
SET verification_token = replace(gen_random_uuid()::text, '-', '')
WHERE verification_token IS NULL OR trim(verification_token) = '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_verification_token ON public.orders (verification_token);

-- Ensure mobile_recharges & wifi_bills tables exist before RPC definitions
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

ALTER TABLE public.mobile_recharges ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can insert own recharge" ON public.mobile_recharges;
CREATE POLICY "Users can insert own recharge"
  ON public.mobile_recharges FOR INSERT
  WITH CHECK (auth.uid() = user_id AND status = 'pending' AND approved_at IS NULL);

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

ALTER TABLE public.wifi_bills ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can insert own wifi bill" ON public.wifi_bills;
CREATE POLICY "Users can insert own wifi bill"
  ON public.wifi_bills FOR INSERT
  WITH CHECK (auth.uid() = user_id AND status = 'pending' AND approved_at IS NULL);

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

-- Backfill products.sales_count accurately from already-delivered orders
WITH delivered_totals AS (
  SELECT oi.product_id, COALESCE(SUM(oi.quantity), 0)::INTEGER AS total_qty
  FROM public.order_items oi
  JOIN public.orders o ON o.id = oi.order_id
  WHERE oi.product_id IS NOT NULL
    AND (lower(COALESCE(o.order_status, '')) = 'delivered' OR lower(COALESCE(o.delivery_status, '')) = 'delivered')
  GROUP BY oi.product_id
)
UPDATE public.products p
SET sales_count = COALESCE(dt.total_qty, 0)
FROM delivered_totals dt
WHERE p.id = dt.product_id;

-- Seed default Passive Income Admin Settings inside video_settings
INSERT INTO public.video_settings (id, youtube_url, premium_group_url, premium_price)
VALUES (
  'passive_income_settings',
  'passive_income_config',
  '{"enabled":true,"required_orders":7,"commission_per_product":1,"min_withdraw_amount":100,"max_withdraw_amount":50000,"notice_text":"৭টি অর্ডার সম্পূর্ণ ডেলিভারি হলেই আপনার নিজস্ব সেলার কোড আনলক হবে এবং প্রতিটি ডেলিভারি প্রোডাক্টে ১ টাকা কমিশন পাবেন।"}',
  1
)
ON CONFLICT (id) DO NOTHING;

-- -------------------------------------------------------------------------------------
-- 3. LOCK DOWN PROFILES, ORDERS, ORDER_ITEMS AGAINST CLIENT-SIDE SPOOFING
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_profile_security()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF current_setting('app.bypass_profile_guard', true) = 'on' OR public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.role := 'reseller';
    NEW.account_status := 'active';
    NEW.order_count := 0;
    NEW.is_seller := FALSE;
    NEW.referral_code := NULL;
    NEW.wallet_balance := 0;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    NEW.role := OLD.role;
    NEW.account_status := OLD.account_status;
    NEW.order_count := OLD.order_count;
    NEW.is_seller := OLD.is_seller;
    NEW.referral_code := OLD.referral_code;
    NEW.wallet_balance := OLD.wallet_balance;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_admin_fields_trigger ON public.profiles;
DROP TRIGGER IF EXISTS trg_enforce_profile_security ON public.profiles;
CREATE TRIGGER trg_enforce_profile_security
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_profile_security();

CREATE OR REPLACE FUNCTION public.enforce_order_security()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' AND COALESCE(trim(NEW.verification_token), '') = '' THEN
    NEW.verification_token := replace(gen_random_uuid()::text, '-', '');
  END IF;

  IF current_setting('app.bypass_order_guard', true) = 'on' OR public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.user_id := auth.uid();
    NEW.verification_token := replace(gen_random_uuid()::text, '-', '');
    NEW.order_status := 'Pending';
    NEW.delivery_status := 'Not Processed';
    NEW.payment_status := 'Pending';
    NEW.advance_delivery_charge := FALSE;
    NEW.discount := 0;
    NEW.delivery_charge := GREATEST(0, COALESCE(NEW.delivery_charge, 0));
    NEW.total_items := 0;
    NEW.product_subtotal := 0;
    NEW.wholesale_subtotal := 0;
    NEW.profit := 0;
    NEW.reseller_profit := 0;
    NEW.total_amount := NEW.delivery_charge;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    NEW.user_id := OLD.user_id;
    NEW.order_number := OLD.order_number;
    NEW.verification_token := OLD.verification_token;
    NEW.order_status := OLD.order_status;
    NEW.delivery_status := OLD.delivery_status;
    NEW.payment_status := OLD.payment_status;
    NEW.payment_method := OLD.payment_method;
    NEW.advance_delivery_charge := OLD.advance_delivery_charge;
    NEW.product_subtotal := OLD.product_subtotal;
    NEW.wholesale_subtotal := OLD.wholesale_subtotal;
    NEW.delivery_charge := OLD.delivery_charge;
    NEW.discount := OLD.discount;
    NEW.total_amount := OLD.total_amount;
    NEW.profit := OLD.profit;
    NEW.reseller_profit := OLD.reseller_profit;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_order_security ON public.orders;
CREATE TRIGGER trg_enforce_order_security
  BEFORE INSERT OR UPDATE ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_order_security();

-- Recompute & verify order_items wholesale & selling prices strictly against trusted products catalog
CREATE OR REPLACE FUNCTION public.enforce_order_item_pricing()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_reseller_price NUMERIC(10,2);
  v_regular_price NUMERIC(10,2);
  v_is_active BOOLEAN;
  v_stock_status TEXT;
  v_qty INTEGER;
  v_unit NUMERIC(10,2);
  v_max_allowed NUMERIC(10,2);
BEGIN
  IF current_setting('app.bypass_order_guard', true) = 'on' OR public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF NEW.product_id IS NULL THEN
    RAISE EXCEPTION 'অর্ডারের প্রতিটি আইটেমে বৈধ প্রোডাক্ট আইডি থাকা আবশ্যক।';
  END IF;

  SELECT reseller_price, regular_price, is_active, stock_status
  INTO v_reseller_price, v_regular_price, v_is_active, v_stock_status
  FROM public.products
  WHERE id = NEW.product_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'প্রোডাক্টটি ডাটাবেজে পাওয়া যায়নি।';
  END IF;

  IF COALESCE(v_is_active, true) = false OR lower(COALESCE(v_stock_status, 'in_stock')) = 'out_of_stock' THEN
    RAISE EXCEPTION 'এই প্রোডাক্টটি বর্তমানে সক্রিয় বা স্টকে নেই।';
  END IF;

  v_reseller_price := GREATEST(0, COALESCE(v_reseller_price, 0));
  v_regular_price := GREATEST(0, COALESCE(v_regular_price, 0));
  v_qty := GREATEST(1, COALESCE(NEW.quantity, 1));
  v_unit := COALESCE(NEW.unit_price, NEW.selling_price, v_regular_price, v_reseller_price);

  IF v_unit IS NULL OR v_unit <= 0 THEN
    RAISE EXCEPTION 'প্রোডাক্টের বিক্রয়মূল্য সঠিক নয়।';
  END IF;

  IF v_unit < v_reseller_price THEN
    RAISE EXCEPTION 'বিক্রয়মূল্য (৳%) প্রোডাক্টের পাইকারি মূল্যের (৳%) চেয়ে কম হতে পারবে না।', v_unit, v_reseller_price;
  END IF;

  IF v_regular_price > 0 THEN
    v_max_allowed := GREATEST(v_regular_price * 2, v_reseller_price * 3);
    IF v_unit > v_max_allowed THEN
      RAISE EXCEPTION 'বিক্রয়মূল্য (৳%) অনুমোদিত সর্বোচ্চ সীমা (৳%) অতিক্রম করেছে।', v_unit, v_max_allowed;
    END IF;
  END IF;

  NEW.quantity := v_qty;
  NEW.wholesale_price := v_reseller_price;
  NEW.unit_price := v_unit;
  NEW.selling_price := v_unit;
  NEW.subtotal := v_unit * v_qty;
  NEW.profit := GREATEST(0, (v_unit - NEW.wholesale_price) * v_qty);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_order_item_pricing ON public.order_items;
CREATE TRIGGER trg_enforce_order_item_pricing
  BEFORE INSERT OR UPDATE ON public.order_items
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_order_item_pricing();

CREATE OR REPLACE FUNCTION public.recompute_order_totals_from_items()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_product_sub NUMERIC(10,2);
  v_wholesale_sub NUMERIC(10,2);
  v_profit NUMERIC(10,2);
  v_qty INTEGER;
BEGIN
  IF current_setting('app.bypass_order_guard', true) = 'on' OR public.is_admin() THEN
    RETURN NEW;
  END IF;

  SELECT
    COALESCE(SUM(subtotal), 0),
    COALESCE(SUM(COALESCE(wholesale_price, 0) * COALESCE(quantity, 1)), 0),
    COALESCE(SUM(COALESCE(profit, 0)), 0),
    COALESCE(SUM(COALESCE(quantity, 1)), 0)
  INTO v_product_sub, v_wholesale_sub, v_profit, v_qty
  FROM public.order_items
  WHERE order_id = NEW.order_id;

  IF v_qty > 0 THEN
    PERFORM set_config('app.bypass_order_guard', 'on', true);
    UPDATE public.orders
    SET
      total_items = v_qty,
      product_subtotal = v_product_sub,
      wholesale_subtotal = v_wholesale_sub,
      profit = v_profit,
      reseller_profit = v_profit,
      total_amount = CASE
        WHEN COALESCE(advance_delivery_charge, false) = true THEN v_product_sub
        ELSE v_product_sub + COALESCE(delivery_charge, 0)
      END
    WHERE id = NEW.order_id;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_recompute_order_totals ON public.order_items;
CREATE TRIGGER trg_recompute_order_totals
  AFTER INSERT OR UPDATE ON public.order_items
  FOR EACH ROW
  EXECUTE FUNCTION public.recompute_order_totals_from_items();

-- Sync products.sales_count automatically when Admin marks an order Delivered
CREATE OR REPLACE FUNCTION public.sync_product_sales_on_delivery()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF lower(COALESCE(NEW.order_status, '')) = 'delivered'
     AND lower(COALESCE(OLD.order_status, '')) <> 'delivered' THEN
    UPDATE public.products p
    SET sales_count = COALESCE(p.sales_count, 0) + oi.qty
    FROM (
      SELECT product_id, SUM(COALESCE(quantity, 1))::INTEGER AS qty
      FROM public.order_items
      WHERE order_id = NEW.id AND product_id IS NOT NULL
      GROUP BY product_id
    ) oi
    WHERE p.id = oi.product_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_product_sales_on_delivery ON public.orders;
CREATE TRIGGER trg_sync_product_sales_on_delivery
  AFTER UPDATE ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_product_sales_on_delivery();

-- -------------------------------------------------------------------------------------
-- 4. HARDEN RLS ON CATALOG, FINANCIAL & ADMIN TABLES
-- -------------------------------------------------------------------------------------

-- categories & products: Drop any legacy "Allow all access" policies; public read, Admin-only write!
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow all access to categories" ON public.categories;
DROP POLICY IF EXISTS "Allow all access for categories" ON public.categories;
DROP POLICY IF EXISTS "Active categories are viewable by everyone" ON public.categories;
DROP POLICY IF EXISTS "Categories viewable by all or admins" ON public.categories;
DROP POLICY IF EXISTS "Categories viewable by everyone" ON public.categories;
DROP POLICY IF EXISTS "Admins can insert categories" ON public.categories;
DROP POLICY IF EXISTS "Admins can update categories" ON public.categories;
DROP POLICY IF EXISTS "Admins can delete categories" ON public.categories;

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

ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow all access to products" ON public.products;
DROP POLICY IF EXISTS "Allow all access for products" ON public.products;
DROP POLICY IF EXISTS "Active products are viewable by authenticated users" ON public.products;
DROP POLICY IF EXISTS "Products viewable by authorized users or admins" ON public.products;
DROP POLICY IF EXISTS "Products viewable by everyone" ON public.products;
DROP POLICY IF EXISTS "Admins can insert products" ON public.products;
DROP POLICY IF EXISTS "Admins can update products" ON public.products;
DROP POLICY IF EXISTS "Admins can delete products" ON public.products;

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

-- wallet_transactions: Users can ONLY read their own rows. All client writes blocked!
ALTER TABLE public.wallet_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own transactions" ON public.wallet_transactions;
CREATE POLICY "Users can view own transactions"
  ON public.wallet_transactions FOR SELECT
  USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "Users can insert own transactions" ON public.wallet_transactions;
DROP POLICY IF EXISTS "Admins can manage all transactions" ON public.wallet_transactions;
DROP POLICY IF EXISTS "Admins can insert transactions" ON public.wallet_transactions;
DROP POLICY IF EXISTS "Admins can update transactions" ON public.wallet_transactions;
DROP POLICY IF EXISTS "Admins can delete transactions" ON public.wallet_transactions;

CREATE POLICY "Admins can manage all transactions"
  ON public.wallet_transactions FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- withdrawals: Users can view own; all inserts go via submit_withdrawal_secure RPC (or admin)
ALTER TABLE public.withdrawals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own withdrawals" ON public.withdrawals;
CREATE POLICY "Users can view own withdrawals"
  ON public.withdrawals FOR SELECT
  USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "Users can insert own withdrawals" ON public.withdrawals;
DROP POLICY IF EXISTS "Admins can manage all withdrawals" ON public.withdrawals;
CREATE POLICY "Admins can manage all withdrawals"
  ON public.withdrawals FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- admin_notifications & push_subscriptions: Strictly Admin-only!
ALTER TABLE public.admin_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow select admin_notifications for all authenticated" ON public.admin_notifications;
DROP POLICY IF EXISTS "Allow select admin_notifications for authenticated" ON public.admin_notifications;
DROP POLICY IF EXISTS "Allow insert admin_notifications for all authenticated" ON public.admin_notifications;
DROP POLICY IF EXISTS "Allow insert admin_notifications for authenticated" ON public.admin_notifications;
DROP POLICY IF EXISTS "Allow update admin_notifications for all authenticated" ON public.admin_notifications;
DROP POLICY IF EXISTS "Allow update admin_notifications for authenticated" ON public.admin_notifications;
DROP POLICY IF EXISTS "Admins can manage admin_notifications" ON public.admin_notifications;

CREATE POLICY "Admins can manage admin_notifications"
  ON public.admin_notifications FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Allow all push_subscriptions for authenticated" ON public.push_subscriptions;
DROP POLICY IF EXISTS "Admins can manage push_subscriptions" ON public.push_subscriptions;

CREATE POLICY "Admins can manage push_subscriptions"
  ON public.push_subscriptions FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- video_settings: Strictly allowlisted public/auth IDs; keep 'default' VIP URL Admin-only!
ALTER TABLE public.video_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can manage video settings" ON public.video_settings;
CREATE POLICY "Admins can manage video settings"
  ON public.video_settings FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Anyone can view course settings" ON public.video_settings;
DROP POLICY IF EXISTS "Public can view safe settings rows" ON public.video_settings;
CREATE POLICY "Public can view safe settings rows"
  ON public.video_settings FOR SELECT
  USING (
    id IN (
      'course',
      'homepage_about_video',
      'home_slider_data',
      'site_announcement_ticker',
      'site_social_settings',
      'telegram_support',
      'whatsapp_support',
      'site_entry_popup',
      'delivery_charge_settings',
      'global_payment_settings',
      'global_add_account_options_v1',
      'add_account_options',
      'ecommerce_website_packages',
      'ecommerce_website_config',
      'passive_income_settings',
      'admin_user_broadcasts_v1',
      'category_groups_config'
    )
    OR id LIKE 'lv\_%' ESCAPE '\'
    OR (auth.uid() IS NOT NULL AND id = ('unotif_user_' || auth.uid()::text))
  );

-- -------------------------------------------------------------------------------------
-- 5. SUPABASE STORAGE BUCKETS & STRICT PER-USER RLS POLICIES (site-assets & avatars)
-- -------------------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public)
VALUES ('site-assets', 'site-assets', true), ('avatars', 'avatars', true)
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS "Public read access for site-assets" ON storage.objects;
CREATE POLICY "Public read access for site-assets"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'site-assets');

DROP POLICY IF EXISTS "Admins can manage site-assets" ON storage.objects;
CREATE POLICY "Admins can manage site-assets"
  ON storage.objects FOR ALL
  USING (bucket_id = 'site-assets' AND public.is_admin())
  WITH CHECK (bucket_id = 'site-assets' AND public.is_admin());

DROP POLICY IF EXISTS "Authenticated users can upload support attachments" ON storage.objects;
CREATE POLICY "Authenticated users can upload support attachments"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'site-assets'
    AND auth.role() = 'authenticated'
    AND name LIKE 'support/%'
  );

-- Drop legacy overly-broad avatars upload policies and enforce per-user folder isolation
DROP POLICY IF EXISTS "Avatar images are publicly accessible" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can upload avatars" ON storage.objects;
DROP POLICY IF EXISTS "Users can update their own avatar" ON storage.objects;
DROP POLICY IF EXISTS "Users can delete their own avatar" ON storage.objects;
DROP POLICY IF EXISTS "Users can upload avatars in own folder" ON storage.objects;
DROP POLICY IF EXISTS "Users can update own folder avatars" ON storage.objects;
DROP POLICY IF EXISTS "Users can delete own folder avatars" ON storage.objects;

CREATE POLICY "Avatar images are publicly accessible"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'avatars');

CREATE POLICY "Users can upload avatars in own folder"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'avatars'
    AND auth.role() = 'authenticated'
    AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_admin())
  );

CREATE POLICY "Users can update own folder avatars"
  ON storage.objects FOR UPDATE
  USING (
    bucket_id = 'avatars'
    AND auth.role() = 'authenticated'
    AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_admin())
  )
  WITH CHECK (
    bucket_id = 'avatars'
    AND auth.role() = 'authenticated'
    AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_admin())
  );

CREATE POLICY "Users can delete own folder avatars"
  ON storage.objects FOR DELETE
  USING (
    bucket_id = 'avatars'
    AND auth.role() = 'authenticated'
    AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_admin())
  );

-- -------------------------------------------------------------------------------------
-- 6. ATOMIC WALLET BALANCE COMPUTATION & SECURE FINANCIAL RPCs
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.compute_user_main_balance(p_user_id UUID)
RETURNS NUMERIC
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_bal NUMERIC := 0;
  v_row RECORD;
  v_status TEXT;
  v_is_completed BOOLEAN;
  v_is_pending BOOLEAN;
  v_has_refund BOOLEAN;
BEGIN
  FOR v_row IN
    SELECT id, trx_type, amount, reference_id, reference_type, status, created_at
    FROM public.wallet_transactions
    WHERE user_id = p_user_id
      AND COALESCE(reference_type, '') NOT IN ('passive_commission', 'passive_withdrawal')
    ORDER BY created_at ASC, id ASC
  LOOP
    v_status := lower(COALESCE(v_row.status, 'completed'));
    v_is_completed := v_status IN ('completed', 'approved');
    v_is_pending := v_status IN ('pending', 'processing');

    IF v_row.trx_type = 'credit' THEN
      IF v_is_completed THEN
        v_bal := v_bal + COALESCE(v_row.amount, 0);
      END IF;
    ELSE
      IF v_is_completed OR v_is_pending THEN
        v_bal := GREATEST(0, v_bal - COALESCE(v_row.amount, 0));
      ELSIF v_status = 'rejected' AND COALESCE(v_row.amount, 0) > 0 THEN
        v_has_refund := FALSE;
        IF COALESCE(v_row.reference_id, '') <> '' THEN
          SELECT EXISTS (
            SELECT 1 FROM public.wallet_transactions r
            WHERE r.user_id = p_user_id
              AND r.trx_type = 'credit'
              AND lower(COALESCE(r.status, 'completed')) IN ('completed', 'approved')
              AND r.reference_id IN (v_row.reference_id, 'refund_' || v_row.reference_id)
          ) INTO v_has_refund;
        END IF;
        IF v_has_refund THEN
          v_bal := GREATEST(0, v_bal - COALESCE(v_row.amount, 0));
        END IF;
      END IF;
    END IF;
  END LOOP;

  RETURN GREATEST(0, COALESCE(v_bal, 0));
END;
$$;

CREATE OR REPLACE FUNCTION public.compute_user_passive_balance(p_user_id UUID)
RETURNS NUMERIC
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_bal NUMERIC := 0;
  v_row RECORD;
  v_status TEXT;
BEGIN
  FOR v_row IN
    SELECT trx_type, amount, status
    FROM public.wallet_transactions
    WHERE user_id = p_user_id
      AND reference_type IN ('passive_commission', 'passive_withdrawal')
    ORDER BY created_at ASC, id ASC
  LOOP
    v_status := lower(COALESCE(v_row.status, 'completed'));
    IF v_row.trx_type = 'credit' THEN
      IF v_status IN ('completed', 'approved') THEN
        v_bal := v_bal + COALESCE(v_row.amount, 0);
      END IF;
    ELSE
      IF v_status IN ('completed', 'approved', 'pending', 'processing') THEN
        v_bal := GREATEST(0, v_bal - COALESCE(v_row.amount, 0));
      END IF;
    END IF;
  END LOOP;

  RETURN GREATEST(0, COALESCE(v_bal, 0));
END;
$$;

-- A. Atomic Advance Delivery / Order Wallet Payment RPC
CREATE OR REPLACE FUNCTION public.pay_order_advance_wallet_secure(
  p_order_number TEXT,
  p_amount NUMERIC,
  p_payment_type TEXT DEFAULT 'delivery_charge'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_order public.orders%ROWTYPE;
  v_charge NUMERIC(10,2);
  v_bal NUMERIC(10,2);
  v_new_bal NUMERIC(10,2);
  v_new_payment_status TEXT;
  v_new_method TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'অনুগ্রহ করে আগে লগইন করুন।';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('wallet_' || v_uid::text));

  SELECT * INTO v_order
  FROM public.orders
  WHERE order_number = p_order_number
    AND user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'অর্ডারটি খুঁজে পাওয়া যায়নি অথবা আপনার অনুমতি নেই।';
  END IF;

  IF p_payment_type = 'full_order' THEN
    v_charge := GREATEST(0, COALESCE(v_order.total_amount, p_amount, 0));
    v_new_payment_status := 'Paid';
    v_new_method := 'Wallet Balance (Full Order Paid)';
  ELSE
    v_charge := GREATEST(0, COALESCE(v_order.delivery_charge, p_amount, 0));
    v_new_payment_status := 'Delivery Charge Paid';
    v_new_method := 'Cash on Delivery (Advance Delivery Paid via Wallet)';
  END IF;

  IF v_charge <= 0 THEN
    RAISE EXCEPTION 'পেমেন্ট পরিমাণ সঠিক নয়।';
  END IF;

  IF lower(COALESCE(v_order.payment_status, '')) IN ('paid', 'delivery charge paid') AND v_order.advance_delivery_charge = true THEN
    v_bal := public.compute_user_main_balance(v_uid);
    RETURN jsonb_build_object(
      'success', true,
      'already_paid', true,
      'new_balance', v_bal,
      'payment_status', v_order.payment_status,
      'order_status', v_order.order_status
    );
  END IF;

  v_bal := public.compute_user_main_balance(v_uid);
  IF v_bal < v_charge THEN
    RAISE EXCEPTION 'আপনার ওয়ালেটে পর্যাপ্ত ব্যালেন্স নেই (বর্তমান: ৳%, প্রয়োজন: ৳%)।', v_bal, v_charge;
  END IF;

  v_new_bal := GREATEST(0, v_bal - v_charge);

  INSERT INTO public.wallet_transactions (
    id, user_id, trx_type, amount, running_balance, title, details, reference_id, reference_type, status
  ) VALUES (
    gen_random_uuid(),
    v_uid,
    'debit',
    v_charge,
    v_new_bal,
    CASE WHEN p_payment_type = 'full_order'
      THEN 'অর্ডার ফুল পেমেন্ট (#' || v_order.order_number || ')'
      ELSE COALESCE(v_order.customer_name, 'গ্রাহক') || ' - অর্ডারের অগ্রিম ডেলিভারি চার্জ কর্তন (' || v_charge || ' টাকা)'
    END,
    'অর্ডার #' || v_order.order_number || ' ওয়ালেট থেকে পরিশোধিত',
    v_order.order_number,
    'order_advance',
    'completed'
  );

  PERFORM set_config('app.bypass_order_guard', 'on', true);
  UPDATE public.orders
  SET
    advance_delivery_charge = true,
    payment_status = v_new_payment_status,
    payment_method = v_new_method,
    total_amount = CASE WHEN p_payment_type = 'full_order' THEN 0 ELSE COALESCE(product_subtotal, 0) END,
    updated_at = now()
  WHERE id = v_order.id;

  RETURN jsonb_build_object(
    'success', true,
    'new_balance', v_new_bal,
    'payment_status', v_new_payment_status,
    'order_status', v_order.order_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.pay_order_advance_wallet_secure(TEXT, NUMERIC, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pay_order_advance_wallet_secure(TEXT, NUMERIC, TEXT) TO authenticated;

-- B. External Gateway Order Payment Submission (Pending Admin Verification — Never Auto-Confirms!)
CREATE OR REPLACE FUNCTION public.submit_order_external_payment_secure(
  p_order_number TEXT,
  p_amount NUMERIC,
  p_method TEXT,
  p_sender_number TEXT,
  p_trx_id TEXT,
  p_payment_type TEXT DEFAULT 'delivery_charge'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_order public.orders%ROWTYPE;
  v_profile public.profiles%ROWTYPE;
  v_req_id TEXT;
  v_clean_trx TEXT := upper(trim(COALESCE(p_trx_id, '')));
  v_clean_sender TEXT := trim(COALESCE(p_sender_number, ''));
  v_amt NUMERIC(10,2);
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'অনুগ্রহ করে আগে লগইন করুন।';
  END IF;

  IF length(v_clean_sender) < 11 THEN
    RAISE EXCEPTION 'সঠিক ১১ ডিজিটের প্রেরক মোবাইল নম্বর দিন।';
  END IF;

  IF length(v_clean_trx) < 4 THEN
    RAISE EXCEPTION 'সঠিক ট্রানজেকশন আইডি (TrxID) লিখুন।';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE order_number = p_order_number
    AND user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'অর্ডারটি খুঁজে পাওয়া যায়নি।';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;

  v_amt := CASE
    WHEN p_payment_type = 'full_order' THEN GREATEST(0, COALESCE(v_order.total_amount, p_amount, 0))
    ELSE GREATEST(0, COALESCE(v_order.delivery_charge, p_amount, 0))
  END;

  v_req_id := 'OPAY-' || extract(epoch from now())::bigint::text || '-' || substr(md5(random()::text), 1, 5);

  INSERT INTO public.premium_video_requests (
    id, user_id, user_name, user_phone, user_email, payment_method, payment_number, sender_number, trx_id, amount, status
  ) VALUES (
    v_req_id,
    v_uid::text,
    COALESCE(v_profile.personal_name, v_profile.business_name, 'Reseller'),
    v_clean_sender,
    COALESCE(v_profile.email, ''),
    'ORDER_PAY|' || COALESCE(p_method, 'bKash') || '|' || v_order.order_number || '|' || COALESCE(p_payment_type, 'delivery_charge'),
    v_order.order_number,
    v_clean_sender,
    v_clean_trx,
    v_amt,
    'pending'
  );

  PERFORM set_config('app.bypass_order_guard', 'on', true);
  UPDATE public.orders
  SET
    payment_status = 'Verification Pending',
    payment_method = COALESCE(p_method, 'bKash') || ' (' || v_clean_sender || ' | TrxID: ' || v_clean_trx || ' - যাচাইয়ের অপেক্ষায়)',
    updated_at = now()
  WHERE id = v_order.id;

  RETURN jsonb_build_object(
    'success', true,
    'request_id', v_req_id,
    'payment_status', 'Verification Pending'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_order_external_payment_secure(TEXT, NUMERIC, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_order_external_payment_secure(TEXT, NUMERIC, TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- C. Admin Verification of External Order Payment
CREATE OR REPLACE FUNCTION public.admin_verify_order_external_payment(
  p_request_id TEXT,
  p_approve BOOLEAN,
  p_admin_note TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req public.premium_video_requests%ROWTYPE;
  v_parts TEXT[];
  v_method TEXT;
  v_order_num TEXT;
  v_pay_type TEXT;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'অনুমতি নেই: শুধুমাত্র অ্যাডমিন এই অ্যাকশনটি করতে পারবেন।';
  END IF;

  SELECT * INTO v_req
  FROM public.premium_video_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'পেমেন্ট রিকোয়েস্টটি পাওয়া যায়নি।';
  END IF;

  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'এই রিকোয়েস্টটি ইতোমধ্যে প্রক্রিয়াজাত হয়েছে।';
  END IF;

  v_parts := string_to_array(COALESCE(v_req.payment_method, ''), '|');
  v_method := COALESCE(v_parts[2], 'bKash');
  v_order_num := COALESCE(NULLIF(v_parts[3], ''), v_req.payment_number);
  v_pay_type := COALESCE(v_parts[4], 'delivery_charge');

  UPDATE public.premium_video_requests
  SET
    status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
    approved_at = CASE WHEN p_approve THEN now() ELSE NULL END,
    admin_note = COALESCE(p_admin_note, '')
  WHERE id = p_request_id;

  PERFORM set_config('app.bypass_order_guard', 'on', true);
  IF p_approve THEN
    UPDATE public.orders
    SET
      advance_delivery_charge = true,
      payment_status = CASE WHEN v_pay_type = 'full_order' THEN 'Paid' ELSE 'Delivery Charge Paid' END,
      payment_method = v_method || ' (' || v_req.sender_number || ' | TrxID: ' || v_req.trx_id || ' - Verified)',
      order_status = CASE WHEN order_status = 'Pending' THEN 'Processing' ELSE order_status END,
      delivery_status = CASE WHEN delivery_status IN ('Not Processed', 'Pending') THEN 'Processing' ELSE delivery_status END,
      total_amount = CASE WHEN v_pay_type = 'full_order' THEN 0 ELSE COALESCE(product_subtotal, 0) END,
      updated_at = now()
    WHERE order_number = v_order_num;
  ELSE
    UPDATE public.orders
    SET
      payment_status = 'Pending',
      payment_method = 'Cash on Delivery (Payment Rejected: ' || COALESCE(NULLIF(p_admin_note, ''), 'Invalid TrxID') || ')',
      updated_at = now()
    WHERE order_number = v_order_num;
  END IF;

  RETURN jsonb_build_object('success', true, 'approved', p_approve, 'order_number', v_order_num);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_verify_order_external_payment(TEXT, BOOLEAN, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_verify_order_external_payment(TEXT, BOOLEAN, TEXT) TO authenticated;

-- D. Atomic Seller Order Cancellation + Rule 2 Verified Wallet Refund
DROP FUNCTION IF EXISTS public.cancel_order_secure(UUID, TEXT);
DROP FUNCTION IF EXISTS public.cancel_order_secure(UUID, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.cancel_order_secure(
  p_order_id UUID,
  p_reason TEXT DEFAULT 'Customer Request',
  p_refund_type TEXT DEFAULT 'no_reason'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_order public.orders%ROWTYPE;
  v_was_wallet_paid BOOLEAN := FALSE;
  v_had_advance BOOLEAN := FALSE;
  v_is_faulty BOOLEAN := lower(COALESCE(p_refund_type, 'no_reason')) IN ('faulty', 'damaged', 'defect');
  v_refund_amt NUMERIC(10,2) := 0;
  v_new_bal NUMERIC(10,2) := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'অনুগ্রহ করে আগে লগইন করুন।';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
    AND (user_id = v_uid OR public.is_admin())
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'অর্ডারটি খুঁজে পাওয়া যায়নি অথবা আপনার অনুমতি নেই।';
  END IF;

  IF NOT public.is_admin() AND lower(COALESCE(v_order.order_status, '')) NOT IN ('pending', 'processing') THEN
    RAISE EXCEPTION 'শুধুমাত্র শিপমেন্টের আগের (Pending বা Processing) অর্ডার বাতিল করা যাবে।';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('wallet_' || v_order.user_id::text));

  SELECT COALESCE(SUM(amount), 0) INTO v_refund_amt
  FROM public.wallet_transactions
  WHERE user_id = v_order.user_id
    AND trx_type = 'debit'
    AND reference_type = 'order_advance'
    AND reference_id = v_order.order_number
    AND lower(COALESCE(status, 'completed')) IN ('completed', 'approved');

  v_had_advance := v_refund_amt > 0;

  -- Rule 2: Refund advance delivery charge ONLY if product is faulty/damaged; otherwise deduct delivery charge.
  IF v_had_advance AND (v_is_faulty OR public.is_admin()) AND NOT EXISTS (
    SELECT 1 FROM public.wallet_transactions
    WHERE user_id = v_order.user_id
      AND trx_type = 'credit'
      AND reference_type IN ('order_return_refund', 'admin_adjustment')
      AND reference_id IN (v_order.order_number, 'cancel_' || v_order.order_number)
  ) THEN
    v_was_wallet_paid := TRUE;
    v_new_bal := public.compute_user_main_balance(v_order.user_id) + v_refund_amt;

    INSERT INTO public.wallet_transactions (
      id, user_id, trx_type, amount, running_balance, title, details, reference_id, reference_type, status
    ) VALUES (
      gen_random_uuid(),
      v_order.user_id,
      'credit',
      v_refund_amt,
      v_new_bal,
      'অর্ডার #' || v_order.order_number || ' বাতিল — অগ্রিম ডেলিভারি চার্জ রিফান্ড',
      'কারণ: ' || COALESCE(p_reason, 'Customer Request'),
      'cancel_' || v_order.order_number,
      'order_return_refund',
      'completed'
    );
  ELSE
    v_refund_amt := 0;
  END IF;

  PERFORM set_config('app.bypass_order_guard', 'on', true);
  UPDATE public.orders
  SET
    order_status = 'Cancelled',
    delivery_status = 'Cancelled',
    payment_status = CASE
      WHEN v_was_wallet_paid THEN 'Refunded'
      WHEN v_had_advance AND NOT v_is_faulty THEN 'Delivery Charge Deducted'
      ELSE payment_status
    END,
    updated_at = now()
  WHERE id = v_order.id;

  RETURN jsonb_build_object(
    'success', true,
    'refunded_amount', v_refund_amt,
    'payment_status', CASE
      WHEN v_was_wallet_paid THEN 'Refunded'
      WHEN v_had_advance AND NOT v_is_faulty THEN 'Delivery Charge Deducted'
      ELSE v_order.payment_status
    END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_order_secure(UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cancel_order_secure(UUID, TEXT, TEXT) TO authenticated;

-- E. Atomic Withdrawal Submission RPC (Main Wallet & Passive Income Wallet; never trusts client biometric flag)
DROP FUNCTION IF EXISTS public.submit_withdrawal_secure(UUID, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN, BOOLEAN);
DROP FUNCTION IF EXISTS public.submit_withdrawal_secure(UUID, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN);

CREATE OR REPLACE FUNCTION public.submit_withdrawal_secure(
  p_id UUID,
  p_amount NUMERIC,
  p_method TEXT,
  p_account_number TEXT,
  p_account_type TEXT DEFAULT 'Personal',
  p_bank_name TEXT DEFAULT NULL,
  p_account_holder TEXT DEFAULT NULL,
  p_is_passive BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_amt NUMERIC(10,2) := COALESCE(p_amount, 0);
  v_bal NUMERIC(10,2) := 0;
  v_new_bal NUMERIC(10,2) := 0;
  v_min NUMERIC(10,2) := 50;
  v_max NUMERIC(10,2) := 50000;
  v_settings_json JSONB;
  v_wid UUID := COALESCE(p_id, gen_random_uuid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'অনুগ্রহ করে আগে লগইন করুন।';
  END IF;

  IF v_amt <= 0 THEN
    RAISE EXCEPTION 'সঠিক পরিমাণ টাকা লিখুন।';
  END IF;

  IF p_is_passive THEN
    SELECT premium_group_url::jsonb INTO v_settings_json
    FROM public.video_settings
    WHERE id = 'passive_income_settings';

    IF v_settings_json IS NOT NULL THEN
      IF COALESCE((v_settings_json->>'enabled')::boolean, true) = false THEN
        RAISE EXCEPTION 'প্যাসিভ ইনকাম উত্তোলন সাময়িকভাবে বন্ধ রয়েছে।';
      END IF;
      v_min := COALESCE((v_settings_json->>'min_withdraw_amount')::numeric, 100);
      v_max := COALESCE((v_settings_json->>'max_withdraw_amount')::numeric, 50000);
    ELSE
      v_min := 100;
    END IF;
  ELSE
    SELECT (premium_group_url::jsonb)->'withdraw' INTO v_settings_json
    FROM public.video_settings
    WHERE id = 'global_payment_settings';

    IF v_settings_json IS NOT NULL THEN
      v_min := COALESCE((v_settings_json->>'min_amount')::numeric, 50);
      v_max := COALESCE((v_settings_json->>'max_amount')::numeric, 50000);
    END IF;
  END IF;

  IF v_amt < v_min THEN
    RAISE EXCEPTION 'সর্বনিম্ন ৳% টাকা উত্তোলন করা যাবে।', v_min;
  END IF;
  IF v_max > 0 AND v_amt > v_max THEN
    RAISE EXCEPTION 'সর্বোচ্চ ৳% টাকা উত্তোলন করা যাবে।', v_max;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('wallet_' || v_uid::text));

  IF p_is_passive THEN
    v_bal := public.compute_user_passive_balance(v_uid);
  ELSE
    v_bal := public.compute_user_main_balance(v_uid);
  END IF;

  IF v_bal < v_amt THEN
    RAISE EXCEPTION 'আপনার ব্যালেন্সে পর্যাপ্ত টাকা নেই (বর্তমান: ৳%)।', v_bal;
  END IF;

  v_new_bal := GREATEST(0, v_bal - v_amt);

  INSERT INTO public.withdrawals (
    id, user_id, amount, payment_method, account_number, account_type, bank_name, account_holder,
    status, is_passive, biometric_verified, biometric_verified_at
  ) VALUES (
    v_wid,
    v_uid,
    v_amt,
    CASE WHEN p_is_passive THEN p_method || ' (Passive)' ELSE p_method END,
    p_account_number,
    CASE WHEN p_is_passive THEN 'Passive Income' ELSE COALESCE(p_account_type, 'Personal') END,
    p_bank_name,
    p_account_holder,
    'Pending',
    p_is_passive,
    FALSE,
    NULL
  );

  INSERT INTO public.wallet_transactions (
    id, user_id, trx_type, amount, running_balance, title, details, reference_id, reference_type, status
  ) VALUES (
    gen_random_uuid(),
    v_uid,
    'debit',
    v_amt,
    v_new_bal,
    CASE WHEN p_is_passive THEN 'প্যাসিভ উইথড্র - ' || p_method ELSE p_method || ' - টাকা উত্তোলন' END,
    'অ্যাকাউন্ট: ' || p_account_number,
    v_wid::text,
    CASE WHEN p_is_passive THEN 'passive_withdrawal' ELSE 'withdrawal' END,
    'pending'
  );

  RETURN jsonb_build_object(
    'success', true,
    'withdrawal_id', v_wid,
    'new_balance', v_new_bal
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_withdrawal_secure(UUID, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_withdrawal_secure(UUID, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN) TO authenticated;

-- F. Atomic Wallet Mobile Recharge RPC
CREATE OR REPLACE FUNCTION public.submit_mobile_recharge_wallet_secure(
  p_id TEXT,
  p_recipient_number TEXT,
  p_operator TEXT,
  p_sim_type TEXT,
  p_amount NUMERIC,
  p_commission NUMERIC,
  p_user_name TEXT,
  p_user_email TEXT,
  p_trx_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_amt NUMERIC(10,2) := COALESCE(p_amount, 0);
  v_comm NUMERIC(10,2) := GREATEST(0, LEAST(COALESCE(p_commission, 0), ROUND(GREATEST(0, COALESCE(p_amount, 0)) * 0.10, 2)));
  v_bal NUMERIC(10,2);
  v_new_bal NUMERIC(10,2);
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'অনুগ্রহ করে আগে লগইন করুন।';
  END IF;
  IF v_amt < 10 THEN
    RAISE EXCEPTION 'সর্বনিম্ন রিচার্জ পরিমাণ ১০ টাকা।';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('wallet_' || v_uid::text));

  v_bal := public.compute_user_main_balance(v_uid);
  IF v_bal < v_amt THEN
    RAISE EXCEPTION 'অপর্যাপ্ত ব্যালেন্স! বর্তমান ব্যালেন্স: ৳%, প্রয়োজন: ৳%।', v_bal, v_amt;
  END IF;

  v_new_bal := GREATEST(0, v_bal - v_amt);

  INSERT INTO public.wallet_transactions (
    id, user_id, trx_type, amount, running_balance, title, details, reference_id, reference_type, status
  ) VALUES (
    gen_random_uuid(),
    v_uid,
    'debit',
    v_amt,
    v_new_bal,
    'মোবাইল রিচার্জ: ' || p_recipient_number || ' (' || p_operator || ')',
    p_operator || ' ' || p_sim_type || ' রিচার্জ রিকোয়েস্ট - ট্রানজেকশন আইডি: ' || p_id || ' | স্ট্যাটাস: পেন্ডিং',
    p_id,
    'admin_adjustment',
    'pending'
  );

  INSERT INTO public.mobile_recharges (
    id, user_id, user_name, user_email, recipient_number, operator, sim_type, amount, commission, cashback,
    payment_source, sender_number, trx_id, status
  ) VALUES (
    p_id, v_uid, COALESCE(p_user_name, 'Reseller'), COALESCE(p_user_email, ''), p_recipient_number,
    p_operator, p_sim_type, v_amt, v_comm, 0,
    'WALLET', p_recipient_number, p_trx_id, 'pending'
  );

  INSERT INTO public.premium_video_requests (
    id, user_id, user_name, user_email, user_phone, payment_method, payment_number, sender_number, trx_id, amount, status
  ) VALUES (
    p_id, v_uid::text, COALESCE(p_user_name, 'Reseller'), COALESCE(p_user_email, ''), p_recipient_number,
    'RECHARGE|' || p_operator || '|' || p_sim_type || '|' || v_comm::text || '|0',
    'WALLET', p_recipient_number, p_trx_id, v_amt, 'pending'
  );

  RETURN jsonb_build_object('success', true, 'request_id', p_id, 'new_balance', v_new_bal);
END;
$$;

REVOKE ALL ON FUNCTION public.submit_mobile_recharge_wallet_secure(TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_mobile_recharge_wallet_secure(TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) TO authenticated;

-- G. Atomic Wallet WiFi Bill RPC
CREATE OR REPLACE FUNCTION public.submit_wifi_bill_wallet_secure(
  p_id TEXT,
  p_isp_name TEXT,
  p_customer_id TEXT,
  p_customer_phone TEXT,
  p_bill_month TEXT,
  p_amount NUMERIC,
  p_notes TEXT,
  p_user_name TEXT,
  p_user_email TEXT,
  p_trx_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_amt NUMERIC(10,2) := COALESCE(p_amount, 0);
  v_bal NUMERIC(10,2);
  v_new_bal NUMERIC(10,2);
  v_clean_notes TEXT := replace(COALESCE(p_notes, ''), '|', '-');
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'অনুগ্রহ করে আগে লগইন করুন।';
  END IF;
  IF v_amt < 10 THEN
    RAISE EXCEPTION 'সঠিক বিল অ্যামাউন্ট লিখুন।';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('wallet_' || v_uid::text));

  v_bal := public.compute_user_main_balance(v_uid);
  IF v_bal < v_amt THEN
    RAISE EXCEPTION 'অপর্যাপ্ত ব্যালেন্স! বর্তমান ব্যালেন্স: ৳%, প্রয়োজন: ৳%।', v_bal, v_amt;
  END IF;

  v_new_bal := GREATEST(0, v_bal - v_amt);

  INSERT INTO public.wallet_transactions (
    id, user_id, trx_type, amount, running_balance, title, details, reference_id, reference_type, status
  ) VALUES (
    gen_random_uuid(),
    v_uid,
    'debit',
    v_amt,
    v_new_bal,
    'ওয়াইফাই বিল: ' || p_isp_name || ' (আইডি: ' || p_customer_id || ')',
    p_isp_name || ' ইন্টারনেট বিল - মাস: ' || p_bill_month || ' - ট্রানজেকশন আইডি: ' || p_id || ' | স্ট্যাটাস: পেন্ডিং',
    p_id,
    'admin_adjustment',
    'pending'
  );

  INSERT INTO public.wifi_bills (
    id, user_id, user_name, user_email, isp_name, customer_id, customer_phone, bill_month, amount,
    payment_source, sender_number, trx_id, notes, status
  ) VALUES (
    p_id, v_uid, COALESCE(p_user_name, 'Reseller'), COALESCE(p_user_email, ''), p_isp_name,
    p_customer_id, p_customer_phone, p_bill_month, v_amt,
    'WALLET', p_customer_phone, p_trx_id, COALESCE(p_notes, ''), 'pending'
  );

  INSERT INTO public.premium_video_requests (
    id, user_id, user_name, user_email, user_phone, payment_method, payment_number, sender_number, trx_id, amount, status
  ) VALUES (
    p_id, v_uid::text, COALESCE(p_user_name, 'Reseller'), COALESCE(p_user_email, ''), p_customer_phone,
    'WIFI_BILL|' || p_isp_name || '|' || p_customer_id || '|' || p_bill_month || '|' || v_clean_notes,
    'WALLET', p_customer_phone, p_trx_id, v_amt, 'pending'
  );

  RETURN jsonb_build_object('success', true, 'request_id', p_id, 'new_balance', v_new_bal);
END;
$$;

REVOKE ALL ON FUNCTION public.submit_wifi_bill_wallet_secure(TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_wifi_bill_wallet_secure(TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- H. Atomic Admin Approve Add Balance (Race-Condition Safe!)
CREATE OR REPLACE FUNCTION public.admin_approve_add_balance(
  p_request_id TEXT,
  p_admin_note TEXT DEFAULT 'Admin Approved & Balance Credited'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req public.premium_video_requests%ROWTYPE;
  v_parts TEXT[];
  v_method TEXT;
  v_ref TEXT;
  v_target_uid UUID;
  v_new_bal NUMERIC(10,2);
  v_now TIMESTAMPTZ := now();
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'অনুমতি নেই: শুধুমাত্র অ্যাডমিন ব্যালেন্স অনুমোদন করতে পারবেন।';
  END IF;

  SELECT * INTO v_req
  FROM public.premium_video_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'রিকোয়েস্টটি সার্ভারে পাওয়া যায়নি!';
  END IF;

  IF v_req.status = 'approved' THEN
    RAISE EXCEPTION 'এই রিকোয়েস্টটি ইতোমধ্যে অনুমোদিত হয়েছে!';
  END IF;

  v_target_uid := v_req.user_id::uuid;
  PERFORM pg_advisory_xact_lock(hashtext('wallet_' || v_target_uid::text));

  v_parts := string_to_array(COALESCE(v_req.payment_method, ''), '|');
  v_method := COALESCE(v_parts[2], 'bKash');
  v_ref := COALESCE(NULLIF(v_parts[4], ''), v_parts[3], '');

  -- Mark approved FIRST inside locked transaction
  UPDATE public.premium_video_requests
  SET
    status = 'approved',
    approved_at = v_now,
    admin_note = COALESCE(NULLIF(trim(p_admin_note), ''), 'Admin Approved & Balance Credited')
  WHERE id = p_request_id;

  v_new_bal := public.compute_user_main_balance(v_target_uid) + COALESCE(v_req.amount, 0);

  INSERT INTO public.wallet_transactions (
    id, user_id, trx_type, amount, running_balance, title, details, reference_id, reference_type, status
  ) VALUES (
    gen_random_uuid(),
    v_target_uid,
    'credit',
    COALESCE(v_req.amount, 0),
    v_new_bal,
    'ব্যালেন্স অ্যাড (' || v_method || ') - TrxID: ' || COALESCE(v_req.trx_id, v_req.id),
    'অ্যাডমিন কর্তৃক ব্যালেন্স অনুমোদিত হয়েছে। মেথড: ' || v_method || ', প্রেরক নম্বর: ' || COALESCE(v_req.sender_number, '') || ', রেফারেন্স: ' || v_ref,
    COALESCE(NULLIF(v_req.trx_id, ''), v_req.id),
    'admin_adjustment',
    'completed'
  );

  RETURN jsonb_build_object(
    'success', true,
    'new_balance', v_new_bal,
    'approved_at', v_now
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_approve_add_balance(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_approve_add_balance(TEXT, TEXT) TO authenticated;

-- I. Claim Seller Referral Code & Safe Referrer Lookup (No Profile Enumeration)
CREATE OR REPLACE FUNCTION public.claim_seller_referral_code()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_existing_code TEXT;
  v_delivered_count INTEGER := 0;
  v_required INTEGER := 7;
  v_settings JSONB;
  v_new_code TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT referral_code INTO v_existing_code FROM public.profiles WHERE id = v_uid;
  IF COALESCE(v_existing_code, '') <> '' THEN
    RETURN v_existing_code;
  END IF;

  SELECT premium_group_url::jsonb INTO v_settings
  FROM public.video_settings
  WHERE id = 'passive_income_settings';

  IF v_settings IS NOT NULL THEN
    v_required := GREATEST(1, COALESCE((v_settings->>'required_orders')::integer, 7));
  END IF;

  SELECT COUNT(*)::INTEGER INTO v_delivered_count
  FROM public.orders
  WHERE user_id = v_uid
    AND (lower(COALESCE(order_status, '')) = 'delivered' OR lower(COALESCE(delivery_status, '')) = 'delivered');

  IF v_delivered_count < v_required THEN
    RETURN NULL;
  END IF;

  v_new_code := 'BX' || upper(substr(md5(v_uid::text || extract(epoch from now())::text), 1, 6));

  PERFORM set_config('app.bypass_profile_guard', 'on', true);
  UPDATE public.profiles
  SET
    referral_code = v_new_code,
    is_seller = true,
    order_count = GREATEST(COALESCE(order_count, 0), v_delivered_count)
  WHERE id = v_uid;

  RETURN v_new_code;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_seller_referral_code() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_seller_referral_code() TO authenticated;

CREATE OR REPLACE FUNCTION public.get_my_referral_count()
RETURNS INTEGER
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_my_code TEXT;
  v_count INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RETURN 0;
  END IF;
  SELECT referral_code INTO v_my_code FROM public.profiles WHERE id = v_uid;
  IF COALESCE(v_my_code, '') = '' THEN
    RETURN 0;
  END IF;
  SELECT COUNT(*)::INTEGER INTO v_count
  FROM public.profiles
  WHERE upper(COALESCE(referred_by_code, '')) = upper(v_my_code);
  RETURN COALESCE(v_count, 0);
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_referral_count() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_referral_count() TO authenticated;

CREATE OR REPLACE FUNCTION public.lookup_referrer_exists(p_code TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE upper(trim(COALESCE(referral_code, ''))) = upper(trim(COALESCE(p_code, '')))
      AND COALESCE(account_status, 'active') = 'active'
  );
$$;

REVOKE ALL ON FUNCTION public.lookup_referrer_exists(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lookup_referrer_exists(TEXT) TO anon, authenticated;

-- J. Secure Admin Notification Dispatcher RPC (Replaces open INSERT/SELECT on admin_notifications)
CREATE OR REPLACE FUNCTION public.dispatch_admin_notification(
  p_type TEXT,
  p_tag TEXT,
  p_entity_type TEXT,
  p_entity_id TEXT,
  p_actor_name TEXT,
  p_title TEXT,
  p_description TEXT,
  p_summary TEXT,
  p_action_label TEXT,
  p_action_url TEXT,
  p_severity TEXT DEFAULT 'info',
  p_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN;
  END IF;

  IF COALESCE(p_entity_type, '') <> '' AND COALESCE(p_entity_id, '') <> '' AND COALESCE(p_type, '') <> '' THEN
    IF EXISTS (
      SELECT 1 FROM public.admin_notifications
      WHERE entity_type = p_entity_type
        AND entity_id = p_entity_id
        AND type = p_type
    ) THEN
      RETURN;
    END IF;
  END IF;

  INSERT INTO public.admin_notifications (
    type, tag, entity_type, entity_id, actor_name, title, description, message,
    summary, action_label, action_url, link, severity, metadata, is_read
  ) VALUES (
    COALESCE(p_type, 'general'),
    COALESCE(p_tag, 'SYSTEM'),
    p_entity_type,
    p_entity_id,
    COALESCE(p_actor_name, 'Reseller'),
    COALESCE(p_title, 'Notification'),
    COALESCE(p_description, ''),
    COALESCE(p_description, ''),
    COALESCE(p_summary, ''),
    COALESCE(p_action_label, 'View'),
    COALESCE(p_action_url, '/admin'),
    COALESCE(p_action_url, '/admin'),
    COALESCE(p_severity, 'info'),
    COALESCE(p_metadata, '{}'::jsonb),
    false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.dispatch_admin_notification(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.dispatch_admin_notification(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) TO authenticated;

-- K. Update notify_premium_request_trigger to support ECOM_ORDER|, ECOM_INQUIRY|, ORDER_PAY|
CREATE OR REPLACE FUNCTION public.notify_premium_request_trigger()
RETURNS TRIGGER
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_method TEXT;
  v_title TEXT;
  v_tag TEXT;
  v_url TEXT;
  v_entity TEXT;
  v_type TEXT;
  v_summary TEXT;
BEGIN
  BEGIN
    v_method := COALESCE(NEW.payment_method, '');
    v_summary := COALESCE(NEW.user_name, 'রিসেলার') || ' · ৳' || COALESCE(NEW.amount, 0)::TEXT || ' · Trx: ' || COALESCE(NEW.trx_id, 'N/A');

    IF v_method LIKE 'ADD_BALANCE|%' THEN
      v_type := 'add_balance_request';
      v_tag := 'WALLET';
      v_entity := 'add_balance';
      v_title := 'নতুন অ্যাড ব্যালেন্স রিকোয়েস্ট';
      v_url := '/admin/add-balance?status=pending';
    ELSIF v_method LIKE 'RECHARGE|%' THEN
      v_type := 'mobile_recharge_request';
      v_tag := 'WALLET';
      v_entity := 'mobile_recharge';
      v_title := 'নতুন মোবাইল রিচার্জ রিকোয়েস্ট';
      v_url := '/admin/mobile-recharge';
    ELSIF v_method LIKE 'WIFI_BILL|%' THEN
      v_type := 'wifi_bill_request';
      v_tag := 'WALLET';
      v_entity := 'wifi_bill';
      v_title := 'নতুন ওয়াইফাই বিল রিকোয়েস্ট';
      v_url := '/admin/mobile-recharge';
    ELSIF v_method LIKE 'ORDER_PAY|%' THEN
      v_type := 'order_payment';
      v_tag := 'ORDER';
      v_entity := 'order';
      v_title := 'অর্ডার পেমেন্ট জমা #' || COALESCE(NEW.payment_number, '');
      v_url := '/admin/orders';
    ELSIF v_method LIKE 'ECOM_ORDER|%' THEN
      v_type := 'ecommerce_website_order';
      v_tag := 'SERVICE';
      v_entity := 'ecommerce_website';
      v_title := 'নতুন ই-কমার্স ওয়েবসাইট অর্ডার';
      v_url := '/admin/ecommerce-website';
    ELSIF v_method LIKE 'ECOM_INQUIRY|%' THEN
      v_type := 'ecommerce_website_inquiry';
      v_tag := 'SERVICE';
      v_entity := 'ecommerce_website';
      v_title := 'নতুন ই-কমার্স ওয়েবসাইট কথা বলার অনুরোধ';
      v_url := '/admin/ecommerce-website';
    ELSIF v_method LIKE 'FREELANCE|%' THEN
      v_type := 'freelance_order';
      v_tag := 'SERVICE';
      v_entity := 'freelance_order';
      v_title := 'নতুন ফ্রিল্যান্স সার্ভিস অর্ডার';
      v_url := '/admin/freelance-marketplace';
    ELSIF v_method LIKE 'COURSE_%' THEN
      v_type := 'course_request';
      v_tag := 'SERVICE';
      v_entity := 'course_request';
      v_title := 'নতুন কোর্স এক্সেস অনুরোধ';
      v_url := '/admin/course-settings';
    ELSE
      v_type := 'video_request';
      v_tag := 'SERVICE';
      v_entity := 'video_request';
      v_title := 'নতুন প্রিমিয়াম ভিডিও অনুরোধ';
      v_url := '/admin/video-settings';
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.admin_notifications
      WHERE entity_type = v_entity AND entity_id = NEW.id::TEXT AND type = v_type
    ) THEN
      INSERT INTO public.admin_notifications (
        type, tag, entity_type, entity_id, actor_name, title, description, summary, action_label, action_url, severity
      ) VALUES (
        v_type,
        v_tag,
        v_entity,
        NEW.id::TEXT,
        COALESCE(NEW.user_name, 'রিসেলার'),
        v_title,
        v_summary,
        v_summary,
        'বিস্তারিত দেখুন',
        v_url,
        'info'
      );
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'notify_premium_request_trigger error: %', SQLERRM;
  END;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- -------------------------------------------------------------------------------------
-- 7. HARDENED PREMIUM VIDEO ACCESS RPC (Excludes Non-VIP Add-Balance/Recharge/Order Rows)
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_video_settings_secure()
RETURNS TABLE (
  youtube_url TEXT,
  premium_group_url TEXT,
  premium_price NUMERIC,
  updated_at TIMESTAMP WITH TIME ZONE
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_is_admin BOOLEAN;
  v_approved BOOLEAN := FALSE;
  v_settings public.video_settings%ROWTYPE;
BEGIN
  SELECT * INTO v_settings FROM public.video_settings WHERE id = 'default';
  v_is_admin := public.is_admin();

  IF v_is_admin THEN
    RETURN QUERY SELECT v_settings.youtube_url, v_settings.premium_group_url, v_settings.premium_price, v_settings.updated_at;
    RETURN;
  END IF;

  IF auth.uid() IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.premium_video_requests
      WHERE user_id = auth.uid()::text
        AND status = 'approved'
        AND COALESCE(payment_method, '') NOT LIKE 'ADD_BALANCE|%'
        AND COALESCE(payment_method, '') NOT LIKE 'RECHARGE|%'
        AND COALESCE(payment_method, '') NOT LIKE 'WIFI_BILL|%'
        AND COALESCE(payment_method, '') NOT LIKE 'ORDER_PAY|%'
        AND COALESCE(payment_method, '') NOT LIKE 'ECOM_ORDER|%'
        AND COALESCE(payment_method, '') NOT LIKE 'ECOM_INQUIRY|%'
        AND COALESCE(payment_method, '') NOT LIKE 'FREELANCE|%'
        AND COALESCE(payment_method, '') NOT LIKE 'COURSE%'
    ) INTO v_approved;
  END IF;

  IF v_approved THEN
    RETURN QUERY SELECT v_settings.youtube_url, v_settings.premium_group_url, v_settings.premium_price, v_settings.updated_at;
  ELSE
    RETURN QUERY SELECT v_settings.youtube_url, ''::TEXT, v_settings.premium_price, v_settings.updated_at;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.get_video_settings_secure() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_video_settings_secure() TO anon, authenticated;

-- -------------------------------------------------------------------------------------
-- 8. CACHE VERSIONS TABLE & AUTO-INVALIDATION TRIGGERS (Fast Reload & Zero Egress Waste)
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.cache_versions (
  key TEXT PRIMARY KEY,
  version BIGINT NOT NULL DEFAULT 1,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

INSERT INTO public.cache_versions (key, version)
VALUES
  ('products', 1),
  ('categories', 1),
  ('banners', 1),
  ('delivery', 1),
  ('video_settings', 1)
ON CONFLICT (key) DO NOTHING;

ALTER TABLE public.cache_versions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can read cache versions" ON public.cache_versions;
CREATE POLICY "Public can read cache versions"
  ON public.cache_versions FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Admins can manage cache versions" ON public.cache_versions;
CREATE POLICY "Admins can manage cache versions"
  ON public.cache_versions FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE OR REPLACE FUNCTION public.bump_cache_version_from_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_key TEXT := TG_ARGV[0];
BEGIN
  INSERT INTO public.cache_versions (key, version, updated_at)
  VALUES (v_key, 2, timezone('utc'::text, now()))
  ON CONFLICT (key) DO UPDATE
  SET version = public.cache_versions.version + 1,
      updated_at = timezone('utc'::text, now());
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_bump_products_cache_version ON public.products;
CREATE TRIGGER trg_bump_products_cache_version
  AFTER INSERT OR UPDATE OR DELETE ON public.products
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.bump_cache_version_from_trigger('products');

DROP TRIGGER IF EXISTS trg_bump_categories_cache_version ON public.categories;
CREATE TRIGGER trg_bump_categories_cache_version
  AFTER INSERT OR UPDATE OR DELETE ON public.categories
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.bump_cache_version_from_trigger('categories');

DROP TRIGGER IF EXISTS trg_bump_subcategories_cache_version ON public.subcategories;
CREATE TRIGGER trg_bump_subcategories_cache_version
  AFTER INSERT OR UPDATE OR DELETE ON public.subcategories
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.bump_cache_version_from_trigger('categories');

-- -------------------------------------------------------------------------------------
-- 9. PUBLIC CONTACT INQUIRY RPC & PUBLIC INVOICE VERIFICATION RPC
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_contact_inquiry_public(
  p_name TEXT,
  p_phone TEXT,
  p_email TEXT DEFAULT '',
  p_message TEXT DEFAULT ''
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_name TEXT := left(trim(COALESCE(p_name, '')), 100);
  v_phone TEXT := left(trim(COALESCE(p_phone, '')), 30);
  v_email TEXT := left(trim(COALESCE(p_email, '')), 120);
  v_message TEXT := left(trim(COALESCE(p_message, '')), 1500);
  v_digits TEXT;
  v_summary TEXT;
BEGIN
  IF v_name = '' OR v_phone = '' OR v_message = '' THEN
    RAISE EXCEPTION 'নাম, মোবাইল নম্বর এবং বার্তা আবশ্যক।';
  END IF;

  v_digits := regexp_replace(v_phone, '\D', '', 'g');
  IF length(v_digits) < 10 THEN
    RAISE EXCEPTION 'সঠিক মোবাইল নম্বর প্রদান করুন।';
  END IF;

  v_summary := v_name || ' (' || v_phone || ')' || CASE WHEN v_email <> '' THEN ' · ' || v_email ELSE '' END || ': ' || left(v_message, 140);

  INSERT INTO public.admin_notifications (
    type, tag, entity_type, entity_id, actor_name, title, description, message,
    summary, action_label, action_url, link, severity, metadata, is_read
  ) VALUES (
    'contact_inquiry',
    'MESSAGE',
    'contact_inquiry',
    'contact-' || extract(epoch from now())::bigint::text || '-' || substr(md5(random()::text), 1, 4),
    v_name,
    'হোমপেজ থেকে নতুন যোগাযোগ বার্তা',
    v_name || ' (' || v_phone || ')' || CASE WHEN v_email <> '' THEN ' | ' || v_email ELSE '' END || ' — ' || v_message,
    v_name || ' (' || v_phone || ') — ' || v_message,
    v_summary,
    'সাপোর্ট দেখুন',
    '/admin/support',
    '/admin/support',
    'info',
    jsonb_build_object('name', v_name, 'phone', v_phone, 'email', v_email, 'message', v_message),
    false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_contact_inquiry_public(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_contact_inquiry_public(TEXT, TEXT, TEXT, TEXT) TO anon, authenticated, service_role;

DROP FUNCTION IF EXISTS public.verify_invoice_public(TEXT);
DROP FUNCTION IF EXISTS public.verify_invoice_public(TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.verify_invoice_public(
  p_invoice_number TEXT,
  p_token TEXT DEFAULT NULL
)
RETURNS TABLE (
  invoice_number TEXT,
  order_number TEXT,
  order_status TEXT,
  payment_status TEXT,
  created_at TIMESTAMPTZ,
  shop_name TEXT,
  is_verified BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clean TEXT;
  v_token TEXT := trim(coalesce(p_token, ''));
BEGIN
  v_clean := regexp_replace(trim(coalesce(p_invoice_number, '')), '^#', '');
  IF upper(v_clean) LIKE 'INV-%' THEN
    v_clean := substring(v_clean FROM 5);
  END IF;

  IF v_clean = '' THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    ('INV-' || o.order_number)::TEXT AS invoice_number,
    o.order_number::TEXT,
    coalesce(o.order_status, 'Pending')::TEXT,
    coalesce(o.payment_status, 'Pending')::TEXT,
    o.created_at,
    coalesce(nullif(trim(p.business_name), ''), nullif(trim(p.personal_name), ''), 'Verified Online Shop')::TEXT AS shop_name,
    TRUE AS is_verified
  FROM public.orders o
  LEFT JOIN public.profiles p ON p.id = o.user_id
  WHERE (
    o.order_number = v_clean
    OR upper('INV-' || o.order_number) = upper(trim(coalesce(p_invoice_number, '')))
  )
  AND (
    (v_token <> '' AND o.verification_token IS NOT NULL AND o.verification_token = v_token)
    OR (auth.uid() IS NOT NULL AND (o.user_id = auth.uid() OR public.is_admin()))
  )
  LIMIT 1;
END;
$$;

REVOKE ALL ON FUNCTION public.verify_invoice_public(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_invoice_public(TEXT, TEXT) TO anon, authenticated;

-- -------------------------------------------------------------------------------------
-- 10. EXTERNAL API MANAGEMENT TABLES & HARDENED GATEWAY RPCs
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.bexo_api_keys (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  store_name TEXT NOT NULL,
  store_url TEXT NOT NULL,
  key_prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  is_active BOOLEAN DEFAULT true NOT NULL,
  allowed_origins TEXT[] DEFAULT '{}'::TEXT[] NOT NULL,
  rate_limit_per_min INTEGER DEFAULT 60 NOT NULL,
  requests_count BIGINT DEFAULT 0 NOT NULL,
  last_used_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_bexo_api_keys_hash ON public.bexo_api_keys(key_hash);
CREATE INDEX IF NOT EXISTS idx_bexo_api_keys_active ON public.bexo_api_keys(is_active);
ALTER TABLE public.bexo_api_keys ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can view API keys" ON public.bexo_api_keys;
DROP POLICY IF EXISTS "Admins can insert API keys" ON public.bexo_api_keys;
DROP POLICY IF EXISTS "Admins can update API keys" ON public.bexo_api_keys;
DROP POLICY IF EXISTS "Admins can delete API keys" ON public.bexo_api_keys;
CREATE POLICY "Admins can view API keys" ON public.bexo_api_keys FOR SELECT USING (public.is_admin());
CREATE POLICY "Admins can insert API keys" ON public.bexo_api_keys FOR INSERT WITH CHECK (public.is_admin());
CREATE POLICY "Admins can update API keys" ON public.bexo_api_keys FOR UPDATE USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "Admins can delete API keys" ON public.bexo_api_keys FOR DELETE USING (public.is_admin());

CREATE TABLE IF NOT EXISTS public.bexo_api_logs (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  api_key_id UUID REFERENCES public.bexo_api_keys(id) ON DELETE SET NULL,
  endpoint TEXT NOT NULL,
  method TEXT NOT NULL,
  status_code INTEGER NOT NULL,
  ip_address TEXT,
  origin TEXT,
  response_time_ms INTEGER,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_bexo_api_logs_key ON public.bexo_api_logs(api_key_id);
CREATE INDEX IF NOT EXISTS idx_bexo_api_logs_created_at ON public.bexo_api_logs(created_at DESC);
ALTER TABLE public.bexo_api_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can view API logs" ON public.bexo_api_logs;
CREATE POLICY "Admins can view API logs" ON public.bexo_api_logs FOR SELECT USING (public.is_admin());

CREATE OR REPLACE FUNCTION public.verify_bexo_api_key(p_key_hash TEXT)
RETURNS TABLE (
  id UUID,
  store_name TEXT,
  store_url TEXT,
  rate_limit_per_min INTEGER,
  allowed_origins TEXT[],
  is_active BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
BEGIN
  IF p_key_hash IS NULL OR length(trim(p_key_hash)) <> 64 OR p_key_hash !~ '^[0-9a-fA-F]{64}$' THEN
    RETURN;
  END IF;

  UPDATE public.bexo_api_keys AS bak
  SET requests_count = bak.requests_count + 1,
      last_used_at = timezone('utc'::text, now()),
      updated_at = timezone('utc'::text, now())
  WHERE bak.key_hash = p_key_hash
    AND bak.is_active = true;

  RETURN QUERY
  SELECT k.id, k.store_name, k.store_url, k.rate_limit_per_min, k.allowed_origins, k.is_active
  FROM public.bexo_api_keys k
  WHERE k.key_hash = p_key_hash
    AND k.is_active = true
  LIMIT 1;
END;
$$;

ALTER FUNCTION public.verify_bexo_api_key(TEXT) OWNER TO postgres;

CREATE OR REPLACE FUNCTION public.log_bexo_api_request(
  p_api_key_id UUID,
  p_endpoint TEXT,
  p_method TEXT,
  p_status_code INTEGER,
  p_ip_address TEXT DEFAULT NULL,
  p_origin TEXT DEFAULT NULL,
  p_response_time_ms INTEGER DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_api_key_id IS NULL OR p_endpoint IS NULL OR p_method IS NULL OR p_status_code IS NULL THEN
    RETURN;
  END IF;
  IF p_status_code < 100 OR p_status_code > 599 THEN
    RETURN;
  END IF;
  IF upper(trim(p_method)) NOT IN ('GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS') THEN
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.bexo_api_keys WHERE id = p_api_key_id) THEN
    RETURN;
  END IF;

  INSERT INTO public.bexo_api_logs (
    api_key_id, endpoint, method, status_code, ip_address, origin, response_time_ms, created_at
  ) VALUES (
    p_api_key_id,
    left(trim(p_endpoint), 500),
    upper(trim(p_method)),
    p_status_code,
    left(trim(coalesce(p_ip_address, '')), 100),
    left(trim(coalesce(p_origin, '')), 255),
    CASE WHEN p_response_time_ms BETWEEN 0 AND 600000 THEN p_response_time_ms ELSE NULL END,
    timezone('utc'::text, now())
  );
END;
$$;

ALTER FUNCTION public.log_bexo_api_request(UUID, TEXT, TEXT, INTEGER, TEXT, TEXT, INTEGER) OWNER TO postgres;

REVOKE ALL ON TABLE public.bexo_api_keys FROM anon;
REVOKE ALL ON TABLE public.bexo_api_logs FROM anon;
REVOKE ALL ON TABLE public.bexo_api_logs FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.bexo_api_keys TO authenticated;
GRANT SELECT ON TABLE public.bexo_api_logs TO authenticated;
GRANT ALL ON TABLE public.bexo_api_keys TO service_role;
GRANT ALL ON TABLE public.bexo_api_logs TO service_role;

REVOKE ALL ON FUNCTION public.verify_bexo_api_key(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_bexo_api_key(TEXT) TO anon, service_role;

REVOKE ALL ON FUNCTION public.log_bexo_api_request(UUID, TEXT, TEXT, INTEGER, TEXT, TEXT, INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.log_bexo_api_request(UUID, TEXT, TEXT, INTEGER, TEXT, TEXT, INTEGER) FROM anon;
REVOKE ALL ON FUNCTION public.log_bexo_api_request(UUID, TEXT, TEXT, INTEGER, TEXT, TEXT, INTEGER) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.log_bexo_api_request(UUID, TEXT, TEXT, INTEGER, TEXT, TEXT, INTEGER) TO service_role;

-- -------------------------------------------------------------------------------------
-- 11. REALTIME PUBLICATION COVERAGE
-- -------------------------------------------------------------------------------------
DO $$
DECLARE
  t TEXT;
  realtime_tables TEXT[] := ARRAY[
    'orders',
    'wallet_transactions',
    'withdrawals',
    'mobile_recharges',
    'wifi_bills',
    'premium_video_requests',
    'support_tickets',
    'support_messages',
    'cache_versions',
    'admin_notifications'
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

-- -------------------------------------------------------------------------------------
-- 12. ANONYMIZED CUSTOMER DELIVERY HISTORY CHECKER (NO PII EXPOSED)
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_customer_delivery_history(p_phone TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_digits TEXT;
  v_suffix TEXT;
  v_delivered INTEGER := 0;
  v_returned INTEGER := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_digits := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  IF length(v_digits) < 10 THEN
    RETURN jsonb_build_object(
      'delivered_count', 0,
      'returned_count', 0,
      'total_orders', 0
    );
  END IF;

  v_suffix := right(v_digits, 10);

  SELECT
    count(*) FILTER (
      WHERE lower(coalesce(order_status, '')) = 'delivered'
         OR lower(coalesce(delivery_status, '')) = 'delivered'
    ),
    count(*) FILTER (
      WHERE lower(coalesce(order_status, '')) = 'returned'
         OR lower(coalesce(delivery_status, '')) = 'returned'
    )
  INTO v_delivered, v_returned
  FROM public.orders
  WHERE right(regexp_replace(coalesce(customer_phone, ''), '\D', '', 'g'), 10) = v_suffix
    AND upper(coalesce(order_number, '')) NOT LIKE 'TEST%'
    AND upper(coalesce(order_number, '')) NOT LIKE 'DEMO%'
    AND lower(coalesce(customer_name, '')) !~ '^(test|demo)(\s|$)'
    AND lower(coalesce(notes, '')) !~ '(\[demo\]|demo_test)';

  RETURN jsonb_build_object(
    'delivered_count', coalesce(v_delivered, 0),
    'returned_count', coalesce(v_returned, 0),
    'total_orders', coalesce(v_delivered, 0) + coalesce(v_returned, 0)
  );
END;
$$;

ALTER FUNCTION public.check_customer_delivery_history(TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.check_customer_delivery_history(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_customer_delivery_history(TEXT) TO authenticated, service_role;

-- -------------------------------------------------------------------------------------
-- 13. LIGHTWEIGHT WALLET BALANCE RPC (REPLACES CLIENT MULTI-TABLE SCANS)
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_my_wallet_balance()
RETURNS NUMERIC
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RETURN 0;
  END IF;
  RETURN GREATEST(0, COALESCE(public.compute_user_main_balance(v_uid), 0));
END;
$$;

ALTER FUNCTION public.get_my_wallet_balance() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_my_wallet_balance() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_wallet_balance() TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
