-- Phase1/3/4/5 hardening. Applied to production 2026-12-24; verification counts: orders_idem=1 wallet_idem=1 notif_dedupe=1 admin_notif_true_policies=0 old_policies_left=0 url_constraint=1.
-- Rollback: drop indexes orders_user_idempotency_uidx, wallet_tx_user_idempotency_uidx, user_notif_user_dedupe_uidx; drop constraint user_notifications_url_internal_chk; drop policy admin_notifications_insert_admin; columns may be left (nullable, harmless) or dropped.
begin;
alter table public.orders add column if not exists idempotency_key text;
alter table public.wallet_transactions add column if not exists idempotency_key text;
alter table public.user_notifications add column if not exists dedupe_key text;
create unique index if not exists orders_user_idempotency_uidx on public.orders(user_id, idempotency_key) where idempotency_key is not null;
create unique index if not exists wallet_tx_user_idempotency_uidx on public.wallet_transactions(user_id, idempotency_key) where idempotency_key is not null;
create unique index if not exists user_notif_user_dedupe_uidx on public.user_notifications(user_id, dedupe_key) where dedupe_key is not null;
do $$ declare p record; begin for p in select policyname from pg_policies where schemaname='public' and tablename='admin_notifications' and (qual='true' or with_check='true') loop execute format('drop policy if exists %I on public.admin_notifications', p.policyname); end loop; end $$;
drop policy if exists admin_notifications_insert_admin on public.admin_notifications;
create policy admin_notifications_insert_admin on public.admin_notifications for insert to authenticated with check (is_admin_or_subadmin());
do $$ declare p record; begin for p in select policyname from pg_policies where schemaname='public' and tablename='admin_notifications_old' loop execute format('drop policy if exists %I on public.admin_notifications_old', p.policyname); end loop; end $$;
revoke all on public.admin_notifications_old from anon, authenticated;
update public.user_notifications set url=null where url is not null and url !~ '^/([^/\\].*)?$';
alter table public.user_notifications drop constraint if exists user_notifications_url_internal_chk;
alter table public.user_notifications add constraint user_notifications_url_internal_chk check (url is null or url ~ '^/([^/\\].*)?$');
commit;
