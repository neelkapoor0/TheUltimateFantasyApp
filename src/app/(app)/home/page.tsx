import { Suspense } from "react";
import type { Metadata } from "next";
import { copy, fill } from "@/copy/en";
import { leagueCopy } from "@/copy/leagues";
import { getBranding } from "@/server/branding";
import { bugFor, recordMap, tickerItems, type Bug } from "@/server/broadcast";
import { getLeague, listMyLeagues, type LeagueSummary } from "@/server/leagues";
import { getStandings, getWeekView } from "@/server/matchups";
import type { CurrentUser } from "@/server/auth";
import { Authed } from "@/components/shell/authed";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { InstallPrompt } from "@/components/pwa/install-prompt";
import { Avatar } from "@/components/ui/avatar";
import { Card } from "@/components/ui/card";
import { ButtonLink } from "@/components/ui/button";
import { LeagueCard } from "@/components/leagues/league-card";
import { ScoreBug } from "@/components/broadcast/score-bug";
import { Ticker, type TickerItem } from "@/components/broadcast/ticker";
import { ForYou } from "@/components/insights/for-you";
import { checkupCard, forYouFeed, type FeedCard } from "@/server/insights";
import { picksFeedCard } from "@/server/picks";
import type { Branding } from "@/lib/branding";

export const metadata: Metadata = { title: "Home" };

interface GameDayLeague {
  league: LeagueSummary;
  week: number;
  mine: Bug | null;
  ticker: TickerItem[];
  feed: FeedCard[];
}

/** This week's matchups in every league where the season is underway. */
async function gameDay(user: CurrentUser, leagues: LeagueSummary[], branding: Branding): Promise<GameDayLeague[]> {
  const live = leagues.filter((l) => (l.phase === "regular" || l.phase === "playoffs") && l.myTeam);
  return Promise.all(
    live.map(async (summary) => {
      const league = await getLeague(summary.id, user);
      const [view, standings, feed, picks] = await Promise.all([
        getWeekView(league),
        getStandings(league),
        forYouFeed(league),
        picksFeedCard(league, branding.currencyName, branding.coinPicksEnabled),
      ]);
      const records = recordMap(standings.rows);
      const bugs = view.matchups.map((m) => bugFor(league, view, m, records));
      return { league: summary, week: view.week, mine: bugs.find((b) => b.mine) ?? null, ticker: tickerItems(bugs, live.length > 1 ? summary.name : undefined), feed: [checkupCard(league, view), picks, ...feed].filter((x): x is FeedCard => x !== null) };
    }),
  );
}

export default async function HomePage() {
  const branding = await getBranding();
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Authed>
        {async (user) => {
          const leagues = (await listMyLeagues(user.id)).filter((l) => l.status === "active");
          const games = await gameDay(user, leagues, branding);
          const drafting = leagues.filter((l) => l.phase === "predraft" || l.phase === "drafting");
          return (
            <div className="space-y-6">
              <div className="flex items-center gap-3">
                <Avatar emoji={user.profile.avatar_emoji} color={user.profile.avatar_color} size={52} />
                <div className="min-w-0">
                  <p className="chyron text-accent">{copy.home.kicker}</p>
                  <h1 className="truncate font-display text-[2rem] font-bold uppercase leading-none tracking-tight">
                    {fill(copy.home.greeting, { name: (user.profile.display_name ?? "").split(" ")[0] })}
                  </h1>
                </div>
              </div>

              {games.length > 0 ? (
                <section className="space-y-3" aria-label={copy.home.gameDay}>
                  <Ticker items={games.flatMap((g) => g.ticker)} />
                  {games.map((g) =>
                    g.mine ? (
                      <ScoreBug
                        key={g.league.id}
                        size="lg"
                        home={g.mine.home}
                        away={g.mine.away}
                        status={g.mine.status}
                        kicker={`${g.league.name} · ${fill(copy.home.gameDayKicker, { week: String(g.week) })}`}
                        line={g.mine.line}
                        href={`/leagues/${g.league.id}/matchup?week=${g.week}`}
                      />
                    ) : null,
                  )}
                </section>
              ) : null}

              <ForYou cards={interleave(games.map((g) => g.feed))} />

              {drafting.map((l) => (
                <Card key={l.id} className="relative overflow-hidden">
                  <div aria-hidden className="stripes absolute inset-0" />
                  <div className="relative space-y-2">
                    <p className="chyron text-accent">{l.name}</p>
                    <h2 className="font-display text-2xl font-bold uppercase">{copy.home.draftSoon}</h2>
                    <p className="text-sm text-muted">{copy.home.draftSoonBody}</p>
                    <ButtonLink href={`/leagues/${l.id}/draft`} size="sm">
                      {copy.home.toDraft}
                    </ButtonLink>
                  </div>
                </Card>
              ))}

              <InstallPrompt appName={branding.appName} />

              {leagues.length > 0 ? (
                <section className="space-y-3">
                  <h2 className="font-display text-lg font-semibold uppercase tracking-wide">{leagueCopy.list.title}</h2>
                  <ul className="space-y-3">
                    {leagues.map((league) => (
                      <li key={league.id}>
                        <LeagueCard league={league} />
                      </li>
                    ))}
                  </ul>
                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <ButtonLink href="/leagues/new" variant="secondary" size="sm">
                      {leagueCopy.list.create}
                    </ButtonLink>
                    <ButtonLink href="/leagues/join" variant="secondary" size="sm">
                      {leagueCopy.list.join}
                    </ButtonLink>
                  </div>
                </section>
              ) : (
                <Card className="relative space-y-3 overflow-hidden text-center">
                  <div aria-hidden className="stripes absolute inset-0" />
                  <p className="relative text-6xl" aria-hidden>
                    🏟️
                  </p>
                  <h2 className="relative font-display text-2xl font-bold uppercase">{copy.home.emptyTitle}</h2>
                  <p className="relative text-muted">{copy.home.emptyBody}</p>
                  <ButtonLink href="/leagues/new" className="relative w-full">
                    {copy.home.createLeague}
                  </ButtonLink>
                  <ButtonLink href="/leagues/join" variant="secondary" className="relative w-full">
                    {leagueCopy.list.join}
                  </ButtonLink>
                </Card>
              )}
            </div>
          );
        }}
      </Authed>
    </Suspense>
  );
}

/** One card from each league in turn, so one league doesn't bury the rest. */
function interleave<T>(lists: T[][]): T[] {
  const out: T[] = [];
  for (let i = 0; lists.some((l) => i < l.length); i++) for (const l of lists) if (i < l.length) out.push(l[i]);
  return out;
}
