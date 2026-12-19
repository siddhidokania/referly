-- Run this once in the Supabase SQL editor if uploading your resume (or anything else)
-- fails with "permission denied for table ...".
-- Newer Supabase projects don't give the API roles access to new tables automatically.
-- Row level security (set up in schema.sql) still limits every user to their own rows.
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated, service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;
