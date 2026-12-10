import { Suspense } from "react";
import type { Metadata } from "next";
import { fill } from "@/copy/en";
import { seasonCopy } from "@/copy/season";
import { TIEBREAKER_LABELS } from "@/domain/settings/schema";
import { cn } from "@/lib/cn";
import { BroadcastTitle } from "@/components/broadcast/broadcast-title";
import { requireOnboardedUser } from "@/server/auth";
import { getLeague } from "@/server/leagues";
import { getStandings } from "@/server/matchups";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { TeamLogo } from "@/components/leagues/team-logo";
import { formatPoints } from "@/components/season/player-line";

export const metadata: Metadata = { title: "Standings" };

export default function StandingsPage({ params }: PageProps<"/leagues/[leagueId]/standings">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Standings params={params} />
    </Suspense>
  );
}

async function Standings({ params }: { params: Promise<{ leagueId: string }> }) {
  const { leagueId } = await params;
  const user = await requireOnboardedUser();
  const league = await getLeague(leagueId, user);
  const { rows, anyFinal } = await getStandings(league);
  const playoffTeams = league.settings.schedule.playoffTeams;
  const teamOf = (id: string) => league.teams.find((t) => t.id === id)!;

  return (
    <div className="space-y-4">
      <BroadcastTitle kicker={league.name} title={seasonCopy.standings.title} />
      {!anyFinal ? <p className="text-sm text-muted">{seasonCopy.standings.empty}</p> : null}
      <div className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface/90 sheen">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-[11px] font-bold uppercase tracking-wider text-faint">
              <th className="w-8 py-2 pl-3 text-right">#</th>
              <th className="py-2 pl-3">{seasonCopy.standings.team}</th>
              <th className="px-2 py-2 text-right">{seasonCopy.standings.record}</th>
              <th className="px-2 py-2 text-right">{seasonCopy.standings.pointsFor}</th>
              <th className="hidden px-2 py-2 text-right sm:table-cell">{seasonCopy.standings.pointsAgainst}</th>
              <th className="py-2 pr-3 text-right">{seasonCopy.standings.streak}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const team = teamOf(r.teamId);
              return (
                <tr
                  key={r.teamId}
                  className={cn(
                    "border-b border-line last:border-0",
                    r.teamId === league.myTeamId && "bg-accent/5",
                    r.rank === playoffTeams && "border-b-2 border-b-accent/40",
                  )}
                >
                  <td className={cn("score py-2.5 pl-3 text-right text-base", r.rank === 1 && anyFinal ? "text-gold" : r.rank <= playoffTeams ? "text-text" : "text-faint")}>{r.rank}</td>
                  <td className="py-2.5 pl-3">
                    <span className="flex min-w-0 items-center gap-2">
                      <TeamLogo emoji={team.logo_emoji} color={team.logo_color} size={24} label={team.name} />
                      <span className="truncate font-semibold">{team.name}</span>
                    </span>
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums">
                    {r.wins}-{r.losses}
                    {r.ties ? `-${r.ties}` : ""}
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums">{r.pointsFor.toFixed(1)}</td>
                  <td className="hidden px-2 py-2.5 text-right tabular-nums sm:table-cell">{formatPoints(r.pointsAgainst)}</td>
                  <td className={cn("py-2.5 pr-3 text-right font-semibold", r.streak.startsWith("W") ? "text-success" : "text-muted")}>
                    {streakFlame(r.streak)}
                    {r.streak}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted">
        {fill(seasonCopy.standings.tiebreakers, { list: league.settings.schedule.tiebreakers.map((t) => TIEBREAKER_LABELS[t]).join(", ") })}
      </p>
    </div>
  );
}

/** 🔥 for a win streak of three or more, 🧊 for a losing streak of three or more. */
function streakFlame(streak: string): string {
  const n = Number(streak.slice(1));
  if (n < 3) return "";
  return streak.startsWith("W") ? "🔥 " : streak.startsWith("L") ? "🧊 " : "";
}
