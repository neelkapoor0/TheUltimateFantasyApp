import { Suspense } from "react";
import type { Metadata } from "next";
import { leagueCopy } from "@/copy/leagues";
import { listMyLeagues } from "@/server/leagues";
import { Authed } from "@/components/shell/authed";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { LeagueCard } from "@/components/leagues/league-card";
import { ButtonLink } from "@/components/ui/button";

export const metadata: Metadata = { title: "Leagues" };

export default function LeaguesPage() {
  return (
    <div className="space-y-6">
      <h1 className="font-display text-[2rem] font-bold uppercase leading-none tracking-tight">{leagueCopy.list.title}</h1>
      <div className="grid grid-cols-2 gap-3">
        <ButtonLink href="/leagues/new">{leagueCopy.list.create}</ButtonLink>
        <ButtonLink href="/leagues/join" variant="secondary">
          {leagueCopy.list.join}
        </ButtonLink>
      </div>
      <Suspense fallback={<PageSkeleton />}>
        <Authed>
          {async (user) => {
            const leagues = await listMyLeagues(user.id);
            if (leagues.length === 0) return <p className="py-8 text-center text-muted">{leagueCopy.list.empty}</p>;
            return (
              <ul className="space-y-3">
                {leagues.map((league) => (
                  <li key={league.id}>
                    <LeagueCard league={league} />
                  </li>
                ))}
              </ul>
            );
          }}
        </Authed>
      </Suspense>
    </div>
  );
}
