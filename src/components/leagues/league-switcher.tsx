import Link from "next/link";
import { leagueCopy } from "@/copy/leagues";
import type { LeagueSummary } from "@/server/leagues";
import { TeamLogo } from "./team-logo";

/** Tap the league name to jump to another league. Works without JavaScript. */
export function LeagueSwitcher({ current, leagues }: { current: { id: string; name: string }; leagues: LeagueSummary[] }) {
  const others = leagues.filter((l) => l.id !== current.id && l.status === "active");
  return (
    <details className="group relative">
      <summary className="flex cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
        <h1 className="truncate font-display text-2xl font-bold uppercase tracking-tight">{current.name}</h1>
        <svg aria-hidden className="h-5 w-5 shrink-0 text-muted transition group-open:rotate-180" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="m5 8 5 5 5-5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </summary>
      <div className="absolute left-0 right-0 z-30 mt-2 overflow-hidden rounded-2xl border border-line bg-surface-2 shadow-2xl">
        <ul className="max-h-72 overflow-y-auto py-1">
          {others.map((l) => (
            <li key={l.id}>
              <Link href={`/leagues/${l.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-3">
                <TeamLogo emoji={l.myTeam?.logo_emoji ?? "🏟️"} color={l.myTeam?.logo_color ?? "#1f2937"} size={32} />
                <span className="truncate font-semibold">{l.name}</span>
              </Link>
            </li>
          ))}
          <li>
            <Link href="/leagues" className="block px-4 py-3 text-sm font-semibold text-accent hover:bg-surface-3">
              {leagueCopy.list.title}
            </Link>
          </li>
        </ul>
      </div>
    </details>
  );
}
