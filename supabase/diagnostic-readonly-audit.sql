-- =====================================================================================
-- BexoBD: Read-Only Pre-Migration Diagnostic SQL (Section A)
-- Safe to run anytime — SELECT queries ONLY (zero schema or data changes).
-- =====================================================================================

-- 1. Policies on audited tables (video_settings, support, payout_accounts, registration_ip_limits)
SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN (
    'video_settings',
    'support_tickets',
    'support_messages',
    'payout_accounts',
    'registration_ip_limits'
  )
ORDER BY tablename, policyname;

-- 2. Table grants for anon / authenticated / PUBLIC
SELECT grantee, table_name, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND table_name IN ('video_settings', 'support_tickets', 'support_messages')
  AND grantee IN ('anon', 'authenticated', 'PUBLIC')
ORDER BY table_name, grantee, privilege_type;

-- 3. Security-definer functions & definitions
SELECT
  n.nspname AS schema_name,
  p.proname AS function_name,
  pg_get_userbyid(p.proowner) AS owner_role,
  p.prosecdef AS is_security_definer,
  p.proconfig AS config_settings,
  pg_get_function_identity_arguments(p.oid) AS args
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'is_admin',
    'get_video_settings_secure',
    'get_admin_dashboard_overview_stats',
    'get_admin_order_tab_counts',
    'get_admin_unread_notification_counts',
    'get_admin_withdrawal_kpi_summary',
    'get_category_product_counts',
    'lookup_referrer_exists',
    'submit_contact_inquiry_public',
    'verify_invoice_public',
    'has_valid_login_step_up',
    'submit_withdrawal_v2'
  )
ORDER BY p.proname;

-- 4. Function execute privileges
SELECT routine_name, grantee, privilege_type
FROM information_schema.routine_privileges
WHERE routine_schema = 'public'
  AND routine_name IN (
    'is_admin',
    'get_video_settings_secure',
    'get_admin_dashboard_overview_stats',
    'get_admin_order_tab_counts',
    'get_admin_unread_notification_counts',
    'get_admin_withdrawal_kpi_summary',
    'get_category_product_counts'
  )
ORDER BY routine_name, grantee;

-- 5. Support tables columns, constraints, counts & attachment samples
SELECT table_name, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('support_tickets', 'support_messages')
ORDER BY table_name, ordinal_position;

SELECT conname, conrelid::regclass AS table_name, contype, pg_get_constraintdef(oid) AS constraint_def
FROM pg_constraint
WHERE conrelid IN ('public.support_tickets'::regclass, 'public.support_messages'::regclass)
ORDER BY table_name, conname;

SELECT
  COUNT(*) AS total_tickets,
  COUNT(*) FILTER (WHERE status IN ('open', 'in_progress')) AS open_or_in_progress_tickets,
  COUNT(*) FILTER (WHERE status = 'open') AS open_tickets,
  COUNT(*) FILTER (WHERE ticket_number IS NULL OR subject IS NULL OR category IS NULL OR created_at IS NULL) AS null_field_tickets
FROM public.support_tickets;

SELECT
  m.id,
  m.ticket_id,
  m.sender,
  left(m.message, 200) AS message_preview
FROM public.support_messages m
WHERE m.message LIKE '__BEXO_ATTACH_V1__%'
ORDER BY m.created_at DESC
LIMIT 50;

-- 6. Expected tables, columns & extensions
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN (
    'registration_ip_limits',
    'webauthn_credentials',
    'passkey_step_up',
    'passkey_backup_codes',
    'passkey_recovery_requests',
    'product_visual_hashes',
    'app_config'
  )
ORDER BY table_name;

SELECT table_name, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (
    (table_name = 'registration_ip_limits')
    OR (table_name = 'profiles' AND column_name = 'passkey_enabled')
    OR (table_name = 'orders' AND column_name = 'verification_token')
    OR (table_name = 'products' AND column_name = 'sales_count')
  )
ORDER BY table_name, ordinal_position;

SELECT extname, extversion FROM pg_extension WHERE extname IN ('pg_trgm', 'pgcrypto');
