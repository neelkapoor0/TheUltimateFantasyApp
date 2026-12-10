-- =============================================================================
-- Scheduled jobs. Supabase pg_cron calls the app's /api/jobs/* routes through
-- pg_net, with the CRON_SECRET from Supabase Vault. Vercel's free cron runs at
-- most once a day, which is too slow for game days, so the database is the
-- scheduler and all job logic stays in the app.
--
-- After deploying, run once in the Supabase SQL editor (see SELF_HOSTING.md):
--   select private.configure_jobs('https://your-app.vercel.app', '<CRON_SECRET>');
-- Run it again any time to change the URL or secret. To stop all jobs:
--   select private.unschedule_jobs();
-- =============================================================================

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- pg_cron and pg_net exist on Supabase; skip quietly where they don't (tests).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
  end if;
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net;
  end if;
end;
$$;

-- What runs when (UTC). Free box scores land overnight, so game-day polling
-- only refreshes schedule, kickoff status and final scores.
create table private.job_schedule (
  name text primary key,
  path text not null,
  cron text not null
);

insert into private.job_schedule (name, path, cron) values
  ('nfl-players', '/api/jobs/players', '15 9 * * *'),          -- daily, 4-5 AM ET
  ('nfl-schedule', '/api/jobs/schedule', '0 */6 * * *'),       -- every 6 hours
  -- Game windows, every 10 minutes: Sat/Sun afternoons, and Thu/Sat/Sun/Mon nights
  -- (US evening games end after midnight UTC, so those run on the next UTC day).
  ('nfl-gameday-day', '/api/jobs/gameday', '*/10 17-23 * * 0,6'),
  ('nfl-gameday-night', '/api/jobs/gameday', '*/10 0-4 * * 0,1,2,5'),
  ('nfl-stats', '/api/jobs/stats', '30 10,13 * * *'),          -- after the overnight box scores
  ('nfl-projections', '/api/jobs/projections', '0 14 * * *');  -- daily, mid-morning ET

create or replace function private.unschedule_jobs()
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  j record;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    return;
  end if;
  for j in select name from private.job_schedule loop
    perform cron.unschedule(j.name) where exists (select 1 from cron.job where jobname = j.name);
  end loop;
end;
$$;

create or replace function private.configure_jobs(p_base_url text, p_secret text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  j record;
  v_url text := rtrim(p_base_url, '/');
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron')
     or not exists (select 1 from pg_extension where extname = 'pg_net') then
    raise exception 'pg_cron and pg_net must be enabled (Database > Extensions in Supabase).';
  end if;
  if v_url !~ '^https?://' then
    raise exception 'Pass your app''s full URL, like https://my-league.vercel.app';
  end if;
  if char_length(coalesce(p_secret, '')) < 16 then
    raise exception 'CRON_SECRET must be at least 16 characters.';
  end if;

  -- Keep the secret in Vault, not in job definitions.
  if exists (select 1 from vault.secrets where name = 'cron_secret') then
    perform vault.update_secret((select id from vault.secrets where name = 'cron_secret'), p_secret);
  else
    perform vault.create_secret(p_secret, 'cron_secret');
  end if;

  perform private.unschedule_jobs();
  for j in select * from private.job_schedule loop
    perform cron.schedule(
      j.name,
      j.cron,
      format(
        $job$select net.http_post(
           url := %L,
           headers := jsonb_build_object(
             'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret'),
             'Content-Type', 'application/json'),
           body := '{}'::jsonb,
           timeout_milliseconds := 290000)$job$,
        v_url || j.path)
    );
  end loop;
  return format('Scheduled %s jobs for %s', (select count(*) from private.job_schedule), v_url);
end;
$$;

revoke all on function private.configure_jobs(text, text) from public, anon, authenticated;
revoke all on function private.unschedule_jobs() from public, anon, authenticated;
