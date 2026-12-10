import "server-only";
import { cache } from "react";
import type { SettingsChange } from "@/domain/matchup";
import type { Position } from "@/domain/settings/schema";
import { computeStandings, type MatchupResult, type StandingRow } from "@/domain/standings";
import { createClient } from "@/lib/supabase/server";
import { computeWeek, type WeekScores } from "@/server/jobs/league-scoring";
import type { StoredMatchup } from "@/server/jobs/store";
import { supabaseWeekReader } from "@/server/jobs/supabase-store";
import type { LeagueDetail } from "@/server/leagues";

export interface PlayerInfo {
  id: string;
  name: string;
  position: Position;
  team: string | null;
  injuryStatus: string | null;
}

export interface WeekView {
  week: number;
  /** The league's current week (earliest NFL week with an unfinished game). */
  currentWeek: number;
  /** Weeks that have matchups, in order. */
  weeks: number[];
  matchups: StoredMatchup[];
  allMatchups: StoredMatchup[];
  scores: WeekScores;
  players: Map<string, PlayerInfo>;
  /** Player ids whose game has kicked off (by this server's clock; the database re-checks). */
  locked: Set<string>;
}

export const leagueCurrentWeek = cache(async (seasonId: string): Promise<number> => {
  const supabase = await createClient();
  const { data } = await supabase.rpc("league_current_week", { p_season: seasonId });
  return typeof data === "number" && data > 0 ? data : 1;
});

async function scoringHistory(seasonId: string): Promise<SettingsChange[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("league_settings_history")
    .select("section, apply_mode, effective_week, changed_at, previous")
    .eq("season_id", seasonId)
    .eq("section", "scoring");
  return (data ?? []).map((h) => ({
    section: h.section,
    applyMode: h.apply_mode,
    effectiveWeek: h.effective_week,
    changedAt: h.changed_at,
    previous: h.previous,
  }));
}

/** Clamp a requested week to something sensible, defaulting to the current week. */
export function pickWeek(raw: string | string[] | undefined, fallback: number): number {
  const n = Number(Array.isArray(raw) ? raw[0] : raw);
  return Number.isInteger(n) && n >= 1 && n <= 22 ? n : fallback;
}

/** Everything the lineup, matchup and scoreboard pages need for one week. */
export async function getWeekView(league: LeagueDetail, requestedWeek?: number): Promise<WeekView> {
  const supabase = await createClient();
  const reader = supabaseWeekReader(supabase);
  const [currentWeek, allMatchups, history] = await Promise.all([
    leagueCurrentWeek(league.seasonId),
    reader.listMatchups(league.seasonId),
    scoringHistory(league.seasonId),
  ]);
  const scheduled = [...new Set(allMatchups.map((m) => m.week))].sort((a, b) => a - b);
  // Past the end of the schedule (e.g. after the regular season), open on its last week.
  const week = requestedWeek ?? (scheduled.length > 0 && currentWeek > scheduled.at(-1)! ? scheduled.at(-1)! : currentWeek);
  const scores = await computeWeek(
    reader,
    { seasonId: league.seasonId, nflSeason: league.season, settings: league.settings, history },
    week,
    league.teams.map((t) => t.id),
  );

  const ids = [...new Set([...scores.teams.values()].flatMap((t) => t.players.map((p) => p.playerId)))];
  const players = new Map<string, PlayerInfo>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await supabase.from("nfl_players").select("id, full_name, position, team, injury_status").in("id", ids.slice(i, i + 200));
    for (const p of data ?? []) {
      players.set(p.id, { id: p.id, name: p.full_name, position: p.position, team: p.team, injuryStatus: p.injury_status });
    }
  }

  // A display hint only: set_lineup enforces locks with the database clock.
  const now = Date.now();
  const locked = new Set<string>();
  for (const team of scores.teams.values()) {
    for (const p of team.players) if (p.kickoff && Date.parse(p.kickoff) <= now) locked.add(p.playerId);
  }

  return {
    week,
    currentWeek,
    weeks: scheduled,
    matchups: allMatchups.filter((m) => m.week === week),
    allMatchups,
    scores,
    players,
    locked,
  };
}

export type MatchupStatus = "final" | "live" | "upcoming";

export interface MatchupSide {
  teamId: string;
  points: number;
  projected: number;
}

/**
 * Scores to show for a matchup. Final matchups use the stored result (what
 * standings use); otherwise the live computation.
 */
export function matchupScore(view: WeekView, m: StoredMatchup): { status: MatchupStatus; home: MatchupSide; away: MatchupSide | null } {
  const side = (teamId: string, storedPoints: number): MatchupSide => {
    const live = view.scores.teams.get(teamId);
    return m.isFinal
      ? { teamId, points: storedPoints, projected: storedPoints }
      : { teamId, points: live?.points ?? 0, projected: live?.projected ?? 0 };
  };
  return {
    status: m.isFinal ? "final" : view.scores.started ? "live" : "upcoming",
    home: side(m.homeTeamId, m.homePoints),
    away: m.awayTeamId ? side(m.awayTeamId, m.awayPoints) : null,
  };
}

/** Regular-season standings from final matchups, using the league's tiebreakers. */
export async function getStandings(league: LeagueDetail): Promise<{ rows: StandingRow[]; anyFinal: boolean }> {
  const reader = supabaseWeekReader(await createClient());
  const matchups = (await reader.listMatchups(league.seasonId)).filter((m) => m.kind === "regular");
  const results: MatchupResult[] = matchups.map((m) => ({
    week: m.week,
    home: m.homeTeamId,
    away: m.awayTeamId,
    homePoints: m.homePoints,
    awayPoints: m.awayPoints,
    final: m.isFinal,
  }));
  // A stable seed per season, so the "random" tiebreaker doesn't change on reload.
  const seed = [...league.seasonId].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);
  return {
    rows: computeStandings(league.teams.map((t) => t.id), results, league.settings.schedule.tiebreakers, seed),
    anyFinal: results.some((r) => r.final),
  };
}
