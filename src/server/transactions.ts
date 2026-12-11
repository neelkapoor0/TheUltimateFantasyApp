import "server-only";
import { cache } from "react";
import { fantasyPoints, type StatLine } from "@/domain/scoring/engine";
import type { Position } from "@/domain/settings/schema";
import { createClient } from "@/lib/supabase/server";
import type { LeagueDetail } from "@/server/leagues";
import { leagueCurrentWeek } from "@/server/matchups";
import type { BrowseRow, PlayerSort } from "@/server/players";
import { projectionsFor } from "@/server/players";

/**
 * Run whatever is due in the league (waiver runs, trades past review).
 * Cheap when nothing is due; once per request. Failures never break a page.
 */
export const tickLeague = cache(async (seasonId: string): Promise<void> => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("league_tick", { p_season: seasonId });
  if (error && error.code !== "P0002") console.error("[league_tick]", error.code, error.message);
});

export const movesOpen = (league: Pick<LeagueDetail, "phase" | "status">) =>
  league.status === "active" && (league.phase === "regular" || league.phase === "playoffs");

// ---------------------------------------------------------------------------
// Player pool
// ---------------------------------------------------------------------------

export type PoolStatus = "available" | "free_agents" | "waivers" | "rostered" | "all";
export const POOL_STATUSES: readonly PoolStatus[] = ["available", "free_agents", "waivers", "rostered"];

export interface PoolRow extends BrowseRow {
  owner_team_id: string | null;
  waiver_clears_at: string | null;
}

export async function leaguePool(
  seasonId: string,
  opts: { q?: string; position?: string; status?: PoolStatus; sort?: PlayerSort; page?: number; pageSize?: number },
): Promise<{ players: PoolRow[]; total: number; pageSize: number }> {
  const supabase = await createClient();
  const pageSize = opts.pageSize ?? 40;
  const page = Math.max(0, opts.page ?? 0);
  const q = opts.q?.trim().replace(/[%_\\,()]/g, "") || null;
  const { data, error } = await supabase.rpc("league_player_pool", {
    p_season: seasonId,
    p_q: q,
    p_position: opts.position || null,
    p_status: opts.status ?? "available",
    p_sort: opts.sort ?? "rank",
    p_limit: (page + 1) * pageSize,
    p_offset: 0,
  });
  if (error) throw new Error(`player pool: ${error.message}`);
  type Raw = PoolRow & { total_count: number | string; ppr_points: number | string; proj_points: number | string | null };
  const rows = (data ?? []) as Raw[];
  return {
    players: rows.map((r) => ({ ...r, ppr_points: Number(r.ppr_points), proj_points: r.proj_points === null ? null : Number(r.proj_points) })),
    total: rows.length ? Number(rows[0].total_count) : 0,
    pageSize,
  };
}

// ---------------------------------------------------------------------------
// Rosters
// ---------------------------------------------------------------------------

export interface RosterPlayer {
  id: string;
  name: string;
  position: Position;
  team: string | null;
  injuryStatus: string | null;
  /** This week's projection in the league's scoring. */
  projected: number | null;
  /** His NFL team has no game this week. */
  bye: boolean;
}

/** Rosters for the given teams, with projections in league scoring, best first. */
export async function teamRosters(league: LeagueDetail, teamIds: string[]): Promise<Map<string, RosterPlayer[]>> {
  const out = new Map<string, RosterPlayer[]>(teamIds.map((id) => [id, []]));
  if (teamIds.length === 0) return out;
  const supabase = await createClient();
  const { data } = await supabase
    .from("roster_entries")
    .select("team_id, player:nfl_players(id, full_name, position, team, injury_status, search_rank)")
    .in("team_id", teamIds);
  type Row = { team_id: string; player: { id: string; full_name: string; position: Position; team: string | null; injury_status: string | null; search_rank: number | null } | null };
  const rows = ((data ?? []) as unknown as Row[]).filter((r) => r.player);
  const week = await leagueCurrentWeek(league.seasonId);
  const [proj, { data: games }] = await Promise.all([
    projectionsFor(
      rows.map((r) => r.player!.id),
      league.season,
      week,
    ),
    supabase.from("nfl_games").select("home_team, away_team").eq("season", league.season).eq("week", week),
  ]);
  const playing = new Set((games ?? []).flatMap((g) => [g.home_team as string, g.away_team as string]));
  for (const r of rows) {
    const p = r.player!;
    const stats = proj.get(p.id);
    out.get(r.team_id)?.push({
      id: p.id,
      name: p.full_name,
      position: p.position,
      team: p.team,
      injuryStatus: p.injury_status,
      projected: stats ? fantasyPoints(stats as StatLine, league.settings.scoring, p.position) : null,
      bye: playing.size > 0 && !!p.team && !playing.has(p.team),
    });
  }
  const order: Record<string, number> = { QB: 0, RB: 1, WR: 2, TE: 3, K: 4, DST: 5 };
  for (const list of out.values()) list.sort((a, b) => (order[a.position] ?? 9) - (order[b.position] ?? 9) || (b.projected ?? -1) - (a.projected ?? -1));
  return out;
}

// ---------------------------------------------------------------------------
// Waiver claims
// ---------------------------------------------------------------------------

export interface ClaimRow {
  id: string;
  playerId: string;
  playerName: string;
  position: Position;
  team: string | null;
  dropId: string | null;
  dropName: string | null;
  bid: number;
  rank: number;
  status: "pending" | "won" | "lost" | "failed" | "cancelled";
  result: string | null;
  processedAt: string | null;
}

/** The team's claims (RLS: only its own managers can see them). */
export async function teamClaims(teamId: string): Promise<{ pending: ClaimRow[]; recent: ClaimRow[] }> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("waiver_claims")
    .select(
      "id, player_id, drop_player_id, bid, rank, status, result, processed_at, created_at, player:nfl_players!waiver_claims_player_id_fkey(full_name, position, team), drop:nfl_players!waiver_claims_drop_player_id_fkey(full_name)",
    )
    .eq("team_id", teamId)
    .order("created_at", { ascending: false })
    .limit(40);
  type Row = {
    id: string;
    player_id: string;
    drop_player_id: string | null;
    bid: number;
    rank: number;
    status: ClaimRow["status"];
    result: string | null;
    processed_at: string | null;
    player: { full_name: string; position: Position; team: string | null } | null;
    drop: { full_name: string } | null;
  };
  const rows = ((data ?? []) as unknown as Row[]).map(
    (r): ClaimRow => ({
      id: r.id,
      playerId: r.player_id,
      playerName: r.player?.full_name ?? r.player_id,
      position: r.player?.position ?? "WR",
      team: r.player?.team ?? null,
      dropId: r.drop_player_id,
      dropName: r.drop?.full_name ?? null,
      bid: r.bid,
      rank: r.rank,
      status: r.status,
      result: r.result,
      processedAt: r.processed_at,
    }),
  );
  return {
    pending: rows.filter((r) => r.status === "pending").sort((a, b) => a.rank - b.rank),
    recent: rows.filter((r) => r.status !== "pending" && r.status !== "cancelled").slice(0, 8),
  };
}

/** When the next scheduled waiver run happens. */
export async function nextWaiverRun(league: LeagueDetail): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("next_waiver_run", {
    p_settings: league.settings,
    p_tz: league.timeZone,
    p_after: new Date().toISOString(),
  });
  return (data as string | null) ?? null;
}

// ---------------------------------------------------------------------------
// Activity log
// ---------------------------------------------------------------------------

export interface MoveItem {
  playerId: string;
  name: string;
  position: Position | null;
  /** NFL team, for the face and logo. */
  team: string | null;
  from: string | null;
  to: string | null;
}
export interface MoveRow {
  id: string;
  kind: "add" | "drop" | "claim" | "trade" | "commissioner";
  teamId: string | null;
  otherTeamId: string | null;
  coins: number | null;
  createdAt: string;
  items: MoveItem[];
}

export async function recentMoves(seasonId: string, limit = 12): Promise<MoveRow[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("transactions")
    .select("id, kind, team_id, other_team_id, coins, created_at, items:transaction_items(player_id, from_team_id, to_team_id, player:nfl_players(full_name, position, team))")
    .eq("season_id", seasonId)
    .order("created_at", { ascending: false })
    .limit(limit);
  type Row = {
    id: string;
    kind: MoveRow["kind"];
    team_id: string | null;
    other_team_id: string | null;
    coins: number | null;
    created_at: string;
    items: Array<{ player_id: string; from_team_id: string | null; to_team_id: string | null; player: { full_name: string; position: Position; team: string | null } | null }>;
  };
  return ((data ?? []) as unknown as Row[]).map((r) => ({
    id: r.id,
    kind: r.kind,
    teamId: r.team_id,
    otherTeamId: r.other_team_id,
    coins: r.coins,
    createdAt: r.created_at,
    items: r.items.map((i) => ({ playerId: i.player_id, name: i.player?.full_name ?? i.player_id, position: i.player?.position ?? null, team: i.player?.team ?? null, from: i.from_team_id, to: i.to_team_id })),
  }));
}

// ---------------------------------------------------------------------------
// Trades
// ---------------------------------------------------------------------------

export type TradeStatus = "proposed" | "in_review" | "completed" | "rejected" | "cancelled" | "countered" | "vetoed" | "failed";

export interface TradeRow {
  id: string;
  status: TradeStatus;
  proposerTeamId: string;
  receiverTeamId: string;
  note: string | null;
  parentTradeId: string | null;
  createdAt: string;
  reviewEndsAt: string | null;
  processedAt: string | null;
  result: string | null;
  items: Array<{ playerId: string; name: string; position: Position; team: string | null; fromTeamId: string }>;
  voteTeamIds: string[];
  /** Accepted, review over, but waiting for a locked player's game to end. */
  deferred: boolean;
}

const TRADE_SELECT =
  "id, status, proposer_team_id, receiver_team_id, note, parent_trade_id, created_at, review_ends_at, processed_at, result, items:trade_items(player_id, from_team_id, player:nfl_players(full_name, position, team)), votes:trade_votes(team_id)";

type TradeRaw = {
  id: string;
  status: TradeStatus;
  proposer_team_id: string;
  receiver_team_id: string;
  note: string | null;
  parent_trade_id: string | null;
  created_at: string;
  review_ends_at: string | null;
  processed_at: string | null;
  result: string | null;
  items: Array<{ player_id: string; from_team_id: string; player: { full_name: string; position: Position; team: string | null } | null }>;
  votes: Array<{ team_id: string }>;
};

function toTrade(r: TradeRaw): TradeRow {
  return {
    id: r.id,
    status: r.status,
    proposerTeamId: r.proposer_team_id,
    receiverTeamId: r.receiver_team_id,
    note: r.note,
    parentTradeId: r.parent_trade_id,
    createdAt: r.created_at,
    reviewEndsAt: r.review_ends_at,
    processedAt: r.processed_at,
    result: r.result,
    items: r.items.map((i) => ({
      playerId: i.player_id,
      name: i.player?.full_name ?? i.player_id,
      position: i.player?.position ?? "WR",
      team: i.player?.team ?? null,
      fromTeamId: i.from_team_id,
    })),
    voteTeamIds: r.votes.map((v) => v.team_id),
    deferred: r.status === "in_review" && r.review_ends_at !== null && Date.parse(r.review_ends_at) <= Date.now(),
  };
}

/** Trades this user can see (RLS: their own offers, plus accepted ones league-wide). */
export async function listTrades(seasonId: string): Promise<TradeRow[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("trades").select(TRADE_SELECT).eq("season_id", seasonId).order("created_at", { ascending: false }).limit(60);
  return ((data ?? []) as unknown as TradeRaw[]).map(toTrade);
}

export async function getTrade(tradeId: string): Promise<TradeRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(tradeId)) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("trades").select(TRADE_SELECT).eq("id", tradeId).maybeSingle();
  return data ? toTrade(data as unknown as TradeRaw) : null;
}

export async function playerName(id: string): Promise<string> {
  const supabase = await createClient();
  const { data } = await supabase.from("nfl_players").select("full_name").eq("id", id).maybeSingle();
  return (data?.full_name as string | undefined) ?? id;
}
