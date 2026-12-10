-- =============================================================================
-- Weekly scores. The math is TypeScript (src/domain/matchup), shared with the
-- matchup pages; the scoring job hands its results to save_week_scores(),
-- which stores them in one transaction. Members read; only the job writes.
-- =============================================================================

create table public.team_week_scores (
  team_id uuid not null references public.teams (id) on delete cascade,
  season_id uuid not null references public.league_seasons (id) on delete cascade,
  week int not null check (week between 1 and 22),
  points numeric(7, 2) not null default 0,
  projected numeric(7, 2) not null default 0,
  bench_points numeric(7, 2) not null default 0,
  optimal_points numeric(7, 2) not null default 0,
  -- [{"player_id","slot","points","projected"}], for insights and history.
  players jsonb not null default '[]',
  is_final boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (team_id, week)
);
create index team_week_scores_season_idx on public.team_week_scores (season_id, week);

alter table public.team_week_scores enable row level security;
revoke all on public.team_week_scores from anon, authenticated;
grant select on public.team_week_scores to authenticated;
create policy team_week_scores_member_read on public.team_week_scores
  for select to authenticated using (public.is_league_member(public.season_league(season_id)));

-- Every team's lineup for a week in one call (members, or the scoring job).
create or replace function public.season_lineups(p_season uuid, p_week int)
returns table (team_id uuid, player_id text, slot text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is not null and not public.is_league_member(public.season_league(p_season)) then
    raise exception 'League not found.' using errcode = 'P0002';
  end if;
  return query
    select t.id, e.player_id, e.slot
      from public.teams t
      cross join lateral public.effective_lineup(t.id, p_week) e
     where t.season_id = p_season;
end;
$$;

-- Once a week starts, save every team's lineup as rows for that week, so later
-- roster moves can't rewrite who started. Managers can still move players
-- whose games haven't kicked off (set_lineup edits these same rows).
create or replace function public.freeze_week_lineups(p_season uuid, p_week int)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t record;
begin
  for t in select id from public.teams where season_id = p_season loop
    perform public.materialize_lineup(t.id, p_week);
  end loop;
end;
$$;

-- p_teams: [{"team_id","points","projected","bench_points","optimal_points","players":[...]}]
create or replace function public.save_week_scores(p_season uuid, p_week int, p_teams jsonb, p_final boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if jsonb_typeof(p_teams) <> 'array' then
    raise exception 'Invalid scores.' using errcode = '22023';
  end if;

  insert into public.team_week_scores
    (team_id, season_id, week, points, projected, bench_points, optimal_points, players, is_final, updated_at)
  select (x ->> 'team_id')::uuid, p_season, p_week,
         (x ->> 'points')::numeric, (x ->> 'projected')::numeric,
         coalesce((x ->> 'bench_points')::numeric, 0), coalesce((x ->> 'optimal_points')::numeric, 0),
         coalesce(x -> 'players', '[]'), p_final, now()
    from jsonb_array_elements(p_teams) x
    join public.teams t on t.id = (x ->> 'team_id')::uuid and t.season_id = p_season
  on conflict (team_id, week) do update
     set points = excluded.points, projected = excluded.projected,
         bench_points = excluded.bench_points, optimal_points = excluded.optimal_points,
         players = excluded.players, is_final = excluded.is_final, updated_at = now();

  -- Home sides first; byes (no away team) keep 0 for the away side.
  update public.matchups m
     set home_points = h.points,
         home_projected = h.projected,
         away_points = 0,
         away_projected = 0,
         is_final = p_final,
         updated_at = now()
    from public.team_week_scores h
   where m.season_id = p_season and m.week = p_week
     and h.team_id = m.home_team_id and h.week = p_week;

  update public.matchups m
     set away_points = a.points, away_projected = a.projected
    from public.team_week_scores a
   where m.season_id = p_season and m.week = p_week
     and a.team_id = m.away_team_id and a.week = p_week;
end;
$$;

revoke all on function public.season_lineups(uuid, int) from public, anon;
revoke all on function public.freeze_week_lineups(uuid, int) from public, anon, authenticated;
revoke all on function public.save_week_scores(uuid, int, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.season_lineups(uuid, int) to authenticated, service_role;
grant execute on function public.freeze_week_lineups(uuid, int) to service_role;
grant execute on function public.save_week_scores(uuid, int, jsonb, boolean) to service_role;
