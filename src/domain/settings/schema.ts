import { z } from "zod";
import { STAT_KEYS, type StatKey } from "@/domain/scoring/stats";

/**
 * League settings: one JSON document per league season, validated here.
 * Nothing about league rules is hard-coded anywhere else. Every rule reads
 * from this document.
 *
 * Bump SETTINGS_VERSION when the shape changes, and add an upgrade step in
 * upgradeSettings() so stored documents keep working.
 */
export const SETTINGS_VERSION = 1;

export const MIN_TEAMS = 4;
export const MAX_TEAMS = 16;
/** NFL regular season weeks available for fantasy (weeks 1-18). */
export const NFL_WEEKS = 18;

export const SLOT_TYPES = ["QB", "RB", "WR", "TE", "FLEX", "SUPERFLEX", "RB_WR", "WR_TE", "K", "DST", "BENCH", "IR"] as const;
export type SlotType = (typeof SLOT_TYPES)[number];

export const POSITIONS = ["QB", "RB", "WR", "TE", "K", "DST"] as const;
export type Position = (typeof POSITIONS)[number];

/** Which player positions can fill each starting slot. */
export const SLOT_ELIGIBILITY: Record<Exclude<SlotType, "BENCH" | "IR">, readonly Position[]> = {
  QB: ["QB"],
  RB: ["RB"],
  WR: ["WR"],
  TE: ["TE"],
  FLEX: ["RB", "WR", "TE"],
  SUPERFLEX: ["QB", "RB", "WR", "TE"],
  RB_WR: ["RB", "WR"],
  WR_TE: ["WR", "TE"],
  K: ["K"],
  DST: ["DST"],
};

export const SLOT_LABELS: Record<SlotType, string> = {
  QB: "QB",
  RB: "RB",
  WR: "WR",
  TE: "TE",
  FLEX: "FLEX (RB/WR/TE)",
  SUPERFLEX: "Superflex (QB/RB/WR/TE)",
  RB_WR: "RB/WR",
  WR_TE: "WR/TE",
  K: "Kicker",
  DST: "D/ST",
  BENCH: "Bench",
  IR: "Injured reserve",
};

export const TIEBREAKERS = ["points_for", "h2h", "points_against", "random"] as const;
export type Tiebreaker = (typeof TIEBREAKERS)[number];

export const TIEBREAKER_LABELS: Record<Tiebreaker, string> = {
  points_for: "Total points scored",
  h2h: "Head-to-head record",
  points_against: "Fewest points against",
  random: "Random draw",
};

const points = z.number().finite().min(-100).max(100);

const scoringPointsShape = Object.fromEntries(STAT_KEYS.map((key) => [key, points])) as Record<
  StatKey,
  typeof points
>;

/** A tier: applies when the value is <= max (null max = everything above). */
const tierSchema = z.object({
  max: z.number().int().min(0).max(2000).nullable(),
  points,
});

const bonusSchema = z.object({
  id: z.string().min(1).max(40),
  stat: z.enum(STAT_KEYS as [StatKey, ...StatKey[]]),
  /** Bonus applies once when the stat reaches at least this value. */
  min: z.number().finite().min(1).max(10000),
  points,
});

export const scoringSchema = z.object({
  preset: z.enum(["ppr", "half_ppr", "standard", "custom"]),
  points: z.object(scoringPointsShape),
  bonuses: z.array(bonusSchema).max(30),
  dstPointsAllowed: z.array(tierSchema).min(1).max(15),
  dstYardsAllowed: z.array(tierSchema).min(1).max(15),
});

const slotCount = (max: number) => z.number().int().min(0).max(max);

const positionLimit = z.number().int().min(1).max(25).nullable();

export const rosterSchema = z.object({
  slots: z.object({
    QB: slotCount(4),
    RB: slotCount(6),
    WR: slotCount(6),
    TE: slotCount(4),
    FLEX: slotCount(4),
    SUPERFLEX: slotCount(2),
    RB_WR: slotCount(3),
    WR_TE: slotCount(3),
    K: slotCount(2),
    DST: slotCount(2),
    BENCH: slotCount(15),
    IR: slotCount(5),
  }),
  /**
   * Most players a team can roster at each position (IR included), like
   * ESPN's position maximums. null = no limit.
   */
  positionLimits: z.object({
    QB: positionLimit,
    RB: positionLimit,
    WR: positionLimit,
    TE: positionLimit,
    K: positionLimit,
    DST: positionLimit,
  }),
});

export const waiversSchema = z.object({
  type: z.enum(["rolling", "faab"]),
  /** How long a dropped player stays on waivers before becoming a free agent. */
  waiverPeriodHours: z.number().int().min(0).max(168),
  /** Days waivers run (0 = Sunday ... 6 = Saturday), in league time. */
  runDays: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  /** Hour waivers run (0-23), in league time. */
  runHour: z.number().int().min(0).max(23),
  /** Players are locked from their game's kickoff until the next waiver run. */
  lockAfterKickoff: z.boolean(),
  /** Waiver-coin budget per team per season (bidding mode). Never real money. */
  waiverCoinBudget: z.number().int().min(1).max(10000),
  allowZeroBids: z.boolean(),
});

export const tradesSchema = z.object({
  /** Every accepted trade waits this long before processing (36 = 1.5 days). */
  reviewHours: z.number().int().min(0).max(168),
  vetoMode: z.enum(["league_vote", "commissioner", "none"]),
  vetoVotesRequired: z.number().int().min(1).max(MAX_TEAMS),
  /** Last NFL week trades can be made (null = no deadline). */
  deadlineWeek: z.number().int().min(1).max(NFL_WEEKS).nullable(),
  allowDraftPickTrades: z.boolean(),
});

export const scheduleSchema = z.object({
  regularSeasonWeeks: z.number().int().min(1).max(NFL_WEEKS - 1),
  playoffTeams: z.number().int().min(2).max(MAX_TEAMS),
  weeksPerPlayoffRound: z.union([z.literal(1), z.literal(2)]),
  tiebreakers: z.array(z.enum(TIEBREAKERS)).min(1).max(TIEBREAKERS.length),
  consolationBracket: z.boolean(),
});

export const draftSchema = z.object({
  type: z.enum(["snake", "linear"]),
  mode: z.enum(["live", "offline"]),
  pickSeconds: z.number().int().min(15).max(600),
  orderMethod: z.enum(["manual", "random"]),
  autopickWhenAway: z.boolean(),
});

export const lineupSchema = z.object({
  /** Players lock individually at their own game's kickoff. */
  lockMode: z.literal("kickoff"),
  allowFutureWeeks: z.boolean(),
});

/** Fun features. Coin limits have hard ceilings for teen safety (see docs/SAFETY.md). */
export const funSchema = z.object({
  coinPicks: z.object({
    enabled: z.boolean(),
    seasonStartCoins: z.number().int().min(100).max(5000),
    weeklyTopUp: z.number().int().min(0).max(500),
    bailoutFloor: z.number().int().min(0).max(500),
    /** Never more than 20% of a balance on one pick. */
    maxStakePercent: z.number().int().min(1).max(20),
    maxOpenPicksPerWeek: z.number().int().min(1).max(10),
  }),
  challenges: z.object({ enabled: z.boolean() }),
  ai: z.object({ tone: z.enum(["off", "friendly", "spicy"]) }),
  chat: z.object({ enabled: z.boolean() }),
});

export const leagueSettingsSchema = z
  .object({
    version: z.literal(SETTINGS_VERSION),
    teamCount: z.number().int().min(MIN_TEAMS).max(MAX_TEAMS),
    scoring: scoringSchema,
    roster: rosterSchema,
    lineup: lineupSchema,
    waivers: waiversSchema,
    trades: tradesSchema,
    schedule: scheduleSchema,
    draft: draftSchema,
    fun: funSchema,
  })
  .superRefine((s, ctx) => {
    const starters = SLOT_TYPES.filter((t) => t !== "BENCH" && t !== "IR").reduce((n, t) => n + s.roster.slots[t], 0);
    if (starters < 1) {
      ctx.addIssue({ code: "custom", path: ["roster", "slots"], message: "A lineup needs at least one starting slot." });
    }
    if (starters > 20) {
      ctx.addIssue({ code: "custom", path: ["roster", "slots"], message: "A lineup can have at most 20 starters." });
    }
    for (const pos of ["QB", "RB", "WR", "TE", "K", "DST"] as const) {
      const limit = s.roster.positionLimits[pos];
      if (limit !== null && limit < s.roster.slots[pos]) {
        ctx.addIssue({
          code: "custom",
          path: ["roster", "positionLimits", pos],
          message: `The ${SLOT_LABELS[pos]} limit can't be lower than the ${s.roster.slots[pos]} ${SLOT_LABELS[pos]} starting spots.`,
        });
      }
    }

    if (s.schedule.playoffTeams > s.teamCount) {
      ctx.addIssue({
        code: "custom",
        path: ["schedule", "playoffTeams"],
        message: "Playoff teams can't be more than the number of teams.",
      });
    }
    const total = s.schedule.regularSeasonWeeks + playoffWeeks(s.schedule.playoffTeams, s.schedule.weeksPerPlayoffRound);
    if (total > NFL_WEEKS) {
      ctx.addIssue({
        code: "custom",
        path: ["schedule", "regularSeasonWeeks"],
        message: `The regular season plus playoffs takes ${total} weeks, but the NFL season has ${NFL_WEEKS}.`,
      });
    }
    if (new Set(s.schedule.tiebreakers).size !== s.schedule.tiebreakers.length) {
      ctx.addIssue({ code: "custom", path: ["schedule", "tiebreakers"], message: "Each tiebreaker can only be used once." });
    }

    if (s.trades.vetoMode === "league_vote" && s.trades.vetoVotesRequired > s.teamCount - 2) {
      ctx.addIssue({
        code: "custom",
        path: ["trades", "vetoVotesRequired"],
        message: `With ${s.teamCount} teams, at most ${s.teamCount - 2} managers can vote (the two trading teams can't).`,
      });
    }

    for (const key of ["dstPointsAllowed", "dstYardsAllowed"] as const) {
      const issue = tierIssue(s.scoring[key]);
      if (issue) ctx.addIssue({ code: "custom", path: ["scoring", key], message: issue });
    }

    if (new Set(s.waivers.runDays).size !== s.waivers.runDays.length) {
      ctx.addIssue({ code: "custom", path: ["waivers", "runDays"], message: "Each day can only be listed once." });
    }
  });

export type LeagueSettings = z.infer<typeof leagueSettingsSchema>;
export type ScoringSettings = LeagueSettings["scoring"];
export type RosterSlots = LeagueSettings["roster"]["slots"];
export type Tier = z.infer<typeof tierSchema>;
export type Bonus = z.infer<typeof bonusSchema>;

/** Tiers must go up by max, and only the last tier may be open-ended (null). */
function tierIssue(tiers: Tier[]): string | null {
  for (let i = 0; i < tiers.length; i++) {
    const tier = tiers[i];
    const last = i === tiers.length - 1;
    if (tier.max === null && !last) return "Only the last tier can be open-ended.";
    if (last && tier.max !== null) return "The last tier must cover everything above (leave its limit empty).";
    const prev = tiers[i - 1];
    if (prev && prev.max !== null && tier.max !== null && tier.max <= prev.max) {
      return "Each tier's limit must be higher than the one before it.";
    }
  }
  return null;
}

/** Playoff bracket math: byes fill the bracket up to the next power of two. */
export function playoffRounds(playoffTeams: number): number {
  return Math.ceil(Math.log2(Math.max(2, playoffTeams)));
}

export function playoffByes(playoffTeams: number): number {
  return 2 ** playoffRounds(playoffTeams) - playoffTeams;
}

export function playoffWeeks(playoffTeams: number, weeksPerRound: 1 | 2): number {
  return playoffRounds(playoffTeams) * weeksPerRound;
}

export function starterSlots(slots: RosterSlots): number {
  return SLOT_TYPES.filter((t) => t !== "BENCH" && t !== "IR").reduce((n, t) => n + slots[t], 0);
}

export function rosterSize(slots: RosterSlots): number {
  return starterSlots(slots) + slots.BENCH;
}
