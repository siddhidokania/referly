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
