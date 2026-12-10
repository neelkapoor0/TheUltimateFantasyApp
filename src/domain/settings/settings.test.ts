import { describe, expect, it } from "vitest";
import {
  adjustForTeamCount,
  defaultSettings,
  describeChanges,
  detectPreset,
  needsRecalculationChoice,
  parseSettings,
  playoffByes,
  playoffRounds,
  playoffWeeks,
  presetPoints,
  rosterSize,
  sectionLockReason,
  starterSlots,
  leagueSettingsSchema,
  upgradeSettings,
  type LeagueSettings,
} from ".";
import { statLabel } from "@/domain/scoring/stats";

const clone = (s: LeagueSettings) => structuredClone(s);

describe("defaultSettings", () => {
  it("are valid for every allowed league size", () => {
    for (let teams = 4; teams <= 16; teams++) {
      const result = parseSettings(defaultSettings({ teamCount: teams }));
      expect(result.ok, `teams=${teams} ${JSON.stringify(!result.ok && result.errors)}`).toBe(true);
    }
  });

  it("match the ESPN-style brief: 10 teams, full PPR, 36h trade review, 4 veto votes", () => {
    const s = defaultSettings();
    expect(s.teamCount).toBe(10);
    expect(s.scoring.points.rec).toBe(1);
    expect(s.scoring.points.pass_yd).toBe(0.04);
    expect(s.scoring.points.pass_td).toBe(4);
    expect(s.scoring.points.pass_int).toBe(-2);
    expect(s.trades.reviewHours).toBe(36);
    expect(s.trades.vetoVotesRequired).toBe(4);
    expect(s.waivers.waiverPeriodHours).toBe(48);
    expect(s.waivers.type).toBe("rolling");
  });

  it("use the standard roster: QB, 2 RB, 2 WR, TE, FLEX, D/ST, K, 7 bench, 1 IR", () => {
    const { slots } = defaultSettings().roster;
    expect(slots).toMatchObject({ QB: 1, RB: 2, WR: 2, TE: 1, FLEX: 1, DST: 1, K: 1, BENCH: 7, IR: 1 });
    expect(starterSlots(slots)).toBe(9);
    expect(rosterSize(slots)).toBe(16);
  });

  it("keep coin limits within the safety ceilings", () => {
    const { coinPicks } = defaultSettings().fun;
    expect(coinPicks.maxStakePercent).toBeLessThanOrEqual(20);
    expect(coinPicks.maxOpenPicksPerWeek).toBeLessThanOrEqual(10);
  });
});

describe("presets", () => {
  it("only differ in points per reception", () => {
    expect(presetPoints("half_ppr").rec).toBe(0.5);
    expect(presetPoints("standard").rec).toBe(0);
    expect(presetPoints("standard").rec_yd).toBe(presetPoints("ppr").rec_yd);
  });

  it("are detected from a scoring map", () => {
    const s = defaultSettings({ preset: "half_ppr" });
    expect(detectPreset(s.scoring)).toBe("half_ppr");
    s.scoring.points.pass_td = 6;
    expect(detectPreset(s.scoring)).toBe("custom");
    const b = defaultSettings();
    b.scoring.bonuses.push({ id: "b1", stat: "rush_yd", min: 100, points: 3 });
    expect(detectPreset(b.scoring)).toBe("custom");
  });
});

describe("validation", () => {
  it("rejects team counts outside 4-16", () => {
    expect(parseSettings({ ...defaultSettings(), teamCount: 3 }).ok).toBe(false);
    expect(parseSettings({ ...defaultSettings(), teamCount: 17 }).ok).toBe(false);
  });

  it("rejects more playoff teams than league teams", () => {
    const s = defaultSettings({ teamCount: 6 });
    s.schedule.playoffTeams = 8;
    const r = parseSettings(s);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0].path).toBe("schedule.playoffTeams");
  });

  it("rejects a season longer than the NFL's 18 weeks", () => {
    const s = defaultSettings();
    s.schedule.regularSeasonWeeks = 16; // + 3 playoff weeks = 19
    expect(parseSettings(s).ok).toBe(false);
    s.schedule.regularSeasonWeeks = 15; // 18
    expect(parseSettings(s).ok).toBe(true);
    s.schedule.weeksPerPlayoffRound = 2; // 15 + 6
    expect(parseSettings(s).ok).toBe(false);
  });

  it("rejects a veto threshold that the non-trading teams can never reach", () => {
    const s = defaultSettings({ teamCount: 6 });
    s.trades.vetoVotesRequired = 5; // only 4 managers can vote
    expect(parseSettings(s).ok).toBe(false);
    s.trades.vetoMode = "commissioner"; // threshold unused
    expect(parseSettings(s).ok).toBe(true);
  });

  it("rejects badly ordered D/ST tiers", () => {
    const s = defaultSettings();
    s.scoring.dstPointsAllowed = [
      { max: 10, points: 3 },
      { max: 5, points: 1 },
      { max: null, points: 0 },
    ];
    expect(parseSettings(s).ok).toBe(false);
    const t = defaultSettings();
    t.scoring.dstYardsAllowed = [{ max: 100, points: 1 }];
    expect(parseSettings(t).ok).toBe(false);
  });

  it("rejects a lineup with no starters", () => {
    const s = defaultSettings();
    s.roster.slots = { QB: 0, RB: 0, WR: 0, TE: 0, FLEX: 0, SUPERFLEX: 0, RB_WR: 0, WR_TE: 0, K: 0, DST: 0, BENCH: 5, IR: 0 };
    expect(parseSettings(s).ok).toBe(false);
  });

  it("allows superflex leagues", () => {
    const s = defaultSettings();
    s.roster.slots.SUPERFLEX = 1;
    expect(parseSettings(s).ok).toBe(true);
  });

  it("caps coin stakes at 20% no matter what", () => {
    const s = defaultSettings();
    s.fun.coinPicks.maxStakePercent = 50;
    expect(parseSettings(s).ok).toBe(false);
  });

  it("rejects duplicate tiebreakers and unknown stats in bonuses", () => {
    const s = defaultSettings();
    s.schedule.tiebreakers = ["h2h", "h2h"];
    expect(parseSettings(s).ok).toBe(false);
    const b = clone(defaultSettings()) as unknown as { scoring: { bonuses: unknown[] } };
    b.scoring.bonuses.push({ id: "x", stat: "made_up", min: 1, points: 1 });
    expect(parseSettings(b).ok).toBe(false);
  });

  it("fills in scoring stats added after a league was created", () => {
    const s = defaultSettings() as unknown as { scoring: { points: Record<string, number> } };
    delete s.scoring.points.dst_2pt_ret;
    const r = parseSettings(s);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.settings.scoring.points.dst_2pt_ret).toBe(2);
  });
});

describe("playoff math", () => {
  it("gives byes to fill the bracket", () => {
    expect([2, 4, 6, 8, 3, 5, 7].map((n) => [playoffRounds(n), playoffByes(n)])).toEqual([
      [1, 0],
      [2, 0],
      [3, 2],
      [3, 0],
      [2, 1],
      [3, 3],
      [3, 1],
    ]);
    expect(playoffWeeks(6, 2)).toBe(6);
  });
});

describe("locks and changes", () => {
  it("locks roster, size and draft settings once the draft starts", () => {
    expect(sectionLockReason("roster", "predraft")).toBeNull();
    expect(sectionLockReason("roster", "drafting")).toMatch(/draft/);
    expect(sectionLockReason("general", "regular")).toMatch(/draft/);
    expect(sectionLockReason("scoring", "regular")).toBeNull();
    expect(sectionLockReason("schedule", "regular")).toBeNull();
    expect(sectionLockReason("schedule", "playoffs")).toMatch(/playoffs/);
    expect(sectionLockReason("scoring", "complete")).toMatch(/over/);
  });

  it("asks how to apply scoring changes only once games have been played", () => {
    expect(needsRecalculationChoice("scoring", "predraft")).toBe(false);
    expect(needsRecalculationChoice("scoring", "regular")).toBe(true);
    expect(needsRecalculationChoice("waivers", "regular")).toBe(false);
  });

  it("keeps dependent settings valid when the league shrinks", () => {
    const s = adjustForTeamCount(defaultSettings({ teamCount: 12 }), 4);
    expect(s.teamCount).toBe(4);
    expect(s.trades.vetoVotesRequired).toBeLessThanOrEqual(2);
    expect(s.schedule.playoffTeams).toBeLessThanOrEqual(4);
    expect(parseSettings(s).ok).toBe(true);
  });

  it("describes changes in plain language", () => {
    const a = defaultSettings();
    const b = clone(a);
    b.trades.reviewHours = 24;
    b.scoring.points.rec = 0.5;
    expect(describeChanges(a, b)).toEqual([`Scoring · ${statLabel("rec")}: 1 → 0.5`, "Trades · Review hours: 36 → 24"]);
  });
});

describe("applySectionChange", () => {
  it("replaces one section and validates the whole document", async () => {
    const { applySectionChange } = await import(".");
    const before = defaultSettings({ teamCount: 10 });
    const result = applySectionChange(before, "trades", { ...before.trades, reviewHours: 24 });
    expect(result.ok && result.settings.trades.reviewHours).toBe(24);
    expect(result.ok && result.settings.scoring).toEqual(before.scoring);
  });

  it("rejects invalid values with readable messages", async () => {
    const { applySectionChange } = await import(".");
    const before = defaultSettings({ teamCount: 10 });
    const result = applySectionChange(before, "fun", { ...before.fun, coinPicks: { ...before.fun.coinPicks, maxStakePercent: 50 } });
    expect(result.ok).toBe(false);
    const tooMany = applySectionChange(before, "schedule", { ...before.schedule, playoffTeams: 12 });
    expect(!tooMany.ok && tooMany.errors[0].message).toMatch(/more than the number of teams/);
  });

  it("changing team count keeps dependent settings valid", async () => {
    const { applySectionChange } = await import(".");
    const before = defaultSettings({ teamCount: 12 });
    before.schedule.playoffTeams = 8;
    before.trades.vetoVotesRequired = 9;
    const result = applySectionChange(before, "general", { teamCount: 4 });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.settings.teamCount).toBe(4);
      expect(result.settings.schedule.playoffTeams).toBeLessThanOrEqual(4);
      expect(result.settings.trades.vetoVotesRequired).toBeLessThanOrEqual(2);
    }
  });

  it("refuses unknown sections and smuggled fields", async () => {
    const { applySectionChange } = await import(".");
    const before = defaultSettings();
    expect(applySectionChange(before, "version" as never, 2).ok).toBe(false);
    const extra = applySectionChange(before, "draft", { ...before.draft, sneaky: true });
    // Unknown keys are stripped by the schema rather than stored.
    expect(extra.ok && "sneaky" in extra.settings.draft).toBe(false);
  });
});

describe("position limits", () => {
  it("default to ESPN's maximums", () => {
    expect(defaultSettings().roster.positionLimits).toEqual({ QB: 4, RB: 8, WR: 8, TE: 3, K: 3, DST: 3 });
  });

  it("superflex adds a superflex slot and keeps 16 drafted spots", () => {
    const { slots } = defaultSettings({ format: "superflex" }).roster;
    expect(slots.SUPERFLEX).toBe(1);
    expect(rosterSize(slots)).toBe(rosterSize(defaultSettings().roster.slots));
  });

  it("can't be lower than the starting spots at that position", () => {
    const s = clone(defaultSettings());
    s.roster.slots.RB = 3;
    s.roster.positionLimits.RB = 2;
    const parsed = leagueSettingsSchema.safeParse(s);
    expect(parsed.success).toBe(false);
    s.roster.positionLimits.RB = null;
    expect(leagueSettingsSchema.safeParse(s).success).toBe(true);
  });

  it("older leagues without limits upgrade to no limits", () => {
    const s = clone(defaultSettings()) as unknown as { roster: Record<string, unknown> };
    delete s.roster.positionLimits;
    const upgraded = upgradeSettings(s) as { roster: { positionLimits: Record<string, null> } };
    expect(Object.values(upgraded.roster.positionLimits).every((v) => v === null)).toBe(true);
    expect(leagueSettingsSchema.safeParse(upgraded).success).toBe(true);
  });
});
