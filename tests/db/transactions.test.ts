import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fixtureGames, fixturePlayers } from "@/providers/fixture";
import { createTestDb, expectDbError, type TestDb } from "./harness";
import { createInvite, createLeague, createOnboardedUser, join, teamsOf, YEAR } from "./helpers";
import { pgliteNflStore } from "./pglite-store";

let t: TestDb;
let commish: string;
let alex: string;
let blake: string;
let outsider: string;
let seasonId: string;
let myTeam: string;
let alexTeam: string;
let blakeTeam: string;
let openTeam: string;

beforeEach(async () => {
  t = await createTestDb();
  commish = await createOnboardedUser(t, "Commish");
  alex = await createOnboardedUser(t, "Alex");
  blake = await createOnboardedUser(t, "Blake");
  outsider = await createOnboardedUser(t, "Outsider");
  let leagueId: string;
  ({ leagueId, seasonId } = await createLeague(t, commish, { teamCount: 4 }));
  await join(t, alex, await createInvite(t, commish, leagueId));
  await join(t, blake, await createInvite(t, commish, leagueId));
  const teams = await teamsOf(t, seasonId);
  [myTeam, alexTeam, blakeTeam, openTeam] = teams.map((x) => x.id);
  const store = pgliteNflStore(t);
  await store.upsertPlayers(fixturePlayers());
  await store.upsertGames(fixtureGames(YEAR, new Date(Date.UTC(YEAR, 0, 1))));
  // Every game in the future; week 1 is the current week.
  await t.db.query("update public.nfl_games set kickoff = now() + make_interval(days => week * 7), status = 'scheduled'");
  await t.db.query("update public.league_seasons set phase = 'regular' where id = $1", [seasonId]);
  // Waivers run every day at 3am league time; trades have no deadline by default here.
  await patch("{trades,deadlineWeek}", null);
  // Most tests here stack one position; position limits get their own tests below.
  await patch("{roster,positionLimits}", { QB: null, RB: null, WR: null, TE: null, K: null, DST: null });
});
afterEach(async () => {
  await t.close();
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function patch(path: string, value: unknown) {
  return t.db.query("update public.league_seasons set settings = jsonb_set(settings, $2::text[], $3::jsonb) where id = $1", [
    seasonId,
    path,
    JSON.stringify(value),
  ]);
}
function q<T = Record<string, unknown>>(user: string, sql: string, params: unknown[] = []) {
  return t.asUser(user, async (tx) => (await tx.query<T>(sql, params)).rows);
}
async function one<T>(user: string, sql: string, params: unknown[] = []): Promise<T> {
  const rows = await q<{ v: T }>(user, sql, params);
  return rows[0].v;
}
const seed = (team: string, ...players: string[]) =>
  Promise.all(players.map((p) => q(commish, "select public.commissioner_add_player($1, $2)", [team, p]))).then(() => undefined);
// commissioner_add_player checks the roster limit per call; run sequentially when it matters.
async function seedSeq(team: string, players: string[]) {
  for (const p of players) await q(commish, "select public.commissioner_add_player($1, $2)", [team, p]);
}
async function rosterOf(team: string) {
  const { rows } = await t.db.query<{ player_id: string; acquired_via: string }>(
    "select player_id, acquired_via from public.roster_entries where team_id = $1 order by player_id",
    [team],
  );
  return rows;
}
const ownerOf = async (player: string) =>
  (await t.db.query<{ team_id: string }>("select team_id from public.roster_entries where season_id = $1 and player_id = $2", [seasonId, player])).rows[0]?.team_id ??
  null;
const priorities = async () =>
  Object.fromEntries(
    (await t.db.query<{ id: string; waiver_priority: number }>("select id, waiver_priority from public.teams where season_id = $1", [seasonId])).rows.map((r) => [
      r.id,
      r.waiver_priority,
    ]),
  );
const coins = async (team: string) =>
  (await t.db.query<{ c: number }>("select waiver_coins_remaining as c from public.teams where id = $1", [team])).rows[0].c;
/** Move a team's week-1 game relative to now. */
const kickoffIn = (nflTeam: string, seconds: number) =>
  t.db.query(
    "update public.nfl_games set kickoff = now() + make_interval(secs => $2) where season = $1 and week = 1 and (home_team = $3 or away_team = $3)",
    [YEAR, seconds, nflTeam],
  );
/** Pretend every waiver period has already ended. */
const clearWaiversInPast = () => t.db.query("update public.player_waivers set clears_at = now() - interval '3 days'");
const tick = (user: string) => one<{ waivers: number; trades: number }>(user, "select public.league_tick($1) as v", [seasonId]);
const addFA = (user: string, team: string, add: string, drop: string | null = null) =>
  one<string>(user, "select public.add_free_agent($1, $2, $3) as v", [team, add, drop]);
const dropP = (user: string, team: string, player: string) => one<string>(user, "select public.drop_player($1, $2) as v", [team, player]);
const claim = (user: string, team: string, add: string, drop: string | null = null, bid = 0) =>
  one<string>(user, "select public.submit_claim($1, $2, $3, $4) as v", [team, add, drop, bid]);
const claimRow = async (id: string) =>
  (await t.db.query<{ status: string; result: string | null; rank: number }>("select status, result, rank from public.waiver_claims where id = $1", [id])).rows[0];
const propose = (actor: string, from: string, to: string, give: string[], get: string[], note: string | null = null, parent: string | null = null) =>
  t.asService(async (tx) => {
    const { rows } = await tx.query<{ id: string }>("select public.propose_trade($1, $2, $3, $4, $5, $6, $7) as id", [actor, from, to, give, get, note, parent]);
    return rows[0].id;
  });
const respond = (user: string, trade: string, accept: boolean) => one<string>(user, "select public.respond_trade($1, $2) as v", [trade, accept]);
const tradeRow = async (id: string) =>
  (await t.db.query<{ status: string; result: string | null }>("select status, result from public.trades where id = $1", [id])).rows[0];
/** A full-roster lineup with `starter` in a starting slot and everyone else on the bench. */
const lineupWith = async (team: string, starter: string, slot: string) =>
  (await rosterOf(team)).map((r) => ({ player_id: r.player_id, slot: r.player_id === starter ? slot : "BENCH" }));

// A roster of 17 (the default limit) for filling a team up.
const SEVENTEEN = fixturePlayers()
  .filter((p) => p.team === "NYJ" || p.team === "NYG")
  .slice(0, 17)
  .map((p) => p.id);

// ---------------------------------------------------------------------------
// Free agency
// ---------------------------------------------------------------------------

describe("free agents and drops", () => {
  it("adds a free agent to your own team and logs it", async () => {
    await addFA(alex, alexTeam, "fx-KC-QB1");
    expect(await rosterOf(alexTeam)).toEqual([{ player_id: "fx-KC-QB1", acquired_via: "free_agent" }]);
    const log = await q<{ kind: string; team_id: string; player_id: string; to_team_id: string }>(
      blake,
      "select x.kind, x.team_id, i.player_id, i.to_team_id from public.transactions x join public.transaction_items i on i.transaction_id = x.id",
    );
    expect(log).toEqual([{ kind: "add", team_id: alexTeam, player_id: "fx-KC-QB1", to_team_id: alexTeam }]);
    // Outsiders can't read the league's activity.
    expect(await q(outsider, "select * from public.transactions")).toEqual([]);
    expect(await q(outsider, "select * from public.transaction_items")).toEqual([]);
  });

  it("refuses moves for someone else's team, by outsiders, before the draft, and on rostered players", async () => {
    await expectDbError(addFA(alex, blakeTeam, "fx-KC-QB1"), /your own roster/);
    await expectDbError(addFA(outsider, alexTeam, "fx-KC-QB1"), /your own roster/);
    await expectDbError(addFA(alex, alexTeam, "nobody"), /not found/);
    await addFA(blake, blakeTeam, "fx-KC-QB1");
    await expectDbError(addFA(alex, alexTeam, "fx-KC-QB1"), /already on a team/);
    await expectDbError(dropP(alex, blakeTeam, "fx-KC-QB1"), /your own roster/);
    await expectDbError(dropP(alex, alexTeam, "fx-KC-QB1"), /isn't on this team/);
    // Commissioners can move players on any team.
    await addFA(commish, alexTeam, "fx-BUF-QB1");
    expect(await ownerOf("fx-BUF-QB1")).toBe(alexTeam);
    await t.db.query("update public.league_seasons set phase = 'predraft' where id = $1", [seasonId]);
    await expectDbError(addFA(alex, alexTeam, "fx-KC-RB1"), /after the draft/);
  });

  it("enforces the roster limit unless someone is dropped in the same move", async () => {
    await seedSeq(alexTeam, SEVENTEEN);
    await expectDbError(addFA(alex, alexTeam, "fx-KC-QB1"), /roster is full/);
    await addFA(alex, alexTeam, "fx-KC-QB1", SEVENTEEN[0]);
    expect((await rosterOf(alexTeam)).length).toBe(17);
    expect(await ownerOf(SEVENTEEN[0])).toBeNull();
    await expectDbError(addFA(alex, alexTeam, "fx-KC-RB1", "fx-BUF-QB1"), /isn't on this team/);
  });

  it("puts dropped players on waivers so nobody can grab them instantly", async () => {
    await seed(alexTeam, "fx-KC-QB1");
    await dropP(alex, alexTeam, "fx-KC-QB1");
    const { rows } = await t.db.query<{ hours: number; reason: string }>(
      "select extract(epoch from clears_at - now()) / 3600 as hours, reason from public.player_waivers where player_id = 'fx-KC-QB1'",
    );
    expect(rows[0].reason).toBe("dropped");
    expect(Number(rows[0].hours)).toBeGreaterThanOrEqual(48);
    expect(Number(rows[0].hours)).toBeLessThanOrEqual(48 + 24);
    await expectDbError(addFA(blake, blakeTeam, "fx-KC-QB1"), /on waivers/);
    // With no waiver period, a drop is a free agent right away.
    await patch("{waivers,waiverPeriodHours}", 0);
    await seed(alexTeam, "fx-BUF-QB1");
    await dropP(alex, alexTeam, "fx-BUF-QB1");
    await addFA(blake, blakeTeam, "fx-BUF-QB1");
  });

  it("won't drop a starter whose game has started, and locks free agents after kickoff", async () => {
    await seed(alexTeam, "fx-KC-QB1", "fx-BUF-QB1");
    await q(alex, "select public.set_lineup($1, 1, $2)", [alexTeam, JSON.stringify(await lineupWith(alexTeam, "fx-KC-QB1", "QB"))]);
    await kickoffIn("KC", -600);
    await expectDbError(dropP(alex, alexTeam, "fx-KC-QB1"), /locked/);
    await expectDbError(addFA(alex, alexTeam, "fx-DAL-RB1", "fx-KC-QB1"), /locked/);
    // A benched player in a started game can still go.
    await kickoffIn("BUF", -600);
    await dropP(alex, alexTeam, "fx-BUF-QB1");
    // A free agent whose game started is claim-only until the next run.
    await expectDbError(addFA(alex, alexTeam, "fx-KC-RB1"), /game has started/);
    await claim(alex, alexTeam, "fx-KC-RB1");
    const { rows } = await t.db.query<{ reason: string }>("select reason from public.player_waivers where player_id = 'fx-KC-RB1'");
    expect(rows).toEqual([{ reason: "kickoff" }]);
    // Claims on a plain free agent are refused (just add him).
    await expectDbError(claim(alex, alexTeam, "fx-DAL-RB1"), /free agent/);
  });

  it("keeps past lineups intact when a player is dropped", async () => {
    await seed(alexTeam, "fx-KC-QB1", "fx-BUF-QB1");
    await q(alex, "select public.set_lineup($1, 1, $2)", [alexTeam, JSON.stringify(await lineupWith(alexTeam, "fx-KC-QB1", "QB"))]);
    // Week 1 is finished; week 2 is current.
    await t.db.query("update public.nfl_games set status = 'final', kickoff = now() - interval '3 days' where season = $1 and week = 1", [YEAR]);
    await dropP(alex, alexTeam, "fx-KC-QB1");
    const { rows } = await t.db.query<{ week: number }>("select week from public.lineup_entries where team_id = $1 and player_id = 'fx-KC-QB1'", [alexTeam]);
    expect(rows).toEqual([{ week: 1 }]);
  });
});

// ---------------------------------------------------------------------------
// Waivers
// ---------------------------------------------------------------------------

describe("waivers", () => {
  async function playerOnWaivers(player = "fx-KC-QB1") {
    await seed(myTeam, player);
    await dropP(commish, myTeam, player);
  }

  it("rolling priority: best priority wins and moves to the back; runs happen once", async () => {
    await playerOnWaivers();
    const a = await claim(alex, alexTeam, "fx-KC-QB1");
    const b = await claim(blake, blakeTeam, "fx-KC-QB1");
    expect(await priorities()).toEqual({ [myTeam]: 1, [alexTeam]: 2, [blakeTeam]: 3, [openTeam]: 4 });
    // Not due yet: nothing happens.
    expect(await tick(alex)).toEqual({ waivers: 0, trades: 0 });
    expect((await claimRow(a)).status).toBe("pending");

    await t.db.query("delete from public.waiver_runs");
    await clearWaiversInPast();
    expect((await tick(blake)).waivers).toBe(1);
    expect(await ownerOf("fx-KC-QB1")).toBe(alexTeam);
    expect(await claimRow(a)).toMatchObject({ status: "won" });
    expect(await claimRow(b)).toMatchObject({ status: "lost", result: expect.stringMatching(/Another team/) });
    expect(await priorities()).toEqual({ [myTeam]: 1, [alexTeam]: 4, [blakeTeam]: 2, [openTeam]: 3 });
    expect((await rosterOf(alexTeam))[0].acquired_via).toBe("waiver");
    // Cleared: off the waiver list, and a second tick does nothing.
    expect((await t.db.query("select * from public.player_waivers")).rows).toEqual([]);
    expect(await tick(alex)).toEqual({ waivers: 0, trades: 0 });
    const { rows } = await t.db.query<{ kind: string }>("select kind from public.transactions order by created_at");
    expect(rows.map((r) => r.kind)).toEqual(["drop", "claim"]);
  });

  it("a team's claims go in its own order, and impossible claims fail", async () => {
    await playerOnWaivers("fx-KC-QB1");
    await playerOnWaivers("fx-BUF-QB1");
    await seedSeq(alexTeam, SEVENTEEN.slice(0, 16));
    // Alex has room for exactly one more; wants BUF first.
    const first = await claim(alex, alexTeam, "fx-KC-QB1");
    const second = await claim(alex, alexTeam, "fx-BUF-QB1");
    await q(alex, "select public.reorder_claims($1, $2)", [alexTeam, [second, first]]);
    expect((await claimRow(second)).rank).toBe(1);
    await clearWaiversInPast();
    await t.db.query("delete from public.waiver_runs");
    await tick(alex);
    expect(await ownerOf("fx-BUF-QB1")).toBe(alexTeam);
    expect(await claimRow(first)).toMatchObject({ status: "failed", result: "The roster was full." });
  });

  it("claims with a drop swap players; the dropped player goes on waivers", async () => {
    await playerOnWaivers();
    await seedSeq(alexTeam, SEVENTEEN);
    await expectDbError(claim(alex, alexTeam, "fx-KC-QB1"), /roster is full/);
    await expectDbError(claim(alex, alexTeam, "fx-KC-QB1", "fx-DAL-QB1"), /isn't on this team/);
    const c = await claim(alex, alexTeam, "fx-KC-QB1", SEVENTEEN[3]);
    await expectDbError(claim(alex, alexTeam, "fx-KC-QB1", SEVENTEEN[3]), /already have that claim/);
    await clearWaiversInPast();
    await t.db.query("delete from public.waiver_runs");
    await tick(alex);
    expect((await claimRow(c)).status).toBe("won");
    expect(await ownerOf(SEVENTEEN[3])).toBeNull();
    const { rows } = await t.db.query<{ player_id: string }>("select player_id from public.player_waivers");
    expect(rows).toEqual([{ player_id: SEVENTEEN[3] }]);
  });

  it("a claim fails if its drop player leaves the roster first", async () => {
    await playerOnWaivers();
    await seed(alexTeam, "fx-BUF-QB1");
    const c = await claim(alex, alexTeam, "fx-KC-QB1", "fx-BUF-QB1");
    await dropP(alex, alexTeam, "fx-BUF-QB1");
    expect(await claimRow(c)).toMatchObject({ status: "failed" });
  });

  it("bidding: highest bid wins, ties go to priority, coins are spent", async () => {
    await patch("{waivers,type}", "faab");
    await playerOnWaivers("fx-KC-QB1");
    await playerOnWaivers("fx-BUF-QB1");
    await expectDbError(claim(alex, alexTeam, "fx-KC-QB1", null, 101), /between 0 and your 100/);
    await expectDbError(claim(alex, alexTeam, "fx-KC-QB1", null, -1), /between 0/);
    // KC: tie at 30, alex has better priority. BUF: blake outbids.
    const a1 = await claim(alex, alexTeam, "fx-KC-QB1", null, 30);
    const b1 = await claim(blake, blakeTeam, "fx-KC-QB1", null, 30);
    const a2 = await claim(alex, alexTeam, "fx-BUF-QB1", null, 10);
    const b2 = await claim(blake, blakeTeam, "fx-BUF-QB1", null, 11);
    await clearWaiversInPast();
    await t.db.query("delete from public.waiver_runs");
    expect((await tick(alex)).waivers).toBe(2);
    expect(await ownerOf("fx-KC-QB1")).toBe(alexTeam);
    expect(await ownerOf("fx-BUF-QB1")).toBe(blakeTeam);
    expect([(await claimRow(a1)).status, (await claimRow(b1)).status, (await claimRow(a2)).status, (await claimRow(b2)).status]).toEqual([
      "won",
      "lost",
      "lost",
      "won",
    ]);
    expect(await coins(alexTeam)).toBe(70);
    expect(await coins(blakeTeam)).toBe(89);
    // Bidding doesn't rotate priority.
    expect((await priorities())[alexTeam]).toBe(2);
    const { rows } = await t.db.query<{ coins: number }>("select coins from public.transactions where kind = 'claim' order by coins");
    expect(rows.map((r) => r.coins)).toEqual([11, 30]);
  });

  it("bidding: zero bids follow the league rule; rolling leagues refuse bids", async () => {
    await playerOnWaivers();
    await expectDbError(claim(alex, alexTeam, "fx-KC-QB1", null, 5), /priority, not bids/);
    await patch("{waivers,type}", "faab");
    await patch("{waivers,allowZeroBids}", false);
    await expectDbError(claim(alex, alexTeam, "fx-KC-QB1", null, 0), /at least 1/);
    await claim(alex, alexTeam, "fx-KC-QB1", null, 1);
  });

  it("claims are private, and only your own team can make or cancel them", async () => {
    await playerOnWaivers();
    const c = await claim(alex, alexTeam, "fx-KC-QB1");
    await expectDbError(claim(alex, blakeTeam, "fx-KC-QB1"), /your own roster/);
    await expectDbError(claim(outsider, alexTeam, "fx-KC-QB1"), /your own roster/);
    expect(await q(blake, "select * from public.waiver_claims")).toEqual([]);
    expect(await q(commish, "select * from public.waiver_claims")).toEqual([]);
    expect((await q(alex, "select * from public.waiver_claims")).length).toBe(1);
    // The waiver list itself is visible to the league only.
    expect((await q(blake, "select * from public.player_waivers")).length).toBe(1);
    expect(await q(outsider, "select * from public.player_waivers")).toEqual([]);
    await expectDbError(q(blake, "select public.cancel_claim($1)", [c]), /not found/);
    await expectDbError(q(blake, "select public.reorder_claims($1, $2)", [alexTeam, [c]]), /your own claims/);
    await q(alex, "select public.cancel_claim($1)", [c]);
    expect((await claimRow(c)).status).toBe("cancelled");
    // Nobody writes to the tables directly.
    await q(alex, "update public.teams set waiver_coins_remaining = 999 where id = $1", [alexTeam]).catch(() => null);
    expect(await coins(alexTeam)).toBe(100);
    await expectDbError(q(alex, "insert into public.waiver_claims (season_id, team_id, player_id) values ($1, $2, 'fx-KC-QB1')", [seasonId, alexTeam]), /permission denied/);
    await expectDbError(q(alex, "insert into public.player_waivers (season_id, player_id, clears_at) values ($1, 'fx-BUF-QB1', now())", [seasonId]), /permission denied/);
  });

  it("commissioner tools: run waivers now and set the order", async () => {
    await playerOnWaivers();
    const c = await claim(alex, alexTeam, "fx-KC-QB1");
    await expectDbError(q(alex, "select public.commissioner_run_waivers($1)", [seasonId]), /Only commissioners/);
    // The player's waiver period hasn't ended, so "run now" leaves him.
    expect((await q<{ n: number }>(commish, "select public.commissioner_run_waivers($1) as n", [seasonId]))[0].n).toBe(0);
    expect((await claimRow(c)).status).toBe("pending");
    // Kickoff-locked players clear at the next run, which "run now" processes.
    await t.db.query("update public.player_waivers set clears_at = now() + interval '1 minute'");
    expect((await q<{ n: number }>(commish, "select public.commissioner_run_waivers($1) as n", [seasonId]))[0].n).toBe(1);
    expect(await ownerOf("fx-KC-QB1")).toBe(alexTeam);

    const order = [openTeam, blakeTeam, alexTeam, myTeam];
    await expectDbError(q(alex, "select public.commissioner_set_waiver_order($1, $2)", [seasonId, order]), /Only commissioners/);
    await expectDbError(q(commish, "select public.commissioner_set_waiver_order($1, $2)", [seasonId, order.slice(1)]), /every team/);
    await expectDbError(q(commish, "select public.commissioner_set_waiver_order($1, $2)", [seasonId, [...order.slice(1), alexTeam]]), /every team/);
    await q(commish, "select public.commissioner_set_waiver_order($1, $2)", [seasonId, order]);
    expect(await priorities()).toEqual({ [openTeam]: 1, [blakeTeam]: 2, [alexTeam]: 3, [myTeam]: 4 });
  });

  it("schedules runs on the league's days and hour", async () => {
    const settings = { waivers: { runDays: [3], runHour: 3 } }; // Wednesdays at 3am
    const next = await one<string>(alex, "select public.next_waiver_run($1::jsonb, 'America/New_York', '2026-12-09T12:00:00Z') as v", [JSON.stringify(settings)]);
    const prev = await one<string>(alex, "select public.prev_waiver_run($1::jsonb, 'America/New_York', '2026-12-09T12:00:00Z') as v", [JSON.stringify(settings)]);
    // 2026-12-09 is a Wednesday; 3am Eastern = 08:00 UTC.
    expect(new Date(next).toISOString()).toBe("2026-12-16T08:00:00.000Z");
    expect(new Date(prev).toISOString()).toBe("2026-12-09T08:00:00.000Z");
  });
});

// ---------------------------------------------------------------------------
// Trades
// ---------------------------------------------------------------------------

describe("trades", () => {
  beforeEach(async () => {
    await seed(alexTeam, "fx-KC-QB1", "fx-KC-RB1");
    await seed(blakeTeam, "fx-BUF-QB1", "fx-BUF-RB1");
    await seed(myTeam, "fx-DAL-QB1");
  });

  it("only the service proposes (after the word filter), from a team the actor manages", async () => {
    await expectDbError(
      q(alex, "select public.propose_trade($1, $2, $3, $4, $5)", [alex, alexTeam, blakeTeam, ["fx-KC-QB1"], ["fx-BUF-QB1"]]),
      /permission denied/,
    );
    await expectDbError(propose(alex, blakeTeam, alexTeam, ["fx-BUF-QB1"], []), /your own team/);
    await expectDbError(propose(alex, alexTeam, alexTeam, ["fx-KC-QB1"], []), /another team/);
    await expectDbError(propose(alex, alexTeam, blakeTeam, [], []), /at least one/);
    await expectDbError(propose(alex, alexTeam, blakeTeam, ["fx-BUF-QB1"], []), /one of the two teams/);
    await expectDbError(propose(alex, alexTeam, blakeTeam, ["fx-KC-QB1"], ["fx-DAL-QB1"]), /one of the two teams/);
    await expectDbError(propose(alex, alexTeam, blakeTeam, ["fx-KC-QB1"], [], "x".repeat(281)), /280/);
    await t.db.query("update public.league_seasons set phase = 'drafting' where id = $1", [seasonId]);
    await expectDbError(propose(alex, alexTeam, blakeTeam, ["fx-KC-QB1"], []), /after the draft/);
  });

  it("offers are private to the two teams until accepted; then the league can see and vote", async () => {
    await patch("{trades,vetoVotesRequired}", 1);
    const id = await propose(alex, alexTeam, blakeTeam, ["fx-KC-QB1"], ["fx-BUF-QB1"], "  good luck  ");
    expect((await t.db.query<{ note: string }>("select note from public.trades where id = $1", [id])).rows[0].note).toBe("good luck");
    expect((await q(blake, "select * from public.trades")).length).toBe(1);
    expect(await q(commish, "select * from public.trades")).toEqual([]);
    expect(await q(commish, "select * from public.trade_items")).toEqual([]);
    expect(await q(outsider, "select * from public.trades")).toEqual([]);
    await expectDbError(respond(alex, id, true), /not found/); // the proposer can't accept their own offer
    await expectDbError(respond(commish, id, true), /not found/);
    await expectDbError(q(commish, "select public.vote_trade($1)", [id]), /Voting is closed/);

    expect(await respond(blake, id, true)).toBe("in_review");
    await expectDbError(respond(blake, id, true), /already been answered/);
    expect((await q(commish, "select * from public.trades")).length).toBe(1);
    expect((await q(commish, "select * from public.trade_items")).length).toBe(2);
    expect(await q(outsider, "select * from public.trades")).toEqual([]);
    await expectDbError(q(alex, "select public.vote_trade($1)", [id]), /your own trade/);
    await expectDbError(q(blake, "select public.vote_trade($1)", [id]), /your own trade/);
    await expectDbError(q(outsider, "select public.vote_trade($1)", [id]), /Only managers/);
    expect((await q<{ n: number }>(commish, "select public.vote_trade($1) as n", [id]))[0].n).toBe(1);
    expect(await tradeRow(id)).toMatchObject({ status: "vetoed", result: "Vetoed by league vote." });
    expect(await ownerOf("fx-KC-QB1")).toBe(alexTeam);
  });

  it("trades complete when review ends, swapping players and logging it", async () => {
    const id = await propose(alex, alexTeam, blakeTeam, ["fx-KC-QB1", "fx-KC-RB1"], ["fx-BUF-QB1"]);
    await respond(blake, id, true);
    // Review still running: nothing yet.
    expect((await tick(alex)).trades).toBe(0);
    await t.db.query("update public.trades set review_ends_at = now() - interval '1 minute' where id = $1", [id]);
    expect((await tick(commish)).trades).toBe(1);
    expect(await tradeRow(id)).toMatchObject({ status: "completed" });
    expect((await rosterOf(alexTeam)).map((r) => [r.player_id, r.acquired_via])).toEqual([["fx-BUF-QB1", "trade"]]);
    expect((await rosterOf(blakeTeam)).map((r) => r.player_id)).toEqual(["fx-BUF-RB1", "fx-KC-QB1", "fx-KC-RB1"]);
    const { rows } = await t.db.query<{ kind: string; n: number }>(
      "select x.kind, count(i.*)::int as n from public.transactions x join public.transaction_items i on i.transaction_id = x.id group by x.kind",
    );
    expect(rows).toEqual([{ kind: "trade", n: 3 }]);
    expect((await tick(commish)).trades).toBe(0);
  });

  it("instant trades with no review; reject, cancel and counter", async () => {
    await patch("{trades,reviewHours}", 0);
    const rejected = await propose(alex, alexTeam, blakeTeam, ["fx-KC-QB1"], []);
    expect(await respond(blake, rejected, false)).toBe("rejected");

    const cancelled = await propose(alex, alexTeam, blakeTeam, ["fx-KC-QB1"], []);
    await expectDbError(q(blake, "select public.cancel_trade($1)", [cancelled]), /not found/);
    await q(alex, "select public.cancel_trade($1)", [cancelled]);
    await expectDbError(respond(blake, cancelled, true), /already been answered/);

    const original = await propose(alex, alexTeam, blakeTeam, ["fx-KC-QB1"], ["fx-BUF-QB1"]);
    await expectDbError(propose(alex, alexTeam, blakeTeam, ["fx-KC-RB1"], [], null, original), /can't be countered/);
    const counter = await propose(blake, blakeTeam, alexTeam, ["fx-BUF-QB1"], ["fx-KC-QB1", "fx-KC-RB1"], null, original);
    expect((await tradeRow(original)).status).toBe("countered");
    await expectDbError(respond(blake, original, true), /not found|already been answered/);
    expect(await respond(alex, counter, true)).toBe("completed");
    expect(await ownerOf("fx-KC-RB1")).toBe(blakeTeam);
    expect(await ownerOf("fx-BUF-QB1")).toBe(alexTeam);
  });

  it("commissioner review: approve or veto, but not their own trade", async () => {
    await patch("{trades,vetoMode}", "commissioner");
    const id = await propose(alex, alexTeam, blakeTeam, ["fx-KC-QB1"], ["fx-BUF-QB1"]);
    await respond(blake, id, true);
    await expectDbError(q(commish, "select public.vote_trade($1)", [id]), /doesn't vote/);
    await expectDbError(q(alex, "select public.commissioner_review_trade($1, true)", [id]), /Only commissioners/);
    expect(await one<string>(commish, "select public.commissioner_review_trade($1, true) as v", [id])).toBe("completed");
    expect(await ownerOf("fx-KC-QB1")).toBe(blakeTeam);

    const vetoed = await propose(alex, alexTeam, blakeTeam, ["fx-BUF-QB1"], ["fx-KC-QB1"]);
    await respond(blake, vetoed, true);
    expect(await one<string>(commish, "select public.commissioner_review_trade($1, false) as v", [vetoed])).toBe("vetoed");
    expect(await ownerOf("fx-BUF-QB1")).toBe(alexTeam);

    const mine = await propose(commish, myTeam, alexTeam, ["fx-DAL-QB1"], ["fx-BUF-QB1"]);
    await respond(alex, mine, true);
    await expectDbError(q(commish, "select public.commissioner_review_trade($1, true)", [mine]), /Another commissioner/);
  });

  it("waits for a locked starter's game to finish, then completes", async () => {
    await patch("{trades,reviewHours}", 0);
    await q(alex, "select public.set_lineup($1, 1, $2)", [alexTeam, JSON.stringify(await lineupWith(alexTeam, "fx-KC-QB1", "QB"))]);
    await kickoffIn("KC", -600);
    const id = await propose(alex, alexTeam, blakeTeam, ["fx-KC-QB1"], ["fx-BUF-QB1"]);
    expect(await respond(blake, id, true)).toBe("deferred");
    expect((await tradeRow(id)).status).toBe("in_review");
    expect((await tick(alex)).trades).toBe(0);
    // Week 1 ends: the trade goes through on the next tick.
    await t.db.query("update public.nfl_games set status = 'final' where season = $1 and week = 1", [YEAR]);
    expect((await tick(alex)).trades).toBe(1);
    expect(await ownerOf("fx-KC-QB1")).toBe(blakeTeam);
    // Week 1's saved lineup still shows him on alex's team.
    const { rows } = await t.db.query("select * from public.lineup_entries where team_id = $1 and player_id = 'fx-KC-QB1' and week = 1", [alexTeam]);
    expect(rows.length).toBe(1);
  });

  it("fails cleanly when a player has left, or a roster would overflow", async () => {
    await patch("{trades,reviewHours}", 0);
    const gone = await propose(alex, alexTeam, blakeTeam, ["fx-KC-QB1"], []);
    await dropP(alex, alexTeam, "fx-KC-QB1");
    expect(await respond(blake, gone, true)).toMatch(/no longer on that team/);
    expect((await tradeRow(gone)).status).toBe("failed");

    await seedSeq(blakeTeam, SEVENTEEN.slice(0, 15)); // blake at 17
    const overflow = await propose(alex, alexTeam, blakeTeam, ["fx-KC-RB1"], []);
    expect(await respond(blake, overflow, true)).toMatch(/too many players/);
    expect(await ownerOf("fx-KC-RB1")).toBe(alexTeam);
  });

  it("closes at the trade deadline", async () => {
    const id = await propose(alex, alexTeam, blakeTeam, ["fx-KC-QB1"], []);
    await patch("{trades,deadlineWeek}", 0);
    await expectDbError(propose(alex, alexTeam, blakeTeam, ["fx-KC-RB1"], []), /deadline/);
    await expectDbError(respond(blake, id, true), /deadline/);
    expect(await one<boolean>(alex, "select public.trade_deadline_passed('{\"trades\":{\"deadlineWeek\":13}}', 13) as v")).toBe(false);
    expect(await one<boolean>(alex, "select public.trade_deadline_passed('{\"trades\":{\"deadlineWeek\":13}}', 14) as v")).toBe(true);
    expect(await one<boolean>(alex, "select public.trade_deadline_passed('{\"trades\":{\"deadlineWeek\":null}}', 18) as v")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Ticks and access
// ---------------------------------------------------------------------------

describe("league tick", () => {
  it("members and the service can tick; outsiders and visitors can't", async () => {
    await expectDbError(tick(outsider), /not found/);
    await expectDbError(t.asAnon((tx) => tx.query("select public.league_tick($1)", [seasonId])), /permission denied/);
    await expectDbError(q(alex, "select public.tick_all_leagues()"), /permission denied/);
    await expectDbError(q(alex, "select public.run_due_waivers($1)", [seasonId]), /permission denied/);
    await expectDbError(q(alex, "select public.process_waivers($1, now())", [seasonId]), /permission denied/);
    await expectDbError(q(alex, "select public.execute_trade($1)", [seasonId]), /permission denied/);
    const n = await t.asService(async (tx) => (await tx.query<{ n: number }>("select public.tick_all_leagues() as n")).rows[0].n);
    expect(n).toBe(1);
    // A predraft league isn't ticked.
    await t.db.query("update public.league_seasons set phase = 'predraft' where id = $1", [seasonId]);
    expect(await t.asService(async (tx) => (await tx.query<{ n: number }>("select public.tick_all_leagues() as n")).rows[0].n)).toBe(0);
    expect(await tick(alex)).toEqual({ waivers: 0, trades: 0 });
  });
});

describe("league player pool", () => {
  const pool = (user: string, status: string, extra: { q?: string; position?: string } = {}) =>
    q<{ id: string; owner_team_id: string | null; waiver_clears_at: string | null; total_count: string }>(
      user,
      "select * from public.league_player_pool($1, $2, $3, $4, 'rank', 300, 0)",
      [seasonId, extra.q ?? null, extra.position ?? null, status],
    );

  it("splits players into free agents, waivers and rostered, for members only", async () => {
    await seed(alexTeam, "fx-KC-QB1", "fx-BUF-QB1");
    await dropP(alex, alexTeam, "fx-BUF-QB1");
    const qbs = { position: "QB" };
    const rostered = await pool(blake, "rostered", qbs);
    expect(rostered.map((r) => [r.id, r.owner_team_id])).toEqual([["fx-KC-QB1", alexTeam]]);
    const waivers = await pool(blake, "waivers", qbs);
    expect(waivers.map((r) => r.id)).toEqual(["fx-BUF-QB1"]);
    expect(waivers[0].waiver_clears_at).not.toBeNull();
    const fa = (await pool(blake, "free_agents", qbs)).map((r) => r.id);
    expect(fa).not.toContain("fx-KC-QB1");
    expect(fa).not.toContain("fx-BUF-QB1");
    const available = (await pool(blake, "available", qbs)).map((r) => r.id);
    expect(available).toContain("fx-BUF-QB1");
    expect(available).not.toContain("fx-KC-QB1");
    expect((await pool(blake, "all", qbs)).length).toBe(available.length + 1);
    expect(Number((await pool(blake, "available", qbs))[0].total_count)).toBe(available.length);
    expect(await pool(outsider, "all", qbs)).toEqual([]);
    await expectDbError(t.asAnon((tx) => tx.query("select * from public.league_player_pool($1)", [seasonId])), /permission denied/);
  });
});

// ---------------------------------------------------------------------------
// Position limits
// ---------------------------------------------------------------------------

describe("position limits", () => {
  const limitQBs = (n: number | null) => patch("{roster,positionLimits}", { QB: n, RB: null, WR: null, TE: null, K: null, DST: null });

  it("block adds past the limit, but allow a same-position swap", async () => {
    await limitQBs(2);
    await seedSeq(alexTeam, ["fx-KC-QB1", "fx-BUF-QB1"]);
    await expectDbError(addFA(alex, alexTeam, "fx-DAL-QB1"), /at most 2 QBs/);
    await expectDbError(q(commish, "select public.commissioner_add_player($1, $2)", [alexTeam, "fx-DAL-QB1"]), /at most 2 QBs/);
    await addFA(alex, alexTeam, "fx-DAL-QB1", "fx-KC-QB1");
    expect(await ownerOf("fx-DAL-QB1")).toBe(alexTeam);
    // Other positions aren't affected.
    await addFA(alex, alexTeam, "fx-DAL-RB1");
    await limitQBs(null);
    await addFA(alex, alexTeam, "fx-MIA-QB1");
  });

  it("fail a waiver claim that would break the limit, without stopping the run", async () => {
    await limitQBs(1);
    await seed(alexTeam, "fx-BUF-QB1");
    await seed(blakeTeam, "fx-DAL-QB1");
    await dropP(blake, blakeTeam, "fx-DAL-QB1");
    const tooMany = await claim(alex, alexTeam, "fx-DAL-QB1");
    const swap = await claim(alex, alexTeam, "fx-DAL-QB1", "fx-BUF-QB1");
    await clearWaiversInPast();
    await t.db.query("delete from public.waiver_runs");
    await tick(alex);
    expect(await claimRow(tooMany)).toMatchObject({ status: "failed", result: expect.stringMatching(/at most 1 QB\./) });
    expect((await claimRow(swap)).status).toBe("won");
    expect(await ownerOf("fx-DAL-QB1")).toBe(alexTeam);
  });

  it("fail a trade that would break the limit; a QB-for-QB swap at the limit works", async () => {
    await patch("{trades,reviewHours}", 0);
    await limitQBs(1);
    await seed(alexTeam, "fx-KC-QB1");
    await seed(blakeTeam, "fx-BUF-QB1");
    const lopsided = await propose(alex, alexTeam, blakeTeam, ["fx-KC-QB1"], []);
    expect(await respond(blake, lopsided, true)).toMatch(/at most 1 QB/);
    expect((await tradeRow(lopsided)).status).toBe("failed");
    const swap = await propose(alex, alexTeam, blakeTeam, ["fx-KC-QB1"], ["fx-BUF-QB1"]);
    await respond(blake, swap, true);
    expect(await ownerOf("fx-KC-QB1")).toBe(blakeTeam);
    expect(await ownerOf("fx-BUF-QB1")).toBe(alexTeam);
  });
});

describe("instance buzz", () => {
  it("reports % rostered, % started and recent adds as counts only", async () => {
    // The league seasons in these tests use YEAR; buzz counts this league only.
    await seed(myTeam, "fx-KC-QB1", "fx-KC-RB1");
    await addFA(alex, alexTeam, "fx-BUF-QB1");

    const rows = await q<{ player_id: string; leagues: number; rostered: string; started: string; adds: number; drops: number }>(
      outsider,
      "select * from public.player_buzz($1, $2::text[]) order by player_id",
      [YEAR, ["fx-BUF-QB1", "fx-KC-QB1", "fx-DAL-QB1"]],
    );
    const by = Object.fromEntries(rows.map((r) => [r.player_id, r]));
    expect(by["fx-KC-QB1"]).toMatchObject({ leagues: 1, adds: 0 });
    expect(Number(by["fx-KC-QB1"].rostered)).toBe(100);
    expect(Number(by["fx-DAL-QB1"].rostered)).toBe(0);
    expect(by["fx-BUF-QB1"].adds).toBe(1);
    // Columns are aggregates: no team or league ids come back.
    expect(Object.keys(rows[0]).sort()).toEqual(["adds", "drops", "leagues", "player_id", "rostered", "started"]);

    const trending = await q<{ player_id: string; adds: number }>(outsider, "select * from public.trending_players($1, 5)", [YEAR]);
    expect(trending[0]).toMatchObject({ player_id: "fx-BUF-QB1", adds: 1 });

    await expectDbError(t.asAnon((tx) => tx.query("select * from public.player_buzz($1, $2::text[])", [YEAR, ["fx-KC-QB1"]])), /permission denied/);
    await expectDbError(t.asUser(outsider, (tx) => tx.query("select * from public.buzz_seasons($1)", [YEAR])), /permission denied/);
  });

  it("counts a starter in the current week's lineup", async () => {
    await seed(myTeam, "fx-KC-QB1");
    await t.db.query("insert into public.lineup_entries (team_id, season_id, week, player_id, slot) values ($1, $2, 1, 'fx-KC-QB1', 'QB')", [myTeam, seasonId]);
    const rows = await q<{ started: string }>(outsider, "select started from public.player_buzz($1, $2::text[])", [YEAR, ["fx-KC-QB1"]]);
    expect(Number(rows[0].started)).toBe(100);
  });
});
