import { STAT_DEFINITIONS, type StatKey } from "@/domain/scoring/stats";
import { SETTINGS_VERSION, type LeagueSettings, type ScoringSettings, type Tier } from "./schema";

export type ScoringPreset = "ppr" | "half_ppr" | "standard";

export const PRESET_LABELS: Record<ScoringPreset | "custom", string> = {
  ppr: "PPR (1 point per catch)",
  half_ppr: "Half PPR (0.5 per catch)",
  standard: "Standard (no points per catch)",
  custom: "Custom",
};

/** ESPN-style points allowed tiers for team defense. */
export const DEFAULT_DST_POINTS_ALLOWED: Tier[] = [
  { max: 0, points: 5 },
  { max: 6, points: 4 },
  { max: 13, points: 3 },
  { max: 17, points: 1 },
  { max: 27, points: 0 },
  { max: 34, points: -1 },
  { max: 45, points: -3 },
  { max: null, points: -5 },
];

/** ESPN-style yards allowed tiers for team defense. */
export const DEFAULT_DST_YARDS_ALLOWED: Tier[] = [
  { max: 99, points: 5 },
  { max: 199, points: 3 },
  { max: 299, points: 2 },
  { max: 349, points: 0 },
  { max: 399, points: -1 },
  { max: 449, points: -3 },
  { max: 499, points: -5 },
  { max: 549, points: -6 },
  { max: null, points: -7 },
];

const RECEPTION_POINTS: Record<ScoringPreset, number> = { ppr: 1, half_ppr: 0.5, standard: 0 };

export function presetPoints(preset: ScoringPreset): Record<StatKey, number> {
  const pointsMap = Object.fromEntries(STAT_DEFINITIONS.map((s) => [s.key, s.ppr])) as Record<StatKey, number>;
  pointsMap.rec = RECEPTION_POINTS[preset];
  return pointsMap;
}

export function defaultScoring(preset: ScoringPreset = "ppr"): ScoringSettings {
  return {
    preset,
    points: presetPoints(preset),
    bonuses: [],
    dstPointsAllowed: DEFAULT_DST_POINTS_ALLOWED.map((t) => ({ ...t })),
    dstYardsAllowed: DEFAULT_DST_YARDS_ALLOWED.map((t) => ({ ...t })),
  };
}

/** Which preset (if any) a scoring map matches exactly. */
export function detectPreset(scoring: Pick<ScoringSettings, "points" | "bonuses">): ScoringPreset | "custom" {
  if (scoring.bonuses.length > 0) return "custom";
  for (const preset of ["ppr", "half_ppr", "standard"] as const) {
    const expected = presetPoints(preset);
    const same = (Object.keys(expected) as StatKey[]).every((k) => scoring.points[k] === expected[k]);
    if (same) return preset;
  }
  return "custom";
}

/** A veto threshold that makes sense for the league size (ESPN uses 4 for 10 teams). */
export function defaultVetoVotes(teamCount: number): number {
  return Math.max(1, Math.min(teamCount - 2, Math.round(teamCount * 0.4)));
}

/** A playoff size that makes sense for the league size. */
export function defaultPlayoffTeams(teamCount: number): number {
  if (teamCount <= 5) return 2;
  if (teamCount <= 7) return 4;
  return 6;
}

/** ESPN's position maximums: how many players a team can hold at each position. */
export const ESPN_POSITION_LIMITS = { QB: 4, RB: 8, WR: 8, TE: 3, K: 3, DST: 3 } as const;

export type LeagueFormat = ScoringPreset | "superflex";
export const FORMAT_LABELS: Record<LeagueFormat, string> = {
  ppr: "ESPN Standard (PPR)",
  half_ppr: "Half-PPR",
  standard: "Standard (no PPR)",
  superflex: "Superflex (PPR)",
};

/** ESPN-style defaults for a new league. Every value is editable later. */
export function defaultSettings({
  teamCount = 10,
  preset = "ppr",
  format,
}: { teamCount?: number; preset?: ScoringPreset; format?: LeagueFormat } = {}): LeagueSettings {
  const superflex = format === "superflex";
  const scoringPreset: ScoringPreset = format && format !== "superflex" ? format : preset;
  return {
    version: SETTINGS_VERSION,
    teamCount,
    scoring: defaultScoring(scoringPreset),
    roster: {
      // ESPN standard: 9 starters + 7 bench = 16 drafted, plus 1 IR.
      slots: { QB: 1, RB: 2, WR: 2, TE: 1, FLEX: 1, SUPERFLEX: superflex ? 1 : 0, RB_WR: 0, WR_TE: 0, K: 1, DST: 1, BENCH: superflex ? 6 : 7, IR: 1 },
      positionLimits: { ...ESPN_POSITION_LIMITS },
    },
    lineup: { lockMode: "kickoff", allowFutureWeeks: true },
    waivers: {
      type: "rolling",
      waiverPeriodHours: 48,
      runDays: [0, 1, 2, 3, 4, 5, 6],
      runHour: 3,
      lockAfterKickoff: true,
      waiverCoinBudget: 100,
      allowZeroBids: true,
    },
    trades: {
      reviewHours: 36,
      vetoMode: "league_vote",
      vetoVotesRequired: defaultVetoVotes(teamCount),
      deadlineWeek: 13,
      allowDraftPickTrades: false,
    },
    schedule: {
      regularSeasonWeeks: 14,
      playoffTeams: defaultPlayoffTeams(teamCount),
      weeksPerPlayoffRound: 1,
      tiebreakers: ["points_for", "h2h", "random"],
      consolationBracket: true,
    },
    draft: { type: "snake", mode: "live", pickSeconds: 90, orderMethod: "manual", autopickWhenAway: true },
    fun: {
      coinPicks: {
        enabled: true,
        seasonStartCoins: 1000,
        weeklyTopUp: 100,
        bailoutFloor: 100,
        maxStakePercent: 20,
        maxOpenPicksPerWeek: 10,
      },
      challenges: { enabled: true },
      ai: { tone: "friendly" },
      chat: { enabled: true },
    },
  };
}
