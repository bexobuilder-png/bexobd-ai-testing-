-- =====================================================================================
-- BexoBD: Email-Change Sync Trigger, One-Time Backfill & Profile Email Guard
-- =====================================================================================
-- DO NOT run automatically from app code. Review first and execute manually in
-- Supabase Dashboard -> SQL Editor when ready.
--
-- What this idempotent migration does:
--   1. Creates public.sync_profile_email_from_auth() (SECURITY DEFINER) to mirror
--      confirmed auth.users.email changes into public.profiles.email (lowercased/trimmed).
--   2. Attaches AFTER UPDATE OF email trigger on auth.users.
--   3. Creates public.guard_profile_email_update() + BEFORE INSERT OR UPDATE trigger
--      on public.profiles so clients cannot spoof or directly modify profiles.email.
--      (Coexists cleanly with existing trg_enforce_profile_security trigger.)
--   4. Performs a one-time idempotent backfill syncing stale public.profiles.email
--      values from auth.users.email.
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- 1. SECURITY DEFINER FUNCTION: Mirror confirmed auth.users.email -> public.profiles.email
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_profile_email_from_auth()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_prev_bypass TEXT;
  v_normalized_email TEXT;
BEGIN
  IF NEW.email IS NULL OR btrim(NEW.email) = '' THEN
    RETURN NEW;
  END IF;

  v_normalized_email := lower(btrim(NEW.email));

  -- Preserve and restore transaction-local bypass flag used by profile security triggers
  v_prev_bypass := current_setting('app.bypass_profile_guard', true);
  PERFORM set_config('app.bypass_profile_guard', 'on', true);

  UPDATE public.profiles
  SET email = v_normalized_email,
      updated_at = timezone('utc'::text, now())
  WHERE id = NEW.id
    AND lower(btrim(COALESCE(email, ''))) IS DISTINCT FROM v_normalized_email;

  PERFORM set_config('app.bypass_profile_guard', COALESCE(v_prev_bypass, ''), true);

  RETURN NEW;
EXCEPTION
  WHEN OTHERS THEN
    PERFORM set_config('app.bypass_profile_guard', COALESCE(v_prev_bypass, ''), true);
    RAISE;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_profile_email_from_auth() FROM PUBLIC, anon, authenticated;

-- -------------------------------------------------------------------------------------
-- 2. TRIGGER ON auth.users: Fire strictly when email actually changes
-- -------------------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_sync_profile_email_from_auth ON auth.users;
CREATE TRIGGER trg_sync_profile_email_from_auth
  AFTER UPDATE OF email ON auth.users
  FOR EACH ROW
  WHEN (OLD.email IS DISTINCT FROM NEW.email)
  EXECUTE FUNCTION public.sync_profile_email_from_auth();

-- -------------------------------------------------------------------------------------
-- 3. PROFILE GUARD: Block direct client edits to public.profiles.email
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_profile_email_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_auth_email TEXT;
  v_new_email TEXT;
  v_old_email TEXT;
BEGIN
  -- Allow trusted server-side sync trigger, service_role, or direct admin SQL sessions
  -- (Do not use current_role inside SECURITY DEFINER, as it evaluates to the function owner.)
  IF current_setting('app.bypass_profile_guard', true) = 'on'
     OR COALESCE(auth.role(), '') = 'service_role'
     OR (auth.uid() IS NULL AND session_user IN ('postgres', 'supabase_auth_admin')) THEN
    RETURN NEW;
  END IF;

  v_new_email := lower(btrim(COALESCE(NEW.email, '')));

  IF TG_OP = 'INSERT' THEN
    SELECT lower(btrim(COALESCE(u.email, '')))
      INTO v_auth_email
    FROM auth.users u
    WHERE u.id = NEW.id;

    IF COALESCE(v_auth_email, '') <> '' THEN
      NEW.email := v_auth_email;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    v_old_email := lower(btrim(COALESCE(OLD.email, '')));
    IF v_new_email IS DISTINCT FROM v_old_email THEN
      -- Check whether the value already matches the authoritative auth.users.email
      -- (prevents breaking onboarding upserts if a profile row was previously stale)
      SELECT lower(btrim(COALESCE(u.email, '')))
        INTO v_auth_email
      FROM auth.users u
      WHERE u.id = NEW.id;

      IF COALESCE(v_auth_email, '') <> '' AND v_new_email = v_auth_email THEN
        NEW.email := v_auth_email;
        RETURN NEW;
      END IF;

      RAISE EXCEPTION 'Direct changes to profiles.email are not allowed. Use the email change confirmation flow.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_profile_email_update() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_profile_email_update ON public.profiles;
CREATE TRIGGER trg_guard_profile_email_update
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_profile_email_update();

-- -------------------------------------------------------------------------------------
-- 4. ONE-TIME IDEMPOTENT BACKFILL: Sync stale public.profiles.email from auth.users
-- -------------------------------------------------------------------------------------
DO $$
DECLARE
  v_prev_bypass TEXT;
  v_updated_count INTEGER := 0;
BEGIN
  v_prev_bypass := current_setting('app.bypass_profile_guard', true);
  PERFORM set_config('app.bypass_profile_guard', 'on', true);

  UPDATE public.profiles p
  SET email = lower(btrim(u.email)),
      updated_at = timezone('utc'::text, now())
  FROM auth.users u
  WHERE u.id = p.id
    AND u.email IS NOT NULL
    AND btrim(u.email) <> ''
    AND lower(btrim(COALESCE(p.email, ''))) IS DISTINCT FROM lower(btrim(u.email));

  GET DIAGNOSTICS v_updated_count = ROW_COUNT;

  PERFORM set_config('app.bypass_profile_guard', COALESCE(v_prev_bypass, ''), true);

  RAISE NOTICE 'Backfilled % profile email row(s) from auth.users.', v_updated_count;
EXCEPTION
  WHEN OTHERS THEN
    PERFORM set_config('app.bypass_profile_guard', COALESCE(v_prev_bypass, ''), true);
    RAISE;
END;
$$;
