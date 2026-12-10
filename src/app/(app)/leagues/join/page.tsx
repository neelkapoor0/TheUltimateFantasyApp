import { Suspense } from "react";
import type { Metadata } from "next";
import { leagueCopy } from "@/copy/leagues";
import { Authed } from "@/components/shell/authed";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { JoinForm } from "@/components/leagues/join-form";
import { Card } from "@/components/ui/card";

export const metadata: Metadata = { title: "Join a league" };

export default function JoinLeaguePage() {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="font-display text-[2rem] font-bold uppercase leading-none tracking-tight">{leagueCopy.join.title}</h1>
        <p className="text-muted">{leagueCopy.join.subtitle}</p>
      </div>
      <Suspense fallback={<PageSkeleton />}>
        <Authed>
          {() => (
            <Card>
              <JoinForm />
            </Card>
          )}
        </Authed>
      </Suspense>
    </div>
  );
}
