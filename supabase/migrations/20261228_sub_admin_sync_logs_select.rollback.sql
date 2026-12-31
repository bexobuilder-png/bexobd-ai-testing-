-- =============================================================================
-- Rollback for 20261228_sub_admin_sync_logs_select.sql
-- Removes sub-admin SELECT access on public.sync_logs while leaving admin
-- policies and all other tables/functions untouched.
-- =============================================================================

BEGIN;

DO $$
BEGIN
  IF to_regclass('public.sync_logs') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Sub-admins can view product sync logs" ON public.sync_logs;
  END IF;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
