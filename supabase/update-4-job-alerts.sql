-- Run this once in the Supabase SQL editor if you set up Referly before the job alerts update.
alter table public.profiles add column if not exists alerts_enabled boolean default true;
alter table public.profiles add column if not exists alerts_last_run_at timestamptz;

-- Table access for the API roles (newer Supabase projects don't grant it automatically).
grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
