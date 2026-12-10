/**
 * Public configuration. Everything here is safe to ship to the browser.
 * NEXT_PUBLIC_* values are inlined at build time, so they must be read with
 * literal `process.env.NAME` expressions (no dynamic lookups).
 */

const DEFAULT_ACCENT = "#a3e635";

function hexOrDefault(value: string | undefined, fallback: string): string {
  return value && /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback;
}

export const publicEnv = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  supabasePublishableKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
  siteUrl: (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, ""),
  appName: process.env.NEXT_PUBLIC_APP_NAME?.trim() || "Fantasy League",
  appAccent: hexOrDefault(process.env.NEXT_PUBLIC_APP_ACCENT, DEFAULT_ACCENT),
  appLogoUrl: process.env.NEXT_PUBLIC_APP_LOGO_URL?.trim() || null,
  currencyName: process.env.NEXT_PUBLIC_APP_CURRENCY_NAME?.trim() || "Coins",
  googleAuthEnabled: process.env.NEXT_PUBLIC_AUTH_GOOGLE_ENABLED === "true",
  vapidPublicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "",
} as const;

export function isSupabaseConfigured(): boolean {
  return Boolean(publicEnv.supabaseUrl && publicEnv.supabasePublishableKey);
}

export { DEFAULT_ACCENT, hexOrDefault };
