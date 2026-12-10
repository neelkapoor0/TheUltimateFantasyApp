import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isAuthorizedJobRequest } from "@/server/jobs/auth";
import { JOB_NAMES, runJobs, type JobName } from "@/server/jobs/run";

export const maxDuration = 300;

async function handle(request: NextRequest, ctx: RouteContext<"/api/jobs/[job]">) {
  if (!isAuthorizedJobRequest(request.headers.get("authorization"))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { job } = await ctx.params;
  if (!JOB_NAMES.includes(job as JobName)) return NextResponse.json({ error: "unknown job" }, { status: 404 });

  const params = request.nextUrl.searchParams;
  const season = Number(params.get("season")) || undefined;
  const week = Number(params.get("week")) || undefined;
  const results = await runJobs(createAdminClient(), job as JobName, { season, weeks: week ? [week] : undefined });

  const ok = results.every((r) => r.ok);
  return NextResponse.json({ ok, results }, { status: ok ? 200 : 500 });
}

export const GET = handle;
export const POST = handle;
