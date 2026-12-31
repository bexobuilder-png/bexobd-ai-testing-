-- =============================================================================
-- BexoBD Phase 1 Migration: Order Integrity & Price Exposure (P0)
-- Target: Supabase PostgreSQL (apply AFTER deploying compatible code, or in
--         strict order described in the Phase 1 report)
-- Matching rollback: 20261227_phase1_order_integrity_and_price_exposure.rollback.sql
-- Read-only audit:   20261227_phase1_audit_past_orders.sql
--
-- Rules honoured:
--   - NO new cron, background job, automatic sync, or database trigger.
--   - NO changes to CATALOG_AUTO_SYNC_ENABLED or product image URLs.
--   - Existing order edit/cancel & wallet advance payment RPCs preserved.
--   - Idempotent DDL (safe to re-run).
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Account status helper (strictly active, non-suspended, non-banned)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_active_account()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL THEN FALSE
    WHEN public.is_admin() THEN TRUE
    ELSE EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND lower(COALESCE(p.account_status, 'active')) = 'active'
    )
  END;
$$;

ALTER FUNCTION public.is_active_account() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_active_account() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_active_account() TO anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Server-side delivery charge calculator (matches deliveryChargeService.ts)
--    Reads video_settings ('delivery_charge_settings', then 'site_social_settings'),
--    falling back to 70 / 100 / 130.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.compute_delivery_charge_server(
  p_district TEXT,
  p_thana TEXT DEFAULT ''
)
RETURNS NUMERIC(10,2)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_dist TEXT := trim(COALESCE(p_district, ''));
  v_thana TEXT := trim(COALESCE(p_thana, ''));
  v_dist_norm TEXT := lower(v_dist);
  v_key TEXT;
  v_raw TEXT;
  v_cfg JSONB := '{}'::JSONB;
  v_site_raw TEXT;
  v_site_cfg JSONB := '{}'::JSONB;
  v_dhaka NUMERIC(10,2) := 70;
  v_sub_dhaka NUMERIC(10,2) := 100;
  v_outside NUMERIC(10,2) := 130;
  v_override_txt TEXT;
  v_zone TEXT;
  v_dhaka_thanas TEXT[] := ARRAY[
    'Mirpur','Dhanmondi','Gulshan','Banani','Baridhara','Uttara','Mohammadpur',
    'Bosila','Adabor','Shyamoli','Badda','Mohakhali','Motijheel','Paltan','Ramna',
    'Jatrabari','Rayerbagh','Khilgaon','Rampura','Malibagh','Farmgate / Tejgaon',
    'Tejgaon Industrial Area','Sher-e-Bangla Nagar','Bashundhara R/A',
    'Old Dhaka (Puran Dhaka)','Kotwali','Wari','Gandaria','Sutrapur','Bangshal',
    'Chawkbazar','Lalbagh','Hazaribagh','Kamrangirchar','New Market','Shahbagh',
    'Cantonment','Kafrul','Vasantek','Darus Salam','Shah Ali','Turag','Uttarkhan',
    'Dakshinkhan','Airport','Khilkhet','Bhatara','Hatirjheel','Demra','Kadamtali',
    'Shyampur','Mugda','Sabujbagh'
  ];
  v_sub_dhaka_pairs TEXT[] := ARRAY[
    'Dhaka::Savar','Dhaka::Ashulia','Dhaka::Dhamrai','Dhaka::Keraniganj',
    'Gazipur::Gazipur Sadar','Gazipur::Tongi','Gazipur::Konabari',
    'Gazipur::Kashimpur','Gazipur::Gacha','Gazipur::Basan','Gazipur::Pubail',
    'Narayanganj::Narayanganj Sadar','Narayanganj::Fatullah',
    'Narayanganj::Siddhirganj','Narayanganj::Bandar'
  ];
BEGIN
  IF v_dist = '' THEN
    RAISE EXCEPTION 'অনুগ্রহ করে ডেলিভারি জেলা নির্বাচন করুন।';
  END IF;

  -- Canonicalize common Bengali district labels used in checkout
  IF v_dist_norm IN ('ঢাকা', 'dhaka city', 'ঢাকা শহর', 'ঢাকা মেট্রো') THEN
    v_dist := 'Dhaka';
  ELSIF v_dist_norm IN ('গাজীপুর', 'gazipur city', 'গাজীপুর সিটি') THEN
    v_dist := 'Gazipur';
  ELSIF v_dist_norm IN ('নারায়ণগঞ্জ', 'নারায়ণগঞ্জ', 'narayanganj city', 'নারায়ণগঞ্জ সিটি') THEN
    v_dist := 'Narayanganj';
  END IF;

  -- Load delivery_charge_settings JSON safely
  SELECT premium_group_url INTO v_raw
  FROM public.video_settings
  WHERE id = 'delivery_charge_settings'
  LIMIT 1;

  IF v_raw IS NOT NULL AND trim(v_raw) <> '' THEN
    BEGIN
      v_cfg := v_raw::JSONB;
    EXCEPTION WHEN OTHERS THEN
      v_cfg := '{}'::JSONB;
    END;
  END IF;

  -- Load site_social_settings JSON safely as secondary source / fallback
  SELECT premium_group_url INTO v_site_raw
  FROM public.video_settings
  WHERE id = 'site_social_settings'
  LIMIT 1;

  IF v_site_raw IS NOT NULL AND trim(v_site_raw) <> '' THEN
    BEGIN
      v_site_cfg := v_site_raw::JSONB;
    EXCEPTION WHEN OTHERS THEN
      v_site_cfg := '{}'::JSONB;
    END;
  END IF;

  -- Base zone charges
  IF (v_cfg->>'dhaka_city_charge') ~ '^\d+(\.\d+)?$' THEN
    v_dhaka := GREATEST(0, (v_cfg->>'dhaka_city_charge')::NUMERIC(10,2));
  ELSIF (v_site_cfg->>'delivery_dhaka') ~ '^\d+(\.\d+)?$' THEN
    v_dhaka := GREATEST(0, (v_site_cfg->>'delivery_dhaka')::NUMERIC(10,2));
  END IF;

  IF (v_cfg->>'sub_dhaka_charge') ~ '^\d+(\.\d+)?$' THEN
    v_sub_dhaka := GREATEST(0, (v_cfg->>'sub_dhaka_charge')::NUMERIC(10,2));
  ELSIF (v_site_cfg->>'delivery_sub_dhaka') ~ '^\d+(\.\d+)?$' THEN
    v_sub_dhaka := GREATEST(0, (v_site_cfg->>'delivery_sub_dhaka')::NUMERIC(10,2));
  END IF;

  IF (v_cfg->>'outside_dhaka_charge') ~ '^\d+(\.\d+)?$' THEN
    v_outside := GREATEST(0, (v_cfg->>'outside_dhaka_charge')::NUMERIC(10,2));
  ELSIF (v_site_cfg->>'delivery_outside') ~ '^\d+(\.\d+)?$' THEN
    v_outside := GREATEST(0, (v_site_cfg->>'delivery_outside')::NUMERIC(10,2));
  END IF;

  IF v_thana <> '' THEN
    v_key := v_dist || '::' || v_thana;

    -- 1. Exact Thana custom override
    v_override_txt := v_cfg->'thana_overrides'->>v_key;
    IF v_override_txt IS NOT NULL AND v_override_txt ~ '^\d+(\.\d+)?$' THEN
      RETURN GREATEST(0, v_override_txt::NUMERIC(10,2));
    END IF;

    -- 2. Explicit Thana zone override
    v_zone := lower(trim(COALESCE(v_cfg->'thana_zones'->>v_key, '')));
    IF v_zone = 'dhaka_city' THEN
      RETURN v_dhaka;
    ELSIF v_zone = 'sub_dhaka' THEN
      RETURN v_sub_dhaka;
    ELSIF v_zone = 'outside_dhaka' THEN
      RETURN v_outside;
    END IF;
  END IF;

  -- 3. District-wide custom override
  v_override_txt := v_cfg->'district_overrides'->>v_dist;
  IF v_override_txt IS NOT NULL AND v_override_txt ~ '^\d+(\.\d+)?$' THEN
    RETURN GREATEST(0, v_override_txt::NUMERIC(10,2));
  END IF;

  -- 4. Default zone resolution (matching src/data/bangladeshGeoData.ts)
  IF v_thana <> '' THEN
    v_key := v_dist || '::' || v_thana;
    IF v_dist = 'Dhaka' AND v_thana = ANY(v_dhaka_thanas) THEN
      RETURN v_dhaka;
    ELSIF v_key = ANY(v_sub_dhaka_pairs) THEN
      RETURN v_sub_dhaka;
    ELSIF v_dist IN ('Gazipur', 'Narayanganj') THEN
      RETURN v_sub_dhaka;
    END IF;
    RETURN v_outside;
  END IF;

  IF v_dist = 'Dhaka' THEN
    RETURN v_dhaka;
  ELSIF v_dist IN ('Gazipur', 'Narayanganj') THEN
    RETURN v_sub_dhaka;
  END IF;

  RETURN v_outside;
END;
$$;

ALTER FUNCTION public.compute_delivery_charge_server(TEXT, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.compute_delivery_charge_server(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.compute_delivery_charge_server(TEXT, TEXT) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 3. Atomic, idempotent order creation RPC
--    - Pulls wholesale price strictly from public.products.reseller_price
--    - Computes subtotal, delivery_charge, total_amount, profit server-side
--    - Sets order_status/delivery_status/payment_status/payment_method itself
--    - Rejects inactive, missing, out-of-stock, invalid qty, or selling < wholesale
--    - Enforces idempotency via (user_id, idempotency_key)
--    - Does NOT trust client prices, totals, profit, or status fields
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_order_secure(
  p_idempotency_key TEXT,
  p_order_number TEXT,
  p_customer_name TEXT,
  p_customer_phone TEXT,
  p_customer_email TEXT,
  p_delivery_district TEXT,
  p_delivery_area TEXT,
  p_delivery_address TEXT,
  p_notes TEXT,
  p_items JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_idem_key TEXT := left(trim(COALESCE(p_idempotency_key, '')), 120);
  v_order_number TEXT := left(trim(COALESCE(p_order_number, '')), 64);
  v_customer_name TEXT := left(trim(COALESCE(p_customer_name, '')), 120);
  v_raw_phone TEXT := regexp_replace(trim(COALESCE(p_customer_phone, '')), '[\s\-\(\)]', '', 'g');
  v_customer_phone TEXT;
  v_customer_email TEXT := left(trim(COALESCE(p_customer_email, '')), 160);
  v_district TEXT := left(trim(COALESCE(p_delivery_district, '')), 80);
  v_area TEXT := left(trim(COALESCE(p_delivery_area, '')), 80);
  v_address TEXT := left(trim(COALESCE(p_delivery_address, '')), 800);
  v_notes TEXT := NULLIF(left(trim(COALESCE(p_notes, '')), 4000), '');

  v_existing public.orders%ROWTYPE;
  v_order_id UUID;
  v_delivery_charge NUMERIC(10,2) := 0;
  v_total_items INTEGER := 0;
  v_product_subtotal NUMERIC(10,2) := 0;
  v_wholesale_subtotal NUMERIC(10,2) := 0;
  v_total_profit NUMERIC(10,2) := 0;
  v_total_amount NUMERIC(10,2) := 0;

  v_item JSONB;
  v_product_id_txt TEXT;
  v_product_id UUID;
  v_qty_raw TEXT;
  v_qty INTEGER;
  v_sell_raw TEXT;
  v_selling_price NUMERIC(10,2);
  v_cat_name TEXT;
  v_subcat_name TEXT;
  v_client_name TEXT;
  v_prod public.products%ROWTYPE;
  v_wholesale NUMERIC(10,2);
  v_line_subtotal NUMERIC(10,2);
  v_line_wholesale NUMERIC(10,2);
  v_line_profit NUMERIC(10,2);
  v_final_name TEXT;
  v_final_image TEXT;
  v_computed_items JSONB := '[]'::JSONB;
  v_has_items BOOLEAN := FALSE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'অনুগ্রহ করে অর্ডার করার আগে লগইন করুন।';
  END IF;

  IF NOT public.is_active_account() THEN
    RAISE EXCEPTION 'আপনার অ্যাকাউন্টটি সক্রিয় নয়, তাই এই মুহূর্তে অর্ডার করা যাবে না।';
  END IF;

  IF v_idem_key = '' THEN
    RAISE EXCEPTION 'Idempotency key পাওয়া যায়নি। অনুগ্রহ করে পেজ রিলোড দিয়ে আবার চেষ্টা করুন।';
  END IF;

  IF v_order_number = '' THEN
    v_order_number := to_char(now() AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISS') || lpad((floor(random() * 90 + 10))::text, 2, '0');
  END IF;

  IF length(v_customer_name) < 2 THEN
    RAISE EXCEPTION 'অনুগ্রহ করে কাস্টমারের সঠিক নাম লিখুন।';
  END IF;

  IF v_raw_phone ~ '^\+?8801[3-9]\d{8}$' THEN
    v_customer_phone := regexp_replace(v_raw_phone, '^\+?88', '');
  ELSIF v_raw_phone ~ '^01[3-9]\d{8}$' THEN
    v_customer_phone := v_raw_phone;
  ELSE
    RAISE EXCEPTION 'অনুগ্রহ করে সঠিক ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।';
  END IF;

  IF v_district = '' THEN
    RAISE EXCEPTION 'অনুগ্রহ করে ডেলিভারি জেলা নির্বাচন করুন।';
  END IF;

  IF length(v_address) < 4 THEN
    RAISE EXCEPTION 'অনুগ্রহ করে সম্পূর্ণ ডেলিভারি ঠিকানা লিখুন।';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'অর্ডারে অন্তত একটি প্রোডাক্ট থাকা আবশ্যক।';
  END IF;

  IF jsonb_array_length(p_items) > 50 THEN
    RAISE EXCEPTION 'একটি অর্ডারে সর্বোচ্চ ৫০টি আইটেম যুক্ত করা যাবে।';
  END IF;

  -- Serialize duplicate retries for the same user + idempotency key
  PERFORM pg_advisory_xact_lock(hashtext('create_order_' || v_uid::text || '_' || v_idem_key));

  -- Idempotency check: return existing order cleanly on retry/double-submit
  SELECT * INTO v_existing
  FROM public.orders
  WHERE user_id = v_uid
    AND idempotency_key = v_idem_key
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'success', true,
      'duplicate', true,
      'order_id', v_existing.id,
      'order_number', v_existing.order_number,
      'total_items', v_existing.total_items,
      'product_subtotal', v_existing.product_subtotal,
      'wholesale_subtotal', v_existing.wholesale_subtotal,
      'delivery_charge', v_existing.delivery_charge,
      'total_amount', v_existing.total_amount,
      'profit', v_existing.profit,
      'order_status', v_existing.order_status,
      'delivery_status', v_existing.delivery_status,
      'payment_status', v_existing.payment_status
    );
  END IF;

  -- Validate every item strictly against authoritative products table
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_has_items := TRUE;

    v_product_id_txt := trim(COALESCE(v_item->>'product_id', ''));
    IF v_product_id_txt !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'সঠিক প্রোডাক্ট আইডি পাওয়া যায়নি। অনুগ্রহ করে প্রোডাক্ট পেজ থেকে পুনরায় অর্ডার করুন।';
    END IF;
    v_product_id := v_product_id_txt::UUID;

    v_qty_raw := trim(COALESCE(v_item->>'quantity', ''));
    IF v_qty_raw !~ '^\d+$' THEN
      RAISE EXCEPTION 'প্রোডাক্টের পরিমাণ (quantity) সঠিক পূর্ণসংখ্যা হতে হবে।';
    END IF;
    v_qty := v_qty_raw::INTEGER;
    IF v_qty < 1 OR v_qty > 1000 THEN
      RAISE EXCEPTION 'প্রোডাক্টের পরিমাণ ১ থেকে ১০০০ এর মধ্যে হতে হবে।';
    END IF;

    v_sell_raw := trim(COALESCE(v_item->>'selling_price', v_item->>'unit_price', ''));
    IF v_sell_raw !~ '^\d+(\.\d{1,2})?$' THEN
      RAISE EXCEPTION 'বিক্রয়মূল্য সঠিক নয়।';
    END IF;
    v_selling_price := ROUND(v_sell_raw::NUMERIC(10,2), 2);
    IF v_selling_price <= 0 THEN
      RAISE EXCEPTION 'বিক্রয়মূল্য ০ এর বেশি হতে হবে।';
    END IF;

    -- Fetch authoritative product record from DB
    SELECT * INTO v_prod
    FROM public.products
    WHERE id = v_product_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'নির্বাচিত প্রোডাক্টটি ডাটাবেজে পাওয়া যায়নি।';
    END IF;

    IF COALESCE(v_prod.is_active, FALSE) = FALSE THEN
      RAISE EXCEPTION 'প্রোডাক্টটি বর্তমানে নিষ্ক্রিয় (%).', v_prod.name;
    END IF;

    IF lower(trim(COALESCE(v_prod.stock_status, 'in_stock'))) = 'out_of_stock' THEN
      RAISE EXCEPTION 'প্রোডাক্টটি বর্তমানে স্টক আউট (%).', v_prod.name;
    END IF;

    IF v_prod.stock_quantity IS NOT NULL AND v_prod.stock_quantity < v_qty THEN
      RAISE EXCEPTION 'প্রোডাক্টটির পর্যাপ্ত স্টক নেই (%)।', v_prod.name;
    END IF;

    v_wholesale := ROUND(COALESCE(v_prod.reseller_price, 0), 2);
    IF v_wholesale <= 0 THEN
      RAISE EXCEPTION 'এই প্রোডাক্টটির পাইকারি মূল্য নির্ধারিত নয় (%)।', v_prod.name;
    END IF;

    IF v_selling_price < v_wholesale THEN
      RAISE EXCEPTION 'বিক্রয়মূল্য পাইকারি মূল্যের (৳%) কম হতে পারবে না (%)।', v_wholesale, v_prod.name;
    END IF;

    v_line_subtotal := ROUND(v_selling_price * v_qty, 2);
    v_line_wholesale := ROUND(v_wholesale * v_qty, 2);
    v_line_profit := GREATEST(0, ROUND(v_line_subtotal - v_line_wholesale, 2));

    v_total_items := v_total_items + v_qty;
    v_product_subtotal := v_product_subtotal + v_line_subtotal;
    v_wholesale_subtotal := v_wholesale_subtotal + v_line_wholesale;
    v_total_profit := v_total_profit + v_line_profit;

    v_client_name := left(trim(COALESCE(v_item->>'product_name', '')), 200);
    v_final_name := CASE
      WHEN v_client_name <> '' AND position(lower(v_prod.name) in lower(v_client_name)) = 1
        THEN v_client_name
      ELSE v_prod.name
    END;
    v_final_image := COALESCE(NULLIF(trim(v_prod.image_url), ''), '');
    v_cat_name := NULLIF(left(trim(COALESCE(v_item->>'category_name', '')), 200), '');
    v_subcat_name := COALESCE(NULLIF(trim(v_prod.code), ''), NULLIF(left(trim(COALESCE(v_item->>'subcategory_name', '')), 120), ''));

    v_computed_items := v_computed_items || jsonb_build_array(
      jsonb_build_object(
        'product_id', v_prod.id,
        'product_name', v_final_name,
        'product_image', v_final_image,
        'category_name', v_cat_name,
        'subcategory_name', v_subcat_name,
        'quantity', v_qty,
        'unit_price', v_selling_price,
        'subtotal', v_line_subtotal,
        'wholesale_price', v_wholesale,
        'selling_price', v_selling_price,
        'profit', v_line_profit
      )
    );
  END LOOP;

  IF NOT v_has_items THEN
    RAISE EXCEPTION 'অর্ডারে অন্তত একটি প্রোডাক্ট থাকা আবশ্যক।';
  END IF;

  -- Authoritative server-side delivery charge from delivery settings
  v_delivery_charge := public.compute_delivery_charge_server(v_district, v_area);
  v_total_amount := ROUND(v_product_subtotal + v_delivery_charge, 2);

  -- Avoid order_number collision on fresh retry with a new key
  IF EXISTS (SELECT 1 FROM public.orders WHERE order_number = v_order_number) THEN
    v_order_number := to_char(now() AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISS') || lpad((floor(random() * 9000 + 1000))::text, 4, '0');
  END IF;

  -- Bypass existing order guard trigger ONLY for this trusted server-computed insert
  PERFORM set_config('app.bypass_order_guard', 'on', true);

  INSERT INTO public.orders (
    order_number,
    idempotency_key,
    user_id,
    total_items,
    product_subtotal,
    wholesale_subtotal,
    delivery_charge,
    discount,
    total_amount,
    payment_method,
    payment_status,
    order_status,
    delivery_status,
    advance_delivery_charge,
    profit,
    reseller_profit,
    customer_name,
    customer_email,
    customer_phone,
    delivery_district,
    delivery_area,
    delivery_address,
    notes
  ) VALUES (
    v_order_number,
    v_idem_key,
    v_uid,
    v_total_items,
    v_product_subtotal,
    v_wholesale_subtotal,
    v_delivery_charge,
    0,
    v_total_amount,
    'Cash on Delivery',
    'Pending',
    'Pending',
    'Not Processed',
    FALSE,
    v_total_profit,
    v_total_profit,
    v_customer_name,
    v_customer_email,
    v_customer_phone,
    v_district,
    v_area,
    v_address,
    v_notes
  )
  RETURNING id INTO v_order_id;

  -- Deduplicate & insert strictly server-computed items
  INSERT INTO public.order_items (
    order_id,
    product_id,
    product_name,
    product_image,
    category_name,
    subcategory_name,
    quantity,
    unit_price,
    subtotal,
    wholesale_price,
    selling_price,
    profit
  )
  SELECT
    v_order_id,
    x.product_id,
    max(x.product_name),
    max(x.product_image),
    x.category_name,
    max(x.subcategory_name),
    sum(x.quantity)::INTEGER,
    x.unit_price,
    sum(x.subtotal),
    max(x.wholesale_price),
    max(x.selling_price),
    sum(x.profit)
  FROM jsonb_to_recordset(v_computed_items) AS x(
    product_id UUID,
    product_name TEXT,
    product_image TEXT,
    category_name TEXT,
    subcategory_name TEXT,
    quantity INTEGER,
    unit_price NUMERIC(10,2),
    subtotal NUMERIC(10,2),
    wholesale_price NUMERIC(10,2),
    selling_price NUMERIC(10,2),
    profit NUMERIC(10,2)
  )
  GROUP BY x.product_id, x.category_name, x.unit_price;

  RETURN jsonb_build_object(
    'success', true,
    'duplicate', false,
    'order_id', v_order_id,
    'order_number', v_order_number,
    'total_items', v_total_items,
    'product_subtotal', v_product_subtotal,
    'wholesale_subtotal', v_wholesale_subtotal,
    'delivery_charge', v_delivery_charge,
    'total_amount', v_total_amount,
    'profit', v_total_profit,
    'order_status', 'Pending',
    'delivery_status', 'Not Processed',
    'payment_status', 'Pending'
  );
END;
$$;

ALTER FUNCTION public.create_order_secure(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.create_order_secure(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_order_secure(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) TO authenticated;

-- -----------------------------------------------------------------------------
-- 4. Atomic wallet transaction RPC (fixes walletLedgerService.createTransaction race)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_wallet_transaction_atomic(
  p_user_id UUID,
  p_trx_type TEXT,
  p_amount NUMERIC,
  p_title TEXT,
  p_details TEXT DEFAULT '',
  p_reference_id TEXT DEFAULT '',
  p_reference_type TEXT DEFAULT 'admin_adjustment',
  p_status TEXT DEFAULT 'completed',
  p_idempotency_key TEXT DEFAULT NULL,
  p_created_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_caller UUID := auth.uid();
  v_is_admin BOOLEAN := public.is_admin() OR current_user IN ('postgres', 'service_role', 'supabase_admin');
  v_trx_type TEXT := lower(trim(COALESCE(p_trx_type, '')));
  v_amount NUMERIC(10,2) := ROUND(ABS(COALESCE(p_amount, 0)), 2);
  v_ref_type TEXT := lower(trim(COALESCE(p_reference_type, 'admin_adjustment')));
  v_status TEXT := lower(trim(COALESCE(p_status, 'completed')));
  v_idem_key TEXT := NULLIF(left(trim(COALESCE(p_idempotency_key, '')), 140), '');
  v_is_passive BOOLEAN := v_ref_type IN ('passive_commission', 'passive_withdrawal');
  v_existing public.wallet_transactions%ROWTYPE;
  v_cur_bal NUMERIC(10,2) := 0;
  v_new_bal NUMERIC(10,2) := 0;
  v_tx_id UUID;
  v_created TIMESTAMPTZ := COALESCE(p_created_at, now());
BEGIN
  IF v_caller IS NULL AND NOT v_is_admin THEN
    RAISE EXCEPTION 'অনুগ্রহ করে আগে লগইন করুন।';
  END IF;

  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'ইউজার আইডি পাওয়া যায়নি (User ID is required)।';
  END IF;

  IF v_trx_type NOT IN ('credit', 'debit') THEN
    RAISE EXCEPTION 'লেনদেনের ধরন সঠিক নয়।';
  END IF;

  IF v_amount <= 0 THEN
    RAISE EXCEPTION 'টাকার পরিমাণ ০ এর বেশি হতে হবে।';
  END IF;

  -- Authorization: non-admins may only insert own PENDING requests
  IF NOT v_is_admin THEN
    IF v_caller <> p_user_id OR v_status <> 'pending' THEN
      RAISE EXCEPTION 'শুধুমাত্র অ্যাডমিন সম্পন্ন ওয়ালেট লেনদেন তৈরি করতে পারবেন।';
    END IF;
    IF NOT public.is_active_account() THEN
      RAISE EXCEPTION 'আপনার অ্যাকাউন্টটি সক্রিয় নয়।';
    END IF;
  END IF;

  -- Serialize all balance mutations for this user inside the transaction
  PERFORM pg_advisory_xact_lock(hashtext('wallet_' || p_user_id::text));

  IF v_idem_key IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.wallet_transactions
    WHERE user_id = p_user_id
      AND idempotency_key = v_idem_key
    LIMIT 1;

    IF FOUND THEN
      RETURN to_jsonb(v_existing);
    END IF;
  END IF;

  -- Compute authoritative balance strictly inside the advisory lock
  IF v_is_passive THEN
    SELECT COALESCE(running_balance, 0) INTO v_cur_bal
    FROM public.wallet_transactions
    WHERE user_id = p_user_id
      AND reference_type IN ('passive_commission', 'passive_withdrawal')
    ORDER BY created_at DESC, id DESC
    LIMIT 1;
    v_cur_bal := GREATEST(0, COALESCE(v_cur_bal, 0));
  ELSE
    v_cur_bal := GREATEST(0, COALESCE(public.compute_user_main_balance(p_user_id), 0));
  END IF;

  v_new_bal := CASE
    WHEN v_trx_type = 'credit' THEN ROUND(v_cur_bal + v_amount, 2)
    ELSE GREATEST(0, ROUND(v_cur_bal - v_amount, 2))
  END;

  v_tx_id := gen_random_uuid();

  INSERT INTO public.wallet_transactions (
    id,
    idempotency_key,
    user_id,
    trx_type,
    amount,
    running_balance,
    title,
    details,
    reference_id,
    reference_type,
    status,
    created_at
  ) VALUES (
    v_tx_id,
    COALESCE(v_idem_key, v_tx_id::text),
    p_user_id,
    v_trx_type,
    v_amount,
    v_new_bal,
    left(COALESCE(p_title, ''), 300),
    left(COALESCE(p_details, ''), 1000),
    NULLIF(left(COALESCE(p_reference_id, ''), 140), ''),
    v_ref_type,
    v_status,
    v_created
  )
  RETURNING * INTO v_existing;

  RETURN to_jsonb(v_existing);
END;
$$;

ALTER FUNCTION public.create_wallet_transaction_atomic(UUID, TEXT, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.create_wallet_transaction_atomic(UUID, TEXT, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_wallet_transaction_atomic(UUID, TEXT, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 5. Block direct client inserts into orders & order_items + lock down legacy RPC
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  p RECORD;
BEGIN
  FOR p IN
    SELECT policyname, tablename
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('orders', 'order_items')
      AND cmd = 'INSERT'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', p.policyname, p.tablename);
  END LOOP;
END $$;

REVOKE INSERT ON public.orders FROM anon, authenticated;
REVOKE INSERT ON public.order_items FROM anon, authenticated;

-- Remove public & authenticated access to legacy client-priced dedupe RPC
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_proc pr
    JOIN pg_namespace ns ON ns.oid = pr.pronamespace
    WHERE ns.nspname = 'public'
      AND pr.proname = 'insert_order_items_deduped'
  ) THEN
    REVOKE ALL ON FUNCTION public.insert_order_items_deduped(uuid, jsonb) FROM PUBLIC, anon, authenticated;
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 6. Price Exposure Lockdown (cost_price: admin-only; reseller_price: active users only)
--    Revoke table-level SELECT on public.products and grant ONLY non-price safe columns.
--    Active logged-in users read reseller_price via get_reseller_prices_secure().
--    Admins read cost_price + full detail via get_admin_product_detail_secure().
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_safe_cols TEXT;
BEGIN
  -- Build exact list of every column on public.products EXCEPT cost_price and reseller_price
  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position)
  INTO v_safe_cols
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'products'
    AND column_name NOT IN ('cost_price', 'reseller_price');

  IF v_safe_cols IS NULL OR v_safe_cols = '' THEN
    RAISE EXCEPTION 'Could not resolve safe columns for public.products';
  END IF;

  REVOKE SELECT ON public.products FROM PUBLIC, anon, authenticated;
  EXECUTE format('GRANT SELECT (%s) ON public.products TO anon, authenticated', v_safe_cols);
END $$;

-- Active-account-only wholesale price lookup RPC (blocks anon, suspended, and banned accounts)
CREATE OR REPLACE FUNCTION public.get_reseller_prices_secure(
  p_product_ids UUID[]
)
RETURNS TABLE (
  id UUID,
  reseller_price NUMERIC(10,2)
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN;
  END IF;

  IF NOT public.is_active_account() THEN
    RETURN;
  END IF;

  IF p_product_ids IS NULL OR array_length(p_product_ids, 1) IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT p.id, p.reseller_price
  FROM public.products p
  WHERE p.id = ANY(p_product_ids[1:500])
    AND (COALESCE(p.is_active, FALSE) = TRUE OR public.is_admin());
END;
$$;

ALTER FUNCTION public.get_reseller_prices_secure(UUID[]) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_reseller_prices_secure(UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_reseller_prices_secure(UUID[]) TO authenticated, service_role;

-- Admin-only single product detail RPC (includes cost_price & reseller_price)
CREATE OR REPLACE FUNCTION public.get_admin_product_detail_secure(
  p_product_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_row JSONB;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;

  SELECT to_jsonb(p) INTO v_row
  FROM public.products p
  WHERE p.id = p_product_id;

  RETURN v_row;
END;
$$;

ALTER FUNCTION public.get_admin_product_detail_secure(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_admin_product_detail_secure(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_product_detail_secure(UUID) TO authenticated, service_role;

-- Ensure admins keep INSERT/UPDATE/DELETE privileges (still gated by existing RLS is_admin() policies)
GRANT INSERT, UPDATE, DELETE ON public.products TO authenticated;

COMMIT;

-- =============================================================================
-- Post-migration verification queries (read-only):
--   1. Confirm no anon/authenticated INSERT policy remains on orders/order_items:
--      SELECT tablename, policyname, cmd FROM pg_policies
--      WHERE schemaname='public' AND tablename IN ('orders','order_items') AND cmd='INSERT';
--   2. Confirm column grants exclude cost_price & reseller_price for anon/authenticated:
--      SELECT grantee, column_name, privilege_type
--      FROM information_schema.column_privileges
--      WHERE table_schema='public' AND table_name='products'
--        AND column_name IN ('cost_price','reseller_price')
--        AND grantee IN ('anon','authenticated');
--      -- Expected: 0 rows with privilege_type='SELECT'.
--   3. Confirm insert_order_items_deduped is not executable by PUBLIC/anon/authenticated:
--      SELECT has_function_privilege('authenticated', 'public.insert_order_items_deduped(uuid, jsonb)', 'EXECUTE');
--      -- Expected: false
-- =============================================================================
