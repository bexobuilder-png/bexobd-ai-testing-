-- Safe, Read-Only Public Invoice Verification RPC
-- Allows QR code scans to verify Invoice Number, Order Status, and Payment Status
-- WITHOUT exposing any sensitive customer PII (phone, address, email) or payment credentials.

CREATE OR REPLACE FUNCTION public.verify_invoice_public(p_invoice_number TEXT)
RETURNS TABLE (
  invoice_number TEXT,
  order_number TEXT,
  order_status TEXT,
  delivery_status TEXT,
  payment_status TEXT,
  advance_delivery_charge BOOLEAN,
  product_subtotal NUMERIC,
  delivery_charge NUMERIC,
  total_amount NUMERIC,
  created_at TIMESTAMPTZ,
  shop_name TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean TEXT;
BEGIN
  v_clean := regexp_replace(trim(coalesce(p_invoice_number, '')), '^#', '');
  IF upper(v_clean) LIKE 'INV-%' THEN
    v_clean := substring(v_clean FROM 5);
  END IF;

  IF v_clean = '' THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    ('INV-' || o.order_number)::TEXT AS invoice_number,
    o.order_number::TEXT,
    coalesce(o.order_status, 'Pending')::TEXT,
    coalesce(o.delivery_status, 'Not Processed')::TEXT,
    coalesce(o.payment_status, 'Pending')::TEXT,
    coalesce(o.advance_delivery_charge, false)::BOOLEAN,
    coalesce(o.product_subtotal, 0)::NUMERIC,
    coalesce(o.delivery_charge, 0)::NUMERIC,
    coalesce(o.total_amount, 0)::NUMERIC,
    o.created_at,
    coalesce(nullif(trim(p.business_name), ''), nullif(trim(p.personal_name), ''), 'Verified Online Shop')::TEXT AS shop_name
  FROM public.orders o
  LEFT JOIN public.profiles p ON p.id = o.user_id
  WHERE o.order_number = v_clean
     OR upper('INV-' || o.order_number) = upper(trim(coalesce(p_invoice_number, '')))
  LIMIT 1;
END;
$$;

REVOKE ALL ON FUNCTION public.verify_invoice_public(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_invoice_public(TEXT) TO anon, authenticated;
