import "server-only";

/** Server-only secrets. Importing this from a Client Component fails the build. */
export const serverEnv = {
  supabaseSecretKey: process.env.SUPABASE_SECRET_KEY ?? "",
  cronSecret: process.env.CRON_SECRET ?? "",
  statsProvider: (process.env.STATS_PROVIDER ?? "free") as "free" | "tank01",
  tank01ApiKey: process.env.TANK01_API_KEY ?? "",
  anthropicApiKey: process.env.ANTHROPIC_API_KEY ?? "",
  anthropicModel: process.env.ANTHROPIC_MODEL?.trim() || "claude-opus-5-5",
  vapidPrivateKey: process.env.VAPID_PRIVATE_KEY ?? "",
  vapidSubject: process.env.VAPID_SUBJECT ?? "",
} as const;

export function requireSecretKey(): string {
  if (!serverEnv.supabaseSecretKey) {
    throw new Error(
      "SUPABASE_SECRET_KEY is not set. Add it to .env.local (see .env.example).",
    );
  }
  return serverEnv.supabaseSecretKey;
}
