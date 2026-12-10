import type { Position, ScoringSettings, Tier } from "@/domain/settings/schema";
import { STAT_KEYS, type AnyStatKey, type StatKey } from "./stats";

export type StatLine = Partial<Record<AnyStatKey, number>>;

export interface ScoreLine {
  key: string;
  label?: string;
  value: number;
  points: number;
}

export interface PlayerScore {
  total: number;
  lines: ScoreLine[];
}

/** Points for a value under a tier table: the first tier whose max covers it. */
export function tierPoints(value: number, tiers: Tier[]): number {
  for (const tier of tiers) {
    if (tier.max === null || value <= tier.max) return tier.points;
  }
  return 0;
}

/** Work in hundredths so 0.04 × 250 doesn't become 9.999999. */
const cents = (n: number) => Math.round(n * 100);

/**
 * Fantasy points for one player's stat line under a league's scoring.
 * Pure and deterministic: the same inputs always give the same score.
 */
export function scoreStats(stats: StatLine, scoring: ScoringSettings, position?: Position | null): PlayerScore {
  const lines: ScoreLine[] = [];
  let total = 0;

  for (const key of STAT_KEYS) {
    const value = stats[key];
    const per = scoring.points[key as StatKey];
    if (!value || !per) continue;
    const pts = cents(value * per);
    total += pts;
    lines.push({ key, value, points: pts / 100 });
  }

  for (const bonus of scoring.bonuses) {
    const value = stats[bonus.stat] ?? 0;
    if (value >= bonus.min) {
      const pts = cents(bonus.points);
      total += pts;
      lines.push({ key: `bonus:${bonus.id}`, label: `${bonus.stat} ≥ ${bonus.min}`, value, points: pts / 100 });
    }
  }

  if (position === "DST") {
    const pa = stats.dst_pts_allowed;
    if (pa !== undefined) {
      const pts = cents(tierPoints(pa, scoring.dstPointsAllowed));
      total += pts;
      lines.push({ key: "dst_pts_allowed", value: pa, points: pts / 100 });
    }
    const ya = stats.dst_yds_allowed;
    if (ya !== undefined) {
      const pts = cents(tierPoints(ya, scoring.dstYardsAllowed));
      total += pts;
      lines.push({ key: "dst_yds_allowed", value: ya, points: pts / 100 });
    }
  }

  return { total: total / 100, lines };
}

/** Shortcut when only the total matters. */
export function fantasyPoints(stats: StatLine, scoring: ScoringSettings, position?: Position | null): number {
  return scoreStats(stats, scoring, position).total;
}
