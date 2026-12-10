import { describe, expect, it } from "vitest";
import { defaultSettings, type SlotType } from "@/domain/settings";
import { applyMove, canFill, canMove, defaultSlotFor, lineupPoints, optimalLineup, validateLineup, type Assignment, type LineupPlayer } from ".";

const slots = defaultSettings().roster.slots; // QB, 2RB, 2WR, TE, FLEX, K, DST, 7 BN, 1 IR

const roster: LineupPlayer[] = [
  { playerId: "qb1", position: "QB" },
  { playerId: "qb2", position: "QB" },
  { playerId: "rb1", position: "RB" },
  { playerId: "rb2", position: "RB" },
  { playerId: "rb3", position: "RB" },
  { playerId: "wr1", position: "WR" },
  { playerId: "wr2", position: "WR" },
  { playerId: "wr3", position: "WR" },
  { playerId: "te1", position: "TE" },
  { playerId: "k1", position: "K" },
  { playerId: "dst", position: "DST" },
  { playerId: "hurt", position: "WR", injuryStatus: "Out" },
];

const good: Assignment[] = [
  { playerId: "qb1", slot: "QB" },
  { playerId: "qb2", slot: "BENCH" },
  { playerId: "rb1", slot: "RB" },
  { playerId: "rb2", slot: "RB" },
  { playerId: "rb3", slot: "FLEX" },
  { playerId: "wr1", slot: "WR" },
  { playerId: "wr2", slot: "WR" },
  { playerId: "wr3", slot: "BENCH" },
  { playerId: "te1", slot: "TE" },
  { playerId: "k1", slot: "K" },
  { playerId: "dst", slot: "DST" },
  { playerId: "hurt", slot: "IR" },
];

describe("validateLineup", () => {
  it("accepts a legal lineup", () => {
    expect(validateLineup(good, roster, slots)).toEqual([]);
  });

  it("rejects wrong positions, too many starters and unknown players", () => {
    const bad = good.map((a) => (a.playerId === "qb2" ? { ...a, slot: "RB" as const } : a));
    const messages = validateLineup(bad, roster, slots).map((e) => e.message);
    expect(messages.some((m) => /can't play RB/.test(m))).toBe(true);
    expect(messages.some((m) => /Too many players at RB/.test(m))).toBe(true);
    expect(validateLineup([...good, { playerId: "ghost", slot: "BENCH" }], roster, slots).some((e) => /isn't on this roster/.test(e.message))).toBe(true);
  });

  it("only lets injured players use IR, and requires everyone to have a spot", () => {
    const irHealthy = good.map((a) => (a.playerId === "wr3" ? { ...a, slot: "IR" as const } : a.playerId === "hurt" ? { ...a, slot: "BENCH" as const } : a));
    expect(validateLineup(irHealthy, roster, slots).some((e) => /Only injured/.test(e.message))).toBe(true);
    expect(validateLineup(good.slice(1), roster, slots).some((e) => /needs a spot/.test(e.message))).toBe(true);
  });

  it("keeps locked players where they are", () => {
    const locked = roster.map((p) => (p.playerId === "rb3" ? { ...p, locked: true } : p));
    const moved = good.map((a) => (a.playerId === "rb3" ? { ...a, slot: "BENCH" as const } : a.playerId === "wr3" ? { ...a, slot: "FLEX" as const } : a));
    expect(validateLineup(moved, locked, slots, good).some((e) => /locked/.test(e.message))).toBe(true);
    expect(validateLineup(good, locked, slots, good)).toEqual([]);
  });
});

describe("optimalLineup", () => {
  const pts: Record<string, number> = { qb1: 20, qb2: 25, rb1: 15, rb2: 5, rb3: 12, wr1: 18, wr2: 9, wr3: 11, te1: 7, k1: 8, dst: 6, hurt: 0 };
  const withPoints = roster.map((p) => ({ ...p, points: pts[p.playerId] }));

  it("starts the best players and uses FLEX for the best leftover", () => {
    const best = optimalLineup(withPoints, slots, good);
    const slotOf = Object.fromEntries(best.map((a) => [a.playerId, a.slot]));
    expect(slotOf.qb2).toBe("QB");
    expect(slotOf.qb1).toBe("BENCH");
    expect([slotOf.rb1, slotOf.rb3]).toEqual(["RB", "RB"]);
    expect([slotOf.wr1, slotOf.wr3]).toEqual(["WR", "WR"]);
    expect(slotOf.wr2).toBe("FLEX");
    expect(slotOf.hurt).toBe("IR");
    expect(validateLineup(best, roster, slots)).toEqual([]);
    expect(lineupPoints(best, new Map(Object.entries(pts)))).toBe(25 + 15 + 12 + 18 + 11 + 9 + 7 + 8 + 6);
  });

  it("never moves locked players", () => {
    const locked = withPoints.map((p) => (p.playerId === "qb1" ? { ...p, locked: true } : p));
    const best = optimalLineup(locked, slots, good);
    expect(best.find((a) => a.playerId === "qb1")?.slot).toBe("QB");
    expect(best.find((a) => a.playerId === "qb2")?.slot).toBe("BENCH");
  });
});

describe("helpers", () => {
  it("knows slot eligibility", () => {
    expect(canFill("FLEX", { position: "TE" })).toBe(true);
    expect(canFill("FLEX", { position: "QB" })).toBe(false);
    expect(canFill("SUPERFLEX", { position: "QB" })).toBe(true);
    expect(canFill("IR", { position: "RB", injuryStatus: "IR" })).toBe(true);
    expect(canFill("IR", { position: "RB", injuryStatus: "Questionable" })).toBe(false);
  });

  it("puts new players in an open starting slot when there is one", () => {
    const partial = good.filter((a) => a.playerId !== "k1");
    expect(defaultSlotFor({ playerId: "k2", position: "K" }, partial, slots)).toBe("K");
    expect(defaultSlotFor({ playerId: "k2", position: "K" }, good, slots)).toBe("BENCH");
  });
});

describe("canMove / applyMove", () => {
  const qb = { position: "QB" as const };
  const rb = { position: "RB" as const };
  const wr = { position: "WR" as const };

  it("allows eligible moves and swaps both ways", () => {
    expect(canMove(rb, "BENCH", "FLEX")).toBe(true);
    expect(canMove(rb, "BENCH", "RB", rb)).toBe(true);
    // A WR can take the FLEX from an RB only if the RB can go where the WR was.
    expect(canMove(wr, "WR", "FLEX", rb)).toBe(false);
    expect(canMove(wr, "BENCH", "FLEX", rb)).toBe(true);
    expect(canMove(qb, "BENCH", "FLEX")).toBe(false);
  });

  it("never moves locked players, and doesn't 'move' within the same slot", () => {
    expect(canMove({ ...rb, locked: true }, "BENCH", "RB")).toBe(false);
    expect(canMove(rb, "BENCH", "RB", { ...rb, locked: true })).toBe(false);
    expect(canMove(rb, "RB", "RB", rb)).toBe(false);
  });

  it("only injured players can go to IR", () => {
    expect(canMove(rb, "BENCH", "IR")).toBe(false);
    expect(canMove({ ...rb, injuryStatus: "Out" }, "BENCH", "IR")).toBe(true);
  });

  it("applyMove swaps the occupant into the mover's old slot", () => {
    const before = new Map<string, SlotType>([
      ["a", "BENCH"],
      ["b", "RB"],
    ]);
    const after = applyMove(before, "a", "RB", "b");
    expect(Object.fromEntries(after)).toEqual({ a: "RB", b: "BENCH" });
    expect(Object.fromEntries(before)).toEqual({ a: "BENCH", b: "RB" });
  });
});
