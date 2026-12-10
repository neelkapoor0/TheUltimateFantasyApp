import { publicEnv } from "@/lib/env";

export interface Branding {
  appName: string;
  accent: string;
  accentContrast: string;
  logoUrl: string | null;
  currencyName: string;
  coinPicksEnabled: boolean;
  aiEnabled: boolean;
  photoUploadsEnabled: boolean;
}

export interface InstanceSettingsRow {
  app_name: string | null;
  logo_url: string | null;
  accent_color: string | null;
  currency_name: string | null;
  coin_picks_enabled: boolean;
  ai_enabled: boolean;
  photo_uploads_enabled: boolean;
}

/** Relative luminance per WCAG, for picking readable text on the accent. */
export function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Near-black text on light accents, white on dark accents. */
export function contrastText(hex: string): string {
  const dark = "#0b0d10";
  const light = "#ffffff";
  const l = luminance(hex);
  const contrastWithDark = (l + 0.05) / (luminance(dark) + 0.05);
  const contrastWithLight = (1.05) / (l + 0.05);
  return contrastWithDark >= contrastWithLight ? dark : light;
}

/** Combine env defaults with the admin's saved overrides (nulls fall back). */
export function resolveBranding(row: InstanceSettingsRow | null): Branding {
  const accent = row?.accent_color ?? publicEnv.appAccent;
  return {
    appName: row?.app_name ?? publicEnv.appName,
    accent,
    accentContrast: contrastText(accent),
    logoUrl: row?.logo_url ?? publicEnv.appLogoUrl,
    currencyName: row?.currency_name ?? publicEnv.currencyName,
    coinPicksEnabled: row?.coin_picks_enabled ?? true,
    aiEnabled: row?.ai_enabled ?? true,
    photoUploadsEnabled: row?.photo_uploads_enabled ?? false,
  };
}
