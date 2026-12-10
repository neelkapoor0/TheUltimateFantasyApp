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
