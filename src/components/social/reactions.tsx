"use client";

import { useOptimistic, useTransition } from "react";
import { cn } from "@/lib/cn";
import { toggleReaction } from "@/server/actions/picks";

const SET = ["🔥", "💀", "🐐", "😭", "🧢"] as const;
type Emoji = (typeof SET)[number];

/** Fixed emoji reactions. No free text, so nothing to moderate. */
export function Reactions({
  kind,
  targetId,
  counts,
  mine,
  compact,
}: {
  kind: "move" | "matchup";
  targetId: string;
  counts: Partial<Record<Emoji, number>>;
  mine: Emoji[];
  compact?: boolean;
}) {
  const [state, apply] = useOptimistic({ counts, mine }, (s, emoji: Emoji) => {
    const on = !s.mine.includes(emoji);
    return {
      counts: { ...s.counts, [emoji]: Math.max(0, (s.counts[emoji] ?? 0) + (on ? 1 : -1)) },
      mine: on ? [...s.mine, emoji] : s.mine.filter((e) => e !== emoji),
    };
  });
  const [, start] = useTransition();
  const shown = compact ? SET.filter((e) => (state.counts[e] ?? 0) > 0) : SET;

  return (
    <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Reactions">
      {(compact && shown.length === 0 ? SET : shown).map((emoji) => {
        const n = state.counts[emoji] ?? 0;
        const on = state.mine.includes(emoji);
        return (
          <button
            key={emoji}
            type="button"
            aria-pressed={on}
            aria-label={`React ${emoji}`}
            onClick={() =>
              start(async () => {
                apply(emoji);
                await toggleReaction(kind, targetId, emoji);
              })
            }
            className={cn(
              "inline-flex h-7 items-center gap-1 border px-1.5 text-sm transition",
              on ? "border-accent bg-accent/15" : "border-line bg-surface-2/60 hover:border-faint",
              compact && n === 0 && "opacity-50",
            )}
          >
            <span aria-hidden>{emoji}</span>
            {n > 0 ? <span className="font-mono text-[11px] font-bold tabular-nums">{n}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
