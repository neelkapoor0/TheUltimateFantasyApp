-- =============================================================================
-- NFL data: teams, players, games, per-game stats, projections and sync state.
--
-- Instance-wide reference data, filled by scheduled jobs from free providers
-- (Sleeper for players, nflverse for schedule and stats). Everyone signed in
-- can read it; only the server (service role) writes it.
--
-- Provider data is fetched by each instance and never committed to the repo.
-- We never import betting lines, moneylines or odds from any provider.
-- =============================================================================

create table public.nfl_teams (
  abbr text primary key check (abbr ~ '^[A-Z]{2,3}$'),
  city text not null,
  name text not null,
  conference text not null check (conference in ('AFC', 'NFC')),
  division text not null check (division in ('East', 'North', 'South', 'West')),
  color text not null default '#334155' check (color ~ '^#[0-9a-fA-F]{6}$')
);

create table public.nfl_players (
  -- Our id: the Sleeper player id (team defenses use the team abbreviation).
  id text primary key check (char_length(id) between 1 and 32),
  full_name text not null,
  first_name text,
  last_name text,
  position text not null check (position in ('QB', 'RB', 'WR', 'TE', 'K', 'DST')),
  team text references public.nfl_teams (abbr) on update cascade,
  jersey_number int,
  status text,
  injury_status text,
  injury_body_part text,
  injury_notes text,
  age int,
  years_exp int,
  college text,
  search_rank int,
  active boolean not null default true,
  gsis_id text,
  -- Other providers' ids, e.g. {"espn": "...", "tank01": "..."}.
  provider_ids jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create index nfl_players_position_idx on public.nfl_players (position, active);
create index nfl_players_team_idx on public.nfl_players (team);
create unique index nfl_players_gsis_idx on public.nfl_players (gsis_id) where gsis_id is not null;
create index nfl_players_name_idx on public.nfl_players (lower(full_name) text_pattern_ops);
create index nfl_players_rank_idx on public.nfl_players (search_rank);

create table public.nfl_games (
  id text primary key,                 -- e.g. 2026_01_KC_BAL
  season int not null check (season between 1999 and 2100),
  week int not null check (week between 1 and 22),
  season_type text not null check (season_type in ('REG', 'POST')),
  home_team text not null references public.nfl_teams (abbr) on update cascade,
  away_team text not null references public.nfl_teams (abbr) on update cascade,
  kickoff timestamptz not null,
  status text not null default 'scheduled' check (status in ('scheduled', 'in_progress', 'final')),
  home_score int,
  away_score int,
  updated_at timestamptz not null default now()
);

create index nfl_games_week_idx on public.nfl_games (season, week);
create index nfl_games_kickoff_idx on public.nfl_games (kickoff);

create table public.player_game_stats (
  player_id text not null references public.nfl_players (id) on update cascade on delete cascade,
  game_id text not null references public.nfl_games (id) on delete cascade,
  season int not null,
  week int not null,
  team text,
  opponent text,
  -- Our stat keys only (see src/domain/scoring/stats.ts).
  stats jsonb not null default '{}'::jsonb,
  -- Final once the overnight box score lands; live updates are not final.
  is_final boolean not null default false,
  source text not null,
  updated_at timestamptz not null default now(),
  primary key (player_id, game_id)
);

create index player_game_stats_week_idx on public.player_game_stats (season, week);

create table public.projections (
  player_id text not null references public.nfl_players (id) on update cascade on delete cascade,
  season int not null,
  week int not null check (week between 1 and 22),
  source text not null default 'in_house',
  stats jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (player_id, season, week, source)
);

create index projections_week_idx on public.projections (season, week);

create table public.provider_sync_state (
  job text primary key,
  last_started_at timestamptz,
  last_success_at timestamptz,
  status text not null default 'never' check (status in ('never', 'running', 'ok', 'error')),
  message text,
  details jsonb not null default '{}'::jsonb
);

-- ---------------------------------------------------------------------------
-- Access: read for everyone signed in, writes only from the server.
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array['nfl_teams', 'nfl_players', 'nfl_games', 'player_game_stats', 'projections', 'provider_sync_state'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
  foreach t in array array['nfl_teams', 'nfl_players', 'nfl_games', 'player_game_stats', 'projections'] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using (true)', t || '_read', t);
  end loop;
end;
$$;

-- Sync state is only for the instance admin's status page.
grant select on public.provider_sync_state to authenticated;
create policy provider_sync_state_admin_read on public.provider_sync_state
  for select to authenticated using (public.is_instance_admin());

-- Bye week for a team in a season: the regular-season week it has no game.
create or replace function public.nfl_bye_week(p_team text, p_season int)
returns int
language sql stable security definer set search_path = ''
as $$
  select w from generate_series(
      1,
      coalesce((select max(week) from public.nfl_games where season = p_season and season_type = 'REG'), 18)
    ) as w
   where exists (select 1 from public.nfl_games where season = p_season and season_type = 'REG')
     and not exists (
       select 1 from public.nfl_games g
        where g.season = p_season and g.season_type = 'REG' and g.week = w
          and (g.home_team = p_team or g.away_team = p_team)
     )
   order by w
   limit 1;
$$;
revoke all on function public.nfl_bye_week(text, int) from public, anon;
grant execute on function public.nfl_bye_week(text, int) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- The 32 teams (public facts). Colors are approximate primaries.
-- ---------------------------------------------------------------------------

insert into public.nfl_teams (abbr, city, name, conference, division, color) values
  ('BUF', 'Buffalo', 'Bills', 'AFC', 'East', '#00338D'),
  ('MIA', 'Miami', 'Dolphins', 'AFC', 'East', '#008E97'),
  ('NE', 'New England', 'Patriots', 'AFC', 'East', '#002244'),
  ('NYJ', 'New York', 'Jets', 'AFC', 'East', '#125740'),
  ('BAL', 'Baltimore', 'Ravens', 'AFC', 'North', '#241773'),
  ('CIN', 'Cincinnati', 'Bengals', 'AFC', 'North', '#FB4F14'),
  ('CLE', 'Cleveland', 'Browns', 'AFC', 'North', '#311D00'),
  ('PIT', 'Pittsburgh', 'Steelers', 'AFC', 'North', '#FFB612'),
  ('HOU', 'Houston', 'Texans', 'AFC', 'South', '#03202F'),
  ('IND', 'Indianapolis', 'Colts', 'AFC', 'South', '#002C5F'),
  ('JAX', 'Jacksonville', 'Jaguars', 'AFC', 'South', '#006778'),
  ('TEN', 'Tennessee', 'Titans', 'AFC', 'South', '#4B92DB'),
  ('DEN', 'Denver', 'Broncos', 'AFC', 'West', '#FB4F14'),
  ('KC', 'Kansas City', 'Chiefs', 'AFC', 'West', '#E31837'),
  ('LV', 'Las Vegas', 'Raiders', 'AFC', 'West', '#A5ACAF'),
  ('LAC', 'Los Angeles', 'Chargers', 'AFC', 'West', '#0080C6'),
  ('DAL', 'Dallas', 'Cowboys', 'NFC', 'East', '#041E42'),
  ('NYG', 'New York', 'Giants', 'NFC', 'East', '#0B2265'),
  ('PHI', 'Philadelphia', 'Eagles', 'NFC', 'East', '#004C54'),
  ('WAS', 'Washington', 'Commanders', 'NFC', 'East', '#5A1414'),
  ('CHI', 'Chicago', 'Bears', 'NFC', 'North', '#0B162A'),
  ('DET', 'Detroit', 'Lions', 'NFC', 'North', '#0076B6'),
  ('GB', 'Green Bay', 'Packers', 'NFC', 'North', '#203731'),
  ('MIN', 'Minnesota', 'Vikings', 'NFC', 'North', '#4F2683'),
  ('ATL', 'Atlanta', 'Falcons', 'NFC', 'South', '#A71930'),
  ('CAR', 'Carolina', 'Panthers', 'NFC', 'South', '#0085CA'),
  ('NO', 'New Orleans', 'Saints', 'NFC', 'South', '#D3BC8D'),
  ('TB', 'Tampa Bay', 'Buccaneers', 'NFC', 'South', '#D50A0A'),
  ('ARI', 'Arizona', 'Cardinals', 'NFC', 'West', '#97233F'),
  ('LAR', 'Los Angeles', 'Rams', 'NFC', 'West', '#003594'),
  ('SF', 'San Francisco', '49ers', 'NFC', 'West', '#AA0000'),
  ('SEA', 'Seattle', 'Seahawks', 'NFC', 'West', '#002244');
