-- =====================================================================================
-- BexoBD: Idempotent Audit Fix Migration (Section B)
-- Run in Supabase Dashboard -> SQL Editor AFTER running diagnostic-readonly-audit.sql.
-- 100% additive & idempotent (safe to re-run).
--
-- Scope:
--   1. Step 3: Harden public.is_admin() + video_settings strict allowlist RLS
--              (includes 'category_groups_config'; NEVER USING (true); 'default' stays admin-only).
--   2. Step 2: Support tickets/messages indexes & safe RLS policies.
--   3. Step 4: Missing public.registration_ip_limits (+ otp_attempts) table,
--              pg_trgm + product search indexes, get_category_product_counts(boolean),
--              lookup_referrer_exists(text), submit_contact_inquiry_public(...).
--   4. Step 5: Admin count/KPI aggregation RPCs (admin-gated via public.is_admin()):
--              get_admin_unread_notification_counts(),
--              get_admin_order_tab_counts(),
--              get_admin_withdrawal_kpi_summary().
--
-- Explicitly EXCLUDED per owner rules:
--   - NO permissive USING (true) policy on video_settings
--   - NO payout_accounts biometric clearing or step-up RLS changes
--   - NO product_visual_hashes / image / visual search changes
--   - NO push cron or catalog sync / cron changes
--   - NO invented RPCs (get_product_by_slug, increment_product_views, search_products)
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- 1. STEP 3: Unified Admin Check (safe for anon; returns FALSE when auth.uid() IS NULL)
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
-- 2. STEP 3: video_settings strict allowlist RLS (NEVER USING (true); keep 'default' admin-only)
-- -------------------------------------------------------------------------------------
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
-- 3. STEP 2: support_tickets & support_messages indexes & policies
-- -------------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_support_tickets_updated_at
  ON public.support_tickets (updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_support_messages_ticket_created
  ON public.support_messages (ticket_id, created_at ASC);

ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own tickets" ON public.support_tickets;
CREATE POLICY "Users can view their own tickets"
  ON public.support_tickets FOR SELECT
  USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "Users can create their own tickets" ON public.support_tickets;
CREATE POLICY "Users can create their own tickets"
  ON public.support_tickets FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update their own tickets" ON public.support_tickets;
CREATE POLICY "Users can update their own tickets"
  ON public.support_tickets FOR UPDATE
  USING (auth.uid() = user_id OR public.is_admin())
  WITH CHECK (auth.uid() = user_id OR public.is_admin());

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
-- 4. STEP 4: public.registration_ip_limits (+ otp_attempts)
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

-- Ensure otp_attempts exists if an older table was created without it
ALTER TABLE public.registration_ip_limits
  ADD COLUMN IF NOT EXISTS otp_attempts INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_registration_ip_limits_last_attempt
  ON public.registration_ip_limits (last_attempt_at DESC);

ALTER TABLE public.registration_ip_limits ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can manage registration_ip_limits" ON public.registration_ip_limits;
CREATE POLICY "Admins can manage registration_ip_limits"
  ON public.registration_ip_limits FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- -------------------------------------------------------------------------------------
-- 5. STEP 4: Product search indexes & missing public/utility RPCs (non-visual)
-- -------------------------------------------------------------------------------------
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
-- 6. STEP 5: Admin Server-Side Aggregation RPCs (replaces multi-query fan-out & 5000-row pulls)
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_admin_unread_notification_counts()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_counts JSONB;
  v_total BIGINT;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT
    COALESCE(jsonb_object_agg(tag_key, cnt), '{}'::jsonb),
    COALESCE(SUM(cnt), 0)
  INTO v_counts, v_total
  FROM (
    SELECT
      CASE
        WHEN COALESCE(NULLIF(TRIM(tag), ''), '') <> '' THEN UPPER(TRIM(tag))
        WHEN LOWER(COALESCE(type, '')) LIKE '%order%' THEN 'ORDER'
        WHEN LOWER(COALESCE(type, '')) LIKE '%payout%' OR LOWER(COALESCE(type, '')) LIKE '%withdraw%' THEN 'PAYOUT'
        WHEN LOWER(COALESCE(type, '')) LIKE '%support%' OR LOWER(COALESCE(type, '')) LIKE '%message%' OR LOWER(COALESCE(type, '')) LIKE '%contact%' THEN 'MESSAGE'
        WHEN LOWER(COALESCE(type, '')) LIKE '%user%' THEN 'USER'
        WHEN LOWER(COALESCE(type, '')) LIKE '%product%' THEN 'PRODUCT'
        WHEN LOWER(COALESCE(type, '')) LIKE '%balance%' OR LOWER(COALESCE(type, '')) LIKE '%recharge%' OR LOWER(COALESCE(type, '')) LIKE '%wifi%' THEN 'WALLET'
        WHEN LOWER(COALESCE(type, '')) LIKE '%freelance%' OR LOWER(COALESCE(type, '')) LIKE '%course%' OR LOWER(COALESCE(type, '')) LIKE '%video%' OR LOWER(COALESCE(type, '')) LIKE '%ecommerce%' THEN 'SERVICE'
        ELSE 'SYSTEM'
      END AS tag_key,
      COUNT(*)::bigint AS cnt
    FROM public.admin_notifications
    WHERE is_read = false
    GROUP BY 1
  ) sub;

  RETURN jsonb_build_object(
    'counts', COALESCE(v_counts, '{}'::jsonb),
    'total', COALESCE(v_total, 0)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_unread_notification_counts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_unread_notification_counts() TO authenticated;

CREATE OR REPLACE FUNCTION public.get_admin_order_tab_counts()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_result JSONB;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  WITH normalized AS (
    SELECT
      CASE
        WHEN LOWER(TRIM(COALESCE(order_status, delivery_status, ''))) LIKE '%return%' THEN 'returned'
        WHEN LOWER(TRIM(COALESCE(order_status, delivery_status, ''))) LIKE '%cancel%' THEN 'cancelled'
        WHEN LOWER(TRIM(COALESCE(order_status, delivery_status, ''))) LIKE '%deliver%' OR LOWER(TRIM(COALESCE(order_status, delivery_status, ''))) LIKE '%complete%' THEN 'delivered'
        WHEN LOWER(TRIM(COALESCE(order_status, delivery_status, ''))) LIKE '%ship%' OR LOWER(TRIM(COALESCE(order_status, delivery_status, ''))) LIKE '%transit%' THEN 'shipped'
        WHEN LOWER(TRIM(COALESCE(order_status, delivery_status, ''))) LIKE '%process%' OR LOWER(TRIM(COALESCE(order_status, delivery_status, ''))) LIKE '%confirm%' THEN 'processing'
        ELSE 'pending'
      END AS norm_status
    FROM public.orders
  )
  SELECT jsonb_build_object(
    'all', COUNT(*),
    'pending', COUNT(*) FILTER (WHERE norm_status = 'pending'),
    'processing', COUNT(*) FILTER (WHERE norm_status = 'processing'),
    'shipped', COUNT(*) FILTER (WHERE norm_status = 'shipped'),
    'delivered', COUNT(*) FILTER (WHERE norm_status = 'delivered'),
    'cancelled', COUNT(*) FILTER (WHERE norm_status = 'cancelled'),
    'returned', COUNT(*) FILTER (WHERE norm_status = 'returned')
  )
  INTO v_result
  FROM normalized;

  RETURN COALESCE(
    v_result,
    '{"all":0,"pending":0,"processing":0,"shipped":0,"delivered":0,"cancelled":0,"returned":0}'::jsonb
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_order_tab_counts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_order_tab_counts() TO authenticated;

CREATE OR REPLACE FUNCTION public.get_admin_withdrawal_kpi_summary()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_result JSONB;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT jsonb_build_object(
    'totalCount', COUNT(*)::bigint,
    'pendingCount', COUNT(*) FILTER (WHERE status = 'Pending')::bigint,
    'pendingTotalAmount', COALESCE(SUM(amount) FILTER (WHERE status = 'Pending'), 0),
    'completedCount', COUNT(*) FILTER (WHERE status = 'Completed')::bigint,
    'completedTotalAmount', COALESCE(SUM(amount) FILTER (WHERE status = 'Completed'), 0),
    'rejectedCount', COUNT(*) FILTER (WHERE status = 'Rejected')::bigint
  )
  INTO v_result
  FROM public.withdrawals;

  RETURN COALESCE(
    v_result,
    '{"totalCount":0,"pendingCount":0,"pendingTotalAmount":0,"completedCount":0,"completedTotalAmount":0,"rejectedCount":0}'::jsonb
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_withdrawal_kpi_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_withdrawal_kpi_summary() TO authenticated;

-- -------------------------------------------------------------------------------------
-- 7. Reload PostgREST schema cache
-- -------------------------------------------------------------------------------------
NOTIFY pgrst, 'reload schema';
