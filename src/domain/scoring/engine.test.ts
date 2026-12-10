import { describe, expect, it } from "vitest";
import { defaultScoring } from "@/domain/settings";
import { fantasyPoints, scoreStats, tierPoints } from "./engine";

const ppr = defaultScoring("ppr");

describe("scoreStats", () => {
  it("scores a quarterback line like ESPN PPR", () => {
    // 300 yds (12) + 3 TD (12) + 1 INT (-2) + 20 rush yds (2)
    expect(fantasyPoints({ pass_yd: 300, pass_td: 3, pass_int: 1, rush_yd: 20 }, ppr, "QB")).toBe(24);
  });

  it("scores receptions by preset", () => {
    const line = { rec: 6, rec_yd: 85, rec_td: 1 };
    expect(fantasyPoints(line, ppr)).toBe(20.5);
    expect(fantasyPoints(line, defaultScoring("half_ppr"))).toBe(17.5);
    expect(fantasyPoints(line, defaultScoring("standard"))).toBe(14.5);
  });

  it("avoids floating-point drift", () => {
    expect(fantasyPoints({ pass_yd: 251 }, ppr)).toBe(10.04);
    expect(fantasyPoints({ rush_yd: 7, rec_yd: 3 }, ppr)).toBe(1);
  });

  it("scores kickers by distance and penalizes misses", () => {
    expect(fantasyPoints({ fg_0_39: 2, fg_40_49: 1, fg_50_59: 1, pat_made: 3, fg_miss: 1, pat_miss: 1 }, ppr, "K")).toBe(6 + 4 + 5 + 3 - 1 - 1);
  });

  it("adds D/ST tiers only for defenses", () => {
    const line = { dst_sack: 3, dst_int: 1, dst_pts_allowed: 10, dst_yds_allowed: 280 };
    // 3 + 2 + tier(10 → 3) + tier(280 → 2)
    expect(fantasyPoints(line, ppr, "DST")).toBe(10);
    expect(fantasyPoints(line, ppr, "QB")).toBe(5);
  });

  it("applies bonuses once when the threshold is reached", () => {
    const scoring = { ...ppr, bonuses: [{ id: "b1", stat: "rush_yd" as const, min: 100, points: 3 }] };
    expect(fantasyPoints({ rush_yd: 99 }, scoring)).toBe(9.9);
    const at = scoreStats({ rush_yd: 100 }, scoring);
    expect(at.total).toBe(13);
    expect(at.lines.map((l) => l.key)).toContain("bonus:b1");
  });

  it("returns a line-by-line breakdown", () => {
    const { lines } = scoreStats({ pass_td: 2, pass_cmp: 20 }, ppr);
    expect(lines).toEqual([{ key: "pass_td", value: 2, points: 8 }]);
  });
});

describe("tierPoints", () => {
  const tiers = [
    { max: 0, points: 5 },
    { max: 6, points: 4 },
    { max: null, points: -5 },
  ];
  it("picks the first tier that covers the value", () => {
    expect(tierPoints(0, tiers)).toBe(5);
    expect(tierPoints(6, tiers)).toBe(4);
    expect(tierPoints(7, tiers)).toBe(-5);
  });
});
