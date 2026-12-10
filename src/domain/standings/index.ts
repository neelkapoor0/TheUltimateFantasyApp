import type { Tiebreaker } from "@/domain/settings/schema";

export interface MatchupResult {
  week: number;
  home: string;
  away: string | null;
  homePoints: number;
  awayPoints: number;
  final: boolean;
}

export interface StandingRow {
  teamId: string;
  wins: number;
  losses: number;
  ties: number;
  pointsFor: number;
  pointsAgainst: number;
  /** Winning percentage, ties count as half. */
  pct: number;
  rank: number;
  streak: string;
}

/**
 * Regular-season standings from final matchups, ordered by record then the
 * league's tiebreakers. Byes count as nothing (no win, no loss).
 */
export function computeStandings(teamIds: string[], results: MatchupResult[], tiebreakers: Tiebreaker[], seed = 1): StandingRow[] {
  const rows = new Map<string, StandingRow & { log: string[] }>(
    teamIds.map((id) => [id, { teamId: id, wins: 0, losses: 0, ties: 0, pointsFor: 0, pointsAgainst: 0, pct: 0, rank: 0, streak: "", log: [] }]),
  );
  const h2h = new Map<string, number>(); // "a|b" → a's wins minus losses vs b

  for (const m of results.filter((r) => r.final).sort((a, b) => a.week - b.week)) {
    const home = rows.get(m.home);
    if (!home) continue;
    home.pointsFor += m.homePoints;
    if (!m.away) continue;
    const away = rows.get(m.away);
    if (!away) continue;
    away.pointsFor += m.awayPoints;
    home.pointsAgainst += m.awayPoints;
    away.pointsAgainst += m.homePoints;
    const diff = Math.round((m.homePoints - m.awayPoints) * 100);
    if (diff > 0) {
      home.wins++;
      away.losses++;
      home.log.push("W");
      away.log.push("L");
    } else if (diff < 0) {
      away.wins++;
      home.losses++;
      away.log.push("W");
      home.log.push("L");
    } else {
      home.ties++;
      away.ties++;
      home.log.push("T");
      away.log.push("T");
    }
    const sign = Math.sign(diff);
    h2h.set(`${m.home}|${m.away}`, (h2h.get(`${m.home}|${m.away}`) ?? 0) + sign);
    h2h.set(`${m.away}|${m.home}`, (h2h.get(`${m.away}|${m.home}`) ?? 0) - sign);
  }

  const list = [...rows.values()].map((r) => {
    const games = r.wins + r.losses + r.ties;
    r.pct = games ? (r.wins + r.ties / 2) / games : 0;
    r.pointsFor = round2(r.pointsFor);
    r.pointsAgainst = round2(r.pointsAgainst);
    r.streak = streakOf(r.log);
    return r;
  });

  const randomOrder = new Map(list.map((r) => [r.teamId, hash(`${seed}:${r.teamId}`)]));
  const compare = (a: StandingRow, b: StandingRow): number => {
    if (b.pct !== a.pct) return b.pct - a.pct;
    for (const tb of tiebreakers) {
      let d = 0;
      if (tb === "points_for") d = b.pointsFor - a.pointsFor;
      else if (tb === "points_against") d = a.pointsAgainst - b.pointsAgainst;
      else if (tb === "h2h") d = (h2h.get(`${b.teamId}|${a.teamId}`) ?? 0) - (h2h.get(`${a.teamId}|${b.teamId}`) ?? 0);
      else if (tb === "random") d = (randomOrder.get(a.teamId) ?? 0) - (randomOrder.get(b.teamId) ?? 0);
      if (d !== 0) return d;
    }
    return a.teamId.localeCompare(b.teamId);
  };

  list.sort(compare);
  list.forEach((r, i) => (r.rank = i + 1));
  return list.map((r) => {
    const { log, ...row } = r;
    void log;
    return row;
  });
}

function streakOf(log: string[]): string {
  if (log.length === 0) return "";
  const last = log[log.length - 1];
  let n = 0;
  for (let i = log.length - 1; i >= 0 && log[i] === last; i--) n++;
  return `${last}${n}`;
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
