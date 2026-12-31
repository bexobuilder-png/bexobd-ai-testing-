-- =============================================================================
-- Rollback for 20261227_phase4_durability_roles_logs.sql
-- Removes Phase 4 tables and helper function.
-- Does NOT touch video_settings (legacy admin_email_history_v1 remains intact),
-- products, categories, profiles, or orders.
-- =============================================================================

BEGIN;

DROP TABLE IF EXISTS public.admin_activity_logs;
DROP TABLE IF EXISTS public.admin_email_history;
DROP TABLE IF EXISTS public.sub_admin_permissions;
DROP TABLE IF EXISTS public.product_import_job_rows;
DROP TABLE IF EXISTS public.product_import_jobs;
DROP FUNCTION IF EXISTS public.is_active_sub_admin();

COMMIT;
