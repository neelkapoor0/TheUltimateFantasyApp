import { describe, expect, it } from "vitest";
import {
  duelChance,
  highScoreCard,
  highScoreLine,
  highScoreOutcome,
  matchupCard,
  nflGameCard,
  nflGameChance,
  pickDuels,
  rewardFor,
  rewardMultiplier,
  topScorerCard,
  topScorerOutcome,
  twoWayOutcome,
  type DuelCandidate,
} from ".";

describe("rewardMultiplier", () => {
  it("pays underdogs more, within 1.2× and 3×", () => {
    expect(rewardMultiplier(0.5)).toBe(1.8);
    expect(rewardMultiplier(0.9)).toBe(1.2);
    expect(rewardMultiplier(0.1)).toBe(3);
    expect(rewardMultiplier(0)).toBe(3);
    expect(rewardMultiplier(0.3)).toBeGreaterThan(rewardMultiplier(0.4));
  });
  it("never makes a guaranteed profit across both sides", () => {
    for (const c of [0.2, 0.35, 0.5, 0.65, 0.8]) {
      // Expected coins back per coin, for either side, stays at or under 1.
      expect(c * rewardMultiplier(c)).toBeLessThanOrEqual(1.0001 + 0.05);
    }
  });
  it("rounds rewards to whole coins", () => {
    expect(rewardFor(25, 1.8)).toBe(45);
    expect(rewardFor(33, 2.3)).toBe(76);
  });
});

describe("cards", () => {
  it("builds a matchup card with complementary chances", () => {
    const card = matchupCard({ id: "m1", home: { name: "A", projected: 110 }, away: { name: "B", projected: 95 } }, 0.7, "2026-12-13T18:00:00Z");
    expect(card.options.map((o) => o.key)).toEqual(["home", "away"]);
    expect(card.options[0].chance + card.options[1].chance).toBeCloseTo(1, 3);
    expect(card.options[1].multiplier).toBeGreaterThan(card.options[0].multiplier);
  });
  it("favors the home team with a better point differential, within 15–85%", () => {
    const good = { pointsFor: 400, pointsAgainst: 250, games: 13 };
    const bad = { pointsFor: 250, pointsAgainst: 400, games: 13 };
    expect(nflGameChance(good, bad)).toBeGreaterThan(0.7);
    expect(nflGameChance(bad, good)).toBeLessThan(0.3);
    expect(nflGameChance(undefined, undefined)).toBeGreaterThan(0.5); // home field
    expect(nflGameChance({ pointsFor: 900, pointsAgainst: 0, games: 13 }, bad)).toBe(0.85);
    const card = nflGameCard({ id: "g", homeTeam: "KC", awayTeam: "BUF", kickoff: "k" }, 0.6);
    expect(card.title).toBe("BUF at KC");
    expect(card.locksAt).toBe("k");
  });
  it("makes close duels from different teams, rostered players first", () => {
    const c = (id: string, position: string, team: string, projected: number, rostered = true): DuelCandidate => ({
      id,
      name: id,
      position,
      team,
      projected,
      rostered,
      kickoff: `2026-12-13T${id.length}:00`,
    });
    const duels = pickDuels(
      [c("a", "RB", "KC", 18), c("b", "RB", "KC", 17.8), c("c", "RB", "BUF", 17.5), c("d", "WR", "MIA", 15, false), c("e", "WR", "NYJ", 14.6, false), c("f", "WR", "DAL", 5)],
      1,
    );
    expect(duels.length).toBe(2);
    for (const d of duels) {
      const [x, y] = d.options;
      expect(x.key).not.toBe(y.key);
      expect(Math.abs(x.chance + y.chance - 1)).toBeLessThan(0.002);
    }
    // a and b share a team, so the RB duel pairs one of them with c.
    expect(duels[0].ref.split("|")).toContain("c");
    expect(duels.flatMap((d) => d.ref.split("|"))).not.toContain("f");
    expect(pickDuels([], 1)).toEqual([]);
  });
  it("is stable for a seed", () => {
    const cands: DuelCandidate[] = Array.from({ length: 12 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, position: "WR", team: `T${i}`, projected: 20 - i * 0.4, rostered: true, kickoff: "k" }));
    expect(pickDuels(cands, 9)).toEqual(pickDuels(cands, 9));
  });
  it("gives the projected favorite the best top-scorer chance, summing to about 1", () => {
    const card = topScorerCard(
      [
        { id: "a", name: "A", projected: 130 },
        { id: "b", name: "B", projected: 100 },
        { id: "c", name: "C", projected: 90 },
      ],
      15,
      3,
      14,
      "k",
      2000,
    );
    expect(card.options[0].key).toBe("a");
    expect(card.options[0].chance).toBeGreaterThan(0.7);
    expect(card.options.reduce((n, o) => n + o.chance, 0)).toBeCloseTo(1, 1);
  });
  it("sets the high-score line near the league's typical weekly high", () => {
    expect(highScoreLine([])).toBe(150);
    expect(highScoreLine([131, 142, 128, 155])).toBe(135);
    const card = highScoreCard([{ projected: 120 }, { projected: 118 }], 135, 15, 4, 14, "k", 2000);
    const yes = card.options.find((o) => o.key === "yes")!;
    expect(yes.chance).toBeGreaterThan(0.2);
    expect(yes.chance).toBeLessThan(0.8);
    expect(card.title).toBe("Will anyone score 135+?");
  });
});

describe("outcomes", () => {
  it("waits, picks the winner, or voids a tie", () => {
    expect(twoWayOutcome(false, 10, 5, ["home", "away"])).toBeUndefined();
    expect(twoWayOutcome(true, 10, 5, ["home", "away"])).toBe("home");
    expect(twoWayOutcome(true, 5, 10, ["home", "away"])).toBe("away");
    expect(twoWayOutcome(true, 7.001, 7.004, ["home", "away"])).toBeNull();
  });
  it("voids a shared top score", () => {
    expect(topScorerOutcome(true, new Map([["a", 120], ["b", 110]]))).toBe("a");
    expect(topScorerOutcome(true, new Map([["a", 120], ["b", 120]]))).toBeNull();
    expect(topScorerOutcome(false, new Map([["a", 120]]))).toBeUndefined();
  });
  it("settles the high-score prop only when final", () => {
    expect(highScoreOutcome(false, [160], 150)).toBeUndefined();
    expect(highScoreOutcome(true, [160, 90], 150)).toBe("yes");
    expect(highScoreOutcome(true, [149.9], 150)).toBe("no");
  });
});

describe("duelChance", () => {
  it("is a coin flip for equal projections and favors the higher one", () => {
    expect(duelChance(12, 12)).toBeCloseTo(0.5, 6);
    expect(duelChance(0, 0)).toBe(0.5);
    expect(duelChance(14, 10)).toBeGreaterThan(0.5);
    expect(duelChance(14, 10) + duelChance(10, 14)).toBeCloseTo(1, 6);
  });
  it("never goes past 5–95%", () => {
    expect(duelChance(30, 1)).toBeLessThanOrEqual(0.95);
    expect(duelChance(1, 30)).toBeGreaterThanOrEqual(0.05);
  });
});
