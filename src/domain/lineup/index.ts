import { SLOT_ELIGIBILITY, SLOT_TYPES, type Position, type RosterSlots, type SlotType } from "@/domain/settings/schema";

/**
 * Lineup rules, shared by the UI (instant feedback) and mirrored in the
 * database's set_lineup() function (the real enforcement).
 */

export type StarterSlot = Exclude<SlotType, "BENCH" | "IR">;
export const STARTER_SLOTS = SLOT_TYPES.filter((s): s is StarterSlot => s !== "BENCH" && s !== "IR");

/** Injury statuses that may use an IR slot. */
export const IR_ELIGIBLE = new Set(["ir", "out", "pup", "sus", "na", "cov", "doubtful"]);

export interface LineupPlayer {
  playerId: string;
  position: Position;
  injuryStatus?: string | null;
  /** True once this player's game for the week has kicked off. */
  locked?: boolean;
}

export interface Assignment {
  playerId: string;
  slot: SlotType;
}

export function canFill(slot: SlotType, player: Pick<LineupPlayer, "position" | "injuryStatus">): boolean {
  if (slot === "BENCH") return true;
  if (slot === "IR") return IR_ELIGIBLE.has((player.injuryStatus ?? "").toLowerCase());
  return SLOT_ELIGIBILITY[slot].includes(player.position);
}

export interface LineupError {
  playerId?: string;
  slot?: SlotType;
  message: string;
}

/**
 * Check a proposed lineup against the roster, slot counts, eligibility and
 * kickoff locks. `current` is the saved lineup (to know where locked players
 * must stay).
 */
export function validateLineup(
  proposed: Assignment[],
  roster: LineupPlayer[],
  slots: RosterSlots,
  current: Assignment[] = [],
): LineupError[] {
  const errors: LineupError[] = [];
  const byId = new Map(roster.map((p) => [p.playerId, p]));
  const seen = new Set<string>();

  for (const a of proposed) {
    const player = byId.get(a.playerId);
    if (!player) {
      errors.push({ playerId: a.playerId, message: "That player isn't on this roster." });
      continue;
    }
    if (seen.has(a.playerId)) errors.push({ playerId: a.playerId, message: "A player can only be in one spot." });
    seen.add(a.playerId);
    if (!canFill(a.slot, player)) {
      errors.push({
        playerId: a.playerId,
        slot: a.slot,
        message: a.slot === "IR" ? "Only injured players can go on IR." : `A ${player.position} can't play ${a.slot}.`,
      });
    }
  }
  for (const p of roster) {
    if (!seen.has(p.playerId)) errors.push({ playerId: p.playerId, message: "Every rostered player needs a spot (bench is fine)." });
  }

  const counts = countSlots(proposed);
  for (const slot of SLOT_TYPES) {
    if (slot === "BENCH") continue;
    if ((counts[slot] ?? 0) > slots[slot]) errors.push({ slot, message: `Too many players at ${slot} (max ${slots[slot]}).` });
  }

  const currentSlot = new Map(current.map((a) => [a.playerId, a.slot]));
  for (const a of proposed) {
    const p = byId.get(a.playerId);
    if (p?.locked && currentSlot.has(a.playerId) && currentSlot.get(a.playerId) !== a.slot) {
      errors.push({ playerId: a.playerId, message: "This player's game has started, so they're locked in place." });
    }
  }
  return errors;
}

export function countSlots(assignments: Assignment[]): Partial<Record<SlotType, number>> {
  const counts: Partial<Record<SlotType, number>> = {};
  for (const a of assignments) counts[a.slot] = (counts[a.slot] ?? 0) + 1;
  return counts;
}

/** Most restrictive slots first, so flex spots get what's left over. */
const FILL_ORDER: StarterSlot[] = ["QB", "K", "DST", "TE", "RB", "WR", "WR_TE", "RB_WR", "FLEX", "SUPERFLEX"];

/**
 * The best possible lineup for given points (actual or projected). Locked
 * players stay where they are. Greedy by restrictiveness, which is optimal
 * for these nested slot types in practice.
 */
export function optimalLineup(
  roster: Array<LineupPlayer & { points: number }>,
  slots: RosterSlots,
  current: Assignment[] = [],
): Assignment[] {
  const result = new Map<string, SlotType>();
  const remaining: Record<string, number> = { ...slots };
  const currentSlot = new Map(current.map((a) => [a.playerId, a.slot]));

  // Locked players and IR stay put.
  for (const p of roster) {
    const slot = currentSlot.get(p.playerId);
    if (slot && (p.locked || slot === "IR")) {
      result.set(p.playerId, slot);
      if (slot !== "BENCH") remaining[slot] = (remaining[slot] ?? 0) - 1;
    }
  }

  const available = roster.filter((p) => !result.has(p.playerId)).sort((a, b) => b.points - a.points);
  for (const slot of FILL_ORDER) {
    for (let i = 0; i < (remaining[slot] ?? 0); i++) {
      const pick = available.find((p) => !result.has(p.playerId) && canFill(slot, p));
      if (!pick) break;
      result.set(pick.playerId, slot);
    }
  }
  for (const p of roster) if (!result.has(p.playerId)) result.set(p.playerId, "BENCH");
  return roster.map((p) => ({ playerId: p.playerId, slot: result.get(p.playerId)! }));
}

/** Sum of starters' points. */
export function lineupPoints(assignments: Assignment[], points: Map<string, number>): number {
  let cents = 0;
  for (const a of assignments) {
    if (a.slot === "BENCH" || a.slot === "IR") continue;
    cents += Math.round((points.get(a.playerId) ?? 0) * 100);
  }
  return cents / 100;
}

/** Default spot for a newly added player: an open starting slot they fit, else bench. */
export function defaultSlotFor(player: LineupPlayer, lineup: Assignment[], slots: RosterSlots): SlotType {
  const counts = countSlots(lineup);
  for (const slot of FILL_ORDER) {
    if ((counts[slot] ?? 0) < slots[slot] && canFill(slot, player)) return slot;
  }
  return "BENCH";
}

/**
 * Can `mover` (now in `from`) move into a `to` slot, swapping with `occupant`
 * if there is one? Locked players never move, and the occupant must be able
 * to play the slot the mover leaves.
 */
export function canMove(
  mover: Pick<LineupPlayer, "position" | "injuryStatus" | "locked">,
  from: SlotType,
  to: SlotType,
  occupant?: Pick<LineupPlayer, "position" | "injuryStatus" | "locked"> | null,
): boolean {
  if (mover.locked) return false;
  if (to === from && to !== "BENCH") return false;
  if (!canFill(to, mover)) return false;
  if (!occupant) return true;
  return !occupant.locked && canFill(from, occupant);
}

/** The lineup after moving a player (swapping with the occupant, if any). */
export function applyMove(assign: Map<string, SlotType>, moverId: string, to: SlotType, occupantId?: string | null): Map<string, SlotType> {
  const from = assign.get(moverId);
  const next = new Map(assign);
  if (!from) return next;
  next.set(moverId, to);
  if (occupantId && occupantId !== moverId) next.set(occupantId, from);
  return next;
}
