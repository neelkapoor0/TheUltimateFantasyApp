/**
 * Run the NFL data jobs by hand (the same code pg_cron triggers).
 *
 *   pnpm sync:nfl all                       # players, schedule, stats, projections, league scores
 *   pnpm sync:nfl score --week 3            # rescore week 3 in every league (even if final)
 *   pnpm sync:nfl stats --season 2026 --week 14
 *   pnpm sync:nfl stats --weeks 1-14          # refetch a range (backfill / corrections)
 *   STATS_PROVIDER=fixture pnpm sync:nfl all  # synthetic data, no network
 *
 * Reads NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY from .env.local.
 */
import { createClient } from "@supabase/supabase-js";
import { seasonForDate } from "@/domain/nfl/calendar";
import { JOB_NAMES, runJobs, type JobName } from "@/server/jobs/run";

function arg(name: string): number | undefined {
  const i = process.argv.indexOf(`--${name}`);
  const v = i > 0 ? Number(process.argv[i + 1]) : NaN;
  return Number.isFinite(v) ? v : undefined;
}

/** "--weeks 1-14" or "--weeks 3,5,7". */
function weeksArg(): number[] | undefined {
  const i = process.argv.indexOf("--weeks");
  if (i < 0) return undefined;
  const raw = process.argv[i + 1] ?? "";
  const out = new Set<number>();
  for (const part of raw.split(",")) {
    const [a, b] = part.split("-").map(Number);
    if (!Number.isInteger(a)) continue;
    for (let w = a; w <= (Number.isInteger(b) ? b : a); w++) out.add(w);
  }
  return out.size ? [...out].sort((x, y) => x - y) : undefined;
}

async function main() {
  const job = process.argv[2] as JobName | undefined;
  if (!job || !JOB_NAMES.includes(job)) {
    console.log(`Usage: pnpm sync:nfl <${JOB_NAMES.join("|")}> [--season YYYY] [--week N | --weeks 1-14]`);
    process.exit(job ? 1 : 0);
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    console.error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY (in .env.local).");
    process.exit(1);
  }
  const season = arg("season") ?? seasonForDate(new Date());
  const week = arg("week");
  const weeks = weeksArg() ?? (week ? [week] : undefined);
  const db = createClient(url, key, { auth: { persistSession: false } });
  console.log(`Provider: ${process.env.STATS_PROVIDER ?? "free"} · season ${season}${weeks ? ` · weeks ${weeks.join(",")}` : ""}`);

  const results = await runJobs(db, job, { season, weeks });
  for (const r of results) console.log(`${r.ok ? "✓" : "✗"} ${r.job}: ${r.message}`);
  process.exit(results.every((r) => r.ok) ? 0 : 1);
}

main();
