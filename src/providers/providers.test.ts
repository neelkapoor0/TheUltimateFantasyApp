import { describe, expect, it } from "vitest";
import { defaultScoring } from "@/domain/settings";
import { fantasyPoints } from "@/domain/scoring/engine";
import { fixtureGames, fixturePlayers, fixtureWeekStats } from "./fixture";
import { buildWeekStats, mapDefenseLine, mapGameRow, mapPlayerStatRow } from "./nflverse";
import { mapSleeperPlayer, mapSleeperPlayers, mapSleeperTrending } from "./sleeper";
import { normalizeTeam } from "./teams";

// All rows below are made up for tests; no provider data lives in this repo.

describe("team codes", () => {
  it("maps nflverse and legacy codes to Sleeper's", () => {
    expect(normalizeTeam("LA")).toBe("LAR");
    expect(normalizeTeam("OAK")).toBe("LV");
    expect(normalizeTeam("kc")).toBe("KC");
    expect(normalizeTeam("FA")).toBeNull();
    expect(normalizeTeam(null)).toBeNull();
  });
});

describe("sleeper mapping", () => {
  it("maps a player and keeps other provider ids", () => {
    const p = mapSleeperPlayer("1234", {
      full_name: "Test Runner",
      first_name: "Test",
      last_name: "Runner",
      position: "RB",
      team: "KC",
      number: "22",
      injury_status: "Questionable",
      active: true,
      gsis_id: " 00-0000001 ",
      espn_id: 999,
    });
    expect(p).toMatchObject({ id: "1234", position: "RB", team: "KC", jerseyNumber: 22, gsisId: "00-0000001", providerIds: { sleeper: "1234", espn: "999" } });
  });

  it("turns DEF into a D/ST keyed by team", () => {
    expect(mapSleeperPlayer("KC", { position: "DEF", team: "KC", first_name: "Kansas City", last_name: "Chiefs" })).toMatchObject({
      id: "KC",
      position: "DST",
      fullName: "Kansas City Chiefs D/ST",
    });
  });

  it("drops other positions and retired players without a team", () => {
    expect(mapSleeperPlayer("1", { position: "LB", full_name: "X Y", team: "KC", active: true })).toBeNull();
    expect(mapSleeperPlayer("2", { position: "WR", full_name: "Old Timer", team: null, active: false })).toBeNull();
    expect(mapSleeperPlayers({ a: { position: "QB", full_name: "A B", team: "BUF", active: true } })).toHaveLength(1);
  });
});

describe("nflverse mapping", () => {
  it("reads only schedule columns and converts kickoff to UTC", () => {
    const g = mapGameRow(
      { game_id: "2026_01_AAA_BBB", season: "2026", game_type: "REG", week: "1", gameday: "2026-09-13", gametime: "13:00", away_team: "LA", away_score: "", home_team: "KC", home_score: "", home_moneyline: "-150", spread_line: "3" },
      new Date("2026-09-01T00:00:00Z"),
    );
    expect(g).toEqual({
      id: "2026_01_AAA_BBB",
      season: 2026,
      week: 1,
      seasonType: "REG",
      homeTeam: "KC",
      awayTeam: "LAR",
      kickoff: "2026-09-13T17:00:00.000Z",
      status: "scheduled",
      homeScore: null,
      awayScore: null,
    });
    // No betting fields leak into the record.
    expect(JSON.stringify(g)).not.toMatch(/moneyline|spread/);
  });

  it("marks games final once scores are in and maps playoff rounds", () => {
    const g = mapGameRow({ game_id: "x", season: "2026", game_type: "WC", week: "19", gameday: "2027-01-09", gametime: "16:30", away_team: "BUF", away_score: "20", home_team: "KC", home_score: "27" });
    expect(g).toMatchObject({ seasonType: "POST", status: "final", homeScore: 27, awayScore: 20 });
  });

  it("maps player stat columns to our keys", () => {
    const line = mapPlayerStatRow({
      completions: "20", attempts: "30", passing_yards: "250", passing_tds: "2", passing_interceptions: "1",
      carries: "3", rushing_yards: "12", fumbles_lost_total: "1", special_teams_tds: "0",
      fg_made_20_29: "1", fg_made_30_39: "1", fg_made_40_49: "1", fg_made_60_: "1",
    });
    expect(line).toMatchObject({ pass_cmp: 20, pass_inc: 10, pass_yd: 250, pass_td: 2, pass_int: 1, rush_att: 3, rush_yd: 12, fum_lost: 1, fg_0_39: 2, fg_40_49: 1, fg_60p: 1 });
    expect(line).not.toHaveProperty("ret_td");
  });

  it("builds D/ST lines with points and net yards allowed", () => {
    const line = mapDefenseLine(
      { def_sacks: "4", def_interceptions: "2", fumble_recovery_opp: "1", def_tds: "1", special_teams_tds: "1", def_punt_blocks: "1" },
      { passing_yards: "230", sack_yards_lost: "-25", rushing_yards: "95" },
      17,
    );
    expect(line).toEqual({ dst_sack: 4, dst_int: 2, dst_fum_rec: 1, dst_td: 2, dst_blk_kick: 1, dst_pts_allowed: 17, dst_yds_allowed: 300 });
  });

  it("ties stat rows to games and skips defensive individuals", () => {
    const games = [mapGameRow({ game_id: "G1", season: "2026", game_type: "REG", week: "2", gameday: "2026-09-20", gametime: "13:00", away_team: "BUF", away_score: "10", home_team: "KC", home_score: "24" })!];
    const players: Array<Record<string, string>> = [
      { player_id: "00-1", position: "WR", team: "KC", opponent_team: "BUF", season: "2026", week: "2", season_type: "REG", receptions: "5", receiving_yards: "60" },
      { player_id: "00-2", position: "LB", team: "KC", opponent_team: "BUF", season: "2026", week: "2", season_type: "REG", def_sacks: "1" },
      { player_id: "00-3", position: "WR", team: "KC", opponent_team: "BUF", season: "2026", week: "3", season_type: "REG", receptions: "9" },
    ];
    const teams: Array<Record<string, string>> = [
      { team: "KC", season: "2026", week: "2", season_type: "REG", def_sacks: "3" },
      { team: "BUF", season: "2026", week: "2", season_type: "REG", passing_yards: "200", sack_yards_lost: "-20", rushing_yards: "80" },
    ];
    const stats = buildWeekStats(2026, 2, players, teams, games);
    expect(stats.filter((s) => s.ref.gsis).map((s) => s.ref.gsis)).toEqual(["00-1"]);
    const kc = stats.find((s) => s.ref.id === "KC")!;
    expect(kc.stats).toMatchObject({ dst_sack: 3, dst_pts_allowed: 10, dst_yds_allowed: 260 });
    expect(kc.isFinal).toBe(true);
  });
});

describe("fixture provider", () => {
  it("has 12 players and a D/ST per team, all made up", () => {
    const players = fixturePlayers();
    expect(players).toHaveLength(32 * 13);
    expect(new Set(players.map((p) => p.id)).size).toBe(players.length);
  });

  it("gives every team 17 games and one bye", () => {
    const games = fixtureGames(2026, new Date("2027-03-01T00:00:00Z"));
    const counts = new Map<string, number>();
    for (const g of games) for (const t of [g.homeTeam, g.awayTeam]) counts.set(t, (counts.get(t) ?? 0) + 1);
    expect([...counts.values()].every((n) => n === 17)).toBe(true);
    expect(games.every((g) => g.status === "final")).toBe(true);
  });

  it("is deterministic and produces plausible fantasy scores", () => {
    const games = fixtureGames(2026, new Date("2027-03-01T00:00:00Z"));
    const a = fixtureWeekStats(2026, 1, games);
    const b = fixtureWeekStats(2026, 1, games);
    expect(a).toEqual(b);
    const ppr = defaultScoring("ppr");
    const qb1 = a.filter((s) => s.ref.id?.endsWith("-QB1")).map((s) => fantasyPoints(s.stats, ppr, "QB"));
    const avg = qb1.reduce((n, x) => n + x, 0) / qb1.length;
    expect(avg).toBeGreaterThan(10);
    expect(avg).toBeLessThan(30);
  });

  it("only reports stats for games that have started", () => {
    const games = fixtureGames(2026, new Date("2026-09-01T00:00:00Z"));
    expect(fixtureWeekStats(2026, 1, games)).toHaveLength(0);
  });
});

describe("sleeper trending", () => {
  it("ranks the list as given, keys defenses by team and skips junk", () => {
    const rows = mapSleeperTrending("add", [
      { player_id: "4034", count: 51234 },
      { player_id: "JAX", count: 900 },
      { player_id: "", count: 5 },
      { player_id: "4034", count: 3 },
      { player_id: "77", count: -1 },
      { nope: true },
    ]);
    expect(rows).toEqual([
      { kind: "add", playerId: "4034", count: 51234, rank: 1 },
      { kind: "add", playerId: "JAX", count: 900, rank: 2 },
    ]);
  });
  it("rejects a response that isn't a list", () => {
    expect(() => mapSleeperTrending("drop", { error: "x" })).toThrow();
  });
});
