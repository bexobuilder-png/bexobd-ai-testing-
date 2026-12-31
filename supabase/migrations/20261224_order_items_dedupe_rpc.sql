-- Phase2: idempotent order_items insert. Free-tier safe, no sync.
create or replace function public.insert_order_items_deduped(p_order_id uuid, p_items jsonb)
returns integer language plpgsql security invoker set search_path = public as $$
declare v_count integer;
begin
  perform pg_advisory_xact_lock(hashtext(p_order_id::text));
  select count(*) into v_count from public.order_items where order_id = p_order_id;
  if v_count > 0 then return v_count; end if;
  insert into public.order_items (order_id, product_id, product_name, product_image, category_name, subcategory_name, quantity, unit_price, subtotal, wholesale_price, selling_price, profit)
  select p_order_id, product_id, max(product_name), max(product_image), category_name, subcategory_name, sum(quantity), unit_price, sum(subtotal), max(wholesale_price), max(selling_price), sum(profit)
  from jsonb_to_recordset(p_items) as x(product_id uuid, product_name text, product_image text, category_name text, subcategory_name text, quantity integer, unit_price numeric, subtotal numeric, wholesale_price numeric, selling_price numeric, profit numeric)
  group by product_id, category_name, subcategory_name, unit_price;
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke all on function public.insert_order_items_deduped(uuid, jsonb) from public;
grant execute on function public.insert_order_items_deduped(uuid, jsonb) to authenticated;
