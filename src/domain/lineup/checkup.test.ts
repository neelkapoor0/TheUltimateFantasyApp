import { describe, expect, it } from "vitest";
import { defaultSettings } from "@/domain/settings/defaults";
import { lineupCheckup, needsAttention, type CheckupPlayer } from "./checkup";

const slots = { ...defaultSettings({ teamCount: 10 }).roster.slots };
const p = (playerId: string, position: CheckupPlayer["position"], slot: CheckupPlayer["slot"], projected: number, extra: Partial<CheckupPlayer> = {}): CheckupPlayer => ({
  playerId,
  name: playerId,
  position,
  slot,
  projected,
  game: "scheduled",
  injuryStatus: null,
  locked: false,
  ...extra,
});

const full = (): CheckupPlayer[] => [
  p("qb", "QB", "QB", 20),
  p("rb1", "RB", "RB", 15),
  p("rb2", "RB", "RB", 12),
  p("wr1", "WR", "WR", 14),
  p("wr2", "WR", "WR", 11),
  p("te", "TE", "TE", 9),
  p("flex", "WR", "FLEX", 10),
  p("k", "K", "K", 8),
  p("dst", "DST", "DST", 7),
  p("bench-rb", "RB", "BENCH", 9),
];

describe("lineupCheckup", () => {
  it("is quiet for a healthy, best lineup", () => {
    const c = lineupCheckup(full(), slots);
    expect(c).toEqual({ problems: [], emptySlots: 0, gain: 0 });
    expect(needsAttention(c)).toBe(false);
  });
  it("flags starters on bye or out, and what the best lineup adds", () => {
    const players = full();
    players[1] = p("rb1", "RB", "RB", 0, { game: "bye" });
    players[3] = p("wr1", "WR", "WR", 14, { injuryStatus: "Out" });
    const c = lineupCheckup(players, slots);
    expect(c.problems.map((x) => [x.playerId, x.reason])).toEqual([
      ["rb1", "bye"],
      ["wr1", "out"],
    ]);
    // The bench RB (9) replaces the bye RB; nobody covers the injured WR's 14 but FLEX shuffles.
    expect(c.gain).toBeGreaterThanOrEqual(9);
    expect(needsAttention(c)).toBe(true);
  });
  it("ignores locked starters and counts empty slots", () => {
    const players = full().filter((x) => x.playerId !== "te");
    players[0] = p("qb", "QB", "QB", 0, { game: "bye", locked: true });
    const c = lineupCheckup(players, slots);
    expect(c.problems).toEqual([]);
    expect(c.emptySlots).toBe(1);
  });
  it("mentions doubtful starters without sounding the alarm", () => {
    const players = full();
    players[5] = p("te", "TE", "TE", 9, { injuryStatus: "Doubtful" });
    const c = lineupCheckup(players, slots);
    expect(c.problems[0].reason).toBe("doubtful");
    expect(needsAttention(c)).toBe(false);
  });
});
