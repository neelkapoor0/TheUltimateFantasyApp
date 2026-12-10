/**
 * Our own stat vocabulary. Every data provider maps its stats to these keys,
 * and league scoring settings assign points to them. The scoring engine never
 * sees provider-specific names.
 */

export type StatCategory = "passing" | "rushing" | "receiving" | "misc" | "kicking" | "defense";

export interface StatDefinition {
  key: string;
  label: string;
  category: StatCategory;
  /** Points per unit in ESPN-style full PPR (the default preset). */
  ppr: number;
  /** Short help text for the scoring editor. */
  hint?: string;
}

export const STAT_DEFINITIONS = [
  // Passing
  { key: "pass_yd", label: "Passing yards", category: "passing", ppr: 0.04, hint: "1 point per 25 yards" },
  { key: "pass_td", label: "Passing TD", category: "passing", ppr: 4 },
  { key: "pass_int", label: "Interception thrown", category: "passing", ppr: -2 },
  { key: "pass_2pt", label: "2-pt conversion pass", category: "passing", ppr: 2 },
  { key: "pass_cmp", label: "Completion", category: "passing", ppr: 0 },
  { key: "pass_inc", label: "Incompletion", category: "passing", ppr: 0 },
  { key: "pass_att", label: "Pass attempt", category: "passing", ppr: 0 },
  { key: "pass_sacked", label: "Times sacked", category: "passing", ppr: 0 },

  // Rushing
  { key: "rush_yd", label: "Rushing yards", category: "rushing", ppr: 0.1, hint: "1 point per 10 yards" },
  { key: "rush_td", label: "Rushing TD", category: "rushing", ppr: 6 },
  { key: "rush_2pt", label: "2-pt conversion run", category: "rushing", ppr: 2 },
  { key: "rush_att", label: "Rush attempt", category: "rushing", ppr: 0 },

  // Receiving
  { key: "rec", label: "Reception", category: "receiving", ppr: 1, hint: "The \"PPR\" in PPR" },
  { key: "rec_yd", label: "Receiving yards", category: "receiving", ppr: 0.1, hint: "1 point per 10 yards" },
  { key: "rec_td", label: "Receiving TD", category: "receiving", ppr: 6 },
  { key: "rec_2pt", label: "2-pt conversion catch", category: "receiving", ppr: 2 },
  { key: "rec_tgt", label: "Target", category: "receiving", ppr: 0 },

  // Misc offense
  { key: "fum_lost", label: "Fumble lost", category: "misc", ppr: -2 },
  { key: "fum_rec_td", label: "Fumble recovered for TD", category: "misc", ppr: 6 },
  // Free data sources don't split kickoff and punt returns, so they share one key.
  { key: "ret_td", label: "Kick or punt return TD", category: "misc", ppr: 6 },

  // Kicking
  { key: "pat_made", label: "Extra point made", category: "kicking", ppr: 1 },
  { key: "pat_miss", label: "Extra point missed", category: "kicking", ppr: -1 },
  { key: "fg_0_39", label: "FG made (0-39 yds)", category: "kicking", ppr: 3 },
  { key: "fg_40_49", label: "FG made (40-49 yds)", category: "kicking", ppr: 4 },
  { key: "fg_50_59", label: "FG made (50-59 yds)", category: "kicking", ppr: 5 },
  { key: "fg_60p", label: "FG made (60+ yds)", category: "kicking", ppr: 5 },
  { key: "fg_miss", label: "FG missed", category: "kicking", ppr: -1 },

  // Team defense / special teams (points and yards allowed use tiers, below)
  { key: "dst_sack", label: "Sack", category: "defense", ppr: 1 },
  { key: "dst_int", label: "Interception", category: "defense", ppr: 2 },
  { key: "dst_fum_rec", label: "Fumble recovered", category: "defense", ppr: 2 },
  { key: "dst_td", label: "Defensive or return TD", category: "defense", ppr: 6 },
  { key: "dst_safety", label: "Safety", category: "defense", ppr: 2 },
  { key: "dst_blk_kick", label: "Blocked kick", category: "defense", ppr: 2 },
  { key: "dst_2pt_ret", label: "2-pt conversion return", category: "defense", ppr: 2 },
] as const satisfies readonly StatDefinition[];

export type StatKey = (typeof STAT_DEFINITIONS)[number]["key"];

/** Raw counting stats that feed tiers or bonuses but have no per-unit points. */
export const TIER_STAT_KEYS = ["dst_pts_allowed", "dst_yds_allowed"] as const;
export type TierStatKey = (typeof TIER_STAT_KEYS)[number];

export type AnyStatKey = StatKey | TierStatKey;

export const STAT_KEYS: readonly StatKey[] = STAT_DEFINITIONS.map((s) => s.key);

const STAT_KEY_SET = new Set<string>([...STAT_KEYS, ...TIER_STAT_KEYS]);
export function isStatKey(key: string): key is AnyStatKey {
  return STAT_KEY_SET.has(key);
}

export const STAT_CATEGORY_LABELS: Record<StatCategory, string> = {
  passing: "Passing",
  rushing: "Rushing",
  receiving: "Receiving",
  misc: "Misc offense",
  kicking: "Kicking",
  defense: "Team defense / special teams",
};

export function statLabel(key: string): string {
  if (key === "dst_pts_allowed") return "Points allowed (D/ST)";
  if (key === "dst_yds_allowed") return "Yards allowed (D/ST)";
  return STAT_DEFINITIONS.find((s) => s.key === key)?.label ?? key;
}
