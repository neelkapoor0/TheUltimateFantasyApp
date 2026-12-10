import { gamesWithStats, weekIsComplete } from "@/domain/matchup";
import { currentWeek, finishedWeeks, isBye, opponentOf, seasonForDate, startedWeeks } from "@/domain/nfl/calendar";
import { projectStats, opponentFactors, weightedAverage, type GameStats } from "@/domain/projections";
import { fantasyPoints, type StatLine } from "@/domain/scoring/engine";
import { defaultScoring } from "@/domain/settings/defaults";
import type { Position } from "@/domain/settings/schema";
import type { Providers } from "@/providers";
import { resolveGsisIds } from "@/providers/idmap";
import { seasonTotals } from "@/domain/stats/season";
import { defenseRanks, vibes, type DefenseAllowed, type Vibes } from "@/domain/insights/player";
import { RANK_FLAVORS, rankPlayers, type RankFlavor, type RankInput, type RankRow } from "@/domain/rankings";
import type { NflStore, StoredStat } from "./store";

export interface JobResult {
  job: string;
  ok: boolean;
  message: string;
  details?: Record<string, unknown>;
}

/** Runs a job and records its status for the admin page. Never throws. */
export async function runJob(store: NflStore, job: string, fn: () => Promise<{ message: string; details?: Record<string, unknown> }>): Promise<JobResult> {
  await store.setSyncState(job, { status: "running" }).catch(() => {});
  try {
    const { message, details } = await fn();
    await store.setSyncState(job, { status: "ok", message, details });
    return { job, ok: true, message, details };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[jobs] ${job} failed:`, message);
    await store.setSyncState(job, { status: "error", message: message.slice(0, 500) }).catch(() => {});
    return { job, ok: false, message };
  }
}

export async function syncPlayers(store: NflStore, providers: Providers, now: Date = new Date()) {
  let players = await providers.players.fetchPlayers();
  if (players.length < 32) throw new Error(`Only ${players.length} players returned; refusing to sync a partial list.`);
  const details: Record<string, unknown> = { count: players.length };
  let note = "";
  if (providers.idMap) {
    // Best effort: without the bridge, players keep the ids the feed gave.
    try {
      const resolved = resolveGsisIds(players, await providers.idMap.fetch(), seasonForDate(now));
      players = resolved.players;
      details.idMatches = resolved.counts;
      const linked = players.filter((p) => p.gsisId).length;
      note = ` ${linked} linked to box scores.`;
    } catch (error) {
      details.idMapError = error instanceof Error ? error.message : String(error);
      note = " (Player id bridge unavailable; box scores may miss some players.)";
    }
  }
  await store.upsertPlayers(players);
  // Best effort: who's being added and dropped across the source's users.
  const fetchTrending = providers.players.fetchTrending?.bind(providers.players);
  if (fetchTrending) {
    try {
      const known = new Set(players.map((p) => p.id));
      const lists = await Promise.all([fetchTrending("add"), fetchTrending("drop")]);
      const rows = lists.flat().filter((r) => known.has(r.playerId));
      await store.replaceTrending(rows, ["add", "drop"]);
      details.trending = rows.length;
    } catch (error) {
      details.trendingError = error instanceof Error ? error.message : String(error);
    }
  }
  return { message: `Synced ${players.length} players from ${providers.players.name}.${note}`, details };
}

export async function syncSchedule(store: NflStore, providers: Providers, season: number) {
  const games = await providers.schedule.fetchGames(season);
  await store.upsertGames(games);
  const final = games.filter((g) => g.status === "final").length;
  return { message: `Synced ${games.length} games for ${season} (${final} final).`, details: { season, count: games.length, final } };
}

/**
 * Pull box scores. By default: every week that has started and isn't fully
 * final in storage yet, so reruns are cheap and catch late corrections.
 */
export async function syncStats(store: NflStore, providers: Providers, season: number, weeks?: number[], now: Date = new Date()) {
  const games = await store.listGames(season);
  if (games.length === 0) return { message: `No ${season} games yet; run the schedule sync first.` };

  let targets = weeks;
  if (!targets) {
    // A week is done only when every game is final AND has its box score
    // (the same rule the scorer uses), so a Monday night game whose stats
    // publish a day later still gets fetched.
    const existing = await store.listStats(season);
    const done = new Set(
      finishedWeeks(games).filter((w) =>
        weekIsComplete(
          games.filter((g) => g.week === w),
          gamesWithStats(existing.filter((s) => s.week === w)),
        ),
      ),
    );
    targets = startedWeeks(games, now).filter((w) => !done.has(w));
  }

  let written = 0;
  let unmatched = 0;
  const unmatchedNames = new Set<string>();
  const known = new Set((await store.listPlayers()).map((p) => p.id));
  for (const week of targets) {
    const lines = await providers.stats.fetchWeekStats(season, week, games);
    const gsis = lines.map((l) => l.ref.gsis).filter((g): g is string => !!g);
    const byGsis = gsis.length ? await store.playerIdsByGsis(gsis) : new Map<string, string>();
    const rows: StoredStat[] = [];
    for (const line of lines) {
      const playerId = line.ref.id ?? (line.ref.gsis ? byGsis.get(line.ref.gsis) : undefined);
      if (!playerId || !known.has(playerId)) {
        unmatched++;
        if (line.name) unmatchedNames.add(`${line.name} (${line.team ?? "FA"})`);
        continue;
      }
      rows.push({
        playerId,
        gameId: line.gameId,
        season,
        week,
        team: line.team,
        opponent: line.opponent,
        stats: line.stats,
        isFinal: line.isFinal,
        source: providers.stats.name,
      });
    }
    await store.upsertStats(rows);
    written += rows.length;
  }
  const totals = await refreshSeasonTotals(store, season);
  const ranked = await refreshRanks(store, season);
  return {
    message: `Synced ${written} stat lines for ${season} weeks [${targets.join(", ")}]${unmatched ? `, ${unmatched} unmatched` : ""}.`,
    // Listed on the admin page; usually fullbacks and practice-squad call-ups.
    details: { season, weeks: targets, written, unmatched, unmatchedNames: [...unmatchedNames].sort().slice(0, 40), seasonTotals: totals, ranked },
  };
}

/** Rebuild every player's season totals from stored box scores. Returns how many players have games. */
export async function refreshSeasonTotals(store: NflStore, season: number): Promise<number> {
  const [players, stats] = await Promise.all([store.listPlayers(), store.listStats(season)]);
  const positionOf = new Map(players.map((p) => [p.id, p.position]));
  const totals = seasonTotals(stats, (id) => positionOf.get(id));
  await store.replaceSeasonTotals(season, totals);
  return totals.length;
}

const FLAVOR_SCORING: Record<RankFlavor, ReturnType<typeof defaultScoring>> = {
  ppr: defaultScoring("ppr"),
  half: defaultScoring("half_ppr"),
  std: defaultScoring("standard"),
};

/**
 * Rebuild fantasy rankings (src/domain/rankings) for every scoring flavor from
 * this season's box scores, last season's averages and the current week's
 * projections. Returns how many players were ranked per flavor.
 */
export async function refreshRanks(store: NflStore, season: number): Promise<number> {
  const [players, stats, prior, games] = await Promise.all([store.listPlayers(), store.listStats(season), store.listStats(season - 1), store.listGames(season)]);
  const week = currentWeek(games);
  const projections = week ? await store.listProjections(season, week) : new Map<string, StatLine>();
  const byPlayer = new Map<string, StoredStat[]>();
  for (const s of stats) byPlayer.set(s.playerId, [...(byPlayer.get(s.playerId) ?? []), s]);
  const priorBy = new Map<string, StoredStat[]>();
  for (const s of prior) priorBy.set(s.playerId, [...(priorBy.get(s.playerId) ?? []), s]);

  const all: Array<RankRow & { flavor: RankFlavor; vibes: Vibes | null }> = [];
  const defenses: Array<DefenseAllowed & { flavor: RankFlavor }> = [];
  const positionOf = new Map(players.map((p) => [p.id, p.position]));
  let count = 0;
  for (const flavor of RANK_FLAVORS) {
    const scoring = FLAVOR_SCORING[flavor];
    const allowed: Array<{ defense: string; position: Position; gameId: string; points: number }> = [];
    for (const s of stats) {
      const position = positionOf.get(s.playerId);
      if (position && s.opponent) allowed.push({ defense: s.opponent, position, gameId: s.gameId, points: fantasyPoints(s.stats, scoring, position) });
    }
    for (const d of defenseRanks(allowed)) defenses.push({ ...d, flavor });
    const inputs: RankInput[] = players.map((p) => {
      const mine = byPlayer.get(p.id) ?? [];
      const before = priorBy.get(p.id) ?? [];
      const proj = projections.get(p.id);
      return {
        playerId: p.id,
        position: p.position,
        team: p.team,
        active: p.active,
        injuryStatus: p.injuryStatus,
        games: mine.map((g) => ({ week: g.week, points: fantasyPoints(g.stats, scoring, p.position) })),
        priorPpg: before.length ? before.reduce((n, g) => n + fantasyPoints(g.stats, scoring, p.position), 0) / before.length : null,
        projected: proj ? fantasyPoints(proj, scoring, p.position) : null,
      };
    });
    const ranked = rankPlayers(inputs);
    count = ranked.length;
    const gamesOf = new Map(inputs.map((i) => [i.playerId, i.games]));
    for (const r of ranked) {
      const games = [...(gamesOf.get(r.playerId) ?? [])].sort((a, b) => a.week - b.week).map((g) => g.points);
      all.push({ ...r, flavor, vibes: vibes(games, r.position, flavor) });
    }
  }
  await store.replaceRanks(season, all);
  await store.replaceDefenseRanks(season, defenses);
  return count;
}

/** Project the given week (default: the current week) for every rostered-position player. */
export async function computeProjections(store: NflStore, season: number, week?: number) {
  const games = await store.listGames(season);
  const target = week ?? currentWeek(games);
  if (!target) return { message: `No ${season} schedule yet.` };

  const [players, stats, prior] = await Promise.all([store.listPlayers(), store.listStats(season), store.listStats(season - 1)]);
  const positionOf = new Map(players.map((p) => [p.id, p.position]));
  const ppr = defaultScoring("ppr");

  // Points each defense allowed to each position, for opponent strength.
  const allowed = new Map<string, Map<string, { points: number; games: Set<string> }>>();
  for (const s of stats) {
    if (s.week >= target || !s.opponent) continue;
    const pos = positionOf.get(s.playerId);
    if (!pos) continue;
    const byDefense = allowed.get(pos) ?? new Map();
    const entry = byDefense.get(s.opponent) ?? { points: 0, games: new Set<string>() };
    entry.points += fantasyPoints(s.stats, ppr, pos);
    entry.games.add(s.gameId);
    byDefense.set(s.opponent, entry);
    allowed.set(pos, byDefense);
  }
  const factors = new Map<string, Map<string, number>>();
  for (const [pos, byDefense] of allowed) {
    factors.set(pos, opponentFactors([...byDefense.entries()].map(([defense, e]) => ({ defense, points: e.points, games: e.games.size }))));
  }

  const recentBy = groupGames(stats.filter((s) => s.week < target));
  const priorBy = groupGames(prior);

  const rows: Array<{ playerId: string; season: number; week: number; stats: StatLine; pprPoints: number }> = [];
  for (const p of players) {
    if (!p.team || !p.active) continue;
    const opponent = opponentOf(games, p.team, target);
    const projected = projectStats({
      recent: recentBy.get(p.id) ?? [],
      priorSeasonAverage: averageAll(priorBy.get(p.id)),
      opponentFactor: opponent ? (factors.get(p.position as Position)?.get(opponent) ?? 1) : 1,
      injuryStatus: p.injuryStatus,
      onBye: isBye(games, p.team, target) || !opponent,
    });
    rows.push({ playerId: p.id, season, week: target, stats: projected, pprPoints: Math.round(fantasyPoints(projected, ppr, p.position) * 100) / 100 });
  }
  await store.upsertProjections(rows);
  const ranked = await refreshRanks(store, season);
  return { message: `Projected ${rows.length} players for ${season} week ${target}; ranked ${ranked}.`, details: { season, week: target, count: rows.length, ranked } };
}

function groupGames(stats: StoredStat[]): Map<string, GameStats[]> {
  const out = new Map<string, GameStats[]>();
  for (const s of stats) {
    const list = out.get(s.playerId) ?? [];
    list.push({ season: s.season, week: s.week, stats: s.stats });
    out.set(s.playerId, list);
  }
  return out;
}

/** Plain per-game average of a whole season (for last season's baseline). */
function averageAll(games: GameStats[] | undefined): StatLine | null {
  if (!games || games.length === 0) return null;
  // weightedAverage only looks at six games; use equal weights over all of them.
  const totals: Record<string, number> = {};
  for (const g of games) for (const [k, v] of Object.entries(g.stats)) if (typeof v === "number") totals[k] = (totals[k] ?? 0) + v;
  const avg = Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, v / games.length]));
  return Object.keys(avg).length ? (avg as StatLine) : weightedAverage(games);
}
