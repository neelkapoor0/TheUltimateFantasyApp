-- =============================================================================
-- Reactions: a fixed set of emoji on league moves (adds, drops, trades) and
-- final matchups. No free text, so nothing to moderate before league chat
-- (M7). Members read; toggle_reaction() is the only way to write.
-- =============================================================================

create table public.reactions (
  season_id uuid not null references public.league_seasons (id) on delete cascade,
  target_kind text not null check (target_kind in ('move', 'matchup')),
  target_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  emoji text not null check (emoji in ('🔥', '💀', '🐐', '😭', '🧢')),
  created_at timestamptz not null default now(),
  primary key (target_kind, target_id, user_id, emoji)
);
create index reactions_target_idx on public.reactions (season_id, target_kind, target_id);

alter table public.reactions enable row level security;
revoke all on public.reactions from anon, authenticated;
grant select on public.reactions to authenticated;
grant all on public.reactions to service_role;
create policy reactions_member_read on public.reactions
  for select to authenticated using (public.is_league_member(public.season_league(season_id)));

-- Add or remove my reaction. Returns true when it's now on.
create or replace function public.toggle_reaction(p_kind text, p_target uuid, p_emoji text)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_season uuid;
  v_league uuid;
begin
  if p_kind = 'move' then
    select season_id into v_season from public.transactions where id = p_target;
  elsif p_kind = 'matchup' then
    select season_id into v_season from public.matchups where id = p_target and is_final;
  end if;
  v_league := public.season_league(v_season);
  if v_season is null or auth.uid() is null or not public.is_league_member(v_league) then
    raise exception 'Not found.' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.league_members where league_id = v_league and user_id = auth.uid() and muted_until > now()) then
    raise exception 'You''re muted in this league for now.' using errcode = '42501';
  end if;
  if p_emoji not in ('🔥', '💀', '🐐', '😭', '🧢') then
    raise exception 'Pick one of the reactions.' using errcode = '22023';
  end if;

  delete from public.reactions where target_kind = p_kind and target_id = p_target and user_id = auth.uid() and emoji = p_emoji;
  if found then
    return false;
  end if;
  insert into public.reactions (season_id, target_kind, target_id, user_id, emoji) values (v_season, p_kind, p_target, auth.uid(), p_emoji);
  return true;
end;
$$;

revoke all on function public.toggle_reaction(text, uuid, text) from public, anon;
grant execute on function public.toggle_reaction(text, uuid, text) to authenticated;
