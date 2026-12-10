-- =============================================================================
-- Leagues: leagues, members and roles, seasons with settings, teams, team
-- managers, invites, and a settings change log.
--
-- Nothing about leagues is hard-coded: everything here is created and managed
-- from the app. Writes go through functions that check the caller's role.
-- Functions that store free text or settings JSON (create_league,
-- update_league_settings, update_team, update_league) are callable only by the
-- server (service role) after it validates input with the app's Zod schema and
-- word filter; they take the acting user's id and re-check permissions here.
-- =============================================================================

create type public.league_role as enum ('commissioner', 'co_commissioner', 'manager');
create type public.season_phase as enum ('predraft', 'drafting', 'regular', 'playoffs', 'complete');

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.leagues (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 3 and 40),
  time_zone text not null default 'America/New_York' check (char_length(time_zone) <= 64),
  status text not null default 'active' check (status in ('active', 'archived')),
  created_by uuid references auth.users (id) on delete set null,
  current_season_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger leagues_updated_at before update on public.leagues
  for each row execute function public.set_updated_at();

create table public.league_members (
  league_id uuid not null references public.leagues (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.league_role not null default 'manager',
  muted_until timestamptz,
  joined_at timestamptz not null default now(),
  primary key (league_id, user_id)
);

-- Exactly one commissioner per league.
create unique index league_members_one_commissioner
  on public.league_members (league_id) where role = 'commissioner';
create index league_members_user_idx on public.league_members (user_id);

create table public.league_seasons (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references public.leagues (id) on delete cascade,
  season int not null check (season between 2000 and 2100),
  phase public.season_phase not null default 'predraft',
  settings jsonb not null check (jsonb_typeof(settings) = 'object' and settings ? 'version' and settings ? 'teamCount'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (league_id, season)
);

create trigger league_seasons_updated_at before update on public.league_seasons
  for each row execute function public.set_updated_at();

alter table public.leagues
  add constraint leagues_current_season_fk
  foreign key (current_season_id) references public.league_seasons (id) on delete set null;

create table public.league_settings_history (
  id bigint generated always as identity primary key,
  season_id uuid not null references public.league_seasons (id) on delete cascade,
  changed_by uuid references auth.users (id) on delete set null,
  changed_at timestamptz not null default now(),
  section text not null check (char_length(section) <= 32),
  -- For scoring changes mid-season: apply from a week on, or recalculate all.
  apply_mode text not null default 'immediate' check (apply_mode in ('immediate', 'forward', 'recalculate')),
  effective_week int check (effective_week between 1 and 18),
  summary text[] not null default '{}',
  previous jsonb not null,
  settings jsonb not null
);

create index league_settings_history_season_idx on public.league_settings_history (season_id, changed_at desc);

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references public.league_seasons (id) on delete cascade,
  slot int not null check (slot between 1 and 16),
  name text not null check (char_length(name) between 2 and 30),
  logo_emoji text not null default '🏈' check (char_length(logo_emoji) <= 16),
  logo_color text not null default '#334155' check (logo_color ~ '^#[0-9a-fA-F]{6}$'),
  waiver_priority int not null check (waiver_priority between 1 and 16),
  -- Waiver bidding budget, in fake "waiver coins". Never real money.
  waiver_coins_remaining int not null default 100 check (waiver_coins_remaining >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (season_id, slot) deferrable initially immediate
);

create trigger teams_updated_at before update on public.teams
  for each row execute function public.set_updated_at();

create table public.team_managers (
  team_id uuid not null references public.teams (id) on delete cascade,
  season_id uuid not null references public.league_seasons (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (team_id, user_id),
  -- One team per person per season.
  unique (season_id, user_id)
);

create index team_managers_user_idx on public.team_managers (user_id);

create table public.league_invites (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references public.leagues (id) on delete cascade,
  code text not null unique check (code ~ '^[A-Z2-9]{8}$'),
  created_by uuid references auth.users (id) on delete set null,
  -- Optional: an invite for one specific team (e.g. to replace a manager).
  team_id uuid references public.teams (id) on delete cascade,
  max_uses int check (max_uses between 1 and 100),
  uses int not null default 0,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index league_invites_league_idx on public.league_invites (league_id);

-- ---------------------------------------------------------------------------
-- Permission helpers (used by RLS policies and functions)
-- ---------------------------------------------------------------------------

create or replace function public.is_league_member(p_league uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.league_members
     where league_id = p_league and user_id = auth.uid()
  );
$$;

create or replace function public.league_role_of(p_league uuid, p_user uuid)
returns public.league_role
language sql stable security definer set search_path = ''
as $$
  select role from public.league_members where league_id = p_league and user_id = p_user;
$$;

create or replace function public.is_league_admin_user(p_league uuid, p_user uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(public.league_role_of(p_league, p_user) in ('commissioner', 'co_commissioner'), false);
$$;

create or replace function public.is_league_admin(p_league uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_league_admin_user(p_league, auth.uid());
$$;

create or replace function public.season_league(p_season uuid)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select league_id from public.league_seasons where id = p_season;
$$;

create or replace function public.shares_league_with(p_user uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
      from public.league_members mine
      join public.league_members theirs on theirs.league_id = mine.league_id
     where mine.user_id = auth.uid() and theirs.user_id = p_user
  );
$$;

revoke all on function public.league_role_of(uuid, uuid) from public, anon, authenticated;
revoke all on function public.is_league_admin_user(uuid, uuid) from public, anon, authenticated;
revoke all on function public.is_league_member(uuid) from public, anon;
revoke all on function public.is_league_admin(uuid) from public, anon;
revoke all on function public.season_league(uuid) from public, anon;
revoke all on function public.shares_league_with(uuid) from public, anon;

-- Has the user finished onboarding (and therefore passed the age gate)?
create or replace function public.is_onboarded(p_user uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.profiles where id = p_user and onboarded_at is not null);
$$;
revoke all on function public.is_onboarded(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Row-level security: members read their leagues; nobody writes directly.
-- ---------------------------------------------------------------------------

alter table public.leagues enable row level security;
alter table public.league_members enable row level security;
alter table public.league_seasons enable row level security;
alter table public.league_settings_history enable row level security;
alter table public.teams enable row level security;
alter table public.team_managers enable row level security;
alter table public.league_invites enable row level security;

revoke all on table public.leagues, public.league_members, public.league_seasons,
  public.league_settings_history, public.teams, public.team_managers, public.league_invites
  from anon, authenticated;

grant select on table public.leagues, public.league_members, public.league_seasons,
  public.league_settings_history, public.teams, public.team_managers, public.league_invites
  to authenticated;

create policy "members read their leagues" on public.leagues
  for select to authenticated using (public.is_league_member(id));

create policy "members read league members" on public.league_members
  for select to authenticated using (public.is_league_member(league_id));

create policy "members read seasons" on public.league_seasons
  for select to authenticated using (public.is_league_member(league_id));

create policy "members read settings history" on public.league_settings_history
  for select to authenticated using (public.is_league_member(public.season_league(season_id)));

create policy "members read teams" on public.teams
  for select to authenticated using (public.is_league_member(public.season_league(season_id)));

create policy "members read team managers" on public.team_managers
  for select to authenticated using (public.is_league_member(public.season_league(season_id)));

create policy "commissioners read invites" on public.league_invites
  for select to authenticated using (public.is_league_admin(league_id));

-- ---------------------------------------------------------------------------
-- Profiles: league-mates can see each other's display name and avatar only.
-- Private columns (birth month/year, quiet hours, time zone) are readable only
-- by their owner, through get_my_profile().
-- ---------------------------------------------------------------------------

revoke select on table public.profiles from authenticated;
grant select (id, display_name, avatar_emoji, avatar_color) on table public.profiles to authenticated;

drop policy "read own profile" on public.profiles;
create policy "read own and league-mates' profiles" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or public.shares_league_with(id));

create or replace function public.get_my_profile()
returns setof public.profiles
language sql stable security definer set search_path = ''
as $$
  select * from public.profiles where id = auth.uid();
$$;
revoke all on function public.get_my_profile() from public, anon;
grant execute on function public.get_my_profile() to authenticated;

-- ---------------------------------------------------------------------------
-- Internal helpers
-- ---------------------------------------------------------------------------

-- An 8-character invite code from a strong random source, without look-alike
-- characters (no 0/O, 1/I/L).
create or replace function public.new_invite_code()
returns text
language plpgsql volatile set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';  -- 31 chars
  v_bytes bytea;
  v_code text;
  i int;
begin
  loop
    v_bytes := uuid_send(gen_random_uuid());
    v_code := '';
    for i in 0..7 loop
      v_code := v_code || substr(alphabet, (get_byte(v_bytes, i) % 31) + 1, 1);
    end loop;
    exit when not exists (select 1 from public.league_invites li where li.code = v_code);
  end loop;
  return v_code;
end;
$$;
revoke all on function public.new_invite_code() from public, anon, authenticated;

-- Make the season's teams match the team count: add open teams, or remove open
-- teams (highest slots first). Then renumber slots 1..n without gaps.
create or replace function public.sync_team_count(p_season uuid, p_count int, p_waiver_coins int)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_current int;
  v_open int;
  r record;
  n int := 0;
begin
  select count(*) into v_current from public.teams where season_id = p_season;

  if p_count > v_current then
    insert into public.teams (season_id, slot, name, waiver_priority, waiver_coins_remaining)
    select p_season, s, 'Team ' || s, s, p_waiver_coins
      from generate_series(v_current + 1, p_count) as s;
  elsif p_count < v_current then
    select count(*) into v_open
      from public.teams t
     where t.season_id = p_season
       and not exists (select 1 from public.team_managers m where m.team_id = t.id);
    if v_current - p_count > v_open then
      raise exception 'Remove managers before shrinking the league: only % open teams.', v_open
        using errcode = 'P0001', hint = 'teams_have_managers';
    end if;
    delete from public.teams
     where id in (
       select t.id from public.teams t
        where t.season_id = p_season
          and not exists (select 1 from public.team_managers m where m.team_id = t.id)
        order by t.slot desc
        limit v_current - p_count
     );
  end if;

  -- Renumber slots and waiver priority to 1..n in the existing order.
  set constraints public.teams_season_id_slot_key deferred;
  for r in select id from public.teams where season_id = p_season order by slot loop
    n := n + 1;
    update public.teams set slot = n where id = r.id;
  end loop;
  update public.teams t set waiver_priority = t.slot where t.season_id = p_season;
end;
$$;
revoke all on function public.sync_team_count(uuid, int, int) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Server-only functions (service role). The app validates input first.
-- ---------------------------------------------------------------------------

create or replace function public.create_league(
  p_actor uuid,
  p_name text,
  p_time_zone text,
  p_season int,
  p_settings jsonb,
  p_team_name text
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_league uuid;
  v_season uuid;
  v_count int := (p_settings ->> 'teamCount')::int;
  v_coins int := coalesce((p_settings #>> '{waivers,waiverCoinBudget}')::int, 100);
  v_team uuid;
begin
  if not public.is_onboarded(p_actor) then
    raise exception 'Finish setting up your profile first.' using errcode = '42501';
  end if;
  if v_count is null or v_count not between 4 and 16 then
    raise exception 'A league needs 4 to 16 teams.' using errcode = '22023';
  end if;
  if (select count(*) from public.leagues where created_by = p_actor and status = 'active') >= 25 then
    raise exception 'You can run at most 25 active leagues.' using errcode = '54000';
  end if;

  insert into public.leagues (name, time_zone, created_by)
  values (btrim(p_name), coalesce(nullif(p_time_zone, ''), 'America/New_York'), p_actor)
  returning id into v_league;

  insert into public.league_seasons (league_id, season, settings)
  values (v_league, p_season, p_settings)
  returning id into v_season;

  update public.leagues set current_season_id = v_season where id = v_league;

  insert into public.league_members (league_id, user_id, role) values (v_league, p_actor, 'commissioner');

  perform public.sync_team_count(v_season, v_count, v_coins);

  select id into v_team from public.teams where season_id = v_season and slot = 1;
  update public.teams set name = coalesce(nullif(btrim(p_team_name), ''), name) where id = v_team;
  insert into public.team_managers (team_id, season_id, user_id) values (v_team, v_season, p_actor);

  return v_league;
end;
$$;

-- Does the league have a member who might be under 18? Drives teen-safe caps.
create or replace function public.league_has_minor(p_league uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.league_members m
     where m.league_id = p_league and public.is_teen(m.user_id)
  );
$$;
revoke all on function public.league_has_minor(uuid) from public, anon, authenticated;
grant execute on function public.league_has_minor(uuid) to service_role;

-- Members can ask whether their own league has a minor (to explain the AI cap).
create or replace function public.my_league_has_minor(p_league uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_league_member(p_league) and public.league_has_minor(p_league);
$$;
revoke all on function public.my_league_has_minor(uuid) from public, anon;
grant execute on function public.my_league_has_minor(uuid) to authenticated;

create or replace function public.update_league_settings(
  p_actor uuid,
  p_season uuid,
  p_section text,
  p_settings jsonb,
  p_apply_mode text,
  p_effective_week int,
  p_summary text[]
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_league uuid;
  v_phase public.season_phase;
  v_old jsonb;
  v_new_count int := (p_settings ->> 'teamCount')::int;
begin
  select league_id, phase, settings into v_league, v_phase, v_old
    from public.league_seasons where id = p_season for update;
  if v_league is null then
    raise exception 'Season not found.' using errcode = 'P0002';
  end if;
  if not public.is_league_admin_user(v_league, p_actor) then
    raise exception 'Only commissioners can change league settings.' using errcode = '42501';
  end if;
  if v_phase = 'complete' then
    raise exception 'This season is over.' using errcode = '55000';
  end if;

  if v_new_count is distinct from (v_old ->> 'teamCount')::int then
    if v_phase <> 'predraft' then
      raise exception 'The number of teams can''t change after the draft starts.' using errcode = '55000';
    end if;
    perform public.sync_team_count(p_season, v_new_count,
      coalesce((p_settings #>> '{waivers,waiverCoinBudget}')::int, 100));
  end if;

  -- Before the draft, a new waiver-coin budget resets every team's balance.
  if v_phase = 'predraft'
     and (p_settings #>> '{waivers,waiverCoinBudget}') is distinct from (v_old #>> '{waivers,waiverCoinBudget}') then
    update public.teams
       set waiver_coins_remaining = (p_settings #>> '{waivers,waiverCoinBudget}')::int
     where season_id = p_season;
  end if;

  -- Teen safety: AI tone is capped at "friendly" while any member is under 18.
  if (p_settings #>> '{fun,ai,tone}') = 'spicy' and public.league_has_minor(v_league) then
    p_settings := jsonb_set(p_settings, '{fun,ai,tone}', '"friendly"');
  end if;

  update public.league_seasons set settings = p_settings where id = p_season;

  insert into public.league_settings_history
    (season_id, changed_by, section, apply_mode, effective_week, summary, previous, settings)
  values
    (p_season, p_actor, p_section, coalesce(p_apply_mode, 'immediate'), p_effective_week,
     coalesce(p_summary, '{}'), v_old, p_settings);
end;
$$;

create or replace function public.update_league(p_actor uuid, p_league uuid, p_name text, p_time_zone text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_league_admin_user(p_league, p_actor) then
    raise exception 'Only commissioners can rename the league.' using errcode = '42501';
  end if;
  update public.leagues
     set name = btrim(p_name), time_zone = coalesce(nullif(p_time_zone, ''), time_zone)
   where id = p_league;
end;
$$;

create or replace function public.update_team(p_actor uuid, p_team uuid, p_name text, p_emoji text, p_color text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_league uuid;
begin
  select s.league_id into v_league
    from public.teams t join public.league_seasons s on s.id = t.season_id
   where t.id = p_team;
  if v_league is null then
    raise exception 'Team not found.' using errcode = 'P0002';
  end if;
  if not (public.is_league_admin_user(v_league, p_actor)
          or exists (select 1 from public.team_managers where team_id = p_team and user_id = p_actor)) then
    raise exception 'You can only edit your own team.' using errcode = '42501';
  end if;
  update public.teams
     set name = btrim(p_name),
         logo_emoji = coalesce(nullif(p_emoji, ''), logo_emoji),
         logo_color = coalesce(nullif(p_color, ''), logo_color)
   where id = p_team;
end;
$$;

revoke all on function public.create_league(uuid, text, text, int, jsonb, text) from public, anon, authenticated;
revoke all on function public.update_league_settings(uuid, uuid, text, jsonb, text, int, text[]) from public, anon, authenticated;
revoke all on function public.update_league(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.update_team(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.create_league(uuid, text, text, int, jsonb, text) to service_role;
grant execute on function public.update_league_settings(uuid, uuid, text, jsonb, text, int, text[]) to service_role;
grant execute on function public.update_league(uuid, uuid, text, text) to service_role;
grant execute on function public.update_team(uuid, uuid, text, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- User-callable functions (they check auth.uid() themselves)
-- ---------------------------------------------------------------------------

-- What someone sees on an invite link before joining. Deliberately minimal.
create or replace function public.invite_preview(p_code text)
returns table (league_name text, season int, team_count int, open_teams int, valid boolean)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_invite public.league_invites;
  v_league public.leagues;
begin
  select * into v_invite from public.league_invites where code = upper(btrim(p_code));
  if v_invite.id is null then
    return;
  end if;
  select * into v_league from public.leagues where id = v_invite.league_id;

  return query
  select v_league.name,
         s.season,
         (select count(*)::int from public.teams t where t.season_id = s.id),
         (select count(*)::int from public.teams t where t.season_id = s.id
            and not exists (select 1 from public.team_managers m where m.team_id = t.id)),
         (v_invite.revoked_at is null
          and (v_invite.expires_at is null or v_invite.expires_at > now())
          and (v_invite.max_uses is null or v_invite.uses < v_invite.max_uses)
          and v_league.status = 'active')
    from public.league_seasons s
   where s.id = v_league.current_season_id;
end;
$$;
revoke all on function public.invite_preview(text) from public;
grant execute on function public.invite_preview(text) to anon, authenticated;

create or replace function public.join_league(p_code text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_invite public.league_invites;
  v_league public.leagues;
  v_team uuid;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  if not public.is_onboarded(v_uid) then
    raise exception 'Finish setting up your profile first.' using errcode = '42501';
  end if;

  select * into v_invite from public.league_invites where code = upper(btrim(p_code)) for update;
  if v_invite.id is null then
    raise exception 'That invite code doesn''t exist.' using errcode = 'P0002', hint = 'invite_not_found';
  end if;

  select * into v_league from public.leagues where id = v_invite.league_id;

  -- Already in the league: nothing to do.
  if exists (select 1 from public.league_members where league_id = v_league.id and user_id = v_uid) then
    return v_league.id;
  end if;

  if v_invite.revoked_at is not null
     or (v_invite.expires_at is not null and v_invite.expires_at <= now())
     or (v_invite.max_uses is not null and v_invite.uses >= v_invite.max_uses)
     or v_league.status <> 'active' then
    raise exception 'This invite has expired. Ask the commissioner for a new one.' using errcode = 'P0001', hint = 'invite_expired';
  end if;

  -- Lock the season's teams so two people can't claim the same open team.
  perform 1 from public.teams where season_id = v_league.current_season_id for update;

  if v_invite.team_id is not null then
    select t.id into v_team from public.teams t
     where t.id = v_invite.team_id
       and not exists (select 1 from public.team_managers m where m.team_id = t.id);
  else
    select t.id into v_team from public.teams t
     where t.season_id = v_league.current_season_id
       and not exists (select 1 from public.team_managers m where m.team_id = t.id)
     order by t.slot
     limit 1;
  end if;

  if v_team is null then
    raise exception 'This league is full.' using errcode = 'P0001', hint = 'league_full';
  end if;

  insert into public.league_members (league_id, user_id, role) values (v_league.id, v_uid, 'manager');
  insert into public.team_managers (team_id, season_id, user_id) values (v_team, v_league.current_season_id, v_uid);
  update public.league_invites set uses = uses + 1 where id = v_invite.id;

  return v_league.id;
end;
$$;
revoke all on function public.join_league(text) from public, anon;
grant execute on function public.join_league(text) to authenticated;

create or replace function public.create_invite(p_league uuid, p_max_uses int, p_expires_hours int, p_team uuid)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_code text;
begin
  if not public.is_league_admin(p_league) then
    raise exception 'Only commissioners can create invites.' using errcode = '42501';
  end if;
  if p_team is not null and not exists (
    select 1 from public.teams t join public.leagues l on l.current_season_id = t.season_id
     where t.id = p_team and l.id = p_league
  ) then
    raise exception 'That team isn''t in this league.' using errcode = '22023';
  end if;
  if (select count(*) from public.league_invites
       where league_id = p_league and revoked_at is null
         and (expires_at is null or expires_at > now())) >= 20 then
    raise exception 'Too many active invites. Revoke some first.' using errcode = '54000';
  end if;

  v_code := public.new_invite_code();
  insert into public.league_invites (league_id, code, created_by, team_id, max_uses, expires_at)
  values (p_league, v_code, auth.uid(), p_team,
          nullif(p_max_uses, 0),
          case when coalesce(p_expires_hours, 0) > 0 then now() + make_interval(hours => p_expires_hours) end);
  return v_code;
end;
$$;

create or replace function public.revoke_invite(p_invite uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_league uuid;
begin
  select league_id into v_league from public.league_invites where id = p_invite;
  if not public.is_league_admin(v_league) then
    raise exception 'Only commissioners can revoke invites.' using errcode = '42501';
  end if;
  update public.league_invites set revoked_at = now() where id = p_invite and revoked_at is null;
end;
$$;

-- Remove someone from the league. Their team stays (with its history) and
-- becomes open, so it can be handed to a new manager.
create or replace function public.remove_member(p_league uuid, p_user uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor_role public.league_role := public.league_role_of(p_league, auth.uid());
  v_target_role public.league_role := public.league_role_of(p_league, p_user);
begin
  if v_target_role is null then
    return;
  end if;
  if v_target_role = 'commissioner' then
    raise exception 'The commissioner can''t be removed. Transfer the role first.' using errcode = '42501';
  end if;
  if not (v_actor_role = 'commissioner'
          or (v_actor_role = 'co_commissioner' and v_target_role = 'manager')) then
    raise exception 'You don''t have permission to remove this member.' using errcode = '42501';
  end if;

  delete from public.team_managers m
   using public.league_seasons s
   where s.id = m.season_id and s.league_id = p_league and m.user_id = p_user
     and s.id = (select current_season_id from public.leagues where id = p_league);
  delete from public.league_members where league_id = p_league and user_id = p_user;
end;
$$;

create or replace function public.leave_league(p_league uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if public.league_role_of(p_league, v_uid) = 'commissioner' then
    raise exception 'Transfer the commissioner role before leaving.' using errcode = '42501';
  end if;
  delete from public.team_managers m
   using public.leagues l
   where l.id = p_league and m.season_id = l.current_season_id and m.user_id = v_uid;
  delete from public.league_members where league_id = p_league and user_id = v_uid;
end;
$$;

create or replace function public.set_member_role(p_league uuid, p_user uuid, p_role public.league_role)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if public.league_role_of(p_league, auth.uid()) is distinct from 'commissioner' then
    raise exception 'Only the commissioner can change roles.' using errcode = '42501';
  end if;
  if p_role = 'commissioner' then
    raise exception 'Use transfer_commissioner to hand over the league.' using errcode = '22023';
  end if;
  if p_user = auth.uid() then
    raise exception 'You can''t change your own role.' using errcode = '22023';
  end if;
  update public.league_members set role = p_role where league_id = p_league and user_id = p_user;
  if not found then
    raise exception 'That person isn''t in this league.' using errcode = 'P0002';
  end if;
end;
$$;

create or replace function public.transfer_commissioner(p_league uuid, p_user uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if public.league_role_of(p_league, auth.uid()) is distinct from 'commissioner' then
    raise exception 'Only the commissioner can transfer the role.' using errcode = '42501';
  end if;
  if public.league_role_of(p_league, p_user) is null then
    raise exception 'That person isn''t in this league.' using errcode = 'P0002';
  end if;
  update public.league_members set role = 'co_commissioner' where league_id = p_league and user_id = auth.uid();
  update public.league_members set role = 'commissioner' where league_id = p_league and user_id = p_user;
end;
$$;

-- Hand a team to a league member who doesn't have a team this season
-- (replacing whoever ran it). Also used to add a co-manager when p_replace = false.
create or replace function public.assign_team_manager(p_team uuid, p_user uuid, p_replace boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_season uuid;
  v_league uuid;
begin
  select t.season_id, s.league_id into v_season, v_league
    from public.teams t join public.league_seasons s on s.id = t.season_id where t.id = p_team;
  if not public.is_league_admin(v_league) then
    raise exception 'Only commissioners can assign teams.' using errcode = '42501';
  end if;
  if public.league_role_of(v_league, p_user) is null then
    raise exception 'That person isn''t in this league.' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.team_managers where season_id = v_season and user_id = p_user and team_id <> p_team) then
    raise exception 'That person already runs another team.' using errcode = '23505';
  end if;
  if p_replace then
    delete from public.team_managers where team_id = p_team and user_id <> p_user;
  end if;
  insert into public.team_managers (team_id, season_id, user_id)
  values (p_team, v_season, p_user)
  on conflict (team_id, user_id) do nothing;
end;
$$;

create or replace function public.remove_team_manager(p_team uuid, p_user uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_league uuid;
begin
  select s.league_id into v_league
    from public.teams t join public.league_seasons s on s.id = t.season_id where t.id = p_team;
  if not public.is_league_admin(v_league) then
    raise exception 'Only commissioners can change team managers.' using errcode = '42501';
  end if;
  delete from public.team_managers where team_id = p_team and user_id = p_user;
end;
$$;

create or replace function public.set_league_status(p_league uuid, p_status text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if public.league_role_of(p_league, auth.uid()) is distinct from 'commissioner' then
    raise exception 'Only the commissioner can archive the league.' using errcode = '42501';
  end if;
  if p_status not in ('active', 'archived') then
    raise exception 'Unknown status.' using errcode = '22023';
  end if;
  update public.leagues set status = p_status where id = p_league;
end;
$$;

create or replace function public.delete_league(p_league uuid, p_confirm_name text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if public.league_role_of(p_league, auth.uid()) is distinct from 'commissioner' then
    raise exception 'Only the commissioner can delete the league.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.leagues where id = p_league and name = p_confirm_name) then
    raise exception 'Type the league name exactly to confirm.' using errcode = '22023';
  end if;
  delete from public.leagues where id = p_league;
end;
$$;

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.create_invite(uuid, int, int, uuid)',
    'public.revoke_invite(uuid)',
    'public.remove_member(uuid, uuid)',
    'public.leave_league(uuid)',
    'public.set_member_role(uuid, uuid, public.league_role)',
    'public.transfer_commissioner(uuid, uuid)',
    'public.assign_team_manager(uuid, uuid, boolean)',
    'public.remove_team_manager(uuid, uuid)',
    'public.set_league_status(uuid, text)',
    'public.delete_league(uuid, text)'
  ] loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end;
$$;
