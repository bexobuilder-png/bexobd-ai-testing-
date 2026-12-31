-- =============================================================================
-- BexoBD Phase 1 - Read-Only Past Order Integrity Audit
-- DO NOT MODIFY DATA. Single read-only SELECT query to flag historical orders
-- whose wholesale price, totals, or profit look inconsistent vs. products/items.
-- =============================================================================

WITH item_audit AS (
  SELECT
    oi.order_id,
    COUNT(*) AS line_count,
    COALESCE(SUM(oi.quantity), 0) AS item_qty_sum,
    COALESCE(SUM(oi.subtotal), 0) AS item_subtotal_sum,
    COALESCE(SUM(COALESCE(oi.wholesale_price, 0) * oi.quantity), 0) AS item_wholesale_sum,
    COALESCE(SUM(COALESCE(oi.profit, 0)), 0) AS item_profit_sum,
    BOOL_OR(p.id IS NOT NULL AND COALESCE(oi.wholesale_price, 0) < COALESCE(p.reseller_price, 0) - 0.01) AS has_below_catalog_wholesale,
    BOOL_OR(COALESCE(oi.selling_price, oi.unit_price, 0) < COALESCE(oi.wholesale_price, 0) - 0.01) AS has_selling_below_wholesale,
    BOOL_OR(ABS(COALESCE(oi.subtotal, 0) - (COALESCE(oi.unit_price, 0) * oi.quantity)) > 1.00) AS has_bad_line_subtotal,
    BOOL_OR(ABS(COALESCE(oi.profit, 0) - ((COALESCE(oi.selling_price, oi.unit_price, 0) - COALESCE(oi.wholesale_price, 0)) * oi.quantity)) > 1.00) AS has_bad_line_profit,
    BOOL_OR(COALESCE(oi.quantity, 0) <= 0) AS has_invalid_qty
  FROM public.order_items oi
  LEFT JOIN public.products p ON p.id = oi.product_id
  GROUP BY oi.order_id
)
SELECT
  o.id,
  o.order_number,
  o.user_id,
  o.created_at,
  o.order_status,
  o.payment_status,
  o.advance_delivery_charge,
  o.total_items,
  ia.item_qty_sum,
  o.product_subtotal,
  ia.item_subtotal_sum,
  o.wholesale_subtotal,
  ia.item_wholesale_sum,
  o.delivery_charge,
  o.total_amount,
  o.profit,
  o.reseller_profit,
  ia.item_profit_sum,
  ARRAY_REMOVE(ARRAY[
    CASE WHEN ia.order_id IS NULL THEN 'missing_order_items' END,
    CASE WHEN ia.has_invalid_qty THEN 'invalid_item_qty' END,
    CASE WHEN ia.has_below_catalog_wholesale THEN 'wholesale_below_current_catalog_price' END,
    CASE WHEN ia.has_selling_below_wholesale THEN 'selling_price_below_wholesale' END,
    CASE WHEN ia.has_bad_line_subtotal THEN 'item_subtotal_mismatch' END,
    CASE WHEN ia.has_bad_line_profit THEN 'item_profit_mismatch' END,
    CASE WHEN ia.order_id IS NOT NULL AND ABS(COALESCE(o.product_subtotal, 0) - ia.item_subtotal_sum) > 1.00 THEN 'order_product_subtotal_mismatch' END,
    CASE WHEN ia.order_id IS NOT NULL AND ABS(COALESCE(o.wholesale_subtotal, 0) - ia.item_wholesale_sum) > 1.00 THEN 'order_wholesale_subtotal_mismatch' END,
    CASE WHEN ia.order_id IS NOT NULL AND ABS(COALESCE(o.profit, 0) - ia.item_profit_sum) > 1.00 THEN 'order_profit_mismatch' END,
    CASE WHEN COALESCE(o.profit, 0) <> COALESCE(o.reseller_profit, 0) THEN 'profit_vs_reseller_profit_mismatch' END,
    CASE
      WHEN lower(COALESCE(o.payment_status, '')) NOT IN ('paid', 'full paid', 'fully paid')
        AND NOT COALESCE(o.advance_delivery_charge, FALSE)
        AND lower(COALESCE(o.payment_status, '')) NOT LIKE '%delivery charge paid%'
        AND ABS(COALESCE(o.total_amount, 0) - (COALESCE(o.product_subtotal, 0) + COALESCE(o.delivery_charge, 0) - COALESCE(o.discount, 0))) > 1.00
      THEN 'order_total_amount_mismatch'
    END,
    CASE WHEN COALESCE(o.delivery_charge, 0) < 0 THEN 'negative_delivery_charge' END,
    CASE WHEN COALESCE(o.profit, 0) < 0 THEN 'negative_profit' END
  ], NULL) AS anomaly_flags
FROM public.orders o
LEFT JOIN item_audit ia ON ia.order_id = o.id
WHERE
  ia.order_id IS NULL
  OR ia.has_invalid_qty
  OR ia.has_below_catalog_wholesale
  OR ia.has_selling_below_wholesale
  OR ia.has_bad_line_subtotal
  OR ia.has_bad_line_profit
  OR ABS(COALESCE(o.product_subtotal, 0) - ia.item_subtotal_sum) > 1.00
  OR ABS(COALESCE(o.wholesale_subtotal, 0) - ia.item_wholesale_sum) > 1.00
  OR ABS(COALESCE(o.profit, 0) - ia.item_profit_sum) > 1.00
  OR COALESCE(o.profit, 0) <> COALESCE(o.reseller_profit, 0)
  OR (
    lower(COALESCE(o.payment_status, '')) NOT IN ('paid', 'full paid', 'fully paid')
    AND NOT COALESCE(o.advance_delivery_charge, FALSE)
    AND lower(COALESCE(o.payment_status, '')) NOT LIKE '%delivery charge paid%'
    AND ABS(COALESCE(o.total_amount, 0) - (COALESCE(o.product_subtotal, 0) + COALESCE(o.delivery_charge, 0) - COALESCE(o.discount, 0))) > 1.00
  )
  OR COALESCE(o.delivery_charge, 0) < 0
  OR COALESCE(o.profit, 0) < 0
ORDER BY o.created_at DESC
LIMIT 500;
