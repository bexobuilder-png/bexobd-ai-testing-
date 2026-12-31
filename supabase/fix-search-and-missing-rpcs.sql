-- =====================================================================================
-- BexoBD: Consolidated Repair Migration for Search, Visual Search & Missing RPCs/Tables
-- Run once in Supabase Dashboard -> SQL Editor -> New Query -> Run.
-- 100% idempotent (safe to run multiple times).
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- 1. Products `sales_count` column + Trigram Search Indexes (Name & SKU Speedup)
-- -------------------------------------------------------------------------------------
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS sales_count INTEGER NOT NULL DEFAULT 0;

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS idx_products_name_trgm
  ON public.products USING gin (name gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_products_code_trgm
  ON public.products USING gin (code gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_products_category_active
  ON public.products (category_id, is_active);

CREATE INDEX IF NOT EXISTS idx_products_slug_btree
  ON public.products (slug);

CREATE INDEX IF NOT EXISTS idx_products_sort_created
  ON public.products (sort_order DESC, created_at DESC);

-- -------------------------------------------------------------------------------------
-- 2. Persistent Visual Search Fingerprints (`public.product_visual_hashes`)
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_visual_hashes (
  product_id UUID PRIMARY KEY REFERENCES public.products(id) ON DELETE CASCADE,
  image_url TEXT NOT NULL,
  dhash_b64 TEXT NOT NULL,
  center_dhash_b64 TEXT NOT NULL,
  grid_rgb_b64 TEXT NOT NULL,
  center_rgb_b64 TEXT NOT NULL,
  hue_hist JSONB NOT NULL,
  search_text TEXT DEFAULT '',
  image_tokens TEXT DEFAULT '',
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_product_visual_hashes_updated
  ON public.product_visual_hashes (updated_at DESC);

ALTER TABLE public.product_visual_hashes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can read visual hashes" ON public.product_visual_hashes;
CREATE POLICY "Public can read visual hashes"
  ON public.product_visual_hashes FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Admins can manage visual hashes" ON public.product_visual_hashes;
CREATE POLICY "Admins can manage visual hashes"
  ON public.product_visual_hashes FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- -------------------------------------------------------------------------------------
-- 3. Global Cache Config (`public.app_config`) & Auto-Invalidation Triggers
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.app_config (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  cache_version BIGINT NOT NULL DEFAULT 1,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

ALTER TABLE public.app_config
  ADD COLUMN IF NOT EXISTS cache_version BIGINT NOT NULL DEFAULT 1;

ALTER TABLE public.app_config
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL;

INSERT INTO public.app_config (id, cache_version)
VALUES (1, 1)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.app_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can read app_config" ON public.app_config;
CREATE POLICY "Public can read app_config"
  ON public.app_config FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Admins can manage app_config" ON public.app_config;
CREATE POLICY "Admins can manage app_config"
  ON public.app_config FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE OR REPLACE FUNCTION public.increment_app_config_cache_version()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.app_config (id, cache_version, updated_at)
  VALUES (1, 2, timezone('utc'::text, now()))
  ON CONFLICT (id) DO UPDATE
  SET cache_version = public.app_config.cache_version + 1,
      updated_at = timezone('utc'::text, now());
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_app_config_cache_version_products ON public.products;
CREATE TRIGGER trg_app_config_cache_version_products
  AFTER INSERT OR UPDATE OR DELETE ON public.products
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.increment_app_config_cache_version();

DROP TRIGGER IF EXISTS trg_app_config_cache_version_categories ON public.categories;
CREATE TRIGGER trg_app_config_cache_version_categories
  AFTER INSERT OR UPDATE OR DELETE ON public.categories
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.increment_app_config_cache_version();

-- -------------------------------------------------------------------------------------
-- 4. IP Registration Limits (`public.registration_ip_limits`)
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.registration_ip_limits (
  ip_address TEXT PRIMARY KEY,
  otp_attempts INTEGER NOT NULL DEFAULT 0,
  accounts_created INTEGER NOT NULL DEFAULT 0,
  emails_attempted TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  completed_user_ids TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  window_started_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now()),
  last_attempt_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_registration_ip_limits_last_attempt
  ON public.registration_ip_limits (last_attempt_at DESC);

ALTER TABLE public.registration_ip_limits ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can manage registration_ip_limits" ON public.registration_ip_limits;
CREATE POLICY "Admins can manage registration_ip_limits"
  ON public.registration_ip_limits FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- -------------------------------------------------------------------------------------
-- 5. Category Product Counts RPC (Resolve overload / missing parameter issues)
-- -------------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.get_category_product_counts();
DROP FUNCTION IF EXISTS public.get_category_product_counts(boolean);

CREATE OR REPLACE FUNCTION public.get_category_product_counts(
  p_include_inactive boolean DEFAULT false
)
RETURNS TABLE (
  category_id uuid,
  product_count bigint
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT
    p.category_id,
    COUNT(*)::bigint AS product_count
  FROM public.products AS p
  WHERE (p.slug IS DISTINCT FROM 'freelance_service')
    AND (p_include_inactive OR COALESCE(p.is_active, true) = true)
  GROUP BY p.category_id;
$$;

REVOKE ALL ON FUNCTION public.get_category_product_counts(boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_category_product_counts(boolean) TO anon, authenticated;

-- -------------------------------------------------------------------------------------
-- 6. Referrer Lookup RPC (`lookup_referrer_exists`)
-- -------------------------------------------------------------------------------------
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

-- -------------------------------------------------------------------------------------
-- 7. Public Contact Inquiry RPC (`submit_contact_inquiry_public`)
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

-- -------------------------------------------------------------------------------------
-- 8. Public Invoice Verification RPC (`verify_invoice_public`)
-- -------------------------------------------------------------------------------------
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
