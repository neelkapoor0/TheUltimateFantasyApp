import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { isSupabaseConfigured } from "@/lib/env";
import { resolveBranding, type Branding, type InstanceSettingsRow } from "@/lib/branding";
import { createPublicClient } from "@/lib/supabase/public";

export const BRANDING_TAG = "instance-branding";

/**
 * Instance branding and safety switches. Cached (it rarely changes) and
 * refreshed with updateTag(BRANDING_TAG) when the admin saves.
 * Never throws: if the database is unreachable, env defaults are used.
 */
export async function getBranding(): Promise<Branding> {
  "use cache";
  cacheTag(BRANDING_TAG);
  cacheLife("hours");

  if (!isSupabaseConfigured()) return resolveBranding(null);
  try {
    const { data } = await createPublicClient()
      .from("instance_settings")
      .select("app_name, logo_url, accent_color, currency_name, coin_picks_enabled, ai_enabled, photo_uploads_enabled")
      .maybeSingle<InstanceSettingsRow>();
    return resolveBranding(data ?? null);
  } catch {
    return resolveBranding(null);
  }
}
