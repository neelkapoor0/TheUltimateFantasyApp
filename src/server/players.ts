import "server-only";
import { notFound } from "next/navigation";
import { currentWeek, seasonForDate } from "@/domain/nfl/calendar";
import type { StatLine } from "@/domain/scoring/engine";
import type { Position } from "@/domain/settings/schema";
import { createClient } from "@/lib/supabase/server";
import { listMyLeagues } from "@/server/leagues";

export interface PlayerRow {
  id: string;
  full_name: string;
  position: Position;
  team: string | null;
  injury_status: string | null;
  search_rank: number | null;
}

export interface PlayerDetail extends PlayerRow {
  jersey_number: number | null;
  status: string | null;
  injury_body_part: string | null;
  injury_notes: string | null;
  age: number | null;
  years_exp: number | null;
  college: string | null;
  team_info: { city: string; name: string; color: string } | null;
}

export interface GameRow {
  id: string;
  season: number;
  week: number;
  home_team: string;
  away_team: string;
  kickoff: string;
  status: "scheduled" | "in_progress" | "final";
  home_score: number | null;
  away_score: number | null;
}

const PAGE_SIZE = 50;

export type PlayerSort = "rank" | "points" | "projected";
export const PLAYER_SORTS: readonly PlayerSort[] = ["rank", "points", "projected"];

export interface BrowseRow {
  id: string;
  full_name: string;
  position: Position;
  team: string | null;
  injury_status: string | null;
  search_rank: number | null;
  /** Our fantasy rank (PPR overall, or the league's flavor in league lists). */
  fantasy_rank: number | null;
  pos_rank: number | null;
  rank_ppg: number | null;
  games: number;
  ppr_points: number;
  last_week: number | null;
  last_stats: StatLine | null;
  proj_stats: StatLine | null;
  proj_points: number | null;
}

/** One page of the player browser, with season totals and this week's projection. */
export async function browsePlayers(opts: {
  season: number;
  week: number | null;
  q?: string;
  position?: string;
  team?: string;
  sort?: PlayerSort;
  includeInactive?: boolean;
  page?: number;
  pageSize?: number;
}): Promise<{ players: BrowseRow[]; total: number; pageSize: number }> {
  const supabase = await createClient();
  const pageSize = opts.pageSize ?? PAGE_SIZE;
  const page = Math.max(0, opts.page ?? 0);
  const q = opts.q?.trim().replace(/[%_\\,()]/g, "") || null;
  const { data, error } = await supabase.rpc("browse_players", {
    p_season: opts.season,
    p_week: opts.week ?? 0,
    p_q: q,
    p_position: opts.position || null,
    p_team: opts.team || null,
    p_sort: opts.sort ?? "rank",
    p_include_inactive: opts.includeInactive ?? false,
    p_limit: (page + 1) * pageSize,
    p_offset: 0,
  });
  if (error) throw new Error(`browse players: ${error.message}`);
  const rows = (data ?? []) as Array<BrowseRow & { total_count: number | string; ppr_points: number | string; proj_points: number | string | null }>;
  return {
    players: rows.map((r) => ({ ...r, ppr_points: Number(r.ppr_points), proj_points: r.proj_points === null ? null : Number(r.proj_points) })),
    total: rows.length ? Number(rows[0].total_count) : 0,
    pageSize,
  };
}

/** The current NFL season and week, from the synced schedule. */
export async function getNflWeek(): Promise<{ season: number; week: number | null }> {
  const supabase = await createClient();
  const season = seasonForDate(new Date());
  const { data } = await supabase
    .from("nfl_games")
    .select("season, week, kickoff, status, home_team, away_team")
    .eq("season", season);
  const games = (data ?? []).map((g) => ({ season: g.season, week: g.week, kickoff: g.kickoff, status: g.status, homeTeam: g.home_team, awayTeam: g.away_team }));
  return { season, week: currentWeek(games) };
}

export async function searchPlayers(opts: { q?: string; position?: string; team?: string; page?: number }) {
  const supabase = await createClient();
  const page = Math.max(0, opts.page ?? 0);
  let query = supabase
    .from("nfl_players")
    .select("id, full_name, position, team, injury_status, search_rank", { count: "exact" })
    .eq("active", true)
    .order("search_rank", { ascending: true, nullsFirst: false })
    .order("full_name")
    .range(0, (page + 1) * PAGE_SIZE - 1);
  if (opts.position) query = query.eq("position", opts.position);
  if (opts.team) query = query.eq("team", opts.team);
  const q = opts.q?.trim().replace(/[%_\\,()]/g, "");
  if (q) query = query.ilike("full_name", `%${q}%`);
  const { data, count } = await query;
  return { players: (data ?? []) as PlayerRow[], total: count ?? 0, pageSize: PAGE_SIZE };
}

export async function projectionsFor(ids: string[], season: number, week: number): Promise<Map<string, StatLine>> {
  if (ids.length === 0) return new Map();
  const supabase = await createClient();
  const { data } = await supabase.from("projections").select("player_id, stats").eq("season", season).eq("week", week).in("player_id", ids);
  return new Map((data ?? []).map((r) => [r.player_id as string, r.stats as StatLine]));
}

export async function getPlayer(id: string) {
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(id)) notFound();
  const supabase = await createClient();
  const { data: player } = await supabase
    .from("nfl_players")
    .select("id, full_name, position, team, injury_status, search_rank, jersey_number, status, injury_body_part, injury_notes, age, years_exp, college")
    .eq("id", id)
    .maybeSingle();
  if (!player) notFound();

  const { season, week } = await getNflWeek();
  const [teamInfo, stats, games, bye, projection] = await Promise.all([
    player.team ? supabase.from("nfl_teams").select("city, name, color").eq("abbr", player.team).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("player_game_stats").select("game_id, week, opponent, stats, is_final").eq("player_id", id).eq("season", season).order("week"),
    player.team
      ? supabase
          .from("nfl_games")
          .select("id, season, week, home_team, away_team, kickoff, status, home_score, away_score")
          .eq("season", season)
          .or(`home_team.eq.${player.team},away_team.eq.${player.team}`)
          .order("week")
      : Promise.resolve({ data: [] }),
    player.team ? supabase.rpc("nfl_bye_week", { p_team: player.team, p_season: season }) : Promise.resolve({ data: null }),
    week ? supabase.from("projections").select("stats").eq("player_id", id).eq("season", season).eq("week", week).maybeSingle() : Promise.resolve({ data: null }),
  ]);

  return {
    player: { ...(player as Omit<PlayerDetail, "team_info">), team_info: (teamInfo.data as PlayerDetail["team_info"]) ?? null } as PlayerDetail,
    season,
    week,
    gameLog: (stats.data ?? []) as Array<{ game_id: string; week: number; opponent: string | null; stats: StatLine; is_final: boolean }>,
    games: (games.data ?? []) as GameRow[],
    byeWeek: (bye.data as number | null) ?? null,
    projection: ((projection.data as { stats: StatLine } | null)?.stats ?? null) as StatLine | null,
  };
}

export interface Ownership {
  leagueId: string;
  leagueName: string;
  team: { id: string; name: string; logo_emoji: string; logo_color: string } | null;
  mine: boolean;
}

/** Who rosters a player in each of the user's active leagues (RLS keeps it to their leagues). */
export async function playerOwnership(playerId: string, userId: string): Promise<Ownership[]> {
  const leagues = (await listMyLeagues(userId)).filter((l) => l.status === "active" && l.season !== null);
  if (leagues.length === 0) return [];
  const supabase = await createClient();
  // Current seasons only: last year's rosters don't count.
  const { data: current } = await supabase
    .from("leagues")
    .select("id, current_season_id")
    .in("id", leagues.map((l) => l.id));
  const leagueOfSeason = new Map((current ?? []).filter((l) => l.current_season_id).map((l) => [l.current_season_id as string, l.id as string]));
  const { data: entries } = await supabase
    .from("roster_entries")
    .select("season_id, teams(id, name, logo_emoji, logo_color)")
    .eq("player_id", playerId)
    .in("season_id", [...leagueOfSeason.keys()]);
  const owner = new Map<string, Ownership["team"]>();
  for (const e of entries ?? []) {
    const league = leagueOfSeason.get(e.season_id as string);
    const team = (Array.isArray(e.teams) ? e.teams[0] : e.teams) as Ownership["team"];
    if (league && team) owner.set(league, team);
  }
  return leagues.map((l) => {
    const team = owner.get(l.id) ?? null;
    return { leagueId: l.id, leagueName: l.name, team, mine: !!team && team.id === l.myTeam?.id };
  });
}

export interface TrendingPlayer {
  id: string;
  name: string;
  position: Position;
  team: string | null;
  count: number;
}

/**
 * Who's moving: the most added and dropped players across fantasy football
 * (synced daily from the players feed), and the most added in this
 * instance's own leagues over the last week (counts only, no league names).
 */
export async function trendingPlayers(season: number, limit = 5): Promise<{ added: TrendingPlayer[]; dropped: TrendingPlayer[]; here: TrendingPlayer[] }> {
  const supabase = await createClient();
  type Joined = { kind: "add" | "drop"; count: number; player: { id: string; full_name: string; position: Position; team: string | null } | null };
  const [{ data: feed }, { data: local }] = await Promise.all([
    supabase.from("nfl_trending").select("kind, count, player:nfl_players(id, full_name, position, team)").lte("rank", limit).order("rank"),
    supabase.rpc("trending_players", { p_season: season, p_limit: limit }),
  ]);
  const rows = (feed ?? []) as unknown as Joined[];
  const pick = (kind: "add" | "drop") =>
    rows.flatMap((r) => (r.kind === kind && r.player ? [{ id: r.player.id, name: r.player.full_name, position: r.player.position, team: r.player.team, count: r.count }] : []));
  const localRows = (local ?? []) as Array<{ player_id: string; adds: number }>;
  let here: TrendingPlayer[] = [];
  if (localRows.length) {
    const { data: players } = await supabase.from("nfl_players").select("id, full_name, position, team").in("id", localRows.map((r) => r.player_id));
    const byId = new Map((players ?? []).map((p) => [p.id as string, p]));
    here = localRows.flatMap((r) => {
      const p = byId.get(r.player_id);
      return p ? [{ id: p.id as string, name: p.full_name as string, position: p.position as Position, team: p.team as string | null, count: r.adds }] : [];
    });
  }
  return { added: pick("add"), dropped: pick("drop"), here };
}
