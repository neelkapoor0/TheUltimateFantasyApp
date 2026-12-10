import { currentWeek, startedWeeks } from "@/domain/nfl/calendar";
import {
  gamesWithStats,
  scoringForWeek,
  teamWeekScore,
  weekIsComplete,
  type SettingsChange,
  type TeamWeekScore,
  type WeekGame,
  type WeekPlayerInput,
} from "@/domain/matchup";
import { parseSettings } from "@/domain/settings/rules";
import { SLOT_TYPES, type LeagueSettings, type SlotType } from "@/domain/settings/schema";
import type { GameRecord } from "@/providers/types";
import type { LeagueStore, SavedTeamScore, StoredMatchup, WeekReader } from "./store";

export interface WeekScores {
  week: number;
  /** Every game final and every box score in: scores won't change. */
  complete: boolean;
  /** Has any game kicked off? */
  started: boolean;
  games: WeekGame[];
  teams: Map<string, TeamWeekScore>;
}

const SLOTS = new Set<string>(SLOT_TYPES);

/**
 * Score every team in a league for one week. Used by the scoring job and by
 * the matchup pages, so stored and displayed scores always match.
 */
export async function computeWeek(
  reader: WeekReader,
  season: { seasonId: string; nflSeason: number; settings: LeagueSettings; history: SettingsChange[] },
  week: number,
  teamIds: string[],
  now: Date = new Date(),
  cache?: WeekCache,
): Promise<WeekScores> {
  const [lineups, games, stats, projections] = await Promise.all([
    reader.seasonLineups(season.seasonId, week),
    cached(cache?.games, `${season.nflSeason}:${week}`, () => reader.weekGames(season.nflSeason, week)),
    cached(cache?.stats, `${season.nflSeason}:${week}`, () => reader.weekStats(season.nflSeason, week)),
    cached(cache?.projections, `${season.nflSeason}:${week}`, () => reader.weekProjections(season.nflSeason, week)),
  ]);
  const players = await reader.playersByIds([...new Set(lineups.map((l) => l.playerId))]);
  const statsByPlayer = new Map(stats.map((s) => [s.playerId, s]));
  const weekGames: WeekGame[] = games.map((g) => ({ id: g.id, homeTeam: g.homeTeam, awayTeam: g.awayTeam, kickoff: g.kickoff, status: g.status }));
  const statsIn = gamesWithStats(stats);
  const scoring = scoringForWeek(season.settings, season.history, week);

  const byTeam = new Map<string, WeekPlayerInput[]>(teamIds.map((id) => [id, []]));
  for (const l of lineups) {
    const info = players.get(l.playerId);
    if (!info || !SLOTS.has(l.slot)) continue;
    const stat = statsByPlayer.get(l.playerId);
    const list = byTeam.get(l.teamId) ?? [];
    list.push({
      playerId: l.playerId,
      slot: l.slot as SlotType,
      position: info.position,
      // The team they played for that week, if we have their box score.
      team: stat?.team ?? info.team,
      stats: stat?.stats ?? null,
      projection: projections.get(l.playerId) ?? null,
      injuryStatus: info.injuryStatus,
    });
    byTeam.set(l.teamId, list);
  }

  const teams = new Map<string, TeamWeekScore>();
  for (const [teamId, list] of byTeam) {
    teams.set(teamId, teamWeekScore(list, weekGames, statsIn, scoring, season.settings.roster.slots));
  }
  return {
    week,
    complete: weekIsComplete(weekGames, statsIn),
    started: startedWeeks(games, now).includes(week),
    games: weekGames,
    teams,
  };
}

export interface WeekCache {
  games: Map<string, Promise<GameRecord[]>>;
  stats: Map<string, Promise<Awaited<ReturnType<WeekReader["weekStats"]>>>>;
  projections: Map<string, Promise<Awaited<ReturnType<WeekReader["weekProjections"]>>>>;
}

export function newWeekCache(): WeekCache {
  return { games: new Map(), stats: new Map(), projections: new Map() };
}

function cached<T>(map: Map<string, Promise<T>> | undefined, key: string, load: () => Promise<T>): Promise<T> {
  if (!map) return load();
  let hit = map.get(key);
  if (!hit) {
    hit = load();
    map.set(key, hit);
  }
  return hit;
}

/**
 * The scoring job. For every active league in the NFL season:
 *  - weeks that have started and aren't final yet get their lineups frozen
 *    and scores saved; a week turns final once every box score is in;
 *  - the current week is scored too, so projections show before kickoff.
 * Pass `weeks` to rescore specific weeks (even final ones, after a scoring
 * change that recalculates past weeks).
 */
export async function scoreLeagues(
  leagues: LeagueStore,
  allGames: GameRecord[],
  nflSeason: number,
  { weeks, now = new Date() }: { weeks?: number[]; now?: Date } = {},
) {
  const seasons = await leagues.listScoringSeasons(nflSeason);
  const started = new Set(startedWeeks(allGames, now));
  const current = currentWeek(allGames);
  const cache = newWeekCache();
  let scored = 0;
  let finalized = 0;
  const skipped: string[] = [];

  for (const s of seasons) {
    const parsed = parseSettings(s.settings);
    if (!parsed.ok) {
      skipped.push(s.seasonId);
      continue;
    }
    const matchups = await leagues.listMatchups(s.seasonId);
    const byWeek = groupByWeek(matchups);
    const targets = [...byWeek.keys()]
      .filter((w) => (weeks ? weeks.includes(w) : (started.has(w) && byWeek.get(w)!.some((m) => !m.isFinal)) || w === current))
      .sort((a, b) => a - b);

    for (const week of targets) {
      const weekMatchups = byWeek.get(week)!;
      if (started.has(week)) await leagues.freezeLineups(s.seasonId, week);
      const teamIds = [...new Set(weekMatchups.flatMap((m) => (m.awayTeamId ? [m.homeTeamId, m.awayTeamId] : [m.homeTeamId])))];
      const result = await computeWeek(leagues, { seasonId: s.seasonId, nflSeason, settings: parsed.settings, history: s.history }, week, teamIds, now, cache);
      const final = result.complete && started.has(week);
      await leagues.saveWeekScores(s.seasonId, week, toSaved(result), final);
      scored++;
      if (final && weekMatchups.some((m) => !m.isFinal)) finalized++;
    }
  }

  return {
    message: `Scored ${scored} league-weeks across ${seasons.length} leagues (${finalized} newly final)${skipped.length ? `, skipped ${skipped.length} with unreadable settings` : ""}.`,
    details: { season: nflSeason, leagues: seasons.length, scored, finalized, skipped },
  };
}

function groupByWeek(matchups: StoredMatchup[]): Map<number, StoredMatchup[]> {
  const out = new Map<number, StoredMatchup[]>();
  for (const m of matchups) out.set(m.week, [...(out.get(m.week) ?? []), m]);
  return out;
}

function toSaved(result: WeekScores): SavedTeamScore[] {
  return [...result.teams.entries()].map(([teamId, t]) => ({
    team_id: teamId,
    points: t.points,
    projected: t.projected,
    bench_points: t.benchPoints,
    optimal_points: t.optimalPoints,
    players: t.players.map((p) => ({ player_id: p.playerId, slot: p.slot, points: p.points, projected: p.projected })),
  }));
}
