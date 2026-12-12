-- Wakes the free Render server every 5 minutes, from 4:30 am to 12:30 am India time.
-- Run once in the Supabase SQL Editor. Running it again replaces the timer.
-- The nightly rest keeps it near 625 of the 750 free hours Render shares between all services each month.
-- To stop it: select cron.unschedule('lab-keep-awake');
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Hours are in UTC.
select cron.schedule('lab-keep-awake', '*/5 23,0-18 * * *',
  $$ select net.http_get('https://lab5-api-bzti.onrender.com/health', timeout_milliseconds := 60000) $$);

-- Keeps the timer's own history to one week.
select cron.schedule('lab-keep-awake-tidy', '0 20 * * 0',
  $$ delete from cron.job_run_details where end_time < now() - interval '7 days' $$);
