/**
 * The booth: short, deterministic one-liners for matchups, weeks, waivers,
 * trades and the draft. Template-based (no AI), so the same situation always
 * reads the same way and every line can be checked by tests.
 *
 * House rules (tested): roast fantasy decisions, never people; no sportsbook
 * words; every line passes the word filter.
 */

// ---------------------------------------------------------------------------
// Win chance
// ---------------------------------------------------------------------------

/** Standard normal CDF (Abramowitz–Stegun 7.1.26; error < 1.5e-7). */
export function normalCdf(z: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

/** How much a team's still-to-play projection can swing, as a share of it. */
const SWING = 0.22;

export interface WinChanceSide {
  /** Points scored so far. */
  points: number;
  /** Projected final total (points so far + what's still to play). */
  projected: number;
}

/**
 * Chance the home side finishes ahead, from projected totals. The final
 * margin is treated as normal around the projected margin, with spread that
 * shrinks as fewer points are left to play. Clamped to 1–99% until decided.
 */
export function winChance(home: WinChanceSide, away: WinChanceSide, final = false): number {
  const margin = home.projected - away.projected;
  if (final) return home.points > away.points ? 1 : home.points < away.points ? 0 : 0.5;
  const left = (s: WinChanceSide) => Math.max(0, s.projected - s.points);
  const sd = Math.hypot(SWING * left(home), SWING * left(away));
  if (sd < 0.5) return margin > 0 ? 0.99 : margin < 0 ? 0.01 : 0.5;
  return Math.min(0.99, Math.max(0.01, normalCdf(margin / sd)));
}

// ---------------------------------------------------------------------------
// Picking a line
// ---------------------------------------------------------------------------

/** Stable pick from a list, keyed by something like a matchup id. */
export function pick<T>(options: readonly T[], key: string): T {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return options[(h >>> 0) % options.length];
}

function fill(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? "");
}

const pts = (n: number) => (Math.round(n * 10) / 10).toFixed(1);

// ---------------------------------------------------------------------------
// Matchups
// ---------------------------------------------------------------------------

export const MATCHUP_LINES = {
  preview_close: [
    "Projections can't separate these two. Lineup decisions decide this one.",
    "Dead even on paper. Somebody's bench choice is about to matter.",
    "Too close to call. Check those injury reports twice.",
  ],
  preview_lopsided: [
    "{leader} comes in as the clear pick. {trailer} needs a surprise week.",
    "On paper it's {leader}. On Sunday, anything goes.",
    "{trailer} enters as the underdog. Underdogs make the best highlights.",
  ],
  live_close: [
    "Nail-biter! {gap} points between them and plenty left to play.",
    "Every catch counts in this one.",
    "Grab a seat. This one's going down to the wire.",
  ],
  live_lead: [
    "{leader} is up {gap} and has the lead in the booth's eyes.",
    "{leader} has the momentum. {trailer} needs a big drive.",
    "{trailer} is chasing. Time to find a hero.",
  ],
  live_blowout: [
    "{leader} is running away with it. Up {gap}.",
    "This one's getting out of hand for {trailer}.",
  ],
  comeback: [
    "Comeback alert! {trailer} still projects to pass {leader}.",
    "Don't touch that dial. {trailer} has the players left to flip this.",
  ],
  final_close: [
    "Photo finish! {winner} wins by {gap}.",
    "By a whisker. {winner} survives, {loser} will be thinking about that bench all week.",
    "{winner} takes it by {gap}. That's a heart-rate spike.",
  ],
  final_win: [
    "{winner} takes it, {wpts} to {lpts}.",
    "Final: {winner} over {loser}. A solid day at the office.",
    "{winner} gets the W. {loser} regroups for next week.",
  ],
  final_blowout: [
    "Somebody call the mercy rule. {winner} by {gap}.",
    "{winner} rolled. {loser} might want to rethink that lineup.",
    "That was a statement win for {winner}.",
  ],
  final_tie: ["A tie! Nobody blinked."],
  bye: ["{team} has a bye this week. Enjoy the couch."],
} as const;

export interface MatchupContext {
  id: string;
  status: "upcoming" | "live" | "final";
  home: { name: string; points: number; projected: number };
  away: { name: string; points: number; projected: number } | null;
}

/** One booth line for a matchup. */
export function matchupLine(m: MatchupContext): string {
  if (!m.away) return fill(pick(MATCHUP_LINES.bye, m.id), { team: m.home.name });
  const { home, away } = m;

  if (m.status === "final") {
    if (home.points === away.points) return pick(MATCHUP_LINES.final_tie, m.id);
    const [w, l] = home.points > away.points ? [home, away] : [away, home];
    const gap = w.points - l.points;
    const vars = { winner: w.name, loser: l.name, gap: pts(gap), wpts: pts(w.points), lpts: pts(l.points) };
    const set = gap >= 40 ? MATCHUP_LINES.final_blowout : gap < 5 ? MATCHUP_LINES.final_close : MATCHUP_LINES.final_win;
    return fill(pick(set, m.id), vars);
  }

  if (m.status === "upcoming") {
    const gap = Math.abs(home.projected - away.projected);
    const [leader, trailer] = home.projected >= away.projected ? [home, away] : [away, home];
    const set = gap < 6 ? MATCHUP_LINES.preview_close : MATCHUP_LINES.preview_lopsided;
    return fill(pick(set, m.id), { leader: leader.name, trailer: trailer.name });
  }

  // Live.
  const [leader, trailer] = home.points >= away.points ? [home, away] : [away, home];
  const gap = leader.points - trailer.points;
  const vars = { leader: leader.name, trailer: trailer.name, gap: pts(gap) };
  if (gap > 0 && trailer.projected > leader.projected + 2) return fill(pick(MATCHUP_LINES.comeback, m.id), vars);
  const set = gap < 8 ? MATCHUP_LINES.live_close : gap >= 35 ? MATCHUP_LINES.live_blowout : MATCHUP_LINES.live_lead;
  return fill(pick(set, m.id), vars);
}

// ---------------------------------------------------------------------------
// Team weeks
// ---------------------------------------------------------------------------

export const TEAM_LINES = {
  bench_better: [
    "Ouch. The bench outscored the starters by {gap}.",
    "The bench had the better week. {gap} points left sitting down.",
  ],
  perfect: ["Perfect lineup! Every right call made.", "Not a single point left on the bench. Chef's kiss."],
  hot: ["On fire: {n} wins in a row.", "{n} straight wins. Somebody stop them."],
  cold: ["{n} losses in a row. The comeback story writes itself.", "Rough stretch: {n} straight losses. Bounce-back week?"],
  top_score: ["Top score of the week: {pts}. Take a bow."],
} as const;

/** A note on how a team managed its lineup, or null when there's nothing to say. */
export function lineupNote(key: string, t: { points: number; benchPoints: number; optimalPoints: number }): string | null {
  if (t.benchPoints > t.points && t.benchPoints > 0) return fill(pick(TEAM_LINES.bench_better, key), { gap: pts(t.benchPoints - t.points) });
  if (t.points > 0 && t.optimalPoints > 0 && Math.abs(t.optimalPoints - t.points) < 0.05) return pick(TEAM_LINES.perfect, key);
  return null;
}

/** "W3" / "L2" streak note for 3+ in a row. */
export function streakNote(key: string, streak: { kind: "W" | "L" | "T"; length: number } | null): string | null {
  if (!streak || streak.length < 3 || streak.kind === "T") return null;
  return fill(pick(streak.kind === "W" ? TEAM_LINES.hot : TEAM_LINES.cold, key), { n: String(streak.length) });
}

// ---------------------------------------------------------------------------
// Transactions and the draft
// ---------------------------------------------------------------------------

export const MOVE_LINES = {
  add: ["{team} scoops up {player}.", "{player} joins {team}. Welcome aboard.", "{team} adds {player} off the wire."],
  drop: ["{team} lets {player} go.", "{player} hits the wire, courtesy of {team}."],
  claim: ["{team} wins the claim for {player}.", "Waiver win: {player} heads to {team}."],
  claim_coins: ["{team} spends {coins} coins on {player}. Bold!", "{player} to {team} for {coins} coins."],
  trade: ["Blockbuster! {a} and {b} make a deal.", "Trade alert: {a} and {b} shake hands.", "The phones were busy. {a} and {b} complete a trade."],
  pick: ["{team} takes {player}.", "With pick {n}, {team} selects {player}.", "{team} is on the board with {player}."],
  pick_value: ["Value pick! {player} slid all the way to {n}.", "{team} gets {player} at {n}. That's a steal."],
  pick_reach: ["{team} goes off the board with {player}. Bold move.", "{player} at {n}? {team} clearly knows something."],
  autopick: ["Autopick sends {player} to {team}.", "{team} lets autopick do the work: {player}."],
} as const;

export function moveLine(kind: keyof typeof MOVE_LINES, key: string, vars: Record<string, string>): string {
  return fill(pick(MOVE_LINES[kind], key), vars);
}

/** Draft reaction: value when a player goes well after their rank, reach when well before. */
export function draftPickLine(key: string, p: { team: string; player: string; overall: number; rank: number | null; auto: boolean }): string {
  const vars = { team: p.team, player: p.player, n: String(p.overall) };
  if (p.auto) return moveLine("autopick", key, vars);
  if (p.rank !== null && p.rank > 0) {
    if (p.overall - p.rank >= 15) return moveLine("pick_value", key, vars);
    if (p.rank - p.overall >= 30) return moveLine("pick_reach", key, vars);
  }
  return moveLine("pick", key, vars);
}

/** Every template, for tests that check tone and vocabulary. */
export const ALL_TEMPLATES: string[] = [MATCHUP_LINES, TEAM_LINES, MOVE_LINES].flatMap((group) => Object.values(group).flatMap((list) => [...list]));
