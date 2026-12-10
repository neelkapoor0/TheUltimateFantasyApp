"use server";

import { refresh, revalidatePath } from "next/cache";
import { copy } from "@/copy/en";
import { createClient } from "@/lib/supabase/server";
import { errorState, type FormState } from "./form-state";
import { dbMessage, requireUser, str, uuid } from "./helpers";

/**
 * Coin picks and reactions. The database checks everything (membership, lock time, the
 * per-pick cap, one pick per card, the weekly limit); these actions only
 * validate the shape of the input.
 */

const OPTION = /^[A-Za-z0-9_|-]{1,64}$/;

export async function placePick(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const leagueId = uuid(formData, "leagueId");
  const cardId = uuid(formData, "cardId");
  const option = str(formData, "option");
  const amount = Number(str(formData, "amount"));
  if (!leagueId || !cardId || !OPTION.test(option)) return errorState(copy.common.somethingWrong);
  if (!Number.isInteger(amount) || amount < 1) return errorState("Put at least 1 coin on it.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("place_coin_pick", { p_card: cardId, p_option: option, p_amount: amount });
  if (error) return errorState(dbMessage(error));
  revalidatePath(`/leagues/${leagueId}/picks`);
  refresh();
  return { status: "success", message: "Locked in." };
}

export async function cancelPick(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const leagueId = uuid(formData, "leagueId");
  const pickId = uuid(formData, "pickId");
  if (!leagueId || !pickId) return errorState(copy.common.somethingWrong);
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_coin_pick", { p_pick: pickId });
  if (error) return errorState(dbMessage(error));
  revalidatePath(`/leagues/${leagueId}/picks`);
  refresh();
  return { status: "success", message: "Pick taken back. Coins returned." };
}

const EMOJI = new Set(["🔥", "💀", "🐐", "😭", "🧢"]);

/** Toggle a fixed-set reaction on a move or a final matchup. Returns whether it's now on. */
export async function toggleReaction(kind: "move" | "matchup", targetId: string, emoji: string): Promise<{ ok: boolean; on?: boolean; message?: string }> {
  await requireUser();
  if ((kind !== "move" && kind !== "matchup") || !/^[0-9a-f-]{36}$/i.test(targetId) || !EMOJI.has(emoji)) return { ok: false, message: copy.common.somethingWrong };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("toggle_reaction", { p_kind: kind, p_target: targetId, p_emoji: emoji });
  if (error) return { ok: false, message: dbMessage(error) };
  refresh();
  return { ok: true, on: data as boolean };
}
