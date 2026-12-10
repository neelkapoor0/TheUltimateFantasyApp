import { describe, expect, it } from "vitest";
import { injuryMultiplier, opponentFactors, projectStats, weightedAverage } from ".";

const g = (week: number, rush_yd: number, season = 2026) => ({ season, week, stats: { rush_yd } });

describe("projections", () => {
  it("weights recent games more", () => {
    const avg = weightedAverage([g(1, 50), g(2, 100)]);
    expect(avg.rush_yd).toBeGreaterThan(75);
    expect(avg.rush_yd).toBeLessThan(100);
  });

  it("uses only the last six games", () => {
    const games = [g(1, 1000), ...[2, 3, 4, 5, 6, 7].map((w) => g(w, 60))];
    expect(weightedAverage(games).rush_yd).toBeCloseTo(60);
  });

  it("leans on last season early in the year", () => {
    const early = projectStats({ recent: [g(1, 120)], priorSeasonAverage: { rush_yd: 40 } });
    expect(early.rush_yd).toBe(60); // 1/4 this season, 3/4 last season
    const later = projectStats({ recent: [1, 2, 3, 4].map((w) => g(w, 120)), priorSeasonAverage: { rush_yd: 40 } });
    expect(later.rush_yd).toBe(120);
  });

  it("scales by opponent, injury, and zeroes byes and outs", () => {
    const recent = [g(1, 100)];
    expect(projectStats({ recent, opponentFactor: 1.1 }).rush_yd).toBe(110);
    expect(projectStats({ recent, opponentFactor: 3 }).rush_yd).toBe(125); // clamped
    expect(projectStats({ recent, injuryStatus: "Questionable" }).rush_yd).toBe(85);
    expect(projectStats({ recent, injuryStatus: "Out" })).toEqual({});
    expect(projectStats({ recent, onBye: true })).toEqual({});
    expect(injuryMultiplier(null)).toBe(1);
  });

  it("doesn't scale points-allowed tiers by the opponent factor", () => {
    const p = projectStats({ recent: [{ season: 2026, week: 1, stats: { dst_pts_allowed: 20, dst_sack: 2 } }], opponentFactor: 1.2 });
    expect(p.dst_pts_allowed).toBe(20);
    expect(p.dst_sack).toBe(2.4);
  });

  it("shrinks opponent factors toward 1 on small samples", () => {
    const f = opponentFactors([
      { defense: "AAA", points: 30, games: 1 },
      { defense: "BBB", points: 10, games: 1 },
    ]);
    // raw 1.5 and 0.5, trust 1/5
    expect(f.get("AAA")).toBe(1.1);
    expect(f.get("BBB")).toBe(0.9);
  });
});
