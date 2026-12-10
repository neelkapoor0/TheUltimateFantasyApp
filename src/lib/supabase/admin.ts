import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/env";
import { requireSecretKey } from "@/lib/server-env";

/**
 * A service-role client that BYPASSES row-level security.
 * Only for trusted server code: scheduled jobs, account deletion, admin tasks.
 * Never pass user input to it without validating permissions first.
 */
export function createAdminClient() {
  return createSupabaseClient(publicEnv.supabaseUrl, requireSecretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
