/**
 * Create a demo league full of fake managers, so you can try lineups,
 * matchups and standings without inviting real people.
 *
 *   pnpm seed:demo                          # 10 teams, this NFL season, from week 1
 *   pnpm seed:demo --teams 8 --start-week 3 --season 2026
 *   pnpm seed:demo --predraft               # teams only: run a live draft yourself
 *   pnpm seed:demo --name "Sunday Night Demo"
 *   pnpm seed:demo --trade <leagueId>       # after a replay: add a finished week-7 trade
 *
 * You (the instance admin) become the commissioner and manage team 1; the
 * other managers are fake accounts (demo-manager-N@example.test) that can't
 * sign in. Needs NFL data synced first (Admin → Sync NFL data, or
 * `pnpm sync:nfl all`). Afterwards, `pnpm replay --through N` scores weeks 1..N.
 *
 * Reads NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY from .env.local.
 */
import { createClient } from "@supabase/supabase-js";
import { currentWeek, seasonForDate } from "@/domain/nfl/calendar";
import { row, seedDemoLeague, seedDemoTrade, setDemoLineups } from "./lib/demo-league";

function arg(name: string): number | undefined {
  const i = process.argv.indexOf(`--${name}`);
  const v = i > 0 ? Number(process.argv[i + 1]) : NaN;
  return Number.isFinite(v) ? v : undefined;
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    console.error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY (in .env.local).");
    process.exit(1);
  }
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const season = arg("season") ?? seasonForDate(new Date());

  // The first account to sign up is the instance admin. Seeding before that
  // would make a fake manager the admin, so insist on a real owner first.
  const instance = row<{ admin_user_id: string | null }>(await db.from("instance_settings").select("admin_user_id").single(), "instance settings");
  const owner = instance.admin_user_id;
  if (!owner) {
    console.error("Sign up in the app first (the first account becomes the admin), then run this again.");
    process.exit(1);
  }
  const ownerProfile = row<{ display_name: string; onboarded_at: string | null }>(await db.from("profiles").select("display_name, onboarded_at").eq("id", owner).single(), "owner profile");
  if (!ownerProfile.onboarded_at) {
    console.error("Finish onboarding in the app first, then run this again.");
    process.exit(1);
  }

  const tradeAt = process.argv.indexOf("--trade");
  if (tradeAt > 0) {
    const leagueId = process.argv[tradeAt + 1];
    const league = row<{ current_season_id: string }>(await db.from("leagues").select("current_season_id").eq("id", leagueId).single(), "league");
    const teams = row<Array<{ id: string }>>(await db.from("teams").select("id").eq("season_id", league.current_season_id).order("slot"), "teams");
    // Two days before week 7's first kickoff, so weeks 7+ count as "since the trade".
    const kick = row<{ kickoff: string }>(await db.from("nfl_games").select("kickoff").eq("season", season).eq("week", 7).order("kickoff").limit(1).single(), "week 7");
    const at = new Date(Date.parse(kick.kickoff) - 2 * 86400_000).toISOString();
    await seedDemoTrade(db, league.current_season_id, teams.map((t) => t.id), season, at);
    // The trade clears the moved players from this week's lineups: fake managers re-set theirs.
    const games = row<Array<{ week: number; kickoff: string; status: "scheduled" | "in_progress" | "final"; home_team: string; away_team: string; season: number }>>(
      await db.from("nfl_games").select("season, week, kickoff, status, home_team, away_team").eq("season", season),
      "games",
    );
    const current = currentWeek(games.map((g) => ({ season: g.season, week: g.week, kickoff: g.kickoff, status: g.status, homeTeam: g.home_team, awayTeam: g.away_team })));
    if (current) {
      const playing = new Set(games.filter((g) => g.week === current).flatMap((g) => [g.home_team, g.away_team]));
      await setDemoLineups(db, season, [current], new Map([[current, playing]]), { currentWeek: current });
    }
    console.log(`✓ Added a finished trade dated ${at.slice(0, 10)}. Open /leagues/${leagueId}/trades.`);
    return;
  }

  const predraft = process.argv.includes("--predraft");
  const nameAt = process.argv.indexOf("--name");
  const name = nameAt > 0 ? process.argv[nameAt + 1]?.slice(0, 40) : undefined;
  console.log(`Creating a demo league for ${season}${predraft ? " (ready to draft)" : ""}…`);
  const result = await seedDemoLeague(db, { ownerId: owner, season, teamCount: arg("teams"), startWeek: arg("start-week"), name, phase: predraft ? "predraft" : "regular" });
  console.log(`✓ Created "${result.name}" with ${result.rostered} rostered players and ${result.matchups} matchups.`);
  console.log(`  Open /leagues/${result.leagueId} signed in as ${ownerProfile.display_name}.`);
  if (!predraft) console.log(`  Score past weeks with: pnpm replay --season ${season} --through <week>`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
