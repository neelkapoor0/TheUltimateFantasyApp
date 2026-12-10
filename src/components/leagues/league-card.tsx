import Link from "next/link";
import { fill } from "@/copy/en";
import { leagueCopy } from "@/copy/leagues";
import type { LeagueSummary } from "@/server/leagues";
import { TeamLogo } from "./team-logo";

export function LeagueCard({ league }: { league: LeagueSummary }) {
  return (
    <Link
      href={`/leagues/${league.id}`}
      className="flex items-center gap-4 rounded-[var(--radius-card)] border border-line bg-surface p-4 transition hover:bg-surface-2 active:scale-[0.99]"
    >
      {league.myTeam ? (
        <TeamLogo emoji={league.myTeam.logo_emoji} color={league.myTeam.logo_color} size={48} label={league.myTeam.name} />
      ) : (
        <TeamLogo emoji="🏟️" color="#1f2937" size={48} />
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-display text-lg font-bold">{league.name}</span>
        <span className="block truncate text-sm text-muted">
          {league.myTeam?.name ?? leagueCopy.list.noTeam}
          {" · "}
          {fill(leagueCopy.list.teams, { count: String(league.teamCount) })}
        </span>
      </span>
      <span className="shrink-0 text-right text-xs font-semibold text-faint">
        {league.status === "archived" ? leagueCopy.list.archived : league.phase ? leagueCopy.phases[league.phase] : null}
        {league.role !== "manager" ? <span className="block text-accent">{leagueCopy.roles[league.role]}</span> : null}
      </span>
    </Link>
  );
}
