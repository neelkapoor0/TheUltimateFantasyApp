import "server-only";
import { createClient } from "@/lib/supabase/server";

export const REACTIONS = ["🔥", "💀", "🐐", "😭", "🧢"] as const;
export type Reaction = (typeof REACTIONS)[number];
export type ReactionKind = "move" | "matchup";

export interface ReactionSummary {
  counts: Partial<Record<Reaction, number>>;
  mine: Reaction[];
}

/** Reaction counts (and mine) for a batch of targets. */
export async function reactionsFor(kind: ReactionKind, ids: string[], userId: string): Promise<Map<string, ReactionSummary>> {
  const out = new Map<string, ReactionSummary>(ids.map((id) => [id, { counts: {}, mine: [] }]));
  if (ids.length === 0) return out;
  const supabase = await createClient();
  const { data } = await supabase.from("reactions").select("target_id, user_id, emoji").eq("target_kind", kind).in("target_id", ids);
  for (const r of data ?? []) {
    const s = out.get(r.target_id as string);
    if (!s) continue;
    const e = r.emoji as Reaction;
    s.counts[e] = (s.counts[e] ?? 0) + 1;
    if (r.user_id === userId) s.mine.push(e);
  }
  return out;
}
