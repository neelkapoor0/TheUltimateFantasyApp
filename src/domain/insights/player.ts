import type { RankFlavor } from "@/domain/rankings";
import type { Position } from "@/domain/settings/schema";

/**
 * Player "vibes": how a player's season has actually gone, beyond the
 * average. Computed by the rankings job for every flavor and stored with the
 * ranks, so list rows can show them without fetching game logs.
 */

export interface Vibes {
  games: number;
  /** Season points per game. */
  avg: number;
  /** Average of the last three games. */
  last3: number;
  /** Share of games at or above the boom line, 0–1. */
  boom: number;
  /** Share of games at or below the bust line, 0–1. */
  bust: number;
  /** 20th / 80th percentile game. */
  floor: number;
  ceiling: number;
  /** 0–100: higher = steadier week to week. */
  consistency: number;
}

/** Boom and bust lines in PPR points. Half-PPR and standard shift down for pass catchers. */
const LINES: Record<Position, { boom: number; bust: number; catcher: boolean }> = {
  QB: { boom: 25, bust: 12, catcher: false },
  RB: { boom: 20, bust: 7, catcher: true },
  WR: { boom: 20, bust: 7, catcher: true },
  TE: { boom: 15, bust: 5, catcher: true },
  K: { boom: 12, bust: 5, catcher: false },
  DST: { boom: 12, bust: 3, catcher: false },
};
const CATCHER_SHIFT: Record<RankFlavor, { boom: number; bust: number }> = {
  ppr: { boom: 0, bust: 0 },
  half: { boom: 2, bust: 1 },
  std: { boom: 4, bust: 2 },
};

export function boomBustLines(position: Position, flavor: RankFlavor): { boom: number; bust: number } {
  const l = LINES[position];
  const shift = l.catcher ? CATCHER_SHIFT[flavor] : { boom: 0, bust: 0 };
  return { boom: l.boom - shift.boom, bust: l.bust - shift.bust };
}

/** Fewest games before we'll describe a player's season. */
export const MIN_GAMES = 4;

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const i = (sorted.length - 1) * p;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}

/**
 * Vibes from a player's games in week order, or null with too few games to
 * say anything honest.
 */
export function vibes(points: number[], position: Position, flavor: RankFlavor): Vibes | null {
  if (points.length < MIN_GAMES) return null;
  const n = points.length;
  const avg = points.reduce((a, b) => a + b, 0) / n;
  const last3 = points.slice(-3).reduce((a, b) => a + b, 0) / Math.min(3, n);
  const lines = boomBustLines(position, flavor);
  const sorted = [...points].sort((a, b) => a - b);
  const sd = Math.sqrt(points.reduce((s, x) => s + (x - avg) ** 2, 0) / (n - 1));
  return {
    games: n,
    avg: round1(avg),
    last3: round1(last3),
    boom: round2(points.filter((x) => x >= lines.boom).length / n),
    bust: round2(points.filter((x) => x <= lines.bust).length / n),
    floor: round1(percentile(sorted, 0.2)),
    ceiling: round1(percentile(sorted, 0.8)),
    consistency: avg <= 0 ? 0 : Math.max(0, Math.min(100, Math.round(100 * (1 - sd / avg)))),
  };
}

export type Heat = "hot" | "cold" | null;

/**
 * 🔥 or 🧊: the last three games against the season average. Needs a real
 * gap both in percent and in points, so a kicker going 6 → 8 isn't "on fire".
 */
/** Tuned on real data: at 25% / 3 points, about 4 in 10 free-agent QBs were "on fire". */
const HEAT_SHARE = 0.3;
const HEAT_POINTS = 4;

export function heat(v: Pick<Vibes, "avg" | "last3" | "games"> | null): { heat: Heat; delta: number } {
  if (!v || v.games < MIN_GAMES || v.avg <= 0) return { heat: null, delta: 0 };
  const delta = (v.last3 - v.avg) / v.avg;
  const gap = Math.abs(v.last3 - v.avg);
  if (delta >= HEAT_SHARE && gap >= HEAT_POINTS) return { heat: "hot", delta };
  if (delta <= -HEAT_SHARE && gap >= HEAT_POINTS) return { heat: "cold", delta };
  return { heat: null, delta };
}

// ---------------------------------------------------------------------------
// Matchups: points each defense allows to each position
// ---------------------------------------------------------------------------

export interface DefenseAllowed {
  defense: string;
  position: Position;
  /** Fantasy points per game allowed to that position (all players combined). */
  ppg: number;
  /** 1 = allows the fewest (toughest), 32 = allows the most (softest). */
  rank: number;
}

/** Rank defenses by points allowed per position, from per-game totals. */
export function defenseRanks(rows: Array<{ defense: string; position: Position; gameId: string; points: number }>): DefenseAllowed[] {
  const totals = new Map<string, { points: number; games: Set<string> }>();
  for (const r of rows) {
    const key = `${r.position}|${r.defense}`;
    const t = totals.get(key) ?? { points: 0, games: new Set<string>() };
    t.points += r.points;
    t.games.add(r.gameId);
    totals.set(key, t);
  }
  const byPos = new Map<Position, Array<{ defense: string; ppg: number }>>();
  for (const [key, t] of totals) {
    const [position, defense] = key.split("|") as [Position, string];
    byPos.set(position, [...(byPos.get(position) ?? []), { defense, ppg: t.points / t.games.size }]);
  }
  const out: DefenseAllowed[] = [];
  for (const [position, list] of byPos) {
    list.sort((a, b) => a.ppg - b.ppg || a.defense.localeCompare(b.defense));
    list.forEach((d, i) => out.push({ defense: d.defense, position, ppg: round1(d.ppg), rank: i + 1 }));
  }
  return out;
}

export type MatchupGrade = "smash" | "good" | "neutral" | "tough" | "avoid";

/** Grade a matchup from the opponent's rank (1 = toughest of `teams`). */
export function matchupGrade(rank: number, teams = 32): MatchupGrade {
  const share = rank / teams;
  if (share > 0.84) return "smash";
  if (share > 0.65) return "good";
  if (share <= 0.16) return "avoid";
  if (share <= 0.35) return "tough";
  return "neutral";
}
