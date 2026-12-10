import type { RosterSlots, SlotType } from "@/domain/settings/schema";
import { lineupPoints, optimalLineup, type LineupPlayer } from ".";

/**
 * Lineup checkup: starters who won't play (bye, out, injured reserve),
 * doubtful ones, empty starting slots, and how many projected points the
 * best lineup would add. Only players whose game hasn't started count:
 * locked players can't be moved anyway.
 */

export type CheckupReason = "bye" | "out" | "doubtful";

export interface CheckupPlayer extends LineupPlayer {
  name: string;
  slot: SlotType;
  projected: number;
  /** Game state from scoring: "bye" when the team doesn't play this week. */
  game: "bye" | "scheduled" | "in_progress" | "final";
}

export interface Checkup {
  problems: Array<{ playerId: string; name: string; slot: SlotType; reason: CheckupReason }>;
  emptySlots: number;
  /** Projected points the best lineup adds over this one (0 when it's already best). */
  gain: number;
}

const OUT = /^(out|ir|pup|sus|na|cov)/i;
const starter = (slot: SlotType) => slot !== "BENCH" && slot !== "IR";

export function lineupCheckup(players: CheckupPlayer[], slots: RosterSlots): Checkup {
  const problems: Checkup["problems"] = [];
  for (const p of players) {
    if (!starter(p.slot) || p.locked) continue;
    const reason: CheckupReason | null = p.game === "bye" ? "bye" : p.injuryStatus && OUT.test(p.injuryStatus) ? "out" : p.injuryStatus && /^doubtful/i.test(p.injuryStatus) ? "doubtful" : null;
    if (reason) problems.push({ playerId: p.playerId, name: p.name, slot: p.slot, reason });
  }
  const filled = players.filter((p) => starter(p.slot)).length;
  const wanted = Object.entries(slots).reduce((n, [slot, count]) => n + (starter(slot as SlotType) ? count : 0), 0);
  // Byes and injured players project to ~0; treat them as 0 so the best lineup avoids them.
  const roster = players.map((p) => ({ ...p, points: p.game === "bye" || (p.injuryStatus && OUT.test(p.injuryStatus)) ? 0 : p.projected }));
  const current = players.map((p) => ({ playerId: p.playerId, slot: p.slot }));
  const points = new Map(roster.map((p) => [p.playerId, p.points]));
  const best = optimalLineup(roster, slots, current);
  const gain = Math.max(0, Math.round((lineupPoints(best, points) - lineupPoints(current, points)) * 10) / 10);
  return { problems, emptySlots: Math.max(0, wanted - filled), gain };
}

/** Worth a banner: someone won't play, a slot is empty, or the best lineup adds a few points. */
export function needsAttention(c: Checkup): boolean {
  return c.problems.some((p) => p.reason !== "doubtful") || c.emptySlots > 0 || c.gain >= 3;
}
