import { Suspense } from "react";
import type { Metadata } from "next";
import { leagueCopy } from "@/copy/leagues";
import { Authed } from "@/components/shell/authed";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { CreateLeagueForm } from "@/components/leagues/create-league-form";
import { Card } from "@/components/ui/card";

export const metadata: Metadata = { title: "Create a league" };

export default function NewLeaguePage() {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="font-display text-[2rem] font-bold uppercase leading-none tracking-tight">{leagueCopy.create.title}</h1>
        <p className="text-muted">{leagueCopy.create.subtitle}</p>
      </div>
      <Suspense fallback={<PageSkeleton />}>
        <Authed>
          {(user) => (
            <Card>
              <CreateLeagueForm defaultTimeZone={user.profile.time_zone} />
            </Card>
          )}
        </Authed>
      </Suspense>
    </div>
  );
}
