import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fixtureGames } from "@/providers/fixture";
import { createTestDb, expectDbError, type TestDb } from "./harness";
import { createInvite, createLeague, createOnboardedUser, join, YEAR } from "./helpers";
import { pgliteNflStore } from "./pglite-store";

let t: TestDb;
let commish: string;
let alex: string;
let outsider: string;
let seasonId: string;

beforeEach(async () => {
  t = await createTestDb();
  commish = await createOnboardedUser(t, "Commish");
  alex = await createOnboardedUser(t, "Alex");
  outsider = await createOnboardedUser(t, "Outsider");
  let leagueId: string;
  ({ leagueId, seasonId } = await createLeague(t, commish, { teamCount: 4 }));
  await join(t, alex, await createInvite(t, commish, leagueId));
  await pgliteNflStore(t).upsertGames(fixtureGames(YEAR, new Date(Date.UTC(YEAR, 0, 1))));
  // Week 1 is over; week 2 is the current week.
  await t.db.query("update public.nfl_games set status = case when week = 1 then 'final' else 'scheduled' end where season = $1", [YEAR]);
  await t.db.query("update public.league_seasons set phase = 'regular' where id = $1", [seasonId]);
});
afterEach(async () => {
  await t.close();
});

const q = <T = Record<string, unknown>>(user: string, sql: string, params: unknown[] = []) => t.asUser(user, async (tx) => (await tx.query<T>(sql, params)).rows);
const wallet = async (user: string) => (await q<{ v: number | null }>(user, "select public.my_coin_wallet($1) as v", [seasonId]))[0].v;
const pick = async (user: string, card: string, option: string, amount: number) =>
  (await q<{ v: string }>(user, "select public.place_coin_pick($1, $2, $3) as v", [card, option, amount]))[0].v;
const settle = (card: string, result: string | null) =>
  t.asService(async (tx) => (await tx.query<{ v: boolean }>("select public.settle_pick_card($1, $2) as v", [card, result])).rows[0].v);
const lockNow = (card: string) => t.db.query("update public.pick_cards set locks_at = now() - interval '1 minute' where id = $1", [card]);

async function makeCard(ref = "m1", lockMinutes = 60, week = 2): Promise<string> {
  const cards = [
    {
      kind: "matchup",
      ref,
      title: "A vs B",
      locks_at: new Date(Date.now() + lockMinutes * 60_000).toISOString(),
      options: [
        { key: "home", label: "A", chance: 0.6, multiplier: 1.5 },
        { key: "away", label: "B", chance: 0.4, multiplier: 2.3 },
      ],
    },
  ];
  await t.asService((tx) => tx.query("select public.save_pick_cards($1, $2, $3::jsonb)", [seasonId, week, JSON.stringify(cards)]));
  const { rows } = await t.db.query<{ id: string }>("select id from public.pick_cards where season_id = $1 and ref = $2", [seasonId, ref]);
  return rows[0].id;
}

describe("wallets", () => {
  it("starts at the season coins, tops up weekly once, never twice", async () => {
    expect(await wallet(alex)).toBe(1000);
    expect(await wallet(alex)).toBe(1000); // started this week: no top-up yet
    // Next week: one top-up, however many times the page loads.
    await t.db.query("update public.nfl_games set status = 'final' where season = $1 and week = 2", [YEAR]);
    expect(await wallet(alex)).toBe(1100);
    expect(await wallet(alex)).toBe(1100);
    const { rows } = await t.db.query<{ reason: string }>("select reason from public.coin_ledger where user_id = $1 order by id", [alex]);
    expect(rows.map((r) => r.reason)).toEqual(["start", "topup"]);
  });

  it("bails out a broke member with nothing in play, once a week", async () => {
    await wallet(alex);
    await t.db.query("update public.coin_wallets set balance = 5 where user_id = $1", [alex]);
    expect(await wallet(alex)).toBe(100); // back up to the floor
    await t.db.query("update public.coin_wallets set balance = 3 where user_id = $1", [alex]);
    expect(await wallet(alex)).toBe(3); // one bailout a week
    // Not while coins are in play.
    const card = await makeCard();
    await pick(commish, card, "home", 10);
    await t.db.query("update public.coin_wallets set balance = 5 where user_id = $1", [commish]);
    expect(await wallet(commish)).toBe(5);
  });

  it("is off when the league or the instance turns coin picks off", async () => {
    await t.db.query("update public.league_seasons set settings = jsonb_set(settings, '{fun,coinPicks,enabled}', 'false') where id = $1", [seasonId]);
    expect(await wallet(alex)).toBeNull();
    await t.db.query("update public.league_seasons set settings = jsonb_set(settings, '{fun,coinPicks,enabled}', 'true') where id = $1", [seasonId]);
    await t.db.query("update public.instance_settings set coin_picks_enabled = false");
    expect(await wallet(alex)).toBeNull();
    const card = await makeCard();
    await expectDbError(pick(alex, card, "home", 10), /off in this league/);
  });

  it("keeps wallets, ledgers and standings inside the league", async () => {
    await wallet(alex);
    await expectDbError(q(outsider, "select public.my_coin_wallet($1)", [seasonId]), /not found/i);
    await expectDbError(q(outsider, "select * from public.coin_standings($1)", [seasonId]), /not found/i);
    expect(await q(outsider, "select * from public.coin_wallets")).toEqual([]);
    expect(await q(commish, "select * from public.coin_ledger where user_id = $1", [alex])).toEqual([]); // own ledger only
    const standings = await q<{ user_id: string; balance: number }>(commish, "select * from public.coin_standings($1)", [seasonId]);
    expect(standings.map((s) => s.balance)).toEqual([1000, 1000]);
    await expectDbError(t.asAnon((tx) => tx.query("select public.my_coin_wallet($1)", [seasonId])), /permission denied/);
    // No direct writes, and no way to send coins: there is no transfer function.
    await expectDbError(q(alex, "update public.coin_wallets set balance = 99999"), /permission denied/);
    await expectDbError(q(alex, "insert into public.coin_ledger (season_id, user_id, delta, reason, balance_after) values ($1, $2, 5, 'reward', 5)", [seasonId, alex]), /permission denied/);
  });
});

describe("picks", () => {
  it("takes coins, caps the amount at 20% and one pick per card", async () => {
    const card = await makeCard();
    await expectDbError(pick(alex, card, "home", 201), /between 1 and 200/);
    await expectDbError(pick(alex, card, "home", 0), /between 1 and 200/);
    await expectDbError(pick(alex, card, "draw", 10), /one of the options/);
    await pick(alex, card, "home", 200);
    expect(await wallet(alex)).toBe(800);
    await expectDbError(pick(alex, card, "away", 10), /already/);
    const [mine] = await q<{ multiplier: string; amount: number }>(alex, "select multiplier, amount from public.coin_picks where card_id = $1", [card]);
    expect(Number(mine.multiplier)).toBe(1.5);
  });

  it("locks at the card's lock time and hides others' picks until then", async () => {
    const card = await makeCard();
    await pick(alex, card, "away", 50);
    expect(await q(commish, "select * from public.coin_picks where card_id = $1", [card])).toEqual([]);
    expect(await q(alex, "select * from public.coin_picks where card_id = $1", [card])).toHaveLength(1);
    await lockNow(card);
    expect(await q(commish, "select * from public.coin_picks where card_id = $1", [card])).toHaveLength(1);
    expect(await q(outsider, "select * from public.coin_picks")).toEqual([]);
    await expectDbError(pick(commish, card, "home", 10), /locked/);
  });

  it("limits picks per week", async () => {
    await t.db.query("update public.league_seasons set settings = jsonb_set(settings, '{fun,coinPicks,maxOpenPicksPerWeek}', '2') where id = $1", [seasonId]);
    const [a, b, c] = [await makeCard("m1"), await makeCard("m2"), await makeCard("m3")];
    await pick(alex, a, "home", 10);
    await pick(alex, b, "home", 10);
    await expectDbError(pick(alex, c, "home", 10), /all 2 picks/);
  });

  it("lets you take a pick back before the lock", async () => {
    const card = await makeCard();
    const id = await pick(alex, card, "home", 100);
    await q(alex, "select public.cancel_coin_pick($1)", [id]);
    expect(await wallet(alex)).toBe(1000);
    await pick(alex, card, "away", 40);
    await lockNow(card);
    const [p] = await q<{ id: string }>(alex, "select id from public.coin_picks where card_id = $1", [card]);
    await expectDbError(q(alex, "select public.cancel_coin_pick($1)", [p.id]), /locked/);
  });
});

describe("settling", () => {
  it("pays winners once, even if settled twice", async () => {
    const card = await makeCard();
    await pick(alex, card, "away", 100); // 2.3×
    await pick(commish, card, "home", 100);
    expect(await settle(card, "away")).toBe(false); // not locked yet
    await lockNow(card);
    expect(await settle(card, "away")).toBe(true);
    expect(await settle(card, "away")).toBe(false);
    expect(await wallet(alex)).toBe(900 + 230);
    expect(await wallet(commish)).toBe(900);
    const rows = await q<{ status: string; reward: number }>(alex, "select status, reward from public.coin_picks where user_id = $1", [alex]);
    expect(rows).toEqual([{ status: "won", reward: 230 }]);
    // A second payout can't be written even by hand.
    const { rows: pk } = await t.db.query<{ id: string }>("select id from public.coin_picks where user_id = $1", [alex]);
    await expectDbError(
      t.asService((tx) => tx.query("select public.coin_apply($1, $2, 2, 230, 'reward', $3)", [seasonId, alex, pk[0].id])),
      /duplicate key|unique/,
    );
  });

  it("voids a tie and refunds everyone", async () => {
    const card = await makeCard();
    await pick(alex, card, "away", 100);
    await lockNow(card);
    expect(await settle(card, null)).toBe(true);
    expect(await wallet(alex)).toBe(1000);
    const [c] = await q<{ status: string }>(alex, "select status from public.pick_cards where id = $1", [card]);
    expect(c.status).toBe("void");
  });

  it("is service-only, and cards never change once saved", async () => {
    const card = await makeCard();
    await expectDbError(q(alex, "select public.settle_pick_card($1, 'home')", [card]), /permission denied/);
    await expectDbError(q(alex, "select public.save_pick_cards($1, 2, '[]'::jsonb)", [seasonId]), /permission denied/);
    // Saving the same card again with different rewards changes nothing.
    await t.asService((tx) =>
      tx.query("select public.save_pick_cards($1, 2, $2::jsonb)", [
        seasonId,
        JSON.stringify([{ kind: "matchup", ref: "m1", title: "x", locks_at: new Date().toISOString(), options: [{ key: "home", label: "A", chance: 0.1, multiplier: 3 }] }]),
      ]),
    );
    const [c] = await q<{ options: Array<{ multiplier: number }> }>(alex, "select options from public.pick_cards where id = $1", [card]);
    expect(c.options[0].multiplier).toBe(1.5);
    await expectDbError(
      t.asService((tx) =>
        tx.query("select public.save_pick_cards($1, 2, $2::jsonb)", [
          seasonId,
          JSON.stringify([{ kind: "duel", ref: "z", title: "x", locks_at: new Date().toISOString(), options: [{ key: "a", label: "A", chance: 0.1, multiplier: 9 }] }]),
        ]),
      ),
      /Invalid card options/,
    );
  });
});

describe("reactions", () => {
  async function finalMatchup(): Promise<string> {
    const { rows: teams } = await t.db.query<{ id: string }>("select id from public.teams where season_id = $1 order by id limit 2", [seasonId]);
    const { rows } = await t.db.query<{ id: string }>(
      "insert into public.matchups (season_id, week, home_team_id, away_team_id, home_points, away_points, is_final) values ($1, 1, $2, $3, 100, 90, true) returning id",
      [seasonId, teams[0].id, teams[1].id],
    );
    return rows[0].id;
  }
  const toggle = async (user: string, kind: string, target: string, emoji: string) =>
    (await q<{ v: boolean }>(user, "select public.toggle_reaction($1, $2, $3) as v", [kind, target, emoji]))[0].v;

  it("toggles a fixed emoji on a final matchup, members only", async () => {
    const m = await finalMatchup();
    expect(await toggle(alex, "matchup", m, "🔥")).toBe(true);
    expect(await toggle(commish, "matchup", m, "🔥")).toBe(true);
    expect(await toggle(alex, "matchup", m, "🔥")).toBe(false);
    expect(await q(commish, "select emoji from public.reactions")).toEqual([{ emoji: "🔥" }]);
    await expectDbError(toggle(alex, "matchup", m, "lol"), /one of the reactions/);
    await expectDbError(toggle(outsider, "matchup", m, "💀"), /not found/i);
    expect(await q(outsider, "select * from public.reactions")).toEqual([]);
    await expectDbError(q(alex, "insert into public.reactions (season_id, target_kind, target_id, user_id, emoji) values ($1, 'matchup', $2, $3, '🐐')", [seasonId, m, alex]), /permission denied/);
  });

  it("respects a mute", async () => {
    const m = await finalMatchup();
    await t.db.query("update public.league_members set muted_until = now() + interval '1 day' where user_id = $1", [alex]);
    await expectDbError(toggle(alex, "matchup", m, "🐐"), /muted/);
  });
});
