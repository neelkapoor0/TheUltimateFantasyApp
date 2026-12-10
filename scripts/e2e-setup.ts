/**
 * End-to-end test fixtures on a real Supabase project.
 *
 *   node … scripts/e2e-setup.ts setup     # create e2e users + a scored demo league, print JSON
 *   node … scripts/e2e-setup.ts cleanup   # delete every e2e-*@example.test user and their leagues
 *
 * Only ever touches accounts whose email starts with "e2e-" and ends with
 * "@example.test", and leagues they created. Run by Playwright's global setup.
 */
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { seasonForDate } from "@/domain/nfl/calendar";
import { runJobs } from "@/server/jobs/run";
import { seedDemoLeague } from "./lib/demo-league";

const E2E = /^e2e-.*@example\.test$/;

function client(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY (in .env.local).");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function e2eUsers(db: SupabaseClient): Promise<string[]> {
  const ids: string[] = [];
  for (let page = 1; page < 50; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(`list users: ${error.message}`);
    ids.push(...data.users.filter((u) => E2E.test(u.email ?? "")).map((u) => u.id));
    if (data.users.length < 1000) break;
  }
  return ids;
}

export async function cleanup(db: SupabaseClient) {
  const ids = await e2eUsers(db);
  if (ids.length === 0) return 0;
  // Leagues outlive their creator (created_by is set null), so remove them first.
  for (let i = 0; i < ids.length; i += 100) {
    const { error } = await db.from("leagues").delete().in("created_by", ids.slice(i, i + 100));
    if (error) throw new Error(`delete leagues: ${error.message}`);
  }
  for (const id of ids) {
    const { error } = await db.auth.admin.deleteUser(id);
    if (error) throw new Error(`delete user: ${error.message}`);
  }
  return ids.length;
}

async function makeUser(db: SupabaseClient, key: string, name: string, emoji: string, color: string, birthYear = 1995) {
  const email = `e2e-${key}-${randomBytes(3).toString("hex")}@example.test`;
  const password = randomBytes(18).toString("base64url");
  const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw new Error(`create ${email}: ${error?.message}`);
  const { error: profileError } = await db
    .from("profiles")
    .update({ display_name: name, avatar_emoji: emoji, avatar_color: color, birth_month: 6, birth_year: birthYear, time_zone: "America/New_York", onboarded_at: new Date().toISOString() })
    .eq("id", data.user.id);
  if (profileError) throw new Error(`profile ${email}: ${profileError.message}`);
  return { id: data.user.id, email, password, name };
}

async function setup(db: SupabaseClient) {
  await cleanup(db);
  const { data: instance } = await db.from("instance_settings").select("admin_user_id").single();
  if (!instance?.admin_user_id) throw new Error("Sign up once in the app before running e2e tests (the first account becomes the instance admin).");

  const season = seasonForDate(new Date());
  const alex = await makeUser(db, "alex", "Alex Commish", "🦊", "#f97316");
  const blake = await makeUser(db, "blake", "Blake Rival", "🐙", "#8b5cf6");
  const casey = await makeUser(db, "casey", "Casey Teen", "🐢", "#22c55e", season - 15);

  const league = await seedDemoLeague(db, { ownerId: alex.id, season, teamCount: 10, startWeek: 1, name: "E2E Broadcast League", managerPrefix: "e2e-mgr" });
  // Blake takes over team 2 of the broadcast league (a real second manager for trades).
  const blakeTeam = league.teamIds[1];
  const { error: swapError } = await db.from("team_managers").delete().eq("team_id", blakeTeam);
  if (swapError) throw new Error(`swap manager: ${swapError.message}`);
  for (const [table, values] of [
    ["league_members", { league_id: league.leagueId, user_id: blake.id, role: "manager" }],
    ["team_managers", { team_id: blakeTeam, season_id: league.seasonId, user_id: blake.id }],
  ] as const) {
    const { error } = await db.from(table).insert(values);
    if (error) throw new Error(`${table}: ${error.message}`);
  }
  // Trades go through on acceptance here, so the flow can finish in one test.
  const { data: seasonRow } = await db.from("league_seasons").select("settings").eq("id", league.seasonId).single();
  const settings = seasonRow!.settings as { trades: { reviewHours: number } };
  settings.trades.reviewHours = 0;
  await db.from("league_seasons").update({ settings }).eq("id", league.seasonId);

  const draftLeague = await seedDemoLeague(db, { ownerId: alex.id, season, teamCount: 4, name: "E2E Draft League", managerPrefix: "e2e-dmgr", phase: "predraft" });
  // Score every played week so matchups, standings and recaps have real numbers.
  const results = await runJobs(db, "score", { season });
  const failed = results.filter((r) => !r.ok);
  if (failed.length) throw new Error(`score: ${failed.map((r) => r.message).join("; ")}`);

  // A coin-pick card that locks next week, so the picks flow never depends on
  // the day the tests run. (The league's own cards for this week are skipped.)
  const { data: week } = await db.rpc("league_current_week", { p_season: league.seasonId });
  const { error: cardError } = await db.rpc("save_pick_cards", {
    p_season: league.seasonId,
    p_week: week,
    p_cards: [
      {
        kind: "matchup",
        ref: "e2e-card",
        title: "E2E pick card",
        subtitle: "Home or away?",
        locks_at: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        options: [
          { key: "home", label: "Home side", chance: 0.6, multiplier: 1.5 },
          { key: "away", label: "Away side", chance: 0.4, multiplier: 2.3 },
        ],
      },
    ],
  });
  if (cardError) throw new Error(`pick card: ${cardError.message}`);

  return { season, users: { alex, blake, casey }, league, draftLeague };
}

/** Lock a card now and settle it (the e2e picks flow). */
async function settleCard(db: SupabaseClient, seasonId: string, ref: string, result: string) {
  const { data: card } = await db.from("pick_cards").select("id").eq("season_id", seasonId).eq("ref", ref).single();
  if (!card) throw new Error("card not found");
  await db.from("pick_cards").update({ locks_at: new Date(Date.now() - 60_000).toISOString() }).eq("id", card.id);
  const { error } = await db.rpc("settle_pick_card", { p_card: card.id, p_result: result });
  if (error) throw new Error(`settle: ${error.message}`);
}

async function main() {
  const db = client();
  const mode = process.argv[2];
  if (mode === "setup") {
    const fixture = await setup(db);
    const out = process.argv[3];
    if (out) writeFileSync(out, JSON.stringify(fixture, null, 2));
    else console.log(JSON.stringify(fixture));
  } else if (mode === "settle") {
    await settleCard(db, process.argv[3], process.argv[4], process.argv[5]);
    console.log("settled");
  } else if (mode === "cleanup") {
    console.log(`Removed ${await cleanup(db)} e2e users.`);
  } else {
    console.log("Usage: e2e-setup.ts <setup [out.json] | settle <seasonId> <ref> <result> | cleanup>");
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
