import { describe, expect, it } from "vitest";
import { computeStandings, type MatchupResult } from ".";

const m = (week: number, home: string, away: string | null, hp: number, ap: number, final = true): MatchupResult => ({ week, home, away, homePoints: hp, awayPoints: ap, final });

describe("computeStandings", () => {
  it("orders by record, counting ties as half", () => {
    const rows = computeStandings(["a", "b", "c", "d"], [m(1, "a", "b", 100, 90), m(1, "c", "d", 80, 80), m(2, "a", "c", 70, 75), m(2, "b", "d", 99, 98)], ["points_for"]);
    expect(rows.map((r) => [r.teamId, r.wins, r.losses, r.ties])).toEqual([
      ["c", 1, 0, 1],
      ["b", 1, 1, 0], // 189 points for
      ["a", 1, 1, 0], // 170 points for
      ["d", 0, 1, 1],
    ]);
    expect(rows[2].pointsFor).toBe(170);
    expect(rows[0].streak).toBe("W1");
  });

  it("applies tiebreakers in order", () => {
    // d is 2-0; a and b are both 1-1. b beat a head to head, but a scored more.
    const results = [m(1, "a", "b", 90, 100), m(1, "c", "d", 10, 20), m(2, "a", "c", 150, 10), m(2, "b", "d", 50, 60)];
    expect(computeStandings(["a", "b", "c", "d"], results, ["points_for"]).map((r) => r.teamId)).toEqual(["d", "a", "b", "c"]);
    expect(computeStandings(["a", "b", "c", "d"], results, ["h2h", "points_for"]).map((r) => r.teamId)).toEqual(["d", "b", "a", "c"]);
  });

  it("ignores unfinished games and byes", () => {
    const rows = computeStandings(["a", "b", "c"], [m(1, "a", "b", 10, 5, false), m(1, "c", null, 50, 0)], ["points_for"]);
    expect(rows.every((r) => r.wins + r.losses + r.ties === 0)).toBe(true);
    expect(rows.find((r) => r.teamId === "c")?.pointsFor).toBe(50);
  });
});
