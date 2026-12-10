import { fixtureProvider } from "./fixture";
import { fetchNflversePlayers, type NflversePlayer } from "./idmap";
import { nflverseSchedule, nflverseStats } from "./nflverse";
import { sleeperPlayers } from "./sleeper";
import type { PlayerSource, ScheduleSource, StatsSource } from "./types";

export * from "./types";

export interface Providers {
  players: PlayerSource;
  schedule: ScheduleSource;
  stats: StatsSource;
  /** Optional id bridge so box scores find players the player feed lacks gsis ids for. */
  idMap?: { name: string; fetch(): Promise<NflversePlayer[]> };
}

/**
 * Pick adapters from STATS_PROVIDER:
 *  - "free" (default): Sleeper players + nflverse schedule and stats
 *  - "fixture": synthetic data, no network (tests, demos, offline dev)
 *  - "tank01": reserved for the optional paid live adapter (milestone 6);
 *    until then it falls back to the free sources.
 */
export function getProviders(name: string = process.env.STATS_PROVIDER ?? "free", opts: { now?: () => Date } = {}): Providers {
  if (name === "fixture") {
    // The fixture's game statuses follow the clock, so replays can move it.
    const fx = fixtureProvider(opts.now);
    return { players: fx, schedule: fx, stats: fx };
  }
  return { players: sleeperPlayers, schedule: nflverseSchedule, stats: nflverseStats, idMap: { name: "nflverse", fetch: fetchNflversePlayers } };
}
