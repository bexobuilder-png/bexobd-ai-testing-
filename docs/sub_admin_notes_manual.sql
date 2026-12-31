-- BexoBD Sub Admin Custom Workspace Notes (Manual Supabase SQL)
-- NOTE: Run this manually in your Supabase SQL Editor ONLY when you want
-- cloud-synced notes across devices. Nothing is executed automatically.

create table if not exists public.sub_admin_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  text text not null check (char_length(text) > 0 and char_length(text) <= 1000),
  done boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_sub_admin_notes_user_created
  on public.sub_admin_notes (user_id, created_at desc);

alter table public.sub_admin_notes enable row level security;

-- Users can read only their own notes
drop policy if exists "sub_admin_notes_select_own" on public.sub_admin_notes;
create policy "sub_admin_notes_select_own"
  on public.sub_admin_notes
  for select
  to authenticated
  using (auth.uid() = user_id);

-- Users can insert notes only for themselves
drop policy if exists "sub_admin_notes_insert_own" on public.sub_admin_notes;
create policy "sub_admin_notes_insert_own"
  on public.sub_admin_notes
  for insert
  to authenticated
  with check (auth.uid() = user_id);

-- Users can update only their own notes
drop policy if exists "sub_admin_notes_update_own" on public.sub_admin_notes;
create policy "sub_admin_notes_update_own"
  on public.sub_admin_notes
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Users can delete only their own notes
drop policy if exists "sub_admin_notes_delete_own" on public.sub_admin_notes;
create policy "sub_admin_notes_delete_own"
  on public.sub_admin_notes
  for delete
  to authenticated
  using (auth.uid() = user_id);
