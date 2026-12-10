import "server-only";
import { fantasyPoints, type StatLine } from "@/domain/scoring/engine";
import type { Position } from "@/domain/settings/schema";
import { flavorForReception } from "@/domain/rankings";
import { createClient } from "@/lib/supabase/server";
import type { LeagueDetail } from "@/server/leagues";
import { leaguePool } from "@/server/transactions";

export type DraftStatus = "scheduled" | "live" | "paused" | "complete";

/** What the draft room polls (computed by the database, so phone clocks don't matter). */
export interface DraftClock {
  status: DraftStatus;
  mode: "live" | "offline";
  currentPick: number;
  total: number;
  onClock: string | null;
  secondsLeft: number | null;
  picksMade: number;
  autoTeams: string[];
  startsAt: string | null;
}

export interface DraftPick {
  overall: number;
  round: number;
  teamId: string;
  playerId: string;
  name: string;
  position: Position;
  team: string | null;
  rank: number | null;
  posRank: number | null;
  /** Ranking value (over replacement), for grades. */
  value: number | null;
  auto: boolean;
}

/** One poll of the draft room: the clock plus picks made after `since`. */
export interface DraftSnapshot extends DraftClock {
  botSeconds: number;
  picks: DraftPick[];
}

/** Clock + new picks in one round trip (ticks the draft first). */
export async function draftSnapshot(seasonId: string, since: number): Promise<DraftSnapshot | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("draft_snapshot", { p_season: seasonId, p_since: since });
  if (error) {
    if (error.code !== "P0002") console.error("[draft_snapshot]", error.code, error.message);
    return null;
  }
  if (!data) return null;
  const snap = data as DraftSnapshot;
  return { ...snap, picks: snap.picks.map((p) => ({ ...p, value: p.value === null ? null : Number(p.value) })) };
}

/** Each NFL team's bye week this season (the regular-season week it doesn't play). */
export async function byeWeeks(season: number): Promise<Record<string, number>> {
  const supabase = await createClient();
  const { data } = await supabase.from("nfl_games").select("week, home_team, away_team").eq("season", season).eq("season_type", "REG");
  const games = data ?? [];
  if (games.length === 0) return {};
  const weeks = [...new Set(games.map((g) => g.week as number))].sort((a, b) => a - b);
  const playing = new Map<number, Set<string>>();
  const teams = new Set<string>();
  for (const g of games) {
    const set = playing.get(g.week as number) ?? new Set<string>();
    set.add(g.home_team as string);
    set.add(g.away_team as string);
    teams.add(g.home_team as string);
    teams.add(g.away_team as string);
    playing.set(g.week as number, set);
  }
  const out: Record<string, number> = {};
  for (const team of teams) {
    const bye = weeks.find((w) => !playing.get(w)!.has(team));
    if (bye) out[team] = bye;
  }
  return out;
}

export interface DraftInfo {
  id: string;
  type: "snake" | "linear";
  rounds: number;
  pickSeconds: number;
  teamOrder: string[];
  clock: DraftClock;
  picks: DraftPick[];
}

/** The draft clock (ticks first: due autopicks happen before we read). */
export async function draftClock(seasonId: string): Promise<DraftClock | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("draft_state", { p_season: seasonId });
  if (error) {
    if (error.code !== "P0002") console.error("[draft_state]", error.code, error.message);
    return null;
  }
  return (data as DraftClock | null) ?? null;
}

export async function getDraft(league: LeagueDetail): Promise<DraftInfo | null> {
  const clock = await draftClock(league.seasonId);
  if (!clock) return null;
  const supabase = await createClient();
  const { data: draft } = await supabase
    .from("drafts")
    .select("id, type, rounds, pick_seconds, team_order")
    .eq("season_id", league.seasonId)
    .maybeSingle();
  if (!draft) return null;
  const { data: rows } = await supabase
    .from("draft_picks")
    .select("overall, round, team_id, player_id, auto, player:nfl_players(full_name, position, team)")
    .eq("draft_id", draft.id)
    .order("overall");
  type Row = {
    overall: number;
    round: number;
    team_id: string;
    player_id: string;
    auto: boolean;
    player: { full_name: string; position: Position; team: string | null } | null;
  };
  const picked = ((rows ?? []) as unknown as Row[]);
  const ranks = await rankMap(league, picked.map((r) => r.player_id));
  return {
    id: draft.id as string,
    type: draft.type as DraftInfo["type"],
    rounds: draft.rounds as number,
    pickSeconds: draft.pick_seconds as number,
    teamOrder: (draft.team_order as string[]) ?? [],
    clock,
    picks: picked.map((r) => ({
      overall: r.overall,
      round: r.round,
      teamId: r.team_id,
      playerId: r.player_id,
      name: r.player?.full_name ?? r.player_id,
      position: r.player?.position ?? "WR",
      team: r.player?.team ?? null,
      rank: ranks.get(r.player_id)?.overall ?? null,
      posRank: ranks.get(r.player_id)?.posRank ?? null,
      value: ranks.get(r.player_id)?.value ?? null,
      auto: r.auto,
    })),
  };
}

export interface DraftablePlayerRow {
  id: string;
  name: string;
  position: Position;
  team: string | null;
  rank: number | null;
  posRank: number | null;
  /** Expected points per game from the rankings. */
  ppg: number | null;
  injury: string | null;
  /** Season points so far, in league scoring where a projection exists. */
  seasonPoints: number;
  projected: number | null;
}

/** The best 300 players not yet on a team, by rank. */
export async function draftablePlayers(league: LeagueDetail): Promise<DraftablePlayerRow[]> {
  const { players } = await leaguePool(league.seasonId, { status: "available", sort: "rank", pageSize: 300 });
  return players.map((p) => ({
    id: p.id,
    name: p.full_name,
    position: p.position,
    team: p.team,
    rank: p.fantasy_rank,
    posRank: p.pos_rank,
    ppg: p.rank_ppg === null ? null : Number(p.rank_ppg),
    injury: p.injury_status,
    seasonPoints: p.ppr_points,
    projected: p.proj_stats ? fantasyPoints(p.proj_stats as StatLine, league.settings.scoring, p.position) : p.proj_points,
  }));
}

/** Current fantasy ranks (league flavor) for some players. */
export async function rankMap(league: LeagueDetail, ids: string[]): Promise<Map<string, { overall: number; posRank: number; value: number }>> {
  if (ids.length === 0) return new Map();
  const supabase = await createClient();
  const { data } = await supabase
    .from("player_ranks")
    .select("player_id, overall, pos_rank, value")
    .eq("season", league.season)
    .eq("flavor", flavorForReception(league.settings.scoring.points.rec))
    .in("player_id", ids);
  return new Map((data ?? []).map((r) => [r.player_id as string, { overall: r.overall as number, posRank: r.pos_rank as number, value: Number(r.value) }]));
}

export async function myQueue(teamId: string): Promise<string[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("draft_queues").select("player_id").eq("team_id", teamId).order("rank");
  return (data ?? []).map((r) => r.player_id as string);
}
