import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { seasonForDate } from "@/domain/nfl/calendar";
import { getProviders, type Providers } from "@/providers";
import { computeProjections, runJob, syncPlayers, syncSchedule, syncStats, type JobResult } from "./nfl-sync";
import { scoreLeagues } from "./league-scoring";
import { supabaseLeagueStore, supabaseNflStore } from "./supabase-store";

export const JOB_NAMES = ["players", "schedule", "stats", "projections", "gameday", "score", "tick", "all"] as const;
export type JobName = (typeof JOB_NAMES)[number];

/**
 * The one job pipeline, shared by the cron route, the admin "Sync now"
 * button and the CLI. `db` must be the service-role client.
 */
export async function runJobs(
  db: SupabaseClient,
  job: JobName,
  opts: { season?: number; weeks?: number[]; providers?: Providers } = {},
): Promise<JobResult[]> {
  const season = opts.season ?? seasonForDate(new Date());
  const weeks = opts.weeks;
  const store = supabaseNflStore(db);
  const providers = opts.providers ?? getProviders();
  const results: JobResult[] = [];
  const score = async () =>
    results.push(await runJob(store, "score", async () => scoreLeagues(supabaseLeagueStore(db), await store.listGames(season), season, { weeks })));

  const players = async () => results.push(await runJob(store, "players", () => syncPlayers(store, providers)));
  const schedule = async () => results.push(await runJob(store, "schedule", () => syncSchedule(store, providers, season)));
  const stats = async () => results.push(await runJob(store, "stats", () => syncStats(store, providers, season, weeks)));
  const projections = async () => results.push(await runJob(store, "projections", () => computeProjections(store, season, weeks?.length === 1 ? weeks[0] : undefined)));

  // Waiver runs and trades past review, in every active league (league pages also do this lazily).
  const tick = async () =>
    results.push(
      await runJob(store, "tick", async () => {
        const { data, error } = await db.rpc("tick_all_leagues");
        if (error) throw new Error(error.message);
        return { message: `Checked ${data ?? 0} league(s) for due waivers and trades` };
      }),
    );

  switch (job) {
    case "players":
      await players();
      break;
    case "schedule":
      await schedule();
      break;
    case "stats":
      await stats();
      await score();
      break;
    case "projections":
      await projections();
      break;
    case "gameday":
      // Frequent on game days: game status and final scores. Free box scores
      // only update overnight; a live provider (supportsLive) refreshes stats here.
      await schedule();
      if (providers.stats.supportsLive) await stats();
      // Freezes lineups at the first kickoff and keeps projected totals fresh.
      await score();
      await tick();
      break;
    case "score":
      await score();
      break;
    case "tick":
      await tick();
      break;
    case "all":
      await players();
      await schedule();
      await stats();
      await projections();
      await score();
      await tick();
      break;
  }
  return results;
}
