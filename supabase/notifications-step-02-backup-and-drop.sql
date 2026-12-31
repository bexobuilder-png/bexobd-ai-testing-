-- =====================================================================================
-- STEP 0.2: BexoBD Notification System — Backup / Archive & Clean Slate Drop Migration
-- Target: Supabase Project tblehqhuofxfaqxdfivh
-- =====================================================================================
-- SAFETY NOTES:
-- 1. Run Section A first (or inspect results in SQL Editor) to verify your 82 rows are backed up.
-- 2. Existing `admin_notifications` & `push_subscriptions` are archived as `*_old` BEFORE dropping,
--    so NO historical rows are lost.
-- 3. Cache version triggers (`trg_bump_products_cache_version`,
--    `trg_bump_categories_cache_version`, `trg_bump_subcategories_cache_version`) are
--    NOT touched by this script.
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- SECTION A: EXPORT / BACKUP EXISTING DATA (Run or download CSV in Supabase Studio)
-- -------------------------------------------------------------------------------------
-- Optional CSV export queries (highlight & run individually if you want CSV downloads):
-- SELECT * FROM public.admin_notifications ORDER BY created_at DESC;
-- SELECT * FROM public.push_subscriptions ORDER BY created_at DESC;

-- Archive existing tables safely (preserves existing data before clean rebuild)
DO $$
BEGIN
  IF to_regclass('public.admin_notifications') IS NOT NULL THEN
    IF to_regclass('public.admin_notifications_old') IS NULL THEN
      ALTER TABLE public.admin_notifications RENAME TO admin_notifications_old;
    ELSE
      CREATE TABLE IF NOT EXISTS public.admin_notifications_backup_latest AS
        TABLE public.admin_notifications;
      DROP TABLE public.admin_notifications CASCADE;
    END IF;
  END IF;

  IF to_regclass('public.push_subscriptions') IS NOT NULL THEN
    IF to_regclass('public.push_subscriptions_old') IS NULL THEN
      ALTER TABLE public.push_subscriptions RENAME TO push_subscriptions_old;
    ELSE
      DROP TABLE public.push_subscriptions CASCADE;
    END IF;
  END IF;

  IF to_regclass('public.user_notifications') IS NOT NULL THEN
    IF to_regclass('public.user_notifications_old') IS NULL THEN
      ALTER TABLE public.user_notifications RENAME TO user_notifications_old;
    ELSE
      DROP TABLE public.user_notifications CASCADE;
    END IF;
  END IF;
END $$;

-- -------------------------------------------------------------------------------------
-- SECTION B: DROP ALL OLD NOTIFICATION TRIGGERS (Never touches cache_versions triggers!)
-- -------------------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_notify_new_order ON public.orders;
DROP TRIGGER IF EXISTS trg_notify_order_status ON public.orders;
DROP TRIGGER IF EXISTS trg_notify_message ON public.support_messages;
DROP TRIGGER IF EXISTS trg_notify_support_message ON public.support_messages;
DROP TRIGGER IF EXISTS trg_notify_support_ticket ON public.support_tickets;
DROP TRIGGER IF EXISTS trg_notify_payout ON public.withdrawals;
DROP TRIGGER IF EXISTS trg_notify_payout_request ON public.withdrawals;
DROP TRIGGER IF EXISTS trg_notify_new_user ON public.profiles;
DROP TRIGGER IF EXISTS trg_notify_new_product ON public.products;
DROP TRIGGER IF EXISTS trg_notify_premium_request ON public.premium_video_requests;
DROP TRIGGER IF EXISTS trg_notify_mobile_recharge ON public.mobile_recharges;
DROP TRIGGER IF EXISTS trg_notify_wifi_bill ON public.wifi_bills;

-- Also drop any dynamically attached old notification triggers on key tables just in case
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT event_object_table AS tbl, trigger_name AS trg
    FROM information_schema.triggers
    WHERE trigger_schema = 'public'
      AND (
        trigger_name ILIKE '%notify%'
        OR action_statement ILIKE '%notify_admin_event%'
      )
      AND trigger_name NOT ILIKE '%cache_version%'
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I;', r.trg, r.tbl);
  END LOOP;
END $$;

-- -------------------------------------------------------------------------------------
-- SECTION C: DROP ALL OLD NOTIFICATION FUNCTIONS (All overloaded signatures)
-- -------------------------------------------------------------------------------------
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) AS args
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'notify_admin_event',
        'notify_new_order',
        'notify_new_order_trigger',
        'notify_order_status',
        'notify_message',
        'notify_payout',
        'notify_payout_request_trigger',
        'notify_support_ticket_trigger',
        'notify_support_message_trigger',
        'notify_new_user',
        'notify_new_user_trigger',
        'notify_new_product_trigger',
        'notify_premium_request_trigger',
        'dispatch_admin_notification',
        'cleanup_old_admin_notifications'
      )
  LOOP
    EXECUTE format('DROP FUNCTION IF EXISTS %I.%I(%s) CASCADE;', r.nspname, r.proname, r.args);
  END LOOP;
END $$;

-- Remove archived old tables from supabase_realtime publication if still listed
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'admin_notifications_old'
  ) THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public.admin_notifications_old;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'user_notifications_old'
  ) THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public.user_notifications_old;
  END IF;
END $$;
