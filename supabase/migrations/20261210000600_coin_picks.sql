-- =============================================================================
-- Coin picks: a just-for-fun picks game with fake coins. No real money, no
-- prizes, no buying coins, and no way to send coins to anyone.
--
-- The app builds each week's pick cards (src/domain/picks) and decides how
-- they turned out; this file holds every rule that protects a wallet:
--   * a member's wallet starts with the league's season coins, gets a weekly
--     top-up, and is bailed out to a floor when it runs dry;
--   * at most maxStakePercent of the balance on one pick, one pick per card,
--     at most maxOpenPicksPerWeek open picks a week;
--   * picks lock at the card's lock time, by the database clock;
--   * a card settles once (the ledger's unique indexes make a second payout
--     impossible, even under concurrent runs), and a tie voids it (refund).
-- Members see each other's picks only after a card locks.
-- =============================================================================

create table public.coin_wallets (
  season_id uuid not null references public.league_seasons (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  balance int not null check (balance >= 0),
  created_at timestamptz not null default now(),
  primary key (season_id, user_id)
);

create table public.pick_cards (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references public.league_seasons (id) on delete cascade,
  week int not null check (week between 1 and 22),
  kind text not null check (kind in ('matchup', 'nfl_game', 'duel', 'top_scorer', 'high_score')),
  ref text not null check (char_length(ref) <= 100),
  title text not null check (char_length(title) <= 120),
  subtitle text check (subtitle is null or char_length(subtitle) <= 120),
  -- [{"key","label","chance","multiplier","sub"}]
  options jsonb not null check (jsonb_typeof(options) = 'array'),
  locks_at timestamptz not null,
  status text not null default 'open' check (status in ('open', 'settled', 'void')),
  result text,
  settled_at timestamptz,
  created_at timestamptz not null default now(),
  unique (season_id, week, kind, ref)
);
create index pick_cards_week_idx on public.pick_cards (season_id, week);
create index pick_cards_open_idx on public.pick_cards (season_id) where status = 'open';

create table public.coin_picks (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references public.pick_cards (id) on delete cascade,
  season_id uuid not null references public.league_seasons (id) on delete cascade,
  week int not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  option text not null,
  amount int not null check (amount > 0),
  multiplier numeric(3, 1) not null check (multiplier between 1 and 3),
  reward int,
  status text not null default 'open' check (status in ('open', 'won', 'lost', 'void')),
  created_at timestamptz not null default now(),
  unique (card_id, user_id)
);
create index coin_picks_user_idx on public.coin_picks (season_id, user_id, week);

-- Append-only: every change to a wallet, with the balance after it.
create table public.coin_ledger (
  id bigint generated always as identity primary key,
  season_id uuid not null references public.league_seasons (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  week int,
  delta int not null,
  reason text not null check (reason in ('start', 'topup', 'bailout', 'pick', 'reward', 'refund')),
  pick_id uuid,
  balance_after int not null check (balance_after >= 0),
  created_at timestamptz not null default now()
);
create index coin_ledger_user_idx on public.coin_ledger (season_id, user_id, id desc);
create unique index coin_ledger_start_once on public.coin_ledger (season_id, user_id) where reason = 'start';
create unique index coin_ledger_weekly_once on public.coin_ledger (season_id, user_id, week, reason) where reason in ('topup', 'bailout');
create unique index coin_ledger_pick_once on public.coin_ledger (pick_id, reason) where pick_id is not null;

alter table public.coin_wallets enable row level security;
alter table public.pick_cards enable row level security;
alter table public.coin_picks enable row level security;
alter table public.coin_ledger enable row level security;
revoke all on public.coin_wallets, public.pick_cards, public.coin_picks, public.coin_ledger from anon, authenticated;
grant select on public.coin_wallets, public.pick_cards, public.coin_picks, public.coin_ledger to authenticated;
grant all on public.coin_wallets, public.pick_cards, public.coin_picks, public.coin_ledger to service_role;

create policy coin_wallets_member_read on public.coin_wallets
  for select to authenticated using (public.is_league_member(public.season_league(season_id)));
create policy pick_cards_member_read on public.pick_cards
  for select to authenticated using (public.is_league_member(public.season_league(season_id)));
-- Your own picks always; everyone else's once the card has locked.
create policy coin_picks_read on public.coin_picks
  for select to authenticated using (
    user_id = (select auth.uid())
    or (
      public.is_league_member(public.season_league(season_id))
      and exists (select 1 from public.pick_cards c where c.id = card_id and c.locks_at <= now())
    )
  );
create policy coin_ledger_own_read on public.coin_ledger
  for select to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Settings and wallets
-- ---------------------------------------------------------------------------

-- The league's coin-pick settings, or null when the instance or league has them off.
create or replace function public.coin_rules(p_season uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select s.settings -> 'fun' -> 'coinPicks'
    from public.league_seasons s
   where s.id = p_season
     and coalesce((s.settings -> 'fun' -> 'coinPicks' ->> 'enabled')::boolean, false)
     and coalesce((select i.coin_picks_enabled from public.instance_settings i limit 1), true);
$$;

-- Apply one ledger entry and move the wallet with it. Callers hold the wallet lock.
create or replace function public.coin_apply(p_season uuid, p_user uuid, p_week int, p_delta int, p_reason text, p_pick uuid default null)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_balance int;
begin
  update public.coin_wallets set balance = balance + p_delta
   where season_id = p_season and user_id = p_user
  returning balance into v_balance;
  if v_balance is null then
    raise exception 'No wallet.' using errcode = 'P0002';
  end if;
  insert into public.coin_ledger (season_id, user_id, week, delta, reason, pick_id, balance_after)
  values (p_season, p_user, p_week, p_delta, p_reason, p_pick, v_balance);
  return v_balance;
end;
$$;

-- Make sure a member has a wallet and has had this week's top-up (and a
-- bailout if they're broke with nothing in play). Idempotent per week.
create or replace function public.coin_sync_wallet(p_season uuid, p_user uuid)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_rules jsonb := public.coin_rules(p_season);
  v_week int := public.league_current_week(p_season);
  v_start_week int;
  v_balance int;
  v_floor int;
  v_topup int;
begin
  if v_rules is null then
    return null;
  end if;
  insert into public.coin_wallets (season_id, user_id, balance) values (p_season, p_user, 0)
  on conflict do nothing;
  select balance into v_balance from public.coin_wallets where season_id = p_season and user_id = p_user for update;

  if not exists (select 1 from public.coin_ledger where season_id = p_season and user_id = p_user and reason = 'start') then
    v_balance := public.coin_apply(p_season, p_user, v_week, (v_rules ->> 'seasonStartCoins')::int, 'start');
  end if;
  select week into v_start_week from public.coin_ledger where season_id = p_season and user_id = p_user and reason = 'start';

  v_topup := coalesce((v_rules ->> 'weeklyTopUp')::int, 0);
  if v_topup > 0 and v_start_week < v_week
     and not exists (select 1 from public.coin_ledger where season_id = p_season and user_id = p_user and week = v_week and reason = 'topup') then
    v_balance := public.coin_apply(p_season, p_user, v_week, v_topup, 'topup');
  end if;

  v_floor := coalesce((v_rules ->> 'bailoutFloor')::int, 0);
  if v_balance < v_floor
     and not exists (select 1 from public.coin_picks where season_id = p_season and user_id = p_user and status = 'open')
     and not exists (select 1 from public.coin_ledger where season_id = p_season and user_id = p_user and week = v_week and reason = 'bailout') then
    v_balance := public.coin_apply(p_season, p_user, v_week, v_floor - v_balance, 'bailout');
  end if;
  return v_balance;
end;
$$;

-- The caller's wallet, synced. Null when coin picks are off.
create or replace function public.my_coin_wallet(p_season uuid)
returns int
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not public.is_league_member(public.season_league(p_season)) then
    raise exception 'League not found.' using errcode = 'P0002';
  end if;
  return public.coin_sync_wallet(p_season, auth.uid());
end;
$$;

-- Coin standings: every member's coins, synced. Members only.
create or replace function public.coin_standings(p_season uuid)
returns table (user_id uuid, display_name text, avatar_emoji text, avatar_color text, balance int, in_play int, won int, lost int)
language plpgsql security definer set search_path = ''
as $$
declare
  m record;
begin
  if auth.uid() is not null and not public.is_league_member(public.season_league(p_season)) then
    raise exception 'League not found.' using errcode = 'P0002';
  end if;
  if public.coin_rules(p_season) is null then
    return;
  end if;
  for m in select lm.user_id from public.league_members lm where lm.league_id = public.season_league(p_season) loop
    perform public.coin_sync_wallet(p_season, m.user_id);
  end loop;
  return query
    select w.user_id, p.display_name, p.avatar_emoji, p.avatar_color, w.balance,
           coalesce((select sum(cp.amount) from public.coin_picks cp where cp.season_id = p_season and cp.user_id = w.user_id and cp.status = 'open'), 0)::int,
           (select count(*) from public.coin_picks cp where cp.season_id = p_season and cp.user_id = w.user_id and cp.status = 'won')::int,
           (select count(*) from public.coin_picks cp where cp.season_id = p_season and cp.user_id = w.user_id and cp.status = 'lost')::int
      from public.coin_wallets w
      join public.league_members lm on lm.user_id = w.user_id and lm.league_id = public.season_league(p_season)
      left join public.profiles p on p.id = w.user_id
     where w.season_id = p_season
     order by w.balance + coalesce((select sum(cp.amount) from public.coin_picks cp where cp.season_id = p_season and cp.user_id = w.user_id and cp.status = 'open'), 0) desc,
              p.display_name;
end;
$$;

-- ---------------------------------------------------------------------------
-- Picks
-- ---------------------------------------------------------------------------

create or replace function public.place_coin_pick(p_card uuid, p_option text, p_amount int)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_card public.pick_cards;
  v_rules jsonb;
  v_balance int;
  v_max int;
  v_open int;
  v_mult numeric;
  v_pick uuid;
begin
  select * into v_card from public.pick_cards where id = p_card;
  if v_card.id is null or auth.uid() is null or not public.is_league_member(public.season_league(v_card.season_id)) then
    raise exception 'Pick not found.' using errcode = 'P0002';
  end if;
  v_rules := public.coin_rules(v_card.season_id);
  if v_rules is null then
    raise exception 'Coin picks are off in this league.' using errcode = '42501';
  end if;
  if v_card.status <> 'open' or v_card.locks_at <= now() then
    raise exception 'This pick is locked.' using errcode = '22023';
  end if;
  select (o ->> 'multiplier')::numeric into v_mult
    from jsonb_array_elements(v_card.options) o where o ->> 'key' = p_option;
  if v_mult is null then
    raise exception 'Pick one of the options.' using errcode = '22023';
  end if;
  if exists (select 1 from public.coin_picks where card_id = p_card and user_id = auth.uid()) then
    raise exception 'You already made this pick.' using errcode = '23505';
  end if;

  v_balance := public.coin_sync_wallet(v_card.season_id, auth.uid());
  v_max := floor(v_balance * (v_rules ->> 'maxStakePercent')::int / 100.0);
  if v_max < 1 then
    raise exception 'Not enough coins for a pick right now. Your weekly top-up lands next week.' using errcode = '22023';
  end if;
  if p_amount is null or p_amount < 1 or p_amount > v_max then
    raise exception 'Put between 1 and % coins on this pick.', v_max using errcode = '22023';
  end if;
  select count(*) into v_open from public.coin_picks
   where season_id = v_card.season_id and user_id = auth.uid() and week = v_card.week;
  if v_open >= (v_rules ->> 'maxOpenPicksPerWeek')::int then
    raise exception 'That''s all % picks for this week.', (v_rules ->> 'maxOpenPicksPerWeek')::int using errcode = '22023';
  end if;

  insert into public.coin_picks (card_id, season_id, week, user_id, option, amount, multiplier)
  values (p_card, v_card.season_id, v_card.week, auth.uid(), p_option, p_amount, v_mult)
  returning id into v_pick;
  perform public.coin_apply(v_card.season_id, auth.uid(), v_card.week, -p_amount, 'pick', v_pick);
  return v_pick;
end;
$$;

-- Take a pick back before the card locks (coins return in full).
create or replace function public.cancel_coin_pick(p_pick uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_pick public.coin_picks;
  v_lock timestamptz;
begin
  select * into v_pick from public.coin_picks where id = p_pick and user_id = auth.uid() for update;
  if v_pick.id is null then
    raise exception 'Pick not found.' using errcode = 'P0002';
  end if;
  select locks_at into v_lock from public.pick_cards where id = v_pick.card_id;
  if v_pick.status <> 'open' or v_lock <= now() then
    raise exception 'This pick is locked.' using errcode = '22023';
  end if;
  perform 1 from public.coin_wallets where season_id = v_pick.season_id and user_id = v_pick.user_id for update;
  perform public.coin_apply(v_pick.season_id, v_pick.user_id, v_pick.week, v_pick.amount, 'refund', v_pick.id);
  -- The ledger keeps the pick and refund rows (pick_id has no foreign key).
  delete from public.coin_picks where id = p_pick;
end;
$$;

-- ---------------------------------------------------------------------------
-- Cards (service only: the app builds and settles them)
-- ---------------------------------------------------------------------------

-- p_cards: [{"kind","ref","title","subtitle","locks_at","options":[...]}].
-- Existing cards are never changed, so an option can't move after someone picks it.
create or replace function public.save_pick_cards(p_season uuid, p_week int, p_cards jsonb)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_n int;
begin
  if jsonb_typeof(p_cards) <> 'array' then
    raise exception 'Invalid cards.' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_cards) c, jsonb_array_elements(c -> 'options') o
     where (o ->> 'multiplier')::numeric not between 1 and 3 or coalesce(o ->> 'key', '') = ''
  ) then
    raise exception 'Invalid card options.' using errcode = '22023';
  end if;
  insert into public.pick_cards (season_id, week, kind, ref, title, subtitle, options, locks_at)
  select p_season, p_week, c ->> 'kind', c ->> 'ref', c ->> 'title', c ->> 'subtitle', c -> 'options', (c ->> 'locks_at')::timestamptz
    from jsonb_array_elements(p_cards) c
  on conflict (season_id, week, kind, ref) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- Settle a card once: p_result is the winning option key, or null to void
-- (refund everyone). Returns false if it was already settled or isn't locked.
create or replace function public.settle_pick_card(p_card uuid, p_result text)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_card public.pick_cards;
  p record;
  v_reward int;
begin
  select * into v_card from public.pick_cards where id = p_card for update;
  if v_card.id is null or v_card.status <> 'open' or v_card.locks_at > now() then
    return false;
  end if;
  if p_result is not null and not exists (select 1 from jsonb_array_elements(v_card.options) o where o ->> 'key' = p_result) then
    raise exception 'Unknown result.' using errcode = '22023';
  end if;

  for p in select * from public.coin_picks where card_id = p_card and status = 'open' order by user_id for update loop
    perform 1 from public.coin_wallets where season_id = p.season_id and user_id = p.user_id for update;
    if p_result is null then
      perform public.coin_apply(p.season_id, p.user_id, p.week, p.amount, 'refund', p.id);
      update public.coin_picks set status = 'void' where id = p.id;
    elsif p.option = p_result then
      v_reward := round(p.amount * p.multiplier);
      perform public.coin_apply(p.season_id, p.user_id, p.week, v_reward, 'reward', p.id);
      update public.coin_picks set status = 'won', reward = v_reward where id = p.id;
    else
      update public.coin_picks set status = 'lost', reward = 0 where id = p.id;
    end if;
  end loop;

  update public.pick_cards
     set status = case when p_result is null then 'void' else 'settled' end, result = p_result, settled_at = now()
   where id = p_card;
  return true;
end;
$$;

revoke all on function public.coin_rules(uuid) from public, anon, authenticated;
revoke all on function public.coin_apply(uuid, uuid, int, int, text, uuid) from public, anon, authenticated;
revoke all on function public.coin_sync_wallet(uuid, uuid) from public, anon, authenticated;
revoke all on function public.my_coin_wallet(uuid) from public, anon;
revoke all on function public.coin_standings(uuid) from public, anon;
revoke all on function public.place_coin_pick(uuid, text, int) from public, anon;
revoke all on function public.cancel_coin_pick(uuid) from public, anon;
revoke all on function public.save_pick_cards(uuid, int, jsonb) from public, anon, authenticated;
revoke all on function public.settle_pick_card(uuid, text) from public, anon, authenticated;
grant execute on function public.coin_rules(uuid) to service_role;
grant execute on function public.coin_sync_wallet(uuid, uuid) to service_role;
grant execute on function public.my_coin_wallet(uuid) to authenticated, service_role;
grant execute on function public.coin_standings(uuid) to authenticated, service_role;
grant execute on function public.place_coin_pick(uuid, text, int) to authenticated;
grant execute on function public.cancel_coin_pick(uuid) to authenticated;
grant execute on function public.save_pick_cards(uuid, int, jsonb) to service_role;
grant execute on function public.settle_pick_card(uuid, text) to service_role;
