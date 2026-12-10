import { describe, expect, it } from "vitest";
import { roundRobin, startWeekRange } from ".";

const teams = (n: number) => Array.from({ length: n }, (_, i) => `t${i + 1}`);

describe("roundRobin", () => {
  it("everyone plays once a week and meets every opponent once per cycle", () => {
    const ids = teams(10);
    const games = roundRobin(ids, 9);
    for (let w = 1; w <= 9; w++) {
      const week = games.filter((g) => g.week === w);
      const playing = week.flatMap((g) => [g.home, g.away]);
      expect(new Set(playing).size).toBe(10);
    }
    const pairs = new Set(games.map((g) => [g.home, g.away].sort().join("-")));
    expect(pairs.size).toBe(45);
  });

  it("gives one bye per week with an odd number of teams", () => {
    const games = roundRobin(teams(5), 5);
    for (let w = 1; w <= 5; w++) {
      const week = games.filter((g) => g.week === w);
      expect(week.filter((g) => g.away === null)).toHaveLength(1);
    }
    const byes = games.filter((g) => g.away === null).map((g) => g.home);
    expect(new Set(byes).size).toBe(5);
  });

  it("repeats for long seasons and is deterministic by seed", () => {
    const a = roundRobin(teams(4), 14, 7);
    expect(a.filter((g) => g.week === 14)).toHaveLength(2);
    expect(roundRobin(teams(4), 14, 7)).toEqual(a);
    expect(roundRobin(teams(4), 14, 8)).not.toEqual(a);
  });

  it("balances home games", () => {
    const games = roundRobin(teams(8), 14);
    const home = new Map<string, number>();
    for (const g of games) home.set(g.home, (home.get(g.home) ?? 0) + 1);
    for (const n of home.values()) expect(Math.abs(n - 7)).toBeLessThanOrEqual(2);
  });
});

describe("startWeekRange", () => {
  const settings = (regularSeasonWeeks: number, playoffTeams: number, weeksPerPlayoffRound: 1 | 2 = 1) => ({
    schedule: { regularSeasonWeeks, playoffTeams, weeksPerPlayoffRound, tiebreakers: ["points_for" as const], consolationBracket: true },
  });

  it("starts no earlier than the current week and leaves room for the playoffs", () => {
    // 14 weeks + 6-team playoffs (3 rounds) = 17 weeks: start in week 1 or 2.
    expect(startWeekRange(settings(14, 6), 1)).toEqual({ first: 1, last: 2 });
    // Two weeks per round: 14 + 6 = 20 weeks never fits.
    expect(startWeekRange(settings(14, 6, 2), 1)).toEqual({ first: 1, last: -1 });
  });

  it("late in the season, only a short regular season fits", () => {
    expect(startWeekRange(settings(14, 6), 15)).toEqual({ first: 15, last: 2 }); // doesn't fit
    expect(startWeekRange(settings(2, 2), 15)).toEqual({ first: 15, last: 16 });
  });
});
