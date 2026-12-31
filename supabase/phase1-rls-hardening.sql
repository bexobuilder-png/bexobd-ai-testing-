-- BexoBD Phase 1 RLS hardening (applied to production 2026-12-24, base main 313e17c)
-- Pre-change export: pg_policies for wallet_transactions, orders, order_items, products, profiles (CSV exported from Supabase SQL Editor before applying).
-- Rollback test first: same statements inside BEGIN..ROLLBACK with simulated authenticated/anon roles passed (completed wallet credit blocked, pending allowed, non-admin order_status change blocked, anon inactive products = 0).
-- Free plan: targeted SQL only; no Logs, no full sync/export of table data.
begin;
alter table public.wallet_transactions enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.products enable row level security;
-- Products: remove duplicate USING(true) select that exposed inactive products; keep active-only public select, add admin select.
drop policy if exists "Products viewable by authorized users or admins" on public.products;
drop policy if exists "Admins can view all products" on public.products;
create policy "Admins can view all products" on public.products for select to authenticated using (public.is_admin());
-- Wallet: users may only create own PENDING recharge/withdrawal requests; completed credits/debits only via admin policy or SECURITY DEFINER RPCs.
drop policy if exists "Users can insert own transactions" on public.wallet_transactions;
drop policy if exists "Users can insert own pending transactions" on public.wallet_transactions;
create policy "Users can insert own pending transactions" on public.wallet_transactions for insert to authenticated with check (auth.uid() = user_id and status = 'pending' and amount > 0 and trx_type in ('credit','debit'));
-- Orders: non-admin direct updates may change notes only, not status/totals/profit/payment fields. Admin, service_role and SECURITY DEFINER RPC contexts bypass.
create or replace function public.protect_order_financial_fields() returns trigger language plpgsql set search_path = public as $fn$ begin if current_user in ('postgres','service_role','supabase_admin') or auth.uid() is null or public.is_admin() then return new; end if; if (to_jsonb(old) - 'notes' - 'order_notes' - 'customer_note' - 'customer_notes' - 'manager_notes' - 'updated_at') is distinct from (to_jsonb(new) - 'notes' - 'order_notes' - 'customer_note' - 'customer_notes' - 'manager_notes' - 'updated_at') then raise exception 'Only order notes can be changed by non-admin users'; end if; return new; end; $fn$;
drop trigger if exists trg_protect_order_financial_fields on public.orders;
create trigger trg_protect_order_financial_fields before update on public.orders for each row execute function public.protect_order_financial_fields();
revoke insert, update, delete on public.wallet_transactions, public.orders, public.order_items, public.products from anon;
commit;
-- Verification (expected phase1_applied, 0, 1, 1):
-- select 'phase1_applied', (select count(*) from pg_policies where schemaname='public' and tablename='products' and qual='true'), (select count(*) from pg_policies where schemaname='public' and tablename='wallet_transactions' and policyname='Users can insert own pending transactions'), (select count(*) from pg_trigger where tgname='trg_protect_order_financial_fields' and not tgisinternal);
-- ROLLBACK (run only if reverting):
-- begin;
-- drop trigger if exists trg_protect_order_financial_fields on public.orders;
-- drop function if exists public.protect_order_financial_fields();
-- drop policy if exists "Users can insert own pending transactions" on public.wallet_transactions;
-- create policy "Users can insert own transactions" on public.wallet_transactions for insert with check (auth.uid() = user_id);
-- drop policy if exists "Admins can view all products" on public.products;
-- create policy "Products viewable by authorized users or admins" on public.products for select using (true);
-- grant insert, update, delete on public.wallet_transactions, public.orders, public.order_items, public.products to anon;
-- commit;
