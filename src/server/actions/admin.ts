"use server";

import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { copy } from "@/copy/en";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { runJobs } from "@/server/jobs/run";
import { isClean } from "@/safety/word-filter";
import { getCurrentUser } from "@/server/auth";
import { BRANDING_TAG } from "@/server/branding";
import { errorState, type FormState } from "./form-state";

function optional(formData: FormData, key: string, max: number): string | null {
  const value = formData.get(key);
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

export async function updateInstanceSettings(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user?.isAdmin) redirect("/home");

  const appName = optional(formData, "appName", 40);
  const accent = optional(formData, "accentColor", 7);
  const logoUrl = optional(formData, "logoUrl", 500);
  const currencyName = optional(formData, "currencyName", 20);

  const fieldErrors: Record<string, string> = {};
  if (accent && !/^#[0-9a-fA-F]{6}$/.test(accent)) fieldErrors.accentColor = "Use a hex color like #a3e635.";
  if (logoUrl && !/^(https:\/\/|\/)/.test(logoUrl)) fieldErrors.logoUrl = "Use an https:// URL or a /path.";
  if (appName && !isClean(appName)) fieldErrors.appName = copy.onboarding.errors.nameBlocked;
  if (currencyName && !isClean(currencyName)) fieldErrors.currencyName = copy.onboarding.errors.nameBlocked;
  if (Object.keys(fieldErrors).length) return errorState("", { fieldErrors });

  const supabase = await createClient();
  // RLS + column grants make sure only the admin can change these columns.
  const { error } = await supabase
    .from("instance_settings")
    .update({
      app_name: appName,
      accent_color: accent?.toLowerCase() ?? null,
      logo_url: logoUrl,
      currency_name: currencyName,
      coin_picks_enabled: formData.get("coinPicksEnabled") === "on",
      ai_enabled: formData.get("aiEnabled") === "on",
      photo_uploads_enabled: formData.get("photoUploadsEnabled") === "on",
    })
    .eq("id", true);

  if (error) return errorState(copy.common.somethingWrong);
  updateTag(BRANDING_TAG);
  return { status: "success", message: copy.common.saved };
}

const SYNC_JOBS = ["all", "stats", "schedule", "players", "projections", "score"] as const;

/** Admin "Sync NFL data now": the same pipeline the scheduled jobs run. */
export async function syncNflNow(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user?.isAdmin) redirect("/home");
  const job = String(formData.get("job") ?? "all") as (typeof SYNC_JOBS)[number];
  if (!SYNC_JOBS.includes(job)) return errorState("Unknown job.");

  const results = await runJobs(createAdminClient(), job);
  revalidatePath("/admin");
  revalidatePath("/players");
  const failed = results.filter((r) => !r.ok);
  if (failed.length) return errorState(failed.map((r) => `${r.job}: ${r.message}`).join(" "));
  return { status: "success", message: results.map((r) => `✓ ${r.message}`).join(" ") };
}
