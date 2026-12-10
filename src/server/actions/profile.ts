"use server";

import { redirect } from "next/navigation";
import { copy } from "@/copy/en";
import { isValidBirth } from "@/domain/age";
import { isPresetColor, isPresetEmoji } from "@/lib/avatars";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { isClean } from "@/safety/word-filter";
import { blockSignup, forgetAge } from "@/server/age-gate";
import { getCurrentUser } from "@/server/auth";
import { takePendingInvite } from "@/server/pending-invite";
import { errorState, type FormState } from "./form-state";

function str(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function validTimeZone(tz: string): string {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

function validateDisplayName(name: string): string | null {
  if (name.length < 2 || name.length > 24) return copy.onboarding.errors.nameLength;
  if (!isClean(name)) return copy.onboarding.errors.nameBlocked;
  return null;
}

export async function completeOnboarding(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.profile.onboarded_at) redirect("/home");

  const displayName = str(formData, "displayName").replace(/\s+/g, " ");
  const emoji = str(formData, "avatarEmoji");
  const color = str(formData, "avatarColor");
  const birth = { month: Number(str(formData, "birthMonth")), year: Number(str(formData, "birthYear")) };
  const timeZone = validTimeZone(str(formData, "timeZone") || "UTC");
  const values = { displayName, avatarEmoji: emoji, avatarColor: color };

  const fieldErrors: Record<string, string> = {};
  const nameError = validateDisplayName(displayName);
  if (nameError) fieldErrors.displayName = nameError;
  if (!isValidBirth(birth)) fieldErrors.birth = copy.signup.errors.ageRequired;
  if (Object.keys(fieldErrors).length) return errorState("", { fieldErrors, values });

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("complete_onboarding", {
    p_display_name: displayName,
    p_avatar_emoji: isPresetEmoji(emoji) ? emoji : "",
    p_avatar_color: isPresetColor(color) ? color : "",
    p_birth_month: birth.month,
    p_birth_year: birth.year,
    p_time_zone: timeZone,
  });

  if (error) {
    if (/already onboarded/.test(error.message)) redirect("/home");
    return errorState(copy.common.somethingWrong, { values });
  }

  if (data === "under_minimum_age") {
    // We must not keep an account or email for someone under 13.
    await supabase.auth.signOut();
    await createAdminClient().auth.admin.deleteUser(user.id);
    await blockSignup();
    redirect("/blocked");
  }

  await forgetAge();
  const invite = await takePendingInvite();
  redirect(invite ? `/invite/${invite}` : "/home");
}

export async function updateProfile(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const displayName = str(formData, "displayName").replace(/\s+/g, " ");
  const emoji = str(formData, "avatarEmoji");
  const color = str(formData, "avatarColor");
  const quietStart = str(formData, "quietStart");
  const quietEnd = str(formData, "quietEnd");
  const timeZone = validTimeZone(str(formData, "timeZone") || user.profile.time_zone);

  const nameError = validateDisplayName(displayName);
  if (nameError) return errorState("", { fieldErrors: { displayName: nameError } });

  const hour = (v: string) => (v === "" || v === "off" ? null : Math.min(23, Math.max(0, Math.trunc(Number(v)))));
  const start = hour(quietStart);
  const end = hour(quietEnd);

  const supabase = await createClient();
  const { error } = await supabase
    .from("profiles")
    .update({
      display_name: displayName,
      avatar_emoji: isPresetEmoji(emoji) ? emoji : user.profile.avatar_emoji,
      avatar_color: isPresetColor(color) ? color : user.profile.avatar_color,
      // Both or neither: a half-set window is treated as off.
      quiet_hours_start: start !== null && end !== null ? start : null,
      quiet_hours_end: start !== null && end !== null ? end : null,
      time_zone: timeZone,
    })
    .eq("id", user.id);

  if (error) return errorState(copy.common.somethingWrong);
  return { status: "success", message: copy.common.saved };
}
