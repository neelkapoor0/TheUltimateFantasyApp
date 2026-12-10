import { describe, expect, it } from "vitest";
import { defaultScoring, defaultSettings } from "@/domain/settings";
import { gamesWithStats, scorePlayerWeek, scoringForWeek, teamWeekScore, weekIsComplete, type WeekGame, type WeekPlayerInput } from ".";

const ppr = defaultScoring("ppr");
const slots = defaultSettings().roster.slots;

const games: WeekGame[] = [
  { id: "sun", homeTeam: "KC", awayTeam: "BUF", kickoff: "2026-09-13T17:00:00Z", status: "final" },
  { id: "mnf", homeTeam: "DAL", awayTeam: "NYG", kickoff: "2026-09-15T00:15:00Z", status: "final" },
];

const player = (over: Partial<WeekPlayerInput> & Pick<WeekPlayerInput, "playerId">): WeekPlayerInput => ({
  slot: "BENCH",
  position: "WR",
  team: "KC",
  stats: null,
  projection: null,
  ...over,
});

describe("scorePlayerWeek", () => {
  it("uses actual points once the game is final and its stats are in", () => {
    const s = scorePlayerWeek(player({ playerId: "a", stats: { rec: 5, rec_yd: 60 }, projection: { rec: 3 } }), games, new Set(["sun"]), ppr);
    expect(s).toMatchObject({ points: 11, projected: 11, done: true, opponent: "BUF", isHome: true });
  });

  it("a player with no stat row scored zero, but only once the game's stats are in", () => {
    const zero = scorePlayerWeek(player({ playerId: "a", projection: { rec: 4 } }), games, new Set(["sun"]), ppr);
    expect(zero).toMatchObject({ points: 0, projected: 0, done: true });
    const waiting = scorePlayerWeek(player({ playerId: "a", projection: { rec: 4 } }), games, new Set(), ppr);
    expect(waiting).toMatchObject({ points: 0, projected: 4, done: false });
  });

  it("projects players whose game hasn't started, and zeroes byes", () => {
    const upcoming: WeekGame[] = [{ ...games[0], status: "scheduled" }];
    expect(scorePlayerWeek(player({ playerId: "a", projection: { rec: 4 } }), upcoming, new Set(), ppr)).toMatchObject({
      game: "scheduled",
      projected: 4,
      done: false,
    });
    expect(scorePlayerWeek(player({ playerId: "b", team: "SEA", projection: { rec: 4 } }), games, new Set(), ppr)).toMatchObject({
      game: "bye",
      points: 0,
      projected: 0,
    });
  });

  it("mid-game with live stats, the estimate never drops below what's scored", () => {
    const live: WeekGame[] = [{ ...games[0], status: "in_progress" }];
    const s = scorePlayerWeek(player({ playerId: "a", stats: { rec: 8 }, projection: { rec: 5 } }), live, new Set(["sun"]), ppr);
    expect(s).toMatchObject({ points: 8, projected: 8, done: false });
  });
});

describe("weekIsComplete", () => {
  const boxScore = (gameId: string, home: string, away: string) => [
    { gameId, playerId: home, team: home },
    { gameId, playerId: away, team: away },
    { gameId, playerId: `${home}-qb`, team: home },
  ];

  it("waits for the Monday night box score even when every game says final", () => {
    const stats = boxScore("sun", "KC", "BUF");
    expect(weekIsComplete(games, gamesWithStats(stats))).toBe(false);
    expect(weekIsComplete(games, gamesWithStats([...stats, ...boxScore("mnf", "DAL", "NYG")]))).toBe(true);
    expect(weekIsComplete([{ ...games[0], status: "in_progress" }], new Set(["sun"]))).toBe(false);
    expect(weekIsComplete([], new Set())).toBe(false);
  });

  it("needs both defenses and a player line before a game counts as in", () => {
    const [kc, buf, qb] = boxScore("sun", "KC", "BUF");
    expect(gamesWithStats([qb]).has("sun")).toBe(false); // team file lagging
    expect(gamesWithStats([kc, buf]).has("sun")).toBe(false); // player file lagging
    expect(gamesWithStats([kc, qb]).has("sun")).toBe(false);
    expect(gamesWithStats([kc, buf, qb]).has("sun")).toBe(true);
  });
});

describe("teamWeekScore", () => {
  it("counts starters only, and tracks bench and the best possible lineup", () => {
    const roster: WeekPlayerInput[] = [
      player({ playerId: "qb", position: "QB", slot: "QB", stats: { pass_yd: 250, pass_td: 2 } }), // 18
      player({ playerId: "wr1", slot: "WR", stats: { rec: 2, rec_yd: 20 } }), // 4
      player({ playerId: "wr2", slot: "BENCH", stats: { rec: 6, rec_yd: 100, rec_td: 1 } }), // 22
      player({ playerId: "wr3", slot: "IR", stats: { rec: 10, rec_yd: 150 } }), // 25, but on IR
    ];
    const s = teamWeekScore(roster, games, new Set(["sun"]), ppr, slots);
    expect(s.points).toBe(22);
    expect(s.benchPoints).toBe(22);
    // Best lineup: QB + both healthy WRs (IR can't start).
    expect(s.optimalPoints).toBe(18 + 4 + 22);
  });

  it("projects the starters still waiting on stats", () => {
    const roster: WeekPlayerInput[] = [
      player({ playerId: "kc", slot: "WR", stats: { rec: 3 }, projection: { rec: 9 } }),
      player({ playerId: "dal", team: "DAL", slot: "WR", projection: { rec: 7 } }),
    ];
    const s = teamWeekScore(roster, games, new Set(["sun"]), ppr, slots);
    expect(s.points).toBe(3);
    expect(s.projected).toBe(10);
  });
});

describe("scoringForWeek", () => {
  const before = defaultSettings();
  const after = structuredClone(before);
  after.scoring.points.rec = 0.5;
  const change = (applyMode: "forward" | "recalculate" | "immediate", effectiveWeek: number | null, previous = before, changedAt = "2026-10-01T00:00:00Z") => ({
    section: "scoring",
    applyMode,
    effectiveWeek,
    changedAt,
    previous,
  });

  it("keeps the old rules for weeks before a forward change", () => {
    const history = [change("forward", 6)];
    expect(scoringForWeek(after, history, 5).points.rec).toBe(1);
    expect(scoringForWeek(after, history, 6).points.rec).toBe(0.5);
  });

  it("recalculated and immediate changes apply to every week", () => {
    expect(scoringForWeek(after, [change("recalculate", null)], 1).points.rec).toBe(0.5);
    expect(scoringForWeek(after, [change("immediate", null)], 1).points.rec).toBe(0.5);
  });

  it("walks back through several forward changes", () => {
    const middle = structuredClone(before);
    middle.scoring.points.rec = 0.75;
    const history = [
      change("forward", 4, before, "2026-09-20T00:00:00Z"), // 1 → 0.75 from week 4
      change("forward", 8, middle, "2026-10-20T00:00:00Z"), // 0.75 → 0.5 from week 8
      { ...change("forward", 1), section: "waivers" }, // other sections never matter
    ];
    expect(scoringForWeek(after, history, 2).points.rec).toBe(1);
    expect(scoringForWeek(after, history, 5).points.rec).toBe(0.75);
    expect(scoringForWeek(after, history, 9).points.rec).toBe(0.5);
  });
});
