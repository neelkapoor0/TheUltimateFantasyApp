-- =============================================================================
-- Foundation: instance settings, profiles, the 13+ age gate, first-user admin.
--
-- Security model (applies to every migration in this folder):
--   * Every table has row-level security enabled.
--   * Supabase grants broad table privileges to `anon` and `authenticated` by
--     default, so each table REVOKEs everything first and then grants only
--     what the app needs. Column-level UPDATE grants keep users from editing
--     protected columns (like birth year or the instance admin).
--   * Rule-bearing writes go through SECURITY DEFINER functions that check
--     auth.uid() themselves and use `set search_path = ''`.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Youngest age someone born in (birth_month, birth_year) could be on `today`.
-- Mirrors src/domain/age/index.ts: during the birth month, assume the birthday
-- hasn't happened yet. Keep the two in sync.
create or replace function public.min_possible_age(birth_month int, birth_year int, today date default current_date)
returns int
language sql
immutable
set search_path = ''
as $$
  select case
    when extract(month from today)::int > birth_month
      then extract(year from today)::int - birth_year
    else extract(year from today)::int - birth_year - 1
  end;
$$;

-- ---------------------------------------------------------------------------
-- Instance settings: one row per deployment.
-- Branding columns are nullable; null means "use the env var default".
-- ---------------------------------------------------------------------------

create table public.instance_settings (
  id boolean primary key default true check (id),
  app_name text check (app_name is null or char_length(app_name) between 1 and 40),
  logo_url text check (logo_url is null or char_length(logo_url) <= 500),
  accent_color text check (accent_color is null or accent_color ~ '^#[0-9a-fA-F]{6}$'),
  currency_name text check (currency_name is null or char_length(currency_name) between 1 and 20),
  -- Safety switches for the whole instance.
  coin_picks_enabled boolean not null default true,
  ai_enabled boolean not null default true,
  photo_uploads_enabled boolean not null default false,
  admin_user_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.instance_settings (id) values (true);

create trigger instance_settings_updated_at
  before update on public.instance_settings
  for each row execute function public.set_updated_at();

alter table public.instance_settings enable row level security;
revoke all on table public.instance_settings from anon, authenticated;

-- Everyone (even signed out) needs the app name and colors for the login page.
grant select on table public.instance_settings to anon, authenticated;
create policy "instance settings are public"
  on public.instance_settings for select
  to anon, authenticated
  using (true);

-- Only the admin may edit, and only these columns (never admin_user_id).
grant update (app_name, logo_url, accent_color, currency_name,
              coin_picks_enabled, ai_enabled, photo_uploads_enabled)
  on table public.instance_settings to authenticated;
create policy "admin edits instance settings"
  on public.instance_settings for update
  to authenticated
  using (admin_user_id = (select auth.uid()))
  with check (admin_user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Profiles: one per auth user, created automatically.
-- We store a display name, a preset avatar, and birth month + year only.
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (display_name is null or char_length(display_name) between 2 and 24),
  -- Preset avatar: an emoji and a background color. No photo uploads by default.
  avatar_emoji text not null default '🏈' check (char_length(avatar_emoji) <= 16),
  avatar_color text not null default '#334155' check (avatar_color ~ '^#[0-9a-fA-F]{6}$'),
  birth_month smallint check (birth_month between 1 and 12),
  birth_year smallint check (birth_year between 1900 and 2200),
  -- Notification quiet hours in the user's local time (hour 0-23).
  -- Teens default to 21:00-08:00 at onboarding; adults default to none.
  quiet_hours_start smallint check (quiet_hours_start between 0 and 23),
  quiet_hours_end smallint check (quiet_hours_end between 0 and 23),
  time_zone text not null default 'UTC' check (char_length(time_zone) <= 64),
  onboarded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Onboarding requires both birth fields together.
  constraint profiles_birth_complete check ((birth_month is null) = (birth_year is null)),
  constraint profiles_onboarded_complete check (
    onboarded_at is null or (display_name is not null and birth_year is not null)
  )
);

create trigger profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

alter table public.profiles enable row level security;
revoke all on table public.profiles from anon, authenticated;

grant select on table public.profiles to authenticated;
create policy "read own profile"
  on public.profiles for select
  to authenticated
  using (id = (select auth.uid()));
-- (Milestone 1 adds a policy so league-mates can see each other's names.)

-- Users may edit cosmetic fields only. Birth date and onboarding status can be
-- set once, through complete_onboarding(), and never changed by the user.
grant update (display_name, avatar_emoji, avatar_color,
              quiet_hours_start, quiet_hours_end, time_zone)
  on table public.profiles to authenticated;
create policy "edit own profile"
  on public.profiles for update
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- New user: create a profile; the very first user becomes the instance admin.
-- ---------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id);

  -- Lock the settings row so two simultaneous first sign-ups can't both win.
  perform 1 from public.instance_settings where id for update;
  update public.instance_settings
     set admin_user_id = new.id
   where id and admin_user_id is null;

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Onboarding: set display name, avatar and birth month/year exactly once.
-- Enforces the 13+ rule in the database. Returns 'ok' or 'under_minimum_age'.
-- On 'under_minimum_age' the app deletes the account (COPPA: we must not keep
-- data from under-13s) using the service role.
-- ---------------------------------------------------------------------------

create or replace function public.complete_onboarding(
  p_display_name text,
  p_avatar_emoji text,
  p_avatar_color text,
  p_birth_month int,
  p_birth_year int,
  p_time_zone text default 'UTC'
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_age int;
  v_teen boolean;
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;

  if p_birth_month is null or p_birth_year is null
     or p_birth_month not between 1 and 12
     or p_birth_year not between 1900 and extract(year from current_date)::int then
    raise exception 'invalid birth month or year' using errcode = '22023';
  end if;

  v_age := public.min_possible_age(p_birth_month, p_birth_year);
  if v_age < 13 then
    return 'under_minimum_age';
  end if;
  v_teen := v_age < 18;

  update public.profiles
     set display_name = btrim(p_display_name),
         avatar_emoji = coalesce(nullif(p_avatar_emoji, ''), avatar_emoji),
         avatar_color = coalesce(nullif(p_avatar_color, ''), avatar_color),
         birth_month = p_birth_month,
         birth_year = p_birth_year,
         time_zone = coalesce(nullif(p_time_zone, ''), 'UTC'),
         quiet_hours_start = case when v_teen then 21 else null end,
         quiet_hours_end = case when v_teen then 8 else null end,
         onboarded_at = now()
   where id = v_uid
     and onboarded_at is null;

  if not found then
    raise exception 'already onboarded' using errcode = '23505';
  end if;

  return 'ok';
end;
$$;

revoke all on function public.complete_onboarding(text, text, text, int, int, text) from public, anon;
grant execute on function public.complete_onboarding(text, text, text, int, int, text) to authenticated;

-- Is a user a teen (might be under 18)? Used by safety rules in later milestones.
create or replace function public.is_teen(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select public.min_possible_age(birth_month, birth_year) < 18
       from public.profiles where id = p_user_id and birth_year is not null),
    true  -- unknown age: apply teen protections
  );
$$;

revoke all on function public.is_teen(uuid) from public, anon;
grant execute on function public.is_teen(uuid) to authenticated;

-- Is the caller the instance admin?
create or replace function public.is_instance_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.instance_settings
     where id and admin_user_id = auth.uid()
  );
$$;

revoke all on function public.is_instance_admin() from public, anon;
grant execute on function public.is_instance_admin() to authenticated;
