-- A final week's lineup is the frozen snapshot, nothing more. Before this,
-- effective_lineup also added everyone on today's roster as BENCH for any
-- week, so a player picked up or traded for later showed on old benches
-- (twice, for trades) and skewed bench points and coach ratings.
create or replace function public.effective_lineup(p_team uuid, p_week int)
returns table (player_id text, slot text)
language sql stable security definer set search_path = ''
as $$
  with src as (
    select max(week) as w from public.lineup_entries where team_id = p_team and week <= p_week
  ),
  frozen as (
    select exists (
      select 1
        from public.teams t
        join public.matchups m on m.season_id = t.season_id and m.week = p_week and m.is_final
       where t.id = p_team
    ) and exists (
      select 1 from public.lineup_entries where team_id = p_team and week = p_week
    ) as yes
  )
  select l.player_id, l.slot
    from public.lineup_entries l
   where l.team_id = p_team and l.week = p_week
  union all
  select r.player_id, coalesce(l.slot, 'BENCH')
    from public.roster_entries r
    left join public.lineup_entries l
      on l.team_id = p_team and l.week = (select w from src) and l.player_id = r.player_id
   where r.team_id = p_team
     and not (select yes from frozen)
     and not exists (
       select 1 from public.lineup_entries x where x.team_id = p_team and x.week = p_week and x.player_id = r.player_id
     );
$$;
