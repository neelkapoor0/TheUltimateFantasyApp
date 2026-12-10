import type { StatLine } from "@/domain/scoring/engine";
import type { LeagueStore, NflStore, StoredMatchup, StoredStat, WeekReader } from "@/server/jobs/store";
import type { TestDb, Tx } from "./harness";

/** NflStore over the PGlite test database, writing as the service role like jobs do. */
export function pgliteNflStore(t: TestDb): NflStore {
  const svc = <T>(fn: Parameters<TestDb["asService"]>[0]) => t.asService(fn) as Promise<T>;
  return {
    async upsertPlayers(rows) {
      await svc(async (tx) => {
        // Mirror the Supabase store: free gsis ids that moved to another player.
        const owners = rows.filter((p) => p.gsisId).map((p) => [p.gsisId, p.id]);
        if (owners.length) {
          await tx.query(
            `update public.nfl_players n set gsis_id = null
               from jsonb_to_recordset($1::jsonb) as o(gsis text, id text)
              where n.gsis_id = o.gsis and n.id <> o.id`,
            [JSON.stringify(owners.map(([gsis, id]) => ({ gsis, id })))],
          );
        }
        for (const p of rows) {
          await tx.query(
            `insert into public.nfl_players (id, full_name, first_name, last_name, position, team, jersey_number, status, injury_status, active, gsis_id, provider_ids, search_rank)
             values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
             on conflict (id) do update set full_name = excluded.full_name, team = excluded.team, status = excluded.status,
               injury_status = excluded.injury_status, active = excluded.active, gsis_id = excluded.gsis_id, updated_at = now()`,
            [p.id, p.fullName, p.firstName, p.lastName, p.position, p.team, p.jerseyNumber, p.status, p.injuryStatus, p.active, p.gsisId, JSON.stringify(p.providerIds), p.searchRank],
          );
        }
      });
    },
    async listPlayers() {
      const { rows } = await t.db.query<{ id: string; position: never; team: string | null; injury_status: string | null; active: boolean }>(
        "select id, position, team, injury_status, active from public.nfl_players",
      );
      return rows.map((r) => ({ id: r.id, position: r.position, team: r.team, injuryStatus: r.injury_status, active: r.active }));
    },
    async playerIdsByGsis(ids) {
      const { rows } = await t.db.query<{ id: string; gsis_id: string }>("select id, gsis_id from public.nfl_players where gsis_id = any($1)", [ids]);
      return new Map(rows.map((r) => [r.gsis_id, r.id]));
    },
    async upsertGames(rows) {
      await svc(async (tx) => {
        for (const g of rows) {
          await tx.query(
            `insert into public.nfl_games (id, season, week, season_type, home_team, away_team, kickoff, status, home_score, away_score)
             values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
             on conflict (id) do update set kickoff = excluded.kickoff, status = excluded.status, home_score = excluded.home_score, away_score = excluded.away_score`,
            [g.id, g.season, g.week, g.seasonType, g.homeTeam, g.awayTeam, g.kickoff, g.status, g.homeScore, g.awayScore],
          );
        }
      });
    },
    async listGames(season) {
      const { rows } = await t.db.query<Record<string, unknown>>("select * from public.nfl_games where season = $1 order by kickoff", [season]);
      return rows.map((g) => ({
        id: g.id as string,
        season: g.season as number,
        week: g.week as number,
        seasonType: g.season_type as "REG" | "POST",
        homeTeam: g.home_team as string,
        awayTeam: g.away_team as string,
        kickoff: new Date(g.kickoff as string).toISOString(),
        status: g.status as "final",
        homeScore: g.home_score as number | null,
        awayScore: g.away_score as number | null,
      }));
    },
    async upsertStats(rows) {
      await svc(async (tx) => {
        for (const s of rows) {
          await tx.query(
            `insert into public.player_game_stats (player_id, game_id, season, week, team, opponent, stats, is_final, source)
             values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
             on conflict (player_id, game_id) do update set stats = excluded.stats, is_final = excluded.is_final, updated_at = now()`,
            [s.playerId, s.gameId, s.season, s.week, s.team, s.opponent, JSON.stringify(s.stats), s.isFinal, s.source],
          );
        }
      });
    },
    async listStats(season) {
      const { rows } = await t.db.query<Record<string, unknown>>("select * from public.player_game_stats where season = $1", [season]);
      return rows.map(
        (s): StoredStat => ({
          playerId: s.player_id as string,
          gameId: s.game_id as string,
          season: s.season as number,
          week: s.week as number,
          team: s.team as string | null,
          opponent: s.opponent as string | null,
          stats: s.stats as StoredStat["stats"],
          isFinal: s.is_final as boolean,
          source: s.source as string,
        }),
      );
    },
    async upsertProjections(rows) {
      await svc(async (tx) => {
        for (const r of rows) {
          await tx.query(
            `insert into public.projections (player_id, season, week, stats, ppr_points) values ($1,$2,$3,$4,$5)
             on conflict (player_id, season, week, source) do update set stats = excluded.stats, ppr_points = excluded.ppr_points, updated_at = now()`,
            [r.playerId, r.season, r.week, JSON.stringify(r.stats), r.pprPoints ?? null],
          );
        }
      });
    },
    async replaceSeasonTotals(season, rows) {
      await svc(async (tx) => {
        await tx.query("delete from public.player_season_stats where season = $1", [season]);
        for (const r of rows) {
          await tx.query(
            `insert into public.player_season_stats (player_id, season, games, stats, ppr_points, half_points, std_points, last_week, last_stats)
             values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
            [r.playerId, season, r.games, JSON.stringify(r.stats), r.pprPoints, r.halfPoints, r.stdPoints, r.lastWeek, r.lastStats ? JSON.stringify(r.lastStats) : null],
          );
        }
      });
    },
    async listProjections(season, week) {
      const { rows } = await t.db.query<{ player_id: string; stats: StoredStat["stats"] }>(
        "select player_id, stats from public.projections where season = $1 and week = $2 and source = 'in_house'",
        [season, week],
      );
      return new Map(rows.map((r) => [r.player_id, r.stats]));
    },
    async replaceRanks(season, rows) {
      await svc(async (tx) => {
        await tx.query("delete from public.player_ranks where season = $1", [season]);
        for (const r of rows) {
          await tx.query(
            `insert into public.player_ranks (player_id, season, flavor, overall, pos_rank, value, ppg, vibes) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
            [r.playerId, season, r.flavor, r.overall, r.posRank, r.value, r.ppg, r.vibes ? JSON.stringify(r.vibes) : null],
          );
        }
      });
    },
    async replaceDefenseRanks(season, rows) {
      await svc(async (tx) => {
        await tx.query("delete from public.defense_ranks where season = $1", [season]);
        for (const r of rows) {
          await tx.query(`insert into public.defense_ranks (season, flavor, "position", defense, ppg, rank) values ($1,$2,$3,$4,$5,$6)`, [
            season,
            r.flavor,
            r.position,
            r.defense,
            r.ppg,
            r.rank,
          ]);
        }
      });
    },
    async replaceTrending(rows, kinds) {
      await svc(async (tx) => {
        await tx.query("delete from public.nfl_trending where kind = any($1)", [kinds]);
        for (const r of rows) {
          await tx.query("insert into public.nfl_trending (kind, player_id, count, rank) values ($1,$2,$3,$4)", [r.kind, r.playerId, r.count, r.rank]);
        }
      });
    },
    async setSyncState(job, state) {
      await svc(async (tx) => {
        await tx.query(
          `insert into public.provider_sync_state (job, status, message, last_started_at, last_success_at)
           values ($1, $2, $3, case when $2 = 'running' then now() end, case when $2 = 'ok' then now() end)
           on conflict (job) do update set status = excluded.status, message = excluded.message,
             last_started_at = coalesce(excluded.last_started_at, provider_sync_state.last_started_at),
             last_success_at = coalesce(excluded.last_success_at, provider_sync_state.last_success_at)`,
          [job, state.status, state.message ?? null],
        );
      });
    },
  };
}

const num = (v: unknown) => Number(v ?? 0);

/** WeekReader over a transaction (a member's view, or the service role). */
export function pgliteWeekReader(run: <T>(fn: (tx: Tx) => Promise<T>) => Promise<T>): WeekReader {
  return {
    listMatchups: (seasonId) =>
      run(async (tx) => {
        const { rows } = await tx.query<Record<string, unknown>>("select * from public.matchups where season_id = $1 order by week, home_team_id", [seasonId]);
        return rows.map(
          (m): StoredMatchup => ({
            id: m.id as string,
            week: m.week as number,
            kind: m.kind as StoredMatchup["kind"],
            homeTeamId: m.home_team_id as string,
            awayTeamId: (m.away_team_id as string | null) ?? null,
            homePoints: num(m.home_points),
            awayPoints: num(m.away_points),
            homeProjected: num(m.home_projected),
            awayProjected: num(m.away_projected),
            isFinal: m.is_final as boolean,
          }),
        );
      }),
    seasonLineups: (seasonId, week) =>
      run(async (tx) => {
        const { rows } = await tx.query<{ team_id: string; player_id: string; slot: string }>("select * from public.season_lineups($1, $2)", [seasonId, week]);
        return rows.map((r) => ({ teamId: r.team_id, playerId: r.player_id, slot: r.slot }));
      }),
    playersByIds: (ids) =>
      run(async (tx) => {
        const { rows } = await tx.query<{ id: string; position: never; team: string | null; injury_status: string | null }>(
          "select id, position, team, injury_status from public.nfl_players where id = any($1)",
          [ids],
        );
        return new Map(rows.map((r) => [r.id, { position: r.position, team: r.team, injuryStatus: r.injury_status }]));
      }),
    weekGames: (season, week) =>
      run(async (tx) => {
        const { rows } = await tx.query<Record<string, unknown>>("select * from public.nfl_games where season = $1 and week = $2", [season, week]);
        return rows.map((g) => ({
          id: g.id as string,
          season: g.season as number,
          week: g.week as number,
          seasonType: g.season_type as "REG",
          homeTeam: g.home_team as string,
          awayTeam: g.away_team as string,
          kickoff: new Date(g.kickoff as string).toISOString(),
          status: g.status as "final",
          homeScore: g.home_score as number | null,
          awayScore: g.away_score as number | null,
        }));
      }),
    weekStats: (season, week) =>
      run(async (tx) => {
        const { rows } = await tx.query<Record<string, unknown>>("select * from public.player_game_stats where season = $1 and week = $2", [season, week]);
        return rows.map(
          (s): StoredStat => ({
            playerId: s.player_id as string,
            gameId: s.game_id as string,
            season: s.season as number,
            week: s.week as number,
            team: s.team as string | null,
            opponent: s.opponent as string | null,
            stats: s.stats as StoredStat["stats"],
            isFinal: s.is_final as boolean,
            source: s.source as string,
          }),
        );
      }),
    weekProjections: (season, week) =>
      run(async (tx) => {
        const { rows } = await tx.query<{ player_id: string; stats: StatLine }>("select player_id, stats from public.projections where season = $1 and week = $2", [season, week]);
        return new Map(rows.map((r) => [r.player_id, r.stats]));
      }),
  };
}

/** The scoring job's store, as the service role. */
export function pgliteLeagueStore(t: TestDb): LeagueStore {
  const svc = <T>(fn: (tx: Tx) => Promise<T>) => t.asService(fn);
  return {
    ...pgliteWeekReader(svc),
    listScoringSeasons: (nflSeason) =>
      svc(async (tx) => {
        const { rows } = await tx.query<{ id: string; season: number; settings: unknown }>(
          `select s.id, s.season, s.settings from public.league_seasons s join public.leagues l on l.id = s.league_id
            where s.season = $1 and s.phase in ('regular', 'playoffs') and l.status = 'active'`,
          [nflSeason],
        );
        const out = [];
        for (const r of rows) {
          const h = await tx.query<{ section: string; apply_mode: string; effective_week: number | null; changed_at: string; previous: unknown }>(
            "select section, apply_mode, effective_week, changed_at, previous from public.league_settings_history where season_id = $1 and section = 'scoring'",
            [r.id],
          );
          out.push({
            seasonId: r.id,
            nflSeason: r.season,
            settings: r.settings,
            history: h.rows.map((x) => ({
              section: x.section,
              applyMode: x.apply_mode as "forward",
              effectiveWeek: x.effective_week,
              changedAt: new Date(x.changed_at).toISOString(),
              previous: x.previous,
            })),
          });
        }
        return out;
      }),
    freezeLineups: (seasonId, week) => svc(async (tx) => void (await tx.query("select public.freeze_week_lineups($1, $2)", [seasonId, week]))),
    saveWeekScores: (seasonId, week, teams, final) =>
      svc(async (tx) => void (await tx.query("select public.save_week_scores($1, $2, $3, $4)", [seasonId, week, JSON.stringify(teams), final]))),
  };
}
