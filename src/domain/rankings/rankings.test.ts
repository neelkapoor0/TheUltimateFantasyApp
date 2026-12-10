import { describe, expect, it } from "vitest";
import type { Position } from "@/domain/settings/schema";
import { availability, expectedPpg, flavorForReception, posRankLabel, rankPlayers, type RankInput } from "./index";

function player(id: string, position: Position, ppg: number, opts: Partial<RankInput> & { n?: number } = {}): RankInput {
  const n = opts.n ?? 12;
  return {
    playerId: id,
    position,
    team: "KC",
    active: true,
    injuryStatus: null,
    games: Array.from({ length: n }, (_, i) => ({ week: i + 1, points: ppg })),
    priorPpg: null,
    projected: ppg,
    ...opts,
  };
}

/** A realistic league-wide pool: per-position ppg falling off from the top. */
function pool(): RankInput[] {
  const out: RankInput[] = [];
  const spec: Array<[Position, number, number, number]> = [
    // position, count, top ppg, drop per player
    ["QB", 32, 24, 0.35],
    ["RB", 60, 22, 0.28],
    ["WR", 80, 21, 0.2],
    ["TE", 32, 15, 0.3],
    ["K", 32, 10, 0.08],
    ["DST", 32, 11, 0.15],
  ];
  for (const [pos, count, top, drop] of spec) {
    for (let i = 0; i < count; i++) out.push(player(`${pos}${i + 1}`, pos, Math.max(1, top - drop * i)));
  }
  return out;
}

describe("rankPlayers", () => {
  it("keeps kickers and defenses out of the top 100", () => {
    const ranked = rankPlayers(pool());
    const top100 = ranked.slice(0, 100);
    expect(top100.some((r) => r.position === "K" || r.position === "DST")).toBe(false);
    // ...but the best of them still rank, and rank first at their position.
    const bestDst = ranked.find((r) => r.position === "DST")!;
    expect(bestDst.posRank).toBe(1);
    expect(bestDst.overall).toBeGreaterThan(100);
  });

  it("ranks the best RBs and WRs ahead of QBs with similar points (scarcity)", () => {
    const ranked = rankPlayers(pool());
    const rb1 = ranked.find((r) => r.playerId === "RB1")!;
    const qb1 = ranked.find((r) => r.playerId === "QB1")!;
    expect(rb1.overall).toBeLessThan(qb1.overall);
  });

  it("orders players at a position by production", () => {
    const ranked = rankPlayers([...pool(), player("gibbs", "RB", 26), player("bijan", "RB", 23)]);
    const gibbs = ranked.find((r) => r.playerId === "gibbs")!;
    const bijan = ranked.find((r) => r.playerId === "bijan")!;
    expect(gibbs.overall).toBeLessThan(bijan.overall);
    expect(gibbs.posRank).toBe(1);
  });

  it("drops players on IR well down the list", () => {
    const ranked = rankPlayers([...pool(), player("hurt", "RB", 25, { injuryStatus: "IR" })]);
    const hurt = ranked.find((r) => r.playerId === "hurt")!;
    expect(hurt.overall).toBeGreaterThan(40);
  });

  it("doesn't let one big game top the list", () => {
    const ranked = rankPlayers([...pool(), player("flash", "WR", 40, { n: 1, projected: 8 })]);
    expect(ranked.find((r) => r.playerId === "flash")!.posRank).toBeGreaterThan(3);
  });

  it("ranks a starter with real games ahead of backups who haven't played", () => {
    // 40 backup QBs with no games and no history must not bury a below-average starter.
    const backups = Array.from({ length: 40 }, (_, i) => player(`bk${i}`, "QB", 0, { n: 0, projected: null }));
    const ranked = rankPlayers([...pool(), ...backups, player("meh", "QB", 13.5, { n: 11 })]);
    const meh = ranked.find((r) => r.playerId === "meh")!;
    expect(meh.posRank).toBeLessThanOrEqual(33);
    expect(ranked.filter((r) => r.playerId.startsWith("bk")).every((r) => r.posRank > meh.posRank)).toBe(true);
  });

  it("leaves out free agents and inactive players", () => {
    const ranked = rankPlayers([player("fa", "WR", 20, { team: null }), player("gone", "WR", 20, { active: false }), player("ok", "WR", 5)]);
    expect(ranked.map((r) => r.playerId)).toEqual(["ok"]);
  });

  it("numbers overall ranks 1..n with no gaps", () => {
    const ranked = rankPlayers(pool());
    expect(ranked.map((r) => r.overall)).toEqual(ranked.map((_, i) => i + 1));
  });
});

describe("expectedPpg", () => {
  it("ignores a zero projection (bye week)", () => {
    const p = player("a", "WR", 15, { projected: 0 });
    expect(expectedPpg(p, 8)).toBeCloseTo((15 * 12 + 8 * 3) / 15, 5);
  });

  it("weights recent games more", () => {
    const rising = player("r", "WR", 0, { projected: null, games: [...Array.from({ length: 8 }, (_, i) => ({ week: i + 1, points: 8 })), ...[9, 10, 11, 12].map((week) => ({ week, points: 20 }))] });
    const falling = player("f", "WR", 0, { projected: null, games: [...Array.from({ length: 8 }, (_, i) => ({ week: i + 1, points: 14 })), ...[9, 10, 11, 12].map((week) => ({ week, points: 8 }))] });
    // Same 12-game average (12 ppg), but form moves each one.
    expect(expectedPpg(rising, 12)).toBeGreaterThan(12.5);
    expect(expectedPpg(falling, 12)).toBeLessThan(15.5);
    expect(expectedPpg(falling, 12)).toBeGreaterThan(expectedPpg(rising, 12) - 3);
  });
});

describe("helpers", () => {
  it("maps injury statuses", () => {
    expect(availability(null)).toBe(1);
    expect(availability("IR")).toBeLessThan(0.5);
    expect(availability("Questionable")).toBeGreaterThan(0.9);
  });

  it("picks a flavor from points per reception", () => {
    expect(flavorForReception(1)).toBe("ppr");
    expect(flavorForReception(0.5)).toBe("half");
    expect(flavorForReception(0)).toBe("std");
  });

  it("labels positional ranks", () => {
    expect(posRankLabel("RB", 4)).toBe("RB4");
    expect(posRankLabel("DST", 1)).toBe("D/ST1");
    expect(posRankLabel("WR", null)).toBeNull();
  });
});
