import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isTeen } from "@/domain/age";
import { isSupabaseConfigured } from "@/lib/env";

export interface Profile {
  id: string;
  display_name: string | null;
  avatar_emoji: string;
  avatar_color: string;
  birth_month: number | null;
  birth_year: number | null;
  quiet_hours_start: number | null;
  quiet_hours_end: number | null;
  time_zone: string;
  onboarded_at: string | null;
}

export interface CurrentUser {
  id: string;
  email: string | null;
  profile: Profile;
  isTeen: boolean;
  isAdmin: boolean;
}

const PROFILE_COLUMNS =
  "id, display_name, avatar_emoji, avatar_color, birth_month, birth_year, quiet_hours_start, quiet_hours_end, time_zone, onboarded_at";

/**
 * The signed-in user, or null. Deduplicated per request with React cache().
 * This is the Data Access Layer entry point: server code should get the user
 * from here, never from client input.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  if (!isSupabaseConfigured()) return null;
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const claims = claimsData?.claims;
  if (!claims?.sub) return null;

  const [{ data: profile }, { data: isAdmin }] = await Promise.all([
    // Private columns (birth month/year, quiet hours) are only readable through this function.
    supabase.rpc("get_my_profile").select(PROFILE_COLUMNS).maybeSingle<Profile>(),
    supabase.rpc("is_instance_admin"),
  ]);
  if (!profile) return null;

  const teen =
    profile.birth_month && profile.birth_year
      ? isTeen({ month: profile.birth_month, year: profile.birth_year })
      : true; // unknown age: apply teen protections

  return {
    id: claims.sub,
    email: typeof claims.email === "string" ? claims.email : null,
    profile,
    isTeen: teen,
    isAdmin: isAdmin === true,
  };
});

/** For app pages: signed in AND finished onboarding, or redirect. */
export async function requireOnboardedUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!user.profile.onboarded_at) redirect("/onboarding");
  return user;
}

export async function requireAdmin(): Promise<CurrentUser> {
  const user = await requireOnboardedUser();
  if (!user.isAdmin) redirect("/home");
  return user;
}
