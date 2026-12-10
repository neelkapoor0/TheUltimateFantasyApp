import { describe, expect, it } from "vitest";
import { fantasyPoints } from "@/domain/scoring/engine";
import { defaultScoring } from "@/domain/settings/defaults";
import { seasonTotals, sumLines } from "./season";

describe("seasonTotals", () => {
  const lines = [
    { playerId: "rb", season: 2026, week: 1, stats: { rush_yd: 120, rush_td: 1, rec: 3, rec_yd: 20 } },
    { playerId: "rb", season: 2026, week: 3, stats: { rush_yd: 40, rec: 1, rec_yd: 5 } },
    { playerId: "KC", season: 2026, week: 1, stats: { dst_pts_allowed: 0, dst_sack: 3 } },
    { playerId: "KC", season: 2026, week: 2, stats: { dst_pts_allowed: 35 } },
    { playerId: "ghost", season: 2026, week: 1, stats: { rush_yd: 10 } },
  ];
  const positions: Record<string, "RB" | "DST"> = { rb: "RB", KC: "DST" };
  const totals = seasonTotals(lines, (id) => positions[id]);
  const rb = totals.find((t) => t.playerId === "rb")!;
  const kc = totals.find((t) => t.playerId === "KC")!;

  it("sums stats and remembers the latest game", () => {
    expect(rb.games).toBe(2);
    expect(rb.stats).toEqual({ rush_yd: 160, rush_td: 1, rec: 4, rec_yd: 25 });
    expect(rb.lastWeek).toBe(3);
    expect(rb.lastStats).toEqual({ rush_yd: 40, rec: 1, rec_yd: 5 });
  });

  it("adds points game by game so per-game tiers count (D/ST points allowed)", () => {
    const ppr = defaultScoring("ppr");
    const perGame = fantasyPoints(lines[2].stats, ppr, "DST") + fantasyPoints(lines[3].stats, ppr, "DST");
    expect(kc.pprPoints).toBeCloseTo(perGame, 2);
    // Scoring the summed line instead would treat it as one 35-point game.
    expect(kc.pprPoints).not.toBeCloseTo(fantasyPoints(kc.stats, ppr, "DST"), 2);
  });

  it("scores the three presets differently only by receptions", () => {
    expect(rb.pprPoints - rb.stdPoints).toBeCloseTo(4, 2);
    expect(rb.halfPoints - rb.stdPoints).toBeCloseTo(2, 2);
  });

  it("skips players with no known position", () => {
    expect(totals.map((t) => t.playerId).sort()).toEqual(["KC", "rb"]);
  });

  it("sumLines avoids float drift", () => {
    expect(sumLines([{ pass_yd: 0.1 }, { pass_yd: 0.2 }])).toEqual({ pass_yd: 0.3 });
  });
});
