-- =====================================================================================
-- BexoBD: 50k+ Customers Architecture & Supabase Quota Optimization SQL
-- Run this script once in Supabase Dashboard -> SQL Editor.
-- Safe & idempotent (can be re-run safely).
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- 1. Persistent Visual Search Fingerprints (avoids re-downloading 8,800+ images)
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
-- 2. Indexes for Wallet Cursor Pagination (created_at DESC, id DESC) & Admin Counts
-- -------------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_wallet_transactions_user_created
  ON public.wallet_transactions (user_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_wallet_transactions_user_ref
  ON public.wallet_transactions (user_id, reference_type, reference_id);

CREATE INDEX IF NOT EXISTS idx_withdrawals_user_created_id
  ON public.withdrawals (user_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_premium_video_requests_user_created_id
  ON public.premium_video_requests (user_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_admin_notifications_unread
  ON public.admin_notifications (is_read, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_orders_created_at_desc
  ON public.orders (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_withdrawals_status
  ON public.withdrawals (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_profiles_role_status
  ON public.profiles (role, account_status);

-- -------------------------------------------------------------------------------------
-- 3. Admin Server-Side Aggregation RPCs (returns counts only, zero full-table egress)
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

REVOKE ALL ON FUNCTION public.get_admin_unread_notification_counts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_admin_unread_notification_counts() TO authenticated;

CREATE OR REPLACE FUNCTION public.get_admin_dashboard_overview_stats()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_total BIGINT := 0;
  v_active BIGINT := 0;
  v_suspended BIGINT := 0;
  v_banned BIGINT := 0;
  v_w_pending_count BIGINT := 0;
  v_w_pending_amount NUMERIC := 0;
  v_w_completed_count BIGINT := 0;
  v_ab_pending_count BIGINT := 0;
  v_ab_pending_amount NUMERIC := 0;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT
    COUNT(*) FILTER (WHERE COALESCE(role, 'reseller') <> 'admin'),
    COUNT(*) FILTER (WHERE COALESCE(role, 'reseller') <> 'admin' AND COALESCE(account_status, 'active') = 'active'),
    COUNT(*) FILTER (WHERE COALESCE(role, 'reseller') <> 'admin' AND account_status = 'suspended'),
    COUNT(*) FILTER (WHERE COALESCE(role, 'reseller') <> 'admin' AND account_status = 'banned')
  INTO v_total, v_active, v_suspended, v_banned
  FROM public.profiles;

  SELECT
    COUNT(*) FILTER (WHERE status = 'Pending'),
    COALESCE(SUM(amount) FILTER (WHERE status = 'Pending'), 0),
    COUNT(*) FILTER (WHERE status = 'Completed')
  INTO v_w_pending_count, v_w_pending_amount, v_w_completed_count
  FROM public.withdrawals;

  SELECT
    COUNT(*),
    COALESCE(SUM(amount), 0)
  INTO v_ab_pending_count, v_ab_pending_amount
  FROM public.premium_video_requests
  WHERE payment_method LIKE 'ADD_BALANCE|%'
    AND LOWER(COALESCE(status, 'pending')) = 'pending';

  RETURN jsonb_build_object(
    'total', v_total,
    'active', v_active,
    'suspended', v_suspended,
    'banned', v_banned,
    'pending_withdrawals_count', v_w_pending_count,
    'pending_withdrawals_amount', v_w_pending_amount,
    'completed_withdrawals_count', v_w_completed_count,
    'pending_add_balance_count', v_ab_pending_count,
    'pending_add_balance_amount', v_ab_pending_amount
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_dashboard_overview_stats() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_admin_dashboard_overview_stats() TO authenticated;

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

REVOKE ALL ON FUNCTION public.get_admin_order_tab_counts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_admin_order_tab_counts() TO authenticated;

NOTIFY pgrst, 'reload schema';
