import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { defaultSettings } from "@/domain/settings";
import { fixturePlayers } from "@/providers/fixture";
import { createTestDb, expectDbError, type TestDb } from "./harness";
import { createInvite, createLeague, createOnboardedUser, join, teamsOf } from "./helpers";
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

// A small roster keeps drafts short: QB, RB, WR, TE, 1 bench, 1 IR = 5 rounds.
function smallSettings() {
  const s = defaultSettings({ teamCount: 4 });
  s.roster.slots = { QB: 1, RB: 1, WR: 1, TE: 1, FLEX: 0, SUPERFLEX: 0, RB_WR: 0, WR_TE: 0, K: 0, DST: 0, BENCH: 1, IR: 1 };
  s.draft.pickSeconds = 60;
  // Bots pick instantly in most tests; pacing has its own test.
  (s.draft as Record<string, unknown>).botSeconds = 0;
  return s;
}

beforeEach(async () => {
  t = await createTestDb();
  commish = await createOnboardedUser(t, "Commish");
  alex = await createOnboardedUser(t, "Alex");
  blake = await createOnboardedUser(t, "Blake");
  outsider = await createOnboardedUser(t, "Outsider");
  let leagueId: string;
  ({ leagueId, seasonId } = await createLeague(t, commish, { teamCount: 4, settings: smallSettings() }));
  await join(t, alex, await createInvite(t, commish, leagueId));
  await join(t, blake, await createInvite(t, commish, leagueId));
  [myTeam, alexTeam, blakeTeam, openTeam] = (await teamsOf(t, seasonId)).map((x) => x.id);
  await pgliteNflStore(t).upsertPlayers(fixturePlayers());
});
afterEach(async () => {
  await t.close();
});

function q<T = Record<string, unknown>>(user: string, sql: string, params: unknown[] = []) {
  return t.asUser(user, async (tx) => (await tx.query<T>(sql, params)).rows);
}
const call = (user: string, fn: string, ...args: unknown[]) =>
  q(user, `select public.${fn}(${args.map((_, i) => `$${i + 1}`).join(", ")})`, args);
const draft = async () =>
  (
    await t.db.query<{ status: string; current_pick: number; auto_teams: string[]; paused_seconds: number | null; pick_deadline: string | null; team_order: string[] }>(
      "select status, current_pick, auto_teams, paused_seconds, pick_deadline, team_order from public.drafts where season_id = $1",
      [seasonId],
    )
  ).rows[0];
const picks = async () =>
  (
    await t.db.query<{ overall: number; round: number; team_id: string; player_id: string; auto: boolean }>(
      "select p.overall, p.round, p.team_id, p.player_id, p.auto from public.draft_picks p join public.drafts d on d.id = p.draft_id where d.season_id = $1 order by overall",
      [seasonId],
    )
  ).rows;
const phase = async () => (await t.db.query<{ phase: string }>("select phase from public.league_seasons where id = $1", [seasonId])).rows[0].phase;
const pick = (user: string, overall: number, player: string) => call(user, "make_pick", seasonId, overall, player);
const order = () => [myTeam, alexTeam, blakeTeam, openTeam];
async function start(teams = order()) {
  await call(commish, "set_draft_order", seasonId, teams);
  await call(commish, "start_draft", seasonId);
}
const expire = () => t.db.query("update public.drafts set pick_deadline = now() - interval '1 second' where season_id = $1", [seasonId]);

describe("draft lobby", () => {
  it("only commissioners set the order and start; the order must list every team once", async () => {
    await expectDbError(call(alex, "set_draft_order", seasonId, order()), /Only commissioners/);
    await expectDbError(call(alex, "start_draft", seasonId), /Only commissioners/);
    await expectDbError(call(alex, "schedule_draft", seasonId, new Date(Date.now() + 3_600_000).toISOString()), /Only commissioners/);
    await expectDbError(call(commish, "set_draft_order", seasonId, order().slice(1)), /every team/);
    await expectDbError(call(commish, "set_draft_order", seasonId, [myTeam, myTeam, alexTeam, blakeTeam]), /every team/);
    await expectDbError(call(commish, "schedule_draft", seasonId, "2001-01-01T00:00:00Z"), /future/);
    await call(commish, "schedule_draft", seasonId, new Date(Date.now() + 3_600_000).toISOString());
    // Shuffle works and keeps every team.
    await call(commish, "set_draft_order", seasonId, null);
    expect([...(await draft()).team_order].sort()).toEqual([...order()].sort());

    await start([blakeTeam, alexTeam, myTeam, openTeam]);
    expect(await phase()).toBe("drafting");
    expect(await draft()).toMatchObject({ status: "live", current_pick: 1, team_order: [blakeTeam, alexTeam, myTeam, openTeam] });
    await expectDbError(call(commish, "start_draft", seasonId), /already happened/);
    await expectDbError(call(commish, "set_draft_order", seasonId, order()), /locked/);
    // Members and the service can read the draft; outsiders can't.
    expect((await q(alex, "select * from public.drafts")).length).toBe(1);
    expect(await q(outsider, "select * from public.drafts")).toEqual([]);
  });

  it("a scheduled draft starts itself when its time comes", async () => {
    await call(commish, "schedule_draft", seasonId, new Date(Date.now() + 60_000).toISOString());
    await call(alex, "draft_tick", seasonId);
    expect((await draft()).status).toBe("scheduled");
    await t.db.query("update public.drafts set starts_at = now() - interval '1 second' where season_id = $1", [seasonId]);
    const n = await t.asService(async (tx) => (await tx.query<{ n: number }>("select public.draft_tick_all() as n")).rows[0].n);
    expect(n).toBe(1);
    expect((await draft()).status).toBe("live");
    expect(await phase()).toBe("drafting");
  });
});

describe("making picks", () => {
  it("enforces the turn, the pick number and availability", async () => {
    await start();
    await expectDbError(pick(alex, 1, "fx-KC-QB1"), /not your pick/);
    await expectDbError(pick(outsider, 1, "fx-KC-QB1"), /not found/);
    await expectDbError(pick(commish, 2, "fx-KC-QB1"), /just made/);
    await expectDbError(pick(commish, 1, "nobody"), /not found/);
    await pick(commish, 1, "fx-KC-QB1");
    await expectDbError(pick(alex, 2, "fx-KC-QB1"), /already taken/);
    await pick(alex, 2, "fx-BUF-QB1");
    // A stale tap for a pick that's already happened.
    await expectDbError(pick(alex, 2, "fx-KC-RB1"), /just made/);
    // Commissioners can pick for anyone.
    await pick(commish, 3, "fx-KC-RB1");
    const rows = await picks();
    expect(rows.slice(0, 3).map((p) => [p.overall, p.team_id, p.player_id, p.auto])).toEqual([
      [1, myTeam, "fx-KC-QB1", false],
      [2, alexTeam, "fx-BUF-QB1", false],
      [3, blakeTeam, "fx-KC-RB1", false],
    ]);
    const { rows: roster } = await t.db.query("select acquired_via from public.roster_entries where team_id = $1", [alexTeam]);
    expect(roster).toEqual([{ acquired_via: "draft" }]);
    // Nobody writes picks directly.
    await expectDbError(q(alex, "insert into public.draft_picks (draft_id, overall, round, team_id, player_id) select id, 99, 1, $2, 'fx-DAL-QB1' from public.drafts where season_id = $1", [seasonId, alexTeam]), /permission denied/);
  });

  it("teams with no manager pick instantly, around the snake turn", async () => {
    await start();
    await pick(commish, 1, "fx-KC-QB1");
    await pick(alex, 2, "fx-BUF-QB1");
    await pick(blake, 3, "fx-DAL-QB1");
    // Open team picks 4, and (snake) 5 right away; blake is up at 6.
    const rows = await picks();
    expect(rows.map((p) => [p.overall, p.team_id, p.auto])).toEqual([
      [1, myTeam, false],
      [2, alexTeam, false],
      [3, blakeTeam, false],
      [4, openTeam, true],
      [5, openTeam, true],
    ]);
    expect(rows[4].round).toBe(2);
    expect((await draft()).current_pick).toBe(6);
  });

  it("autopicks when the clock runs out, then the team stays on autopilot until its manager is back", async () => {
    await start();
    await expire();
    await call(alex, "draft_tick", seasonId);
    const d = await draft();
    expect(d.auto_teams).toEqual([myTeam]);
    // Commish autopicked at 1; alex is on the clock now with a fresh timer.
    expect(d.current_pick).toBe(2);
    expect(Date.parse(d.pick_deadline!)).toBeGreaterThan(Date.now() + 30_000);
    // Autopick fills a starting need with the best-ranked player.
    expect((await picks())[0]).toMatchObject({ team_id: myTeam, auto: true });

    await pick(alex, 2, "fx-BUF-QB1");
    await pick(blake, 3, "fx-DAL-QB1");
    // 4, 5 open team; 6 blake.
    await pick(blake, 6, "fx-DAL-RB1");
    // 7 alex, then 8 and 9 are commish's: on autopilot, instant.
    await pick(alex, 7, "fx-BUF-RB1");
    expect((await draft()).current_pick).toBe(10);
    expect((await picks()).filter((p) => p.team_id === myTeam).every((p) => p.auto)).toBe(true);

    // Others can't switch commish's autopilot off; he can.
    await expectDbError(call(alex, "set_draft_autopilot", myTeam, false), /your own team/);
    await call(commish, "set_draft_autopilot", myTeam, false);
    expect((await draft()).auto_teams).toEqual([]);
    // Turning it on for your own team picks right away when it's your turn.
    await call(alex, "set_draft_autopilot", alexTeam, true);
    expect((await draft()).current_pick).toBe(11);
  });

  it("autopick takes the team's queue first; queues are private", async () => {
    await start([alexTeam, myTeam, blakeTeam, openTeam]);
    await expectDbError(call(blake, "set_draft_queue", alexTeam, ["fx-SEA-TE1"]), /your own queue/);
    await call(alex, "set_draft_queue", alexTeam, ["fx-SEA-TE1", "fx-SEA-WR1", "fx-SEA-TE1", "nobody"]);
    expect((await q<{ player_id: string }>(alex, "select player_id from public.draft_queues order by rank")).map((r) => r.player_id)).toEqual(["fx-SEA-TE1", "fx-SEA-WR1"]);
    expect(await q(blake, "select * from public.draft_queues")).toEqual([]);
    await expire();
    await call(alex, "draft_tick", seasonId);
    expect((await picks())[0]).toMatchObject({ team_id: alexTeam, player_id: "fx-SEA-TE1", auto: true });
    // A drafted player leaves every queue.
    await call(commish, "set_draft_queue", myTeam, ["fx-SEA-WR1"]);
    await pick(commish, 2, "fx-SEA-WR1");
    expect((await t.db.query("select * from public.draft_queues where player_id = 'fx-SEA-WR1'")).rows).toEqual([]);
  });
});

describe("commissioner controls", () => {
  it("pause and resume keep the clock; undo takes back the last pick and pauses", async () => {
    await start();
    await t.db.query("update public.drafts set pick_deadline = now() + interval '20 seconds' where season_id = $1", [seasonId]);
    await expectDbError(call(alex, "pause_draft", seasonId), /Only commissioners/);
    await call(commish, "pause_draft", seasonId);
    const paused = await draft();
    expect(paused.status).toBe("paused");
    expect(paused.paused_seconds).toBeGreaterThanOrEqual(19);
    expect(paused.paused_seconds).toBeLessThanOrEqual(21);
    await expectDbError(pick(commish, 1, "fx-KC-QB1"), /isn't live/);
    // Paused drafts don't autopick.
    await call(alex, "draft_tick", seasonId);
    expect(await picks()).toEqual([]);
    await call(commish, "resume_draft", seasonId);
    const resumed = await draft();
    expect(resumed.status).toBe("live");
    expect(Date.parse(resumed.pick_deadline!) - Date.now()).toBeLessThan(22_000);

    await pick(commish, 1, "fx-KC-QB1");
    await pick(alex, 2, "fx-BUF-QB1");
    await expectDbError(call(alex, "undo_pick", seasonId), /Only commissioners/);
    await call(commish, "undo_pick", seasonId);
    expect(await draft()).toMatchObject({ status: "paused", current_pick: 2 });
    expect((await t.db.query("select * from public.roster_entries where player_id = 'fx-BUF-QB1'")).rows).toEqual([]);
    await call(commish, "resume_draft", seasonId);
    await pick(alex, 2, "fx-KC-WR1");
    expect((await picks()).map((p) => p.player_id).slice(0, 2)).toEqual(["fx-KC-QB1", "fx-KC-WR1"]);
  });

  it("offline drafts: only the commissioner enters picks, with autopick on request", async () => {
    await t.db.query("update public.league_seasons set settings = jsonb_set(settings, '{draft,mode}', '\"offline\"') where id = $1", [seasonId]);
    await start();
    expect((await draft()).pick_deadline).toBeNull();
    await expectDbError(pick(commish, 1, "fx-KC-QB1").then(() => pick(alex, 2, "fx-BUF-QB1")), /commissioner enters/);
    await expectDbError(call(alex, "commissioner_autopick", seasonId, 2), /Only commissioners/);
    await call(commish, "commissioner_autopick", seasonId, 2);
    // Offline: the open team waits for the commissioner too.
    expect((await draft()).current_pick).toBe(3);
  });

  it("a full draft fills every roster's needs, completes and starts the season if scheduled", async () => {
    // Pretend a schedule exists, so completion moves straight to the regular season.
    await t.db.query(
      "insert into public.matchups (season_id, week, kind, home_team_id, away_team_id) values ($1, 15, 'regular', $2, $3), ($1, 15, 'regular', $4, $5)",
      [seasonId, myTeam, alexTeam, blakeTeam, openTeam],
    );
    await start();
    for (const team of [myTeam, alexTeam, blakeTeam]) await call(commish, "set_draft_autopilot", team, true);
    expect(await draft()).toMatchObject({ status: "complete", pick_deadline: null });
    const rows = await picks();
    expect(rows.length).toBe(20); // 5 rounds x 4 teams
    expect(new Set(rows.map((p) => p.player_id)).size).toBe(20);
    const { rows: positions } = await t.db.query<{ team_id: string; positions: string[] }>(
      "select r.team_id, array_agg(p.position order by p.position) as positions from public.roster_entries r join public.nfl_players p on p.id = r.player_id where r.season_id = $1 group by r.team_id",
      [seasonId],
    );
    for (const team of positions) {
      for (const need of ["QB", "RB", "WR", "TE"]) expect(team.positions).toContain(need);
      expect(team.positions.length).toBe(5);
    }
    expect(await phase()).toBe("regular");
    await expectDbError(call(commish, "undo_pick", seasonId), /picks are final/);
  });

  it("skips teams whose rosters are already full", async () => {
    // Keepers: the open team already has 6 players (the full roster).
    for (const p of ["fx-NYJ-QB1", "fx-NYJ-RB1", "fx-NYJ-WR1", "fx-NYJ-TE1", "fx-NYJ-WR2", "fx-NYJ-RB2"]) {
      await call(commish, "commissioner_add_player", openTeam, p);
    }
    await start([openTeam, myTeam, alexTeam, blakeTeam]);
    expect((await draft()).current_pick).toBe(2);
    expect(await picks()).toEqual([]);
  });
});

describe("draft state", () => {
  it("reports the clock from the database, for members only", async () => {
    expect((await q<{ s: unknown }>(alex, "select public.draft_state($1) as s", [seasonId]))[0].s).toBeNull();
    await start();
    const [{ s }] = await q<{ s: { status: string; currentPick: number; total: number; onClock: string; secondsLeft: number; picksMade: number } }>(
      alex,
      "select public.draft_state($1) as s",
      [seasonId],
    );
    expect(s).toMatchObject({ status: "live", currentPick: 1, total: 20, onClock: myTeam, picksMade: 0 });
    expect(s.secondsLeft).toBeGreaterThan(55);
    expect(s.secondsLeft).toBeLessThanOrEqual(60);
    await expectDbError(q(outsider, "select public.draft_state($1)", [seasonId]), /not found/);
    await expectDbError(q(outsider, "select public.draft_tick($1)", [seasonId]), /not found/);
    await expectDbError(t.asAnon((tx) => tx.query("select public.draft_state($1)", [seasonId])), /permission denied/);
    for (const fn of ["draft_tick_all()", `draft_run_autos('${seasonId}')`, `draft_begin('${seasonId}')`]) {
      await expectDbError(q(alex, `select public.${fn}`), /permission denied/);
    }
  });
});

describe("draft pacing", () => {
  const pace = () =>
    t.db.query("update public.league_seasons set settings = jsonb_set(settings, '{draft,botSeconds}', '2') where id = $1", [seasonId]);

  it("bots take a few seconds per pick instead of picking instantly", async () => {
    await pace();
    await start([openTeam, myTeam, alexTeam, blakeTeam]);
    // The unmanaged team is on a short bot clock; nothing picked yet.
    expect(await picks()).toHaveLength(0);
    const d = await draft();
    const secs = (new Date(d.pick_deadline!).getTime() - Date.now()) / 1000;
    expect(secs).toBeLessThanOrEqual(3);
    // Once its clock runs out, it picks, and the human gets the full timer.
    await expire();
    await call(alex, "draft_tick", seasonId);
    expect(await picks()).toHaveLength(1);
    const after = await draft();
    expect(after.current_pick).toBe(2);
    expect((new Date(after.pick_deadline!).getTime() - Date.now()) / 1000).toBeGreaterThan(30);
  });

  it("sim to my pick skips the bots ahead of you, but never a real manager", async () => {
    await pace();
    await call(alex, "set_draft_autopilot", alexTeam, true);
    await start([alexTeam, openTeam, myTeam, blakeTeam]);
    expect(await picks()).toHaveLength(0);
    // Blake's turn comes after a human (the commissioner), so he has to wait.
    await expectDbError(call(blake, "sim_to_my_pick", seasonId), /real manager/);
    const made = await q<{ n: number }>(commish, "select public.sim_to_my_pick($1) as n", [seasonId]);
    expect(made[0].n).toBe(2);
    expect((await draft()).current_pick).toBe(3);
    await expectDbError(call(outsider, "sim_to_my_pick", seasonId), /Only managers/);
  });

  it("autodraft on your own pick hands it to the bot clock", async () => {
    await pace();
    await start([myTeam, alexTeam, blakeTeam, openTeam]);
    await call(commish, "set_draft_autopilot", myTeam, true);
    const secs = (new Date((await draft()).pick_deadline!).getTime() - Date.now()) / 1000;
    expect(secs).toBeLessThanOrEqual(3);
    await call(commish, "set_draft_autopilot", myTeam, false);
    expect((new Date((await draft()).pick_deadline!).getTime() - Date.now()) / 1000).toBeGreaterThan(30);
  });

  it("the snapshot returns the clock and new picks with names", async () => {
    await start();
    await pick(commish, 1, "fx-KC-QB1");
    const [{ s }] = await q<{ s: { status: string; picks: Array<{ overall: number; name: string; position: string }>; botSeconds: number } }>(
      alex,
      "select public.draft_snapshot($1, 0) as s",
      [seasonId],
    );
    expect(s.status).toBe("live");
    expect(s.picks[0]).toMatchObject({ overall: 1, position: "QB" });
    expect(s.picks[0].name.length).toBeGreaterThan(0);
    const [{ s: later }] = await q<{ s: { picks: unknown[] } }>(alex, "select public.draft_snapshot($1, 1) as s", [seasonId]);
    expect(later.picks.every((p) => (p as { overall: number }).overall > 1)).toBe(true);
    await expectDbError(q(outsider, "select public.draft_snapshot($1, 0)", [seasonId]), /not found/);
  });
});

describe("sim with autodraft", () => {
  it("runs all the way to the end when you're on autodraft and everyone else is a bot", async () => {
    await t.db.query("update public.league_seasons set settings = jsonb_set(settings, '{draft,botSeconds}', '2') where id = $1", [seasonId]);
    await start([myTeam, alexTeam, blakeTeam, openTeam]);
    await call(alex, "set_draft_autopilot", alexTeam, true);
    await call(blake, "set_draft_autopilot", blakeTeam, true);
    await call(commish, "set_draft_autopilot", myTeam, true);
    await call(commish, "sim_to_my_pick", seasonId);
    expect((await draft()).status).toBe("complete");
  });
});
