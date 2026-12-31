-- =====================================================================================
-- BexoBD Unified Change Notification System Migration (Additive & Idempotent)
-- DO NOT run blindly in production — review in Supabase SQL Editor before executing.
-- Safe: creates new tables only; never drops tables, alters existing tables, or deletes rows.
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- 1. Change Notification Audit & Idempotency Log
--    Stores non-sensitive summary metadata ONLY (never passwords, PINs, OTPs, or full
--    phone/payout numbers). Used for deduplication and auditability.
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_change_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  template_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  ip_address TEXT NOT NULL DEFAULT 'unknown',
  device_info TEXT NOT NULL DEFAULT 'unknown',
  summary TEXT NOT NULL DEFAULT '',
  email_sent BOOLEAN NOT NULL DEFAULT false,
  in_app_created BOOLEAN NOT NULL DEFAULT false,
  recipient_count INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_change_notifications_user_created
  ON public.user_change_notifications (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_change_notifications_event_type
  ON public.user_change_notifications (event_type, created_at DESC);

ALTER TABLE public.user_change_notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own change notifications" ON public.user_change_notifications;
CREATE POLICY "Users can view own change notifications"
  ON public.user_change_notifications
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Admins can view all change notifications" ON public.user_change_notifications;
CREATE POLICY "Admins can view all change notifications"
  ON public.user_change_notifications
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

REVOKE ALL ON public.user_change_notifications FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.user_change_notifications TO authenticated;
GRANT ALL ON public.user_change_notifications TO service_role;

-- -------------------------------------------------------------------------------------
-- 2. Lightweight Known Login Devices Table (for New-Device / New-IP Login Alerts)
--    Tracks (user_id, device_fingerprint) where fingerprint = browser/OS + IP subnet.
--    First login is recorded silently as baseline; subsequent new fingerprints alert user.
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_login_devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  device_fingerprint TEXT NOT NULL,
  device_info TEXT NOT NULL DEFAULT 'unknown',
  last_ip TEXT NOT NULL DEFAULT 'unknown',
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, device_fingerprint)
);

CREATE INDEX IF NOT EXISTS idx_user_login_devices_user_last_seen
  ON public.user_login_devices (user_id, last_seen_at DESC);

ALTER TABLE public.user_login_devices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own login devices" ON public.user_login_devices;
CREATE POLICY "Users can view own login devices"
  ON public.user_login_devices
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Admins can view all login devices" ON public.user_login_devices;
CREATE POLICY "Admins can view all login devices"
  ON public.user_login_devices
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

REVOKE ALL ON public.user_login_devices FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.user_login_devices TO authenticated;
GRANT ALL ON public.user_login_devices TO service_role;

NOTIFY pgrst, 'reload schema';
