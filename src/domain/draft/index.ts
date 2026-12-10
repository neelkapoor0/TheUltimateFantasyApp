import type { Position } from "@/domain/settings/schema";

/**
 * Draft helpers. For now: an automatic draft that fills each team's
 * positional needs in snake order, best available first (used by the demo
 * seed, and later by autopick in the live draft).
 */

export interface DraftablePlayer {
  id: string;
  position: Position;
  /** Lower is better (null = unranked, drafted last). */
  rank: number | null;
}

/** Pick order for a draft: snake reverses every other round. */
export function draftOrder(teamIds: string[], rounds: number, snake = true): string[] {
  const order: string[] = [];
  for (let r = 0; r < rounds; r++) {
    const round = snake && r % 2 === 1 ? [...teamIds].reverse() : teamIds;
    order.push(...round);
  }
  return order;
}

/**
 * Each pick takes the best-ranked player still available at a position the
 * team still needs. Teams that can't fill a need (pool ran dry) just skip.
 */
export function autoDraft(
  teamIds: string[],
  pool: DraftablePlayer[],
  needs: Partial<Record<Position, number>>,
  snake = true,
): Map<string, string[]> {
  const rounds = Object.values(needs).reduce((n, v) => n + (v ?? 0), 0);
  const ranked = [...pool].sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || a.id.localeCompare(b.id));
  const taken = new Set<string>();
  const picks = new Map<string, string[]>(teamIds.map((t) => [t, []]));
  const remaining = new Map(teamIds.map((t) => [t, { ...needs }]));

  for (const team of draftOrder(teamIds, rounds, snake)) {
    const need = remaining.get(team)!;
    const pick = ranked.find((p) => !taken.has(p.id) && (need[p.position] ?? 0) > 0);
    if (!pick) continue;
    taken.add(pick.id);
    need[pick.position] = (need[pick.position] ?? 0) - 1;
    picks.get(team)!.push(pick.id);
  }
  return picks;
}

// ---------------------------------------------------------------------------
// Roster fill (the draft room's "My team" panel)
// ---------------------------------------------------------------------------

export type FillSlot = "QB" | "RB" | "WR" | "TE" | "FLEX" | "SUPERFLEX" | "RB_WR" | "WR_TE" | "K" | "DST" | "BENCH";

const ELIGIBLE: Record<FillSlot, readonly Position[]> = {
  QB: ["QB"],
  RB: ["RB"],
  WR: ["WR"],
  TE: ["TE"],
  K: ["K"],
  DST: ["DST"],
  FLEX: ["RB", "WR", "TE"],
  RB_WR: ["RB", "WR"],
  WR_TE: ["WR", "TE"],
  SUPERFLEX: ["QB", "RB", "WR", "TE"],
  BENCH: ["QB", "RB", "WR", "TE", "K", "DST"],
};
/** Dedicated slots first, then the flexible ones, then the bench. */
const FILL_ORDER: FillSlot[] = ["QB", "RB", "WR", "TE", "K", "DST", "RB_WR", "WR_TE", "FLEX", "SUPERFLEX", "BENCH"];

export interface FilledSlot<T> {
  slot: FillSlot;
  player: T | null;
}

/**
 * Put drafted players (in pick order) into lineup slots, the way a draft
 * board shows "QB 1/1, RB 1/2, FLEX —". Players past every slot are left out.
 */
export function rosterFill<T extends { position: Position }>(slots: Partial<Record<FillSlot, number>>, players: T[]): FilledSlot<T>[] {
  const out: FilledSlot<T>[] = [];
  const left = [...players];
  for (const slot of FILL_ORDER) {
    for (let i = 0; i < (slots[slot] ?? 0); i++) {
      const idx = left.findIndex((p) => ELIGIBLE[slot].includes(p.position));
      out.push({ slot, player: idx >= 0 ? left.splice(idx, 1)[0] : null });
    }
  }
  // Keep the display order: dedicated, flex, bench.
  return out;
}

// ---------------------------------------------------------------------------
// Draft grades
// ---------------------------------------------------------------------------

export interface GradedPick {
  teamId: string;
  overall: number;
  /** Ranking value (value over replacement); null when unranked. */
  value: number | null;
}

export const GRADES = ["A+", "A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D", "F"] as const;
export type Grade = (typeof GRADES)[number];

export interface TeamGrade {
  teamId: string;
  grade: Grade;
  /** Total value drafted. */
  value: number;
  /** Value drafted minus what an average team drafts from the same slots. */
  overExpected: number;
}

/**
 * Grade each team's draft by the value it drafted compared with what its pick
 * slots were worth: the k-th pick is "worth" the k-th best value drafted in
 * the whole draft. Then curve across the league (z-score), so every draft
 * has a spread of grades. Negative values (backups) count as zero.
 */
export function draftGrades(picks: GradedPick[]): TeamGrade[] {
  const v = (p: GradedPick) => Math.max(0, p.value ?? 0);
  const slotWorth = picks.map(v).sort((a, b) => b - a);
  const byOverall = [...picks].sort((a, b) => a.overall - b.overall);
  const teams = new Map<string, { value: number; expected: number }>();
  byOverall.forEach((p, i) => {
    const t = teams.get(p.teamId) ?? { value: 0, expected: 0 };
    t.value += v(p);
    t.expected += slotWorth[i] ?? 0;
    teams.set(p.teamId, t);
  });
  const rows = [...teams.entries()].map(([teamId, t]) => ({ teamId, value: t.value, overExpected: t.value - t.expected }));
  const mean = rows.reduce((n, r) => n + r.overExpected, 0) / Math.max(1, rows.length);
  const sd = Math.sqrt(rows.reduce((n, r) => n + (r.overExpected - mean) ** 2, 0) / Math.max(1, rows.length)) || 1;
  const cut = [1.3, 0.9, 0.55, 0.25, 0, -0.25, -0.55, -0.9, -1.2, -1.6];
  return rows
    .map((r) => {
      const z = (r.overExpected - mean) / sd;
      const i = cut.findIndex((c) => z >= c);
      return { ...r, value: Math.round(r.value * 10) / 10, overExpected: Math.round(r.overExpected * 10) / 10, grade: GRADES[i === -1 ? GRADES.length - 1 : i] };
    })
    .sort((a, b) => b.overExpected - a.overExpected);
}
