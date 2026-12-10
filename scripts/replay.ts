/**
 * Replay a season's weeks into your leagues: pull box scores, then score every
 * active league for those weeks (rescoring final weeks too). Great for
 * testing on last season's data, or a demo league from `pnpm seed:demo`.
 *
 *   pnpm replay --season 2026 --through 10    # weeks 1-10
 *   pnpm replay --season 2026 --week 5        # just week 5
 *   pnpm replay --projections                 # also build each week's projections
 *   pnpm replay --through 13 --demo-lineups   # demo teams set their best lineup each week first
 *   STATS_PROVIDER=fixture pnpm replay --now 2026-10-20T12:00:00Z
 *                                             # synthetic data on a moved clock
 *
 * Reads NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY from .env.local.
 */
import { createClient } from "@supabase/supabase-js";
import { currentWeek, finishedWeeks, seasonForDate } from "@/domain/nfl/calendar";
import { getProviders } from "@/providers";
import { scoreLeagues } from "@/server/jobs/league-scoring";
import { computeProjections, runJob, syncSchedule, syncStats } from "@/server/jobs/nfl-sync";
import { supabaseLeagueStore, supabaseNflStore } from "@/server/jobs/supabase-store";
import { setDemoLineups } from "./lib/demo-league";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}
const numArg = (name: string) => {
  const v = Number(arg(name));
  return Number.isFinite(v) && v > 0 ? v : undefined;
};

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    console.error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY (in .env.local).");
    process.exit(1);
  }
  const nowArg = arg("now");
  const now = nowArg ? new Date(nowArg) : new Date();
  if (Number.isNaN(now.getTime())) {
    console.error("--now must be a date, like 2026-10-20T12:00:00Z");
    process.exit(1);
  }
  const season = numArg("season") ?? seasonForDate(now);
  const db = createClient(url, key, { auth: { persistSession: false } });
  const store = supabaseNflStore(db);
  const providers = getProviders(undefined, { now: () => now });

  const step = async (name: string, fn: () => Promise<{ message: string }>) => {
    const result = await runJob(store, name, fn);
    console.log(`${result.ok ? "✓" : "✗"} ${name}: ${result.message}`);
    if (!result.ok) process.exit(1);
  };

  await step("schedule", () => syncSchedule(store, providers, season));
  const games = await store.listGames(season);
  const done = finishedWeeks(games);
  const single = numArg("week");
  const through = numArg("through") ?? Math.max(0, ...done);
  const weeks = single ? [single] : Array.from({ length: through }, (_, i) => i + 1);
  if (weeks.length === 0) {
    console.log(`No finished weeks in ${season} yet. Pass --week N or --through N.`);
    process.exit(0);
  }
  console.log(`Replaying ${season} weeks ${weeks[0]}-${weeks.at(-1)} (provider: ${providers.stats.name})`);

  await step("stats", () => syncStats(store, providers, season, weeks, now));
  if (process.argv.includes("--projections")) {
    for (const w of weeks) await step(`projections wk ${w}`, () => computeProjections(store, season, w));
  }
  if (process.argv.includes("--demo-lineups")) {
    const playing = new Map<number, Set<string>>();
    for (const g of await store.listGames(season)) {
      const set = playing.get(g.week) ?? new Set<string>();
      set.add(g.homeTeam);
      set.add(g.awayTeam);
      playing.set(g.week, set);
    }
    const games = await store.listGames(season);
    const current = currentWeek(games) ?? Math.max(...weeks) + 1;
    // The upcoming week too, so fake managers don't start players on bye.
    const target = [...new Set([...weeks, current])];
    await step("demo lineups", async () => ({ message: `Set ${await setDemoLineups(db, season, target, playing, { currentWeek: current })} demo team-weeks to their best lineup.` }));
  }
  await step("score", async () => scoreLeagues(supabaseLeagueStore(db), await store.listGames(season), season, { weeks, now }));
  process.exit(0);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
