-- =========================================================================
-- BexoBD: Server-Verified WebAuthn Passkeys & Step-Up Authorization Migration
-- IMPORTANT: Review carefully before executing in Supabase SQL Editor.
-- Safe-order, idempotent statements. Do NOT run alongside legacy biometric scripts.
-- =========================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -------------------------------------------------------------------------
-- 1. Core WebAuthn & Step-Up Tables (Strict RLS: NO direct anon/auth access)
-- -------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.webauthn_credentials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  credential_id TEXT NOT NULL UNIQUE,
  public_key TEXT NOT NULL,
  counter BIGINT NOT NULL DEFAULT 0 CHECK (counter >= 0),
  transports TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  device_type TEXT,
  backed_up BOOLEAN NOT NULL DEFAULT FALSE,
  device_name TEXT NOT NULL DEFAULT 'Passkey Device',
  aaguid TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_webauthn_credentials_user_active
  ON public.webauthn_credentials (user_id, is_active, created_at DESC);

CREATE TABLE IF NOT EXISTS public.webauthn_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('register', 'login', 'withdrawal', 'security_toggle', 'revoke')),
  challenge TEXT NOT NULL,
  withdrawal_context_hash TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT webauthn_challenges_max_ttl CHECK (expires_at <= created_at + INTERVAL '5 minutes')
);

CREATE INDEX IF NOT EXISTS idx_webauthn_challenges_lookup
  ON public.webauthn_challenges (user_id, session_id, purpose, created_at DESC);

CREATE TABLE IF NOT EXISTS public.passkey_step_up (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('login', 'withdrawal', 'security_toggle', 'backup_login')),
  authorization_id UUID UNIQUE,
  credential_id TEXT,
  withdrawal_context_hash TEXT,
  verified_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_passkey_step_up_session
  ON public.passkey_step_up (user_id, session_id, purpose, expires_at DESC);

CREATE INDEX IF NOT EXISTS idx_passkey_step_up_auth_id
  ON public.passkey_step_up (authorization_id)
  WHERE authorization_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.passkey_backup_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_passkey_backup_codes_user
  ON public.passkey_backup_codes (user_id, used_at);

CREATE TABLE IF NOT EXISTS public.passkey_recovery_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'cancelled')),
  cooling_until TIMESTAMPTZ NOT NULL,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_passkey_recovery_user
  ON public.passkey_recovery_requests (user_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.passkey_security_audit (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  session_id TEXT,
  credential_id TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_passkey_audit_user
  ON public.passkey_security_audit (user_id, created_at DESC);

-- Enable RLS and block ALL direct anon/authenticated table access (service_role / SECURITY DEFINER only)
ALTER TABLE public.webauthn_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webauthn_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.passkey_step_up ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.passkey_backup_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.passkey_recovery_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.passkey_security_audit ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.webauthn_credentials FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.webauthn_challenges FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.passkey_step_up FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.passkey_backup_codes FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.passkey_recovery_requests FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.passkey_security_audit FROM PUBLIC, anon, authenticated;

-- -------------------------------------------------------------------------
-- 2. Optional profile toggle flag (UI mirror only; active keys are truth)
-- -------------------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS passkey_enabled BOOLEAN NOT NULL DEFAULT FALSE;

-- -------------------------------------------------------------------------
-- 3. Context hash & login step-up enforcement helper functions
-- -------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.compute_withdrawal_context_hash(
  p_account_id UUID,
  p_amount NUMERIC,
  p_method TEXT
)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public, extensions
AS $$
  SELECT encode(
    digest(
      COALESCE(p_account_id::text, '')
      || '|'
      || trim(to_char(round(COALESCE(p_amount, 0)::numeric, 2), 'FM999999999990.00'))
      || '|'
      || lower(trim(COALESCE(p_method, ''))),
      'sha256'
    ),
    'hex'
  );
$$;

CREATE OR REPLACE FUNCTION public.has_valid_login_step_up()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_session_id TEXT := COALESCE(NULLIF(auth.jwt()->>'session_id', ''), '');
  v_has_active BOOLEAN := FALSE;
BEGIN
  IF v_uid IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.webauthn_credentials wc
    WHERE wc.user_id = v_uid
      AND wc.is_active = TRUE
  ) INTO v_has_active;

  IF NOT v_has_active THEN
    RETURN TRUE;
  END IF;

  IF v_session_id = '' THEN
    RETURN FALSE;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.passkey_step_up psu
    WHERE psu.user_id = v_uid
      AND psu.session_id = v_session_id
      AND psu.purpose IN ('login', 'backup_login')
      AND psu.consumed_at IS NULL
      AND psu.expires_at > now()
  );
END;
$$;

REVOKE ALL ON FUNCTION public.has_valid_login_step_up() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_valid_login_step_up() TO authenticated;

-- -------------------------------------------------------------------------
-- 4. Reconcile payout_accounts & fix missing UPDATE RLS policy
-- -------------------------------------------------------------------------

ALTER TABLE public.payout_accounts ADD COLUMN IF NOT EXISTS biometric_credential_id TEXT;
ALTER TABLE public.payout_accounts ADD COLUMN IF NOT EXISTS biometric_verified BOOLEAN DEFAULT FALSE;
ALTER TABLE public.payout_accounts ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;

-- Force clean re-enrollment: clear legacy client-side/fake biometric fields and broken flags
UPDATE public.payout_accounts
SET
  biometric_verified = FALSE,
  verified_at = NULL
WHERE biometric_verified = TRUE
  AND (biometric_credential_id IS NULL OR btrim(biometric_credential_id) = '');

UPDATE public.payout_accounts
SET
  biometric_verified = FALSE,
  biometric_credential_id = NULL,
  verified_at = NULL
WHERE biometric_verified = TRUE
   OR biometric_credential_id IS NOT NULL
   OR verified_at IS NOT NULL;

ALTER TABLE public.payout_accounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own payout accounts" ON public.payout_accounts;
CREATE POLICY "Users can view own payout accounts"
  ON public.payout_accounts FOR SELECT
  USING (
    (auth.uid() = user_id AND public.has_valid_login_step_up())
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "Users can insert own payout accounts" ON public.payout_accounts;
CREATE POLICY "Users can insert own payout accounts"
  ON public.payout_accounts FOR INSERT
  WITH CHECK (
    auth.uid() = user_id
    AND public.has_valid_login_step_up()
  );

DROP POLICY IF EXISTS "Users can update own payout accounts" ON public.payout_accounts;
CREATE POLICY "Users can update own payout accounts"
  ON public.payout_accounts FOR UPDATE
  USING (
    (auth.uid() = user_id AND public.has_valid_login_step_up())
    OR public.is_admin()
  )
  WITH CHECK (
    (auth.uid() = user_id AND public.has_valid_login_step_up())
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "Users can delete own payout accounts" ON public.payout_accounts;
CREATE POLICY "Users can delete own payout accounts"
  ON public.payout_accounts FOR DELETE
  USING (
    (auth.uid() = user_id AND public.has_valid_login_step_up())
    OR public.is_admin()
  );

-- -------------------------------------------------------------------------
-- 5. Atomic Withdrawal v2 RPC (Checks & consumes single-use authorization_id)
-- -------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.submit_withdrawal_v2(
  p_id UUID,
  p_amount NUMERIC,
  p_method TEXT,
  p_account_id UUID,
  p_account_number TEXT,
  p_account_type TEXT DEFAULT 'Personal',
  p_bank_name TEXT DEFAULT NULL,
  p_account_holder TEXT DEFAULT NULL,
  p_is_passive BOOLEAN DEFAULT FALSE,
  p_authorization_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_amt NUMERIC(10,2) := ROUND(COALESCE(p_amount, 0), 2);
  v_bal NUMERIC(10,2) := 0;
  v_new_bal NUMERIC(10,2) := 0;
  v_min NUMERIC(10,2) := 50;
  v_max NUMERIC(10,2) := 50000;
  v_settings_json JSONB;
  v_wid UUID := COALESCE(p_id, gen_random_uuid());
  v_expected_ctx TEXT;
  v_step_up_id UUID;
  v_used_cred_id TEXT;
  v_session_id TEXT := COALESCE(NULLIF(auth.jwt()->>'session_id', ''), '');
  v_payout_row RECORD;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'অনুগ্রহ করে আগে লগইন করুন।';
  END IF;

  IF NOT public.has_valid_login_step_up() THEN
    RAISE EXCEPTION 'অ্যাকাউন্টের পাসকি সেশন যাচাই সম্পন্ন হয়নি। অনুগ্রহ করে পাসকি যাচাই করুন।';
  END IF;

  IF p_authorization_id IS NULL THEN
    RAISE EXCEPTION 'উত্তোলনের পাসকি অনুমোদন আইডি পাওয়া যায়নি।';
  END IF;

  IF v_amt <= 0 THEN
    RAISE EXCEPTION 'সঠিক পরিমাণ টাকা লিখুন।';
  END IF;

  IF NOT p_is_passive THEN
    IF p_account_id IS NULL THEN
      RAISE EXCEPTION 'বৈধ উত্তোলন অ্যাকাউন্ট নির্বাচন করুন।';
    END IF;

    SELECT id, user_id, account_type, account_number
      INTO v_payout_row
    FROM public.payout_accounts
    WHERE id = p_account_id
      AND user_id = v_uid
      AND account_type <> 'FAVORITE_PRODUCT';

    IF v_payout_row.id IS NULL THEN
      RAISE EXCEPTION 'নির্বাচিত উত্তোলন অ্যাকাউন্টটি পাওয়া যায়নি।';
    END IF;

    IF lower(trim(v_payout_row.account_type)) <> lower(trim(COALESCE(p_method, '')))
       OR regexp_replace(v_payout_row.account_number, '\s+', '', 'g') <> regexp_replace(COALESCE(p_account_number, ''), '\s+', '', 'g') THEN
      RAISE EXCEPTION 'উত্তোলন অ্যাকাউন্টের তথ্য মেলেনি।';
    END IF;
  END IF;

  -- Verify & atomically consume one-time withdrawal passkey authorization bound to (account_id + amount + method)
  v_expected_ctx := public.compute_withdrawal_context_hash(p_account_id, v_amt, p_method);

  UPDATE public.passkey_step_up
  SET consumed_at = now()
  WHERE authorization_id = p_authorization_id
    AND user_id = v_uid
    AND purpose = 'withdrawal'
    AND consumed_at IS NULL
    AND expires_at > now()
    AND withdrawal_context_hash = v_expected_ctx
  RETURNING id, credential_id INTO v_step_up_id, v_used_cred_id;

  IF v_step_up_id IS NULL THEN
    RAISE EXCEPTION 'পাসকি উত্তোলন অনুমোদন অবৈধ, মেয়াদোত্তীর্ণ বা ইতোমধ্যে ব্যবহৃত হয়েছে।';
  END IF;

  IF p_is_passive THEN
    SELECT premium_group_url::jsonb INTO v_settings_json
    FROM public.video_settings
    WHERE id = 'passive_income_settings';

    IF v_settings_json IS NOT NULL THEN
      IF COALESCE((v_settings_json->>'enabled')::boolean, true) = false THEN
        RAISE EXCEPTION 'প্যাসিভ ইনকাম উত্তোলন সাময়িকভাবে বন্ধ রয়েছে।';
      END IF;
      v_min := COALESCE((v_settings_json->>'min_withdraw_amount')::numeric, 100);
      v_max := COALESCE((v_settings_json->>'max_withdraw_amount')::numeric, 50000);
    ELSE
      v_min := 100;
    END IF;
  ELSE
    SELECT (premium_group_url::jsonb)->'withdraw' INTO v_settings_json
    FROM public.video_settings
    WHERE id = 'global_payment_settings';

    IF v_settings_json IS NOT NULL THEN
      v_min := COALESCE((v_settings_json->>'min_amount')::numeric, 50);
      v_max := COALESCE((v_settings_json->>'max_amount')::numeric, 50000);
    END IF;
  END IF;

  IF v_amt < v_min THEN
    RAISE EXCEPTION 'সর্বনিম্ন ৳% টাকা উত্তোলন করা যাবে।', v_min;
  END IF;
  IF v_max > 0 AND v_amt > v_max THEN
    RAISE EXCEPTION 'সর্বোচ্চ ৳% টাকা উত্তোলন করা যাবে।', v_max;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('wallet_' || v_uid::text));

  IF p_is_passive THEN
    v_bal := public.compute_user_passive_balance(v_uid);
  ELSE
    v_bal := public.compute_user_main_balance(v_uid);
  END IF;

  IF v_bal < v_amt THEN
    RAISE EXCEPTION 'আপনার ব্যালেন্সে পর্যাপ্ত টাকা নেই (বর্তমান: ৳%)।', v_bal;
  END IF;

  v_new_bal := GREATEST(0, v_bal - v_amt);

  INSERT INTO public.withdrawals (
    id, user_id, amount, payment_method, account_number, account_type, bank_name, account_holder,
    status, is_passive, biometric_verified, biometric_verified_at
  ) VALUES (
    v_wid,
    v_uid,
    v_amt,
    CASE WHEN p_is_passive THEN p_method || ' (Passive)' ELSE p_method END,
    p_account_number,
    CASE WHEN p_is_passive THEN 'Passive Income' ELSE COALESCE(p_account_type, 'Personal') END,
    p_bank_name,
    p_account_holder,
    'Pending',
    p_is_passive,
    TRUE,
    now()
  );

  INSERT INTO public.wallet_transactions (
    id, user_id, trx_type, amount, running_balance, title, details, reference_id, reference_type, status
  ) VALUES (
    gen_random_uuid(),
    v_uid,
    'debit',
    v_amt,
    v_new_bal,
    CASE WHEN p_is_passive THEN 'প্যাসিভ উইথড্র - ' || p_method ELSE p_method || ' - টাকা উত্তোলন' END,
    'অ্যাকাউন্ট: ' || p_account_number,
    v_wid::text,
    CASE WHEN p_is_passive THEN 'passive_withdrawal' ELSE 'withdrawal' END,
    'pending'
  );

  INSERT INTO public.passkey_security_audit (
    user_id, event_type, session_id, credential_id, details
  ) VALUES (
    v_uid,
    'withdrawal_authorized_v2',
    NULLIF(v_session_id, ''),
    v_used_cred_id,
    jsonb_build_object(
      'withdrawal_id', v_wid,
      'authorization_id', p_authorization_id,
      'account_id', p_account_id,
      'amount', v_amt,
      'method', p_method
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'withdrawal_id', v_wid,
    'new_balance', v_new_bal,
    'authorization_id', p_authorization_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_withdrawal_v2(UUID, NUMERIC, TEXT, UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_withdrawal_v2(UUID, NUMERIC, TEXT, UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN, UUID) TO authenticated;

-- -------------------------------------------------------------------------
-- 6. Harden submit_withdrawal_secure against passkey bypass
-- -------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.submit_withdrawal_secure(
  p_id UUID,
  p_amount NUMERIC,
  p_method TEXT,
  p_account_number TEXT,
  p_account_type TEXT DEFAULT 'Personal',
  p_bank_name TEXT DEFAULT NULL,
  p_account_holder TEXT DEFAULT NULL,
  p_is_passive BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_amt NUMERIC(10,2) := COALESCE(p_amount, 0);
  v_bal NUMERIC(10,2) := 0;
  v_new_bal NUMERIC(10,2) := 0;
  v_min NUMERIC(10,2) := 50;
  v_max NUMERIC(10,2) := 50000;
  v_settings_json JSONB;
  v_wid UUID := COALESCE(p_id, gen_random_uuid());
  v_has_active_passkeys BOOLEAN := FALSE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'অনুগ্রহ করে আগে লগইন করুন।';
  END IF;

  IF NOT public.has_valid_login_step_up() THEN
    RAISE EXCEPTION 'পাসকি সেশন যাচাই সম্পন্ন হয়নি। অনুগ্রহ করে আগে পাসকি যাচাই করুন।';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.webauthn_credentials wc
    WHERE wc.user_id = v_uid AND wc.is_active = TRUE
  ) INTO v_has_active_passkeys;

  IF v_has_active_passkeys AND NOT p_is_passive THEN
    RAISE EXCEPTION 'আপনার অ্যাকাউন্টে পাসকি সক্রিয় রয়েছে। অনুগ্রহ করে পাসকি যাচাইয়ের মাধ্যমে উত্তোলন সম্পন্ন করুন।';
  END IF;

  IF v_amt <= 0 THEN
    RAISE EXCEPTION 'সঠিক পরিমাণ টাকা লিখুন।';
  END IF;

  IF p_is_passive THEN
    SELECT premium_group_url::jsonb INTO v_settings_json
    FROM public.video_settings
    WHERE id = 'passive_income_settings';

    IF v_settings_json IS NOT NULL THEN
      IF COALESCE((v_settings_json->>'enabled')::boolean, true) = false THEN
        RAISE EXCEPTION 'প্যাসিভ ইনকাম উত্তোলন সাময়িকভাবে বন্ধ রয়েছে।';
      END IF;
      v_min := COALESCE((v_settings_json->>'min_withdraw_amount')::numeric, 100);
      v_max := COALESCE((v_settings_json->>'max_withdraw_amount')::numeric, 50000);
    ELSE
      v_min := 100;
    END IF;
  ELSE
    SELECT (premium_group_url::jsonb)->'withdraw' INTO v_settings_json
    FROM public.video_settings
    WHERE id = 'global_payment_settings';

    IF v_settings_json IS NOT NULL THEN
      v_min := COALESCE((v_settings_json->>'min_amount')::numeric, 50);
      v_max := COALESCE((v_settings_json->>'max_amount')::numeric, 50000);
    END IF;
  END IF;

  IF v_amt < v_min THEN
    RAISE EXCEPTION 'সর্বনিম্ন ৳% টাকা উত্তোলন করা যাবে।', v_min;
  END IF;
  IF v_max > 0 AND v_amt > v_max THEN
    RAISE EXCEPTION 'সর্বোচ্চ ৳% টাকা উত্তোলন করা যাবে।', v_max;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('wallet_' || v_uid::text));

  IF p_is_passive THEN
    v_bal := public.compute_user_passive_balance(v_uid);
  ELSE
    v_bal := public.compute_user_main_balance(v_uid);
  END IF;

  IF v_bal < v_amt THEN
    RAISE EXCEPTION 'আপনার ব্যালেন্সে পর্যাপ্ত টাকা নেই (বর্তমান: ৳%)।', v_bal;
  END IF;

  v_new_bal := GREATEST(0, v_bal - v_amt);

  INSERT INTO public.withdrawals (
    id, user_id, amount, payment_method, account_number, account_type, bank_name, account_holder,
    status, is_passive, biometric_verified, biometric_verified_at
  ) VALUES (
    v_wid,
    v_uid,
    v_amt,
    CASE WHEN p_is_passive THEN p_method || ' (Passive)' ELSE p_method END,
    p_account_number,
    CASE WHEN p_is_passive THEN 'Passive Income' ELSE COALESCE(p_account_type, 'Personal') END,
    p_bank_name,
    p_account_holder,
    'Pending',
    p_is_passive,
    FALSE,
    NULL
  );

  INSERT INTO public.wallet_transactions (
    id, user_id, trx_type, amount, running_balance, title, details, reference_id, reference_type, status
  ) VALUES (
    gen_random_uuid(),
    v_uid,
    'debit',
    v_amt,
    v_new_bal,
    CASE WHEN p_is_passive THEN 'প্যাসিভ উইথড্র - ' || p_method ELSE p_method || ' - টাকা উত্তোলন' END,
    'অ্যাকাউন্ট: ' || p_account_number,
    v_wid::text,
    CASE WHEN p_is_passive THEN 'passive_withdrawal' ELSE 'withdrawal' END,
    'pending'
  );

  RETURN jsonb_build_object(
    'success', true,
    'withdrawal_id', v_wid,
    'new_balance', v_new_bal
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_withdrawal_secure(UUID, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_withdrawal_secure(UUID, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN) TO authenticated;
