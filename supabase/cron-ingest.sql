-- Optional: once Referly is deployed (e.g. on Vercel), let Supabase call the collector every 5 minutes.
-- (Running locally? Use `npm run collector` instead: Supabase can't reach your computer.)
-- 1. In Supabase: Database > Extensions, turn on pg_cron and pg_net.
-- 2. Replace YOUR-APP-URL and YOUR-CRON-SECRET below, then run this in the SQL editor.
select cron.schedule(
  'referly-collector',
  '*/5 * * * *',
  $$
  select net.http_post(
    url := 'https://YOUR-APP-URL/api/cron/ingest',
    headers := jsonb_build_object('Authorization', 'Bearer YOUR-CRON-SECRET'),
    timeout_milliseconds := 290000
  );
  $$
);
-- To stop it: select cron.unschedule('referly-collector');
