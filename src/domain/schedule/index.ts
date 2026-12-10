import { NFL_WEEKS, playoffWeeks, type LeagueSettings } from "@/domain/settings/schema";

/**
 * Regular-season schedule: a round robin (circle method). With an odd number
 * of teams, one team has a bye each week. Cycles repeat until the regular
 * season is full, flipping home and away on each repeat.
 */

export interface ScheduledMatchup {
  week: number;
  home: string;
  away: string | null; // null = bye
}

export function roundRobin(teamIds: string[], weeks: number, seed = 1): ScheduledMatchup[] {
  if (teamIds.length < 2) return [];
  const teams = shuffle([...teamIds], seed);
  const list: Array<string | null> = teams.length % 2 === 0 ? teams : [...teams, null];
  const n = list.length;
  const rounds: Array<Array<[string | null, string | null]>> = [];
  const rot = list.slice();
  for (let r = 0; r < n - 1; r++) {
    const pairs: Array<[string | null, string | null]> = [];
    for (let i = 0; i < n / 2; i++) {
      const a = rot[i];
      const b = rot[n - 1 - i];
      // Alternate home/away so nobody is always home.
      pairs.push(r % 2 === 0 ? [a, b] : [b, a]);
    }
    rounds.push(pairs);
    // Keep the first fixed, rotate the rest.
    rot.splice(1, 0, rot.pop()!);
  }

  const out: ScheduledMatchup[] = [];
  for (let w = 0; w < weeks; w++) {
    const cycle = Math.floor(w / rounds.length);
    for (const [x, y] of rounds[w % rounds.length]) {
      let home = cycle % 2 === 0 ? x : y;
      let away = cycle % 2 === 0 ? y : x;
      if (home === null) {
        home = away;
        away = null;
      }
      if (home !== null) out.push({ week: w + 1, home, away });
    }
  }
  return out;
}

/** Deterministic Fisher-Yates with a seeded PRNG. */
export function shuffle<T>(items: T[], seed: number): T[] {
  let a = seed >>> 0 || 1;
  const rand = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

/**
 * Which NFL weeks the regular season may start in: not before the current
 * week (past weeks would be scored as empty lineups), and early enough that
 * the regular season plus playoffs finish by week 18. `last < first` means
 * it doesn't fit; shorten the regular season.
 */
export function startWeekRange(settings: Pick<LeagueSettings, "schedule">, currentWeek: number): { first: number; last: number } {
  const { regularSeasonWeeks, playoffTeams, weeksPerPlayoffRound } = settings.schedule;
  const span = regularSeasonWeeks + playoffWeeks(playoffTeams, weeksPerPlayoffRound);
  return { first: Math.max(1, currentWeek), last: NFL_WEEKS - span + 1 };
}
