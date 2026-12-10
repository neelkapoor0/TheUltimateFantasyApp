-- =============================================================================
-- Draft pacing. Bots (teams with no manager, or on autopilot) used to pick
-- instantly, so a human was back on the clock non-stop. Now every pick runs
-- on a deadline: humans get the pick timer, bots a short "thinking" clock
-- (bot_seconds, default 2s), so you can watch the board fill. A manager can
-- skip the wait with sim_to_my_pick when everyone ahead of them is a bot.
--
-- The draft room polls draft_snapshot: clock plus any new picks, in one call.
-- =============================================================================

alter table public.drafts add column bot_seconds int not null default 2 check (bot_seconds between 0 and 30);

-- A bot pick: a team nobody manages, or one on autopilot.
create or replace function public.draft_is_bot(p_auto_teams uuid[], p_team uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_team = any (p_auto_teams) or not exists (select 1 from public.team_managers where team_id = p_team);
$$;

-- Move the clock to the next team with room (skipping full rosters), or finish.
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
         pick_deadline = case when d.mode = 'live' then now() + make_interval(secs =>
           case when public.draft_is_bot(d.auto_teams, v_team) then d.bot_seconds else d.pick_seconds end) end
   where id = p_draft;
end;
$$;

-- Make every pick whose deadline has passed. A human who runs out the clock
-- goes on autopilot (if the league allows it); bots just pick.
create or replace function public.draft_run_autos(p_draft uuid)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  d public.drafts;
  v_team uuid;
  v_player text;
  v_away boolean;
  v_made int := 0;
begin
  for i in 1..1000 loop
    select * into d from public.drafts where id = p_draft;
    exit when d.status <> 'live' or d.mode <> 'live';
    exit when d.pick_deadline is null or d.pick_deadline > now();
    v_team := public.draft_team_at(d.team_order, d.type, d.current_pick);
    exit when v_team is null;
    if not public.draft_is_bot(d.auto_teams, v_team) then
      select coalesce((s.settings -> 'draft' ->> 'autopickWhenAway')::boolean, true) into v_away
        from public.league_seasons s where s.id = d.season_id;
      if v_away then
        update public.drafts set auto_teams = array_append(auto_teams, v_team) where id = p_draft;
      end if;
    end if;
    v_player := public.draft_autopick_player(p_draft, v_team);
    if v_player is null then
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

-- Start: as before, plus the bot clock (settings.draft.botSeconds, default 2).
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
  if coalesce(array_length(d.team_order, 1), 0) <> array_length(v_teams, 1)
     or exists (select 1 from unnest(d.team_order) t where not (t = any (v_teams))) then
    d.team_order := v_teams;
  end if;
  update public.drafts
     set status = 'live',
         type = coalesce(v_settings -> 'draft' ->> 'type', 'snake'),
         mode = coalesce(v_settings -> 'draft' ->> 'mode', 'live'),
         pick_seconds = coalesce((v_settings -> 'draft' ->> 'pickSeconds')::int, 90),
         bot_seconds = least(30, greatest(0, coalesce((v_settings -> 'draft' ->> 'botSeconds')::int, 2))),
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

-- Autopilot on: if it's your pick, the bot clock takes over. Off: a fresh
-- pick clock if you come back with little or no time left.
create or replace function public.set_draft_autopilot(p_team uuid, p_on boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_season uuid := (select season_id from public.teams where id = p_team);
  d public.drafts;
  v_on_clock boolean;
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
  v_on_clock := d.status = 'live' and d.mode = 'live' and public.draft_team_at(d.team_order, d.type, d.current_pick) = p_team;
  if v_on_clock and p_on then
    update public.drafts set pick_deadline = least(pick_deadline, now() + make_interval(secs => d.bot_seconds)) where id = d.id;
  elsif v_on_clock and not p_on and d.pick_deadline <= now() + make_interval(secs => d.bot_seconds) then
    update public.drafts set pick_deadline = now() + make_interval(secs => d.pick_seconds) where id = d.id;
  end if;
  if p_on and d.status = 'live' then
    perform public.draft_run_autos(d.id);
  end if;
end;
$$;

-- Skip the wait: make every bot pick until it's the caller's turn (or the
-- draft ends). Only when every team picking before then is a bot.
create or replace function public.sim_to_my_pick(p_season uuid)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  d public.drafts;
  v_mine uuid;
  v_team uuid;
  v_player text;
  v_made int := 0;
begin
  select t.id into v_mine from public.teams t
   where t.season_id = p_season and public.manages_team(t.id)
   limit 1;
  if v_mine is null then
    raise exception 'Only managers can skip ahead.' using errcode = '42501';
  end if;
  select * into d from public.drafts where season_id = p_season for update;
  if d.id is null or d.status <> 'live' or d.mode <> 'live' then
    raise exception 'The draft isn''t live right now.' using errcode = '55000';
  end if;
  -- Everyone between now and your next pick must be a bot.
  for k in d.current_pick .. d.rounds * coalesce(array_length(d.team_order, 1), 0) loop
    v_team := public.draft_team_at(d.team_order, d.type, k);
    exit when v_team = v_mine;
    if not public.draft_is_bot(d.auto_teams, v_team) then
      raise exception 'A real manager picks before you, so you''ll have to wait.' using errcode = '55000';
    end if;
  end loop;
  for i in 1..1000 loop
    select * into d from public.drafts where id = d.id;
    exit when d.status <> 'live';
    v_team := public.draft_team_at(d.team_order, d.type, d.current_pick);
    exit when v_team = v_mine or not public.draft_is_bot(d.auto_teams, v_team);
    v_player := public.draft_autopick_player(d.id, v_team);
    if v_player is null then
      update public.drafts set current_pick = current_pick + 1 where id = d.id;
      perform public.draft_settle(d.id);
    else
      perform public.draft_apply_pick(d.id, v_player, null, true);
      v_made := v_made + 1;
    end if;
  end loop;
  return v_made;
end;
$$;

-- Everything the draft room needs on each poll: the clock and the picks after
-- p_since (with names and the league's ranks). Ticks the draft first.
create or replace function public.draft_snapshot(p_season uuid, p_since int default 0)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_state jsonb;
  v_draft uuid;
  v_year int;
  v_flavor text;
begin
  v_state := public.draft_state(p_season);
  if v_state is null then
    return null;
  end if;
  select d.id, s.season, public.rank_flavor(s.settings) into v_draft, v_year, v_flavor
    from public.drafts d join public.league_seasons s on s.id = d.season_id where d.season_id = p_season;
  return v_state || jsonb_build_object(
    'botSeconds', (select bot_seconds from public.drafts where id = v_draft),
    'picks', coalesce((
      select jsonb_agg(jsonb_build_object(
               'overall', p.overall, 'round', p.round, 'teamId', p.team_id, 'playerId', p.player_id, 'auto', p.auto,
               'name', pl.full_name, 'position', pl.position, 'team', pl.team,
               'rank', rk.overall, 'posRank', rk.pos_rank, 'value', rk.value) order by p.overall)
        from public.draft_picks p
        join public.nfl_players pl on pl.id = p.player_id
        left join public.player_ranks rk on rk.player_id = p.player_id and rk.season = v_year and rk.flavor = v_flavor
       where p.draft_id = v_draft and p.overall > coalesce(p_since, 0)), '[]'::jsonb)
  );
end;
$$;

do $$
declare
  fn text;
begin
  foreach fn in array array['public.draft_is_bot(uuid[], uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to service_role', fn);
  end loop;
  foreach fn in array array['public.sim_to_my_pick(uuid)', 'public.draft_snapshot(uuid, int)'] loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated, service_role', fn);
  end loop;
end;
$$;
