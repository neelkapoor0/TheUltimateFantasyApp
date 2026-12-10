import { fantasyPoints, type StatLine } from "@/domain/scoring/engine";
import { defaultScoring } from "@/domain/settings/defaults";
import type { Position } from "@/domain/settings/schema";

export interface GameLine {
  playerId: string;
  season: number;
  week: number;
  stats: StatLine;
}

export interface SeasonTotal {
  playerId: string;
  season: number;
  games: number;
  /** Raw stat line summed over every game. */
  stats: StatLine;
  /** Points under the three default presets: summed per game, so per-game bonuses and tiers count correctly. */
  pprPoints: number;
  halfPoints: number;
  stdPoints: number;
  lastWeek: number | null;
  lastStats: StatLine | null;
}

const PRESETS = { ppr: defaultScoring("ppr"), half: defaultScoring("half_ppr"), std: defaultScoring("standard") };
const round2 = (n: number) => Math.round(n * 100) / 100;

export function sumLines(lines: StatLine[]): StatLine {
  const out: Record<string, number> = {};
  for (const line of lines) {
    for (const [k, v] of Object.entries(line)) if (typeof v === "number") out[k] = round2((out[k] ?? 0) + v);
  }
  return out as StatLine;
}

/** One total per player-season from per-game lines. Players with no known position are skipped. */
export function seasonTotals(lines: GameLine[], positionOf: (playerId: string) => Position | undefined): SeasonTotal[] {
  const groups = new Map<string, GameLine[]>();
  for (const l of lines) {
    const key = `${l.playerId}|${l.season}`;
    const list = groups.get(key);
    if (list) list.push(l);
    else groups.set(key, [l]);
  }
  const out: SeasonTotal[] = [];
  for (const games of groups.values()) {
    const { playerId, season } = games[0];
    const position = positionOf(playerId);
    if (!position) continue;
    const sum = (scoring: (typeof PRESETS)[keyof typeof PRESETS]) => round2(games.reduce((n, g) => n + fantasyPoints(g.stats, scoring, position), 0));
    const last = games.reduce((a, b) => (b.week > a.week ? b : a));
    out.push({
      playerId,
      season,
      games: games.length,
      stats: sumLines(games.map((g) => g.stats)),
      pprPoints: sum(PRESETS.ppr),
      halfPoints: sum(PRESETS.half),
      stdPoints: sum(PRESETS.std),
      lastWeek: last.week,
      lastStats: last.stats,
    });
  }
  return out;
}
