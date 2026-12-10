import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { GameRecord, PlayerRecord } from "@/providers/types";
import type { StatLine } from "@/domain/scoring/engine";
import type { LeagueStore, NflStore, StoredMatchup, StoredPlayer, StoredStat, StoredWeekPlayer, SyncState, WeekReader } from "./store";

const CHUNK = 500;
const PAGE = 1000;

function chunks<T>(rows: T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}

const STAT_COLUMNS = "player_id, game_id, season, week, team, opponent, stats, is_final, source";

function mapGame(g: Record<string, unknown>): GameRecord {
  return {
    id: g.id as string,
    season: g.season as number,
    week: g.week as number,
    seasonType: g.season_type as "REG" | "POST",
    homeTeam: g.home_team as string,
    awayTeam: g.away_team as string,
    kickoff: g.kickoff as string,
    status: g.status as GameRecord["status"],
    homeScore: (g.home_score as number | null) ?? null,
    awayScore: (g.away_score as number | null) ?? null,
  };
}

function mapStat(s: Record<string, unknown>): StoredStat {
  return {
    playerId: s.player_id as string,
    gameId: s.game_id as string,
    season: s.season as number,
    week: s.week as number,
    team: (s.team as string | null) ?? null,
    opponent: (s.opponent as string | null) ?? null,
    stats: s.stats as StoredStat["stats"],
    isFinal: s.is_final as boolean,
    source: s.source as string,
  };
}

function check(error: { message: string } | null, what: string) {
  if (error) throw new Error(`${what}: ${error.message}`);
}

const TRANSIENT = /fetch failed|ECONNRESET|ETIMEDOUT|socket hang up|network|502|503|504/i;

/**
 * Run a write, retrying network blips. Every write here is an idempotent
 * upsert or update, so repeating one is safe.
 */
async function write(what: string, run: () => PromiseLike<{ error: { message: string } | null }>, attempts = 3): Promise<void> {
  for (let i = 1; ; i++) {
    let message: string | null;
    try {
      message = (await run()).error?.message ?? null;
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    if (!message) return;
    if (i >= attempts || !TRANSIENT.test(message)) throw new Error(`${what}: ${message}`);
    await new Promise((r) => setTimeout(r, 500 * 2 ** i));
  }
}

/** NflStore backed by Supabase with the service-role key (server only). */
export function supabaseNflStore(db: SupabaseClient): NflStore {
  async function selectAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>, what: string): Promise<T[]> {
    const out: T[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await build(from, from + PAGE - 1);
      check(error, what);
      out.push(...(data ?? []));
      if (!data || data.length < PAGE) break;
    }
    return out;
  }

  return {
    async upsertPlayers(rows: PlayerRecord[]) {
      // A gsis id may appear twice in a provider feed; keep the first.
      const seenGsis = new Set<string>();
      const mapped = rows.map((p) => {
        const gsis = p.gsisId && !seenGsis.has(p.gsisId) ? p.gsisId : null;
        if (gsis) seenGsis.add(gsis);
        return {
          id: p.id,
          full_name: p.fullName,
          first_name: p.firstName,
          last_name: p.lastName,
          position: p.position,
          team: p.team,
          jersey_number: p.jerseyNumber,
          status: p.status,
          injury_status: p.injuryStatus,
          injury_body_part: p.injuryBodyPart,
          injury_notes: p.injuryNotes,
          age: p.age,
          years_exp: p.yearsExp,
          college: p.college,
          search_rank: p.searchRank,
          active: p.active,
          gsis_id: gsis,
          provider_ids: p.providerIds,
          updated_at: new Date().toISOString(),
        };
      });
      // gsis ids are unique: free any that moved to a different player since
      // the last sync, or an earlier chunk would collide with a later one.
      const owner = new Map(mapped.filter((m) => m.gsis_id).map((m) => [m.gsis_id as string, m.id]));
      const stale: string[] = [];
      for (const part of chunks([...owner.keys()], 200)) {
        const { data, error } = await db.from("nfl_players").select("id, gsis_id").in("gsis_id", part);
        check(error, "lookup gsis owners");
        for (const r of data ?? []) if (owner.get(r.gsis_id as string) !== r.id) stale.push(r.id as string);
      }
      for (const part of chunks(stale, 200)) {
        await write("free moved gsis ids", () => db.from("nfl_players").update({ gsis_id: null }).in("id", part));
      }
      for (const part of chunks(mapped)) {
        await write("upsert players", () => db.from("nfl_players").upsert(part, { onConflict: "id" }));
      }
    },

    async listPlayers(): Promise<StoredPlayer[]> {
      const rows = await selectAll<{ id: string; position: StoredPlayer["position"]; team: string | null; injury_status: string | null; active: boolean }>(
        (from, to) => db.from("nfl_players").select("id, position, team, injury_status, active").order("id").range(from, to),
        "list players",
      );
      return rows.map((r) => ({ id: r.id, position: r.position, team: r.team, injuryStatus: r.injury_status, active: r.active }));
    },

    async playerIdsByGsis(gsisIds) {
      const out = new Map<string, string>();
      for (const part of chunks([...new Set(gsisIds)], 200)) {
        const { data, error } = await db.from("nfl_players").select("id, gsis_id").in("gsis_id", part);
        check(error, "lookup gsis");
        for (const r of data ?? []) out.set(r.gsis_id as string, r.id as string);
      }
      return out;
    },

    async upsertGames(rows: GameRecord[]) {
      const mapped = rows.map((g) => ({
        id: g.id,
        season: g.season,
        week: g.week,
        season_type: g.seasonType,
        home_team: g.homeTeam,
        away_team: g.awayTeam,
        kickoff: g.kickoff,
        status: g.status,
        home_score: g.homeScore,
        away_score: g.awayScore,
        updated_at: new Date().toISOString(),
      }));
      for (const part of chunks(mapped)) {
        await write("upsert games", () => db.from("nfl_games").upsert(part, { onConflict: "id" }));
      }
    },

    async listGames(season) {
      const rows = await selectAll<Record<string, unknown>>(
        (from, to) => db.from("nfl_games").select("*").eq("season", season).order("kickoff").range(from, to),
        "list games",
      );
      return rows.map(mapGame);
    },

    async upsertStats(rows: StoredStat[]) {
      const mapped = rows.map((s) => ({
        player_id: s.playerId,
        game_id: s.gameId,
        season: s.season,
        week: s.week,
        team: s.team,
        opponent: s.opponent,
        stats: s.stats,
        is_final: s.isFinal,
        source: s.source,
        updated_at: new Date().toISOString(),
      }));
      for (const part of chunks(mapped)) {
        await write("upsert stats", () => db.from("player_game_stats").upsert(part, { onConflict: "player_id,game_id" }));
      }
    },

    async listStats(season) {
      const rows = await selectAll<Record<string, unknown>>(
        (from, to) =>
          db
            .from("player_game_stats")
            .select(STAT_COLUMNS)
            .eq("season", season)
            .order("player_id")
            .order("game_id")
            .range(from, to),
        "list stats",
      );
      return rows.map(mapStat);
    },

    async upsertProjections(rows) {
      const mapped = rows.map((r) => ({
        player_id: r.playerId,
        season: r.season,
        week: r.week,
        source: "in_house",
        stats: r.stats,
        ppr_points: r.pprPoints ?? null,
        updated_at: new Date().toISOString(),
      }));
      for (const part of chunks(mapped)) {
        await write("upsert projections", () => db.from("projections").upsert(part, { onConflict: "player_id,season,week,source" }));
      }
    },

    async replaceSeasonTotals(season, rows) {
      const now = new Date().toISOString();
      const mapped = rows.map((r) => ({
        player_id: r.playerId,
        season,
        games: r.games,
        stats: r.stats,
        ppr_points: r.pprPoints,
        half_points: r.halfPoints,
        std_points: r.stdPoints,
        last_week: r.lastWeek,
        last_stats: r.lastStats,
        updated_at: now,
      }));
      for (const part of chunks(mapped)) {
        await write("upsert season totals", () => db.from("player_season_stats").upsert(part, { onConflict: "player_id,season" }));
      }
      // Anything not rewritten this pass (e.g. a stat line moved to another player) is stale.
      await write("prune season totals", () => db.from("player_season_stats").delete().eq("season", season).lt("updated_at", now));
    },

    async listProjections(season, week) {
      const rows = await selectAll<Record<string, unknown>>(
        (from, to) =>
          db
            .from("projections")
            .select("player_id, stats")
            .eq("season", season)
            .eq("week", week)
            .eq("source", "in_house")
            .order("player_id")
            .range(from, to),
        "list projections",
      );
      return new Map(rows.map((r) => [r.player_id as string, r.stats as StatLine]));
    },

    async replaceRanks(season, rows) {
      const now = new Date().toISOString();
      const mapped = rows.map((r) => ({
        player_id: r.playerId,
        season,
        flavor: r.flavor,
        overall: r.overall,
        pos_rank: r.posRank,
        value: r.value,
        ppg: r.ppg,
        vibes: r.vibes ?? null,
        updated_at: now,
      }));
      for (const part of chunks(mapped)) {
        await write("upsert ranks", () => db.from("player_ranks").upsert(part, { onConflict: "season,flavor,player_id" }));
      }
      await write("prune ranks", () => db.from("player_ranks").delete().eq("season", season).lt("updated_at", now));
    },

    async replaceDefenseRanks(season, rows) {
      const now = new Date().toISOString();
      const mapped = rows.map((r) => ({ season, flavor: r.flavor, position: r.position, defense: r.defense, ppg: r.ppg, rank: r.rank, updated_at: now }));
      for (const part of chunks(mapped)) {
        await write("upsert defense ranks", () => db.from("defense_ranks").upsert(part, { onConflict: "season,flavor,position,defense" }));
      }
      await write("prune defense ranks", () => db.from("defense_ranks").delete().eq("season", season).lt("updated_at", now));
    },

    async replaceTrending(rows, kinds) {
      const now = new Date().toISOString();
      const mapped = rows.map((r) => ({ kind: r.kind, player_id: r.playerId, count: r.count, rank: r.rank, synced_at: now }));
      if (mapped.length) await write("upsert trending", () => db.from("nfl_trending").upsert(mapped, { onConflict: "kind,player_id" }));
      await write("prune trending", () => db.from("nfl_trending").delete().in("kind", kinds).lt("synced_at", now));
    },

    async setSyncState(job, state: SyncState) {
      const now = new Date().toISOString();
      const row: Record<string, unknown> = { job, status: state.status, message: state.message ?? null };
      if (state.status === "running") row.last_started_at = now;
      if (state.status === "ok") row.last_success_at = now;
      if (state.details) row.details = state.details;
      await write("sync state", () => db.from("provider_sync_state").upsert(row, { onConflict: "job" }));
    },
  };
}

/**
 * Reads for scoring a week. Works with the service-role client (the job) or a
 * signed-in user's client (pages), where RLS limits it to their leagues.
 */
export function supabaseWeekReader(db: SupabaseClient): WeekReader {
  return {
    async listMatchups(seasonId) {
      const { data, error } = await db.from("matchups").select("*").eq("season_id", seasonId).order("week").order("home_team_id");
      check(error, "list matchups");
      return (data ?? []).map(
        (m): StoredMatchup => ({
          id: m.id,
          week: m.week,
          kind: m.kind,
          homeTeamId: m.home_team_id,
          awayTeamId: m.away_team_id ?? null,
          homePoints: Number(m.home_points),
          awayPoints: Number(m.away_points),
          homeProjected: Number(m.home_projected),
          awayProjected: Number(m.away_projected),
          isFinal: m.is_final,
        }),
      );
    },
    async seasonLineups(seasonId, week) {
      const { data, error } = await db.rpc("season_lineups", { p_season: seasonId, p_week: week });
      check(error, "season lineups");
      return ((data ?? []) as Array<{ team_id: string; player_id: string; slot: string }>).map((r) => ({ teamId: r.team_id, playerId: r.player_id, slot: r.slot }));
    },
    async playersByIds(ids) {
      const out = new Map<string, StoredWeekPlayer>();
      for (const part of chunks(ids, 200)) {
        const { data, error } = await db.from("nfl_players").select("id, position, team, injury_status").in("id", part);
        check(error, "players by id");
        for (const r of data ?? []) out.set(r.id, { position: r.position, team: r.team, injuryStatus: r.injury_status });
      }
      return out;
    },
    async weekGames(season, week) {
      const { data, error } = await db.from("nfl_games").select("*").eq("season", season).eq("week", week).order("kickoff");
      check(error, "week games");
      return (data ?? []).map(mapGame);
    },
    async weekStats(season, week) {
      const rows: StoredStat[] = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await db
          .from("player_game_stats")
          .select(STAT_COLUMNS)
          .eq("season", season)
          .eq("week", week)
          .order("player_id")
          .order("game_id")
          .range(from, from + PAGE - 1);
        check(error, "week stats");
        rows.push(...(data ?? []).map(mapStat));
        if (!data || data.length < PAGE) break;
      }
      return rows;
    },
    async weekProjections(season, week) {
      const out = new Map<string, StatLine>();
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await db
          .from("projections")
          .select("player_id, stats")
          .eq("season", season)
          .eq("week", week)
          .order("player_id")
          .range(from, from + PAGE - 1);
        check(error, "week projections");
        for (const r of data ?? []) out.set(r.player_id, r.stats as StatLine);
        if (!data || data.length < PAGE) break;
      }
      return out;
    },
  };
}

/** The scoring job's store (service-role client only). */
export function supabaseLeagueStore(db: SupabaseClient): LeagueStore {
  return {
    ...supabaseWeekReader(db),
    async listScoringSeasons(nflSeason) {
      const { data, error } = await db
        .from("league_seasons")
        .select("id, league_id, season, settings")
        .eq("season", nflSeason)
        .in("phase", ["regular", "playoffs"]);
      check(error, "scoring seasons");
      if (!data || data.length === 0) return [];
      const { data: active, error: lError } = await db
        .from("leagues")
        .select("id")
        .in("id", [...new Set(data.map((s) => s.league_id))])
        .eq("status", "active");
      check(lError, "active leagues");
      const activeIds = new Set((active ?? []).map((l) => l.id));
      const seasons = data.filter((s) => activeIds.has(s.league_id));
      if (seasons.length === 0) return [];
      const { data: history, error: hError } = await db
        .from("league_settings_history")
        .select("season_id, section, apply_mode, effective_week, changed_at, previous")
        .in("season_id", seasons.map((s) => s.id))
        .eq("section", "scoring");
      check(hError, "settings history");
      return seasons.map((s) => ({
        seasonId: s.id,
        nflSeason: s.season,
        settings: s.settings,
        history: (history ?? [])
          .filter((h) => h.season_id === s.id)
          .map((h) => ({ section: h.section, applyMode: h.apply_mode, effectiveWeek: h.effective_week, changedAt: h.changed_at, previous: h.previous })),
      }));
    },
    async freezeLineups(seasonId, week) {
      await write("freeze lineups", () => db.rpc("freeze_week_lineups", { p_season: seasonId, p_week: week }));
    },
    async saveWeekScores(seasonId, week, teams, final) {
      await write("save scores", () => db.rpc("save_week_scores", { p_season: seasonId, p_week: week, p_teams: teams, p_final: final }));
    },
  };
}
