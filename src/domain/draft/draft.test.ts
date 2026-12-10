import { describe, expect, it } from "vitest";
import { autoDraft, draftOrder, type DraftablePlayer } from ".";

describe("draftOrder", () => {
  it("snakes every other round", () => {
    expect(draftOrder(["a", "b", "c"], 3)).toEqual(["a", "b", "c", "c", "b", "a", "a", "b", "c"]);
    expect(draftOrder(["a", "b"], 2, false)).toEqual(["a", "b", "a", "b"]);
  });
});

describe("autoDraft", () => {
  const pool: DraftablePlayer[] = [
    { id: "qb1", position: "QB", rank: 1 },
    { id: "rb1", position: "RB", rank: 2 },
    { id: "rb2", position: "RB", rank: 3 },
    { id: "qb2", position: "QB", rank: 4 },
    { id: "rb3", position: "RB", rank: 5 },
    { id: "rb4", position: "RB", rank: null },
  ];

  it("fills needs best-available in snake order, never drafting a player twice", () => {
    const picks = autoDraft(["a", "b"], pool, { QB: 1, RB: 2 });
    // a: qb1, (b: rb1, rb2), a: rb3, b: qb2, a: rb4
    expect(picks.get("a")).toEqual(["qb1", "rb3", "rb4"]);
    expect(picks.get("b")).toEqual(["rb1", "rb2", "qb2"]);
    const all = [...picks.values()].flat();
    expect(new Set(all).size).toBe(all.length);
  });

  it("skips picks when the pool runs out at a position", () => {
    const picks = autoDraft(["a", "b"], pool, { QB: 2 });
    expect(picks.get("a")).toEqual(["qb1"]);
    expect(picks.get("b")).toEqual(["qb2"]);
  });
});

describe("rosterFill", () => {
  it("fills dedicated slots first, then flex, then bench", async () => {
    const { rosterFill } = await import(".");
    const players = [
      { id: "rb1", position: "RB" as const },
      { id: "rb2", position: "RB" as const },
      { id: "rb3", position: "RB" as const },
      { id: "qb1", position: "QB" as const },
      { id: "qb2", position: "QB" as const },
    ];
    const fill = rosterFill({ QB: 1, RB: 2, WR: 2, FLEX: 1, BENCH: 2 }, players);
    const at = (slot: string) => fill.filter((f) => f.slot === slot).map((f) => f.player?.id ?? null);
    expect(at("QB")).toEqual(["qb1"]);
    expect(at("RB")).toEqual(["rb1", "rb2"]);
    expect(at("WR")).toEqual([null, null]);
    expect(at("FLEX")).toEqual(["rb3"]);
    expect(at("BENCH")).toEqual(["qb2", null]);
  });
});

describe("draftGrades", () => {
  it("curves teams by value over their slots", async () => {
    const { draftGrades } = await import(".");
    // Team a takes the best player each round; team d takes the worst.
    const picks = [
      { teamId: "a", overall: 1, value: 10 },
      { teamId: "b", overall: 2, value: 6 },
      { teamId: "c", overall: 3, value: 5 },
      { teamId: "d", overall: 4, value: 1 },
      { teamId: "d", overall: 5, value: 2 },
      { teamId: "c", overall: 6, value: 4 },
      { teamId: "b", overall: 7, value: 3 },
      { teamId: "a", overall: 8, value: 9 },
    ];
    const grades = draftGrades(picks);
    expect(grades[0].teamId).toBe("a");
    expect(grades[0].grade.startsWith("A")).toBe(true);
    expect(grades.at(-1)!.teamId).toBe("d");
    expect(["D", "F", "C-"]).toContain(grades.at(-1)!.grade);
  });

  it("gives everyone the same grade-ish when the draft is even", async () => {
    const { draftGrades } = await import(".");
    const grades = draftGrades([
      { teamId: "a", overall: 1, value: 5 },
      { teamId: "b", overall: 2, value: 5 },
    ]);
    expect(new Set(grades.map((g) => g.grade)).size).toBe(1);
  });
});
