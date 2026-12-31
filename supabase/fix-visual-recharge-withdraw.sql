-- =====================================================================================
-- BexoBD: Consolidated Idempotent Repair Migration
-- Fixes:
--   1. Visual Search (`public.product_visual_hashes`)
--   2. BexoPay Mobile Recharge & WiFi Bill (`public.mobile_recharges`, `public.wifi_bills`)
--   3. Withdrawals columns & secure RPCs (`submit_withdrawal_secure`,
--      `submit_mobile_recharge_wallet_secure`, `submit_wifi_bill_wallet_secure`,
--      `pay_order_advance_wallet_secure`)
--   4. Balance computation helpers (`compute_user_main_balance`, `compute_user_passive_balance`)
--   5. PostgREST schema cache reload (`NOTIFY pgrst, 'reload schema'`)
--
-- Instructions:
--   Supabase Dashboard -> SQL Editor -> New Query -> Paste entire file -> Run.
--   100% idempotent (safe to run multiple times without losing existing data).
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- 1. Persistent Visual Search Fingerprints (`public.product_visual_hashes`)
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_visual_hashes (
  product_id UUID PRIMARY KEY REFERENCES public.products(id) ON DELETE CASCADE,
  image_url TEXT NOT NULL,
  dhash_b64 TEXT NOT NULL,
  center_dhash_b64 TEXT NOT NULL,
  grid_rgb_b64 TEXT NOT NULL,
  center_rgb_b64 TEXT NOT NULL,
  hue_hist JSONB NOT NULL,
  search_text TEXT DEFAULT '',
  image_tokens TEXT DEFAULT '',
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_product_visual_hashes_updated
  ON public.product_visual_hashes (updated_at DESC);

ALTER TABLE public.product_visual_hashes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can read visual hashes" ON public.product_visual_hashes;
CREATE POLICY "Public can read visual hashes"
  ON public.product_visual_hashes FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Admins can manage visual hashes" ON public.product_visual_hashes;
CREATE POLICY "Admins can manage visual hashes"
  ON public.product_visual_hashes FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- -------------------------------------------------------------------------------------
-- 2. Mobile Recharges (`public.mobile_recharges`)
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.mobile_recharges (
  id TEXT PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  user_name TEXT NOT NULL,
  user_email TEXT DEFAULT '',
  recipient_number TEXT NOT NULL,
  operator TEXT NOT NULL,
  sim_type TEXT DEFAULT 'Prepaid' NOT NULL,
  amount NUMERIC(10,2) NOT NULL,
  commission NUMERIC(10,2) DEFAULT 0 NOT NULL,
  cashback NUMERIC(10,2) DEFAULT 0 NOT NULL,
  payment_source TEXT DEFAULT 'WALLET' NOT NULL,
  sender_number TEXT,
  trx_id TEXT,
  status TEXT DEFAULT 'pending' NOT NULL,
  admin_note TEXT DEFAULT '',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
  approved_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX IF NOT EXISTS idx_mobile_recharges_user
  ON public.mobile_recharges (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mobile_recharges_status
  ON public.mobile_recharges (status);

ALTER TABLE public.mobile_recharges ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can insert own recharge" ON public.mobile_recharges;
CREATE POLICY "Users can insert own recharge"
  ON public.mobile_recharges FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can view own recharges or admins view all" ON public.mobile_recharges;
CREATE POLICY "Users can view own recharges or admins view all"
  ON public.mobile_recharges FOR SELECT
  USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "Admins can update recharge requests" ON public.mobile_recharges;
CREATE POLICY "Admins can update recharge requests"
  ON public.mobile_recharges FOR UPDATE
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can delete recharge requests" ON public.mobile_recharges;
CREATE POLICY "Admins can delete recharge requests"
  ON public.mobile_recharges FOR DELETE
  USING (public.is_admin());

-- -------------------------------------------------------------------------------------
-- 3. WiFi Bills (`public.wifi_bills`)
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.wifi_bills (
  id TEXT PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  user_name TEXT NOT NULL,
  user_email TEXT DEFAULT '',
  isp_name TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  bill_month TEXT NOT NULL,
  amount NUMERIC(10,2) NOT NULL,
  payment_source TEXT DEFAULT 'WALLET' NOT NULL,
  sender_number TEXT,
  trx_id TEXT,
  notes TEXT DEFAULT '',
  status TEXT DEFAULT 'pending' NOT NULL,
  admin_note TEXT DEFAULT '',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
  approved_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX IF NOT EXISTS idx_wifi_bills_user
  ON public.wifi_bills (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wifi_bills_status
  ON public.wifi_bills (status);

ALTER TABLE public.wifi_bills ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can insert own wifi bill" ON public.wifi_bills;
CREATE POLICY "Users can insert own wifi bill"
  ON public.wifi_bills FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can view own wifi bills or admins view all" ON public.wifi_bills;
CREATE POLICY "Users can view own wifi bills or admins view all"
  ON public.wifi_bills FOR SELECT
  USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "Admins can update wifi bill requests" ON public.wifi_bills;
CREATE POLICY "Admins can update wifi bill requests"
  ON public.wifi_bills FOR UPDATE
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can delete wifi bill requests" ON public.wifi_bills;
CREATE POLICY "Admins can delete wifi bill requests"
  ON public.wifi_bills FOR DELETE
  USING (public.is_admin());

-- -------------------------------------------------------------------------------------
-- 4. Ensure Withdrawals Columns Exist
-- -------------------------------------------------------------------------------------
ALTER TABLE public.withdrawals
  ADD COLUMN IF NOT EXISTS is_passive BOOLEAN DEFAULT false;
ALTER TABLE public.withdrawals
  ADD COLUMN IF NOT EXISTS biometric_verified BOOLEAN DEFAULT false;
ALTER TABLE public.withdrawals
  ADD COLUMN IF NOT EXISTS biometric_verified_at TIMESTAMP WITH TIME ZONE;

-- -------------------------------------------------------------------------------------
-- 5. Balance Computation Helpers
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.compute_user_main_balance(p_user_id UUID)
RETURNS NUMERIC
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_bal NUMERIC := 0;
  v_row RECORD;
  v_status TEXT;
  v_is_completed BOOLEAN;
  v_is_pending BOOLEAN;
  v_has_refund BOOLEAN;
BEGIN
  FOR v_row IN
    SELECT id, trx_type, amount, reference_id, reference_type, status, created_at
    FROM public.wallet_transactions
    WHERE user_id = p_user_id
      AND COALESCE(reference_type, '') NOT IN ('passive_commission', 'passive_withdrawal')
    ORDER BY created_at ASC, id ASC
  LOOP
    v_status := lower(COALESCE(v_row.status, 'completed'));
    v_is_completed := v_status IN ('completed', 'approved');
    v_is_pending := v_status IN ('pending', 'processing');

    IF v_row.trx_type = 'credit' THEN
      IF v_is_completed THEN
        v_bal := v_bal + COALESCE(v_row.amount, 0);
      END IF;
    ELSE
      IF v_is_completed OR v_is_pending THEN
        v_bal := GREATEST(0, v_bal - COALESCE(v_row.amount, 0));
      ELSIF v_status = 'rejected' AND COALESCE(v_row.amount, 0) > 0 THEN
        v_has_refund := FALSE;
        IF COALESCE(v_row.reference_id, '') <> '' THEN
          SELECT EXISTS (
            SELECT 1 FROM public.wallet_transactions r
            WHERE r.user_id = p_user_id
              AND r.trx_type = 'credit'
              AND lower(COALESCE(r.status, 'completed')) IN ('completed', 'approved')
              AND r.reference_id IN (v_row.reference_id, 'refund_' || v_row.reference_id)
          ) INTO v_has_refund;
        END IF;
        IF v_has_refund THEN
          v_bal := GREATEST(0, v_bal - COALESCE(v_row.amount, 0));
        END IF;
      END IF;
    END IF;
  END LOOP;

  RETURN GREATEST(0, COALESCE(v_bal, 0));
END;
$$;

CREATE OR REPLACE FUNCTION public.compute_user_passive_balance(p_user_id UUID)
RETURNS NUMERIC
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_bal NUMERIC := 0;
  v_row RECORD;
  v_status TEXT;
BEGIN
  FOR v_row IN
    SELECT trx_type, amount, status
    FROM public.wallet_transactions
    WHERE user_id = p_user_id
      AND reference_type IN ('passive_commission', 'passive_withdrawal')
    ORDER BY created_at ASC, id ASC
  LOOP
    v_status := lower(COALESCE(v_row.status, 'completed'));
    IF v_row.trx_type = 'credit' THEN
      IF v_status IN ('completed', 'approved') THEN
        v_bal := v_bal + COALESCE(v_row.amount, 0);
      END IF;
    ELSE
      IF v_status IN ('completed', 'approved', 'pending', 'processing') THEN
        v_bal := GREATEST(0, v_bal - COALESCE(v_row.amount, 0));
      END IF;
    END IF;
  END LOOP;

  RETURN GREATEST(0, COALESCE(v_bal, 0));
END;
$$;

-- -------------------------------------------------------------------------------------
-- 6. Atomic Advance Delivery / Order Wallet Payment RPC
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.pay_order_advance_wallet_secure(
  p_order_number TEXT,
  p_amount NUMERIC,
  p_payment_type TEXT DEFAULT 'delivery_charge'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_order public.orders%ROWTYPE;
  v_charge NUMERIC(10,2);
  v_bal NUMERIC(10,2);
  v_new_bal NUMERIC(10,2);
  v_new_payment_status TEXT;
  v_new_method TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'অনুগ্রহ করে আগে লগইন করুন।';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('wallet_' || v_uid::text));

  SELECT * INTO v_order
  FROM public.orders
  WHERE order_number = p_order_number
    AND user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'অর্ডারটি খুঁজে পাওয়া যায়নি অথবা আপনার অনুমতি নেই।';
  END IF;

  IF p_payment_type = 'full_order' THEN
    v_charge := GREATEST(0, COALESCE(v_order.total_amount, p_amount, 0));
    v_new_payment_status := 'Paid';
    v_new_method := 'Wallet Balance (Full Order Paid)';
  ELSE
    v_charge := GREATEST(0, COALESCE(v_order.delivery_charge, p_amount, 0));
    v_new_payment_status := 'Delivery Charge Paid';
    v_new_method := 'Cash on Delivery (Advance Delivery Paid via Wallet)';
  END IF;

  IF v_charge <= 0 THEN
    RAISE EXCEPTION 'পেমেন্ট পরিমাণ সঠিক নয়।';
  END IF;

  IF lower(COALESCE(v_order.payment_status, '')) IN ('paid', 'delivery charge paid') AND v_order.advance_delivery_charge = true THEN
    v_bal := public.compute_user_main_balance(v_uid);
    RETURN jsonb_build_object(
      'success', true,
      'already_paid', true,
      'new_balance', v_bal,
      'payment_status', v_order.payment_status,
      'order_status', v_order.order_status
    );
  END IF;

  v_bal := public.compute_user_main_balance(v_uid);
  IF v_bal < v_charge THEN
    RAISE EXCEPTION 'আপনার ওয়ালেটে পর্যাপ্ত ব্যালেন্স নেই (বর্তমান: ৳%, প্রয়োজন: ৳%)।', v_bal, v_charge;
  END IF;

  v_new_bal := GREATEST(0, v_bal - v_charge);

  INSERT INTO public.wallet_transactions (
    id, user_id, trx_type, amount, running_balance, title, details, reference_id, reference_type, status
  ) VALUES (
    gen_random_uuid(),
    v_uid,
    'debit',
    v_charge,
    v_new_bal,
    CASE WHEN p_payment_type = 'full_order'
      THEN 'অর্ডার ফুল পেমেন্ট (#' || v_order.order_number || ')'
      ELSE COALESCE(v_order.customer_name, 'গ্রাহক') || ' - অর্ডারের অগ্রিম ডেলিভারি চার্জ কর্তন (' || v_charge || ' টাকা)'
    END,
    'অর্ডার #' || v_order.order_number || ' ওয়ালেট থেকে পরিশোধিত',
    v_order.order_number,
    'order_advance',
    'completed'
  );

  PERFORM set_config('app.bypass_order_guard', 'on', true);
  UPDATE public.orders
  SET
    advance_delivery_charge = true,
    payment_status = v_new_payment_status,
    payment_method = v_new_method,
    total_amount = CASE WHEN p_payment_type = 'full_order' THEN 0 ELSE COALESCE(product_subtotal, 0) END,
    updated_at = now()
  WHERE id = v_order.id;

  RETURN jsonb_build_object(
    'success', true,
    'new_balance', v_new_bal,
    'payment_status', v_new_payment_status,
    'order_status', v_order.order_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.pay_order_advance_wallet_secure(TEXT, NUMERIC, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pay_order_advance_wallet_secure(TEXT, NUMERIC, TEXT) TO authenticated;

-- -------------------------------------------------------------------------------------
-- 7. Atomic Withdrawal Submission RPC (`submit_withdrawal_secure`)
-- -------------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.submit_withdrawal_secure(UUID, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN, BOOLEAN);
DROP FUNCTION IF EXISTS public.submit_withdrawal_secure(UUID, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN);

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
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'অনুগ্রহ করে আগে লগইন করুন।';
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

-- -------------------------------------------------------------------------------------
-- 8. Atomic Wallet Mobile Recharge RPC (`submit_mobile_recharge_wallet_secure`)
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_mobile_recharge_wallet_secure(
  p_id TEXT,
  p_recipient_number TEXT,
  p_operator TEXT,
  p_sim_type TEXT,
  p_amount NUMERIC,
  p_commission NUMERIC,
  p_user_name TEXT,
  p_user_email TEXT,
  p_trx_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_amt NUMERIC(10,2) := COALESCE(p_amount, 0);
  v_comm NUMERIC(10,2) := GREATEST(0, LEAST(COALESCE(p_commission, 0), ROUND(GREATEST(0, COALESCE(p_amount, 0)) * 0.10, 2)));
  v_bal NUMERIC(10,2);
  v_new_bal NUMERIC(10,2);
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'অনুগ্রহ করে আগে লগইন করুন।';
  END IF;
  IF v_amt < 10 THEN
    RAISE EXCEPTION 'সর্বনিম্ন রিচার্জ পরিমাণ ১০ টাকা।';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('wallet_' || v_uid::text));

  v_bal := public.compute_user_main_balance(v_uid);
  IF v_bal < v_amt THEN
    RAISE EXCEPTION 'অপর্যাপ্ত ব্যালেন্স! বর্তমান ব্যালেন্স: ৳%, প্রয়োজন: ৳%।', v_bal, v_amt;
  END IF;

  v_new_bal := GREATEST(0, v_bal - v_amt);

  INSERT INTO public.wallet_transactions (
    id, user_id, trx_type, amount, running_balance, title, details, reference_id, reference_type, status
  ) VALUES (
    gen_random_uuid(),
    v_uid,
    'debit',
    v_amt,
    v_new_bal,
    'মোবাইল রিচার্জ: ' || p_recipient_number || ' (' || p_operator || ')',
    p_operator || ' ' || p_sim_type || ' রিচার্জ রিকোয়েস্ট - ট্রানজেকশন আইডি: ' || p_id || ' | স্ট্যাটাস: পেন্ডিং',
    p_id,
    'admin_adjustment',
    'pending'
  );

  INSERT INTO public.mobile_recharges (
    id, user_id, user_name, user_email, recipient_number, operator, sim_type, amount, commission, cashback,
    payment_source, sender_number, trx_id, status
  ) VALUES (
    p_id, v_uid, COALESCE(p_user_name, 'Reseller'), COALESCE(p_user_email, ''), p_recipient_number,
    p_operator, p_sim_type, v_amt, v_comm, 0,
    'WALLET', p_recipient_number, p_trx_id, 'pending'
  );

  INSERT INTO public.premium_video_requests (
    id, user_id, user_name, user_email, user_phone, payment_method, payment_number, sender_number, trx_id, amount, status
  ) VALUES (
    p_id, v_uid::text, COALESCE(p_user_name, 'Reseller'), COALESCE(p_user_email, ''), p_recipient_number,
    'RECHARGE|' || p_operator || '|' || p_sim_type || '|' || v_comm::text || '|0',
    'WALLET', p_recipient_number, p_trx_id, v_amt, 'pending'
  );

  RETURN jsonb_build_object('success', true, 'request_id', p_id, 'new_balance', v_new_bal);
END;
$$;

REVOKE ALL ON FUNCTION public.submit_mobile_recharge_wallet_secure(TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_mobile_recharge_wallet_secure(TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) TO authenticated;

-- -------------------------------------------------------------------------------------
-- 9. Atomic Wallet WiFi Bill RPC (`submit_wifi_bill_wallet_secure`)
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_wifi_bill_wallet_secure(
  p_id TEXT,
  p_isp_name TEXT,
  p_customer_id TEXT,
  p_customer_phone TEXT,
  p_bill_month TEXT,
  p_amount NUMERIC,
  p_notes TEXT,
  p_user_name TEXT,
  p_user_email TEXT,
  p_trx_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_amt NUMERIC(10,2) := COALESCE(p_amount, 0);
  v_bal NUMERIC(10,2);
  v_new_bal NUMERIC(10,2);
  v_clean_notes TEXT := replace(COALESCE(p_notes, ''), '|', '-');
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'অনুগ্রহ করে আগে লগইন করুন।';
  END IF;
  IF v_amt < 10 THEN
    RAISE EXCEPTION 'সঠিক বিল অ্যামাউন্ট লিখুন।';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('wallet_' || v_uid::text));

  v_bal := public.compute_user_main_balance(v_uid);
  IF v_bal < v_amt THEN
    RAISE EXCEPTION 'অপর্যাপ্ত ব্যালেন্স! বর্তমান ব্যালেন্স: ৳%, প্রয়োজন: ৳%।', v_bal, v_amt;
  END IF;

  v_new_bal := GREATEST(0, v_bal - v_amt);

  INSERT INTO public.wallet_transactions (
    id, user_id, trx_type, amount, running_balance, title, details, reference_id, reference_type, status
  ) VALUES (
    gen_random_uuid(),
    v_uid,
    'debit',
    v_amt,
    v_new_bal,
    'ওয়াইফাই বিল: ' || p_isp_name || ' (আইডি: ' || p_customer_id || ')',
    p_isp_name || ' ইন্টারনেট বিল - মাস: ' || p_bill_month || ' - ট্রানজেকশন আইডি: ' || p_id || ' | স্ট্যাটাস: পেন্ডিং',
    p_id,
    'admin_adjustment',
    'pending'
  );

  INSERT INTO public.wifi_bills (
    id, user_id, user_name, user_email, isp_name, customer_id, customer_phone, bill_month, amount,
    payment_source, sender_number, trx_id, notes, status
  ) VALUES (
    p_id, v_uid, COALESCE(p_user_name, 'Reseller'), COALESCE(p_user_email, ''), p_isp_name,
    p_customer_id, p_customer_phone, p_bill_month, v_amt,
    'WALLET', p_customer_phone, p_trx_id, COALESCE(p_notes, ''), 'pending'
  );

  INSERT INTO public.premium_video_requests (
    id, user_id, user_name, user_email, user_phone, payment_method, payment_number, sender_number, trx_id, amount, status
  ) VALUES (
    p_id, v_uid::text, COALESCE(p_user_name, 'Reseller'), COALESCE(p_user_email, ''), p_customer_phone,
    'WIFI_BILL|' || p_isp_name || '|' || p_customer_id || '|' || p_bill_month || '|' || v_clean_notes,
    'WALLET', p_customer_phone, p_trx_id, v_amt, 'pending'
  );

  RETURN jsonb_build_object('success', true, 'request_id', p_id, 'new_balance', v_new_bal);
END;
$$;

REVOKE ALL ON FUNCTION public.submit_wifi_bill_wallet_secure(TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_wifi_bill_wallet_secure(TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- -------------------------------------------------------------------------------------
-- 10. Reload PostgREST Schema Cache
-- -------------------------------------------------------------------------------------
NOTIFY pgrst, 'reload schema';
