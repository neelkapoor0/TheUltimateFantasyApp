-- =============================================================================
-- Explicit grants for the API roles.
--
-- Supabase normally grants every new table and function to anon,
-- authenticated and service_role, and our migrations revoke what shouldn't be
-- open. Projects created with "automatically expose new tables" turned off
-- skip those defaults, so nothing would work there. These grants make every
-- intended permission explicit, so the app works either way.
-- =============================================================================

-- The server (scheduled jobs, admin actions, scripts) uses service_role,
-- which bypasses row-level security and is never sent to browsers.
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;

-- Helpers that row-level security policies call while a signed-in user reads.
grant execute on function public.is_league_member(uuid) to authenticated;
grant execute on function public.is_league_admin(uuid) to authenticated;
grant execute on function public.season_league(uuid) to authenticated;
grant execute on function public.shares_league_with(uuid) to authenticated;
