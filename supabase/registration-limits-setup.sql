-- =====================================================================================
-- BexoBD: IP-Based Registration & Email OTP Limit Ledger
-- =====================================================================================
-- Run in Supabase Dashboard -> SQL Editor -> New Query -> Run.
-- Safe to run multiple times (idempotent).
-- Note: Server enforces IP limits in memory even before this table is created;
-- creating this table enables persistent cross-instance tracking in Supabase.
-- =====================================================================================

CREATE TABLE IF NOT EXISTS public.registration_ip_limits (
  ip_address TEXT PRIMARY KEY,
  otp_attempts INTEGER NOT NULL DEFAULT 0,
  accounts_created INTEGER NOT NULL DEFAULT 0,
  emails_attempted TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  completed_user_ids TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  window_started_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now()),
  last_attempt_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_registration_ip_limits_last_attempt
  ON public.registration_ip_limits (last_attempt_at DESC);

ALTER TABLE public.registration_ip_limits ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can manage registration_ip_limits" ON public.registration_ip_limits;
CREATE POLICY "Admins can manage registration_ip_limits"
  ON public.registration_ip_limits FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());
