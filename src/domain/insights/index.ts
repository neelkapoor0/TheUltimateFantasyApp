import type { PlayerWeekScore } from "@/domain/matchup";
import type { SlotType, Tiebreaker } from "@/domain/settings/schema";
import { computeStandings, type MatchupResult, type StandingRow } from "@/domain/standings";

/**
 * League insights: the numbers that give people a reason to open the app on a
 * Wednesday. Everything here is a pure function over stored results (final
 * matchups and each team's optimal-lineup total), so the stats tab, the home
 * feed and the tests all share one implementation.
 */

/** One team's final result for one regular-season week. */
export interface TeamWeek {
  week: number;
  teamId: string;
  points: number;
  /** Best possible lineup from the same roster (>= points). */
  optimal: number;
  /** null on a bye. */
  opponentId: string | null;
  opponentPoints: number | null;
}

/** Final regular-season matchups → one row per team per week. */
export function teamWeeks(results: MatchupResult[], optimal: Map<string, number> = new Map()): TeamWeek[] {
  const key = (team: string, week: number) => `${team}|${week}`;
  const out: TeamWeek[] = [];
  for (const m of results) {
    if (!m.final) continue;
    out.push({
      week: m.week,
      teamId: m.home,
      points: m.homePoints,
      optimal: Math.max(m.homePoints, optimal.get(key(m.home, m.week)) ?? m.homePoints),
      opponentId: m.away,
      opponentPoints: m.away ? m.awayPoints : null,
    });
    if (m.away) {
      out.push({
        week: m.week,
        teamId: m.away,
        points: m.awayPoints,
        optimal: Math.max(m.awayPoints, optimal.get(key(m.away, m.week)) ?? m.awayPoints),
        opponentId: m.home,
        opponentPoints: m.homePoints,
      });
    }
  }
  return out;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const round3 = (n: number) => Math.round(n * 1000) / 1000;
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
function sd(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((n, x) => n + (x - m) ** 2, 0) / (xs.length - 1));
}
function byTeam(weeks: TeamWeek[]): Map<string, TeamWeek[]> {
  const out = new Map<string, TeamWeek[]>();
  for (const w of [...weeks].sort((a, b) => a.week - b.week)) out.set(w.teamId, [...(out.get(w.teamId) ?? []), w]);
  return out;
}

// ---------------------------------------------------------------------------
// All-play and luck
// ---------------------------------------------------------------------------

export interface Record3 {
  wins: number;
  losses: number;
  ties: number;
  /** Ties count half. */
  pct: number;
}

/**
 * Your record if you played every team every week. It strips out schedule
 * luck: a 9–4 team with a 6–7 all-play record has been feasting on easy
 * weeks.
 */
export function allPlayRecords(weeks: TeamWeek[]): Map<string, Record3> {
  const out = new Map<string, Record3>();
  const weekly = new Map<number, TeamWeek[]>();
  for (const w of weeks) weekly.set(w.week, [...(weekly.get(w.week) ?? []), w]);
  for (const rows of weekly.values()) {
    for (const a of rows) {
      const r = out.get(a.teamId) ?? { wins: 0, losses: 0, ties: 0, pct: 0 };
      for (const b of rows) {
        if (a === b) continue;
        const d = Math.round((a.points - b.points) * 100);
        if (d > 0) r.wins++;
        else if (d < 0) r.losses++;
        else r.ties++;
      }
      out.set(a.teamId, r);
    }
  }
  for (const r of out.values()) {
    const games = r.wins + r.losses + r.ties;
    r.pct = games ? round3((r.wins + r.ties / 2) / games) : 0;
  }
  return out;
}

export type LuckLabel = "fraud" | "robbed" | null;

export interface LuckRow {
  teamId: string;
  actualPct: number;
  allPlayPct: number;
  /** Actual minus all-play winning percentage. Positive = lucky. */
  luck: number;
  /** Extra wins compared with an all-play pace, over the games played. */
  extraWins: number;
  label: LuckLabel;
}

/** How far a team's record is from what its points deserve. */
export const LUCK_THRESHOLD = 0.15;

export function luckRows(standings: StandingRow[], allPlay: Map<string, Record3>, minGames = 3): LuckRow[] {
  return standings
    .map((s) => {
      const games = s.wins + s.losses + s.ties;
      const ap = allPlay.get(s.teamId)?.pct ?? 0;
      const luck = round3(s.pct - ap);
      const label: LuckLabel = games < minGames ? null : luck >= LUCK_THRESHOLD ? "fraud" : luck <= -LUCK_THRESHOLD ? "robbed" : null;
      return { teamId: s.teamId, actualPct: s.pct, allPlayPct: ap, luck, extraWins: round1(luck * games), label };
    })
    .sort((a, b) => b.luck - a.luck);
}

// ---------------------------------------------------------------------------
// Coaching
// ---------------------------------------------------------------------------

export interface CoachRow {
  teamId: string;
  /** Points scored ÷ best possible, 0–1. */
  rating: number;
  /** Points the best lineup would have added, all season. */
  leftOnBench: number;
  /** Weeks where the lineup was already the best possible. */
  perfectWeeks: number;
  weeks: number;
}

export function coachRatings(weeks: TeamWeek[]): CoachRow[] {
  return [...byTeam(weeks)]
    .map(([teamId, rows]) => {
      const pts = rows.reduce((n, w) => n + w.points, 0);
      const opt = rows.reduce((n, w) => n + w.optimal, 0);
      return {
        teamId,
        rating: opt > 0 ? round3(pts / opt) : 1,
        leftOnBench: round1(opt - pts),
        perfectWeeks: rows.filter((w) => w.optimal - w.points < 0.05).length,
        weeks: rows.length,
      };
    })
    .sort((a, b) => b.rating - a.rating);
}

// ---------------------------------------------------------------------------
// Aura (power rankings)
// ---------------------------------------------------------------------------

export interface AuraRow {
  teamId: string;
  /** 1–99: 50 is a league-average team. */
  aura: number;
  rank: number;
  /** Places gained since last week (positive = up). null in week one. */
  move: number | null;
  ppg: number;
  /** Average of the last three weeks. */
  recent: number;
}

/**
 * A power score that weighs season scoring, recent form and all-play
 * record, so the order reflects how good a team is right now rather than
 * how its schedule fell.
 */
export function auraRankings(weeks: TeamWeek[]): AuraRow[] {
  const scored = auraOnly(weeks);
  const lastWeek = Math.max(0, ...weeks.map((w) => w.week));
  const before = lastWeek > 1 ? auraOnly(weeks.filter((w) => w.week < lastWeek)) : [];
  const prevRank = new Map(before.map((r) => [r.teamId, r.rank]));
  return scored.map((r) => ({ ...r, move: prevRank.has(r.teamId) ? prevRank.get(r.teamId)! - r.rank : null }));
}

function auraOnly(weeks: TeamWeek[]): AuraRow[] {
  const teams = byTeam(weeks);
  if (teams.size === 0) return [];
  const allPlay = allPlayRecords(weeks);
  const rows = [...teams].map(([teamId, list]) => ({
    teamId,
    ppg: mean(list.map((w) => w.points)),
    recent: mean(list.slice(-3).map((w) => w.points)),
    ap: allPlay.get(teamId)?.pct ?? 0.5,
  }));
  const z = (xs: number[]) => {
    const m = mean(xs);
    const s = sd(xs) || 1;
    return xs.map((x) => (x - m) / s);
  };
  const zp = z(rows.map((r) => r.ppg));
  const zr = z(rows.map((r) => r.recent));
  const za = z(rows.map((r) => r.ap));
  return rows
    .map((r, i) => {
      const composite = 0.45 * zp[i] + 0.35 * zr[i] + 0.2 * za[i];
      return { teamId: r.teamId, aura: Math.max(1, Math.min(99, Math.round(50 + 18 * composite))), rank: 0, move: null, ppg: round1(r.ppg), recent: round1(r.recent) };
    })
    .sort((a, b) => b.aura - a.aura || b.ppg - a.ppg || a.teamId.localeCompare(b.teamId))
    .map((r, i) => ({ ...r, rank: i + 1 }));
}

// ---------------------------------------------------------------------------
// Playoff chances
// ---------------------------------------------------------------------------

export type PlayoffStatus = "in" | "out" | "alive";

export interface PlayoffChance {
  teamId: string;
  /** 0–1. */
  chance: number;
  /** "in"/"out" only once the regular season is over; never guessed. */
  status: PlayoffStatus;
}

/** Small, fast, seedable PRNG, so chances don't jitter between reloads. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normal(rand: () => number): number {
  const u = Math.max(1e-12, rand());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

/** Games a team's scoring average is pulled toward the league average. */
const SHRINK_GAMES = 3;
/** Smallest weekly spread we'll assume, in points. */
const MIN_SPREAD = 12;

/**
 * Simulate the rest of the regular season many times and count how often
 * each team finishes in a playoff spot, using the league's own tiebreakers.
 * Each team's weekly score is drawn around its (shrunk) scoring average with
 * the league's typical week-to-week spread.
 */
export function playoffChances(opts: {
  teamIds: string[];
  /** Every regular-season matchup, final or not. */
  results: MatchupResult[];
  playoffTeams: number;
  tiebreakers: Tiebreaker[];
  seed: number;
  sims?: number;
}): PlayoffChance[] {
  const { teamIds, results, playoffTeams, tiebreakers, seed } = opts;
  const finals = results.filter((r) => r.final);
  const remaining = results.filter((r) => !r.final && r.away);
  if (remaining.length === 0) {
    const order = computeStandings(teamIds, results, tiebreakers, seed);
    return order.map((r) => ({ teamId: r.teamId, chance: r.rank <= playoffTeams ? 1 : 0, status: r.rank <= playoffTeams ? "in" : "out" }));
  }

  const scores = new Map<string, number[]>();
  for (const w of teamWeeks(finals)) scores.set(w.teamId, [...(scores.get(w.teamId) ?? []), w.points]);
  const all = [...scores.values()].flat();
  const leagueMean = all.length ? mean(all) : 100;
  const residuals = [...scores.values()].flatMap((xs) => xs.map((x) => x - mean(xs)));
  const spread = Math.max(MIN_SPREAD, residuals.length > 2 ? sd(residuals) : 0);
  const teamMean = new Map(
    teamIds.map((id) => {
      const xs = scores.get(id) ?? [];
      return [id, (xs.reduce((a, b) => a + b, 0) + SHRINK_GAMES * leagueMean) / (xs.length + SHRINK_GAMES)];
    }),
  );

  const sims = opts.sims ?? 3000;
  const rand = mulberry32(seed);
  const made = new Map(teamIds.map((id) => [id, 0]));
  const simulated: MatchupResult[] = remaining.map((r) => ({ ...r, final: true }));
  const pool = [...finals, ...simulated];
  for (let s = 0; s < sims; s++) {
    for (const r of simulated) {
      r.homePoints = teamMean.get(r.home)! + spread * normal(rand);
      r.awayPoints = teamMean.get(r.away!)! + spread * normal(rand);
    }
    for (const row of computeStandings(teamIds, pool, tiebreakers, seed)) {
      if (row.rank <= playoffTeams) made.set(row.teamId, made.get(row.teamId)! + 1);
    }
  }
  return teamIds
    .map((id) => ({ teamId: id, chance: round3(made.get(id)! / sims), status: "alive" as const }))
    .sort((a, b) => b.chance - a.chance);
}

/** "62%", with honest ends: a simulation can't prove a clinch. */
export function formatChance(c: PlayoffChance): string {
  if (c.status === "in") return "IN";
  if (c.status === "out") return "OUT";
  if (c.chance >= 0.995) return "99%+";
  if (c.chance <= 0.005) return "<1%";
  return `${Math.round(c.chance * 100)}%`;
}

// ---------------------------------------------------------------------------
// Schedule, streaks, awards
// ---------------------------------------------------------------------------

export type ScheduleLabel = "easy" | "tough" | "neutral";

export interface RemainingSchedule {
  teamId: string;
  games: number;
  /** Opponents' average points per game. */
  opponentPpg: number;
  label: ScheduleLabel;
}

/** How hard the rest of the regular season looks, by opponents' scoring. */
export function remainingSchedule(results: MatchupResult[]): RemainingSchedule[] {
  const finals = teamWeeks(results);
  const ppg = new Map([...byTeam(finals)].map(([id, rows]) => [id, mean(rows.map((w) => w.points))]));
  const leagueMean = mean([...ppg.values()]);
  const opp = new Map<string, number[]>();
  for (const r of results) {
    if (r.final || !r.away) continue;
    opp.set(r.home, [...(opp.get(r.home) ?? []), ppg.get(r.away) ?? leagueMean]);
    opp.set(r.away, [...(opp.get(r.away) ?? []), ppg.get(r.home) ?? leagueMean]);
  }
  return [...opp].map(([teamId, xs]) => {
    const o = mean(xs);
    const label: ScheduleLabel = leagueMean === 0 ? "neutral" : o >= leagueMean * 1.04 ? "tough" : o <= leagueMean * 0.96 ? "easy" : "neutral";
    return { teamId, games: xs.length, opponentPpg: round1(o), label };
  });
}

export type StreakTag = "heater" | "skid" | null;

/** "W3" or longer is a heater; "L3" or longer is a skid. */
export function streakTag(streak: string): StreakTag {
  const m = /^([WLT])(\d+)$/.exec(streak);
  if (!m || Number(m[2]) < 3) return null;
  return m[1] === "W" ? "heater" : m[1] === "L" ? "skid" : null;
}

export interface WeeklyAwards {
  week: number;
  /** Highest score of the week. */
  mvp: { teamId: string; points: number } | null;
  /** Most points left on the bench. */
  benchwarmer: { teamId: string; left: number } | null;
  /** Biggest losing margin. */
  biggestL: { teamId: string; by: string; margin: number } | null;
  /** Highest score in a loss. */
  robbed: { teamId: string; points: number } | null;
  /** Smallest margin. */
  nailBiter: { winner: string; loser: string; margin: number } | null;
}

export function weeklyAwards(weeks: TeamWeek[], week: number): WeeklyAwards {
  const rows = weeks.filter((w) => w.week === week);
  const played = rows.filter((w) => w.opponentId && w.opponentPoints !== null);
  const losses = played.filter((w) => w.points < w.opponentPoints!);
  const top = <T>(xs: T[], score: (x: T) => number): T | null => (xs.length ? xs.reduce((a, b) => (score(b) > score(a) ? b : a)) : null);

  const mvp = top(rows, (w) => w.points);
  const bench = top(rows, (w) => w.optimal - w.points);
  const blowout = top(losses, (w) => w.opponentPoints! - w.points);
  const robbed = top(losses, (w) => w.points);
  const close = top(losses, (w) => -(w.opponentPoints! - w.points));
  return {
    week,
    mvp: mvp ? { teamId: mvp.teamId, points: mvp.points } : null,
    benchwarmer: bench && bench.optimal - bench.points >= 0.05 ? { teamId: bench.teamId, left: round1(bench.optimal - bench.points) } : null,
    biggestL: blowout ? { teamId: blowout.teamId, by: blowout.opponentId!, margin: round1(blowout.opponentPoints! - blowout.points) } : null,
    robbed: robbed ? { teamId: robbed.teamId, points: robbed.points } : null,
    nailBiter: close ? { winner: close.opponentId!, loser: close.teamId, margin: round1(close.opponentPoints! - close.points) } : null,
  };
}

// ---------------------------------------------------------------------------
// Matchup: sweat meter and position battle
// ---------------------------------------------------------------------------

type SweatPlayer = Pick<PlayerWeekScore, "slot" | "points" | "projected" | "game">;
const starter = (p: SweatPlayer) => p.slot !== "BENCH" && p.slot !== "IR";

/** Starters still to kick off, and those playing right now. */
export function sweat(players: SweatPlayer[]): { toPlay: number; playing: number } {
  const s = players.filter(starter);
  return { toPlay: s.filter((p) => p.game === "scheduled").length, playing: s.filter((p) => p.game === "in_progress").length };
}

export type BattleGroup = "QB" | "RB" | "WR" | "TE" | "FLEX" | "K" | "DST";
const GROUP_OF: Partial<Record<SlotType, BattleGroup>> = {
  QB: "QB",
  RB: "RB",
  WR: "WR",
  TE: "TE",
  FLEX: "FLEX",
  SUPERFLEX: "FLEX",
  RB_WR: "FLEX",
  WR_TE: "FLEX",
  K: "K",
  DST: "DST",
};
const GROUP_ORDER: BattleGroup[] = ["QB", "RB", "WR", "TE", "FLEX", "K", "DST"];

/**
 * Starters' points by position group, side by side, the way ESPN's matchup
 * page shows who's winning where. Uses the best estimate (actual once in,
 * otherwise projected) unless the week is final.
 */
export function positionBattle(home: SweatPlayer[], away: SweatPlayer[], final: boolean): Array<{ group: BattleGroup; home: number; away: number }> {
  const sum = (list: SweatPlayer[], g: BattleGroup) =>
    Math.round(list.filter((p) => starter(p) && GROUP_OF[p.slot] === g).reduce((n, p) => n + (final ? p.points : p.projected), 0) * 10) / 10;
  return GROUP_ORDER.map((group) => ({ group, home: sum(home, group), away: sum(away, group) })).filter((r) => r.home > 0 || r.away > 0 || [...home, ...away].some((p) => starter(p) && GROUP_OF[p.slot] === r.group));
}

// ---------------------------------------------------------------------------
// Rivalry
// ---------------------------------------------------------------------------

export interface Rivalry {
  wins: number;
  losses: number;
  ties: number;
  /** Most recent meeting first. */
  meetings: Array<{ week: number; mine: number; theirs: number }>;
}

/** My record against one opponent from final matchups (any kind), excluding a given week. */
export function rivalry(results: Array<MatchupResult & { kind?: string }>, me: string, them: string, excludeWeek?: number): Rivalry {
  const meetings = results
    .filter((r) => r.final && r.week !== excludeWeek && ((r.home === me && r.away === them) || (r.home === them && r.away === me)))
    .map((r) => (r.home === me ? { week: r.week, mine: r.homePoints, theirs: r.awayPoints } : { week: r.week, mine: r.awayPoints, theirs: r.homePoints }))
    .sort((a, b) => b.week - a.week);
  const cents = (m: { mine: number; theirs: number }) => Math.round((m.mine - m.theirs) * 100);
  return {
    wins: meetings.filter((m) => cents(m) > 0).length,
    losses: meetings.filter((m) => cents(m) < 0).length,
    ties: meetings.filter((m) => cents(m) === 0).length,
    meetings,
  };
}
