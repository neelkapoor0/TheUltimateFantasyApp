import { Suspense } from "react";
import type { Metadata } from "next";
import { seasonCopy } from "@/copy/season";
import { requireOnboardedUser } from "@/server/auth";
import { getLeague } from "@/server/leagues";
import { getStandings, getWeekView, pickWeek } from "@/server/matchups";
import { bugFor, recordMap, tickerItems } from "@/server/broadcast";
import { BroadcastTitle } from "@/components/broadcast/broadcast-title";
import { ScoreBug } from "@/components/broadcast/score-bug";
import { Ticker } from "@/components/broadcast/ticker";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { WeekNav } from "@/components/season/week-nav";
import { Card } from "@/components/ui/card";

export const metadata: Metadata = { title: "Scoreboard" };

export default function ScoreboardPage({ params, searchParams }: PageProps<"/leagues/[leagueId]/scoreboard">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Scoreboard params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Scoreboard({
  params,
  searchParams,
}: {
  params: Promise<{ leagueId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ leagueId }, query] = await Promise.all([params, searchParams]);
  const user = await requireOnboardedUser();
  const league = await getLeague(leagueId, user);
  const view = await getWeekView(league, pickWeek(query.week, 0) || undefined);
  const base = `/leagues/${league.id}`;

  if (view.weeks.length === 0) {
    return (
      <Card>
        <p className="text-muted">{seasonCopy.noSeasonYet}</p>
      </Card>
    );
  }

  const records = recordMap((await getStandings(league)).rows);
  const bugs = view.matchups.map((m) => bugFor(league, view, m, records)).sort((a, b) => Number(b.mine) - Number(a.mine));
  return (
    <div className="space-y-5">
      <BroadcastTitle kicker={`Week ${view.week}`} title={seasonCopy.matchup.scoreboard} />
      <WeekNav week={view.week} weeks={view.weeks} href={(w) => `${base}/scoreboard?week=${w}`} />
      {bugs.length === 0 ? (
        <Card>
          <p className="text-muted">{seasonCopy.matchup.noMatchup}</p>
        </Card>
      ) : (
        <>
          <Ticker items={tickerItems(bugs)} />
          <ul className="space-y-3">
            {bugs.map((b) => (
              <li key={b.id}>
                <ScoreBug
                  home={b.home}
                  away={b.away}
                  status={b.status}
                  kicker={b.mine ? "Your matchup" : undefined}
                  line={b.line}
                  href={`${base}/matchup?week=${view.week}&m=${b.id}`}
                  className={b.mine ? "border-accent/50" : undefined}
                />
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
