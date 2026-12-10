-- =============================================================================
-- The league's player pool: browse_players plus who owns each player in this
-- league and whether he's on waivers. Used by the league Players tab (free
-- agents and waivers) and the draft room (players not yet drafted).
-- =============================================================================

create or replace function public.league_player_pool(
  p_season uuid,
  p_q text default null,
  p_position text default null,
  p_status text default 'available', -- available | free_agents | waivers | rostered | all
  p_sort text default 'rank',        -- rank | points | projected
  p_limit int default 50,
  p_offset int default 0
)
returns table (
  id text,
  full_name text,
  "position" text,
  team text,
  injury_status text,
  search_rank int,
  games int,
  ppr_points numeric,
  last_week int,
  last_stats jsonb,
  proj_stats jsonb,
  proj_points numeric,
  owner_team_id uuid,
  waiver_clears_at timestamptz,
  total_count bigint
)
language sql stable security invoker set search_path = ''
as $$
  with ctx as (
    select s.id, s.season, public.league_current_week(s.id) as week
      from public.league_seasons s
     where s.id = p_season and public.is_league_member(s.league_id)
  )
  select p.id, p.full_name, p.position, p.team, p.injury_status, p.search_rank,
         coalesce(st.games, 0), coalesce(st.ppr_points, 0), st.last_week, st.last_stats,
         pr.stats, pr.ppr_points,
         r.team_id, w.clears_at,
         count(*) over ()
    from ctx
    join public.nfl_players p on (p.active and p.team is not null) or exists (
      select 1 from public.roster_entries r2 where r2.season_id = ctx.id and r2.player_id = p.id)
    left join public.roster_entries r on r.season_id = ctx.id and r.player_id = p.id
    left join public.player_waivers w on w.season_id = ctx.id and w.player_id = p.id
    left join public.player_season_stats st on st.player_id = p.id and st.season = ctx.season
    left join public.projections pr on pr.player_id = p.id and pr.season = ctx.season and pr.week = ctx.week and pr.source = 'in_house'
   where (p_position is null or p.position = p_position)
     and (p_q is null or p.full_name ilike '%' || p_q || '%')
     and case coalesce(p_status, 'available')
           when 'available' then r.team_id is null
           when 'free_agents' then r.team_id is null and w.player_id is null
           when 'waivers' then r.team_id is null and w.player_id is not null
           when 'rostered' then r.team_id is not null
           else true
         end
   order by
     case when p_sort = 'points' then coalesce(st.ppr_points, 0) end desc nulls last,
     case when p_sort = 'projected' then pr.ppr_points end desc nulls last,
     p.search_rank asc nulls last,
     p.full_name
   limit least(greatest(p_limit, 1), 300) offset greatest(p_offset, 0);
$$;

revoke all on function public.league_player_pool(uuid, text, text, text, text, int, int) from public, anon;
grant execute on function public.league_player_pool(uuid, text, text, text, text, int, int) to authenticated, service_role;

-- league_tick runs on page loads: check for a due run before taking the
-- season row lock, so ordinary page views never wait on each other.
create or replace function public.run_due_waivers(p_season uuid)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_season public.league_seasons;
  v_tz text;
  v_run timestamptz;
  v_awarded int;
begin
  select * into v_season from public.league_seasons where id = p_season;
  if v_season.id is null or v_season.phase not in ('regular', 'playoffs') then
    return 0;
  end if;
  select time_zone into v_tz from public.leagues where id = v_season.league_id;
  v_run := public.prev_waiver_run(v_season.settings, v_tz, now());
  if v_run is null or exists (select 1 from public.waiver_runs where season_id = p_season and run_at = v_run) then
    return 0;
  end if;
  -- Due: lock, then re-check (another request may have just run it).
  perform 1 from public.league_seasons where id = p_season for update;
  if exists (select 1 from public.waiver_runs where season_id = p_season and run_at = v_run) then
    return 0;
  end if;
  v_awarded := public.process_waivers(p_season, v_run);
  insert into public.waiver_runs (season_id, run_at, awarded) values (p_season, v_run, v_awarded);
  return v_awarded;
end;
$$;
revoke all on function public.run_due_waivers(uuid) from public, anon, authenticated;
grant execute on function public.run_due_waivers(uuid) to service_role;
