import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { fill } from "@/copy/en";
import { leagueCopy } from "@/copy/leagues";
import { seasonCopy } from "@/copy/season";
import { startWeekRange } from "@/domain/schedule";
import { createClient } from "@/lib/supabase/server";
import { publicEnv } from "@/lib/env";
import { requireOnboardedUser } from "@/server/auth";
import { getLeague, listInvites, type TeamWithManagers } from "@/server/leagues";
import { createInvite } from "@/server/actions/leagues";
import { getStandings, getWeekView, leagueCurrentWeek } from "@/server/matchups";
import { bugFor, moveSentence, moveTickerItems, recordMap, tickerItems } from "@/server/broadcast";
import { recentMoves } from "@/server/transactions";
import { reactionsFor } from "@/server/reactions";
import { Reactions } from "@/components/social/reactions";
import { txCopy } from "@/copy/transactions";
import { ScoreBug } from "@/components/broadcast/score-bug";
import { Ticker } from "@/components/broadcast/ticker";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { ActionButton } from "@/components/leagues/action-form";
import { InviteLink } from "@/components/leagues/invite-link";
import { SeasonSetup } from "@/components/season/season-setup";
import { TeamLogo } from "@/components/leagues/team-logo";
import { Avatar } from "@/components/ui/avatar";
import { buttonClasses } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = { title: "League" };

export default function LeagueHomePage({ params }: PageProps<"/leagues/[leagueId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <LeagueHome params={params} />
    </Suspense>
  );
}

async function LeagueHome({ params }: { params: Promise<{ leagueId: string }> }) {
  const { leagueId } = await params;
  const user = await requireOnboardedUser();
  const league = await getLeague(leagueId, user);
  const myTeam = league.teams.find((t) => t.id === league.myTeamId) ?? null;
  const openTeams = league.teams.filter((t) => t.managers.length === 0).length;
  const active = league.status === "active";
  const invites = league.isAdmin && active ? await listInvites(league.id) : [];
  const startRange = startWeekRange(league.settings, await leagueCurrentWeek(league.seasonId));
  const inSeason = league.phase === "regular" || league.phase === "playoffs";
  const [view, standings, moves] = inSeason
    ? await Promise.all([getWeekView(league), getStandings(league), recentMoves(league.seasonId, 8)])
    : [null, null, []];
  const reactions = await reactionsFor("move", moves.map((m) => m.id), user.id);
  const teamName = (id: string) => league.teams.find((t) => t.id === id)?.name ?? "";
  const tz = user.profile.time_zone;
  const records = standings ? recordMap(standings.rows) : undefined;
  const bugs = view ? view.matchups.map((m) => bugFor(league, view, m, records)) : [];
  const myBug = bugs.find((b) => b.mine) ?? null;
  const shareInvite = invites.find((i) => i.team_id === null && i.max_uses === null && i.expires_at === null) ?? invites.find((i) => i.team_id === null);

  return (
    <div className="space-y-6">
      {view && bugs.length > 0 ? (
        <section className="space-y-3">
          <Ticker items={[...tickerItems(bugs), ...moveTickerItems(moves, teamName)]} />
          {myBug ? (
            <ScoreBug
              size="lg"
              home={myBug.home}
              away={myBug.away}
              status={myBug.status}
              kicker={`Week ${view.week} · Your matchup`}
              line={myBug.line}
              href={`/leagues/${league.id}/matchup?week=${view.week}`}
            />
          ) : null}
        </section>
      ) : null}

      <Card className="space-y-4">
        <p className="text-xs font-bold uppercase tracking-wider text-faint">{leagueCopy.home.yourTeam}</p>
        {myTeam ? (
          <div className="flex items-center gap-4">
            <TeamLogo emoji={myTeam.logo_emoji} color={myTeam.logo_color} size={64} label={myTeam.name} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-display text-2xl font-bold">{myTeam.name}</p>
              <p className="truncate text-sm text-muted">{myTeam.managers.map((m) => m.display_name).join(" & ")}</p>
            </div>
            {active ? (
              <Link href={`/leagues/${league.id}/teams/${myTeam.id}`} className={buttonClasses("secondary", "sm")}>
                {leagueCopy.home.editTeam}
              </Link>
            ) : null}
          </div>
        ) : (
          <p className="text-muted">{leagueCopy.home.noTeam}</p>
        )}
      </Card>

      {league.isAdmin && active && openTeams > 0 ? (
        <Card className="space-y-4">
          <div className="space-y-1">
            <CardTitle>{leagueCopy.home.inviteTitle}</CardTitle>
            <p className="text-sm text-muted">
              {leagueCopy.home.inviteBody} {fill(leagueCopy.home.openSpots, { count: String(openTeams) })}.
            </p>
          </div>
          {shareInvite ? (
            <InviteLink url={`${publicEnv.siteUrl}/invite/${shareInvite.code}`} code={shareInvite.code} leagueName={league.name} />
          ) : (
            <ActionButton action={createInvite} fields={{ leagueId: league.id }} label={leagueCopy.members.newInvite} variant="primary" size="md" className="w-full" />
          )}
        </Card>
      ) : null}

      {league.phase === "predraft" && active ? (
        <Card className="space-y-2 border-dashed">
          <CardTitle>{leagueCopy.home.setupTitle}</CardTitle>
          <p className="text-sm text-muted">{leagueCopy.home.setupBody}</p>
        </Card>
      ) : null}

      {league.isAdmin && active && (league.phase === "predraft" || league.phase === "drafting") ? (
        <Card className="space-y-3">
          <div className="space-y-1">
            <CardTitle>{seasonCopy.schedule.title}</CardTitle>
            <p className="text-sm text-muted">{seasonCopy.schedule.body}</p>
          </div>
          <SeasonSetup
            leagueId={league.id}
            seasonId={league.seasonId}
            regularSeasonWeeks={league.settings.schedule.regularSeasonWeeks}
            firstStartWeek={startRange.first}
            lastStartWeek={startRange.last}
            schedule={await scheduleSummary(league.seasonId)}
          />
        </Card>
      ) : null}

      {myTeam && (league.phase === "regular" || league.phase === "playoffs") ? (
        <div className="grid grid-cols-2 gap-3">
          <Link href={`/leagues/${league.id}/lineup`} className={buttonClasses("primary", "md")}>
            {seasonCopy.lineup.title}
          </Link>
          <Link href={`/leagues/${league.id}/matchup`} className={buttonClasses("secondary", "md")}>
            {seasonCopy.matchup.title}
          </Link>
        </div>
      ) : null}

      {inSeason ? (
        <Card className="space-y-3 p-4">
          <div className="flex items-baseline justify-between">
            <CardTitle>{txCopy.log.title}</CardTitle>
            <Link href={`/leagues/${league.id}/players`} className="text-xs font-semibold text-accent">
              {txCopy.tabs.players} →
            </Link>
          </div>
          {moves.length === 0 ? (
            <p className="text-sm text-muted">{txCopy.log.none}</p>
          ) : (
            <ul className="space-y-2">
              {moves.map((m) => (
                <li key={m.id} className="space-y-1.5 text-sm">
                  <div className="flex gap-2">
                    <span aria-hidden className="mt-1.5 inline-block h-2 w-2 shrink-0 -skew-x-12 bg-gold" />
                    <span className="min-w-0 flex-1">{moveSentence(m, teamName)}</span>
                    <time dateTime={m.createdAt} className="shrink-0 text-xs text-faint">
                      {new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short", day: "numeric" }).format(new Date(m.createdAt))}
                    </time>
                  </div>
                  <div className="pl-4">
                    <Reactions kind="move" targetId={m.id} counts={reactions.get(m.id)?.counts ?? {}} mine={reactions.get(m.id)?.mine ?? []} compact />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : null}

      <section className="space-y-3">
        <h2 className="font-display text-lg font-semibold uppercase tracking-wide">{standings ? seasonCopy.standings.title : leagueCopy.home.teams}</h2>
        <ul className="divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface/90 sheen">
          {(standings ? standings.rows.map((r) => league.teams.find((t) => t.id === r.teamId)!) : league.teams).map((team) => (
            <TeamRow key={team.id} leagueId={league.id} team={team} mine={team.id === league.myTeamId} record={records?.get(team.id)} />
          ))}
        </ul>
      </section>
    </div>
  );
}

async function scheduleSummary(seasonId: string) {
  const supabase = await createClient();
  const { data } = await supabase.from("matchups").select("week").eq("season_id", seasonId).eq("kind", "regular");
  if (!data || data.length === 0) return null;
  const weeks = data.map((m) => m.week as number);
  return { count: data.length, first: Math.min(...weeks), last: Math.max(...weeks) };
}

function TeamRow({ leagueId, team, mine, record }: { leagueId: string; team: TeamWithManagers; mine: boolean; record?: string }) {
  const open = team.managers.length === 0;
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <span className="w-5 text-right text-xs font-bold text-faint">{team.slot}</span>
      <TeamLogo emoji={open ? "➕" : team.logo_emoji} color={open ? "#1f2937" : team.logo_color} size={36} />
      <div className="min-w-0 flex-1">
        <p className={`truncate font-semibold ${open ? "text-muted" : ""}`}>
          {open ? leagueCopy.home.openTeam : <Link href={`/leagues/${leagueId}/teams/${team.id}`} className="hover:underline">{team.name}</Link>}
          {mine ? <span className="ml-2 text-xs font-bold text-accent">●</span> : null}
        </p>
        {!open ? (
          <p className="flex items-center gap-1 truncate text-xs text-muted">
            {team.managers.map((m) => (
              <span key={m.id} className="inline-flex items-center gap-1">
                <Avatar emoji={m.avatar_emoji} color={m.avatar_color} size={16} label={m.display_name ?? ""} />
                {m.display_name}
              </span>
            ))}
          </p>
        ) : null}
      </div>
      {record ? <span className="score text-lg text-muted">{record}</span> : null}
    </li>
  );
}
