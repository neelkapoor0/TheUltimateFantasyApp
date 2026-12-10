import type { PlayerWeekScore } from "@/domain/matchup";

/** "vs BUF · Sun 1:00 PM", "@ KC · Final", "Bye" — formatted in the league's time zone. */
export function gameDetail(p: Pick<PlayerWeekScore, "game" | "opponent" | "isHome" | "kickoff" | "done">, timeZone: string): string {
  if (p.game === "bye" || !p.opponent) return "Bye";
  const where = `${p.isHome ? "vs" : "@"} ${p.opponent}`;
  if (p.game === "final") return `${where} · ${p.done ? "Final" : "Final, stats pending"}`;
  if (p.game === "in_progress") return `${where} · Live`;
  if (!p.kickoff) return where;
  const when = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", hour: "numeric", minute: "2-digit" }).format(new Date(p.kickoff));
  return `${where} · ${when}`;
}
