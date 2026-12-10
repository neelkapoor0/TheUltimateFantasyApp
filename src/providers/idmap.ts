import { parseCsv } from "@/lib/data/csv";
import { normalizeTeam } from "./teams";
import { fetchText, type PlayerRecord } from "./types";

/**
 * Box scores (nflverse) identify players by NFL gsis id; our player list
 * (Sleeper) only carries a gsis id for about a third of players. This fills
 * the rest from nflverse's own player table, which is free and openly
 * licensed, so every box-score line finds its player.
 *
 * Matching, most to least certain:
 *   1. the gsis id Sleeper already gives
 *   2. ESPN id (Sleeper and nflverse both carry it)
 *   3. a unique normalized name + position among recently active players
 *   4. a unique same-team, same-surname offensive player (nicknames such as
 *      "Mitch"/"Mitchell", or a WR listed as RB by the other source)
 * When two of our players claim one gsis id, the more certain match wins,
 * then the active player, then the one with a team; a full tie assigns none.
 */
export const NFLVERSE_PLAYERS_URL = "https://github.com/nflverse/nflverse-data/releases/download/players/players.csv";

export interface NflversePlayer {
  gsisId: string;
  name: string;
  position: string;
  team: string | null;
  espnId: string | null;
  lastSeason: number | null;
}

export type MatchMethod = "sleeper" | "espn" | "name" | "surname";
const RANK: Record<MatchMethod, number> = { sleeper: 0, espn: 1, name: 2, surname: 3 };
const OFFENSE = new Set(["QB", "RB", "WR", "TE", "K", "FB"]);
const SUFFIXES = new Set(["jr", "sr", "ii", "iii", "iv", "v"]);

/** "Velus Jones Jr." → "velus jones"; "Amon-Ra St. Brown" → "amon ra st brown". */
export function normalizeName(name: string | null | undefined): string {
  return (name ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[-.]/g, " ")
    .replace(/[^a-z ]/g, "")
    .split(/\s+/)
    .filter((w) => w && !SUFFIXES.has(w))
    .join(" ");
}

function surname(name: string): string {
  const words = normalizeName(name).split(" ");
  return words[words.length - 1] ?? "";
}

export function mapNflversePlayers(rows: Array<Record<string, string>>): NflversePlayer[] {
  return rows
    .filter((r) => r.gsis_id)
    .map((r) => ({
      gsisId: r.gsis_id.trim(),
      name: r.display_name || `${r.first_name} ${r.last_name}`,
      position: r.position,
      team: normalizeTeam(r.latest_team),
      espnId: r.espn_id?.trim() || null,
      lastSeason: Number(r.last_season) || null,
    }));
}

export interface ResolveResult {
  players: PlayerRecord[];
  counts: Record<MatchMethod | "none", number>;
}

/** Fill gsisId on every player we can match. Pure: no network, no clock. */
export function resolveGsisIds(players: PlayerRecord[], nflverse: NflversePlayer[], season: number): ResolveResult {
  const byEspn = new Map<string, string>();
  for (const n of nflverse) if (n.espnId) byEspn.set(n.espnId, n.gsisId);

  const recent = nflverse.filter((n) => n.lastSeason !== null && n.lastSeason >= season - 1 && OFFENSE.has(n.position));
  const direct = new Set(players.map((p) => p.gsisId).filter((g): g is string => !!g));
  const byName = new Map<string, NflversePlayer[]>();
  const bySurname = new Map<string, NflversePlayer[]>();
  for (const n of recent) {
    if (direct.has(n.gsisId)) continue; // already claimed by a certain match
    const nameKey = `${normalizeName(n.name)}|${n.position}`;
    byName.set(nameKey, [...(byName.get(nameKey) ?? []), n]);
    if (n.team) {
      const key = `${surname(n.name)}|${n.team}`;
      bySurname.set(key, [...(bySurname.get(key) ?? []), n]);
    }
  }

  const candidates: Array<{ index: number; gsis: string; method: MatchMethod }> = [];
  players.forEach((p, index) => {
    if (p.position === "DST") return;
    let match: { gsis: string; method: MatchMethod } | null = null;
    if (p.gsisId) match = { gsis: p.gsisId, method: "sleeper" };
    else if (p.providerIds.espn && byEspn.has(p.providerIds.espn)) match = { gsis: byEspn.get(p.providerIds.espn)!, method: "espn" };
    else {
      let named = byName.get(`${normalizeName(p.fullName)}|${p.position}`) ?? [];
      if (named.length > 1 && p.team) named = named.filter((n) => n.team === p.team);
      if (named.length === 1) match = { gsis: named[0].gsisId, method: "name" };
      else if (p.team) {
        const same = bySurname.get(`${surname(p.fullName)}|${p.team}`) ?? [];
        if (same.length === 1) match = { gsis: same[0].gsisId, method: "surname" };
      }
    }
    if (match) candidates.push({ index, ...match });
  });

  // One gsis id → one player.
  const claims = new Map<string, typeof candidates>();
  for (const c of candidates) claims.set(c.gsis, [...(claims.get(c.gsis) ?? []), c]);
  const winner = new Map<number, (typeof candidates)[number]>();
  for (const list of claims.values()) {
    const score = (c: (typeof candidates)[number]) => {
      const p = players[c.index];
      return RANK[c.method] * 4 + (p.active ? 0 : 2) + (p.team ? 0 : 1);
    };
    const sorted = [...list].sort((a, b) => score(a) - score(b));
    if (sorted.length > 1 && score(sorted[0]) === score(sorted[1])) continue;
    winner.set(sorted[0].index, sorted[0]);
  }

  const counts: ResolveResult["counts"] = { sleeper: 0, espn: 0, name: 0, surname: 0, none: 0 };
  const out = players.map((p, i) => {
    if (p.position === "DST") return p;
    const w = winner.get(i);
    counts[w?.method ?? "none"]++;
    return { ...p, gsisId: w?.gsis ?? null };
  });
  return { players: out, counts };
}

/** Download nflverse's player table. Best effort: callers carry on without it. */
export async function fetchNflversePlayers(): Promise<NflversePlayer[]> {
  return mapNflversePlayers(parseCsv(await fetchText(NFLVERSE_PLAYERS_URL, "nflverse", 180_000)));
}
