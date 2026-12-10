import { describe, expect, it } from "vitest";
import { isClean } from "@/safety/word-filter";
import { findBannedTerms, findMoneySymbols } from "@/safety/vocabulary";
import { ALL_TEMPLATES, draftPickLine, lineupNote, matchupLine, normalCdf, pick, streakNote, winChance } from ".";

describe("winChance", () => {
  it("is a coin flip for identical projections", () => {
    expect(winChance({ points: 0, projected: 110 }, { points: 0, projected: 110 })).toBeCloseTo(0.5, 5);
  });

  it("favors the higher projection, more so as the gap grows", () => {
    const small = winChance({ points: 0, projected: 115 }, { points: 0, projected: 105 });
    const big = winChance({ points: 0, projected: 140 }, { points: 0, projected: 100 });
    expect(small).toBeGreaterThan(0.5);
    expect(big).toBeGreaterThan(small);
    expect(big).toBeLessThanOrEqual(0.99);
  });

  it("firms up late in the week with the same margin", () => {
    const early = winChance({ points: 10, projected: 120 }, { points: 10, projected: 110 });
    const late = winChance({ points: 115, projected: 120 }, { points: 105, projected: 110 });
    expect(late).toBeGreaterThan(early);
  });

  it("is decided when final, and clamped before", () => {
    expect(winChance({ points: 90, projected: 90 }, { points: 80, projected: 80 }, true)).toBe(1);
    expect(winChance({ points: 80, projected: 80 }, { points: 90, projected: 90 }, true)).toBe(0);
    expect(winChance({ points: 80, projected: 80 }, { points: 80, projected: 80 }, true)).toBe(0.5);
    expect(winChance({ points: 90, projected: 90 }, { points: 80, projected: 80 })).toBe(0.99);
  });

  it("normalCdf matches known values", () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 6);
    expect(normalCdf(1.96)).toBeCloseTo(0.975, 3);
    expect(normalCdf(-1)).toBeCloseTo(0.1587, 3);
  });
});

describe("matchupLine", () => {
  const base = { id: "m1", home: { name: "Gridiron Gang", points: 0, projected: 110 }, away: { name: "Turf Toes", points: 0, projected: 108 } };

  it("is deterministic per matchup", () => {
    expect(matchupLine({ ...base, status: "upcoming" })).toBe(matchupLine({ ...base, status: "upcoming" }));
    expect(pick(["a", "b", "c"], "same")).toBe(pick(["a", "b", "c"], "same"));
  });

  it("calls a blowout a blowout and a squeaker a squeaker", () => {
    const blowout = matchupLine({ ...base, status: "final", home: { ...base.home, points: 150 }, away: { ...base.away, points: 90 } });
    expect(blowout).toMatch(/mercy|rolled|statement/i);
    expect(blowout).toContain("Gridiron Gang");
    const close = matchupLine({ ...base, status: "final", home: { ...base.home, points: 101.2 }, away: { ...base.away, points: 103 } });
    expect(close).toMatch(/photo|whisker|heart/i);
    expect(close).toContain("Turf Toes");
  });

  it("spots a comeback in progress", () => {
    const line = matchupLine({
      ...base,
      status: "live",
      home: { name: "Gridiron Gang", points: 70, projected: 95 },
      away: { name: "Turf Toes", points: 50, projected: 112 },
    });
    expect(line).toMatch(/comeback|flip/i);
  });

  it("handles byes and ties", () => {
    expect(matchupLine({ ...base, status: "upcoming", away: null })).toMatch(/bye/i);
    expect(matchupLine({ ...base, status: "final", home: { ...base.home, points: 99 }, away: { ...base.away, points: 99 } })).toMatch(/tie/i);
  });
});

describe("team notes", () => {
  it("roasts a bench that outscored the starters", () => {
    expect(lineupNote("t", { points: 80, benchPoints: 95, optimalPoints: 120 })).toMatch(/bench/i);
  });
  it("praises a perfect lineup", () => {
    expect(lineupNote("t", { points: 120, benchPoints: 20, optimalPoints: 120 })).toMatch(/perfect|kiss/i);
    expect(lineupNote("t", { points: 100, benchPoints: 20, optimalPoints: 120 })).toBeNull();
  });
  it("notes streaks of three or more", () => {
    expect(streakNote("t", { kind: "W", length: 4 })).toContain("4");
    expect(streakNote("t", { kind: "L", length: 2 })).toBeNull();
  });
});

describe("draftPickLine", () => {
  it("calls value picks and reaches", () => {
    expect(draftPickLine("p", { team: "A", player: "X", overall: 40, rank: 12, auto: false })).toMatch(/value|steal/i);
    expect(draftPickLine("p", { team: "A", player: "X", overall: 5, rank: 80, auto: false })).toMatch(/bold|knows/i);
    expect(draftPickLine("p", { team: "A", player: "X", overall: 5, rank: 4, auto: true })).toMatch(/autopick/i);
  });
});

describe("tone", () => {
  it("every template is clean, money-free and free of sportsbook words", () => {
    for (const line of ALL_TEMPLATES) {
      expect(isClean(line), line).toBe(true);
      expect(findBannedTerms(line), line).toEqual([]);
      expect(findMoneySymbols(line), line).toEqual([]);
    }
  });

  it("never targets the manager, only the team or the decision", () => {
    for (const line of ALL_TEMPLATES.map((l) => l.replace(/\{\w+\}/g, "Team"))) {
      expect(line, line).not.toMatch(/\b(you|your|idiot|stupid|dumb|loser)\b/i);
    }
  });
});
