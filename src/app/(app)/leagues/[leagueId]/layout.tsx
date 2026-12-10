import { Suspense } from "react";
import { leagueCopy } from "@/copy/leagues";
import { seasonCopy } from "@/copy/season";
import { txCopy } from "@/copy/transactions";
import { draftCopy } from "@/copy/draft";
import { insightsCopy } from "@/copy/insights";
import { picksCopy } from "@/copy/picks";
import { requireOnboardedUser } from "@/server/auth";
import { getLeague, listMyLeagues } from "@/server/leagues";
import { LeagueSwitcher } from "@/components/leagues/league-switcher";
import { LeagueTabs } from "@/components/leagues/league-tabs";

export default function LeagueLayout({ children, params }: LayoutProps<"/leagues/[leagueId]">) {
  return (
    <div className="space-y-6">
      <Suspense fallback={<div className="h-20 animate-pulse rounded-2xl bg-surface" />}>
        <LeagueHeader params={params} />
      </Suspense>
      {children}
    </div>
  );
}

async function LeagueHeader({ params }: { params: Promise<{ leagueId: string }> }) {
  const { leagueId } = await params;
  const user = await requireOnboardedUser();
  const [league, leagues] = await Promise.all([getLeague(leagueId, user), listMyLeagues(user.id)]);
  const base = `/leagues/${league.id}`;
  return (
    <header className="space-y-4">
      <div className="space-y-1">
        <LeagueSwitcher current={league} leagues={leagues} />
        <p className="text-sm text-muted">
          {league.season} · {leagueCopy.phases[league.phase]} · {leagueCopy.roles[league.myRole]}
        </p>
      </div>
      {league.status === "archived" ? (
        <p className="rounded-2xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm font-medium text-warning">
          {leagueCopy.home.archivedBanner}
        </p>
      ) : null}
      <LeagueTabs
        tabs={[
          { href: base, label: leagueCopy.home.tab, exact: true },
          { href: `${base}/lineup`, label: seasonCopy.tabs.team },
          { href: `${base}/matchup`, label: seasonCopy.tabs.matchup },
          { href: `${base}/players`, label: txCopy.tabs.players },
          { href: `${base}/picks`, label: picksCopy.tab },
          { href: `${base}/trades`, label: txCopy.tabs.trades },
          { href: `${base}/draft`, label: draftCopy.tab },
          { href: `${base}/standings`, label: seasonCopy.tabs.standings },
          { href: `${base}/stats`, label: insightsCopy.tab },
          { href: `${base}/members`, label: leagueCopy.home.members },
          { href: `${base}/settings`, label: leagueCopy.home.settings },
        ]}
      />
    </header>
  );
}
