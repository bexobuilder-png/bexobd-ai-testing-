-- Additive Migration: BexoBD Reseller (Owner-Only) Order Edit & Safe Cancel RPCs
-- Base triggers preserved:
--   - trg_protect_order_financial_fields (allows SECURITY DEFINER postgres owner)
--   - trg_enforce_order_security (bypassed transaction-locally via app.bypass_order_guard = 'on')
-- Safe to run multiple times (idempotent DDL).

-- 1. Strict Status Gate Helper
-- Allows modification ONLY while raw order_status is Pending/Processing
-- AND raw delivery_status is Not Processed/Pending/Processing.
-- Blocks Confirmed, Accepted, Shipped, In Transit, Delivered, Completed, Returned, Cancelled, etc.
CREATE OR REPLACE FUNCTION public.is_reseller_order_modifiable(
  p_order_status TEXT,
  p_delivery_status TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_os TEXT := lower(trim(COALESCE(p_order_status, '')));
  v_ds TEXT := lower(trim(COALESCE(p_delivery_status, '')));
BEGIN
  IF v_os = '' THEN
    v_os := 'pending';
  END IF;
  IF v_ds = '' THEN
    v_ds := 'not processed';
  END IF;

  IF v_os NOT IN ('pending', 'processing') THEN
    RETURN FALSE;
  END IF;

  IF v_ds NOT IN ('not processed', 'pending', 'processing') THEN
    RETURN FALSE;
  END IF;

  RETURN TRUE;
END;
$$;

-- 2. Owner-Only Reseller Order Edit RPC
-- Edits ONLY customer_name, customer_phone, delivery_address, total_amount (COD), and updated_at.
-- Re-checks ownership (auth.uid() = user_id) and live DB status under FOR UPDATE row lock.
CREATE OR REPLACE FUNCTION public.update_reseller_order_details_secure(
  p_order_id UUID,
  p_customer_name TEXT,
  p_customer_phone TEXT,
  p_delivery_address TEXT,
  p_cod_amount NUMERIC
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_order public.orders%ROWTYPE;
  v_clean_name TEXT := trim(COALESCE(p_customer_name, ''));
  v_raw_phone TEXT := regexp_replace(trim(COALESCE(p_customer_phone, '')), '[\s\-\(\)]', '', 'g');
  v_clean_phone TEXT;
  v_clean_address TEXT := trim(COALESCE(p_delivery_address, ''));
  v_cod NUMERIC(10,2);
  v_ps TEXT;
  v_is_full_paid BOOLEAN := FALSE;
  v_adv_paid BOOLEAN := FALSE;
  v_delivery_charge NUMERIC(10,2) := 0;
  v_wholesale NUMERIC(10,2) := 0;
  v_min_cod NUMERIC(10,2) := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'অনুগ্রহ করে আগে লগইন করুন।';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
    AND user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'অর্ডারটি খুঁজে পাওয়া যায়নি অথবা আপনার এডিট করার অনুমতি নেই।';
  END IF;

  IF NOT public.is_reseller_order_modifiable(v_order.order_status, v_order.delivery_status) THEN
    RAISE EXCEPTION 'অর্ডারটি ইতিমধ্যে পরবর্তী ধাপে (% / %) নেওয়া হয়েছে, তাই এখন আর এডিট করা যাবে না।',
      COALESCE(v_order.order_status, 'Pending'),
      COALESCE(v_order.delivery_status, 'Not Processed');
  END IF;

  IF length(v_clean_name) < 2 OR length(v_clean_name) > 120 THEN
    RAISE EXCEPTION 'অনুগ্রহ করে কাস্টমারের সঠিক নাম লিখুন।';
  END IF;

  IF v_raw_phone ~ '^\+?8801[3-9]\d{8}$' THEN
    v_clean_phone := regexp_replace(v_raw_phone, '^\+?88', '');
  ELSIF v_raw_phone ~ '^01[3-9]\d{8}$' THEN
    v_clean_phone := v_raw_phone;
  ELSE
    RAISE EXCEPTION 'অনুগ্রহ করে সঠিক ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।';
  END IF;

  IF length(v_clean_address) < 4 OR length(v_clean_address) > 500 THEN
    RAISE EXCEPTION 'অনুগ্রহ করে কাস্টমারের সম্পূর্ণ ডেলিভারি ঠিকানা লিখুন।';
  END IF;

  IF p_cod_amount IS NULL OR p_cod_amount < 0 THEN
    RAISE EXCEPTION 'COD টাকার পরিমাণ সঠিক নয়।';
  END IF;

  v_cod := ROUND(p_cod_amount, 2);
  v_ps := lower(trim(COALESCE(v_order.payment_status, 'pending')));
  v_is_full_paid := v_ps IN ('paid', 'full paid', 'fully paid');
  v_adv_paid := COALESCE(v_order.advance_delivery_charge, false) OR v_ps LIKE '%delivery charge paid%';
  v_delivery_charge := GREATEST(0, COALESCE(v_order.delivery_charge, 0));
  v_wholesale := GREATEST(0, COALESCE(v_order.wholesale_subtotal, 0));

  IF v_is_full_paid THEN
    IF v_cod <> 0 THEN
      RAISE EXCEPTION 'সম্পূর্ণ পেইড অর্ডারের COD পরিমাণ ০ টাকার বেশি হতে পারবে না।';
    END IF;
  ELSE
    IF v_wholesale > 0 THEN
      v_min_cod := v_wholesale + CASE WHEN v_adv_paid THEN 0 ELSE v_delivery_charge END;
    ELSE
      v_min_cod := CASE WHEN v_adv_paid THEN 0 ELSE v_delivery_charge END;
    END IF;

    IF v_cod < v_min_cod THEN
      RAISE EXCEPTION 'COD টাকার পরিমাণ ন্যূনতম ৳% এর কম হতে পারবে না।', ROUND(v_min_cod, 0);
    END IF;
  END IF;

  PERFORM set_config('app.bypass_order_guard', 'on', true);

  UPDATE public.orders
  SET
    customer_name = v_clean_name,
    customer_phone = v_clean_phone,
    delivery_address = v_clean_address,
    total_amount = v_cod,
    updated_at = now()
  WHERE id = v_order.id
    AND user_id = v_uid;

  RETURN jsonb_build_object(
    'success', true,
    'id', v_order.id,
    'order_number', v_order.order_number,
    'customer_name', v_clean_name,
    'customer_phone', v_clean_phone,
    'delivery_address', v_clean_address,
    'total_amount', v_cod,
    'order_status', v_order.order_status,
    'delivery_status', v_order.delivery_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.update_reseller_order_details_secure(UUID, TEXT, TEXT, TEXT, NUMERIC) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_reseller_order_details_secure(UUID, TEXT, TEXT, TEXT, NUMERIC) TO authenticated;

-- 3. Owner-Only Safe Reseller Cancel RPC
-- Enforces strict Pending/Processing status gate on BOTH order_status and delivery_status.
-- Safely handles refunds:
--   - Blocks external MFS / Verification Pending / Full Paid orders cleanly (must contact Admin/Support).
--   - Handles wallet advance delivery charge idempotently without double-refunding.
--   - Cancels unpaid orders directly.
CREATE OR REPLACE FUNCTION public.reseller_cancel_order_secure(
  p_order_id UUID,
  p_reason TEXT DEFAULT 'Customer Request',
  p_refund_type TEXT DEFAULT 'no_reason'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_order public.orders%ROWTYPE;
  v_ps TEXT;
  v_is_full_paid BOOLEAN := FALSE;
  v_is_verif_pending BOOLEAN := FALSE;
  v_marked_adv_paid BOOLEAN := FALSE;
  v_is_faulty BOOLEAN := lower(trim(COALESCE(p_refund_type, 'no_reason'))) IN ('faulty', 'damaged', 'defect');
  v_adv_debit NUMERIC(10,2) := 0;
  v_already_refunded BOOLEAN := FALSE;
  v_refund_amt NUMERIC(10,2) := 0;
  v_new_bal NUMERIC(10,2) := 0;
  v_new_payment_status TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'অনুগ্রহ করে আগে লগইন করুন।';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
    AND user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'অর্ডারটি খুঁজে পাওয়া যায়নি অথবা আপনার বাতিল করার অনুমতি নেই।';
  END IF;

  IF NOT public.is_reseller_order_modifiable(v_order.order_status, v_order.delivery_status) THEN
    RAISE EXCEPTION 'অর্ডারটি ইতিমধ্যে পরবর্তী ধাপে (% / %) নেওয়া হয়েছে, তাই এখন আর ক্যানসেল করা যাবে না।',
      COALESCE(v_order.order_status, 'Pending'),
      COALESCE(v_order.delivery_status, 'Not Processed');
  END IF;

  v_ps := lower(trim(COALESCE(v_order.payment_status, 'pending')));
  v_is_full_paid := v_ps IN ('paid', 'full paid', 'fully paid', 'product paid');
  v_is_verif_pending := v_ps = 'verification pending';
  v_marked_adv_paid := COALESCE(v_order.advance_delivery_charge, false) OR v_ps LIKE '%delivery charge paid%';

  IF v_is_verif_pending OR v_is_full_paid THEN
    RAISE EXCEPTION 'এই অর্ডারটিতে অগ্রিম/সম্পূর্ণ পেমেন্ট যুক্ত থাকায় নিরাপদে রিফান্ড ও বাতিলের জন্য অনুগ্রহ করে এডমিন বা সাপোর্টে যোগাযোগ করুন।';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('wallet_' || v_order.user_id::text));

  SELECT COALESCE(SUM(amount), 0) INTO v_adv_debit
  FROM public.wallet_transactions
  WHERE user_id = v_order.user_id
    AND trx_type = 'debit'
    AND reference_type = 'order_advance'
    AND reference_id = v_order.order_number
    AND lower(COALESCE(status, 'completed')) IN ('completed', 'approved');

  IF v_marked_adv_paid AND v_adv_debit <= 0 THEN
    RAISE EXCEPTION 'এই অর্ডারটিতে পেমেন্ট যুক্ত থাকায় স্বয়ংক্রিয় রিফান্ড সম্ভব নয়। অনুগ্রহ করে এডমিন বা সাপোর্টে যোগাযোগ করুন।';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.wallet_transactions
    WHERE user_id = v_order.user_id
      AND trx_type = 'credit'
      AND reference_type IN ('order_return_refund', 'admin_adjustment')
      AND reference_id IN (v_order.order_number, 'cancel_' || v_order.order_number)
  ) INTO v_already_refunded;

  v_new_payment_status := v_order.payment_status;

  IF v_adv_debit > 0 AND v_is_faulty AND NOT v_already_refunded THEN
    v_refund_amt := v_adv_debit;
    v_new_bal := public.compute_user_main_balance(v_order.user_id) + v_refund_amt;

    INSERT INTO public.wallet_transactions (
      id, user_id, trx_type, amount, running_balance, title, details, reference_id, reference_type, status
    ) VALUES (
      gen_random_uuid(),
      v_order.user_id,
      'credit',
      v_refund_amt,
      v_new_bal,
      'অর্ডার #' || v_order.order_number || ' বাতিল — অগ্রিম ডেলিভারি চার্জ রিফান্ড',
      'কারণ: ' || COALESCE(NULLIF(trim(p_reason), ''), 'Customer Request'),
      'cancel_' || v_order.order_number,
      'order_return_refund',
      'completed'
    );

    v_new_payment_status := 'Refunded';
  ELSIF v_adv_debit > 0 AND NOT v_is_faulty THEN
    v_new_payment_status := 'Delivery Charge Deducted';
  END IF;

  PERFORM set_config('app.bypass_order_guard', 'on', true);
  UPDATE public.orders
  SET
    order_status = 'Cancelled',
    delivery_status = 'Cancelled',
    payment_status = v_new_payment_status,
    updated_at = now()
  WHERE id = v_order.id
    AND user_id = v_uid;

  RETURN jsonb_build_object(
    'success', true,
    'id', v_order.id,
    'order_number', v_order.order_number,
    'refunded_amount', v_refund_amt,
    'payment_status', v_new_payment_status,
    'order_status', 'Cancelled',
    'delivery_status', 'Cancelled'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.reseller_cancel_order_secure(UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reseller_cancel_order_secure(UUID, TEXT, TEXT) TO authenticated;
