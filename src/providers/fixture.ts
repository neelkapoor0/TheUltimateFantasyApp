import type { StatLine } from "@/domain/scoring/engine";
import type { Position } from "@/domain/settings/schema";
import { NFL_TEAM_ABBRS } from "./teams";
import type { GameRecord, PlayerRecord, PlayerSource, ScheduleSource, StatLineRecord, StatsSource } from "./types";

/**
 * Synthetic data for tests, the demo seed and offline development. Players
 * are made up (fake names on real team codes); stats are random but seeded,
 * so the same season always produces the same numbers.
 */

const FIRST = ["Avery", "Blake", "Casey", "Dakota", "Emerson", "Finley", "Gray", "Harper", "Indy", "Jordan", "Kai", "Logan", "Morgan", "Nico", "Oakley", "Parker", "Quinn", "Reese", "Sawyer", "Taylor", "Umar", "Vic", "Wren", "Xavi", "Yael", "Zion"];
const LAST = ["Stone", "Rivers", "Brooks", "Hale", "Frost", "Banks", "Cross", "Drake", "Ellis", "Fox", "Grant", "Hayes", "Irwin", "Jett", "Knox", "Lane", "Moss", "Nash", "Orr", "Pike", "Reid", "Shaw", "Tate", "Vance", "Wolfe", "York"];

const DEPTH: Array<[Position, number]> = [["QB", 2], ["RB", 3], ["WR", 4], ["TE", 2], ["K", 1]];

/** Small, fast, seedable PRNG. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

function poisson(rand: () => number, mean: number): number {
  const limit = Math.exp(-mean);
  let k = 0;
  let p = rand();
  while (p > limit) {
    k++;
    p *= rand();
  }
  return k;
}

function normal(rand: () => number, mean: number, sd: number): number {
  const u = Math.max(rand(), 1e-9);
  const v = rand();
  return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export function fixturePlayers(): PlayerRecord[] {
  const players: PlayerRecord[] = [];
  let rank = 1;
  NFL_TEAM_ABBRS.forEach((team, t) => {
    for (const [position, count] of DEPTH) {
      for (let n = 1; n <= count; n++) {
        const i = t * 13 + players.length;
        const first = FIRST[(i * 7 + n) % FIRST.length];
        const last = LAST[(i * 11 + t) % LAST.length];
        players.push({
          id: `fx-${team}-${position}${n}`,
          fullName: `${first} ${last}`,
          firstName: first,
          lastName: last,
          position,
          team,
          jerseyNumber: ((i * 13) % 89) + 1,
          status: "Active",
          injuryStatus: null,
          injuryBodyPart: null,
          injuryNotes: null,
          age: 22 + (i % 12),
          yearsExp: i % 10,
          college: null,
          searchRank: n === 1 ? rank++ : 500 + rank++,
          active: true,
          gsisId: null,
          providerIds: { fixture: `fx-${team}-${position}${n}` },
        });
      }
    }
    players.push({
      id: team,
      fullName: `${team} D/ST`,
      firstName: team,
      lastName: "D/ST",
      position: "DST",
      team,
      jerseyNumber: null,
      status: "Active",
      injuryStatus: null,
      injuryBodyPart: null,
      injuryNotes: null,
      age: null,
      yearsExp: null,
      college: null,
      searchRank: 300 + t,
      active: true,
      gsisId: null,
      providerIds: { fixture: team },
    });
  });
  return players;
}

/** 18 weeks; four teams on bye in each of weeks 5–12. */
export function fixtureGames(season: number, now: Date = new Date()): GameRecord[] {
  const teams = [...NFL_TEAM_ABBRS];
  const rand = mulberry32(hash(`schedule-${season}`));
  const byeWeek = new Map(teams.map((team, i) => [team, 5 + (i % 8)]));
  const games: GameRecord[] = [];
  for (let week = 1; week <= 18; week++) {
    const playing = teams.filter((team) => byeWeek.get(team) !== week);
    // Rotate so opponents change from week to week.
    const shift = (week * 5) % playing.length;
    const order = [...playing.slice(shift), ...playing.slice(0, shift)];
    const half = order.length / 2;
    for (let i = 0; i < half; i++) {
      const home = order[i];
      const away = order[order.length - 1 - i];
      const kickoff = new Date(Date.UTC(season, 8, 13 + 7 * (week - 1), 17 + (i % 3) * 3, i % 3 === 2 ? 20 : 0));
      const final = now.getTime() > kickoff.getTime() + 4 * 3600_000;
      const live = !final && now.getTime() >= kickoff.getTime();
      games.push({
        id: `${season}_${String(week).padStart(2, "0")}_${away}_${home}`,
        season,
        week,
        seasonType: "REG",
        homeTeam: home,
        awayTeam: away,
        kickoff: kickoff.toISOString(),
        status: final ? "final" : live ? "in_progress" : "scheduled",
        homeScore: final ? 10 + Math.floor(rand() * 28) : null,
        awayScore: final ? 7 + Math.floor(rand() * 28) : null,
      });
    }
  }
  return games;
}

function playerLine(p: PlayerRecord, rand: () => number): StatLine {
  const depth = Number(p.id.slice(-1)) || 1;
  const s = depth === 1 ? 1 : depth === 2 ? 0.45 : 0.2;
  const pos = (n: number) => Math.max(0, Math.round(n));
  switch (p.position) {
    case "QB": {
      if (depth > 1 && rand() > 0.1) return {};
      const att = pos(normal(rand, 34, 5));
      const cmp = pos(att * (0.6 + rand() * 0.12));
      return clean({ pass_att: att, pass_cmp: cmp, pass_inc: att - cmp, pass_yd: pos(normal(rand, 245, 65)), pass_td: poisson(rand, 1.6), pass_int: poisson(rand, 0.7), rush_att: poisson(rand, 3), rush_yd: pos(normal(rand, 14, 12)), rush_td: poisson(rand, 0.12), fum_lost: poisson(rand, 0.12), pass_sacked: poisson(rand, 2.2) });
    }
    case "RB":
      return clean({ rush_att: pos(normal(rand, 15 * s, 4 * s)), rush_yd: pos(normal(rand, 68 * s, 30 * s)), rush_td: poisson(rand, 0.55 * s), rec_tgt: poisson(rand, 4 * s), rec: poisson(rand, 3 * s), rec_yd: pos(normal(rand, 22 * s, 15 * s)), rec_td: poisson(rand, 0.12 * s), fum_lost: poisson(rand, 0.06) });
    case "WR":
      return clean({ rec_tgt: poisson(rand, 8 * s), rec: poisson(rand, 5.5 * s), rec_yd: pos(normal(rand, 72 * s, 35 * s)), rec_td: poisson(rand, 0.45 * s), rush_yd: rand() < 0.1 ? pos(normal(rand, 8, 6)) : 0, fum_lost: poisson(rand, 0.03) });
    case "TE":
      return clean({ rec_tgt: poisson(rand, 6 * s), rec: poisson(rand, 4.2 * s), rec_yd: pos(normal(rand, 48 * s, 25 * s)), rec_td: poisson(rand, 0.35 * s) });
    case "K": {
      const misses = poisson(rand, 0.25);
      return clean({ pat_made: poisson(rand, 2.4), pat_miss: poisson(rand, 0.08), fg_0_39: poisson(rand, 0.9), fg_40_49: poisson(rand, 0.6), fg_50_59: poisson(rand, 0.3), fg_60p: poisson(rand, 0.02), fg_miss: misses });
    }
    default:
      return {};
  }
}

function clean(line: Record<string, number>): StatLine {
  return Object.fromEntries(Object.entries(line).filter(([, v]) => v > 0)) as StatLine;
}

export function fixtureWeekStats(season: number, week: number, games: GameRecord[], players = fixturePlayers()): StatLineRecord[] {
  const weekGames = games.filter((g) => g.season === season && g.week === week && g.status !== "scheduled");
  const out: StatLineRecord[] = [];
  for (const game of weekGames) {
    for (const team of [game.homeTeam, game.awayTeam]) {
      const opponent = team === game.homeTeam ? game.awayTeam : game.homeTeam;
      const pointsAllowed = team === game.homeTeam ? game.awayScore : game.homeScore;
      for (const p of players.filter((x) => x.team === team)) {
        const rand = mulberry32(hash(`${season}-${week}-${p.id}`));
        const stats: StatLine =
          p.position === "DST"
            ? (clean({
                dst_sack: poisson(rand, 2.4),
                dst_int: poisson(rand, 0.8),
                dst_fum_rec: poisson(rand, 0.6),
                dst_td: poisson(rand, 0.15),
                dst_safety: poisson(rand, 0.03),
                dst_blk_kick: poisson(rand, 0.05),
              }) as Record<string, number>)
            : playerLine(p, rand);
        if (p.position === "DST") {
          const line = stats as Record<string, number>;
          if (pointsAllowed !== null) line.dst_pts_allowed = pointsAllowed;
          line.dst_yds_allowed = Math.max(120, Math.round(normal(rand, 330, 60)));
        }
        out.push({ ref: { id: p.id }, name: p.fullName, gameId: game.id, season, week, team, opponent, stats, isFinal: game.status === "final" });
      }
    }
  }
  return out;
}

export function fixtureProvider(now: () => Date = () => new Date()): PlayerSource & ScheduleSource & StatsSource {
  return {
    name: "fixture",
    supportsLive: false,
    fetchPlayers: async () => fixturePlayers(),
    fetchGames: async (season) => fixtureGames(season, now()),
    fetchWeekStats: async (season, week, games) => fixtureWeekStats(season, week, games),
  };
}
