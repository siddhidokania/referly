-- Run this once in the Supabase SQL editor if you set up Referly before the "apply by email" update.
-- Jobs whose post says "send your resume to ..." keep that address so Apply can email it directly.
alter table public.jobs add column if not exists apply_email text;
alter table public.jobs add column if not exists poster_name text;
