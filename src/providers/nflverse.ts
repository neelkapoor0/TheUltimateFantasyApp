import { num, parseCsv } from "@/lib/data/csv";
import { zonedTimeToUtc } from "@/lib/data/time";
import type { StatLine } from "@/domain/scoring/engine";
import { normalizeTeam } from "./teams";
import { fetchText, type GameRecord, type ScheduleSource, type StatLineRecord, type StatsSource } from "./types";

/**
 * nflverse open data (https://github.com/nflverse). Free, CC-BY / MIT style
 * licenses; each instance downloads it directly. Box-score stats update
 * nightly; schedule and final scores update every few minutes in season.
 *
 * games.csv also contains betting columns (moneylines, spreads, totals). We
 * read only the schedule and score columns and never store anything else.
 */
const GAMES_URL = "https://github.com/nflverse/nfldata/raw/master/data/games.csv";
const PLAYER_STATS_URL = (season: number) =>
  `https://github.com/nflverse/nflverse-data/releases/download/stats_player/stats_player_week_${season}.csv`;
const TEAM_STATS_URL = (season: number) =>
  `https://github.com/nflverse/nflverse-data/releases/download/stats_team/stats_team_week_${season}.csv`;

const GAME_COLUMNS = ["game_id", "season", "game_type", "week", "gameday", "gametime", "away_team", "away_score", "home_team", "home_score"] as const;

type Row = Record<string, string>;

// A short in-process cache so one job run doesn't download a file twice.
const cache = new Map<string, { at: number; rows: Row[] }>();
async function fetchCsv(url: string): Promise<Row[]> {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.rows;
  const rows = parseCsv(await fetchText(url, "nflverse", 180_000));
  cache.set(url, { at: Date.now(), rows });
  return rows;
}

/** Map one games.csv row. Only whitelisted columns are read. */
export function mapGameRow(raw: Row, now: Date = new Date()): GameRecord | null {
  const row = Object.fromEntries(GAME_COLUMNS.map((c) => [c, raw[c] ?? ""])) as Record<(typeof GAME_COLUMNS)[number], string>;
  const home = normalizeTeam(row.home_team);
  const away = normalizeTeam(row.away_team);
  const week = Number(row.week);
  if (!home || !away || !row.game_id || !Number.isInteger(week) || !row.gameday) return null;
  const seasonType = row.game_type === "REG" ? "REG" : ["WC", "DIV", "CON", "SB"].includes(row.game_type) ? "POST" : null;
  if (!seasonType) return null;

  const kickoff = zonedTimeToUtc(row.gameday, row.gametime || "13:00");
  const hasScore = row.home_score !== "" && row.away_score !== "" && row.home_score !== "NA";
  let status: GameRecord["status"] = "scheduled";
  if (hasScore) status = "final";
  else if (now.getTime() >= kickoff.getTime()) status = "in_progress";

  return {
    id: row.game_id,
    season: Number(row.season),
    week,
    seasonType,
    homeTeam: home,
    awayTeam: away,
    kickoff: kickoff.toISOString(),
    status,
    homeScore: hasScore ? num(row.home_score) : null,
    awayScore: hasScore ? num(row.away_score) : null,
  };
}

const OFFENSE_POSITIONS = new Set(["QB", "RB", "FB", "WR", "TE", "K"]);

/** Map one player-week row to our stat keys. */
export function mapPlayerStatRow(r: Row): StatLine {
  const fumLost =
    r.fumbles_lost_total !== undefined && r.fumbles_lost_total !== ""
      ? num(r.fumbles_lost_total)
      : num(r.sack_fumbles_lost) + num(r.rushing_fumbles_lost) + num(r.receiving_fumbles_lost);
  const line: Record<string, number> = {
    pass_yd: num(r.passing_yards),
    pass_td: num(r.passing_tds),
    pass_int: num(r.passing_interceptions),
    pass_2pt: num(r.passing_2pt_conversions),
    pass_cmp: num(r.completions),
    pass_att: num(r.attempts),
    pass_inc: Math.max(0, num(r.attempts) - num(r.completions)),
    pass_sacked: num(r.sacks_suffered),
    rush_yd: num(r.rushing_yards),
    rush_td: num(r.rushing_tds),
    rush_2pt: num(r.rushing_2pt_conversions),
    rush_att: num(r.carries),
    rec: num(r.receptions),
    rec_yd: num(r.receiving_yards),
    rec_td: num(r.receiving_tds),
    rec_2pt: num(r.receiving_2pt_conversions),
    rec_tgt: num(r.targets),
    fum_lost: fumLost,
    fum_rec_td: num(r.fumble_recovery_tds),
    ret_td: num(r.special_teams_tds),
    pat_made: num(r.pat_made),
    pat_miss: num(r.pat_missed),
    fg_0_39: num(r.fg_made_0_19) + num(r.fg_made_20_29) + num(r.fg_made_30_39),
    fg_40_49: num(r.fg_made_40_49),
    fg_50_59: num(r.fg_made_50_59),
    fg_60p: num(r.fg_made_60_),
    fg_miss: num(r.fg_missed),
  };
  return compact(line);
}

/** Team defense line from the team's row, the opponent's row and the final score. */
export function mapDefenseLine(team: Row, opponent: Row | undefined, pointsAllowed: number | null): StatLine {
  const line: Record<string, number> = {
    dst_sack: num(team.def_sacks),
    dst_int: num(team.def_interceptions),
    dst_fum_rec: num(team.fumble_recovery_opp),
    dst_td: num(team.def_tds) + num(team.special_teams_tds),
    dst_safety: num(team.def_safeties),
    dst_blk_kick: num(team.def_punt_blocks) + num(team.def_fg_blocks) + num(team.def_pat_blocks),
  };
  const out = compact(line) as Record<string, number>;
  if (pointsAllowed !== null) out.dst_pts_allowed = pointsAllowed;
  if (opponent) {
    out.dst_yds_allowed = Math.max(0, num(opponent.passing_yards) - Math.abs(num(opponent.sack_yards_lost)) + num(opponent.rushing_yards));
  }
  return out as StatLine;
}

function compact(line: Record<string, number>): StatLine {
  return Object.fromEntries(Object.entries(line).filter(([, v]) => v !== 0)) as StatLine;
}

export function weekRows(rows: Row[], season: number, week: number): Row[] {
  const type = week <= 18 ? "REG" : "POST";
  return rows.filter((r) => Number(r.season) === season && Number(r.week) === week && (r.season_type || type) === type);
}

export function buildWeekStats(season: number, week: number, playerRows: Row[], teamRows: Row[], games: GameRecord[]): StatLineRecord[] {
  const weekGames = games.filter((g) => g.season === season && g.week === week);
  const gameByTeam = new Map<string, GameRecord>();
  for (const g of weekGames) {
    gameByTeam.set(g.homeTeam, g);
    gameByTeam.set(g.awayTeam, g);
  }
  const out: StatLineRecord[] = [];

  for (const r of weekRows(playerRows, season, week)) {
    if (!OFFENSE_POSITIONS.has(r.position) || !r.player_id) continue;
    const team = normalizeTeam(r.team);
    const game = team ? gameByTeam.get(team) : undefined;
    if (!game) continue;
    out.push({
      ref: { gsis: r.player_id },
      name: r.player_display_name || r.player_name,
      gameId: game.id,
      season,
      week,
      team,
      opponent: normalizeTeam(r.opponent_team),
      stats: mapPlayerStatRow(r),
      isFinal: game.status === "final",
    });
  }

  const teamWeek = weekRows(teamRows, season, week);
  const byTeam = new Map(teamWeek.map((r) => [normalizeTeam(r.team), r]));
  for (const [abbr, r] of byTeam) {
    if (!abbr) continue;
    const game = gameByTeam.get(abbr);
    if (!game) continue;
    const opponentAbbr = game.homeTeam === abbr ? game.awayTeam : game.homeTeam;
    const pointsAllowed = game.homeTeam === abbr ? game.awayScore : game.homeScore;
    out.push({
      ref: { id: abbr },
      name: `${abbr} D/ST`,
      gameId: game.id,
      season,
      week,
      team: abbr,
      opponent: opponentAbbr,
      stats: mapDefenseLine(r, byTeam.get(opponentAbbr), pointsAllowed),
      isFinal: game.status === "final",
    });
  }
  return out;
}

export const nflverseSchedule: ScheduleSource = {
  name: "nflverse",
  async fetchGames(season) {
    const rows = await fetchCsv(GAMES_URL);
    const now = new Date();
    return rows
      .filter((r) => Number(r.season) === season)
      .map((r) => mapGameRow(r, now))
      .filter((g): g is GameRecord => g !== null);
  },
};

export const nflverseStats: StatsSource = {
  name: "nflverse",
  supportsLive: false,
  async fetchWeekStats(season, week, games) {
    const [playerRows, teamRows] = await Promise.all([fetchCsv(PLAYER_STATS_URL(season)), fetchCsv(TEAM_STATS_URL(season))]);
    return buildWeekStats(season, week, playerRows, teamRows, games);
  },
};
