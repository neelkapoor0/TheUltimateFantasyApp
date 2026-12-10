import { describe, expect, it } from "vitest";
import type { MatchupResult } from "@/domain/standings";
import { computeStandings } from "@/domain/standings";
import {
  allPlayRecords,
  auraRankings,
  coachRatings,
  formatChance,
  luckRows,
  mulberry32,
  positionBattle,
  rivalry,
  sweat,
  playoffChances,
  remainingSchedule,
  streakTag,
  teamWeeks,
  weeklyAwards,
} from ".";
import { boomBustLines, defenseRanks, heat, matchupGrade, vibes } from "./player";

const m = (week: number, home: string, away: string | null, homePoints: number, awayPoints: number, final = true): MatchupResult => ({
  week,
  home,
  away,
  homePoints,
  awayPoints,
  final,
});

// Week 1: A 100–90 B, C 140–130 D. Week 2: A 95–80 C, B 120–110 D.
const results = [m(1, "A", "B", 100, 90), m(1, "C", "D", 140, 130), m(2, "A", "C", 95, 80), m(2, "B", "D", 120, 110)];

describe("teamWeeks", () => {
  it("makes one row per side and keeps optimal at or above actual", () => {
    const rows = teamWeeks(results, new Map([["A|1", 120], ["B|1", 50]]));
    expect(rows).toHaveLength(8);
    expect(rows.find((r) => r.teamId === "A" && r.week === 1)).toMatchObject({ optimal: 120, opponentId: "B", opponentPoints: 90 });
    expect(rows.find((r) => r.teamId === "B" && r.week === 1)!.optimal).toBe(90);
  });
  it("skips unfinished games and keeps byes", () => {
    const rows = teamWeeks([m(1, "A", null, 88, 0), m(2, "A", "B", 0, 0, false)]);
    expect(rows).toEqual([{ week: 1, teamId: "A", points: 88, optimal: 88, opponentId: null, opponentPoints: null }]);
  });
});

describe("all-play and luck", () => {
  it("counts a win against every lower score that week", () => {
    const ap = allPlayRecords(teamWeeks(results));
    // A: wk1 beats B (90) only → 1–2; wk2 95 beats C 80 → 1–2 (B 120, D 110 higher). 2–4.
    expect(ap.get("A")).toMatchObject({ wins: 2, losses: 4 });
    // C: wk1 140 beats all → 3–0; wk2 80 loses to all → 0–3.
    expect(ap.get("C")).toMatchObject({ wins: 3, losses: 3, pct: 0.5 });
  });
  it("flags a 2–0 team that scored like a bad one", () => {
    const standings = computeStandings(["A", "B", "C", "D"], results, ["points_for"]);
    const luck = luckRows(standings, allPlayRecords(teamWeeks(results)), 2);
    const a = luck.find((r) => r.teamId === "A")!;
    expect(a.actualPct).toBe(1);
    expect(a.label).toBe("fraud");
    expect(a.extraWins).toBeCloseTo((1 - 2 / 6) * 2, 1);
    const d = luck.find((r) => r.teamId === "D")!;
    expect(d.label).toBe("robbed");
  });
  it("labels nobody before enough games", () => {
    const standings = computeStandings(["A", "B", "C", "D"], results, ["points_for"]);
    expect(luckRows(standings, allPlayRecords(teamWeeks(results))).every((r) => r.label === null)).toBe(true);
  });
});

describe("coachRatings", () => {
  it("rates lineups by points over the best possible", () => {
    const rows = coachRatings(teamWeeks(results, new Map([["A|1", 125], ["A|2", 95]])));
    const a = rows.find((r) => r.teamId === "A")!;
    expect(a.rating).toBeCloseTo(195 / 220, 3);
    expect(a.leftOnBench).toBe(25);
    expect(a.perfectWeeks).toBe(1);
    expect(rows[0].rating).toBe(1);
  });
});

describe("auraRankings", () => {
  it("ranks by scoring and form and reports movement", () => {
    const rows = auraRankings(teamWeeks(results));
    expect(rows.map((r) => r.rank)).toEqual([1, 2, 3, 4]);
    expect(rows[0].aura).toBeGreaterThan(50);
    expect(rows.at(-1)!.aura).toBeLessThan(50);
    expect(rows.every((r) => r.aura >= 1 && r.aura <= 99)).toBe(true);
    // C led after week 1 (140); A or B passing it shows as movement.
    const c = rows.find((r) => r.teamId === "C")!;
    expect(c.move).not.toBeNull();
    expect(c.move!).toBeLessThanOrEqual(0);
  });
  it("is empty with no games", () => {
    expect(auraRankings([])).toEqual([]);
  });
});

describe("playoffChances", () => {
  const teams = ["A", "B", "C", "D"];
  const season = [...results, m(3, "A", "D", 0, 0, false), m(3, "B", "C", 0, 0, false)];

  it("is deterministic for a seed and sums to the playoff spots", () => {
    const a = playoffChances({ teamIds: teams, results: season, playoffTeams: 2, tiebreakers: ["points_for"], seed: 42, sims: 800 });
    const b = playoffChances({ teamIds: teams, results: season, playoffTeams: 2, tiebreakers: ["points_for"], seed: 42, sims: 800 });
    expect(a).toEqual(b);
    expect(a.reduce((n, c) => n + c.chance, 0)).toBeCloseTo(2, 1);
    expect(a.every((c) => c.status === "alive")).toBe(true);
    // A is 2–0 with one game left: comfortably ahead of 0–2 D.
    const chance = (id: string) => a.find((c) => c.teamId === id)!.chance;
    expect(chance("A")).toBeGreaterThan(chance("D"));
  });
  it("reports in/out once the regular season is over", () => {
    const done = playoffChances({ teamIds: teams, results, playoffTeams: 2, tiebreakers: ["points_for"], seed: 1 });
    expect(done.filter((c) => c.status === "in").map((c) => c.teamId).sort()).toEqual(["A", "C"]); // B and C are 1–1; C has more points
    expect(formatChance(done.find((c) => c.teamId === "D")!)).toBe("OUT");
  });
  it("never claims certainty from a simulation", () => {
    expect(formatChance({ teamId: "x", chance: 1, status: "alive" })).toBe("99%+");
    expect(formatChance({ teamId: "x", chance: 0, status: "alive" })).toBe("<1%");
    expect(formatChance({ teamId: "x", chance: 0.624, status: "alive" })).toBe("62%");
  });
  it("seeds a uniform generator", () => {
    const r = mulberry32(7);
    const xs = Array.from({ length: 1000 }, r);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs)).toBeLessThan(1);
    expect(xs.reduce((a, b) => a + b, 0) / 1000).toBeCloseTo(0.5, 1);
  });
});

describe("schedule, streaks, awards", () => {
  it("labels a schedule against high scorers as tough", () => {
    const season = [...results, m(3, "D", "C", 0, 0, false), m(3, "A", "B", 0, 0, false)];
    const rows = remainingSchedule(season);
    // League ppg ≈ 108; C averages 110 (neutral), D 120 (tough).
    expect(rows.find((r) => r.teamId === "D")).toMatchObject({ games: 1, opponentPpg: 110 });
    expect(rows.find((r) => r.teamId === "D")!.label).toBe("neutral");
    expect(rows.find((r) => r.teamId === "C")!.label).toBe("tough");
  });
  it("tags three-game streaks", () => {
    expect(streakTag("W3")).toBe("heater");
    expect(streakTag("L4")).toBe("skid");
    expect(streakTag("W2")).toBeNull();
    expect(streakTag("")).toBeNull();
  });
  it("hands out weekly awards", () => {
    const aw = weeklyAwards(teamWeeks(results, new Map([["B|1", 120]])), 1);
    expect(aw.mvp).toEqual({ teamId: "C", points: 140 });
    expect(aw.benchwarmer).toEqual({ teamId: "B", left: 30 });
    expect(aw.robbed).toEqual({ teamId: "D", points: 130 });
    expect(aw.nailBiter!.margin).toBe(10);
    expect(aw.biggestL!.margin).toBe(10);
  });
});

describe("player vibes", () => {
  it("needs four games", () => {
    expect(vibes([20, 20, 20], "RB", "ppr")).toBeNull();
  });
  it("summarizes a boom-or-bust receiver", () => {
    const v = vibes([3, 25, 4, 30, 6, 22], "WR", "ppr")!;
    expect(v.games).toBe(6);
    expect(v.avg).toBe(15);
    expect(v.boom).toBe(0.5);
    expect(v.bust).toBe(0.5);
    expect(v.floor).toBeLessThan(v.ceiling);
    expect(v.consistency).toBeLessThan(40);
  });
  it("rates a steady player as consistent", () => {
    expect(vibes([18, 19, 17, 18, 20], "RB", "ppr")!.consistency).toBeGreaterThan(90);
  });
  it("shifts boom lines for standard scoring pass catchers only", () => {
    expect(boomBustLines("WR", "std")).toEqual({ boom: 16, bust: 5 });
    expect(boomBustLines("QB", "std")).toEqual({ boom: 25, bust: 12 });
  });
  it("calls a real hot streak, not noise", () => {
    expect(heat({ games: 6, avg: 12, last3: 18 }).heat).toBe("hot");
    expect(heat({ games: 6, avg: 12, last3: 7 }).heat).toBe("cold");
    expect(heat({ games: 6, avg: 6, last3: 8 }).heat).toBeNull(); // +33% but only 2 points
    expect(heat({ games: 11, avg: 11.3, last3: 14.6 }).heat).toBeNull(); // +29%, 3.3 points: warm, not on fire
    expect(heat(null).heat).toBeNull();
  });
});

describe("matchups", () => {
  it("ranks defenses from toughest to softest per position", () => {
    const rows = defenseRanks([
      { defense: "NYJ", position: "WR", gameId: "g1", points: 20 },
      { defense: "NYJ", position: "WR", gameId: "g1", points: 5 },
      { defense: "MIA", position: "WR", gameId: "g2", points: 40 },
      { defense: "MIA", position: "WR", gameId: "g3", points: 30 },
    ]);
    expect(rows.find((r) => r.defense === "NYJ")).toMatchObject({ ppg: 25, rank: 1 });
    expect(rows.find((r) => r.defense === "MIA")).toMatchObject({ ppg: 35, rank: 2 });
  });
  it("grades the softest defenses as smash spots", () => {
    expect(matchupGrade(32)).toBe("smash");
    expect(matchupGrade(1)).toBe("avoid");
    expect(matchupGrade(16)).toBe("neutral");
  });
});

describe("matchup sweat", () => {
  const p = (slot: string, points: number, projected: number, game: "scheduled" | "in_progress" | "final") => ({ slot: slot as never, points, projected, game });
  const home = [p("QB", 20, 20, "final"), p("RB", 0, 14, "scheduled"), p("FLEX", 5, 12, "in_progress"), p("BENCH", 30, 30, "final")];
  const away = [p("QB", 12, 12, "final"), p("RB", 18, 18, "final"), p("RB_WR", 0, 10, "scheduled")];
  it("counts starters yet to play and playing", () => {
    expect(sweat(home)).toEqual({ toPlay: 1, playing: 1 });
  });
  it("lines up position groups, merging flex slots, ignoring the bench", () => {
    const rows = positionBattle(home, away, false);
    expect(rows.find((r) => r.group === "QB")).toEqual({ group: "QB", home: 20, away: 12 });
    expect(rows.find((r) => r.group === "FLEX")).toEqual({ group: "FLEX", home: 12, away: 10 });
    expect(rows.some((r) => r.group === "K")).toBe(false);
    expect(positionBattle(home, away, true).find((r) => r.group === "FLEX")).toEqual({ group: "FLEX", home: 5, away: 0 });
  });
});

describe("rivalry", () => {
  it("counts meetings from my side, newest first, skipping this week", () => {
    const r = rivalry([m(1, "A", "B", 100, 90), m(5, "B", "A", 120, 80), m(9, "A", "B", 70, 70), m(12, "A", "B", 0, 0, false), m(13, "A", "B", 99, 98)], "A", "B", 13);
    expect([r.wins, r.losses, r.ties]).toEqual([1, 1, 1]);
    expect(r.meetings[0]).toEqual({ week: 9, mine: 70, theirs: 70 });
    expect(r.meetings.at(-1)).toEqual({ week: 1, mine: 100, theirs: 90 });
  });
});
