-- =============================================================================
-- BexoBD Phase 4 Migration: Durability, Sub-Admin Permissions & Protected Logs
-- Matching rollback: 20261227_phase4_durability_roles_logs.rollback.sql
-- Read-only audit:   20261227_phase4_audit_prerequisites.sql
--
-- Rules honoured:
--   - NO cron jobs, background workers, automatic sync, or database triggers.
--   - NO changes to CATALOG_AUTO_SYNC_ENABLED or product image URLs.
--   - NO DELETE of existing data (legacy video_settings row is kept intact
--     as a rollback backup after copying into admin_email_history).
--   - Strict RLS enabled and PUBLIC/anon revoked on every new table.
--   - Idempotent DDL (safe to re-run).
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Helper: Active sub-admin check (read-only helper for RLS policies)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_active_sub_admin()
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
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND lower(btrim(COALESCE(p.role, ''))) IN ('sub_admin', 'subadmin', 'sub-admin')
        AND lower(btrim(COALESCE(p.account_status, 'active'))) NOT IN ('suspended', 'banned')
    )
  END;
$$;

ALTER FUNCTION public.is_active_sub_admin() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_active_sub_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_active_sub_admin() TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Durable Product Import Jobs & Per-Row Checkpoints
--    Admin resumes incomplete/failed jobs with a click; retry is safe via SKU.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_import_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_email TEXT NULL,
  file_name TEXT NULL,
  mode TEXT NOT NULL DEFAULT 'skip' CHECK (mode IN ('skip', 'update')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'partial', 'completed', 'failed', 'cancelled')),
  total_rows INTEGER NOT NULL DEFAULT 0 CHECK (total_rows >= 0),
  processed_rows INTEGER NOT NULL DEFAULT 0 CHECK (processed_rows >= 0),
  inserted_count INTEGER NOT NULL DEFAULT 0 CHECK (inserted_count >= 0),
  updated_count INTEGER NOT NULL DEFAULT 0 CHECK (updated_count >= 0),
  skipped_count INTEGER NOT NULL DEFAULT 0 CHECK (skipped_count >= 0),
  failed_count INTEGER NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
  batch_size INTEGER NOT NULL DEFAULT 200 CHECK (batch_size >= 1 AND batch_size <= 500),
  default_main_category_id TEXT NULL,
  default_subcategory_id TEXT NULL,
  last_error TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  completed_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_product_import_jobs_status_created
  ON public.product_import_jobs (status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.product_import_job_rows (
  id BIGSERIAL PRIMARY KEY,
  job_id UUID NOT NULL REFERENCES public.product_import_jobs(id) ON DELETE CASCADE,
  row_number INTEGER NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  code_key TEXT NOT NULL DEFAULT '',
  batch_index INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'inserted', 'updated', 'skipped', 'failed')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  error_message TEXT NULL,
  -- Stores original RPC row payload verbatim (image URLs never rewritten)
  raw_payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (job_id, row_number)
);

CREATE INDEX IF NOT EXISTS idx_product_import_job_rows_resume
  ON public.product_import_job_rows (job_id, status, batch_index, row_number);

ALTER TABLE public.product_import_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_import_job_rows ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.product_import_jobs FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.product_import_job_rows FROM PUBLIC, anon;
REVOKE ALL ON SEQUENCE public.product_import_job_rows_id_seq FROM PUBLIC, anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.product_import_jobs TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.product_import_job_rows TO authenticated, service_role;
GRANT USAGE, SELECT ON SEQUENCE public.product_import_job_rows_id_seq TO authenticated, service_role;

DROP POLICY IF EXISTS "product_import_jobs_admin_all" ON public.product_import_jobs;
CREATE POLICY "product_import_jobs_admin_all"
  ON public.product_import_jobs
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "product_import_job_rows_admin_all" ON public.product_import_job_rows;
CREATE POLICY "product_import_job_rows_admin_all"
  ON public.product_import_job_rows
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- -----------------------------------------------------------------------------
-- 3. Granular Sub-Admin Permissions Table
--    Sub-admin can read ONLY their own row. Only main admin / service_role writes.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sub_admin_permissions (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  permissions JSONB NOT NULL DEFAULT '{
    "manage_products": true,
    "bulk_import_products": false,
    "bulk_delete_products": false,
    "manage_category_groups": true,
    "view_orders": true,
    "view_users": true,
    "manage_support": true,
    "manage_ai_support": true
  }'::jsonb,
  updated_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

ALTER TABLE public.sub_admin_permissions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.sub_admin_permissions FROM PUBLIC, anon;
GRANT SELECT ON TABLE public.sub_admin_permissions TO authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.sub_admin_permissions TO authenticated;
GRANT ALL ON TABLE public.sub_admin_permissions TO service_role;

DROP POLICY IF EXISTS "sub_admin_permissions_select_own_or_admin" ON public.sub_admin_permissions;
CREATE POLICY "sub_admin_permissions_select_own_or_admin"
  ON public.sub_admin_permissions
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "sub_admin_permissions_admin_write" ON public.sub_admin_permissions;
CREATE POLICY "sub_admin_permissions_admin_write"
  ON public.sub_admin_permissions
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- -----------------------------------------------------------------------------
-- 4. Protected Admin Email History Table (moved out of video_settings)
--    Row-per-email design removes concurrent JSON overwrite race & PII exposure.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_email_history (
  id TEXT PRIMARY KEY,
  recipient_user_id UUID NULL,
  recipient_name TEXT NOT NULL DEFAULT '',
  recipient_email TEXT NOT NULL,
  sender_name TEXT NOT NULL DEFAULT '',
  sender_email TEXT NOT NULL DEFAULT '',
  reply_to TEXT NULL,
  template_id TEXT NULL,
  template_name TEXT NOT NULL DEFAULT 'কাস্টম ইমেইল',
  subject TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'failed')),
  provider TEXT NULL,
  message_id TEXT NULL,
  error_message TEXT NULL,
  sent_by TEXT NOT NULL DEFAULT 'admin',
  sent_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_admin_email_history_sent_at
  ON public.admin_email_history (sent_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_email_history_recipient
  ON public.admin_email_history (lower(recipient_email), sent_at DESC);

ALTER TABLE public.admin_email_history ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.admin_email_history FROM PUBLIC, anon;
GRANT SELECT, INSERT, DELETE ON TABLE public.admin_email_history TO authenticated, service_role;

DROP POLICY IF EXISTS "admin_email_history_admin_select" ON public.admin_email_history;
CREATE POLICY "admin_email_history_admin_select"
  ON public.admin_email_history
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "admin_email_history_admin_insert" ON public.admin_email_history;
CREATE POLICY "admin_email_history_admin_insert"
  ON public.admin_email_history
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "admin_email_history_admin_delete" ON public.admin_email_history;
CREATE POLICY "admin_email_history_admin_delete"
  ON public.admin_email_history
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- Idempotent one-time backfill from legacy video_settings row (keeps legacy row intact for rollback)
DO $$
DECLARE
  v_raw TEXT;
  v_arr JSONB;
  v_item JSONB;
  v_rec_uid UUID;
  v_sent_at TIMESTAMPTZ;
BEGIN
  IF to_regclass('public.video_settings') IS NULL THEN
    RETURN;
  END IF;

  SELECT premium_group_url INTO v_raw
  FROM public.video_settings
  WHERE id = 'admin_email_history_v1'
  LIMIT 1;

  IF v_raw IS NULL OR left(btrim(v_raw), 1) <> '[' THEN
    RETURN;
  END IF;

  BEGIN
    v_arr := v_raw::jsonb;
  EXCEPTION WHEN OTHERS THEN
    RETURN;
  END;

  IF jsonb_typeof(v_arr) <> 'array' THEN
    RETURN;
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(v_arr) LOOP
    IF COALESCE(v_item->>'id', '') = '' OR COALESCE(v_item->>'recipientEmail', '') = '' THEN
      CONTINUE;
    END IF;

    v_rec_uid := NULL;
    IF COALESCE(v_item->>'recipientUserId', '') ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
      v_rec_uid := (v_item->>'recipientUserId')::uuid;
    END IF;

    BEGIN
      v_sent_at := COALESCE(NULLIF(v_item->>'sentAt', '')::timestamptz, timezone('utc', now()));
    EXCEPTION WHEN OTHERS THEN
      v_sent_at := timezone('utc', now());
    END;

    INSERT INTO public.admin_email_history (
      id,
      recipient_user_id,
      recipient_name,
      recipient_email,
      sender_name,
      sender_email,
      reply_to,
      template_id,
      template_name,
      subject,
      body,
      status,
      provider,
      message_id,
      error_message,
      sent_by,
      sent_at,
      created_at
    )
    VALUES (
      v_item->>'id',
      v_rec_uid,
      COALESCE(v_item->>'recipientName', ''),
      COALESCE(v_item->>'recipientEmail', ''),
      COALESCE(v_item->>'senderName', ''),
      COALESCE(v_item->>'senderEmail', ''),
      NULLIF(COALESCE(v_item->>'replyTo', ''), ''),
      NULLIF(COALESCE(v_item->>'templateId', ''), ''),
      COALESCE(NULLIF(v_item->>'templateName', ''), 'কাস্টম ইমেইল'),
      COALESCE(v_item->>'subject', ''),
      COALESCE(v_item->>'body', ''),
      CASE WHEN v_item->>'status' = 'failed' THEN 'failed' ELSE 'sent' END,
      NULLIF(COALESCE(v_item->>'provider', ''), ''),
      NULLIF(COALESCE(v_item->>'messageId', ''), ''),
      NULLIF(COALESCE(v_item->>'errorMessage', ''), ''),
      COALESCE(NULLIF(v_item->>'sentBy', ''), 'admin'),
      v_sent_at,
      v_sent_at
    )
    ON CONFLICT (id) DO NOTHING;
  END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- 5. Protected Append-Only Admin Activity Logs Table (moved out of localStorage)
--    Replaces client localStorage key 'bexo_admin_product_activities_v1'.
--    Append-only for authenticated users (no UPDATE/DELETE grants).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_email TEXT NULL,
  actor_role TEXT NOT NULL DEFAULT 'admin' CHECK (actor_role IN ('admin', 'sub_admin', 'service_role')),
  action_type TEXT NOT NULL,
  entity_type TEXT NOT NULL DEFAULT 'product',
  entity_id TEXT NULL,
  title TEXT NOT NULL,
  message TEXT NULL,
  action_url TEXT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_admin_activity_logs_created_at
  ON public.admin_activity_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_activity_logs_entity
  ON public.admin_activity_logs (entity_type, entity_id, created_at DESC);

ALTER TABLE public.admin_activity_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.admin_activity_logs FROM PUBLIC, anon;
GRANT SELECT, INSERT ON TABLE public.admin_activity_logs TO authenticated;
GRANT ALL ON TABLE public.admin_activity_logs TO service_role;

DROP POLICY IF EXISTS "admin_activity_logs_admin_select" ON public.admin_activity_logs;
CREATE POLICY "admin_activity_logs_admin_select"
  ON public.admin_activity_logs
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "admin_activity_logs_staff_insert" ON public.admin_activity_logs;
CREATE POLICY "admin_activity_logs_staff_insert"
  ON public.admin_activity_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (
    actor_id = auth.uid()
    AND (public.is_admin() OR public.is_active_sub_admin())
  );

COMMIT;
