import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { roundRobin } from "@/domain/schedule";
import { fixtureGames, fixturePlayers } from "@/providers/fixture";
import { createTestDb, expectDbError, type TestDb } from "./harness";
import { createInvite, createLeague, createOnboardedUser, join, teamsOf, YEAR } from "./helpers";
import { pgliteNflStore } from "./pglite-store";

let t: TestDb;
let commish: string;
let alex: string;
let outsider: string;
let leagueId: string;
let seasonId: string;
let myTeam: string;
let alexTeam: string;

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
  // Players and a schedule where week 1 hasn't started yet.
  const store = pgliteNflStore(t);
  await store.upsertPlayers(fixturePlayers());
  await store.upsertGames(fixtureGames(YEAR, new Date(Date.UTC(YEAR, 0, 1))));
  // Put every game in the future relative to the database clock.
  await t.db.query("update public.nfl_games set kickoff = now() + make_interval(days => week * 7)");
});
afterEach(async () => {
  await t.close();
});

const add = (user: string, team: string, player: string) =>
  t.asUser(user, (tx) => tx.query("select public.commissioner_add_player($1, $2)", [team, player]));
const setLineup = (user: string, team: string, week: number, lineup: Array<{ player_id: string; slot: string }>) =>
  t.asUser(user, (tx) => tx.query("select public.set_lineup($1, $2, $3)", [team, week, JSON.stringify(lineup)]));
const lineupOf = async (user: string, team: string, week: number) =>
  Object.fromEntries(
    (await t.asUser(user, (tx) => tx.query<{ player_id: string; slot: string }>("select * from public.team_lineup($1, $2)", [team, week]))).rows.map((r) => [
      r.player_id,
      r.slot,
    ]),
  );
/** Move a game's kickoff relative to the database clock. */
const kickoffIn = (team: string, week: number, seconds: number) =>
  t.db.query(
    "update public.nfl_games set kickoff = now() + make_interval(secs => $3) where season = $1 and week = $2 and (home_team = $4 or away_team = $4)",
    [YEAR, week, seconds, team],
  );

async function buildRoster() {
  for (const p of ["fx-KC-QB1", "fx-KC-QB2", "fx-KC-RB1", "fx-BUF-RB1", "fx-KC-WR1", "fx-BUF-WR1", "fx-KC-TE1", "fx-KC-K1", "KC"]) {
    await add(commish, myTeam, p);
  }
}

const starting = [
  { player_id: "fx-KC-QB1", slot: "QB" },
  { player_id: "fx-KC-QB2", slot: "BENCH" },
  { player_id: "fx-KC-RB1", slot: "RB" },
  { player_id: "fx-BUF-RB1", slot: "RB" },
  { player_id: "fx-KC-WR1", slot: "WR" },
  { player_id: "fx-BUF-WR1", slot: "WR" },
  { player_id: "fx-KC-TE1", slot: "TE" },
  { player_id: "fx-KC-K1", slot: "K" },
  { player_id: "KC", slot: "DST" },
];

describe("rosters", () => {
  it("only commissioners add players, once per league, within the roster limit", async () => {
    await expectDbError(add(alex, alexTeam, "fx-KC-QB1"), /Only commissioners/);
    await add(commish, myTeam, "fx-KC-QB1");
    await expectDbError(add(commish, alexTeam, "fx-KC-QB1"), /already on a team/);
    // Default roster: 9 starters + 7 bench + 1 IR = 17.
    const pool = fixturePlayers().filter((p) => p.id !== "fx-KC-QB1").slice(0, 18);
    for (const p of pool.slice(0, 17)) await add(commish, alexTeam, p.id);
    await expectDbError(add(commish, alexTeam, pool[17].id), /roster is full/);
  });

  it("members can see rosters; outsiders can't", async () => {
    await buildRoster();
    const seen = async (u: string) => (await t.asUser(u, (tx) => tx.query("select * from public.roster_entries"))).rows.length;
    expect(await seen(alex)).toBe(9);
    expect(await seen(outsider)).toBe(0);
    await expectDbError(t.asUser(alex, (tx) => tx.query("delete from public.roster_entries")), /permission denied/);
  });
});

describe("set_lineup", () => {
  beforeEach(buildRoster);

  it("new players start on the bench, and a saved lineup carries forward", async () => {
    expect(Object.values(await lineupOf(commish, myTeam, 1)).every((s) => s === "BENCH")).toBe(true);
    await setLineup(commish, myTeam, 1, starting);
    expect((await lineupOf(commish, myTeam, 1))["fx-KC-QB1"]).toBe("QB");
    expect((await lineupOf(commish, myTeam, 5))["fx-KC-QB1"]).toBe("QB");
  });

  it("enforces ownership, eligibility, counts and full coverage", async () => {
    await expectDbError(setLineup(alex, myTeam, 1, starting), /your own lineup/);
    await expectDbError(setLineup(commish, myTeam, 1, starting.map((a) => (a.player_id === "fx-KC-QB2" ? { ...a, slot: "WR" } : a))), /can't play/);
    await expectDbError(
      setLineup(commish, myTeam, 1, starting.map((a) => (a.player_id === "fx-KC-QB2" ? { ...a, slot: "QB" } : a))),
      /Too many players at QB/,
    );
    await expectDbError(setLineup(commish, myTeam, 1, starting.slice(1)), /needs a spot/);
    await expectDbError(setLineup(commish, myTeam, 1, [...starting, { player_id: "fx-SF-QB1", slot: "BENCH" }]), /isn't on this roster/);
    await expectDbError(setLineup(commish, myTeam, 1, [...starting, starting[0]]), /one spot/);
  });

  it("only injured players can use IR", async () => {
    await expectDbError(setLineup(commish, myTeam, 1, starting.map((a) => (a.player_id === "fx-KC-QB2" ? { ...a, slot: "IR" } : a))), /can't play/);
    await t.db.query("update public.nfl_players set injury_status = 'IR' where id = 'fx-KC-QB2'");
    await setLineup(commish, myTeam, 1, starting.map((a) => (a.player_id === "fx-KC-QB2" ? { ...a, slot: "IR" } : a)));
  });

  it("locks a player at kickoff, to the second, using the database clock", async () => {
    await setLineup(commish, myTeam, 1, starting);
    const swapQbs = starting.map((a) =>
      a.player_id === "fx-KC-QB1" ? { ...a, slot: "BENCH" } : a.player_id === "fx-KC-QB2" ? { ...a, slot: "QB" } : a,
    );
    await kickoffIn("KC", 1, 2); // two seconds from now: still open
    await setLineup(commish, myTeam, 1, swapQbs);
    await kickoffIn("KC", 1, -1); // kicked off a second ago
    await expectDbError(setLineup(commish, myTeam, 1, starting), /locked in place/);

    // Unlocked players (BUF plays later) can still move around locked ones.
    await kickoffIn("BUF", 1, 3600);
    const benchBufWr = swapQbs.map((a) => (a.player_id === "fx-BUF-WR1" ? { ...a, slot: "BENCH" } : a));
    await setLineup(commish, myTeam, 1, benchBufWr);
    expect((await lineupOf(commish, myTeam, 1))["fx-BUF-WR1"]).toBe("BENCH");
  });

  it("rejects past weeks and respects the future-weeks setting", async () => {
    await t.db.query("update public.nfl_games set status = 'final' where season = $1 and week = 1", [YEAR]);
    await expectDbError(setLineup(commish, myTeam, 1, starting), /week is over/);
    await setLineup(commish, myTeam, 4, starting);
    await t.db.query("update public.league_seasons set settings = jsonb_set(settings, '{lineup,allowFutureWeeks}', 'false') where id = $1", [seasonId]);
    await expectDbError(setLineup(commish, myTeam, 4, starting), /only allows setting the current week/);
  });

  it("won't let a commissioner drop a locked starter", async () => {
    await setLineup(commish, myTeam, 1, starting);
    await kickoffIn("KC", 1, -60);
    await expectDbError(t.asUser(commish, (tx) => tx.query("select public.commissioner_drop_player($1, 'fx-KC-QB1')", [myTeam])), /locked/);
    await t.asUser(commish, (tx) => tx.query("select public.commissioner_drop_player($1, 'fx-KC-QB2')", [myTeam]));
  });
});

describe("schedule", () => {
  it("is created by the server for commissioners, then the season can start", async () => {
    const teams = (await teamsOf(t, seasonId)).map((x) => x.id);
    const matchups = roundRobin(teams, 14);
    const create = (actor: string) =>
      t.asService((tx) => tx.query("select public.create_schedule($1, $2, $3)", [actor, seasonId, JSON.stringify(matchups)]));
    await expectDbError(create(alex), /Only commissioners/);
    await expectDbError(t.asUser(commish, (tx) => tx.query("select public.start_season($1)", [seasonId])), /schedule first/);
    await create(commish);
    const { rows } = await t.db.query<{ n: number }>("select count(*)::int as n from public.matchups where season_id = $1", [seasonId]);
    expect(rows[0].n).toBe(28);
    await expectDbError(t.asUser(alex, (tx) => tx.query("select public.start_season($1)", [seasonId])), /Only commissioners/);
    await t.asUser(commish, (tx) => tx.query("select public.start_season($1)", [seasonId]));
    await expectDbError(t.asUser(commish, (tx) => tx.query("select public.start_season($1)", [seasonId])), /already started/);
    // Users can't call create_schedule directly.
    await expectDbError(t.asUser(commish, (tx) => tx.query("select public.create_schedule($1, $2, '[]')", [commish, seasonId])), /permission denied/);
  });
});
