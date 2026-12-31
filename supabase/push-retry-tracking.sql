-- =====================================================================================
-- BexoBD: Web Push Delivery Tracking & Limited Retry Queue (Idempotent Migration)
-- File: supabase/push-retry-tracking.sql
-- Safe to run on top of notifications-step-03-rebuild.sql (does NOT touch existing
-- triggers, webhooks, push_subscriptions RLS, or notification table policies).
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- 1. TABLE: public.push_delivery_log
-- Honest delivery limit: status = 'sent' confirms the Web Push service accepted the
-- payload (HTTP 200/201). Web Push protocol cannot confirm device display or open.
-- -------------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.push_delivery_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_table TEXT NOT NULL
    CHECK (notification_table IN ('user_notifications', 'admin_notifications')),
  notification_id UUID NOT NULL,
  subscription_id UUID REFERENCES public.push_subscriptions(id) ON DELETE SET NULL,
  user_id UUID,
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'sent', 'failed', 'pruned', 'gave_up')),
  attempts INT NOT NULL DEFAULT 0,
  next_retry_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (notification_table, notification_id, subscription_id)
);

CREATE INDEX IF NOT EXISTS idx_push_delivery_log_retry_due
  ON public.push_delivery_log (next_retry_at ASC, created_at ASC)
  WHERE status = 'failed' AND next_retry_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_push_delivery_log_created_at
  ON public.push_delivery_log (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_push_delivery_log_notif
  ON public.push_delivery_log (notification_table, notification_id);

CREATE OR REPLACE FUNCTION public.touch_push_delivery_log_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_push_delivery_log_updated_at ON public.push_delivery_log;
CREATE TRIGGER trg_push_delivery_log_updated_at
  BEFORE UPDATE ON public.push_delivery_log
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_push_delivery_log_updated_at();

-- Strict RLS: Admins may SELECT only; service_role (Edge Function) handles all writes.
ALTER TABLE public.push_delivery_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can select push_delivery_log" ON public.push_delivery_log;
CREATE POLICY "Admins can select push_delivery_log"
  ON public.push_delivery_log FOR SELECT
  TO authenticated
  USING (public.is_admin());

REVOKE ALL ON public.push_delivery_log FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.push_delivery_log TO authenticated;
GRANT ALL ON public.push_delivery_log TO service_role;

-- -------------------------------------------------------------------------------------
-- 2. ATOMIC RETRY CLAIM RPC (service_role only, FOR UPDATE SKIP LOCKED)
-- Prevents concurrent retry runner invocations from ever sending the same row twice.
-- Max 4 total attempts (1 initial + 3 retries).
-- -------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.claim_due_push_retries(p_limit INT DEFAULT 100)
RETURNS TABLE (
  log_id UUID,
  notification_table TEXT,
  notification_id UUID,
  subscription_id UUID,
  user_id UUID,
  attempts INT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  RETURN QUERY
  WITH due AS (
    SELECT l.id
    FROM public.push_delivery_log l
    WHERE l.status = 'failed'
      AND l.next_retry_at IS NOT NULL
      AND l.next_retry_at <= now()
      AND l.attempts < 4
    ORDER BY l.next_retry_at ASC, l.created_at ASC
    LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 100), 100))
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.push_delivery_log l
  SET
    next_retry_at = NULL,
    updated_at = now()
  FROM due
  WHERE l.id = due.id
  RETURNING
    l.id AS log_id,
    l.notification_table,
    l.notification_id,
    l.subscription_id,
    l.user_id,
    l.attempts;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_due_push_retries(INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_due_push_retries(INT) TO service_role;

-- -------------------------------------------------------------------------------------
-- 3. ADMIN DELIVERY STATS RPCs (gated by public.is_admin())
-- Honest limit: 'sent' means the Web Push service accepted the message; it cannot
-- confirm the phone displayed it or the user opened it.
-- -------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_get_push_delivery_stats(p_days INT DEFAULT 7)
RETURNS TABLE (
  day DATE,
  queued BIGINT,
  sent BIGINT,
  failed BIGINT,
  pruned BIGINT,
  gave_up BIGINT,
  total BIGINT,
  success_rate NUMERIC(6, 4)
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_days INT := GREATEST(1, LEAST(COALESCE(p_days, 7), 90));
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'অনুমতি নেই: শুধুমাত্র অ্যাডমিন ডেলিভারি পরিসংখ্যান দেখতে পারবেন।';
  END IF;

  RETURN QUERY
  WITH days AS (
    SELECT generate_series(
      (now() AT TIME ZONE 'Asia/Dhaka')::date - (v_days - 1),
      (now() AT TIME ZONE 'Asia/Dhaka')::date,
      interval '1 day'
    )::date AS d
  ),
  agg AS (
    SELECT
      (l.created_at AT TIME ZONE 'Asia/Dhaka')::date AS d,
      COUNT(*) FILTER (WHERE l.status = 'queued')::BIGINT AS queued_cnt,
      COUNT(*) FILTER (WHERE l.status = 'sent')::BIGINT AS sent_cnt,
      COUNT(*) FILTER (WHERE l.status = 'failed')::BIGINT AS failed_cnt,
      COUNT(*) FILTER (WHERE l.status = 'pruned')::BIGINT AS pruned_cnt,
      COUNT(*) FILTER (WHERE l.status = 'gave_up')::BIGINT AS gave_up_cnt,
      COUNT(*)::BIGINT AS total_cnt
    FROM public.push_delivery_log l
    WHERE l.created_at >= (
      ((now() AT TIME ZONE 'Asia/Dhaka')::date - (v_days - 1))::timestamp AT TIME ZONE 'Asia/Dhaka'
    )
    GROUP BY 1
  )
  SELECT
    days.d AS day,
    COALESCE(agg.queued_cnt, 0)::BIGINT AS queued,
    COALESCE(agg.sent_cnt, 0)::BIGINT AS sent,
    COALESCE(agg.failed_cnt, 0)::BIGINT AS failed,
    COALESCE(agg.pruned_cnt, 0)::BIGINT AS pruned,
    COALESCE(agg.gave_up_cnt, 0)::BIGINT AS gave_up,
    COALESCE(agg.total_cnt, 0)::BIGINT AS total,
    CASE
      WHEN (COALESCE(agg.sent_cnt, 0) + COALESCE(agg.gave_up_cnt, 0)) > 0
        THEN ROUND(
          COALESCE(agg.sent_cnt, 0)::NUMERIC
          / (COALESCE(agg.sent_cnt, 0) + COALESCE(agg.gave_up_cnt, 0))::NUMERIC,
          4
        )
      ELSE NULL
    END::NUMERIC(6, 4) AS success_rate
  FROM days
  LEFT JOIN agg ON agg.d = days.d
  ORDER BY days.d DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_push_delivery_stats(INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_get_push_delivery_stats(INT) TO authenticated;

-- Per-batch push delivery count helper for Admin -> Send Notification history cards
CREATE OR REPLACE FUNCTION public.admin_get_push_batch_delivery_counts(p_batch_ids TEXT[])
RETURNS TABLE (
  batch_id TEXT,
  sent_count BIGINT,
  total_count BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'অনুমতি নেই।';
  END IF;

  IF p_batch_ids IS NULL OR array_length(p_batch_ids, 1) IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    COALESCE(un.entity_id, un.id::text) AS batch_id,
    COUNT(pdl.id) FILTER (WHERE pdl.status = 'sent')::BIGINT AS sent_count,
    COUNT(pdl.id)::BIGINT AS total_count
  FROM public.user_notifications un
  INNER JOIN public.push_delivery_log pdl
    ON pdl.notification_table = 'user_notifications'
   AND pdl.notification_id = un.id
  WHERE un.entity_type = 'admin_broadcast'
    AND COALESCE(un.entity_id, un.id::text) = ANY(p_batch_ids)
  GROUP BY COALESCE(un.entity_id, un.id::text);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_push_batch_delivery_counts(TEXT[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_get_push_batch_delivery_counts(TEXT[]) TO authenticated;

-- -------------------------------------------------------------------------------------
-- 4. RETRY RUNNER SCHEDULE (pg_cron + pg_net calling send-push with {"retry": true})
-- Requires pg_cron, pg_net, and Vault secret 'PUSH_WEBHOOK_SECRET'.
-- Never commits any plaintext secret in SQL.
-- -------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.run_push_retry_cron()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_secret TEXT;
  v_has_due BOOLEAN;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM public.push_delivery_log
    WHERE status = 'failed'
      AND next_retry_at IS NOT NULL
      AND next_retry_at <= now()
      AND attempts < 4
  ) INTO v_has_due;

  IF NOT v_has_due THEN
    RETURN;
  END IF;

  IF to_regclass('vault.decrypted_secrets') IS NOT NULL THEN
    SELECT decrypted_secret
      INTO v_secret
      FROM vault.decrypted_secrets
      WHERE name IN ('PUSH_WEBHOOK_SECRET', 'push_webhook_secret')
      ORDER BY created_at DESC
      LIMIT 1;
  END IF;

  IF COALESCE(v_secret, '') = '' THEN
    v_secret := NULLIF(current_setting('app.settings.push_webhook_secret', true), '');
  END IF;

  IF COALESCE(v_secret, '') = '' THEN
    RAISE WARNING 'bexo_send_push_retry: PUSH_WEBHOOK_SECRET not found in vault.decrypted_secrets; add it via vault.create_secret before retries can fire.';
    RETURN;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    RAISE WARNING 'bexo_send_push_retry: pg_net extension is not installed.';
    RETURN;
  END IF;

  PERFORM net.http_post(
    url := 'https://tblehqhuofxfaqxdfivh.supabase.co/functions/v1/send-push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-webhook-secret', v_secret
    ),
    body := '{"retry": true}'::jsonb,
    timeout_milliseconds := 10000
  );
END;
$$;

REVOKE ALL ON FUNCTION public.run_push_retry_cron() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_push_retry_cron() TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron')
     AND EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    PERFORM cron.unschedule('bexo_send_push_retry')
    WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'bexo_send_push_retry');

    PERFORM cron.schedule(
      'bexo_send_push_retry',
      '* * * * *',
      'SELECT public.run_push_retry_cron();'
    );
  ELSE
    RAISE WARNING 'bexo_send_push_retry not scheduled: enable pg_cron and pg_net first (see instructions below).';
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'bexo_send_push_retry schedule skipped: %', SQLERRM;
END $$;

-- -------------------------------------------------------------------------------------
-- MANUAL SETUP REFERENCE (only needed if pg_cron/pg_net or Vault secret are not active):
--   CREATE EXTENSION IF NOT EXISTS pg_cron;
--   CREATE EXTENSION IF NOT EXISTS pg_net;
--   SELECT vault.create_secret('<YOUR_PUSH_WEBHOOK_SECRET>', 'PUSH_WEBHOOK_SECRET');
--   SELECT cron.schedule('bexo_send_push_retry', '* * * * *', 'SELECT public.run_push_retry_cron();');
-- -------------------------------------------------------------------------------------
