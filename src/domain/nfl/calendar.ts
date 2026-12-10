/** Where are we in the NFL season? Pure helpers over a list of games. */

export interface GameLike {
  season: number;
  week: number;
  kickoff: string;
  status: "scheduled" | "in_progress" | "final";
  homeTeam: string;
  awayTeam: string;
}

/**
 * The "current" week: the earliest week that still has an unfinished game.
 * Once every game is final, the last week. Null with no games.
 */
export function currentWeek(games: GameLike[]): number | null {
  if (games.length === 0) return null;
  const open = games.filter((g) => g.status !== "final").map((g) => g.week);
  if (open.length > 0) return Math.min(...open);
  return Math.max(...games.map((g) => g.week));
}

/** Weeks whose games are all final. */
export function finishedWeeks(games: GameLike[]): number[] {
  const byWeek = new Map<number, boolean>();
  for (const g of games) byWeek.set(g.week, (byWeek.get(g.week) ?? true) && g.status === "final");
  return [...byWeek.entries()].filter(([, done]) => done).map(([w]) => w).sort((a, b) => a - b);
}

/** Weeks with at least one game that has kicked off. */
export function startedWeeks(games: GameLike[], now: Date): number[] {
  const weeks = new Set(games.filter((g) => g.status !== "scheduled" || Date.parse(g.kickoff) <= now.getTime()).map((g) => g.week));
  return [...weeks].sort((a, b) => a - b);
}

export function opponentOf(games: GameLike[], team: string, week: number): string | null {
  const g = games.find((x) => x.week === week && (x.homeTeam === team || x.awayTeam === team));
  if (!g) return null;
  return g.homeTeam === team ? g.awayTeam : g.homeTeam;
}

/** True if a team has no game in a week that other teams play. */
export function isBye(games: GameLike[], team: string, week: number): boolean {
  const weekGames = games.filter((g) => g.week === week);
  return weekGames.length > 0 && !weekGames.some((g) => g.homeTeam === team || g.awayTeam === team);
}

/** The NFL season a date belongs to: September through early February. */
export function seasonForDate(date: Date): number {
  const y = date.getUTCFullYear();
  return date.getUTCMonth() + 1 >= 3 ? y : y - 1;
}
