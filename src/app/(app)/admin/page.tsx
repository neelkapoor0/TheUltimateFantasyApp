import { Suspense } from "react";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { copy } from "@/copy/en";
import { publicEnv } from "@/lib/env";
import type { InstanceSettingsRow } from "@/lib/branding";
import { createClient } from "@/lib/supabase/server";
import { Authed } from "@/components/shell/authed";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { AdminForm } from "@/components/profile/admin-form";
import { Card, CardTitle } from "@/components/ui/card";
import { ActionButton } from "@/components/leagues/action-form";
import { syncNflNow } from "@/server/actions/admin";
import { describeJobs } from "@/server/jobs/staleness";

export const metadata: Metadata = { title: "Instance settings" };

// The sync button runs the full pipeline (a minute or so).
export const maxDuration = 300;

export default function AdminPage() {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="font-display text-[2rem] font-bold uppercase leading-none tracking-tight">{copy.admin.title}</h1>
        <p className="text-sm text-muted">{copy.admin.subtitle}</p>
      </div>
      <Suspense fallback={<PageSkeleton />}>
        <Authed>
          {async (user) => {
            if (!user.isAdmin) redirect("/home");
            const supabase = await createClient();
            const [{ data }, { data: jobs }] = await Promise.all([
              supabase
                .from("instance_settings")
                .select("app_name, logo_url, accent_color, currency_name, coin_picks_enabled, ai_enabled, photo_uploads_enabled")
                .maybeSingle<InstanceSettingsRow>(),
              supabase.from("provider_sync_state").select("job, status, message, last_success_at, last_started_at").order("job"),
            ]);
            const described = describeJobs((jobs ?? []) as Array<{ job: string; status: string; message: string | null; last_success_at: string | null }>);
            return (
              <div className="space-y-6">
              <Card className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <CardTitle>{copy.admin.dataSync}</CardTitle>
                  <ActionButton action={syncNflNow} fields={{ job: "all" }} label="Sync NFL data now" pendingLabel="Syncing… (about a minute)" variant="primary" showSuccess />
                </div>
                {described.length === 0 ? (
                  <p className="text-sm text-muted">{copy.admin.dataSyncEmpty}</p>
                ) : (
                  <ul className="space-y-3">
                    {described.map((j) => {
                      const { stale } = j;
                      return (
                        <li key={j.job} className="space-y-0.5">
                          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                            <span aria-hidden className={j.status === "ok" && !stale ? "text-success" : j.status === "error" ? "text-danger" : "text-warning"}>
                              ●
                            </span>
                            <span className="capitalize">{j.job}</span>
                            <span className="font-normal text-muted">updated {j.age}</span>
                            {stale ? <span className="rounded bg-warning/20 px-1.5 text-[10px] font-bold uppercase text-warning">Stale</span> : null}
                            {j.status === "error" ? <span className="rounded bg-danger/20 px-1.5 text-[10px] font-bold uppercase text-danger">Last run failed</span> : null}
                          </p>
                          {j.message ? <p className="text-xs text-muted">{j.message}</p> : null}
                        </li>
                      );
                    })}
                  </ul>
                )}
                <p className="text-xs text-faint">
                  Scheduled jobs keep this fresh once the app is deployed. In local development, use this button (or <code>pnpm sync:nfl all</code>).
                </p>
              </Card>
              <Card>
                <AdminForm
                  initial={{
                    appName: data?.app_name ?? "",
                    accentColor: data?.accent_color ?? "",
                    logoUrl: data?.logo_url ?? "",
                    currencyName: data?.currency_name ?? "",
                    coinPicksEnabled: data?.coin_picks_enabled ?? true,
                    aiEnabled: data?.ai_enabled ?? true,
                    photoUploadsEnabled: data?.photo_uploads_enabled ?? false,
                    defaults: {
                      appName: publicEnv.appName,
                      accentColor: publicEnv.appAccent,
                      currencyName: publicEnv.currencyName,
                    },
                  }}
                />
              </Card>
              </div>
            );
          }}
        </Authed>
      </Suspense>
    </div>
  );
}
