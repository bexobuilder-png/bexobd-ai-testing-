-- =============================================================================
-- Rollback for: 20261227_phase1_order_integrity_and_price_exposure.sql
-- WARNING: Restores previous direct INSERT policies and table-level SELECT on
--          public.products (including cost_price and reseller_price exposure).
--          Run ONLY if rolling back a broken Phase 1 deploy.
-- =============================================================================

BEGIN;

-- 1. Restore table-level SELECT on public.products
GRANT SELECT ON public.products TO anon, authenticated;

-- 2. Drop new Phase 1 RPCs (safe if not present)
DROP FUNCTION IF EXISTS public.get_admin_product_detail_secure(UUID);
DROP FUNCTION IF EXISTS public.get_reseller_prices_secure(UUID[]);
DROP FUNCTION IF EXISTS public.create_wallet_transaction_atomic(UUID, TEXT, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ);
DROP FUNCTION IF EXISTS public.create_order_secure(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB);
DROP FUNCTION IF EXISTS public.compute_delivery_charge_server(TEXT, TEXT);
DROP FUNCTION IF EXISTS public.is_active_account();

-- 3. Restore direct INSERT grants & previous policies on orders / order_items
GRANT INSERT ON public.orders TO authenticated;
GRANT INSERT ON public.order_items TO authenticated;

DROP POLICY IF EXISTS "Users can create own orders" ON public.orders;
CREATE POLICY "Users can create own orders"
  ON public.orders FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can create own order items" ON public.order_items;
CREATE POLICY "Users can create own order items"
  ON public.order_items FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.orders
      WHERE orders.id = order_items.order_id
        AND orders.user_id = auth.uid()
    )
  );

-- 4. Restore execute grant on legacy insert_order_items_deduped if it exists
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_proc pr
    JOIN pg_namespace ns ON ns.oid = pr.pronamespace
    WHERE ns.nspname = 'public'
      AND pr.proname = 'insert_order_items_deduped'
  ) THEN
    GRANT EXECUTE ON FUNCTION public.insert_order_items_deduped(uuid, jsonb) TO authenticated;
  END IF;
END $$;

COMMIT;
