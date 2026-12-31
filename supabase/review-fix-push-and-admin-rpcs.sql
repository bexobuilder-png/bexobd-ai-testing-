-- =====================================================================================
-- BexoBD Reviewed SQL Migration: Fix push_subscriptions 403 & optional Admin Count RPCs
-- DO NOT run blindly in production — review in Supabase SQL Editor first.
-- Safe, additive, idempotent. Does not drop tables or delete existing rows.
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- 1. Fix push_subscriptions RLS so logged-in users (and admins) manage ONLY own rows,
--    and server trigger enforces user_id = auth.uid() & verified is_admin flag.
-- -------------------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.push_subscriptions') IS NOT NULL THEN
    ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS "Admins can manage push_subscriptions" ON public.push_subscriptions;
    DROP POLICY IF EXISTS "Allow all push_subscriptions for authenticated" ON public.push_subscriptions;
    DROP POLICY IF EXISTS "Users manage own push subscriptions" ON public.push_subscriptions;

    CREATE POLICY "Users manage own push subscriptions"
      ON public.push_subscriptions
      FOR ALL
      TO authenticated
      USING (auth.uid() = user_id)
      WITH CHECK (auth.uid() = user_id);

    REVOKE ALL ON public.push_subscriptions FROM PUBLIC, anon;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.push_subscriptions TO authenticated;
    GRANT ALL ON public.push_subscriptions TO service_role;
  END IF;
END $$;

-- Enforce server-verified user_id and is_admin on client writes (prevents role spoofing)
CREATE OR REPLACE FUNCTION public.enforce_push_subscription_role()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    NEW.user_id := auth.uid();
    NEW.is_admin := public.is_admin();
  END IF;
  NEW.last_seen_at := now();
  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF to_regclass('public.push_subscriptions') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_enforce_push_subscription_role ON public.push_subscriptions;
    CREATE TRIGGER trg_enforce_push_subscription_role
      BEFORE INSERT OR UPDATE ON public.push_subscriptions
      FOR EACH ROW
      EXECUTE FUNCTION public.enforce_push_subscription_role();
  END IF;
END $$;

-- Optional ownership-safe upsert RPC: handles switching accounts on the same browser
-- endpoint without loosening SELECT/UPDATE/DELETE RLS policies on push_subscriptions.
CREATE OR REPLACE FUNCTION public.upsert_my_push_subscription(
  p_endpoint TEXT,
  p_keys JSONB,
  p_user_agent TEXT DEFAULT ''
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_is_admin BOOLEAN;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  IF p_endpoint IS NULL OR btrim(p_endpoint) = '' OR p_keys IS NULL THEN
    RAISE EXCEPTION 'Invalid subscription payload';
  END IF;

  v_is_admin := public.is_admin();

  INSERT INTO public.push_subscriptions (user_id, is_admin, endpoint, keys, user_agent, last_seen_at)
  VALUES (v_uid, v_is_admin, btrim(p_endpoint), p_keys, left(coalesce(p_user_agent, ''), 300), now())
  ON CONFLICT (endpoint) DO UPDATE
  SET user_id = v_uid,
      is_admin = v_is_admin,
      keys = EXCLUDED.keys,
      user_agent = EXCLUDED.user_agent,
      last_seen_at = now();
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_my_push_subscription(TEXT, JSONB, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_my_push_subscription(TEXT, JSONB, TEXT) TO authenticated;

-- -------------------------------------------------------------------------------------
-- 2. Optional Admin Aggregation RPCs (admin pages now use direct head:true counts so
--    no 404s occur even without these, but installing them cuts admin count queries).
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
        WHEN LOWER(TRIM(COALESCE(order_status, '') || ' ' || COALESCE(delivery_status, ''))) LIKE '%return%' THEN 'returned'
        WHEN LOWER(TRIM(COALESCE(order_status, '') || ' ' || COALESCE(delivery_status, ''))) LIKE '%cancel%' THEN 'cancelled'
        WHEN LOWER(TRIM(COALESCE(order_status, ''))) LIKE '%deliver%'
          OR LOWER(TRIM(COALESCE(order_status, ''))) LIKE '%complete%'
          OR LOWER(TRIM(COALESCE(delivery_status, ''))) LIKE '%deliver%'
          OR LOWER(TRIM(COALESCE(delivery_status, ''))) LIKE '%complete%' THEN 'delivered'
        WHEN LOWER(TRIM(COALESCE(order_status, ''))) LIKE '%ship%'
          OR LOWER(TRIM(COALESCE(order_status, ''))) LIKE '%transit%' THEN 'shipped'
        WHEN LOWER(TRIM(COALESCE(order_status, ''))) LIKE '%process%'
          OR LOWER(TRIM(COALESCE(order_status, ''))) LIKE '%confirm%' THEN 'processing'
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

NOTIFY pgrst, 'reload schema';
