/** Team abbreviations follow Sleeper's style. Other sources map into it. */
export const NFL_TEAM_ABBRS = [
  "ARI", "ATL", "BAL", "BUF", "CAR", "CHI", "CIN", "CLE", "DAL", "DEN", "DET", "GB", "HOU", "IND", "JAX", "KC",
  "LAC", "LAR", "LV", "MIA", "MIN", "NE", "NO", "NYG", "NYJ", "PHI", "PIT", "SEA", "SF", "TB", "TEN", "WAS",
] as const;

const ALIASES: Record<string, string> = {
  LA: "LAR",
  STL: "LAR",
  SD: "LAC",
  OAK: "LV",
  JAC: "JAX",
  WSH: "WAS",
};

const VALID = new Set<string>(NFL_TEAM_ABBRS);

/** Normalize any provider's team code; null for free agents or unknown codes. */
export function normalizeTeam(code: string | null | undefined): string | null {
  if (!code) return null;
  const upper = code.trim().toUpperCase();
  const mapped = ALIASES[upper] ?? upper;
  return VALID.has(mapped) ? mapped : null;
}
