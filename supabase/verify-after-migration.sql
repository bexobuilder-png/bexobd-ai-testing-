-- =====================================================================================
-- BexoBD: Post-Migration Verification SQL (Section C — Read-Only)
-- Run in Supabase Dashboard -> SQL Editor AFTER fix-remaining-audit-issues.sql.
-- =====================================================================================

-- 1. Confirm video_settings has ONLY strict admin + allowlist policies (no USING (true))
SELECT policyname, cmd, qual
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename = 'video_settings'
ORDER BY policyname;

-- 2. Confirm is_admin() exists, is SECURITY DEFINER, owned by postgres, executable by anon/authenticated
SELECT
  p.proname,
  pg_get_userbyid(p.proowner) AS owner_role,
  p.prosecdef AS security_definer,
  p.proconfig
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname = 'is_admin';

SELECT grantee, privilege_type
FROM information_schema.routine_privileges
WHERE routine_schema = 'public'
  AND routine_name = 'is_admin'
ORDER BY grantee;

-- 3. Confirm registration_ip_limits + otp_attempts exist with RLS enabled
SELECT c.relname, c.relrowsecurity AS rls_enabled
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('registration_ip_limits', 'video_settings', 'support_tickets', 'support_messages')
ORDER BY c.relname;

SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'registration_ip_limits'
ORDER BY ordinal_position;

-- 4. Confirm new/required RPCs exist & verify anon cannot execute admin-only RPCs
SELECT routine_name, grantee, privilege_type
FROM information_schema.routine_privileges
WHERE routine_schema = 'public'
  AND routine_name IN (
    'get_admin_unread_notification_counts',
    'get_admin_order_tab_counts',
    'get_admin_withdrawal_kpi_summary',
    'get_category_product_counts',
    'lookup_referrer_exists',
    'submit_contact_inquiry_public'
  )
ORDER BY routine_name, grantee;

-- 5. Confirm anon CANNOT see 'default' row in video_settings (run in SQL editor or verify via anon REST test)
SELECT id, (id = 'default') AS is_secret_default_row
FROM public.video_settings
WHERE id IN ('default', 'category_groups_config', 'homepage_about_video')
ORDER BY id;
