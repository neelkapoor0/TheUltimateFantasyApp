import { leagueSettingsSchema, SETTINGS_VERSION, type LeagueSettings } from "./schema";
import { defaultSettings, defaultPlayoffTeams, defaultVetoVotes } from "./defaults";
import { statLabel } from "@/domain/scoring/stats";

export type SeasonPhase = "predraft" | "drafting" | "regular" | "playoffs" | "complete";

export type SettingsSection = "general" | "scoring" | "roster" | "lineup" | "waivers" | "trades" | "schedule" | "draft" | "fun";

export const SECTION_LABELS: Record<SettingsSection, string> = {
  general: "League size",
  scoring: "Scoring",
  roster: "Roster",
  lineup: "Lineups",
  waivers: "Waivers",
  trades: "Trades",
  schedule: "Schedule & playoffs",
  draft: "Draft",
  fun: "Fun & safety",
};

/** Sections that can't change once the draft has started, and why. */
const LOCKED_AFTER_DRAFT: SettingsSection[] = ["general", "roster", "draft"];
/** Sections that can't change once the playoffs have started. */
const LOCKED_AFTER_PLAYOFFS: SettingsSection[] = ["schedule"];

export function sectionLockReason(section: SettingsSection, phase: SeasonPhase): string | null {
  if (phase === "complete") return "This season is over. Start a new season to change settings.";
  const draftStarted = phase !== "predraft";
  if (draftStarted && LOCKED_AFTER_DRAFT.includes(section)) {
    return "This can't change after the draft starts, because rosters are already built around it.";
  }
  if (phase === "playoffs" && LOCKED_AFTER_PLAYOFFS.includes(section)) {
    return "The schedule can't change once the playoffs have started.";
  }
  return null;
}

/** Changing scoring mid-season can rewrite past results, so the UI asks how to apply it. */
export function needsRecalculationChoice(section: SettingsSection, phase: SeasonPhase): boolean {
  return section === "scoring" && (phase === "regular" || phase === "playoffs");
}

export type ParseResult =
  | { ok: true; settings: LeagueSettings }
  | { ok: false; errors: Array<{ path: string; message: string }> };

export function parseSettings(input: unknown): ParseResult {
  const result = leagueSettingsSchema.safeParse(upgradeSettings(input));
  if (result.success) return { ok: true, settings: result.data };
  return {
    ok: false,
    errors: result.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
  };
}

/**
 * Bring a stored settings document up to the current version. New fields get
 * their defaults, so older leagues keep working after upgrades.
 */
export function upgradeSettings(input: unknown): unknown {
  if (!input || typeof input !== "object") return input;
  const doc = input as Record<string, unknown>;
  if (doc.version === SETTINGS_VERSION) {
    // Fill any scoring keys added since the document was saved.
    const defaults = defaultSettings({ teamCount: typeof doc.teamCount === "number" ? doc.teamCount : 10 });
    let out = doc;
    const scoring = doc.scoring as Record<string, unknown> | undefined;
    if (scoring && typeof scoring.points === "object" && scoring.points) {
      out = { ...out, scoring: { ...scoring, points: { ...defaults.scoring.points, ...(scoring.points as object) } } };
    }
    // Position limits arrived after the first leagues were created: older leagues get none.
    const roster = doc.roster as Record<string, unknown> | undefined;
    if (roster && typeof roster === "object" && !roster.positionLimits) {
      out = { ...out, roster: { ...roster, positionLimits: { QB: null, RB: null, WR: null, TE: null, K: null, DST: null } } };
    }
    return out;
  }
  return doc;
}

/**
 * When the team count changes before the draft, keep dependent settings valid
 * (veto votes, playoff size) instead of making the commissioner fix them by hand.
 */
export function adjustForTeamCount(settings: LeagueSettings, teamCount: number): LeagueSettings {
  const next: LeagueSettings = structuredClone(settings);
  next.teamCount = teamCount;
  if (next.trades.vetoVotesRequired > teamCount - 2) next.trades.vetoVotesRequired = defaultVetoVotes(teamCount);
  if (next.schedule.playoffTeams > teamCount) next.schedule.playoffTeams = defaultPlayoffTeams(teamCount);
  return next;
}

/** A plain-language list of what changed, for the settings history log. */
export function describeChanges(before: LeagueSettings, after: LeagueSettings): string[] {
  const changes: string[] = [];
  const walk = (a: unknown, b: unknown, path: string[]) => {
    if (JSON.stringify(a) === JSON.stringify(b)) return;
    const sameShapeObjects =
      Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x) => x && typeof x === "object");
    if (sameShapeObjects || (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b))) {
      const keys = new Set([...Object.keys(a as object), ...Object.keys(b as object)]);
      for (const key of keys) walk((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key], [...path, key]);
      return;
    }
    changes.push(`${pathLabel(path)}: ${format(a)} → ${format(b)}`);
  };
  walk(before, after, []);
  return changes;
}

function format(value: unknown): string {
  if (value === null || value === undefined) return "none";
  if (Array.isArray(value)) return value.length > 4 ? `${value.length} items` : value.map((v) => format(v)).join(", ");
  if (typeof value === "object") return "updated";
  return String(value);
}

const TOP_LEVEL_LABELS: Record<string, string> = { teamCount: "Number of teams", version: "Settings version" };

/** "scoring.points.rec" → "Scoring · Reception"; "trades.reviewHours" → "Trades · Review hours". */
export function pathLabel(path: string[]): string {
  const [head, ...rest] = path;
  if (!head) return "Settings";
  if (rest.length === 0) return TOP_LEVEL_LABELS[head] ?? humanize(head);
  const section = (SECTION_LABELS as Record<string, string>)[head] ?? humanize(head);
  if (head === "scoring" && rest[0] === "points" && rest[1]) return `${section} · ${statLabel(rest[1])}`;
  if (head === "roster" && rest[0] === "slots" && rest[1]) return `${section} · ${rest[1].replace("_", "/")} slots`;
  return `${section} · ${rest.map(humanize).join(" ")}`;
}

function humanize(key: string): string {
  if (/^\d+$/.test(key)) return `#${Number(key) + 1}`;
  const words = key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const EDITABLE_SECTIONS = ["scoring", "roster", "lineup", "waivers", "trades", "schedule", "draft", "fun"] as const;

/**
 * Apply one edited section to the stored settings and validate the result.
 * `general` changes only the team count (and its dependent settings).
 */
export function applySectionChange(before: LeagueSettings, section: SettingsSection, payload: unknown): ParseResult {
  let next: unknown;
  if (section === "general") {
    const teamCount = Number((payload as { teamCount?: unknown } | null)?.teamCount);
    if (!Number.isInteger(teamCount)) return { ok: false, errors: [{ path: "teamCount", message: "Pick a number of teams." }] };
    next = adjustForTeamCount(before, teamCount);
  } else if ((EDITABLE_SECTIONS as readonly string[]).includes(section)) {
    next = { ...before, [section]: payload };
  } else {
    return { ok: false, errors: [{ path: "", message: "Unknown settings section." }] };
  }
  return parseSettings(next);
}
