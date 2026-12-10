import { mulberry32 } from "@/domain/insights";
import { normalCdf } from "@/features/commentary";

/**
 * Coin picks: a just-for-fun game with fake coins. Nothing here is real money
 * and coins can't be bought, sold or sent to anyone.
 *
 * This module builds the week's pick cards (with each option's chance and
 * reward multiplier) and decides how a card turned out. The rules that
 * protect wallets (caps, locks, one pick per card, settling once) live in
 * the database.
 */

export type CardKind = "matchup" | "nfl_game" | "duel" | "top_scorer" | "high_score";
export const CARD_KINDS: readonly CardKind[] = ["matchup", "nfl_game", "duel", "top_scorer", "high_score"];

export interface CardOption {
  key: string;
  label: string;
  /** 0–1, shown as a percentage. */
  chance: number;
  /** Coins back per coin on the line when this option hits. */
  multiplier: number;
  /** A short second line, e.g. "Proj 18.2". */
  sub?: string;
}

export interface CardDraft {
  kind: CardKind;
  /** Stable id of the thing picked on (matchup id, game id, "a|b"…). */
  ref: string;
  title: string;
  subtitle?: string;
  locksAt: string;
  options: CardOption[];
}

export const MIN_MULTIPLIER = 1.2;
export const MAX_MULTIPLIER = 3;
/** Rewards pay a bit under fair value, so picking favorites isn't free money. */
const HOUSE_EDGE = 0.92;

/** Underdogs earn more: about 0.92 ÷ chance, kept between 1.2× and 3×. */
export function rewardMultiplier(chance: number): number {
  const raw = chance > 0 ? HOUSE_EDGE / chance : MAX_MULTIPLIER;
  return Math.round(Math.min(MAX_MULTIPLIER, Math.max(MIN_MULTIPLIER, raw)) * 10) / 10;
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const option = (key: string, label: string, chance: number, sub?: string): CardOption => ({
  key,
  label,
  chance: round3(chance),
  multiplier: rewardMultiplier(chance),
  ...(sub ? { sub } : {}),
});

// ---------------------------------------------------------------------------
// Building cards
// ---------------------------------------------------------------------------

export function matchupCard(m: { id: string; home: { name: string; projected: number }; away: { name: string; projected: number } }, homeChance: number, locksAt: string): CardDraft {
  const h = clamp(homeChance, 0.03, 0.97);
  return {
    kind: "matchup",
    ref: m.id,
    title: `${m.home.name} vs ${m.away.name}`,
    locksAt,
    options: [option("home", m.home.name, h, `Proj ${m.home.projected.toFixed(1)}`), option("away", m.away.name, 1 - h, `Proj ${m.away.projected.toFixed(1)}`)],
  };
}

export interface NflTeamForm {
  pointsFor: number;
  pointsAgainst: number;
  games: number;
}

/** Points a home team gets for playing at home. */
const HOME_FIELD = 1.5;
/** Typical spread of an NFL final margin around expectation. */
const NFL_MARGIN_SD = 13;

/**
 * Home team's chance from season point differentials (no lines needed):
 * expected margin = half the gap in per-game differential, plus home field.
 * Kept within 15–85%, since early-season differentials are noisy.
 */
export function nflGameChance(home: NflTeamForm | undefined, away: NflTeamForm | undefined): number {
  const net = (t: NflTeamForm | undefined) => (t && t.games > 0 ? (t.pointsFor - t.pointsAgainst) / t.games : 0);
  const margin = (net(home) - net(away)) / 2 + HOME_FIELD;
  return clamp(normalCdf(margin / NFL_MARGIN_SD), 0.15, 0.85);
}

export function nflGameCard(g: { id: string; homeTeam: string; awayTeam: string; kickoff: string }, homeChance: number): CardDraft {
  return {
    kind: "nfl_game",
    ref: g.id,
    title: `${g.awayTeam} at ${g.homeTeam}`,
    locksAt: g.kickoff,
    options: [option("away", g.awayTeam, 1 - homeChance), option("home", g.homeTeam, homeChance)],
  };
}

export interface DuelCandidate {
  id: string;
  name: string;
  /** Shorter label for the option buttons ("D. Henry"). */
  shortName?: string;
  position: string;
  team: string;
  projected: number;
  kickoff: string;
  /** On a roster in this league. */
  rostered: boolean;
}

/** How much one player's week swings, as a share of the projection. */
const PLAYER_SWING = 0.45;

export function duelChance(a: number, b: number): number {
  const sd = Math.hypot(PLAYER_SWING * a, PLAYER_SWING * b);
  return sd > 0 ? clamp(normalCdf((a - b) / sd), 0.05, 0.95) : 0.5;
}

/**
 * "Who scores more?" pairs: same position, different NFL teams, close
 * projections, both worth starting. Pairs where both players are rostered
 * in the league come first; a seed keeps the choice stable for the week.
 */
export function pickDuels(candidates: DuelCandidate[], seed: number, count = 4): CardDraft[] {
  const pool = candidates.filter((c) => c.projected >= 8);
  const pairs: Array<{ a: DuelCandidate; b: DuelCandidate; score: number }> = [];
  const byPos = new Map<string, DuelCandidate[]>();
  for (const c of pool) byPos.set(c.position, [...(byPos.get(c.position) ?? []), c]);
  for (const list of byPos.values()) {
    list.sort((x, y) => y.projected - x.projected || x.id.localeCompare(y.id));
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < Math.min(list.length, i + 4); j++) {
        const a = list[i];
        const b = list[j];
        if (a.team === b.team) continue;
        if (a.projected - b.projected > Math.max(1.5, a.projected * 0.1)) continue;
        const both = Number(a.rostered) + Number(b.rostered);
        pairs.push({ a, b, score: both * 100 + a.projected + b.projected });
      }
    }
  }
  // Best pairs first, then a seeded shuffle within equal tiers so weeks vary.
  const rand = mulberry32(seed);
  const jitter = new Map(pairs.map((p) => [p, rand()]));
  pairs.sort((x, y) => Math.floor(y.score / 100) - Math.floor(x.score / 100) || jitter.get(x)! - jitter.get(y)!);
  const used = new Set<string>();
  const out: CardDraft[] = [];
  const positions = new Map<string, number>();
  for (const p of pairs) {
    if (out.length >= count) break;
    if (used.has(p.a.id) || used.has(p.b.id)) continue;
    // Spread duels across positions: at most two at any one.
    if ((positions.get(p.a.position) ?? 0) >= 2) continue;
    used.add(p.a.id);
    used.add(p.b.id);
    positions.set(p.a.position, (positions.get(p.a.position) ?? 0) + 1);
    const chance = duelChance(p.a.projected, p.b.projected);
    out.push({
      kind: "duel",
      ref: [p.a.id, p.b.id].sort().join("|"),
      title: `${p.a.name} or ${p.b.name}?`,
      subtitle: `${p.a.position} duel · who scores more`,
      locksAt: p.a.kickoff < p.b.kickoff ? p.a.kickoff : p.b.kickoff,
      options: [
        option(p.a.id, p.a.shortName ?? p.a.name, chance, `Proj ${p.a.projected.toFixed(1)}`),
        option(p.b.id, p.b.shortName ?? p.b.name, 1 - chance, `Proj ${p.b.projected.toFixed(1)}`),
      ],
    });
  }
  return out;
}

function gaussian(rand: () => number): number {
  const u = Math.max(1e-12, rand());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

/**
 * "Top scorer of the week": each team's chance from simulated weeks around
 * its projection.
 */
export function topScorerCard(teams: Array<{ id: string; name: string; projected: number }>, spread: number, seed: number, week: number, locksAt: string, sims = 4000): CardDraft {
  const wins = new Map(teams.map((t) => [t.id, 0]));
  const rand = mulberry32(seed);
  for (let s = 0; s < sims; s++) {
    let best: string | null = null;
    let bestPts = -Infinity;
    for (const t of teams) {
      const pts = t.projected + spread * gaussian(rand);
      if (pts > bestPts) {
        bestPts = pts;
        best = t.id;
      }
    }
    if (best) wins.set(best, wins.get(best)! + 1);
  }
  return {
    kind: "top_scorer",
    ref: `week-${week}`,
    title: "Top scorer of the week",
    subtitle: "Which team puts up the most points?",
    locksAt,
    options: [...teams]
      .sort((a, b) => b.projected - a.projected)
      .map((t) => option(t.id, t.name, Math.max(0.01, wins.get(t.id)! / sims), `Proj ${t.projected.toFixed(1)}`)),
  };
}

/**
 * The line for "will anyone hit N?": the median weekly high score so far,
 * rounded to 5, so it's close to a coin flip. 150 before there's history.
 */
export function highScoreLine(weeklyHighs: number[]): number {
  if (weeklyHighs.length < 2) return 150;
  const sorted = [...weeklyHighs].sort((a, b) => a - b);
  const mid = sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
  return Math.round(mid / 5) * 5;
}

export function highScoreCard(teams: Array<{ projected: number }>, line: number, spread: number, seed: number, week: number, locksAt: string, sims = 4000): CardDraft {
  const rand = mulberry32(seed);
  let hits = 0;
  for (let s = 0; s < sims; s++) {
    if (teams.some((t) => t.projected + spread * gaussian(rand) >= line)) hits++;
  }
  const yes = clamp(hits / sims, 0.05, 0.95);
  return {
    kind: "high_score",
    ref: `week-${week}`,
    title: `Will anyone score ${line}+?`,
    subtitle: "Any team in the league, this week",
    locksAt,
    options: [option("yes", "Yes", yes), option("no", "No", 1 - yes)],
  };
}

// ---------------------------------------------------------------------------
// Settling cards
// ---------------------------------------------------------------------------

/** A winning option key, `null` to void the card (refund), or `undefined` when it's not decided yet. */
export type Outcome = string | null | undefined;

export function twoWayOutcome(done: boolean, a: number, b: number, keys: [string, string]): Outcome {
  if (!done) return undefined;
  const diff = Math.round((a - b) * 100);
  return diff > 0 ? keys[0] : diff < 0 ? keys[1] : null;
}

export function topScorerOutcome(done: boolean, points: Map<string, number>): Outcome {
  if (!done || points.size === 0) return undefined;
  const best = Math.max(...points.values());
  const leaders = [...points].filter(([, p]) => Math.round(p * 100) === Math.round(best * 100));
  return leaders.length === 1 ? leaders[0][0] : null;
}

export function highScoreOutcome(done: boolean, points: number[], line: number): Outcome {
  // Waits for final scores, so a stat correction can't flip a paid card.
  if (!done) return undefined;
  return points.some((p) => p >= line) ? "yes" : "no";
}

/** Coins back for a winning pick (includes the coins put on the line). */
export function rewardFor(amount: number, multiplier: number): number {
  return Math.round(amount * multiplier);
}
