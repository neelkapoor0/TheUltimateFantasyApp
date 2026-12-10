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
