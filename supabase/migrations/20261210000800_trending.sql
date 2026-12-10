-- Players trending across fantasy football (Sleeper's free trending feed):
-- the most added and most dropped players over the last 24 hours. Synced by
-- the players job; readable by any signed-in user, written only by jobs.
create table public.nfl_trending (
  kind text not null check (kind in ('add', 'drop')),
  player_id text not null references public.nfl_players (id) on update cascade on delete cascade,
  count int not null check (count >= 0),
  rank int not null,
  synced_at timestamptz not null default now(),
  primary key (kind, player_id)
);
create index nfl_trending_rank_idx on public.nfl_trending (kind, rank);

alter table public.nfl_trending enable row level security;
revoke all on public.nfl_trending from anon, authenticated;
grant select on public.nfl_trending to authenticated;
grant all on public.nfl_trending to service_role;
create policy nfl_trending_read on public.nfl_trending for select to authenticated using (true);
