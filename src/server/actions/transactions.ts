"use server";

import { redirect } from "next/navigation";
import { refresh, revalidatePath } from "next/cache";
import { copy, fill } from "@/copy/en";
import { txCopy } from "@/copy/transactions";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { isClean } from "@/safety/word-filter";
import { getLeague } from "@/server/leagues";
import { getStandings } from "@/server/matchups";
import { errorState, type FormState } from "./form-state";
import { dbMessage, requireUser, str, uuid } from "./helpers";

/**
 * Free agents, waivers and trades. The database functions enforce every
 * rule (ownership, roster limits, kickoff locks, deadlines); these actions
 * validate the shape of the input and pass friendly errors through.
 */

const PLAYER_ID = /^[A-Za-z0-9_-]{1,32}$/;
const playerId = (formData: FormData, key: string) => {
  const v = str(formData, key);
  return PLAYER_ID.test(v) ? v : null;
};

function refreshLeague(leagueId: string) {
  revalidatePath(`/leagues/${leagueId}`, "layout");
  refresh();
}

/**
 * After a move, the player's row often leaves the filtered list (and its
 * message with it), so go back to the list with a flash in the URL.
 */
function backWithFlash(formData: FormData, leagueId: string, done: "add" | "claim" | "drop", playerId: string): never {
  const raw = str(formData, "back");
  const base = `/leagues/${leagueId}/players`;
  const back = raw === base || raw.startsWith(`${base}?`) ? raw : base;
  const url = new URL(back, "http://x");
  url.searchParams.set("done", done);
  url.searchParams.set("p", playerId);
  redirect(`${url.pathname}${url.search}`);
}

// ---------------------------------------------------------------------------
// Free agency
// ---------------------------------------------------------------------------

export async function addPlayer(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const leagueId = uuid(formData, "leagueId");
  const teamId = uuid(formData, "teamId");
  const add = playerId(formData, "playerId");
  const drop = str(formData, "drop") ? playerId(formData, "drop") : null;
  if (!leagueId || !teamId || !add || (str(formData, "drop") && !drop)) return errorState(copy.common.somethingWrong);
  const supabase = await createClient();
  const { error } = await supabase.rpc("add_free_agent", { p_team: teamId, p_add: add, p_drop: drop });
  if (error) return errorState(dbMessage(error));
  refreshLeague(leagueId);
  backWithFlash(formData, leagueId, "add", add);
}

export async function dropPlayer(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const leagueId = uuid(formData, "leagueId");
  const teamId = uuid(formData, "teamId");
  const player = playerId(formData, "playerId");
  if (!leagueId || !teamId || !player) return errorState(copy.common.somethingWrong);
  const supabase = await createClient();
  const { error } = await supabase.rpc("drop_player", { p_team: teamId, p_player: player });
  if (error) return errorState(dbMessage(error));
  refreshLeague(leagueId);
  backWithFlash(formData, leagueId, "drop", player);
}

// ---------------------------------------------------------------------------
// Waiver claims
// ---------------------------------------------------------------------------

export async function submitClaim(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const leagueId = uuid(formData, "leagueId");
  const teamId = uuid(formData, "teamId");
  const add = playerId(formData, "playerId");
  const drop = str(formData, "drop") ? playerId(formData, "drop") : null;
  const rawBid = str(formData, "bid");
  const bid = rawBid === "" ? 0 : Number(rawBid);
  if (!leagueId || !teamId || !add || (str(formData, "drop") && !drop) || !Number.isInteger(bid) || bid < 0 || bid > 100000) {
    return errorState(copy.common.somethingWrong);
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("submit_claim", { p_team: teamId, p_add: add, p_drop: drop, p_bid: bid });
  if (error) return errorState(dbMessage(error));
  refreshLeague(leagueId);
  backWithFlash(formData, leagueId, "claim", add);
}

export async function cancelClaim(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const leagueId = uuid(formData, "leagueId");
  const claimId = uuid(formData, "claimId");
  if (!leagueId || !claimId) return errorState(copy.common.somethingWrong);
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_claim", { p_claim: claimId });
  if (error) return errorState(dbMessage(error));
  refreshLeague(leagueId);
  return { status: "success", message: txCopy.claims.cancelled };
}

/** Move one claim up or down in the team's order. */
export async function moveClaim(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const leagueId = uuid(formData, "leagueId");
  const teamId = uuid(formData, "teamId");
  const claimId = uuid(formData, "claimId");
  const dir = str(formData, "dir") === "up" ? -1 : 1;
  if (!leagueId || !teamId || !claimId) return errorState(copy.common.somethingWrong);
  const supabase = await createClient();
  const { data } = await supabase.from("waiver_claims").select("id").eq("team_id", teamId).eq("status", "pending").order("rank").order("created_at");
  const ids = (data ?? []).map((r) => r.id as string);
  const i = ids.indexOf(claimId);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= ids.length) return { status: "idle" };
  [ids[i], ids[j]] = [ids[j], ids[i]];
  const { error } = await supabase.rpc("reorder_claims", { p_team: teamId, p_claims: ids });
  if (error) return errorState(dbMessage(error));
  refreshLeague(leagueId);
  return { status: "success" };
}

export async function runWaiversNow(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const leagueId = uuid(formData, "leagueId");
  const seasonId = uuid(formData, "seasonId");
  if (!leagueId || !seasonId) return errorState(copy.common.somethingWrong);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("commissioner_run_waivers", { p_season: seasonId });
  if (error) return errorState(dbMessage(error));
  refreshLeague(leagueId);
  return { status: "success", message: fill(txCopy.commish.ran, { n: String(data ?? 0) }) };
}

/** Rolling priority from worst record to best (ties: fewer points first). */
export async function resetWaiverOrder(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const leagueId = uuid(formData, "leagueId");
  if (!leagueId) return errorState(copy.common.somethingWrong);
  const league = await getLeague(leagueId, user);
  if (!league.isAdmin) return errorState(copy.common.somethingWrong);
  const { rows } = await getStandings(league);
  const ranked = rows.length === league.teams.length ? [...rows].sort((a, b) => b.rank - a.rank).map((r) => r.teamId) : [...league.teams].reverse().map((t) => t.id);
  const supabase = await createClient();
  const { error } = await supabase.rpc("commissioner_set_waiver_order", { p_season: league.seasonId, p_teams: ranked });
  if (error) return errorState(dbMessage(error));
  refreshLeague(leagueId);
  return { status: "success", message: txCopy.commish.reset };
}

// ---------------------------------------------------------------------------
// Trades
// ---------------------------------------------------------------------------

export async function proposeTrade(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const leagueId = uuid(formData, "leagueId");
  const fromTeam = uuid(formData, "fromTeam");
  const toTeam = uuid(formData, "toTeam");
  const parent = str(formData, "parent") ? uuid(formData, "parent") : null;
  const ids = (key: string) =>
    formData
      .getAll(key)
      .map((v) => (typeof v === "string" ? v : ""))
      .filter((v) => PLAYER_ID.test(v));
  const give = [...new Set(ids("give"))];
  const get = [...new Set(ids("get"))];
  const note = str(formData, "note").slice(0, 280);
  if (!leagueId || !fromTeam || !toTeam || (str(formData, "parent") && !parent)) return errorState(copy.common.somethingWrong);
  if (give.length + get.length === 0) return errorState(txCopy.trades.builder.empty);
  if (note && !isClean(note)) return errorState("", { fieldErrors: { note: txCopy.trades.builder.noteBlocked }, values: { note } });

  // propose_trade is service-only (so the note always passes the word filter); it re-checks the actor.
  const { data, error } = await createAdminClient().rpc("propose_trade", {
    p_actor: user.id,
    p_from_team: fromTeam,
    p_to_team: toTeam,
    p_give: give,
    p_get: get,
    p_note: note || null,
    p_parent: parent,
  });
  if (error) return errorState(dbMessage(error), { values: { note } });
  refreshLeague(leagueId);
  redirect(`/leagues/${leagueId}/trades?sent=${data}`);
}

async function tradeAction(
  formData: FormData,
  run: (supabase: Awaited<ReturnType<typeof createClient>>, tradeId: string) => Promise<FormState>,
  { showTrade = false } = {},
): Promise<FormState> {
  await requireUser();
  const leagueId = uuid(formData, "leagueId");
  const tradeId = uuid(formData, "tradeId");
  if (!leagueId || !tradeId) return errorState(copy.common.somethingWrong);
  const result = await run(await createClient(), tradeId);
  if (result.status === "error") return result;
  refreshLeague(leagueId);
  // The card moves to another list after an answer; show the trade itself with the outcome.
  if (showTrade && result.message) redirect(`/leagues/${leagueId}/trades/${tradeId}?done=${encodeURIComponent(resultKey(result.message))}`);
  return result;
}

const resultKey = (message: string) =>
  (Object.entries(txCopy.trades.result).find(([, text]) => text === message)?.[0] as string | undefined) ?? "";

function tradeResult(data: unknown): FormState {
  const key = String(data ?? "");
  const known = txCopy.trades.result[key as keyof typeof txCopy.trades.result];
  // Anything else is the database's reason the trade couldn't go through.
  return known ? { status: "success", message: known } : { status: "error", message: key || copy.common.somethingWrong };
}

export async function respondTrade(_prev: FormState, formData: FormData): Promise<FormState> {
  const accept = str(formData, "accept") === "1";
  return tradeAction(formData, async (supabase, tradeId) => {
    const { data, error } = await supabase.rpc("respond_trade", { p_trade: tradeId, p_accept: accept });
    return error ? errorState(dbMessage(error)) : tradeResult(data);
  }, { showTrade: true });
}

export async function cancelTrade(_prev: FormState, formData: FormData): Promise<FormState> {
  return tradeAction(formData, async (supabase, tradeId) => {
    const { error } = await supabase.rpc("cancel_trade", { p_trade: tradeId });
    return error ? errorState(dbMessage(error)) : { status: "success", message: txCopy.trades.result.cancelled };
  });
}

export async function voteTrade(_prev: FormState, formData: FormData): Promise<FormState> {
  return tradeAction(formData, async (supabase, tradeId) => {
    const { error } = await supabase.rpc("vote_trade", { p_trade: tradeId });
    return error ? errorState(dbMessage(error)) : { status: "success", message: txCopy.trades.result.voted };
  });
}

export async function reviewTrade(_prev: FormState, formData: FormData): Promise<FormState> {
  const approve = str(formData, "approve") === "1";
  return tradeAction(formData, async (supabase, tradeId) => {
    const { data, error } = await supabase.rpc("commissioner_review_trade", { p_trade: tradeId, p_approve: approve });
    return error ? errorState(dbMessage(error)) : tradeResult(data);
  }, { showTrade: true });
}
