import type { StatLine } from "@/domain/scoring/engine";

/**
 * In-house projections. Deliberately simple and explainable:
 *  1. a recency-weighted average of the player's recent games,
 *  2. blended with last season's average when this season is young,
 *  3. scaled by how generous the opponent has been to that position,
 *  4. scaled by injury status, and zero on a bye.
 * Output is a projected stat line, so every league's own scoring applies.
 */

export interface GameStats {
  season: number;
  week: number;
  stats: StatLine;
}

export interface ProjectionInput {
  /** This season's games before the target week, any order. */
  recent: GameStats[];
  /** Per-game average from last season, if known. */
  priorSeasonAverage?: StatLine | null;
  /** >1 means the opponent allows more than average to this position. */
  opponentFactor?: number;
  injuryStatus?: string | null;
  onBye?: boolean;
}

/** Most recent first: 1, 0.85, 0.72, ... over the last six games. */
export const RECENCY_WEIGHTS = [1, 0.85, 0.72, 0.61, 0.52, 0.44];

/** Games of this season it takes before we stop leaning on last season. */
const FULL_TRUST_GAMES = 4;

export const INJURY_MULTIPLIERS: Record<string, number> = {
  out: 0,
  ir: 0,
  pup: 0,
  sus: 0,
  na: 0,
  doubtful: 0.25,
  questionable: 0.85,
};

/** Tier stats (points/yards allowed) are averaged, not scaled by the opponent. */
const UNSCALED = new Set(["dst_pts_allowed", "dst_yds_allowed"]);

export function weightedAverage(games: GameStats[]): StatLine {
  const sorted = games.slice().sort((a, b) => b.season - a.season || b.week - a.week).slice(0, RECENCY_WEIGHTS.length);
  const totals: Record<string, number> = {};
  let weightSum = 0;
  sorted.forEach((game, i) => {
    const w = RECENCY_WEIGHTS[i];
    weightSum += w;
    for (const [key, value] of Object.entries(game.stats)) {
      if (typeof value === "number") totals[key] = (totals[key] ?? 0) + value * w;
    }
  });
  if (weightSum === 0) return {};
  return Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, v / weightSum])) as StatLine;
}

export function blend(a: StatLine, b: StatLine, weightA: number): StatLine {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  const out: Record<string, number> = {};
  for (const key of keys) {
    const va = (a as Record<string, number>)[key] ?? 0;
    const vb = (b as Record<string, number>)[key] ?? 0;
    out[key] = va * weightA + vb * (1 - weightA);
  }
  return out as StatLine;
}

export function injuryMultiplier(status: string | null | undefined): number {
  if (!status) return 1;
  return INJURY_MULTIPLIERS[status.trim().toLowerCase()] ?? 1;
}

export function projectStats(input: ProjectionInput): StatLine {
  if (input.onBye) return {};
  const injury = injuryMultiplier(input.injuryStatus);
  if (injury === 0) return {};

  const current = weightedAverage(input.recent);
  const games = Math.min(input.recent.length, FULL_TRUST_GAMES);
  let base: StatLine;
  if (input.priorSeasonAverage && games < FULL_TRUST_GAMES) {
    base = blend(current, input.priorSeasonAverage, games / FULL_TRUST_GAMES);
  } else {
    base = current;
  }

  const factor = clamp(input.opponentFactor ?? 1, 0.75, 1.25);
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(base)) {
    if (typeof value !== "number" || value === 0) continue;
    const scaled = UNSCALED.has(key) ? value : value * factor * injury;
    out[key] = round2(scaled);
  }
  return out as StatLine;
}

/**
 * How generous each defense is to a position: points it allows per game
 * divided by the league average, shrunk toward 1 when the sample is small.
 */
export function opponentFactors(allowed: Array<{ defense: string; points: number; games: number }>, shrinkGames = 4): Map<string, number> {
  const totalPoints = allowed.reduce((n, a) => n + a.points, 0);
  const totalGames = allowed.reduce((n, a) => n + a.games, 0);
  const leagueAvg = totalGames > 0 ? totalPoints / totalGames : 0;
  const result = new Map<string, number>();
  for (const a of allowed) {
    if (leagueAvg <= 0 || a.games === 0) {
      result.set(a.defense, 1);
      continue;
    }
    const raw = a.points / a.games / leagueAvg;
    const trust = a.games / (a.games + shrinkGames);
    result.set(a.defense, round2(1 + (raw - 1) * trust));
  }
  return result;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const round2 = (n: number) => Math.round(n * 100) / 100;
