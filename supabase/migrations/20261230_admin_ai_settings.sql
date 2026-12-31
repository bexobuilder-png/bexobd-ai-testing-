create table if not exists public.admin_ai_settings (
  singleton boolean primary key default true check (singleton),
  provider text not null default 'gemini'
    check (provider in ('gemini')),
  model text not null default 'gemini-2.5-flash',
  system_instructions text not null default
    'You are the read-only BexoBD admin assistant. Use only data returned by approved tools. Do not invent account or business data.',
  provider_key_ciphertext text,
  provider_key_iv text,
  enabled boolean not null default false,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint admin_ai_model_length check (char_length(model) between 1 and 100),
  constraint admin_ai_instructions_length check (char_length(system_instructions) between 1 and 12000)
);

insert into public.admin_ai_settings (singleton)
values (true)
on conflict (singleton) do nothing;

alter table public.admin_ai_settings enable row level security;
