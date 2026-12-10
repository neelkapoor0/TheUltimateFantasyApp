-- =============================================================================
-- Rosters, weekly lineups, schedule and matchups.
--
-- Lineup rules live here, not just in the UI: set_lineup() checks roster
-- membership, slot counts, position eligibility and kickoff locks using the
-- database clock. A player whose game has kicked off can't be moved.
--
-- Lineups are stored per week only once someone saves (or the week starts);
-- otherwise a week inherits the most recent earlier lineup ("carry forward").
-- =============================================================================

create table public.roster_entries (
  season_id uuid not null references public.league_seasons (id) on delete cascade,
  team_id uuid not null references public.teams (id) on delete cascade,
  player_id text not null references public.nfl_players (id) on update cascade,
  acquired_via text not null default 'commissioner'
    check (acquired_via in ('draft', 'waiver', 'free_agent', 'trade', 'commissioner')),
  acquired_at timestamptz not null default now(),
  -- A player belongs to at most one team per league season.
  primary key (season_id, player_id)
);
create index roster_entries_team_idx on public.roster_entries (team_id);

create table public.lineup_entries (
  team_id uuid not null references public.teams (id) on delete cascade,
  season_id uuid not null references public.league_seasons (id) on delete cascade,
  week int not null check (week between 1 and 22),
  player_id text not null references public.nfl_players (id) on update cascade,
  slot text not null check (slot in ('QB','RB','WR','TE','FLEX','SUPERFLEX','RB_WR','WR_TE','K','DST','BENCH','IR')),
  primary key (team_id, week, player_id)
);
create index lineup_entries_week_idx on public.lineup_entries (season_id, week);

create table public.matchups (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references public.league_seasons (id) on delete cascade,
  week int not null check (week between 1 and 22),
  kind text not null default 'regular' check (kind in ('regular', 'playoff', 'consolation')),
  round int,
  home_team_id uuid not null references public.teams (id) on delete cascade,
  away_team_id uuid references public.teams (id) on delete cascade,  -- null = bye
  home_points numeric(7, 2) not null default 0,
  away_points numeric(7, 2) not null default 0,
  home_projected numeric(7, 2) not null default 0,
  away_projected numeric(7, 2) not null default 0,
  is_final boolean not null default false,
  updated_at timestamptz not null default now(),
  unique (season_id, week, home_team_id),
  check (away_team_id is null or away_team_id <> home_team_id)
);
create index matchups_season_week_idx on public.matchups (season_id, week);

-- Members read everything in their league; all writes go through functions
-- (or the service-role scoring job).
do $$
declare
  t text;
begin
  foreach t in array array['roster_entries', 'lineup_entries', 'matchups'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format(
      'create policy %I on public.%I for select to authenticated using (public.is_league_member(public.season_league(season_id)))',
      t || '_member_read', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Rules shared with src/domain/lineup (keep in sync).
-- ---------------------------------------------------------------------------

create or replace function public.slot_accepts(p_slot text, p_position text, p_injury text)
returns boolean
language sql immutable set search_path = ''
as $$
  select case p_slot
    when 'BENCH' then true
    when 'IR' then lower(coalesce(p_injury, '')) in ('ir', 'out', 'pup', 'sus', 'na', 'cov', 'doubtful')
    when 'FLEX' then p_position in ('RB', 'WR', 'TE')
    when 'SUPERFLEX' then p_position in ('QB', 'RB', 'WR', 'TE')
    when 'RB_WR' then p_position in ('RB', 'WR')
    when 'WR_TE' then p_position in ('WR', 'TE')
    else p_slot = p_position
  end;
$$;

-- Has this player's game for the NFL week kicked off (by the database clock)?
create or replace function public.player_locked(p_player text, p_nfl_season int, p_week int)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
      from public.nfl_players p
      join public.nfl_games g
        on g.season = p_nfl_season and g.week = p_week
       and (g.home_team = p.team or g.away_team = p.team)
     where p.id = p_player and g.kickoff <= now()
  );
$$;

-- The league's current week: the earliest NFL week with an unfinished game.
create or replace function public.league_current_week(p_season uuid)
returns int
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select min(g.week) from public.nfl_games g where g.season = s.season and g.status <> 'final'),
    (select max(g.week) from public.nfl_games g where g.season = s.season),
    1)
  from public.league_seasons s where s.id = p_season;
$$;

create or replace function public.roster_limit(p_settings jsonb)
returns int
language sql immutable set search_path = ''
as $$
  select coalesce(sum(value::int), 0)::int from jsonb_each_text(p_settings -> 'roster' -> 'slots');
$$;

-- A team's lineup for a week. Rows saved for exactly that week always count
-- (even for a player dropped later, so past weeks keep their real lineups);
-- anyone on the roster without a row takes their slot from the most recent
-- earlier saved week, or the bench.
create or replace function public.effective_lineup(p_team uuid, p_week int)
returns table (player_id text, slot text)
language sql stable security definer set search_path = ''
as $$
  with src as (
    select max(week) as w from public.lineup_entries where team_id = p_team and week <= p_week
  )
  select l.player_id, l.slot
    from public.lineup_entries l
   where l.team_id = p_team and l.week = p_week
  union all
  select r.player_id, coalesce(l.slot, 'BENCH')
    from public.roster_entries r
    left join public.lineup_entries l
      on l.team_id = p_team and l.week = (select w from src) and l.player_id = r.player_id
   where r.team_id = p_team
     and not exists (
       select 1 from public.lineup_entries x where x.team_id = p_team and x.week = p_week and x.player_id = r.player_id
     );
$$;

-- Members only (the policy-equivalent check for a security definer read).
create or replace function public.team_lineup(p_team uuid, p_week int)
returns table (player_id text, slot text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.teams t join public.league_seasons s on s.id = t.season_id
     where t.id = p_team and public.is_league_member(s.league_id)
  ) then
    raise exception 'Team not found.' using errcode = 'P0002';
  end if;
  return query select * from public.effective_lineup(p_team, p_week);
end;
$$;

-- Freeze a week's lineup as saved rows (when it starts, before scoring).
create or replace function public.materialize_lineup(p_team uuid, p_week int)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_season uuid;
begin
  select season_id into v_season from public.teams where id = p_team;
  if exists (select 1 from public.lineup_entries where team_id = p_team and week = p_week) then
    return;
  end if;
  insert into public.lineup_entries (team_id, season_id, week, player_id, slot)
  select p_team, v_season, p_week, e.player_id, e.slot from public.effective_lineup(p_team, p_week) e;
end;
$$;

-- ---------------------------------------------------------------------------
-- set_lineup: the one way managers change who starts.
-- p_lineup: [{"player_id": "...", "slot": "RB"}, ...] covering the whole roster.
-- ---------------------------------------------------------------------------

create or replace function public.set_lineup(p_team uuid, p_week int, p_lineup jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_season public.league_seasons;
  v_league public.leagues;
  v_current int;
  v_bad text;
  v_slot record;
begin
  select s.* into v_season from public.teams t join public.league_seasons s on s.id = t.season_id where t.id = p_team;
  if v_season.id is null then
    raise exception 'Team not found.' using errcode = 'P0002';
  end if;
  select * into v_league from public.leagues where id = v_season.league_id;
  -- Serialize lineup changes per team.
  perform 1 from public.teams where id = p_team for update;

  if not (exists (select 1 from public.team_managers where team_id = p_team and user_id = v_uid)
          or public.is_league_admin(v_league.id)) then
    raise exception 'You can only set your own lineup.' using errcode = '42501';
  end if;
  if v_league.status <> 'active' or v_season.phase = 'complete' then
    raise exception 'This league isn''t active.' using errcode = '55000';
  end if;
  if jsonb_typeof(p_lineup) <> 'array' or jsonb_array_length(p_lineup) > 60 then
    raise exception 'Invalid lineup.' using errcode = '22023';
  end if;

  v_current := public.league_current_week(v_season.id);
  if p_week < v_current then
    raise exception 'That week is over.' using errcode = '55000';
  end if;
  if p_week > v_current and not coalesce((v_season.settings #>> '{lineup,allowFutureWeeks}')::boolean, true) then
    raise exception 'This league only allows setting the current week.' using errcode = '55000';
  end if;
  if p_week > 18 + 4 then
    raise exception 'Invalid week.' using errcode = '22023';
  end if;

  create temporary table if not exists pg_temp.new_lineup (player_id text, slot text) on commit drop;
  truncate pg_temp.new_lineup;
  insert into pg_temp.new_lineup (player_id, slot)
  select x ->> 'player_id', x ->> 'slot' from jsonb_array_elements(p_lineup) as x;

  -- Everyone listed once, and only rostered players.
  select player_id into v_bad from pg_temp.new_lineup group by player_id having count(*) > 1 limit 1;
  if v_bad is not null then
    raise exception 'A player can only be in one spot.' using errcode = '22023';
  end if;
  select n.player_id into v_bad from pg_temp.new_lineup n
   where not exists (select 1 from public.roster_entries r where r.team_id = p_team and r.player_id = n.player_id) limit 1;
  if v_bad is not null then
    raise exception 'That player isn''t on this roster.' using errcode = '22023';
  end if;
  select r.player_id into v_bad from public.roster_entries r
   where r.team_id = p_team and not exists (select 1 from pg_temp.new_lineup n where n.player_id = r.player_id) limit 1;
  if v_bad is not null then
    raise exception 'Every rostered player needs a spot (bench is fine).' using errcode = '22023';
  end if;

  -- Eligibility.
  select n.player_id into v_bad from pg_temp.new_lineup n join public.nfl_players p on p.id = n.player_id
   where not public.slot_accepts(n.slot, p.position, p.injury_status) limit 1;
  if v_bad is not null then
    raise exception 'A player is in a spot they can''t play.' using errcode = '22023', detail = v_bad;
  end if;

  -- Slot counts (bench is unlimited within the roster size).
  for v_slot in
    select n.slot, count(*) as n from pg_temp.new_lineup n where n.slot <> 'BENCH' group by n.slot
  loop
    if v_slot.n > coalesce((v_season.settings #>> array['roster', 'slots', v_slot.slot])::int, 0) then
      raise exception 'Too many players at %.', v_slot.slot using errcode = '22023';
    end if;
  end loop;

  -- Kickoff locks: anyone whose game has started stays exactly where they were.
  select n.player_id into v_bad
    from pg_temp.new_lineup n
    join public.effective_lineup(p_team, p_week) e on e.player_id = n.player_id
   where e.slot <> n.slot and public.player_locked(n.player_id, v_season.season, p_week)
   limit 1;
  if v_bad is not null then
    raise exception 'That player''s game has started, so they''re locked in place.' using errcode = '55000', detail = v_bad;
  end if;

  delete from public.lineup_entries where team_id = p_team and week = p_week;
  insert into public.lineup_entries (team_id, season_id, week, player_id, slot)
  select p_team, v_season.id, p_week, n.player_id, n.slot from pg_temp.new_lineup n;
end;
$$;

-- ---------------------------------------------------------------------------
-- Commissioner roster tools (free agency and waivers arrive in milestone 4).
-- ---------------------------------------------------------------------------

create or replace function public.commissioner_add_player(p_team uuid, p_player text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_season public.league_seasons;
begin
  select s.* into v_season from public.teams t join public.league_seasons s on s.id = t.season_id where t.id = p_team;
  if v_season.id is null then
    raise exception 'Team not found.' using errcode = 'P0002';
  end if;
  if not public.is_league_admin(v_season.league_id) then
    raise exception 'Only commissioners can edit rosters directly.' using errcode = '42501';
  end if;
  perform 1 from public.teams where id = p_team for update;
  if not exists (select 1 from public.nfl_players where id = p_player) then
    raise exception 'Player not found.' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.roster_entries where season_id = v_season.id and player_id = p_player) then
    raise exception 'That player is already on a team in this league.' using errcode = '23505';
  end if;
  if (select count(*) from public.roster_entries where team_id = p_team) >= public.roster_limit(v_season.settings) then
    raise exception 'This roster is full. Drop someone first.' using errcode = '54000';
  end if;
  insert into public.roster_entries (season_id, team_id, player_id, acquired_via)
  values (v_season.id, p_team, p_player, 'commissioner');
end;
$$;

create or replace function public.commissioner_drop_player(p_team uuid, p_player text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_season public.league_seasons;
  v_week int;
begin
  select s.* into v_season from public.teams t join public.league_seasons s on s.id = t.season_id where t.id = p_team;
  if v_season.id is null or not public.is_league_admin(v_season.league_id) then
    raise exception 'Only commissioners can edit rosters directly.' using errcode = '42501';
  end if;
  v_week := public.league_current_week(v_season.id);
  if public.player_locked(p_player, v_season.season, v_week)
     and exists (select 1 from public.effective_lineup(p_team, v_week) e where e.player_id = p_player and e.slot not in ('BENCH', 'IR')) then
    raise exception 'That player is locked in this week''s lineup.' using errcode = '55000';
  end if;
  delete from public.roster_entries where team_id = p_team and player_id = p_player;
  delete from public.lineup_entries where team_id = p_team and player_id = p_player and week >= v_week;
end;
$$;

-- ---------------------------------------------------------------------------
-- Schedule and season start. The server builds the round robin (TypeScript,
-- tested) and hands it here; this checks permissions and stores it.
-- p_matchups: [{"week": 1, "home": "<team id>", "away": "<team id or null>"}]
-- ---------------------------------------------------------------------------

create or replace function public.create_schedule(p_actor uuid, p_season uuid, p_matchups jsonb)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_season public.league_seasons;
  v_count int;
begin
  select * into v_season from public.league_seasons where id = p_season for update;
  if v_season.id is null then
    raise exception 'Season not found.' using errcode = 'P0002';
  end if;
  if not public.is_league_admin_user(v_season.league_id, p_actor) then
    raise exception 'Only commissioners can make the schedule.' using errcode = '42501';
  end if;
  if exists (select 1 from public.matchups where season_id = p_season and (is_final or kind <> 'regular')) then
    raise exception 'The schedule can''t change once games have been played.' using errcode = '55000';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_matchups) m
     where not exists (select 1 from public.teams t where t.id = (m ->> 'home')::uuid and t.season_id = p_season)
        or (m ->> 'away' is not null
            and not exists (select 1 from public.teams t where t.id = (m ->> 'away')::uuid and t.season_id = p_season))
  ) then
    raise exception 'Every scheduled team must be in this league.' using errcode = '22023';
  end if;

  delete from public.matchups where season_id = p_season and kind = 'regular';
  insert into public.matchups (season_id, week, kind, home_team_id, away_team_id)
  select p_season, (m ->> 'week')::int, 'regular', (m ->> 'home')::uuid, (m ->> 'away')::uuid
    from jsonb_array_elements(p_matchups) m;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create or replace function public.start_season(p_season uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_season public.league_seasons;
begin
  select * into v_season from public.league_seasons where id = p_season for update;
  if v_season.id is null or not public.is_league_admin(v_season.league_id) then
    raise exception 'Only commissioners can start the season.' using errcode = '42501';
  end if;
  if v_season.phase not in ('predraft', 'drafting') then
    raise exception 'The season has already started.' using errcode = '55000';
  end if;
  if not exists (select 1 from public.matchups where season_id = p_season) then
    raise exception 'Make the schedule first.' using errcode = '55000';
  end if;
  update public.league_seasons set phase = 'regular' where id = p_season;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function public.player_locked(text, int, int) from public, anon;
revoke all on function public.league_current_week(uuid) from public, anon;
revoke all on function public.effective_lineup(uuid, int) from public, anon, authenticated;
revoke all on function public.materialize_lineup(uuid, int) from public, anon, authenticated;
revoke all on function public.create_schedule(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.player_locked(text, int, int) to authenticated, service_role;
grant execute on function public.league_current_week(uuid) to authenticated, service_role;
grant execute on function public.effective_lineup(uuid, int) to service_role;
grant execute on function public.materialize_lineup(uuid, int) to service_role;
grant execute on function public.create_schedule(uuid, uuid, jsonb) to service_role;

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.team_lineup(uuid, int)',
    'public.set_lineup(uuid, int, jsonb)',
    'public.commissioner_add_player(uuid, text)',
    'public.commissioner_drop_player(uuid, text)',
    'public.start_season(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end;
$$;
