/** The Profile theme switch: "system" follows the phone's light/dark setting. */
export const THEME_COOKIE = "szn-theme";
export const THEMES = ["system", "light", "dark"] as const;
export type Theme = (typeof THEMES)[number];

export function parseTheme(value: string | null | undefined): Theme {
  return value === "light" || value === "dark" ? value : "system";
}

/** Reads the theme from a document.cookie string. */
export function themeFromCookie(cookie: string): Theme {
  const m = cookie.match(new RegExp(`(?:^|; )${THEME_COOKIE}=([^;]*)`));
  return parseTheme(m?.[1]);
}
