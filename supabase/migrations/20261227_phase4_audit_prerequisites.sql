-- =============================================================================
-- BexoBD Phase 4 Read-Only Pre-Apply Audit SQL
-- Safe to run anytime: SELECT queries only, zero mutations.
-- Run BEFORE applying 20261227_phase4_durability_roles_logs.sql.
-- =============================================================================

-- 1. Check required Phase 1-3 helper function and tables exist
SELECT
  to_regprocedure('public.is_admin()') IS NOT NULL AS has_is_admin_fn,
  to_regprocedure('public.bulk_import_products_atomic(jsonb,text)') IS NOT NULL AS has_phase2_bulk_import_rpc,
  to_regprocedure('public.delete_products_with_tombstone(uuid[],text)') IS NOT NULL AS has_phase3_delete_rpc,
  to_regclass('public.catalog_delete_tombstones') IS NOT NULL AS has_phase3_tombstones,
  to_regclass('public.profiles') IS NOT NULL AS has_profiles_table,
  to_regclass('public.video_settings') IS NOT NULL AS has_video_settings_table,
  to_regclass('public.user_activity_log') IS NOT NULL AS has_user_activity_log_table,
  to_regclass('public.sync_logs') IS NOT NULL AS has_sync_logs_table;

-- 2. Check existing Phase 4 target tables (should be false before first apply)
SELECT
  to_regclass('public.product_import_jobs') IS NOT NULL AS has_import_jobs,
  to_regclass('public.product_import_job_rows') IS NOT NULL AS has_import_job_rows,
  to_regclass('public.sub_admin_permissions') IS NOT NULL AS has_sub_admin_permissions,
  to_regclass('public.admin_email_history') IS NOT NULL AS has_admin_email_history,
  to_regclass('public.admin_activity_logs') IS NOT NULL AS has_admin_activity_logs;

-- 3. Count existing email history entries currently stored inside video_settings
SELECT
  id,
  CASE
    WHEN premium_group_url IS NOT NULL AND left(btrim(premium_group_url), 1) = '['
      THEN jsonb_array_length(premium_group_url::jsonb)
    ELSE 0
  END AS legacy_email_history_count,
  updated_at
FROM public.video_settings
WHERE id = 'admin_email_history_v1';

-- 4. Count current sub-admin accounts that will receive default permissions
SELECT
  id,
  email,
  role,
  COALESCE(account_status, 'active') AS account_status,
  created_at
FROM public.profiles
WHERE lower(COALESCE(role, '')) IN ('sub_admin', 'subadmin', 'sub-admin')
ORDER BY created_at ASC;
