import { optimalLineup } from "@/domain/lineup";
import { scoreStats, type ScoreLine, type StatLine } from "@/domain/scoring/engine";
import { parseSettings } from "@/domain/settings/rules";
import type { LeagueSettings, Position, RosterSlots, ScoringSettings, SlotType } from "@/domain/settings/schema";

/**
 * Weekly fantasy scores, shared by the scoring job (which stores them) and the
 * matchup pages (which show them live), so both always agree.
 *
 * Free box scores arrive overnight and only list players who recorded a stat,
 * so "no stat row" can mean "zero" or "not loaded yet". That is decided per
 * game (see gamesWithStats). A week is final only when every game is final
 * AND its stats are in. The stats sync uses the same rule to decide which
 * weeks still need fetching.
 */

export type GameState = "bye" | "scheduled" | "in_progress" | "final";

export interface WeekGame {
  id: string;
  homeTeam: string;
  awayTeam: string;
  kickoff: string;
  status: "scheduled" | "in_progress" | "final";
}

export interface WeekPlayerInput {
  playerId: string;
  slot: SlotType;
  position: Position;
  /** The player's NFL team that week (from the stat row if there is one). */
  team: string | null;
  stats: StatLine | null;
  projection: StatLine | null;
  injuryStatus?: string | null;
}

export interface PlayerWeekScore {
  playerId: string;
  slot: SlotType;
  position: Position;
  /** Actual points so far (0 until the game's stats are in). */
  points: number;
  /** Best estimate of the final: actual once in, otherwise the projection. */
  projected: number;
  game: GameState;
  /** True once this player's actual points are known for good. */
  done: boolean;
  kickoff: string | null;
  opponent: string | null;
  isHome: boolean | null;
  lines: ScoreLine[];
}

export interface TeamWeekScore {
  points: number;
  projected: number;
  benchPoints: number;
  optimalPoints: number;
  players: PlayerWeekScore[];
}

const isStarter = (slot: SlotType) => slot !== "BENCH" && slot !== "IR";
const toCents = (n: number) => Math.round(n * 100);

/**
 * Game ids whose box score has arrived. D/ST lines (player id = team) come
 * from a different nflverse file than player lines, so a game counts only
 * with both defenses AND at least one player row. Checked against the 2026
 * season: every played game has exactly two D/ST lines.
 */
export function gamesWithStats(stats: Array<{ gameId: string; playerId: string; team: string | null }>): Set<string> {
  const defenses = new Map<string, Set<string>>();
  const players = new Set<string>();
  for (const s of stats) {
    if (s.team && s.playerId === s.team) {
      const set = defenses.get(s.gameId) ?? new Set<string>();
      set.add(s.team);
      defenses.set(s.gameId, set);
    } else {
      players.add(s.gameId);
    }
  }
  return new Set([...players].filter((g) => (defenses.get(g)?.size ?? 0) >= 2));
}

/** True when every game of the week is final and its stats have arrived. */
export function weekIsComplete(games: WeekGame[], statsIn: Set<string>): boolean {
  return games.length > 0 && games.every((g) => g.status === "final" && statsIn.has(g.id));
}

function findGame(games: WeekGame[], team: string | null): WeekGame | null {
  if (!team) return null;
  return games.find((g) => g.homeTeam === team || g.awayTeam === team) ?? null;
}

export function scorePlayerWeek(
  p: WeekPlayerInput,
  games: WeekGame[],
  statsIn: Set<string>,
  scoring: ScoringSettings,
): PlayerWeekScore {
  const game = findGame(games, p.team);
  const base = {
    playerId: p.playerId,
    slot: p.slot,
    position: p.position,
    kickoff: game?.kickoff ?? null,
    opponent: game ? (game.homeTeam === p.team ? game.awayTeam : game.homeTeam) : null,
    isHome: game ? game.homeTeam === p.team : null,
  };
  if (!game) {
    // A bye (or a free agent with no team): nothing to score.
    return { ...base, points: 0, projected: 0, game: "bye", done: games.length > 0, lines: [] };
  }

  const actual = p.stats ? scoreStats(p.stats, scoring, p.position) : { total: 0, lines: [] };
  const projection = p.projection ? scoreStats(p.projection, scoring, p.position).total : 0;
  const arrived = statsIn.has(game.id);
  const done = game.status === "final" && arrived;

  let projected: number;
  if (done) projected = actual.total;
  else if (p.stats) projected = Math.max(actual.total, projection); // a live provider mid-game
  else projected = projection;

  return { ...base, points: actual.total, projected, game: game.status, done, lines: actual.lines };
}

/** Score a team's week: starters count, bench and IR don't. */
export function teamWeekScore(
  players: WeekPlayerInput[],
  games: WeekGame[],
  statsIn: Set<string>,
  scoring: ScoringSettings,
  slots: RosterSlots,
): TeamWeekScore {
  const scored = players.map((p) => scorePlayerWeek(p, games, statsIn, scoring));
  let points = 0;
  let projected = 0;
  let bench = 0;
  for (const s of scored) {
    if (isStarter(s.slot)) {
      points += toCents(s.points);
      projected += toCents(s.projected);
    } else if (s.slot === "BENCH") {
      bench += toCents(s.points);
    }
  }

  // The best lineup in hindsight (for insights). IR players can't start.
  const pool = scored.filter((s) => s.slot !== "IR");
  const best = optimalLineup(
    pool.map((s) => ({ playerId: s.playerId, position: s.position, points: s.points })),
    { ...slots, IR: 0 },
  );
  const byId = new Map(pool.map((s) => [s.playerId, s.points]));
  const optimal = best.filter((a) => isStarter(a.slot)).reduce((n, a) => n + toCents(byId.get(a.playerId) ?? 0), 0);

  return { points: points / 100, projected: projected / 100, benchPoints: bench / 100, optimalPoints: optimal / 100, players: scored };
}

// ---------------------------------------------------------------------------
// Which scoring rules apply to a week
// ---------------------------------------------------------------------------

export interface SettingsChange {
  section: string;
  applyMode: "immediate" | "forward" | "recalculate";
  effectiveWeek: number | null;
  changedAt: string;
  /** The whole settings document before the change. */
  previous: unknown;
}

/**
 * The scoring rules for a week. A mid-season change saved as "apply starting
 * in week N" doesn't touch earlier weeks, so for those weeks we walk back
 * through such changes (newest first) and use the rules from before them.
 * The first change that does apply to the week (immediate, recalculate, or
 * forward from an earlier week) stops the walk.
 */
export function scoringForWeek(current: LeagueSettings, history: SettingsChange[], week: number): ScoringSettings {
  let scoring = current.scoring;
  const changes = history
    .filter((h) => h.section === "scoring")
    .sort((a, b) => Date.parse(b.changedAt) - Date.parse(a.changedAt));
  for (const change of changes) {
    const skipsThisWeek = change.applyMode === "forward" && change.effectiveWeek !== null && week < change.effectiveWeek;
    if (!skipsThisWeek) break;
    const before = parseSettings(change.previous);
    if (!before.ok) break; // Can't read the old rules; use what we have.
    scoring = before.settings.scoring;
  }
  return scoring;
}
