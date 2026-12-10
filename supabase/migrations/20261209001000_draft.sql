-- =============================================================================
-- M5: the live draft.
--
-- One draft per season. Picks are made by the manager on the clock (or a
-- commissioner for them); when the clock runs out, autopick takes the team's
-- queue first, then the best available player who fills a need. Teams with
-- no manager, and teams on autopilot, pick instantly, so drafts with absent
-- managers don't stall. Everything runs lazily and idempotently through
-- draft_tick(): client timers, page loads and (where pg_cron exists) a
-- database job every few seconds all call it.
-- =============================================================================

create table public.drafts (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null unique references public.league_seasons (id) on delete cascade,
  status text not null default 'scheduled' check (status in ('scheduled', 'live', 'paused', 'complete')),
  type text not null default 'snake' check (type in ('snake', 'linear')),
  mode text not null default 'live' check (mode in ('live', 'offline')),
  pick_seconds int not null default 90 check (pick_seconds between 15 and 600),
  rounds int not null default 16 check (rounds between 1 and 40),
  -- Round-one order (snake reverses every other round).
  team_order uuid[] not null default '{}',
  -- Teams on autopilot: they pick instantly from their queue / best available.
  auto_teams uuid[] not null default '{}',
  starts_at timestamptz,
  current_pick int not null default 1,
  pick_deadline timestamptz,
  paused_seconds int,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.draft_picks (
  draft_id uuid not null references public.drafts (id) on delete cascade,
  overall int not null check (overall >= 1),
  round int not null check (round >= 1),
  team_id uuid not null references public.teams (id) on delete cascade,
  player_id text not null references public.nfl_players (id) on update cascade,
  picked_by uuid references auth.users (id) on delete set null,
  auto boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (draft_id, overall),
  unique (draft_id, player_id)
);
create index draft_picks_team_idx on public.draft_picks (team_id);

create table public.draft_queues (
  team_id uuid not null references public.teams (id) on delete cascade,
  player_id text not null references public.nfl_players (id) on update cascade on delete cascade,
  rank int not null,
  primary key (team_id, player_id)
);

-- ---------------------------------------------------------------------------
-- Helpers (internal)
-- ---------------------------------------------------------------------------

-- The team picking at an overall pick number.
create or replace function public.draft_team_at(p_order uuid[], p_type text, p_overall int)
returns uuid
language sql immutable set search_path = ''
as $$
  select p_order[
    case when p_type = 'snake' and ((p_overall - 1) / n) % 2 = 1
      then n - ((p_overall - 1) % n)
      else ((p_overall - 1) % n) + 1
    end]
  from (select coalesce(array_length(p_order, 1), 0) as n) x
  where n > 0;
$$;

-- Rounds in a draft: every roster spot except IR.
create or replace function public.draft_rounds(p_settings jsonb)
returns int
language sql immutable set search_path = ''
as $$
  select greatest(1, public.roster_limit(p_settings) - coalesce((p_settings -> 'roster' -> 'slots' ->> 'IR')::int, 0));
$$;

-- Positional picture for autopick: dedicated starting slots, how many the
-- team has, and a soft cap (starters + flex eligibility + a few backups).
create or replace function public.draft_team_positions(p_team uuid, p_settings jsonb)
returns table (pos text, need int, have int, cap int)
language sql stable security definer set search_path = ''
as $$
  with s as (select p_settings -> 'roster' -> 'slots' as j),
  have as (
    select p.position, count(*)::int as n
      from public.roster_entries r join public.nfl_players p on p.id = r.player_id
     where r.team_id = p_team group by p.position
  )
  select x.pos,
         coalesce((s.j ->> x.pos)::int, 0),
         coalesce((select n from have where have.position = x.pos), 0),
         case x.pos
           when 'QB' then coalesce((s.j ->> 'QB')::int, 0) + coalesce((s.j ->> 'SUPERFLEX')::int, 0) + 1
           when 'RB' then coalesce((s.j ->> 'RB')::int, 0) + coalesce((s.j ->> 'FLEX')::int, 0) + coalesce((s.j ->> 'RB_WR')::int, 0) + coalesce((s.j ->> 'SUPERFLEX')::int, 0) + 3
           when 'WR' then coalesce((s.j ->> 'WR')::int, 0) + coalesce((s.j ->> 'FLEX')::int, 0) + coalesce((s.j ->> 'RB_WR')::int, 0) + coalesce((s.j ->> 'WR_TE')::int, 0) + coalesce((s.j ->> 'SUPERFLEX')::int, 0) + 3
           when 'TE' then coalesce((s.j ->> 'TE')::int, 0) + coalesce((s.j ->> 'FLEX')::int, 0) + coalesce((s.j ->> 'WR_TE')::int, 0) + 1
           else coalesce((s.j ->> x.pos)::int, 0)
         end
    from s, unnest(array['QB', 'RB', 'WR', 'TE', 'K', 'DST']) as x(pos);
$$;

-- Who autopick takes for a team: its queue first, then the best-ranked
-- player at a position it must still fill (when picks are running out),
-- then the best under the soft caps, then anyone. Null only if the pool is empty.
create or replace function public.draft_autopick_player(p_draft uuid, p_team uuid)
returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_season uuid;
  v_settings jsonb;
  v_rounds int;
  v_left int;
  v_needs int;
  v_pick text;
begin
  select d.season_id, s.settings, d.rounds into v_season, v_settings, v_rounds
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
     where p.active and p.team is not null
       and not exists (select 1 from public.roster_entries r where r.season_id = v_season and r.player_id = p.id)
     order by p.search_rank asc nulls last, p.id limit 1;
  end if;
  if v_pick is null then
    select p.id into v_pick
      from public.nfl_players p
      join public.draft_team_positions(p_team, v_settings) tp on tp.pos = p.position and tp.have < tp.cap
     where p.active and p.team is not null
       and not exists (select 1 from public.roster_entries r where r.season_id = v_season and r.player_id = p.id)
     order by p.search_rank asc nulls last, p.id limit 1;
  end if;
  if v_pick is null then
    select p.id into v_pick
      from public.nfl_players p
     where p.active and p.team is not null
       and not exists (select 1 from public.roster_entries r where r.season_id = v_season and r.player_id = p.id)
     order by p.search_rank asc nulls last, p.id limit 1;
  end if;
  return v_pick;
end;
$$;

-- Move the clock to the next team with room (skipping full rosters), or
-- finish the draft. The draft row must be locked by the caller.
create or replace function public.draft_settle(p_draft uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  d public.drafts;
  v_settings jsonb;
  v_total int;
  v_team uuid;
begin
  select * into d from public.drafts where id = p_draft;
  select settings into v_settings from public.league_seasons where id = d.season_id;
  v_total := d.rounds * coalesce(array_length(d.team_order, 1), 0);
  loop
    if d.current_pick > v_total then
      update public.drafts set status = 'complete', completed_at = now(), pick_deadline = null, paused_seconds = null where id = p_draft;
      -- With a schedule ready, the season starts right away.
      if exists (select 1 from public.matchups where season_id = d.season_id) then
        update public.league_seasons set phase = 'regular' where id = d.season_id and phase = 'drafting';
      end if;
      return;
    end if;
    v_team := public.draft_team_at(d.team_order, d.type, d.current_pick);
    exit when (select count(*) from public.roster_entries where team_id = v_team) < public.roster_limit(v_settings);
    d.current_pick := d.current_pick + 1;
  end loop;
  update public.drafts
     set current_pick = d.current_pick,
         pick_deadline = case when d.mode = 'live' then now() + make_interval(secs => d.pick_seconds) end
   where id = p_draft;
end;
$$;

-- The one place a pick is recorded. Caller holds the draft row lock and has
-- checked the turn; this re-checks availability.
create or replace function public.draft_apply_pick(p_draft uuid, p_player text, p_actor uuid, p_auto boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  d public.drafts;
  v_team uuid;
  v_n int;
begin
  select * into d from public.drafts where id = p_draft;
  v_team := public.draft_team_at(d.team_order, d.type, d.current_pick);
  v_n := coalesce(array_length(d.team_order, 1), 1);
  if not exists (select 1 from public.nfl_players where id = p_player) then
    raise exception 'Player not found.' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.roster_entries where season_id = d.season_id and player_id = p_player) then
    raise exception 'That player is already taken.' using errcode = '23505';
  end if;
  insert into public.draft_picks (draft_id, overall, round, team_id, player_id, picked_by, auto)
  values (p_draft, d.current_pick, (d.current_pick - 1) / v_n + 1, v_team, p_player, p_actor, p_auto);
  insert into public.roster_entries (season_id, team_id, player_id, acquired_via)
  values (d.season_id, v_team, p_player, 'draft');
  delete from public.draft_queues q using public.teams t where t.id = q.team_id and t.season_id = d.season_id and q.player_id = p_player;
  update public.drafts set current_pick = current_pick + 1 where id = p_draft;
  perform public.draft_settle(p_draft);
end;
$$;

-- Make every pick that's due right now: teams with no manager or on
-- autopilot pick instantly; a team whose clock ran out gets autopick (and
-- goes on autopilot if the league says so). Caller holds the row lock.
create or replace function public.draft_run_autos(p_draft uuid)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  d public.drafts;
  v_team uuid;
  v_unmanaged boolean;
  v_player text;
  v_away boolean;
  v_made int := 0;
begin
  for i in 1..1000 loop
    select * into d from public.drafts where id = p_draft;
    exit when d.status <> 'live' or d.mode <> 'live';
    v_team := public.draft_team_at(d.team_order, d.type, d.current_pick);
    exit when v_team is null;
    v_unmanaged := not exists (select 1 from public.team_managers where team_id = v_team);
    exit when not (v_unmanaged or v_team = any (d.auto_teams) or d.pick_deadline <= now());
    if not v_unmanaged and not (v_team = any (d.auto_teams)) then
      select coalesce((s.settings -> 'draft' ->> 'autopickWhenAway')::boolean, true) into v_away
        from public.league_seasons s where s.id = d.season_id;
      if v_away then
        update public.drafts set auto_teams = array_append(auto_teams, v_team) where id = p_draft;
      end if;
    end if;
    v_player := public.draft_autopick_player(p_draft, v_team);
    if v_player is null then
      -- Nobody left to take: skip this pick.
      update public.drafts set current_pick = current_pick + 1 where id = p_draft;
      perform public.draft_settle(p_draft);
    else
      perform public.draft_apply_pick(p_draft, v_player, null, true);
      v_made := v_made + 1;
    end if;
  end loop;
  return v_made;
end;
$$;

-- Create the season's draft row from settings if it doesn't exist yet.
create or replace function public.draft_ensure(p_season uuid)
returns public.drafts
language plpgsql security definer set search_path = ''
as $$
declare
  d public.drafts;
  v_settings jsonb;
begin
  select * into d from public.drafts where season_id = p_season;
  if d.id is not null then
    return d;
  end if;
  select settings into v_settings from public.league_seasons where id = p_season;
  insert into public.drafts (season_id, type, mode, pick_seconds, rounds, team_order)
  values (
    p_season,
    coalesce(v_settings -> 'draft' ->> 'type', 'snake'),
    coalesce(v_settings -> 'draft' ->> 'mode', 'live'),
    coalesce((v_settings -> 'draft' ->> 'pickSeconds')::int, 90),
    public.draft_rounds(v_settings),
    case when v_settings -> 'draft' ->> 'orderMethod' = 'random'
      then (select array_agg(id order by random()) from public.teams where season_id = p_season)
      else (select array_agg(id order by slot) from public.teams where season_id = p_season)
    end
  )
  on conflict (season_id) do nothing;
  select * into d from public.drafts where season_id = p_season;
  return d;
end;
$$;

-- Start a scheduled draft: settings are copied in (they lock once it starts).
create or replace function public.draft_begin(p_draft uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  d public.drafts;
  v_settings jsonb;
  v_teams uuid[];
begin
  select * into d from public.drafts where id = p_draft for update;
  select settings into v_settings from public.league_seasons where id = d.season_id;
  select array_agg(id order by slot) into v_teams from public.teams where season_id = d.season_id;
  if coalesce(array_length(v_teams, 1), 0) < 2 then
    raise exception 'A draft needs at least two teams.' using errcode = '55000';
  end if;
  -- Teams added or removed since the order was set: fall back to slot order.
  if coalesce(array_length(d.team_order, 1), 0) <> array_length(v_teams, 1)
     or exists (select 1 from unnest(d.team_order) t where not (t = any (v_teams))) then
    d.team_order := v_teams;
  end if;
  update public.drafts
     set status = 'live',
         type = coalesce(v_settings -> 'draft' ->> 'type', 'snake'),
         mode = coalesce(v_settings -> 'draft' ->> 'mode', 'live'),
         pick_seconds = coalesce((v_settings -> 'draft' ->> 'pickSeconds')::int, 90),
         rounds = public.draft_rounds(v_settings),
         team_order = d.team_order,
         current_pick = 1,
         started_at = now(),
         paused_seconds = null
   where id = p_draft;
  update public.league_seasons set phase = 'drafting' where id = d.season_id;
  perform public.draft_settle(p_draft);
  perform public.draft_run_autos(p_draft);
end;
$$;

-- Commissioner of the league that owns this season?
create or replace function public.draft_require_admin(p_season uuid)
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_league_admin(public.season_league(p_season)) then
    raise exception 'Only commissioners can run the draft.' using errcode = '42501';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Lobby (commissioner)
-- ---------------------------------------------------------------------------

create or replace function public.schedule_draft(p_season uuid, p_starts_at timestamptz)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  d public.drafts;
begin
  perform public.draft_require_admin(p_season);
  if (select phase from public.league_seasons where id = p_season) <> 'predraft' then
    raise exception 'The draft has already happened.' using errcode = '55000';
  end if;
  d := public.draft_ensure(p_season);
  if d.status <> 'scheduled' then
    raise exception 'The draft has already started.' using errcode = '55000';
  end if;
  if p_starts_at is not null and p_starts_at < now() - interval '5 minutes' then
    raise exception 'Pick a time in the future.' using errcode = '22023';
  end if;
  update public.drafts set starts_at = p_starts_at where id = d.id;
end;
$$;

-- p_teams: every team once, in round-one order; null shuffles.
create or replace function public.set_draft_order(p_season uuid, p_teams uuid[])
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  d public.drafts;
  v_n int := (select count(*) from public.teams where season_id = p_season);
begin
  perform public.draft_require_admin(p_season);
  d := public.draft_ensure(p_season);
  if d.status <> 'scheduled' then
    raise exception 'The draft order is locked once the draft starts.' using errcode = '55000';
  end if;
  if p_teams is null then
    update public.drafts set team_order = (select array_agg(id order by random()) from public.teams where season_id = p_season) where id = d.id;
    return;
  end if;
  if coalesce(array_length(p_teams, 1), 0) <> v_n
     or (select count(distinct x) from unnest(p_teams) as x) <> v_n
     or exists (select 1 from unnest(p_teams) as x(tid) where not exists (select 1 from public.teams t where t.id = x.tid and t.season_id = p_season)) then
    raise exception 'List every team in the league once.' using errcode = '22023';
  end if;
  update public.drafts set team_order = p_teams where id = d.id;
end;
$$;

create or replace function public.start_draft(p_season uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  d public.drafts;
begin
  perform public.draft_require_admin(p_season);
  if (select phase from public.league_seasons where id = p_season) <> 'predraft' then
    raise exception 'The draft has already happened.' using errcode = '55000';
  end if;
  d := public.draft_ensure(p_season);
  if d.status <> 'scheduled' then
    raise exception 'The draft has already started.' using errcode = '55000';
  end if;
  perform public.draft_begin(d.id);
end;
$$;

-- Autopilot on/off for a team: its manager, or a commissioner.
create or replace function public.set_draft_autopilot(p_team uuid, p_on boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_season uuid := (select season_id from public.teams where id = p_team);
  d public.drafts;
begin
  if v_season is null or not (public.manages_team(p_team) or public.is_league_admin(public.season_league(v_season))) then
    raise exception 'You can only change your own team.' using errcode = '42501';
  end if;
  d := public.draft_ensure(v_season);
  if d.status = 'complete' then
    raise exception 'The draft is over.' using errcode = '55000';
  end if;
  select * into d from public.drafts where id = d.id for update;
  update public.drafts
     set auto_teams = case when p_on then array_append(array_remove(auto_teams, p_team), p_team) else array_remove(auto_teams, p_team) end
   where id = d.id;
  -- Coming back with the clock already run out: a fresh clock for this pick.
  if not p_on and public.draft_team_at(d.team_order, d.type, d.current_pick) = p_team and d.status = 'live' and d.pick_deadline <= now() then
    update public.drafts set pick_deadline = now() + make_interval(secs => d.pick_seconds) where id = d.id;
  end if;
  if p_on and d.status = 'live' then
    perform public.draft_run_autos(d.id);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Picking
-- ---------------------------------------------------------------------------

-- p_overall: the pick the client believes is on the clock (stale taps fail).
create or replace function public.make_pick(p_season uuid, p_overall int, p_player text)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  d public.drafts;
  v_team uuid;
  v_admin boolean;
begin
  select * into d from public.drafts where season_id = p_season for update;
  if d.id is null or not public.is_league_member(public.season_league(p_season)) then
    raise exception 'Draft not found.' using errcode = 'P0002';
  end if;
  if d.status <> 'live' then
    raise exception 'The draft isn''t live right now.' using errcode = '55000';
  end if;
  -- Overdue autopicks first, so a late tap can't pick for the wrong team.
  perform public.draft_run_autos(d.id);
  select * into d from public.drafts where id = d.id;
  if d.status <> 'live' or d.current_pick <> p_overall then
    raise exception 'That pick was just made. Take another look at the board.' using errcode = '55000';
  end if;
  v_team := public.draft_team_at(d.team_order, d.type, d.current_pick);
  v_admin := public.is_league_admin(public.season_league(p_season));
  if d.mode = 'offline' and not v_admin then
    raise exception 'In an offline draft, the commissioner enters the picks.' using errcode = '42501';
  end if;
  if not (public.manages_team(v_team) or v_admin) then
    raise exception 'It''s not your pick yet.' using errcode = '42501';
  end if;
  -- Picking yourself means you're here: autopilot off.
  if public.manages_team(v_team) then
    update public.drafts set auto_teams = array_remove(auto_teams, v_team) where id = d.id;
  end if;
  perform public.draft_apply_pick(d.id, p_player, auth.uid(), false);
  perform public.draft_run_autos(d.id);
  return p_overall;
end;
$$;

-- Commissioner: let autopick make the current pick (offline drafts, or to move things along).
create or replace function public.commissioner_autopick(p_season uuid, p_overall int)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  d public.drafts;
  v_player text;
begin
  perform public.draft_require_admin(p_season);
  select * into d from public.drafts where season_id = p_season for update;
  if d.id is null or d.status <> 'live' then
    raise exception 'The draft isn''t live right now.' using errcode = '55000';
  end if;
  if d.current_pick <> p_overall then
    raise exception 'That pick was just made. Take another look at the board.' using errcode = '55000';
  end if;
  v_player := public.draft_autopick_player(d.id, public.draft_team_at(d.team_order, d.type, d.current_pick));
  if v_player is null then
    raise exception 'Nobody left to pick.' using errcode = '55000';
  end if;
  perform public.draft_apply_pick(d.id, v_player, auth.uid(), true);
  perform public.draft_run_autos(d.id);
  return v_player;
end;
$$;

-- Replace a team's queue (most wanted first).
create or replace function public.set_draft_queue(p_team uuid, p_players text[])
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.manages_team(p_team) then
    raise exception 'You can only change your own queue.' using errcode = '42501';
  end if;
  if coalesce(array_length(p_players, 1), 0) > 100 then
    raise exception 'Queue up to 100 players.' using errcode = '22023';
  end if;
  delete from public.draft_queues where team_id = p_team;
  insert into public.draft_queues (team_id, player_id, rank)
  select p_team, q.player_id, min(q.ord)
    from unnest(coalesce(p_players, '{}')) with ordinality as q(player_id, ord)
   where exists (select 1 from public.nfl_players p where p.id = q.player_id)
   group by q.player_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Commissioner controls
-- ---------------------------------------------------------------------------

create or replace function public.pause_draft(p_season uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  d public.drafts;
begin
  perform public.draft_require_admin(p_season);
  select * into d from public.drafts where season_id = p_season for update;
  if d.id is null or d.status <> 'live' then
    raise exception 'The draft isn''t live right now.' using errcode = '55000';
  end if;
  update public.drafts
     set status = 'paused',
         paused_seconds = case when d.pick_deadline is null then null else greatest(5, ceil(extract(epoch from d.pick_deadline - now()))::int) end,
         pick_deadline = null
   where id = d.id;
end;
$$;

create or replace function public.resume_draft(p_season uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  d public.drafts;
begin
  perform public.draft_require_admin(p_season);
  select * into d from public.drafts where season_id = p_season for update;
  if d.id is null or d.status <> 'paused' then
    raise exception 'The draft isn''t paused.' using errcode = '55000';
  end if;
  update public.drafts
     set status = 'live',
         pick_deadline = case when d.mode = 'live' then now() + make_interval(secs => coalesce(d.paused_seconds, d.pick_seconds)) end,
         paused_seconds = null
   where id = d.id;
  perform public.draft_run_autos(d.id);
end;
$$;

-- Take back the last pick. The draft pauses so the commissioner can fix things.
create or replace function public.undo_pick(p_season uuid)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  d public.drafts;
  v_pick public.draft_picks;
begin
  perform public.draft_require_admin(p_season);
  select * into d from public.drafts where season_id = p_season for update;
  if d.id is null or d.status = 'scheduled' then
    raise exception 'No picks to undo.' using errcode = '55000';
  end if;
  if (select phase from public.league_seasons where id = p_season) <> 'drafting' then
    raise exception 'The season has started, so draft picks are final.' using errcode = '55000';
  end if;
  select * into v_pick from public.draft_picks where draft_id = d.id order by overall desc limit 1;
  if v_pick.draft_id is null then
    raise exception 'No picks to undo.' using errcode = '55000';
  end if;
  delete from public.roster_entries where team_id = v_pick.team_id and player_id = v_pick.player_id and acquired_via = 'draft';
  delete from public.draft_picks where draft_id = d.id and overall = v_pick.overall;
  update public.drafts
     set current_pick = v_pick.overall, status = 'paused', paused_seconds = d.pick_seconds, pick_deadline = null, completed_at = null
   where id = d.id;
  return v_pick.player_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Ticking and state
-- ---------------------------------------------------------------------------

-- Start a draft whose time has come, and make any picks that are due.
create or replace function public.draft_tick(p_season uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  d public.drafts;
begin
  if auth.uid() is not null and not public.is_league_member(public.season_league(p_season)) then
    raise exception 'Draft not found.' using errcode = 'P0002';
  end if;
  select * into d from public.drafts where season_id = p_season;
  if d.id is null then
    return;
  end if;
  if d.status = 'scheduled' and d.starts_at is not null and d.starts_at <= now()
     and (select phase from public.league_seasons where id = p_season) = 'predraft' then
    perform 1 from public.drafts where id = d.id for update skip locked;
    if found and (select status from public.drafts where id = d.id) = 'scheduled' then
      perform public.draft_begin(d.id);
    end if;
    return;
  end if;
  if d.status = 'live' and d.mode = 'live' then
    -- Another request is already ticking: let it.
    perform 1 from public.drafts where id = d.id for update skip locked;
    if found then
      perform public.draft_run_autos(d.id);
    end if;
  end if;
end;
$$;

-- Service: tick every draft that's live or due to start (pg_cron, jobs route).
create or replace function public.draft_tick_all()
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  r record;
  n int := 0;
begin
  for r in
    select season_id from public.drafts
     where status = 'live' or (status = 'scheduled' and starts_at <= now())
  loop
    begin
      perform public.draft_tick(r.season_id);
      n := n + 1;
    exception when others then
      raise warning 'draft_tick % failed: %', r.season_id, sqlerrm;
    end;
  end loop;
  return n;
end;
$$;

-- What a client polls: cheap, with seconds left from the database clock.
create or replace function public.draft_state(p_season uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  d public.drafts;
begin
  if not public.is_league_member(public.season_league(p_season)) then
    raise exception 'Draft not found.' using errcode = 'P0002';
  end if;
  perform public.draft_tick(p_season);
  select * into d from public.drafts where season_id = p_season;
  if d.id is null then
    return null;
  end if;
  return jsonb_build_object(
    'status', d.status,
    'mode', d.mode,
    'currentPick', d.current_pick,
    'total', d.rounds * coalesce(array_length(d.team_order, 1), 0),
    'onClock', case when d.status in ('live', 'paused') then public.draft_team_at(d.team_order, d.type, d.current_pick) end,
    'secondsLeft', case
      when d.status = 'live' and d.pick_deadline is not null then greatest(0, ceil(extract(epoch from d.pick_deadline - now())))::int
      when d.status = 'paused' then d.paused_seconds
    end,
    'picksMade', (select count(*) from public.draft_picks where draft_id = d.id),
    'autoTeams', to_jsonb(d.auto_teams),
    'startsAt', d.starts_at
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array['drafts', 'draft_picks', 'draft_queues'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end;
$$;

create policy drafts_member_read on public.drafts for select to authenticated
  using (public.is_league_member(public.season_league(season_id)));
create policy draft_picks_member_read on public.draft_picks for select to authenticated
  using (exists (select 1 from public.drafts d where d.id = draft_id));
-- Queues are private to the team.
create policy draft_queues_own_read on public.draft_queues for select to authenticated
  using (public.manages_team(team_id));

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.draft_team_positions(uuid, jsonb)',
    'public.draft_autopick_player(uuid, uuid)',
    'public.draft_settle(uuid)',
    'public.draft_apply_pick(uuid, text, uuid, boolean)',
    'public.draft_run_autos(uuid)',
    'public.draft_ensure(uuid)',
    'public.draft_begin(uuid)',
    'public.draft_require_admin(uuid)',
    'public.draft_tick_all()'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to service_role', fn);
  end loop;

  foreach fn in array array[
    'public.draft_team_at(uuid[], text, int)',
    'public.draft_rounds(jsonb)',
    'public.schedule_draft(uuid, timestamptz)',
    'public.set_draft_order(uuid, uuid[])',
    'public.start_draft(uuid)',
    'public.set_draft_autopilot(uuid, boolean)',
    'public.make_pick(uuid, int, text)',
    'public.commissioner_autopick(uuid, int)',
    'public.set_draft_queue(uuid, text[])',
    'public.pause_draft(uuid)',
    'public.resume_draft(uuid)',
    'public.undo_pick(uuid)',
    'public.draft_tick(uuid)',
    'public.draft_state(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated, service_role', fn);
  end loop;
end;
$$;

-- Live updates for the draft room (Supabase Realtime), where available.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.drafts, public.draft_picks;
  end if;
end;
$$;

-- In-database backstop: tick drafts every 5 seconds and leagues every 10
-- minutes, with no app URL needed. Skipped where pg_cron isn't available.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    begin
      create extension if not exists pg_cron;
      execute $cron$select cron.schedule('draft-tick', '5 seconds', 'select public.draft_tick_all()')$cron$;
      execute $cron$select cron.schedule('league-tick', '*/10 * * * *', 'select public.tick_all_leagues()')$cron$;
    exception when others then
      raise notice 'pg_cron not set up (%). Drafts still tick from the app.', sqlerrm;
    end;
  end if;
end;
$$;
