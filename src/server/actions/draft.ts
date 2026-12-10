"use server";

import { refresh, revalidatePath } from "next/cache";
import { copy } from "@/copy/en";
import { draftCopy } from "@/copy/draft";
import { createClient } from "@/lib/supabase/server";
import { draftSnapshot, type DraftSnapshot } from "@/server/draft";
import { errorState, type FormState } from "./form-state";
import { dbMessage, requireUser, str, UUID, uuid } from "./helpers";

/** Draft lobby and room actions. The database checks turns, roles and availability. */

const PLAYER_ID = /^[A-Za-z0-9_-]{1,32}$/;

function refreshDraft(leagueId: string) {
  revalidatePath(`/leagues/${leagueId}`, "layout");
  refresh();
}

async function rpcForm(formData: FormData, fn: string, args: (f: FormData) => Record<string, unknown> | null, success?: string): Promise<FormState> {
  await requireUser();
  const leagueId = uuid(formData, "leagueId");
  const a = args(formData);
  if (!leagueId || !a) return errorState(copy.common.somethingWrong);
  const supabase = await createClient();
  const { error } = await supabase.rpc(fn, a);
  if (error) return errorState(dbMessage(error));
  refreshDraft(leagueId);
  return { status: "success", message: success };
}

const season = (f: FormData) => {
  const id = uuid(f, "seasonId");
  return id ? { p_season: id } : null;
};

// ---------------------------------------------------------------------------
// Lobby
// ---------------------------------------------------------------------------

export async function scheduleDraft(_prev: FormState, formData: FormData): Promise<FormState> {
  return rpcForm(
    formData,
    "schedule_draft",
    (f) => {
      const id = uuid(f, "seasonId");
      const raw = str(f, "startsAt");
      if (!id) return null;
      if (!raw) return { p_season: id, p_starts_at: null };
      const at = new Date(raw);
      return Number.isNaN(at.getTime()) ? null : { p_season: id, p_starts_at: at.toISOString() };
    },
    draftCopy.lobby.saved,
  );
}

/** Move one team up/down in the order, or shuffle (dir=shuffle). */
export async function moveDraftOrder(_prev: FormState, formData: FormData): Promise<FormState> {
  return rpcForm(formData, "set_draft_order", (f) => {
    const id = uuid(f, "seasonId");
    if (!id) return null;
    if (str(f, "dir") === "shuffle") return { p_season: id, p_teams: null };
    const order = str(f, "order").split(",");
    const team = uuid(f, "teamId");
    if (!team || !order.every((t) => UUID.test(t))) return null;
    const i = order.indexOf(team);
    const j = i + (str(f, "dir") === "up" ? -1 : 1);
    if (i < 0 || j < 0 || j >= order.length) return null;
    [order[i], order[j]] = [order[j], order[i]];
    return { p_season: id, p_teams: order };
  });
}

export async function startDraft(_prev: FormState, formData: FormData): Promise<FormState> {
  return rpcForm(formData, "start_draft", season, draftCopy.lobby.started);
}

export async function setAutopilot(_prev: FormState, formData: FormData): Promise<FormState> {
  return rpcForm(formData, "set_draft_autopilot", (f) => {
    const team = uuid(f, "teamId");
    return team ? { p_team: team, p_on: str(f, "on") === "1" } : null;
  });
}

export async function pauseDraft(_prev: FormState, formData: FormData): Promise<FormState> {
  return rpcForm(formData, "pause_draft", season);
}
export async function resumeDraft(_prev: FormState, formData: FormData): Promise<FormState> {
  return rpcForm(formData, "resume_draft", season);
}
export async function undoPick(_prev: FormState, formData: FormData): Promise<FormState> {
  return rpcForm(formData, "undo_pick", season);
}

// ---------------------------------------------------------------------------
// Room (called directly from the client component)
// ---------------------------------------------------------------------------

export interface PickResult {
  ok: boolean;
  message?: string;
}

export async function makePick(input: { leagueId: string; seasonId: string; overall: number; playerId: string }): Promise<PickResult> {
  await requireUser();
  if (!UUID.test(input.leagueId) || !UUID.test(input.seasonId) || !Number.isInteger(input.overall) || !PLAYER_ID.test(input.playerId)) {
    return { ok: false, message: copy.common.somethingWrong };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("make_pick", { p_season: input.seasonId, p_overall: input.overall, p_player: input.playerId });
  if (error) return { ok: false, message: dbMessage(error) };
  revalidatePath(`/leagues/${input.leagueId}`, "layout");
  return { ok: true };
}

export async function autopickNow(input: { leagueId: string; seasonId: string; overall: number }): Promise<PickResult> {
  await requireUser();
  if (!UUID.test(input.leagueId) || !UUID.test(input.seasonId) || !Number.isInteger(input.overall)) return { ok: false, message: copy.common.somethingWrong };
  const supabase = await createClient();
  const { error } = await supabase.rpc("commissioner_autopick", { p_season: input.seasonId, p_overall: input.overall });
  if (error) return { ok: false, message: dbMessage(error) };
  revalidatePath(`/leagues/${input.leagueId}`, "layout");
  return { ok: true };
}

export async function saveQueue(input: { teamId: string; players: string[] }): Promise<PickResult> {
  await requireUser();
  if (!UUID.test(input.teamId) || input.players.length > 100 || !input.players.every((p) => PLAYER_ID.test(p))) {
    return { ok: false, message: copy.common.somethingWrong };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_draft_queue", { p_team: input.teamId, p_players: input.players });
  return error ? { ok: false, message: dbMessage(error) } : { ok: true };
}

/** The room's poll: ticks the draft, returns the clock and any picks after `since`. */
export async function pollDraft(seasonId: string, since = 0): Promise<DraftSnapshot | null> {
  await requireUser();
  if (!UUID.test(seasonId) || !Number.isInteger(since) || since < 0) return null;
  return draftSnapshot(seasonId, since);
}

/** Skip the bots ahead of you. */
export async function simToMyPick(input: { leagueId: string; seasonId: string }): Promise<PickResult> {
  await requireUser();
  if (!UUID.test(input.leagueId) || !UUID.test(input.seasonId)) return { ok: false, message: copy.common.somethingWrong };
  const supabase = await createClient();
  const { error } = await supabase.rpc("sim_to_my_pick", { p_season: input.seasonId });
  return error ? { ok: false, message: dbMessage(error) } : { ok: true };
}

export async function setAutopilotDirect(input: { leagueId: string; teamId: string; on: boolean }): Promise<PickResult> {
  await requireUser();
  if (!UUID.test(input.leagueId) || !UUID.test(input.teamId)) return { ok: false, message: copy.common.somethingWrong };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_draft_autopilot", { p_team: input.teamId, p_on: input.on });
  if (error) return { ok: false, message: dbMessage(error) };
  revalidatePath(`/leagues/${input.leagueId}`, "layout");
  return { ok: true };
}
