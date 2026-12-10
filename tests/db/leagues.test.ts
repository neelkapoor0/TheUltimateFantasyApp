import { beforeEach, afterEach, describe, expect, it } from "vitest";
import { defaultSettings } from "@/domain/settings";
import { createTestDb, expectDbError, type TestDb } from "./harness";
import { createInvite, createLeague, createOnboardedUser, join, teamsOf, YEAR } from "./helpers";

let t: TestDb;
let commish: string;
let alex: string;
let blake: string;
let outsider: string;

beforeEach(async () => {
  t = await createTestDb();
  commish = await createOnboardedUser(t, "Commish");
  alex = await createOnboardedUser(t, "Alex", new Date().getUTCFullYear() - 15); // a teen
  blake = await createOnboardedUser(t, "Blake");
  outsider = await createOnboardedUser(t, "Outsider");
});
afterEach(() => t.close());

describe("creating a league", () => {
  it("is server-only: users can't call create_league directly", async () => {
    await expectDbError(
      t.asUser(commish, (tx) =>
        tx.query("select public.create_league($1, 'X League', 'UTC', 2026, $2, 'T')", [commish, JSON.stringify(defaultSettings())]),
      ),
      /permission denied/,
    );
  });

  it("creates the season, the commissioner membership and every team slot", async () => {
    const { leagueId, seasonId } = await createLeague(t, commish, { teamCount: 8 });
    const teams = await teamsOf(t, seasonId);
    expect(teams.map((x) => x.slot)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(teams[0]).toMatchObject({ name: "My Team", managers: [commish], waiver_coins_remaining: 100 });
    expect(teams.slice(1).every((x) => x.managers === null)).toBe(true);
    const { rows } = await t.db.query("select role from public.league_members where league_id = $1", [leagueId]);
    expect(rows).toEqual([{ role: "commissioner" }]);
  });

  it("requires a finished profile (age gate passed)", async () => {
    const fresh = await t.createUser();
    await expectDbError(createLeague(t, fresh), /Finish setting up/);
  });
});

describe("visibility", () => {
  it("only members can see a league and its teams", async () => {
    const { leagueId, seasonId } = await createLeague(t, commish);
    const mine = await t.asUser(commish, async (tx) => (await tx.query("select id from public.leagues")).rows);
    const theirs = await t.asUser(outsider, async (tx) => (await tx.query("select id from public.leagues")).rows);
    expect(mine).toEqual([{ id: leagueId }]);
    expect(theirs).toEqual([]);
    const teams = await t.asUser(outsider, async (tx) => (await tx.query("select id from public.teams where season_id = $1", [seasonId])).rows);
    expect(teams).toEqual([]);
  });

  it("league-mates see each other's name and avatar, but never birth year", async () => {
    const { leagueId } = await createLeague(t, commish);
    await join(t, alex, await createInvite(t, commish, leagueId));
    const names = await t.asUser(commish, async (tx) =>
      (await tx.query<{ display_name: string }>("select display_name from public.profiles order by display_name")).rows.map((r) => r.display_name),
    );
    expect(names).toEqual(["Alex", "Commish"]);
    await expectDbError(
      t.asUser(commish, (tx) => tx.query("select birth_year from public.profiles where id = $1", [alex])),
      /permission denied/,
    );
    // Not a league-mate: invisible.
    const outsiderSees = await t.asUser(outsider, async (tx) => (await tx.query("select id from public.profiles")).rows);
    expect(outsiderSees).toEqual([{ id: outsider }]);
  });

  it("people can still read their own private profile through get_my_profile", async () => {
    const row = await t.asUser(alex, async (tx) => (await tx.query<{ birth_year: number; quiet_hours_start: number }>("select * from public.get_my_profile()")).rows[0]);
    expect(row.quiet_hours_start).toBe(21);
  });

  it("nobody can write league tables directly", async () => {
    const { leagueId, seasonId } = await createLeague(t, commish);
    await expectDbError(t.asUser(commish, (tx) => tx.query("update public.leagues set name = 'Hacked' where id = $1", [leagueId])), /permission denied/);
    await expectDbError(t.asUser(commish, (tx) => tx.query("update public.teams set waiver_coins_remaining = 9999 where season_id = $1", [seasonId])), /permission denied/);
    await expectDbError(t.asUser(outsider, (tx) => tx.query("insert into public.league_members (league_id, user_id) values ($1, $2)", [leagueId, outsider])), /permission denied/);
  });
});

describe("invites and joining", () => {
  it("lets a signed-out visitor preview an invite with minimal info", async () => {
    const { leagueId } = await createLeague(t, commish, { name: "Sunday Squad", teamCount: 6 });
    const code = await createInvite(t, commish, leagueId);
    expect(code).toMatch(/^[A-Z2-9]{8}$/);
    const preview = await t.asAnon(async (tx) => (await tx.query("select * from public.invite_preview($1)", [code.toLowerCase()])).rows[0]);
    expect(preview).toMatchObject({ league_name: "Sunday Squad", team_count: 6, open_teams: 5, valid: true });
  });

  it("only commissioners can create invites", async () => {
    const { leagueId } = await createLeague(t, commish);
    await join(t, alex, await createInvite(t, commish, leagueId));
    await expectDbError(createInvite(t, alex, leagueId), /Only commissioners/);
  });

  it("gives each new member the next open team", async () => {
    const { leagueId, seasonId } = await createLeague(t, commish, { teamCount: 4 });
    const code = await createInvite(t, commish, leagueId);
    expect(await join(t, alex, code)).toBe(leagueId);
    await join(t, blake, code);
    const teams = await teamsOf(t, seasonId);
    expect(teams.map((x) => x.managers)).toEqual([[commish], [alex], [blake], null]);
  });

  it("joining twice is harmless", async () => {
    const { leagueId, seasonId } = await createLeague(t, commish, { teamCount: 4 });
    const code = await createInvite(t, commish, leagueId);
    await join(t, alex, code);
    await join(t, alex, code);
    expect((await teamsOf(t, seasonId)).filter((x) => x.managers?.includes(alex))).toHaveLength(1);
  });

  it("refuses to join a full league", async () => {
    const { leagueId } = await createLeague(t, commish, { teamCount: 4 });
    const code = await createInvite(t, commish, leagueId);
    await join(t, alex, code);
    await join(t, blake, code);
    await join(t, outsider, code);
    const extra = await createOnboardedUser(t, "Extra");
    await expectDbError(join(t, extra, code), /full/);
  });

  it("respects max uses, expiry and revocation", async () => {
    const { leagueId } = await createLeague(t, commish);
    const once = await createInvite(t, commish, leagueId, { maxUses: 1 });
    await join(t, alex, once);
    await expectDbError(join(t, blake, once), /expired/);

    const revocable = await createInvite(t, commish, leagueId);
    const { rows } = await t.db.query<{ id: string }>("select id from public.league_invites where code = $1", [revocable]);
    await t.asUser(commish, (tx) => tx.query("select public.revoke_invite($1)", [rows[0].id]));
    await expectDbError(join(t, blake, revocable), /expired/);

    const old = await createInvite(t, commish, leagueId, { expiresHours: 1 });
    await t.db.query("update public.league_invites set expires_at = now() - interval '1 minute' where code = $1", [old]);
    await expectDbError(join(t, blake, old), /expired/);
  });

  it("rejects unknown codes and people who haven't finished onboarding", async () => {
    const { leagueId } = await createLeague(t, commish);
    await expectDbError(join(t, alex, "ZZZZZZZZ"), /doesn't exist/);
    const fresh = await t.createUser();
    await expectDbError(join(t, fresh, await createInvite(t, commish, leagueId)), /Finish setting up/);
  });

  it("can target a specific team, e.g. to replace a manager", async () => {
    const { leagueId, seasonId } = await createLeague(t, commish, { teamCount: 4 });
    const team3 = (await teamsOf(t, seasonId))[2].id;
    await join(t, alex, await createInvite(t, commish, leagueId, { teamId: team3 }));
    expect((await teamsOf(t, seasonId))[2].managers).toEqual([alex]);
  });

  it("can't be used once the league is archived", async () => {
    const { leagueId } = await createLeague(t, commish);
    const code = await createInvite(t, commish, leagueId);
    await t.asUser(commish, (tx) => tx.query("select public.set_league_status($1, 'archived')", [leagueId]));
    await expectDbError(join(t, alex, code), /expired/);
  });
});

describe("managing members", () => {
  async function leagueWithMembers() {
    const ctx = await createLeague(t, commish, { teamCount: 4 });
    const code = await createInvite(t, commish, ctx.leagueId);
    await join(t, alex, code);
    await join(t, blake, code);
    return ctx;
  }

  it("removing a member keeps their team but opens it up", async () => {
    const { leagueId, seasonId } = await leagueWithMembers();
    await t.asUser(commish, (tx) => tx.query("select public.remove_member($1, $2)", [leagueId, alex]));
    const teams = await teamsOf(t, seasonId);
    expect(teams[1].managers).toBeNull();
    const seen = await t.asUser(alex, async (tx) => (await tx.query("select id from public.leagues")).rows);
    expect(seen).toEqual([]);
  });

  it("protects the commissioner and limits co-commissioners", async () => {
    const { leagueId } = await leagueWithMembers();
    await t.asUser(commish, (tx) => tx.query("select public.set_member_role($1, $2, 'co_commissioner')", [leagueId, alex]));
    await expectDbError(t.asUser(alex, (tx) => tx.query("select public.remove_member($1, $2)", [leagueId, commish])), /can't be removed/);
    await t.asUser(commish, (tx) => tx.query("select public.set_member_role($1, $2, 'co_commissioner')", [leagueId, blake]));
    await expectDbError(t.asUser(alex, (tx) => tx.query("select public.remove_member($1, $2)", [leagueId, blake])), /permission/);
    await expectDbError(t.asUser(blake, (tx) => tx.query("select public.set_member_role($1, $2, 'manager')", [leagueId, alex])), /Only the commissioner/);
  });

  it("transfers the commissioner role", async () => {
    const { leagueId } = await leagueWithMembers();
    await t.asUser(commish, (tx) => tx.query("select public.transfer_commissioner($1, $2)", [leagueId, alex]));
    const { rows } = await t.db.query<{ user_id: string; role: string }>("select user_id, role from public.league_members where league_id = $1 order by role", [leagueId]);
    expect(rows.find((r) => r.user_id === alex)?.role).toBe("commissioner");
    expect(rows.find((r) => r.user_id === commish)?.role).toBe("co_commissioner");
  });

  it("hands a team to another member and supports co-managers", async () => {
    const { leagueId, seasonId } = await leagueWithMembers();
    const teams = await teamsOf(t, seasonId);
    // Blake already has a team, so can't take Alex's.
    await expectDbError(t.asUser(commish, (tx) => tx.query("select public.assign_team_manager($1, $2, true)", [teams[1].id, blake])), /already runs/);
    // Outsider joins via a targeted invite to the open team 4, then becomes Alex's co-manager instead? No: one team each.
    await join(t, outsider, await createInvite(t, commish, leagueId));
    await t.asUser(commish, (tx) => tx.query("select public.remove_team_manager($1, $2)", [teams[3].id, outsider]));
    await t.asUser(commish, (tx) => tx.query("select public.assign_team_manager($1, $2, false)", [teams[1].id, outsider]));
    expect((await teamsOf(t, seasonId))[1].managers?.sort()).toEqual([alex, outsider].sort());
    // Replace: outsider takes over alone.
    await t.asUser(commish, (tx) => tx.query("select public.assign_team_manager($1, $2, true)", [teams[1].id, outsider]));
    expect((await teamsOf(t, seasonId))[1].managers).toEqual([outsider]);
  });

  it("lets members leave, except the commissioner", async () => {
    const { leagueId, seasonId } = await leagueWithMembers();
    await t.asUser(blake, (tx) => tx.query("select public.leave_league($1)", [leagueId]));
    expect((await teamsOf(t, seasonId))[2].managers).toBeNull();
    await expectDbError(t.asUser(commish, (tx) => tx.query("select public.leave_league($1)", [leagueId])), /Transfer/);
  });

  it("deletes only with the exact league name, and only by the commissioner", async () => {
    const { leagueId } = await leagueWithMembers();
    await expectDbError(t.asUser(alex, (tx) => tx.query("select public.delete_league($1, 'Test League')", [leagueId])), /Only the commissioner/);
    await expectDbError(t.asUser(commish, (tx) => tx.query("select public.delete_league($1, 'test league')", [leagueId])), /exactly/);
    await t.asUser(commish, (tx) => tx.query("select public.delete_league($1, 'Test League')", [leagueId]));
    const { rows } = await t.db.query("select id from public.leagues");
    expect(rows).toEqual([]);
  });
});

describe("settings updates", () => {
  const update = (actor: string, seasonId: string, settings: unknown, section = "general") =>
    t.asService((tx) =>
      tx.query("select public.update_league_settings($1, $2, $3, $4, 'immediate', null, $5)", [
        actor,
        seasonId,
        section,
        JSON.stringify(settings),
        ["test change"],
      ]),
    );

  it("only commissioners can change settings, and every change is logged", async () => {
    const { leagueId, seasonId } = await createLeague(t, commish);
    await join(t, alex, await createInvite(t, commish, leagueId));
    const s = defaultSettings();
    s.trades.reviewHours = 24;
    await expectDbError(update(alex, seasonId, s, "trades"), /Only commissioners/);
    await update(commish, seasonId, s, "trades");
    const { rows } = await t.db.query<{ section: string; summary: string[] }>("select section, summary from public.league_settings_history");
    expect(rows).toEqual([{ section: "trades", summary: ["test change"] }]);
  });

  it("adds and removes open teams when the size changes before the draft", async () => {
    const { leagueId, seasonId } = await createLeague(t, commish, { teamCount: 6 });
    await join(t, alex, await createInvite(t, commish, leagueId));
    await update(commish, seasonId, defaultSettings({ teamCount: 8 }));
    expect((await teamsOf(t, seasonId)).map((x) => x.slot)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    await update(commish, seasonId, defaultSettings({ teamCount: 4 }));
    const teams = await teamsOf(t, seasonId);
    expect(teams.map((x) => x.slot)).toEqual([1, 2, 3, 4]);
    expect(teams[1].managers).toEqual([alex]);
  });

  it("won't shrink below the number of claimed teams", async () => {
    const { leagueId, seasonId } = await createLeague(t, commish, { teamCount: 5 });
    const code = await createInvite(t, commish, leagueId);
    for (const u of [alex, blake, outsider]) await join(t, u, code);
    const extra = await createOnboardedUser(t, "Extra");
    await join(t, extra, code);
    await expectDbError(update(commish, seasonId, defaultSettings({ teamCount: 4 })), /Remove managers/);
  });

  it("locks the team count once the draft starts", async () => {
    const { seasonId } = await createLeague(t, commish, { teamCount: 6 });
    await t.db.query("update public.league_seasons set phase = 'drafting' where id = $1", [seasonId]);
    await expectDbError(update(commish, seasonId, defaultSettings({ teamCount: 8 })), /after the draft/);
  });

  it("resets waiver-coin budgets before the draft", async () => {
    const { seasonId } = await createLeague(t, commish, { teamCount: 4 });
    const s = defaultSettings({ teamCount: 4 });
    s.waivers.waiverCoinBudget = 250;
    await update(commish, seasonId, s, "waivers");
    expect((await teamsOf(t, seasonId)).every((x) => x.waiver_coins_remaining === 250)).toBe(true);
  });

  it("caps AI tone at friendly while any member is under 18", async () => {
    const { leagueId, seasonId } = await createLeague(t, commish, { teamCount: 4 });
    const tone = async () =>
      (await t.db.query<{ tone: string }>("select settings #>> '{fun,ai,tone}' as tone from public.league_seasons where id = $1", [seasonId]))
        .rows[0].tone;
    const s = defaultSettings({ teamCount: 4 });
    s.fun.ai.tone = "spicy";
    await update(commish, seasonId, s, "fun");
    expect(await tone()).toBe("spicy");

    const teen = await createOnboardedUser(t, "Teen", YEAR - 14);
    await join(t, teen, await createInvite(t, commish, leagueId));
    expect(await t.asUser(commish, async (tx) => (await tx.query<{ v: boolean }>("select public.my_league_has_minor($1) as v", [leagueId])).rows[0].v)).toBe(true);
    expect(await t.asUser(outsider, async (tx) => (await tx.query<{ v: boolean }>("select public.my_league_has_minor($1) as v", [leagueId])).rows[0].v)).toBe(false);
    await update(commish, seasonId, s, "fun");
    expect(await tone()).toBe("friendly");
  });
});
