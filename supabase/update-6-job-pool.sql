-- Run this once in the Supabase SQL editor for the always-on job collector.
-- One shared pool holds every job found for anyone, once. New jobs are matched to each
-- user and copied into their own feed (public.jobs).

create table if not exists public.job_pool (
  id uuid primary key default gen_random_uuid(),
  external_id text not null unique,      -- same stable hash used in public.jobs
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

-- When each source last ran, so paid sources are called only as often as you allow.
create table if not exists public.ingest_runs (
  source text primary key,
  last_run_at timestamptz not null default now(),
  last_found int default 0,
  last_error text
);

-- Only the server (service role) reads or writes these. No policies = no access for signed-in users.
alter table public.job_pool enable row level security;
alter table public.ingest_runs enable row level security;
grant select, insert, update, delete on public.job_pool, public.ingest_runs to service_role;

-- Newest-first feed for each user.
create index if not exists jobs_user_posted on public.jobs (user_id, posted_at desc nulls last);
