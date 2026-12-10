import type { Position } from "@/domain/settings/schema";
import { normalizeTeam } from "./teams";
import { fetchText, ProviderError, type PlayerRecord, type PlayerSource, type TrendingRecord } from "./types";

/**
 * Sleeper's public, documented API (https://docs.sleeper.com/). No key.
 * Their guidance: call /players/nfl at most once a day, stay under
 * 1,000 requests a minute. We call it once a day.
 */
const PLAYERS_URL = "https://api.sleeper.app/v1/players/nfl";
/** Most added / dropped over the last day, across Sleeper's users. */
const TRENDING_URL = (kind: "add" | "drop") => `https://api.sleeper.app/v1/players/nfl/trending/${kind}?lookback_hours=24&limit=25`;

const POSITION_MAP: Record<string, Position> = { QB: "QB", RB: "RB", WR: "WR", TE: "TE", K: "K", DEF: "DST" };

interface SleeperPlayer {
  player_id?: string;
  full_name?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  position?: string | null;
  team?: string | null;
  number?: number | string | null;
  status?: string | null;
  injury_status?: string | null;
  injury_body_part?: string | null;
  injury_notes?: string | null;
  age?: number | null;
  years_exp?: number | null;
  college?: string | null;
  search_rank?: number | null;
  active?: boolean | null;
  gsis_id?: string | null;
  espn_id?: number | string | null;
  yahoo_id?: number | string | null;
  sportradar_id?: string | null;
}

const clean = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const int = (v: unknown) => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.trunc(n) : null;
};

/** Map one Sleeper player; null for positions we don't use or retired players. */
export function mapSleeperPlayer(id: string, p: SleeperPlayer): PlayerRecord | null {
  const position = POSITION_MAP[p.position ?? ""];
  if (!position) return null;
  const team = normalizeTeam(p.team);
  const active = p.active === true || position === "DST";
  // Skip long-retired players without a team to keep the table lean.
  if (!active && !team) return null;

  const isDefense = position === "DST";
  const fullName = isDefense
    ? `${clean(p.first_name) ?? ""} ${clean(p.last_name) ?? ""}`.trim() || `${id} D/ST`
    : (clean(p.full_name) ?? `${clean(p.first_name) ?? ""} ${clean(p.last_name) ?? ""}`.trim());
  if (!fullName) return null;

  const providerIds: Record<string, string> = { sleeper: id };
  for (const [key, value] of [["espn", p.espn_id], ["yahoo", p.yahoo_id], ["sportradar", p.sportradar_id]] as const) {
    const v = value === null || value === undefined ? null : String(value).trim();
    if (v) providerIds[key] = v;
  }

  return {
    id: isDefense ? (team ?? id) : id,
    fullName: isDefense ? `${fullName} D/ST` : fullName,
    firstName: clean(p.first_name),
    lastName: clean(p.last_name),
    position,
    team: isDefense ? (team ?? normalizeTeam(id)) : team,
    jerseyNumber: int(p.number),
    status: clean(p.status),
    injuryStatus: clean(p.injury_status),
    injuryBodyPart: clean(p.injury_body_part),
    injuryNotes: clean(p.injury_notes)?.slice(0, 200) ?? null,
    age: int(p.age),
    yearsExp: int(p.years_exp),
    college: clean(p.college),
    searchRank: int(p.search_rank),
    active,
    gsisId: clean(p.gsis_id),
    providerIds,
  };
}

export function mapSleeperPlayers(json: Record<string, SleeperPlayer>): PlayerRecord[] {
  const out: PlayerRecord[] = [];
  const seen = new Set<string>();
  for (const [id, p] of Object.entries(json)) {
    const mapped = mapSleeperPlayer(p.player_id ?? id, p);
    if (mapped && !seen.has(mapped.id)) {
      seen.add(mapped.id);
      out.push(mapped);
    }
  }
  return out;
}

/**
 * Map Sleeper's trending list ([{ player_id, count }], most first). Team
 * defenses come back as team codes, which is how we key them too.
 */
export function mapSleeperTrending(kind: "add" | "drop", json: unknown): TrendingRecord[] {
  if (!Array.isArray(json)) throw new ProviderError("sleeper", "unexpected trending response");
  const out: TrendingRecord[] = [];
  for (const item of json) {
    const id = item && typeof item === "object" ? String((item as { player_id?: unknown }).player_id ?? "").trim() : "";
    const count = Number((item as { count?: unknown })?.count);
    if (!id || !Number.isFinite(count) || count < 0) continue;
    const playerId = /^[A-Z]{2,3}$/.test(id) ? (normalizeTeam(id) ?? id) : id;
    if (out.some((r) => r.playerId === playerId)) continue;
    out.push({ kind, playerId, count: Math.round(count), rank: out.length + 1 });
  }
  return out;
}

export const sleeperPlayers: PlayerSource = {
  name: "sleeper",
  async fetchTrending(kind) {
    const text = await fetchText(TRENDING_URL(kind), "sleeper", 30_000);
    try {
      return mapSleeperTrending(kind, JSON.parse(text));
    } catch (error) {
      if (error instanceof ProviderError) throw error;
      throw new ProviderError("sleeper", "trending response wasn't JSON");
    }
  },
  async fetchPlayers() {
    const text = await fetchText(PLAYERS_URL, "sleeper", 120_000);
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new ProviderError("sleeper", "players response wasn't JSON");
    }
    if (!json || typeof json !== "object") throw new ProviderError("sleeper", "unexpected players response");
    return mapSleeperPlayers(json as Record<string, SleeperPlayer>);
  },
};
