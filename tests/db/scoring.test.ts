import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { roundRobin } from "@/domain/schedule";
import { fantasyPoints } from "@/domain/scoring/engine";
import { defaultScoring, defaultSettings, type Position } from "@/domain/settings";
import { fixtureGames, fixturePlayers, fixtureProvider, fixtureWeekStats } from "@/providers/fixture";
import { scoreLeagues } from "@/server/jobs/league-scoring";
import { syncStats } from "@/server/jobs/nfl-sync";
import type { Providers } from "@/providers";
import type { StoredStat } from "@/server/jobs/store";
import { createTestDb, expectDbError, type TestDb } from "./harness";
import { createInvite, createLeague, createOnboardedUser, join, teamsOf, YEAR } from "./helpers";
import { pgliteLeagueStore, pgliteNflStore } from "./pglite-store";

let t: TestDb;
let commish: string;
let alex: string;
let outsider: string;
let leagueId: string;
let seasonId: string;
let myTeam: string;
let alexTeam: string;

const positions = new Map(fixturePlayers().map((p) => [p.id, p.position as Position]));
const ppr = defaultScoring("ppr");

const mine = [
  { player_id: "fx-KC-QB1", slot: "QB" },
  { player_id: "fx-KC-QB2", slot: "BENCH" },
  { player_id: "fx-KC-RB1", slot: "RB" },
  { player_id: "fx-BUF-RB1", slot: "RB" },
  { player_id: "fx-KC-WR1", slot: "WR" },
  { player_id: "fx-BUF-WR1", slot: "WR" },
  { player_id: "fx-KC-TE1", slot: "TE" },
  { player_id: "fx-KC-WR2", slot: "FLEX" },
  { player_id: "fx-KC-K1", slot: "K" },
  { player_id: "KC", slot: "DST" },
];
const alexs = [
  { player_id: "fx-SF-QB1", slot: "QB" },
  { player_id: "fx-SF-RB1", slot: "RB" },
  { player_id: "fx-SF-RB2", slot: "RB" },
  { player_id: "fx-SF-WR1", slot: "WR" },
  { player_id: "fx-SF-WR2", slot: "WR" },
  { player_id: "fx-SF-TE1", slot: "TE" },
  { player_id: "fx-SF-WR3", slot: "FLEX" },
  { player_id: "fx-SF-K1", slot: "K" },
  { player_id: "SF", slot: "DST" },
];

beforeEach(async () => {
  t = await createTestDb();
  commish = await createOnboardedUser(t, "Commish");
  alex = await createOnboardedUser(t, "Alex");
  outsider = await createOnboardedUser(t, "Outsider");
  ({ leagueId, seasonId } = await createLeague(t, commish, { teamCount: 4 }));
  await join(t, alex, await createInvite(t, commish, leagueId));
  const teams = await teamsOf(t, seasonId);
  myTeam = teams[0].id;
  alexTeam = teams[1].id;

  const store = pgliteNflStore(t);
  await store.upsertPlayers(fixturePlayers());
  await store.upsertGames(fixtureGames(YEAR, new Date(Date.UTC(YEAR, 0, 1))));
  await t.db.query("update public.nfl_games set kickoff = now() + make_interval(days => week * 7)");

  for (const [team, lineup] of [[myTeam, mine], [alexTeam, alexs]] as const) {
    for (const a of lineup) await t.asUser(commish, (tx) => tx.query("select public.commissioner_add_player($1, $2)", [team, a.player_id]));
  }
  // Every team plays every week (4 teams).
  const schedule = roundRobin(teams.map((x) => x.id), 14, 7);
  await t.asService((tx) => tx.query("select public.create_schedule($1, $2, $3)", [commish, seasonId, JSON.stringify(schedule)]));
  await t.asUser(commish, (tx) => tx.query("select public.start_season($1)", [seasonId]));
  await t.asUser(commish, (tx) => tx.query("select public.set_lineup($1, 1, $2)", [myTeam, JSON.stringify(mine)]));
  await t.asUser(alex, (tx) => tx.query("select public.set_lineup($1, 1, $2)", [alexTeam, JSON.stringify(alexs)]));
});
afterEach(async () => {
  await t.close();
});

/** Finish a week's games in the past and load their (synthetic) box scores. */
async function playWeek(week: number): Promise<StoredStat[]> {
  await t.db.query("update public.nfl_games set status = 'final', kickoff = now() - interval '2 days' where season = $1 and week = $2", [YEAR, week]);
  const store = pgliteNflStore(t);
  const games = await store.listGames(YEAR);
  const rows: StoredStat[] = fixtureWeekStats(YEAR, week, games).map((l) => ({
    playerId: l.ref.id!,
    gameId: l.gameId,
    season: YEAR,
    week,
    team: l.team,
    opponent: l.opponent,
    stats: l.stats,
    isFinal: l.isFinal,
    source: "fixture",
  }));
  await store.upsertStats(rows);
  return rows;
}

async function runScoring(opts: { weeks?: number[] } = {}) {
  const games = await pgliteNflStore(t).listGames(YEAR);
  return scoreLeagues(pgliteLeagueStore(t), games, YEAR, opts);
}

function expectedPoints(lineup: Array<{ player_id: string; slot: string }>, stats: StoredStat[], scoring = ppr) {
  const byPlayer = new Map(stats.map((s) => [s.playerId, s.stats]));
  let cents = 0;
  for (const a of lineup) {
    if (a.slot === "BENCH" || a.slot === "IR") continue;
    const line = byPlayer.get(a.player_id);
    if (line) cents += Math.round(fantasyPoints(line, scoring, positions.get(a.player_id)) * 100);
  }
  return cents / 100;
}

async function matchupFor(team: string, week: number) {
  const { rows } = await t.db.query<{ home_team_id: string; home_points: string; away_points: string; home_projected: string; away_projected: string; is_final: boolean }>(
    "select * from public.matchups where season_id = $1 and week = $2 and (home_team_id = $3 or away_team_id = $3)",
    [seasonId, week, team],
  );
  const m = rows[0];
  const home = m.home_team_id === team;
  return {
    points: Number(home ? m.home_points : m.away_points),
    projected: Number(home ? m.home_projected : m.away_projected),
    final: m.is_final,
  };
}

describe("weekly scoring", () => {
  it("scores starters only, freezes lineups and finalizes a finished week", async () => {
    const stats = await playWeek(1);
    const result = await runScoring();
    expect(result.details.scored).toBeGreaterThanOrEqual(1);

    const me = await matchupFor(myTeam, 1);
    expect(me.points).toBe(expectedPoints(mine, stats));
    expect(me.points).toBeGreaterThan(0);
    expect(me.final).toBe(true);
    expect((await matchupFor(alexTeam, 1)).points).toBe(expectedPoints(alexs, stats));
    // Teams with nobody rostered score zero.
    const empty = (await teamsOf(t, seasonId))[3].id;
    expect((await matchupFor(empty, 1)).points).toBe(0);

    const frozen = await t.db.query("select count(*)::int as n from public.lineup_entries where team_id = $1 and week = 1", [alexTeam]);
    expect(frozen.rows[0]).toEqual({ n: alexs.length });

    // Members read scores; outsiders don't.
    const read = async (u: string) => (await t.asUser(u, (tx) => tx.query("select * from public.team_week_scores where week = 1"))).rows.length;
    expect(await read(alex)).toBe(4);
    expect(await read(outsider)).toBe(0);
    await expectDbError(t.asUser(outsider, (tx) => tx.query("select * from public.season_lineups($1, 1)", [seasonId])), /not found/);
    await expectDbError(t.asUser(commish, (tx) => tx.query("select public.save_week_scores($1, 1, '[]', true)", [seasonId])), /permission denied/);
  });

  it("waits for a late box score even when every game says final", async () => {
    const stats = await playWeek(1);
    // The KC game's stats haven't arrived yet (think Monday night).
    const kcGame = stats.find((s) => s.playerId === "KC")!.gameId;
    await t.db.query("delete from public.player_game_stats where game_id = $1", [kcGame]);
    await t.db.query("insert into public.projections (player_id, season, week, stats) values ('fx-KC-QB1', $1, 1, '{\"pass_td\": 5}')", [YEAR]);

    await runScoring();
    const waiting = await matchupFor(myTeam, 1);
    expect(waiting.final).toBe(false);
    const withoutKc = stats.filter((s) => s.gameId !== kcGame);
    expect(waiting.points).toBe(expectedPoints(mine, withoutKc));
    // The QB still waiting on stats counts at his projection (5 TD = 20).
    expect(waiting.projected).toBe(Math.round((waiting.points + 20) * 100) / 100);

    // The box score lands overnight; the next run finalizes.
    await pgliteNflStore(t).upsertStats(stats.filter((s) => s.gameId === kcGame));
    await runScoring();
    expect(await matchupFor(myTeam, 1)).toMatchObject({ points: expectedPoints(mine, stats), final: true });
  });

  it("a player dropped after the week still counts for that week", async () => {
    const stats = await playWeek(1);
    await runScoring();
    const before = (await matchupFor(myTeam, 1)).points;
    await t.asUser(commish, (tx) => tx.query("select public.commissioner_drop_player($1, 'fx-KC-WR1')", [myTeam]));
    await runScoring({ weeks: [1] });
    expect((await matchupFor(myTeam, 1)).points).toBe(before);
    expect(before).toBe(expectedPoints(mine, stats));
    // ...but not in later weeks.
    const week2 = await t.asUser(commish, (tx) => tx.query("select * from public.team_lineup($1, 2)", [myTeam]));
    expect(week2.rows.some((r) => (r as { player_id: string }).player_id === "fx-KC-WR1")).toBe(false);
  });

  it("final weeks aren't rescored by default; the current week is projected", async () => {
    const stats = await playWeek(1);
    await runScoring();
    // A late stat correction doesn't move a final week unless asked.
    await t.db.query("update public.player_game_stats set stats = '{\"pass_td\": 9}' where player_id = 'fx-KC-QB1' and week = 1");
    await runScoring();
    expect((await matchupFor(myTeam, 1)).points).toBe(expectedPoints(mine, stats));

    await t.db.query("insert into public.projections (player_id, season, week, stats) values ('fx-KC-QB1', $1, 2, '{\"pass_td\": 2}')", [YEAR]);
    await runScoring();
    const week2 = await matchupFor(myTeam, 2);
    expect(week2).toMatchObject({ points: 0, final: false });
    expect(week2.projected).toBe(8);
  });

  it("a scoring change applied from a later week leaves earlier weeks alone", async () => {
    const week1 = await playWeek(1);
    const week2 = await playWeek(2);
    const half = defaultSettings({ teamCount: 4 });
    half.scoring = defaultScoring("half_ppr");
    await t.asService((tx) =>
      tx.query("select public.update_league_settings($1, $2, 'scoring', $3, 'forward', 2, '{}')", [commish, seasonId, JSON.stringify(half)]),
    );
    await runScoring();
    expect((await matchupFor(myTeam, 1)).points).toBe(expectedPoints(mine, week1, ppr));
    expect((await matchupFor(myTeam, 2)).points).toBe(expectedPoints(mine, week2, half.scoring));
  });

  it("the stats sync keeps fetching a week until its late box score arrives", async () => {
    await t.db.query("update public.nfl_games set status = 'final', kickoff = now() - interval '2 days' where season = $1 and week = 1", [YEAR]);
    const nfl = pgliteNflStore(t);
    const kcGame = (await nfl.listGames(YEAR)).find((g) => g.week === 1 && (g.homeTeam === "KC" || g.awayTeam === "KC"))!.id;
    // A provider whose KC box score isn't published yet (think Monday night).
    let published = false;
    const fx = fixtureProvider();
    const fetched: number[] = [];
    const providers: Providers = {
      players: fx,
      schedule: fx,
      stats: {
        name: "fixture",
        supportsLive: false,
        async fetchWeekStats(season, week, games) {
          fetched.push(week);
          return (await fx.fetchWeekStats(season, week, games)).filter((l) => published || l.gameId !== kcGame);
        },
      },
    };

    await syncStats(nfl, providers, YEAR);
    await runScoring();
    expect((await matchupFor(myTeam, 1)).final).toBe(false);

    // Next morning: every game says final, and the late box score is out.
    published = true;
    await syncStats(nfl, providers, YEAR);
    const kcRows = await t.db.query("select count(*)::int as n from public.player_game_stats where game_id = $1", [kcGame]);
    expect((kcRows.rows[0] as { n: number }).n).toBeGreaterThan(2);
    await runScoring();
    expect((await matchupFor(myTeam, 1)).final).toBe(true);

    // Once complete, the week isn't fetched again.
    fetched.length = 0;
    await syncStats(nfl, providers, YEAR);
    expect(fetched).not.toContain(1);
  });
});

describe("past weeks", () => {
  it("keep the frozen lineup: later pickups don't show on a final week's bench", async () => {
    await playWeek(1);
    await runScoring();
    expect((await matchupFor(myTeam, 1)).final).toBe(true);

    await t.asUser(commish, (tx) => tx.query("select public.commissioner_add_player($1, $2)", [myTeam, "fx-BUF-QB1"]));
    const lineup = async (week: number) =>
      (await t.asUser(commish, (tx) => tx.query<{ team_id: string; player_id: string }>("select * from public.season_lineups($1, $2)", [seasonId, week]))).rows
        .filter((r) => r.team_id === myTeam)
        .map((r) => r.player_id);

    expect(await lineup(1)).not.toContain("fx-BUF-QB1");
    expect((await lineup(1)).sort()).toEqual(mine.map((a) => a.player_id).sort());
    // The week still being played picks him up.
    expect(await lineup(2)).toContain("fx-BUF-QB1");
  });
});
