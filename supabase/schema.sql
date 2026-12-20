-- Run this once in the Supabase SQL editor (Dashboard > SQL > New query).

create extension if not exists "pgcrypto";

-- One row per user: resume, parsed profile, preferences.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  email text,
  phone text,
  resume_path text,
  resume_text text,
  parsed jsonb,                          -- structured profile from the LLM
  target_roles text[] default '{}',
  preferred_locations text[] default '{}',
  current_location text,
  team_size text,                        -- startup | small | mid | large | any
  remote_ok boolean default true,
  experience_years numeric,
  onboarded boolean default false,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- Jobs found for a user, ranked against their profile.
create table if not exists public.jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  external_id text not null,             -- stable hash of source + url/title/company
  source text not null,                  -- google_jobs | jsearch | linkedin_post
  title text not null,
  company text not null,
  company_domain text,
  location text,
  remote boolean default false,
  description text,
  apply_url text,
  posted_at timestamptz,
  salary text,
  score numeric default 0,
  score_reasons text[] default '{}',
  hidden boolean default false,
  created_at timestamptz default now(),
  unique (user_id, external_id)
);
create index if not exists jobs_user_score on public.jobs (user_id, score desc);

-- Every referral request sent (or drafted).
create table if not exists public.applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  job_id uuid references public.jobs(id) on delete set null,
  job_title text not null,
  company text not null,
  apply_url text,
  contact_name text,
  contact_email text,
  contact_position text,
  subject text,
  body text,
  status text not null default 'draft',  -- draft | sent | failed
  error text,
  gmail_message_id text,
  sent_at timestamptz,
  created_at timestamptz default now()
);
create index if not exists applications_user on public.applications (user_id, created_at desc);

-- Razorpay subscription state. Written only by the server.
create table if not exists public.subscriptions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  razorpay_subscription_id text unique,
  status text not null default 'none',   -- none | created | active | halted | cancelled | completed
  current_end timestamptz,
  updated_at timestamptz default now()
);

-- Gmail OAuth tokens. No user-facing policies: only the server (secret key) can read them.
create table if not exists public.gmail_tokens (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  refresh_token text not null,
  access_token text,
  expires_at timestamptz,
  updated_at timestamptz default now()
);

alter table public.profiles enable row level security;
alter table public.jobs enable row level security;
alter table public.applications enable row level security;
alter table public.subscriptions enable row level security;
alter table public.gmail_tokens enable row level security;

create policy "own profile read"   on public.profiles for select using (auth.uid() = id);
create policy "own profile insert" on public.profiles for insert with check (auth.uid() = id);
create policy "own profile update" on public.profiles for update using (auth.uid() = id);

create policy "own jobs read"   on public.jobs for select using (auth.uid() = user_id);
create policy "own jobs update" on public.jobs for update using (auth.uid() = user_id);

create policy "own applications read" on public.applications for select using (auth.uid() = user_id);

create policy "own subscription read" on public.subscriptions for select using (auth.uid() = user_id);

-- Create a profile row on signup.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Private bucket for resumes, one folder per user.
insert into storage.buckets (id, name, public) values ('resumes', 'resumes', false)
on conflict (id) do nothing;

create policy "own resume read" on storage.objects for select
  using (bucket_id = 'resumes' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------------------------------------------------------------------------
-- Update 2 (one-click auto-apply). Safe to run again on an existing database.
-- If you already ran the file above before, run just this part.
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- Update 3 (apply by email to the person who posted the job). Safe to run again.
-- ---------------------------------------------------------------------------
alter table public.jobs add column if not exists apply_email text;
alter table public.jobs add column if not exists poster_name text;

-- ---------------------------------------------------------------------------
-- Update 4 (job alerts by email). Safe to run again.
-- ---------------------------------------------------------------------------
alter table public.profiles add column if not exists alerts_enabled boolean default true;
alter table public.profiles add column if not exists alerts_last_run_at timestamptz;

-- ---------------------------------------------------------------------------
-- Table access for the API roles. Newer Supabase projects don't grant this
-- automatically. Row level security above still limits users to their own rows.
-- ---------------------------------------------------------------------------
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated, service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;

-- Always-on job collector (update-6-job-pool.sql)
create table if not exists public.job_pool (
  id uuid primary key default gen_random_uuid(),
  external_id text not null unique,
  source text not null,
  title text not null,
  company text not null,
  company_domain text,
  location text,
  remote boolean default false,
  description text,
  apply_url text,
  apply_email text,
  poster_name text,
  posted_at timestamptz,
  salary text,
  first_seen_at timestamptz not null default now()
);
create index if not exists job_pool_first_seen on public.job_pool (first_seen_at desc);
create index if not exists job_pool_posted on public.job_pool (posted_at desc);
create table if not exists public.ingest_runs (
  source text primary key,
  last_run_at timestamptz not null default now(),
  last_found int default 0,
  last_error text
);
alter table public.job_pool enable row level security;
alter table public.ingest_runs enable row level security;
grant select, insert, update, delete on public.job_pool, public.ingest_runs to service_role;
create index if not exists jobs_user_posted on public.jobs (user_id, posted_at desc nulls last);
