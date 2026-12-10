-- =============================================================================
-- Insights. Player "vibes" (boom/bust, floor/ceiling, heat) are computed by the
-- rankings job and stored with each rank; defenses are ranked by points
-- allowed per position for matchup grades. Two aggregate-only functions give
-- instance-wide % rostered / started and trending adds without exposing any
-- league's rosters.
-- =============================================================================

alter table public.player_ranks add column vibes jsonb;

create table public.defense_ranks (
  season int not null,
  flavor text not null check (flavor in ('ppr', 'half', 'std')),
  "position" text not null check ("position" in ('QB', 'RB', 'WR', 'TE', 'K', 'DST')),
  defense text not null,
  ppg numeric(6, 2) not null,
  rank int not null,
  updated_at timestamptz not null default now(),
  primary key (season, flavor, "position", defense)
);

alter table public.defense_ranks enable row level security;
revoke all on public.defense_ranks from anon, authenticated;
grant select on public.defense_ranks to authenticated;
grant all on public.defense_ranks to service_role;
create policy defense_ranks_read on public.defense_ranks for select to authenticated using (true);

-- Leagues counted for instance-wide numbers: active leagues' current seasons
-- for this NFL season that are past the draft.
create or replace function public.buzz_seasons(p_season int)
returns table (season_id uuid)
language sql stable security definer set search_path = ''
as $$
  select s.id
    from public.league_seasons s
    join public.leagues l on l.current_season_id = s.id
   where s.season = p_season and l.status = 'active' and s.phase in ('regular', 'playoffs', 'complete');
$$;

-- % of leagues rostering / starting each player this week, and moves in the
-- last 7 days. Counts only: never which league or team. Signed-in users only
-- (anon has no execute).
create or replace function public.player_buzz(p_season int, p_ids text[])
returns table (player_id text, leagues int, rostered numeric, started numeric, adds int, drops int)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_leagues int;
begin
  if coalesce(array_length(p_ids, 1), 0) > 200 then
    raise exception 'Too many players.' using errcode = '22023';
  end if;
  select count(*) into v_leagues from public.buzz_seasons(p_season);

  return query
    with seasons as (select b.season_id from public.buzz_seasons(p_season) b),
    owned as (
      select r.player_id, r.team_id, r.season_id
        from public.roster_entries r
       where r.season_id in (select season_id from seasons) and r.player_id = any(p_ids)
    ),
    starting as (
      select o.player_id, count(*) as n
        from owned o
        cross join lateral public.effective_lineup(o.team_id, public.league_current_week(o.season_id)) e
       where e.player_id = o.player_id and e.slot not in ('BENCH', 'IR')
       group by o.player_id
    ),
    moves as (
      select i.player_id,
             count(*) filter (where i.to_team_id is not null and i.from_team_id is null) as adds,
             count(*) filter (where i.to_team_id is null and i.from_team_id is not null) as drops
        from public.transaction_items i
        join public.transactions t on t.id = i.transaction_id
       where t.season_id in (select season_id from seasons)
         and t.created_at > now() - interval '7 days'
         and t.kind in ('add', 'drop', 'claim')
         and i.player_id = any(p_ids)
       group by i.player_id
    )
    select p.id,
           v_leagues,
           case when v_leagues = 0 then 0 else round(100.0 * (select count(*) from owned o where o.player_id = p.id) / v_leagues, 0) end,
           case when v_leagues = 0 then 0 else round(100.0 * coalesce((select s.n from starting s where s.player_id = p.id), 0) / v_leagues, 0) end,
           coalesce((select m.adds from moves m where m.player_id = p.id), 0)::int,
           coalesce((select m.drops from moves m where m.player_id = p.id), 0)::int
      from unnest(p_ids) as p(id);
end;
$$;

-- Most-added players across the instance in the last 7 days.
create or replace function public.trending_players(p_season int, p_limit int default 10)
returns table (player_id text, adds int, drops int)
language plpgsql stable security definer set search_path = ''
as $$
begin
  return query
    select i.player_id,
           (count(*) filter (where i.to_team_id is not null and i.from_team_id is null))::int,
           (count(*) filter (where i.to_team_id is null and i.from_team_id is not null))::int
      from public.transaction_items i
      join public.transactions t on t.id = i.transaction_id
     where t.season_id in (select b.season_id from public.buzz_seasons(p_season) b)
       and t.created_at > now() - interval '7 days'
       and t.kind in ('add', 'drop', 'claim')
     group by i.player_id
    having count(*) filter (where i.to_team_id is not null and i.from_team_id is null) > 0
     order by 2 desc, 3 asc, 1
     limit least(greatest(coalesce(p_limit, 10), 1), 50);
end;
$$;

revoke all on function public.buzz_seasons(int) from public, anon, authenticated;
revoke all on function public.player_buzz(int, text[]) from public, anon;
revoke all on function public.trending_players(int, int) from public, anon;
grant execute on function public.buzz_seasons(int) to service_role;
grant execute on function public.player_buzz(int, text[]) to authenticated, service_role;
grant execute on function public.trending_players(int, int) to authenticated, service_role;
