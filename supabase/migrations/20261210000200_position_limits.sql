-- =============================================================================
-- Position limits (ESPN's position maximums): the most players a team can
-- hold at each position, IR included. Stored in settings.roster.positionLimits;
-- a missing or null value means no limit.
--
-- A deferred constraint trigger on roster_entries is the backstop for every
-- path (adds, claims, trades, the draft, commissioner tools). It runs at
-- commit, so a QB-for-QB swap between two full teams is fine mid-trade.
-- Batch jobs (waivers, trades, autopick) check first and fail one item
-- gracefully instead of hitting the backstop.
-- =============================================================================

create or replace function public.position_limit(p_settings jsonb, p_pos text)
returns int
language sql immutable set search_path = ''
as $$
  select case when jsonb_typeof(p_settings -> 'roster' -> 'positionLimits' -> p_pos) = 'number'
              then (p_settings -> 'roster' -> 'positionLimits' ->> p_pos)::int end;
$$;

create or replace function public.position_label(p_pos text, p_n int)
returns text
language sql immutable set search_path = ''
as $$
  select case p_pos
    when 'DST' then 'D/ST' || case when p_n = 1 then '' else 's' end
    when 'K' then case when p_n = 1 then 'kicker' else 'kickers' end
    else p_pos || case when p_n = 1 then '' else 's' end
  end;
$$;

-- Players a team would have at a position after some adds and drops.
create or replace function public.position_count_after(p_team uuid, p_pos text, p_adds text[], p_drops text[])
returns int
language sql stable security definer set search_path = ''
as $$
  select (select count(*)::int from public.roster_entries r join public.nfl_players p on p.id = r.player_id
           where r.team_id = p_team and p.position = p_pos and not (r.player_id = any (coalesce(p_drops, '{}'))))
       + (select count(*)::int from public.nfl_players p where p.id = any (coalesce(p_adds, '{}')) and p.position = p_pos);
$$;

-- Null when the move is fine, otherwise a reason like "You can have at most 4 QBs."
create or replace function public.position_limit_issue(p_team uuid, p_settings jsonb, p_adds text[], p_drops text[])
returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_pos text;
  v_limit int;
begin
  for v_pos in select distinct p.position from public.nfl_players p where p.id = any (coalesce(p_adds, '{}')) loop
    v_limit := public.position_limit(p_settings, v_pos);
    if v_limit is not null and public.position_count_after(p_team, v_pos, p_adds, p_drops) > v_limit then
      return format('Roster limit: at most %s %s.', v_limit, public.position_label(v_pos, v_limit));
    end if;
  end loop;
  return null;
end;
$$;

create or replace function public.check_roster_position_limit()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_settings jsonb;
  v_pos text;
  v_limit int;
begin
  -- The row may be gone by commit time (dropped in the same transaction).
  if not exists (select 1 from public.roster_entries where team_id = new.team_id and player_id = new.player_id) then
    return null;
  end if;
  select s.settings into v_settings from public.league_seasons s where s.id = new.season_id;
  select position into v_pos from public.nfl_players where id = new.player_id;
  v_limit := public.position_limit(v_settings, v_pos);
  if v_limit is not null and public.position_count_after(new.team_id, v_pos, '{}', '{}') > v_limit then
    raise exception 'Roster limit: at most % %.', v_limit, public.position_label(v_pos, v_limit) using errcode = '54000';
  end if;
  return null;
end;
$$;

create constraint trigger roster_position_limit
  after insert or update of team_id on public.roster_entries
  deferrable initially deferred
  for each row execute function public.check_roster_position_limit();

-- Waiver claims fail one by one when they'd break a limit.
create or replace function public.claim_problem(p_claim public.waiver_claims, p_settings jsonb, p_nfl_season int, p_week int)
returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_issue text;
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
  v_issue := public.position_limit_issue(p_claim.team_id, p_settings, array[p_claim.player_id],
                                        case when p_claim.drop_player_id is null then '{}'::text[] else array[p_claim.drop_player_id] end);
  if v_issue is not null then
    return v_issue;
  end if;
  if p_claim.bid > (select waiver_coins_remaining from public.teams where id = p_claim.team_id) then
    return 'Not enough waiver coins left.';
  end if;
  return null;
end;
$$;


-- Trades fail with a reason instead of breaking the batch.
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
  v_issue text;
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

  -- Position limits, checked for both teams after the swap.
  for r in select t.id, t.name from public.teams t where t.id in (v_trade.proposer_team_id, v_trade.receiver_team_id) loop
    v_issue := public.position_limit_issue(
      r.id, v_season.settings,
      array(select i.player_id from public.trade_items i where i.trade_id = p_trade and i.from_team_id <> r.id),
      array(select i.player_id from public.trade_items i where i.trade_id = p_trade and i.from_team_id = r.id));
    if v_issue is not null then
      update public.trades set status = 'failed', processed_at = now(), result = format('%s: %s', r.name, v_issue) where id = p_trade;
      return format('%s: %s', r.name, v_issue);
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


-- Autopick: never past a position limit. The soft cap is lowered to the limit.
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
         least(
           case x.pos
             when 'QB' then coalesce((s.j ->> 'QB')::int, 0) + coalesce((s.j ->> 'SUPERFLEX')::int, 0) + 1
             when 'RB' then coalesce((s.j ->> 'RB')::int, 0) + coalesce((s.j ->> 'FLEX')::int, 0) + coalesce((s.j ->> 'RB_WR')::int, 0) + coalesce((s.j ->> 'SUPERFLEX')::int, 0) + 3
             when 'WR' then coalesce((s.j ->> 'WR')::int, 0) + coalesce((s.j ->> 'FLEX')::int, 0) + coalesce((s.j ->> 'RB_WR')::int, 0) + coalesce((s.j ->> 'WR_TE')::int, 0) + coalesce((s.j ->> 'SUPERFLEX')::int, 0) + 3
             when 'TE' then coalesce((s.j ->> 'TE')::int, 0) + coalesce((s.j ->> 'FLEX')::int, 0) + coalesce((s.j ->> 'WR_TE')::int, 0) + 1
             else coalesce((s.j ->> x.pos)::int, 0)
           end,
           coalesce(public.position_limit(p_settings, x.pos), 1000)
         )
    from s, unnest(array['QB', 'RB', 'WR', 'TE', 'K', 'DST']) as x(pos);
$$;

-- Autopick's last resort respects position limits too.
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
    -- Anyone, as long as it doesn't break a position limit.
    select p.id into v_pick
      from public.nfl_players p
      join public.draft_team_positions(p_team, v_settings) tp on tp.pos = p.position
      left join public.player_ranks rk on rk.player_id = p.id and rk.season = v_year and rk.flavor = v_flavor
     where p.active and p.team is not null
       and (public.position_limit(v_settings, p.position) is null or tp.have < public.position_limit(v_settings, p.position))
       and not exists (select 1 from public.roster_entries r where r.season_id = v_season and r.player_id = p.id)
     order by public.rank_key(rk.overall, p.search_rank), p.id limit 1;
  end if;
  return v_pick;
end;
$$;
