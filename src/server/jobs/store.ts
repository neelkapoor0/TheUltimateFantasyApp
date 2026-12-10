import type { StatLine } from "@/domain/scoring/engine";
import type { Position } from "@/domain/settings/schema";
import type { GameRecord, PlayerRecord, TrendingRecord } from "@/providers/types";
import type { SeasonTotal } from "@/domain/stats/season";
import type { DefenseAllowed, Vibes } from "@/domain/insights/player";
import type { RankFlavor, RankRow } from "@/domain/rankings";

/** Everything the NFL sync jobs need from storage. */
export interface StoredStat {
  playerId: string;
  gameId: string;
  season: number;
  week: number;
  team: string | null;
  opponent: string | null;
  stats: StatLine;
  isFinal: boolean;
  source: string;
}

export interface StoredPlayer {
  id: string;
  position: Position;
  team: string | null;
  injuryStatus: string | null;
  active: boolean;
}

export interface SyncState {
  status: "running" | "ok" | "error";
  message?: string | null;
  details?: Record<string, unknown>;
}

export interface NflStore {
  upsertPlayers(rows: PlayerRecord[]): Promise<void>;
  listPlayers(): Promise<StoredPlayer[]>;
  playerIdsByGsis(gsisIds: string[]): Promise<Map<string, string>>;
  upsertGames(rows: GameRecord[]): Promise<void>;
  listGames(season: number): Promise<GameRecord[]>;
  upsertStats(rows: StoredStat[]): Promise<void>;
  listStats(season: number): Promise<StoredStat[]>;
  upsertProjections(rows: Array<{ playerId: string; season: number; week: number; stats: StatLine; pprPoints?: number }>): Promise<void>;
  /** Replace a season's totals (players without games that season are removed). */
  replaceSeasonTotals(season: number, rows: SeasonTotal[]): Promise<void>;
  /** One week's in-house projections, by player. */
  listProjections(season: number, week: number): Promise<Map<string, StatLine>>;
  /** Replace a season's fantasy rankings (every flavor given). */
  replaceRanks(season: number, rows: Array<RankRow & { flavor: RankFlavor; vibes?: Vibes | null }>): Promise<void>;
  /** Replace a season's points-allowed-by-position defense ranks (every flavor given). */
  replaceDefenseRanks(season: number, rows: Array<DefenseAllowed & { flavor: RankFlavor }>): Promise<void>;
  /** Replace the trending lists (kinds given are replaced whole). */
  replaceTrending(rows: TrendingRecord[], kinds: Array<"add" | "drop">): Promise<void>;
  setSyncState(job: string, state: SyncState): Promise<void>;
}

// ---------------------------------------------------------------------------
// League scoring
// ---------------------------------------------------------------------------

export interface StoredSettingsChange {
  section: string;
  applyMode: "immediate" | "forward" | "recalculate";
  effectiveWeek: number | null;
  changedAt: string;
  previous: unknown;
}

export interface ScoringSeason {
  seasonId: string;
  nflSeason: number;
  settings: unknown;
  history: StoredSettingsChange[];
}

export interface StoredMatchup {
  id: string;
  week: number;
  kind: "regular" | "playoff" | "consolation";
  homeTeamId: string;
  awayTeamId: string | null;
  homePoints: number;
  awayPoints: number;
  homeProjected: number;
  awayProjected: number;
  isFinal: boolean;
}

export interface StoredWeekPlayer {
  position: Position;
  team: string | null;
  injuryStatus: string | null;
}

/** What it takes to score a week. Readable by league members (pages) and the job. */
export interface WeekReader {
  listMatchups(seasonId: string): Promise<StoredMatchup[]>;
  seasonLineups(seasonId: string, week: number): Promise<Array<{ teamId: string; playerId: string; slot: string }>>;
  playersByIds(ids: string[]): Promise<Map<string, StoredWeekPlayer>>;
  weekGames(season: number, week: number): Promise<GameRecord[]>;
  weekStats(season: number, week: number): Promise<StoredStat[]>;
  weekProjections(season: number, week: number): Promise<Map<string, StatLine>>;
}

/** The scoring job's extra powers (service role only). */
export interface LeagueStore extends WeekReader {
  listScoringSeasons(nflSeason: number): Promise<ScoringSeason[]>;
  freezeLineups(seasonId: string, week: number): Promise<void>;
  saveWeekScores(seasonId: string, week: number, teams: SavedTeamScore[], final: boolean): Promise<void>;
}

export interface SavedTeamScore {
  team_id: string;
  points: number;
  projected: number;
  bench_points: number;
  optimal_points: number;
  players: Array<{ player_id: string; slot: string; points: number; projected: number }>;
}
