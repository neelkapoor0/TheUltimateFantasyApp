-- =============================================================================
-- Fantasy rankings. Sleeper's search_rank is a search-popularity number (it put
-- a team defense at #1), so lists, the draft room and autopick now sort by
-- rankings the stats job computes from our own data (src/domain/rankings).
-- One ranking per scoring flavor: PPR, half-PPR and standard.
-- =============================================================================

create table public.player_ranks (
  player_id text not null references public.nfl_players (id) on update cascade on delete cascade,
  season int not null,
  flavor text not null check (flavor in ('ppr', 'half', 'std')),
  overall int not null,
  pos_rank int not null,
  value numeric(7, 2) not null,
  ppg numeric(6, 2) not null,
  updated_at timestamptz not null default now(),
  primary key (season, flavor, player_id)
);
create index player_ranks_order_idx on public.player_ranks (season, flavor, overall);

alter table public.player_ranks enable row level security;
revoke all on public.player_ranks from anon, authenticated;
grant select on public.player_ranks to authenticated;
grant all on public.player_ranks to service_role;
create policy player_ranks_read on public.player_ranks for select to authenticated using (true);

-- Which ranking a league uses, from its points per reception.
create or replace function public.rank_flavor(p_settings jsonb)
returns text
language sql immutable set search_path = ''
as $$
  select case
    when coalesce((p_settings -> 'scoring' -> 'points' ->> 'rec')::numeric, 1) >= 0.75 then 'ppr'
    when coalesce((p_settings -> 'scoring' -> 'points' ->> 'rec')::numeric, 1) >= 0.25 then 'half'
    else 'std'
  end;
$$;
grant execute on function public.rank_flavor(jsonb) to authenticated, service_role;

-- Sort key: our rank first; players we couldn't rank fall back to search_rank after everyone ranked.
create or replace function public.rank_key(p_overall int, p_search_rank int)
returns bigint
language sql immutable set search_path = ''
as $$
  select coalesce(p_overall::bigint, 100000 + coalesce(p_search_rank, 900000)::bigint);
$$;
grant execute on function public.rank_key(int, int) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- browse_players: same filters, plus rank columns; "rank" sort uses our ranks.
-- -----------------------------------------------------------------------------
drop function if exists public.browse_players(int, int, text, text, text, text, boolean, int, int);
create function public.browse_players(
  p_season int,
  p_week int,
  p_q text default null,
  p_position text default null,
  p_team text default null,
  p_sort text default 'rank',
  p_include_inactive boolean default false,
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
  fantasy_rank int,
  pos_rank int,
  rank_ppg numeric,
  games int,
  ppr_points numeric,
  last_week int,
  last_stats jsonb,
  proj_stats jsonb,
  proj_points numeric,
  total_count bigint
)
language sql stable security invoker set search_path = ''
as $$
  select p.id, p.full_name, p.position, p.team, p.injury_status, p.search_rank,
         rk.overall, rk.pos_rank, rk.ppg,
         coalesce(s.games, 0), coalesce(s.ppr_points, 0), s.last_week, s.last_stats,
         pr.stats, pr.ppr_points,
         count(*) over ()
    from public.nfl_players p
    left join public.player_season_stats s on s.player_id = p.id and s.season = p_season
    left join public.projections pr on pr.player_id = p.id and pr.season = p_season and pr.week = p_week and pr.source = 'in_house'
    left join public.player_ranks rk on rk.player_id = p.id and rk.season = p_season and rk.flavor = 'ppr'
   where (p_include_inactive or (p.active and p.team is not null))
     and (p_position is null or p.position = p_position)
     and (p_team is null or p.team = p_team)
     and (p_q is null or p.full_name ilike '%' || p_q || '%')
   order by
     case when p_sort = 'points' then coalesce(s.ppr_points, 0) end desc nulls last,
     case when p_sort = 'projected' then pr.ppr_points end desc nulls last,
     public.rank_key(rk.overall, p.search_rank),
     p.full_name
   limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
$$;
revoke all on function public.browse_players(int, int, text, text, text, text, boolean, int, int) from public, anon;
grant execute on function public.browse_players(int, int, text, text, text, text, boolean, int, int) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- league_player_pool: the league's own scoring flavor decides the ranking.
-- -----------------------------------------------------------------------------
drop function if exists public.league_player_pool(uuid, text, text, text, text, int, int);
create function public.league_player_pool(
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
  fantasy_rank int,
  pos_rank int,
  rank_ppg numeric,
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
    select s.id, s.season, public.league_current_week(s.id) as week, public.rank_flavor(s.settings) as flavor
      from public.league_seasons s
     where s.id = p_season and public.is_league_member(s.league_id)
  )
  select p.id, p.full_name, p.position, p.team, p.injury_status, p.search_rank,
         rk.overall, rk.pos_rank, rk.ppg,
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
    left join public.player_ranks rk on rk.player_id = p.id and rk.season = ctx.season and rk.flavor = ctx.flavor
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
     public.rank_key(rk.overall, p.search_rank),
     p.full_name
   limit least(greatest(p_limit, 1), 300) offset greatest(p_offset, 0);
$$;
revoke all on function public.league_player_pool(uuid, text, text, text, text, int, int) from public, anon;
grant execute on function public.league_player_pool(uuid, text, text, text, text, int, int) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Autopick: same queue / need / cap logic, ordered by the league's ranking.
-- -----------------------------------------------------------------------------
create or replace function public.draft_autopick_player(p_draft uuid, p_team uuid)
returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_season uuid;
  v_year int;
  v_flavor text;
  v_settings jsonb;
  v_rounds int;
  v_left int;
  v_needs int;
  v_pick text;
begin
  select d.season_id, s.settings, d.rounds, s.season, public.rank_flavor(s.settings)
    into v_season, v_settings, v_rounds, v_year, v_flavor
    from public.drafts d join public.league_seasons s on s.id = d.season_id where d.id = p_draft;

  select q.player_id into v_pick
    from public.draft_queues q
   where q.team_id = p_team
     and not exists (select 1 from public.roster_entries r where r.season_id = v_season and r.player_id = q.player_id)
   order by q.rank limit 1;
  if v_pick is not null then
    return v_pick;
  end if;

  select coalesce(sum(greatest(need - have, 0)), 0)::int into v_needs from public.draft_team_positions(p_team, v_settings);
  v_left := v_rounds - (select count(*) from public.draft_picks where draft_id = p_draft and team_id = p_team);

  if v_left <= v_needs then
    select p.id into v_pick
      from public.nfl_players p
      join public.draft_team_positions(p_team, v_settings) tp on tp.pos = p.position and tp.have < tp.need
      left join public.player_ranks rk on rk.player_id = p.id and rk.season = v_year and rk.flavor = v_flavor
     where p.active and p.team is not null
       and not exists (select 1 from public.roster_entries r where r.season_id = v_season and r.player_id = p.id)
     order by public.rank_key(rk.overall, p.search_rank), p.id limit 1;
  end if;
  if v_pick is null then
    select p.id into v_pick
      from public.nfl_players p
      join public.draft_team_positions(p_team, v_settings) tp on tp.pos = p.position and tp.have < tp.cap
      left join public.player_ranks rk on rk.player_id = p.id and rk.season = v_year and rk.flavor = v_flavor
     where p.active and p.team is not null
       and not exists (select 1 from public.roster_entries r where r.season_id = v_season and r.player_id = p.id)
     order by public.rank_key(rk.overall, p.search_rank), p.id limit 1;
  end if;
  if v_pick is null then
    select p.id into v_pick
      from public.nfl_players p
      left join public.player_ranks rk on rk.player_id = p.id and rk.season = v_year and rk.flavor = v_flavor
     where p.active and p.team is not null
       and not exists (select 1 from public.roster_entries r where r.season_id = v_season and r.player_id = p.id)
     order by public.rank_key(rk.overall, p.search_rank), p.id limit 1;
  end if;
  return v_pick;
end;
$$;
