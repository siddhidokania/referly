-- Run this once in the Supabase SQL editor if you set up Referly before the one-click auto-apply update.
alter table public.profiles add column if not exists linkedin_url text;
alter table public.profiles add column if not exists portfolio_url text;
alter table public.profiles add column if not exists resume_url text;   -- public link (e.g. Google Drive) used in forms

alter table public.applications alter column contact_email drop not null;
alter table public.applications add column if not exists contact_linkedin text;
alter table public.applications add column if not exists contact_source text;      -- hunter | web_search | manual
alter table public.applications add column if not exists email_guessed boolean default false;
alter table public.applications add column if not exists form_status text;         -- submitted | needs_click | none | failed
alter table public.applications add column if not exists form_url text;
alter table public.applications add column if not exists form_note text;
alter table public.applications add column if not exists action_done boolean default false;

-- Company website + email pattern, cached so each apply uses fewer searches. Server only.
create table if not exists public.company_cache (
  key text primary key,
  domain text,
  email_pattern text,
  updated_at timestamptz default now()
);
alter table public.company_cache enable row level security;

-- Table access for the API roles (newer Supabase projects don't grant it automatically).
grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
