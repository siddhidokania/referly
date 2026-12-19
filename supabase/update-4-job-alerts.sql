-- Run this once in the Supabase SQL editor if you set up Referly before the job alerts update.
alter table public.profiles add column if not exists alerts_enabled boolean default true;
alter table public.profiles add column if not exists alerts_last_run_at timestamptz;
