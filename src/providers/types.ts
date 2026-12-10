import type { StatLine } from "@/domain/scoring/engine";
import type { Position } from "@/domain/settings/schema";

/**
 * Provider-neutral records. Every adapter maps its source into these shapes
 * and our own stat keys; nothing downstream knows which provider ran.
 */

export interface PlayerRecord {
  id: string;
  fullName: string;
  firstName: string | null;
  lastName: string | null;
  position: Position;
  team: string | null;
  jerseyNumber: number | null;
  status: string | null;
  injuryStatus: string | null;
  injuryBodyPart: string | null;
  injuryNotes: string | null;
  age: number | null;
  yearsExp: number | null;
  college: string | null;
  searchRank: number | null;
  active: boolean;
  gsisId: string | null;
  providerIds: Record<string, string>;
}

export interface GameRecord {
  id: string;
  season: number;
  week: number;
  seasonType: "REG" | "POST";
  homeTeam: string;
  awayTeam: string;
  kickoff: string; // ISO, UTC
  status: "scheduled" | "in_progress" | "final";
  homeScore: number | null;
  awayScore: number | null;
}

/** One player's (or team defense's) stats in one game. */
export interface StatLineRecord {
  /** How to find the player: our id directly, or a gsis id to look up. */
  ref: { id?: string; gsis?: string };
  name?: string;
  gameId: string;
  season: number;
  week: number;
  team: string | null;
  opponent: string | null;
  stats: StatLine;
  isFinal: boolean;
}

/** One player on a "most added" or "most dropped" list. */
export interface TrendingRecord {
  kind: "add" | "drop";
  playerId: string;
  /** How many adds (or drops) in the lookback window. */
  count: number;
  /** 1 = most. */
  rank: number;
}

export interface PlayerSource {
  readonly name: string;
  fetchPlayers(): Promise<PlayerRecord[]>;
  /** Optional: who's being added and dropped right now, across the source's users. */
  fetchTrending?(kind: "add" | "drop"): Promise<TrendingRecord[]>;
}

export interface ScheduleSource {
  readonly name: string;
  fetchGames(season: number): Promise<GameRecord[]>;
}

export interface StatsSource {
  readonly name: string;
  /** True when stats update during games (paid providers), not just overnight. */
  readonly supportsLive: boolean;
  fetchWeekStats(season: number, week: number, games: GameRecord[]): Promise<StatLineRecord[]>;
}

export class ProviderError extends Error {
  constructor(provider: string, message: string) {
    super(`[${provider}] ${message}`);
  }
}

/** fetch with a timeout and a polite, generic user agent. */
export async function fetchText(url: string, provider: string, timeoutMs = 60_000): Promise<string> {
  const res = await fetch(url, {
    headers: { "user-agent": "fantasy-league-open-source (+https://github.com)" },
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  if (!res.ok) throw new ProviderError(provider, `${res.status} ${res.statusText} for ${url}`);
  return res.text();
}
