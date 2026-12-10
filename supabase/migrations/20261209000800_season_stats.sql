-- Season totals per player, and projected points for sorting.
--
-- The stats job writes these after every box-score sync. Stat lines are summed
-- in the app (with the same scoring engine leagues use), so the three default
-- point totals here always agree with what a player card shows.

create table public.player_season_stats (
  player_id text not null references public.nfl_players (id) on update cascade on delete cascade,
  season int not null,
  games int not null default 0,
  stats jsonb not null default '{}'::jsonb,
  ppr_points numeric(7, 2) not null default 0,
  half_points numeric(7, 2) not null default 0,
  std_points numeric(7, 2) not null default 0,
  last_week int,
  last_stats jsonb,
  updated_at timestamptz not null default now(),
  primary key (player_id, season)
);

create index player_season_stats_ppr_idx on public.player_season_stats (season, ppr_points desc);

-- Projected PPR points, so lists can sort by projection in the database.
alter table public.projections add column ppr_points numeric(6, 2);
create index projections_points_idx on public.projections (season, week, ppr_points desc nulls last);

alter table public.player_season_stats enable row level security;
revoke all on public.player_season_stats from anon, authenticated;
grant select on public.player_season_stats to authenticated;
grant all on public.player_season_stats to service_role;
create policy player_season_stats_read on public.player_season_stats for select to authenticated using (true);

-- One page of the player browser: filters, sort and season numbers together.
-- Security invoker: it reads public NFL tables the caller can already read.
create or replace function public.browse_players(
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
         coalesce(s.games, 0), coalesce(s.ppr_points, 0), s.last_week, s.last_stats,
         pr.stats, pr.ppr_points,
         count(*) over ()
    from public.nfl_players p
    left join public.player_season_stats s on s.player_id = p.id and s.season = p_season
    left join public.projections pr on pr.player_id = p.id and pr.season = p_season and pr.week = p_week and pr.source = 'in_house'
   where (p_include_inactive or (p.active and p.team is not null))
     and (p_position is null or p.position = p_position)
     and (p_team is null or p.team = p_team)
     and (p_q is null or p.full_name ilike '%' || p_q || '%')
   order by
     case when p_sort = 'points' then coalesce(s.ppr_points, 0) end desc nulls last,
     case when p_sort = 'projected' then pr.ppr_points end desc nulls last,
     p.search_rank asc nulls last,
     p.full_name
   limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
$$;
revoke all on function public.browse_players(int, int, text, text, text, text, boolean, int, int) from public, anon;
grant execute on function public.browse_players(int, int, text, text, text, text, boolean, int, int) to authenticated, service_role;
