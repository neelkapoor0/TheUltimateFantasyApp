import type { Position } from "@/domain/settings/schema";

/**
 * Fantasy rankings, computed from our own data.
 *
 * Sleeper's `search_rank` is a search-popularity number, not a fantasy rank:
 * it put a team defense at #1 and ignored this season's production. These
 * rankings use what a player is actually doing, scaled by availability, then
 * compare positions by value over a replacement-level starter, the way the
 * big sites build an overall list.
 */

export type RankFlavor = "ppr" | "half" | "std";
export const RANK_FLAVORS: readonly RankFlavor[] = ["ppr", "half", "std"];

export interface RankGame {
  week: number;
  points: number;
}

export interface RankInput {
  playerId: string;
  position: Position;
  team: string | null;
  active: boolean;
  injuryStatus: string | null;
  /** This season's games, in the flavor being ranked. */
  games: RankGame[];
  /** Points per game last season, if we have it. */
  priorPpg: number | null;
  /** Next game's projection, or null when there is none (bye, no data). */
  projected: number | null;
}

export interface RankRow {
  playerId: string;
  position: Position;
  /** 1 = best overall. */
  overall: number;
  /** 1 = best at the position. */
  posRank: number;
  /** Value over a replacement-level starter, per game. */
  value: number;
  /** Expected points per game going forward. */
  ppg: number;
}

/**
 * Baseline: roughly the last player drafted at each position in a 10-team,
 * 16-round ESPN-style league. Measuring value over that (not over the last
 * starter) keeps the whole draftable pool in a sensible order, not just the
 * top 80.
 */
export const REPLACEMENT_INDEX: Record<Position, number> = { QB: 20, RB: 50, WR: 56, TE: 18, K: 12, DST: 12 };

/**
 * Kickers and defenses are streamed week to week, so a good one is worth far
 * less than his points suggest. Every big site ranks them after the
 * skill-position starters; this discount does the same.
 */
export const STREAMING_DISCOUNT: Partial<Record<Position, number>> = { K: 0.35, DST: 0.35 };

/** Rest-of-season availability by injury status. */
export const AVAILABILITY: Record<string, number> = {
  ir: 0.2,
  pup: 0.2,
  sus: 0.25,
  na: 0.2,
  out: 0.6,
  doubtful: 0.8,
  questionable: 0.95,
};

export function availability(status: string | null | undefined): number {
  if (!status) return 1;
  return AVAILABILITY[status.trim().toLowerCase()] ?? 1;
}

/** The last few games count more: form matters, but one week doesn't make a season. */
const RECENT_GAMES = 4;
const RECENT_WEIGHT = 1.5;
/** Games' worth of "prior" a player's average is pulled toward. Small samples don't top the list. */
const SHRINK_GAMES = 3;
/**
 * A player with no games this season and no history (a backup who hasn't
 * played) starts well below the shrink target, so a pile of unknowns can't
 * outrank real starters who are merely below average.
 */
const UNKNOWN_SHARE = 0.6;
/** How much next week's projection moves the needle. */
const PROJECTION_WEIGHT = 0.2;

function seasonPpg(games: RankGame[]): { ppg: number; weight: number } {
  if (games.length === 0) return { ppg: 0, weight: 0 };
  const sorted = [...games].sort((a, b) => b.week - a.week);
  let total = 0;
  let weight = 0;
  sorted.forEach((g, i) => {
    const w = i < RECENT_GAMES ? RECENT_WEIGHT : 1;
    total += g.points * w;
    weight += w;
  });
  return { ppg: total / weight, weight: games.length };
}

/**
 * Expected fantasy points per game from here on, before value over replacement.
 * `fallbackPpg` is what an unknown player is assumed to score (replacement level).
 */
export function expectedPpg(input: RankInput, fallbackPpg: number): number {
  const season = seasonPpg(input.games);
  const prior = input.priorPpg ?? (season.weight > 0 ? fallbackPpg : fallbackPpg * UNKNOWN_SHARE);
  const base = (season.ppg * season.weight + prior * SHRINK_GAMES) / (season.weight + SHRINK_GAMES);
  // A zero projection usually means a bye or an injury; availability covers injuries.
  const useProjection = input.projected !== null && input.projected > 0;
  const blended = useProjection ? base * (1 - PROJECTION_WEIGHT) + input.projected! * PROJECTION_WEIGHT : base;
  return Math.max(0, blended * availability(input.injuryStatus));
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function replacementLevel(sortedPpg: number[], position: Position): number {
  if (sortedPpg.length === 0) return 0;
  const i = Math.min(REPLACEMENT_INDEX[position], sortedPpg.length) - 1;
  return sortedPpg[i];
}

/**
 * Rank every eligible player. Players without a team or marked inactive are
 * left out. Ties break by expected points, then by id, so results are stable.
 */
export function rankPlayers(inputs: RankInput[]): RankRow[] {
  const eligible = inputs.filter((p) => p.active && p.team);
  const byPos = new Map<Position, RankInput[]>();
  for (const p of eligible) {
    const list = byPos.get(p.position) ?? [];
    list.push(p);
    byPos.set(p.position, list);
  }

  const rows: Omit<RankRow, "overall">[] = [];
  for (const [position, players] of byPos) {
    // First pass: raw season level, to find a fallback for players with no data.
    const raw = players.map((p) => seasonPpg(p.games).ppg).filter((n) => n > 0).sort((a, b) => b - a);
    const fallback = replacementLevel(raw, position) * 0.8;
    const scored = players
      .map((p) => ({ p, ppg: expectedPpg(p, fallback) }))
      .sort((a, b) => b.ppg - a.ppg || a.p.playerId.localeCompare(b.p.playerId));
    const replacement = replacementLevel(scored.map((s) => s.ppg), position);
    const discount = STREAMING_DISCOUNT[position] ?? 1;
    scored.forEach((s, i) => {
      const over = s.ppg - replacement;
      rows.push({
        playerId: s.p.playerId,
        position,
        posRank: i + 1,
        value: round2(over > 0 ? over * discount : over),
        ppg: round2(s.ppg),
      });
    });
  }

  rows.sort((a, b) => b.value - a.value || b.ppg - a.ppg || a.playerId.localeCompare(b.playerId));
  return rows.map((r, i) => ({ ...r, overall: i + 1 }));
}

/** Which ranking a league uses, from its points per reception. */
export function flavorForReception(pointsPerReception: number | null | undefined): RankFlavor {
  const rec = pointsPerReception ?? 1;
  if (rec >= 0.75) return "ppr";
  if (rec >= 0.25) return "half";
  return "std";
}

/** "RB4" style label. */
export function posRankLabel(position: Position, posRank: number | null | undefined): string | null {
  if (!posRank) return null;
  return `${position === "DST" ? "D/ST" : position}${posRank}`;
}
