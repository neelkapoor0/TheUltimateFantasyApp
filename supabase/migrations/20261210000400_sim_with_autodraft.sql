-- Skip to my pick, when you're on autodraft yourself: your own picks are bot
-- picks too, so it runs to the end (or to the next real manager).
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
  v_mine_auto boolean;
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
  -- On autodraft yourself, you're a bot too: skip all the way to the end.
  v_mine_auto := v_mine = any (d.auto_teams);
  -- Everyone between now and your next pick must be a bot.
  for k in d.current_pick .. d.rounds * coalesce(array_length(d.team_order, 1), 0) loop
    v_team := public.draft_team_at(d.team_order, d.type, k);
    exit when v_team = v_mine and not v_mine_auto;
    if v_team <> v_mine and not public.draft_is_bot(d.auto_teams, v_team) then
      raise exception 'A real manager picks before you, so you''ll have to wait.' using errcode = '55000';
    end if;
  end loop;
  for i in 1..1000 loop
    select * into d from public.drafts where id = d.id;
    exit when d.status <> 'live';
    v_team := public.draft_team_at(d.team_order, d.type, d.current_pick);
    exit when (v_team = v_mine and not v_mine_auto) or not public.draft_is_bot(d.auto_teams, v_team);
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
