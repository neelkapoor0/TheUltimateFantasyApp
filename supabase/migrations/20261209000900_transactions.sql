-- =============================================================================
-- M4: free agents, waivers and trades.
--
-- Every rule is enforced here: roster limits, kickoff locks, waiver order,
-- waiver-coin budgets, the trade deadline and trade review. Processing is
-- lazy and idempotent: league_tick() runs whatever is due (waiver runs whose
-- time has passed, trades whose review ended), so leagues work even without a
-- scheduler; the jobs route calls the same functions.
--
-- Waiver coins are a fake in-app budget for bidding on players. Never money.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

-- The activity log: every add, drop, claim and trade.
create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references public.league_seasons (id) on delete cascade,
  kind text not null check (kind in ('add', 'drop', 'claim', 'trade', 'commissioner')),
  team_id uuid references public.teams (id) on delete cascade,
  other_team_id uuid references public.teams (id) on delete cascade,
  coins int check (coins is null or coins >= 0),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index transactions_season_idx on public.transactions (season_id, created_at desc);

create table public.transaction_items (
  transaction_id uuid not null references public.transactions (id) on delete cascade,
  player_id text not null references public.nfl_players (id) on update cascade,
  from_team_id uuid references public.teams (id) on delete cascade, -- null: from free agency
  to_team_id uuid references public.teams (id) on delete cascade,   -- null: dropped
  primary key (transaction_id, player_id)
);

-- A player on waivers clears at a scheduled waiver run (clears_at).
create table public.player_waivers (
  season_id uuid not null references public.league_seasons (id) on delete cascade,
  player_id text not null references public.nfl_players (id) on update cascade on delete cascade,
  clears_at timestamptz not null,
  reason text not null default 'dropped' check (reason in ('dropped', 'kickoff')),
  primary key (season_id, player_id)
);

create table public.waiver_claims (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references public.league_seasons (id) on delete cascade,
  team_id uuid not null references public.teams (id) on delete cascade,
  player_id text not null references public.nfl_players (id) on update cascade on delete cascade,
  drop_player_id text references public.nfl_players (id) on update cascade on delete cascade,
  bid int not null default 0 check (bid >= 0),
  rank int not null default 1,
  status text not null default 'pending' check (status in ('pending', 'won', 'lost', 'failed', 'cancelled')),
  result text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  processed_at timestamptz
);
create index waiver_claims_pending_idx on public.waiver_claims (season_id, status);
create unique index waiver_claims_one_pending on public.waiver_claims (team_id, player_id, coalesce(drop_player_id, '')) where status = 'pending';

-- One row per processed waiver run, so a run happens exactly once.
create table public.waiver_runs (
  season_id uuid not null references public.league_seasons (id) on delete cascade,
  run_at timestamptz not null,
  processed_at timestamptz not null default now(),
  awarded int not null default 0,
  primary key (season_id, run_at)
);

create table public.trades (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references public.league_seasons (id) on delete cascade,
  proposer_team_id uuid not null references public.teams (id) on delete cascade,
  receiver_team_id uuid not null references public.teams (id) on delete cascade,
  status text not null default 'proposed'
    check (status in ('proposed', 'in_review', 'completed', 'rejected', 'cancelled', 'countered', 'vetoed', 'failed')),
  note text check (note is null or char_length(note) <= 280),
  parent_trade_id uuid references public.trades (id) on delete set null,
  proposed_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  review_ends_at timestamptz,
  processed_at timestamptz,
  result text,
  check (proposer_team_id <> receiver_team_id)
);
create index trades_season_idx on public.trades (season_id, status);

create table public.trade_items (
  trade_id uuid not null references public.trades (id) on delete cascade,
  player_id text not null references public.nfl_players (id) on update cascade,
  from_team_id uuid not null references public.teams (id) on delete cascade,
  primary key (trade_id, player_id)
);

-- League-vote vetoes: one vote per team not in the trade.
create table public.trade_votes (
  trade_id uuid not null references public.trades (id) on delete cascade,
  team_id uuid not null references public.teams (id) on delete cascade,
  voted_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (trade_id, team_id)
);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- Does the signed-in user manage this team?
create or replace function public.manages_team(p_team uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.team_managers where team_id = p_team and user_id = auth.uid());
$$;

create or replace function public.manages_team_user(p_team uuid, p_user uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.team_managers where team_id = p_team and user_id = p_user);
$$;

-- Scheduled waiver runs in league time: the first after p_after, the last at or before p_before.
create or replace function public.next_waiver_run(p_settings jsonb, p_tz text, p_after timestamptz)
returns timestamptz
language sql stable set search_path = ''
as $$
  select min(t) from (
    select ((((p_after at time zone p_tz)::date + d) + make_interval(hours => (p_settings -> 'waivers' ->> 'runHour')::int)) at time zone p_tz) as t
      from generate_series(0, 8) as d
  ) runs
  where t > p_after
    and extract(dow from (t at time zone p_tz))::int in (select value::int from jsonb_array_elements_text(p_settings -> 'waivers' -> 'runDays'));
$$;

create or replace function public.prev_waiver_run(p_settings jsonb, p_tz text, p_before timestamptz)
returns timestamptz
language sql stable set search_path = ''
as $$
  select max(t) from (
    select ((((p_before at time zone p_tz)::date - d) + make_interval(hours => (p_settings -> 'waivers' ->> 'runHour')::int)) at time zone p_tz) as t
      from generate_series(0, 8) as d
  ) runs
  where t <= p_before
    and extract(dow from (t at time zone p_tz))::int in (select value::int from jsonb_array_elements_text(p_settings -> 'waivers' -> 'runDays'));
$$;

-- The season row + league time zone + current week for a team, checked for an open season.
create or replace function public.team_context(p_team uuid)
returns table (season_id uuid, league_id uuid, nfl_season int, phase public.season_phase, settings jsonb, time_zone text, week int)
language sql stable security definer set search_path = ''
as $$
  select s.id, s.league_id, s.season, s.phase, s.settings, l.time_zone, public.league_current_week(s.id)
    from public.teams t
    join public.league_seasons s on s.id = t.season_id
    join public.leagues l on l.id = s.league_id
   where t.id = p_team;
$$;

-- Is this player in a starting slot for the team this week, with his game under way?
create or replace function public.locked_starter(p_team uuid, p_player text, p_nfl_season int, p_week int)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.player_locked(p_player, p_nfl_season, p_week)
     and exists (select 1 from public.effective_lineup(p_team, p_week) e where e.player_id = p_player and e.slot not in ('BENCH', 'IR'));
$$;

-- Take a player off a team: roster row, this and future weeks' lineup rows.
-- Past weeks keep their saved lineups (so their scores stay right).
create or replace function public.remove_from_roster(p_team uuid, p_player text, p_week int)
returns void
language sql security definer set search_path = ''
as $$
  delete from public.roster_entries where team_id = p_team and player_id = p_player;
  delete from public.lineup_entries where team_id = p_team and player_id = p_player and week >= p_week;
$$;

-- A dropped player goes on waivers until the first run after the waiver period.
create or replace function public.put_on_waivers(p_season uuid, p_player text, p_settings jsonb, p_tz text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_hours int := coalesce((p_settings -> 'waivers' ->> 'waiverPeriodHours')::int, 0);
begin
  if v_hours <= 0 then
    return;
  end if;
  insert into public.player_waivers (season_id, player_id, clears_at, reason)
  values (p_season, p_player, public.next_waiver_run(p_settings, p_tz, now() + make_interval(hours => v_hours)), 'dropped')
  on conflict (season_id, player_id) do update set clears_at = greatest(public.player_waivers.clears_at, excluded.clears_at), reason = 'dropped';
end;
$$;

create or replace function public.log_transaction(p_season uuid, p_kind text, p_team uuid, p_other uuid, p_coins int, p_actor uuid, p_items jsonb)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into public.transactions (season_id, kind, team_id, other_team_id, coins, created_by)
  values (p_season, p_kind, p_team, p_other, p_coins, p_actor)
  returning id into v_id;
  insert into public.transaction_items (transaction_id, player_id, from_team_id, to_team_id)
  select v_id, i ->> 'player', nullif(i ->> 'from', '')::uuid, nullif(i ->> 'to', '')::uuid
    from jsonb_array_elements(p_items) i;
  return v_id;
end;
$$;

-- Shared checks for changing a roster as its manager.
create or replace function public.require_roster_move(p_team uuid, p_actor uuid)
returns void
language plpgsql stable security definer set search_path = ''
as $$
declare
  v record;
begin
  select * into v from public.team_context(p_team);
  if v.season_id is null then
    raise exception 'Team not found.' using errcode = 'P0002';
  end if;
  if not (public.manages_team_user(p_team, p_actor) or public.is_league_admin_user(v.league_id, p_actor)) then
    raise exception 'You can only change your own roster.' using errcode = '42501';
  end if;
  if v.phase not in ('regular', 'playoffs') then
    raise exception 'Roster moves open after the draft.' using errcode = '55000';
  end if;
  if exists (select 1 from public.leagues where id = v.league_id and status <> 'active') then
    raise exception 'This league is archived.' using errcode = '55000';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Free agency
-- ---------------------------------------------------------------------------

create or replace function public.add_free_agent(p_team uuid, p_add text, p_drop text default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v record;
  v_tx uuid;
  v_items jsonb;
begin
  perform public.require_roster_move(p_team, auth.uid());
  select * into v from public.team_context(p_team);
  perform 1 from public.teams where id = p_team for update;

  if not exists (select 1 from public.nfl_players where id = p_add) then
    raise exception 'Player not found.' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.roster_entries where season_id = v.season_id and player_id = p_add) then
    raise exception 'That player is already on a team.' using errcode = '23505';
  end if;
  if exists (select 1 from public.player_waivers where season_id = v.season_id and player_id = p_add) then
    raise exception 'That player is on waivers. Put in a claim instead.' using errcode = '55000';
  end if;
  if coalesce((v.settings -> 'waivers' ->> 'lockAfterKickoff')::boolean, false) and public.player_locked(p_add, v.nfl_season, v.week) then
    raise exception 'His game has started, so he''s on waivers until the next run. Put in a claim instead.' using errcode = '55000';
  end if;
  if p_drop is not null then
    if not exists (select 1 from public.roster_entries where team_id = p_team and player_id = p_drop) then
      raise exception 'The player to drop isn''t on this team.' using errcode = '22023';
    end if;
    if public.locked_starter(p_team, p_drop, v.nfl_season, v.week) then
      raise exception 'That player is locked in this week''s lineup.' using errcode = '55000';
    end if;
  end if;
  if (select count(*) from public.roster_entries where team_id = p_team) - (case when p_drop is null then 0 else 1 end) >= public.roster_limit(v.settings) then
    raise exception 'Your roster is full. Pick someone to drop.' using errcode = '54000';
  end if;

  v_items := jsonb_build_array(jsonb_build_object('player', p_add, 'to', p_team));
  if p_drop is not null then
    perform public.remove_from_roster(p_team, p_drop, v.week);
    perform public.put_on_waivers(v.season_id, p_drop, v.settings, v.time_zone);
    v_items := v_items || jsonb_build_object('player', p_drop, 'from', p_team);
  end if;
  insert into public.roster_entries (season_id, team_id, player_id, acquired_via)
  values (v.season_id, p_team, p_add, 'free_agent');
  -- Claims on a player who's now gone can't win.
  update public.waiver_claims set status = 'failed', result = 'That player is no longer available.', processed_at = now()
   where season_id = v.season_id and status = 'pending' and (player_id = p_add or (drop_player_id = p_drop and team_id = p_team));
  v_tx := public.log_transaction(v.season_id, 'add', p_team, null, null, auth.uid(), v_items);
  return v_tx;
end;
$$;

create or replace function public.drop_player(p_team uuid, p_player text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v record;
begin
  perform public.require_roster_move(p_team, auth.uid());
  select * into v from public.team_context(p_team);
  perform 1 from public.teams where id = p_team for update;
  if not exists (select 1 from public.roster_entries where team_id = p_team and player_id = p_player) then
    raise exception 'That player isn''t on this team.' using errcode = '22023';
  end if;
  if public.locked_starter(p_team, p_player, v.nfl_season, v.week) then
    raise exception 'That player is locked in this week''s lineup.' using errcode = '55000';
  end if;
  perform public.remove_from_roster(p_team, p_player, v.week);
  perform public.put_on_waivers(v.season_id, p_player, v.settings, v.time_zone);
  update public.waiver_claims set status = 'failed', result = 'The player to drop is no longer on the team.', processed_at = now()
   where team_id = p_team and status = 'pending' and drop_player_id = p_player;
  return public.log_transaction(v.season_id, 'drop', p_team, null, null, auth.uid(), jsonb_build_array(jsonb_build_object('player', p_player, 'from', p_team)));
end;
$$;

-- ---------------------------------------------------------------------------
-- Waiver claims
-- ---------------------------------------------------------------------------

create or replace function public.submit_claim(p_team uuid, p_add text, p_drop text default null, p_bid int default 0)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v record;
  v_id uuid;
  v_coins int;
  v_faab boolean;
begin
  perform public.require_roster_move(p_team, auth.uid());
  select * into v from public.team_context(p_team);
  v_faab := v.settings -> 'waivers' ->> 'type' = 'faab';

  if exists (select 1 from public.roster_entries where season_id = v.season_id and player_id = p_add) then
    raise exception 'That player is already on a team.' using errcode = '23505';
  end if;
  if not exists (select 1 from public.player_waivers where season_id = v.season_id and player_id = p_add) then
    if coalesce((v.settings -> 'waivers' ->> 'lockAfterKickoff')::boolean, false) and public.player_locked(p_add, v.nfl_season, v.week) then
      -- Game under way: he's on waivers until the next run.
      insert into public.player_waivers (season_id, player_id, clears_at, reason)
      values (v.season_id, p_add, public.next_waiver_run(v.settings, v.time_zone, now()), 'kickoff')
      on conflict do nothing;
    else
      raise exception 'That player is a free agent. Add him right away instead.' using errcode = '55000';
    end if;
  end if;
  if p_drop is not null and not exists (select 1 from public.roster_entries where team_id = p_team and player_id = p_drop) then
    raise exception 'The player to drop isn''t on this team.' using errcode = '22023';
  end if;
  if p_drop is null and (select count(*) from public.roster_entries where team_id = p_team) >= public.roster_limit(v.settings) then
    raise exception 'Your roster is full. Pick someone to drop if the claim wins.' using errcode = '54000';
  end if;

  if v_faab then
    select waiver_coins_remaining into v_coins from public.teams where id = p_team;
    if p_bid is null or p_bid < 0 or p_bid > v_coins then
      raise exception 'Bid between 0 and your % waiver coins.', v_coins using errcode = '22023';
    end if;
    if p_bid = 0 and not coalesce((v.settings -> 'waivers' ->> 'allowZeroBids')::boolean, true) then
      raise exception 'This league needs a bid of at least 1 waiver coin.' using errcode = '22023';
    end if;
  elsif coalesce(p_bid, 0) <> 0 then
    raise exception 'This league uses waiver priority, not bids.' using errcode = '22023';
  end if;
  if (select count(*) from public.waiver_claims where team_id = p_team and status = 'pending') >= 25 then
    raise exception 'That''s a lot of claims. Cancel one before adding another.' using errcode = '54000';
  end if;
  if exists (select 1 from public.waiver_claims where team_id = p_team and player_id = p_add and coalesce(drop_player_id, '') = coalesce(p_drop, '') and status = 'pending') then
    raise exception 'You already have that claim in.' using errcode = '23505';
  end if;

  insert into public.waiver_claims (season_id, team_id, player_id, drop_player_id, bid, rank, created_by)
  values (v.season_id, p_team, p_add, p_drop, case when v_faab then p_bid else 0 end,
          coalesce((select max(rank) from public.waiver_claims where team_id = p_team and status = 'pending'), 0) + 1,
          auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.cancel_claim(p_claim uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_team uuid;
begin
  select team_id into v_team from public.waiver_claims where id = p_claim and status = 'pending';
  if v_team is null or not public.manages_team(v_team) then
    raise exception 'Claim not found.' using errcode = 'P0002';
  end if;
  update public.waiver_claims set status = 'cancelled', processed_at = now() where id = p_claim;
end;
$$;

-- p_claims: this team's pending claim ids, most wanted first.
create or replace function public.reorder_claims(p_team uuid, p_claims uuid[])
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.manages_team(p_team) then
    raise exception 'You can only reorder your own claims.' using errcode = '42501';
  end if;
  update public.waiver_claims c set rank = o.ord
    from unnest(p_claims) with ordinality as o(id, ord)
   where c.id = o.id and c.team_id = p_team and c.status = 'pending';
end;
$$;

-- Why a claim can't win right now (null = it can).
create or replace function public.claim_problem(p_claim public.waiver_claims, p_settings jsonb, p_nfl_season int, p_week int)
returns text
language plpgsql stable security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.roster_entries where season_id = p_claim.season_id and player_id = p_claim.player_id) then
    return 'lost';
  end if;
  if p_claim.drop_player_id is not null then
    if not exists (select 1 from public.roster_entries where team_id = p_claim.team_id and player_id = p_claim.drop_player_id) then
      return 'The player to drop is no longer on the team.';
    end if;
    if public.locked_starter(p_claim.team_id, p_claim.drop_player_id, p_nfl_season, p_week) then
      return 'The player to drop was locked in this week''s lineup.';
    end if;
  end if;
  if (select count(*) from public.roster_entries where team_id = p_claim.team_id)
     - (case when p_claim.drop_player_id is null then 0 else 1 end) >= public.roster_limit(p_settings) then
    return 'The roster was full.';
  end if;
  if p_claim.bid > (select waiver_coins_remaining from public.teams where id = p_claim.team_id) then
    return 'Not enough waiver coins left.';
  end if;
  return null;
end;
$$;

-- Process every claim on players that clear by p_run_at. Rolling: best
-- priority wins and moves to last. Bidding: highest bid wins, ties go to
-- priority, and coins are spent. Returns how many claims won.
create or replace function public.process_waivers(p_season uuid, p_run_at timestamptz)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_season public.league_seasons;
  v_tz text;
  v_week int;
  v_faab boolean;
  v_claim public.waiver_claims;
  v_problem text;
  v_prio int;
  v_teams int;
  v_awarded int := 0;
  v_items jsonb;
begin
  select * into v_season from public.league_seasons where id = p_season;
  select time_zone into v_tz from public.leagues where id = v_season.league_id;
  v_week := public.league_current_week(p_season);
  v_faab := v_season.settings -> 'waivers' ->> 'type' = 'faab';
  select count(*) into v_teams from public.teams where season_id = p_season;

  loop
    select c.* into v_claim
      from public.waiver_claims c
      join public.teams t on t.id = c.team_id
     where c.season_id = p_season and c.status = 'pending'
       and exists (select 1 from public.player_waivers w where w.season_id = p_season and w.player_id = c.player_id and w.clears_at <= p_run_at)
     order by (case when v_faab then c.bid else 0 end) desc, t.waiver_priority, c.rank, c.created_at
     limit 1;
    exit when not found;

    v_problem := public.claim_problem(v_claim, v_season.settings, v_season.season, v_week);
    if v_problem = 'lost' then
      update public.waiver_claims set status = 'lost', result = 'Another team won this claim.', processed_at = now() where id = v_claim.id;
    elsif v_problem is not null then
      update public.waiver_claims set status = 'failed', result = v_problem, processed_at = now() where id = v_claim.id;
    else
      v_items := jsonb_build_array(jsonb_build_object('player', v_claim.player_id, 'to', v_claim.team_id));
      if v_claim.drop_player_id is not null then
        perform public.remove_from_roster(v_claim.team_id, v_claim.drop_player_id, v_week);
        perform public.put_on_waivers(p_season, v_claim.drop_player_id, v_season.settings, v_tz);
        v_items := v_items || jsonb_build_object('player', v_claim.drop_player_id, 'from', v_claim.team_id);
      end if;
      insert into public.roster_entries (season_id, team_id, player_id, acquired_via)
      values (p_season, v_claim.team_id, v_claim.player_id, 'waiver');
      update public.waiver_claims set status = 'won', processed_at = now(), result = null where id = v_claim.id;
      if v_faab then
        update public.teams set waiver_coins_remaining = waiver_coins_remaining - v_claim.bid where id = v_claim.team_id;
      else
        select waiver_priority into v_prio from public.teams where id = v_claim.team_id;
        update public.teams set waiver_priority = waiver_priority - 1 where season_id = p_season and waiver_priority > v_prio;
        update public.teams set waiver_priority = v_teams where id = v_claim.team_id;
      end if;
      perform public.log_transaction(p_season, 'claim', v_claim.team_id, null, case when v_faab then v_claim.bid end, v_claim.created_by, v_items);
      v_awarded := v_awarded + 1;
    end if;
  end loop;

  delete from public.player_waivers where season_id = p_season and clears_at <= p_run_at;
  return v_awarded;
end;
$$;

-- Run the most recent scheduled waiver run if it hasn't happened yet.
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
  select * into v_season from public.league_seasons where id = p_season for update;
  if v_season.id is null or v_season.phase not in ('regular', 'playoffs') then
    return 0;
  end if;
  select time_zone into v_tz from public.leagues where id = v_season.league_id;
  v_run := public.prev_waiver_run(v_season.settings, v_tz, now());
  if v_run is null or exists (select 1 from public.waiver_runs where season_id = p_season and run_at = v_run) then
    return 0;
  end if;
  v_awarded := public.process_waivers(p_season, v_run);
  insert into public.waiver_runs (season_id, run_at, awarded) values (p_season, v_run, v_awarded);
  return v_awarded;
end;
$$;

-- Commissioner "run waivers now": processes as if the next scheduled run were now.
create or replace function public.commissioner_run_waivers(p_season uuid)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_season public.league_seasons;
  v_tz text;
  v_run timestamptz;
  v_awarded int;
begin
  select * into v_season from public.league_seasons where id = p_season for update;
  if v_season.id is null or not public.is_league_admin(v_season.league_id) then
    raise exception 'Only commissioners can run waivers early.' using errcode = '42501';
  end if;
  if v_season.phase not in ('regular', 'playoffs') then
    raise exception 'Waivers run after the draft.' using errcode = '55000';
  end if;
  select time_zone into v_tz from public.leagues where id = v_season.league_id;
  v_run := public.next_waiver_run(v_season.settings, v_tz, now());
  v_awarded := public.process_waivers(p_season, v_run);
  insert into public.waiver_runs (season_id, run_at, awarded) values (p_season, v_run, v_awarded)
  on conflict (season_id, run_at) do update set awarded = public.waiver_runs.awarded + excluded.awarded, processed_at = now();
  return v_awarded;
end;
$$;

-- Commissioner: reset rolling priority to reverse standings order (worst record first).
create or replace function public.commissioner_set_waiver_order(p_season uuid, p_teams uuid[])
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_league_admin(public.season_league(p_season)) then
    raise exception 'Only commissioners can change waiver order.' using errcode = '42501';
  end if;
  if (select count(*) from public.teams where season_id = p_season) <> coalesce(array_length(p_teams, 1), 0)
     or (select count(distinct x) from unnest(p_teams) as x) <> coalesce(array_length(p_teams, 1), 0)
     or exists (select 1 from unnest(p_teams) as x(tid) where not exists (select 1 from public.teams t where t.id = x.tid and t.season_id = p_season)) then
    raise exception 'List every team in the league once.' using errcode = '22023';
  end if;
  update public.teams t set waiver_priority = o.ord
    from unnest(p_teams) with ordinality as o(id, ord)
   where t.id = o.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Trades
-- ---------------------------------------------------------------------------

create or replace function public.trade_deadline_passed(p_settings jsonb, p_week int)
returns boolean
language sql immutable set search_path = ''
as $$
  select (p_settings -> 'trades' ->> 'deadlineWeek') is not null and p_week > (p_settings -> 'trades' ->> 'deadlineWeek')::int;
$$;

-- Service only (the server checks the note with the word filter first).
create or replace function public.propose_trade(
  p_actor uuid, p_from_team uuid, p_to_team uuid, p_give text[], p_get text[], p_note text default null, p_parent uuid default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v record;
  v_parent public.trades;
  v_id uuid;
begin
  select * into v from public.team_context(p_from_team);
  if v.season_id is null then
    raise exception 'Team not found.' using errcode = 'P0002';
  end if;
  if not public.manages_team_user(p_from_team, p_actor) then
    raise exception 'You can only trade from your own team.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.teams where id = p_to_team and season_id = v.season_id) or p_to_team = p_from_team then
    raise exception 'Pick another team in this league.' using errcode = '22023';
  end if;
  if v.phase not in ('regular', 'playoffs') then
    raise exception 'Trades open after the draft.' using errcode = '55000';
  end if;
  if public.trade_deadline_passed(v.settings, v.week) then
    raise exception 'The trade deadline has passed.' using errcode = '55000';
  end if;
  if coalesce(array_length(p_give, 1), 0) + coalesce(array_length(p_get, 1), 0) = 0 then
    raise exception 'Add at least one player to the trade.' using errcode = '22023';
  end if;
  if coalesce(array_length(p_give, 1), 0) > 10 or coalesce(array_length(p_get, 1), 0) > 10 then
    raise exception 'Up to 10 players per side.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(coalesce(p_give, '{}')) g where not exists (select 1 from public.roster_entries r where r.team_id = p_from_team and r.player_id = g))
     or exists (select 1 from unnest(coalesce(p_get, '{}')) g where not exists (select 1 from public.roster_entries r where r.team_id = p_to_team and r.player_id = g)) then
    raise exception 'Every player in the trade has to be on one of the two teams.' using errcode = '22023';
  end if;
  if p_note is not null and char_length(p_note) > 280 then
    raise exception 'Keep the note under 280 characters.' using errcode = '22023';
  end if;
  if (select count(*) from public.trades where proposer_team_id = p_from_team and status = 'proposed') >= 10 then
    raise exception 'You have 10 offers out already. Cancel one first.' using errcode = '54000';
  end if;

  if p_parent is not null then
    select * into v_parent from public.trades where id = p_parent for update;
    if v_parent.id is null or v_parent.status <> 'proposed' or v_parent.receiver_team_id <> p_from_team or v_parent.proposer_team_id <> p_to_team then
      raise exception 'That offer can''t be countered anymore.' using errcode = '55000';
    end if;
    update public.trades set status = 'countered', responded_at = now() where id = p_parent;
  end if;

  insert into public.trades (season_id, proposer_team_id, receiver_team_id, note, parent_trade_id, proposed_by)
  values (v.season_id, p_from_team, p_to_team, nullif(btrim(p_note), ''), p_parent, p_actor)
  returning id into v_id;
  insert into public.trade_items (trade_id, player_id, from_team_id)
  select v_id, g, p_from_team from unnest(coalesce(p_give, '{}')) g
  union all
  select v_id, g, p_to_team from unnest(coalesce(p_get, '{}')) g;
  return v_id;
end;
$$;

-- Carry out an accepted trade. Returns null when done, 'deferred' when a
-- player's game is under way (it waits until the week turns), or a reason.
create or replace function public.execute_trade(p_trade uuid)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_trade public.trades;
  v_season public.league_seasons;
  v_week int;
  v_limit int;
  v_items jsonb;
  r record;
begin
  select * into v_trade from public.trades where id = p_trade for update;
  select * into v_season from public.league_seasons where id = v_trade.season_id;
  v_week := public.league_current_week(v_trade.season_id);
  v_limit := public.roster_limit(v_season.settings);

  if exists (select 1 from public.trade_items i where i.trade_id = p_trade
              and not exists (select 1 from public.roster_entries re where re.team_id = i.from_team_id and re.player_id = i.player_id)) then
    update public.trades set status = 'failed', processed_at = now(), result = 'A player in this trade is no longer on that team.' where id = p_trade;
    return 'A player in this trade is no longer on that team.';
  end if;
  if exists (select 1 from public.trade_items i where i.trade_id = p_trade and public.locked_starter(i.from_team_id, i.player_id, v_season.season, v_week)) then
    return 'deferred';
  end if;
  for r in
    select t.id, t.name,
           (select count(*) from public.roster_entries re where re.team_id = t.id)
           - (select count(*) from public.trade_items i where i.trade_id = p_trade and i.from_team_id = t.id)
           + (select count(*) from public.trade_items i where i.trade_id = p_trade and i.from_team_id <> t.id) as after
      from public.teams t where t.id in (v_trade.proposer_team_id, v_trade.receiver_team_id)
  loop
    if r.after > v_limit then
      update public.trades set status = 'failed', processed_at = now(),
             result = format('%s would have too many players. They need to drop someone first.', r.name)
       where id = p_trade;
      return format('%s would have too many players. They need to drop someone first.', r.name);
    end if;
  end loop;

  v_items := '[]'::jsonb;
  for r in select i.player_id, i.from_team_id,
                  case when i.from_team_id = v_trade.proposer_team_id then v_trade.receiver_team_id else v_trade.proposer_team_id end as to_team
             from public.trade_items i where i.trade_id = p_trade
  loop
    delete from public.lineup_entries where team_id = r.from_team_id and player_id = r.player_id and week >= v_week;
    update public.roster_entries set team_id = r.to_team, acquired_via = 'trade', acquired_at = now()
     where season_id = v_trade.season_id and player_id = r.player_id;
    v_items := v_items || jsonb_build_object('player', r.player_id, 'from', r.from_team_id, 'to', r.to_team);
  end loop;

  update public.trades set status = 'completed', processed_at = now(), result = null where id = p_trade;
  perform public.log_transaction(v_trade.season_id, 'trade', v_trade.proposer_team_id, v_trade.receiver_team_id, null, v_trade.proposed_by, v_items);
  return null;
end;
$$;

create or replace function public.respond_trade(p_trade uuid, p_accept boolean)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_trade public.trades;
  v_season public.league_seasons;
  v_hours int;
begin
  select * into v_trade from public.trades where id = p_trade for update;
  if v_trade.id is null or not public.manages_team(v_trade.receiver_team_id) then
    raise exception 'Trade not found.' using errcode = 'P0002';
  end if;
  if v_trade.status <> 'proposed' then
    raise exception 'This offer has already been answered.' using errcode = '55000';
  end if;
  if not p_accept then
    update public.trades set status = 'rejected', responded_at = now() where id = p_trade;
    return 'rejected';
  end if;
  select * into v_season from public.league_seasons where id = v_trade.season_id;
  if public.trade_deadline_passed(v_season.settings, public.league_current_week(v_season.id)) then
    raise exception 'The trade deadline has passed.' using errcode = '55000';
  end if;
  v_hours := coalesce((v_season.settings -> 'trades' ->> 'reviewHours')::int, 0);
  update public.trades set status = 'in_review', responded_at = now(), review_ends_at = now() + make_interval(hours => v_hours) where id = p_trade;
  if v_hours = 0 then
    return coalesce(public.execute_trade(p_trade), 'completed');
  end if;
  return 'in_review';
end;
$$;

create or replace function public.cancel_trade(p_trade uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_trade public.trades;
begin
  select * into v_trade from public.trades where id = p_trade for update;
  if v_trade.id is null or not public.manages_team(v_trade.proposer_team_id) then
    raise exception 'Trade not found.' using errcode = 'P0002';
  end if;
  if v_trade.status <> 'proposed' then
    raise exception 'Only offers that haven''t been answered can be withdrawn.' using errcode = '55000';
  end if;
  update public.trades set status = 'cancelled', responded_at = now() where id = p_trade;
end;
$$;

create or replace function public.vote_trade(p_trade uuid)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_trade public.trades;
  v_season public.league_seasons;
  v_team uuid;
  v_votes int;
begin
  select * into v_trade from public.trades where id = p_trade for update;
  if v_trade.id is null then
    raise exception 'Trade not found.' using errcode = 'P0002';
  end if;
  select * into v_season from public.league_seasons where id = v_trade.season_id;
  if v_season.settings -> 'trades' ->> 'vetoMode' <> 'league_vote' then
    raise exception 'This league doesn''t vote on trades.' using errcode = '55000';
  end if;
  if v_trade.status <> 'in_review' then
    raise exception 'Voting is closed for this trade.' using errcode = '55000';
  end if;
  select tm.team_id into v_team from public.team_managers tm where tm.season_id = v_trade.season_id and tm.user_id = auth.uid();
  if v_team is null then
    raise exception 'Only managers in this league can vote.' using errcode = '42501';
  end if;
  if v_team in (v_trade.proposer_team_id, v_trade.receiver_team_id) then
    raise exception 'You can''t vote on your own trade.' using errcode = '42501';
  end if;
  insert into public.trade_votes (trade_id, team_id, voted_by) values (p_trade, v_team, auth.uid())
  on conflict do nothing;
  select count(*) into v_votes from public.trade_votes where trade_id = p_trade;
  if v_votes >= coalesce((v_season.settings -> 'trades' ->> 'vetoVotesRequired')::int, 1000) then
    update public.trades set status = 'vetoed', processed_at = now(), result = 'Vetoed by league vote.' where id = p_trade;
  end if;
  return v_votes;
end;
$$;

-- Commissioner: approve (process now) or veto a trade in review. Not for
-- trades involving the commissioner's own team.
create or replace function public.commissioner_review_trade(p_trade uuid, p_approve boolean)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_trade public.trades;
  v_league uuid;
  v_result text;
begin
  select * into v_trade from public.trades where id = p_trade for update;
  v_league := public.season_league(v_trade.season_id);
  if v_trade.id is null or not public.is_league_admin(v_league) then
    raise exception 'Only commissioners can review trades.' using errcode = '42501';
  end if;
  if public.manages_team(v_trade.proposer_team_id) or public.manages_team(v_trade.receiver_team_id) then
    raise exception 'Another commissioner has to review a trade you''re in.' using errcode = '42501';
  end if;
  if v_trade.status <> 'in_review' then
    raise exception 'This trade isn''t waiting for review.' using errcode = '55000';
  end if;
  if not p_approve then
    update public.trades set status = 'vetoed', processed_at = now(), result = 'Vetoed by the commissioner.' where id = p_trade;
    return 'vetoed';
  end if;
  v_result := public.execute_trade(p_trade);
  if v_result = 'deferred' then
    update public.trades set review_ends_at = now() where id = p_trade;
    return 'deferred';
  end if;
  return coalesce(v_result, 'completed');
end;
$$;

create or replace function public.process_due_trades(p_season uuid)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  r record;
  v_done int := 0;
begin
  for r in
    select id from public.trades
     where season_id = p_season and status = 'in_review' and review_ends_at <= now()
     order by review_ends_at
     for update skip locked
  loop
    if public.execute_trade(r.id) is null then
      v_done := v_done + 1;
    end if;
  end loop;
  return v_done;
end;
$$;

-- Everything due in a league: waiver runs and trades past review. Safe to
-- call on any page load; does nothing when nothing is due.
create or replace function public.league_tick(p_season uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_waivers int;
  v_trades int;
begin
  if auth.uid() is not null and not public.is_league_member(public.season_league(p_season)) then
    raise exception 'League not found.' using errcode = 'P0002';
  end if;
  v_waivers := public.run_due_waivers(p_season);
  v_trades := public.process_due_trades(p_season);
  return jsonb_build_object('waivers', v_waivers, 'trades', v_trades);
end;
$$;

-- Service: tick every active league (the jobs route).
create or replace function public.tick_all_leagues()
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  r record;
  n int := 0;
begin
  for r in
    select s.id from public.league_seasons s join public.leagues l on l.current_season_id = s.id
     where l.status = 'active' and s.phase in ('regular', 'playoffs')
  loop
    perform public.league_tick(r.id);
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array['transactions', 'transaction_items', 'player_waivers', 'waiver_claims', 'waiver_runs', 'trades', 'trade_items', 'trade_votes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end;
$$;

create policy transactions_member_read on public.transactions for select to authenticated
  using (public.is_league_member(public.season_league(season_id)));
create policy transaction_items_member_read on public.transaction_items for select to authenticated
  using (exists (select 1 from public.transactions x where x.id = transaction_id));
create policy player_waivers_member_read on public.player_waivers for select to authenticated
  using (public.is_league_member(public.season_league(season_id)));
create policy waiver_runs_member_read on public.waiver_runs for select to authenticated
  using (public.is_league_member(public.season_league(season_id)));
-- Claims are private to the team that made them.
create policy waiver_claims_own_read on public.waiver_claims for select to authenticated
  using (public.manages_team(team_id));
-- Open offers are between the two teams; once accepted, the league sees them (to vote).
create policy trades_read on public.trades for select to authenticated
  using (
    public.is_league_member(public.season_league(season_id))
    and (status in ('in_review', 'completed', 'vetoed') or public.manages_team(proposer_team_id) or public.manages_team(receiver_team_id))
  );
create policy trade_items_read on public.trade_items for select to authenticated
  using (exists (select 1 from public.trades x where x.id = trade_id));
create policy trade_votes_read on public.trade_votes for select to authenticated
  using (exists (select 1 from public.trades x where x.id = trade_id));

-- Internal helpers: not callable by users.
do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.manages_team_user(uuid, uuid)',
    'public.team_context(uuid)',
    'public.locked_starter(uuid, text, int, int)',
    'public.remove_from_roster(uuid, text, int)',
    'public.put_on_waivers(uuid, text, jsonb, text)',
    'public.log_transaction(uuid, text, uuid, uuid, int, uuid, jsonb)',
    'public.require_roster_move(uuid, uuid)',
    'public.claim_problem(public.waiver_claims, jsonb, int, int)',
    'public.process_waivers(uuid, timestamptz)',
    'public.run_due_waivers(uuid)',
    'public.execute_trade(uuid)',
    'public.process_due_trades(uuid)',
    'public.propose_trade(uuid, uuid, uuid, text[], text[], text, uuid)',
    'public.tick_all_leagues()'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to service_role', fn);
  end loop;

  foreach fn in array array[
    'public.manages_team(uuid)',
    'public.next_waiver_run(jsonb, text, timestamptz)',
    'public.prev_waiver_run(jsonb, text, timestamptz)',
    'public.trade_deadline_passed(jsonb, int)',
    'public.add_free_agent(uuid, text, text)',
    'public.drop_player(uuid, text)',
    'public.submit_claim(uuid, text, text, int)',
    'public.cancel_claim(uuid)',
    'public.reorder_claims(uuid, uuid[])',
    'public.commissioner_run_waivers(uuid)',
    'public.commissioner_set_waiver_order(uuid, uuid[])',
    'public.respond_trade(uuid, boolean)',
    'public.cancel_trade(uuid)',
    'public.vote_trade(uuid)',
    'public.commissioner_review_trade(uuid, boolean)',
    'public.league_tick(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated, service_role', fn);
  end loop;
end;
$$;
