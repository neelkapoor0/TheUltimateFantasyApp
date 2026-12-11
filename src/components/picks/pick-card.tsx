"use client";

import { useActionState, useState } from "react";
import { fill } from "@/copy/en";
import { picksCopy as c } from "@/copy/picks";
import type { CardOption } from "@/domain/picks";
import { cn } from "@/lib/cn";
import { cancelPick, placePick } from "@/server/actions/picks";
import { idleState } from "@/server/actions/form-state";
import { SubmitButton } from "@/components/ui/submit-button";
import { Tag } from "@/components/ui/tag";

export interface PickCardProps {
  leagueId: string;
  card: { id: string; title: string; subtitle: string | null; options: CardOption[]; status: "open" | "settled" | "void"; result: string | null };
  mine: { id: string; option: string; amount: number; multiplier: number; reward: number | null; status: "open" | "won" | "lost" | "void" } | null;
  locked: boolean;
  lockLabel: string;
  /** Most coins allowed on one pick right now (0: none). */
  maxAmount: number;
  /** The member has used every pick this week. */
  atLimit: boolean;
  currency: string;
}

const pct = (n: number) => `${Math.round(n * 100)}%`;

/** One pick card: options with chance and reward, then how many coins to put on the line. */
export function PickCard({ leagueId, card, mine, locked, lockLabel, maxAmount, atLimit, currency }: PickCardProps) {
  const [choice, setChoice] = useState<string | null>(null);
  const [amount, setAmount] = useState(() => Math.min(25, maxAmount));
  const [state, action] = useActionState(placePick, idleState);
  const [cancelState, cancelAction] = useActionState(cancelPick, idleState);
  const canPick = !locked && !mine && card.status === "open" && maxAmount > 0 && !atLimit;
  const chosen = card.options.find((o) => o.key === (mine?.option ?? choice));

  return (
    <article className={cn("lift overflow-hidden rounded-[var(--radius-card)] border bg-surface", mine ? "border-accent/60" : "border-transparent")}>
      <header className="flex items-start justify-between gap-3 px-4 pb-2 pt-3">
        <div className="min-w-0">
          <h3 className="font-display text-xl font-extrabold leading-tight">{card.title}</h3>
          {card.subtitle ? <p className="text-xs text-muted">{card.subtitle}</p> : null}
        </div>
        <span className={cn("chyron shrink-0 pt-1", locked ? "text-faint" : "text-accent")}>{locked ? c.locked : lockLabel}</span>
      </header>

      <ul className="grid grid-cols-2 gap-px border-y border-line bg-line [&>li:last-child:nth-child(odd)]:col-span-2">
        {card.options.map((o) => {
          const picked = mine?.option === o.key;
          const selected = !mine && choice === o.key;
          const winner = card.result === o.key;
          return (
            <li key={o.key} className="bg-surface">
              <button
                type="button"
                disabled={!canPick}
                aria-pressed={selected}
                onClick={() => setChoice(selected ? null : o.key)}
                className={cn(
                  "flex h-full w-full flex-col gap-1 px-4 py-3 text-left transition",
                  canPick && "hover:bg-surface-2",
                  selected && "bg-accent text-accent-contrast hover:bg-accent",
                  picked && "bg-accent/10",
                )}
              >
                {/* The name gets the full width; detail and reward share the row below. */}
                <span className="flex min-w-0 items-center gap-1.5 font-semibold">
                  {winner ? <span aria-label="Result">✓</span> : null}
                  <span className="truncate">{o.label}</span>
                </span>
                <span className="flex items-end justify-between gap-2">
                  <span className={cn("min-w-0 pb-0.5 text-[11px] leading-tight", selected ? "text-accent-contrast/80" : "text-muted")}>
                    {o.sub ? <span className="block truncate">{o.sub}</span> : null}
                    <span className="block whitespace-nowrap">{fill(c.chance, { pct: pct(o.chance) })}</span>
                  </span>
                  <span className={cn("score shrink-0 text-2xl leading-none", selected ? "" : picked ? "text-accent" : "text-text")}>{fill(c.reward, { m: o.multiplier.toFixed(1) })}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {mine ? (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
          <span>
            <span className="chyron text-faint">{c.yourPick} </span>
            <span className="font-semibold">{chosen?.label}</span>
            <span className="text-muted">
              {" "}
              · {mine.amount} {currency} · ×{mine.multiplier.toFixed(1)}
            </span>
          </span>
          {mine.status === "won" ? (
            <Tag tone="good">{fill(c.won, { n: String(mine.reward ?? 0) })}</Tag>
          ) : mine.status === "lost" ? (
            <Tag tone="bad">{c.lost}</Tag>
          ) : mine.status === "void" ? (
            <Tag>{c.void}</Tag>
          ) : locked ? (
            <span className="text-xs text-muted">{c.pending}</span>
          ) : (
            <form action={cancelAction}>
              <input type="hidden" name="leagueId" value={leagueId} />
              <input type="hidden" name="pickId" value={mine.id} />
              <SubmitButton variant="ghost" size="sm">
                {c.takeBack}
              </SubmitButton>
            </form>
          )}
          {cancelState.status === "error" ? <p className="w-full text-xs text-danger">{cancelState.message}</p> : null}
        </div>
      ) : canPick && chosen ? (
        <form action={action} className="space-y-3 px-4 py-3">
          <input type="hidden" name="leagueId" value={leagueId} />
          <input type="hidden" name="cardId" value={card.id} />
          <input type="hidden" name="option" value={chosen.key} />
          <label className="block space-y-2">
            <span className="chyron text-muted">{fill(c.amount, { currency })}</span>
            <span className="flex items-center gap-2">
              {[10, 25, 50, maxAmount]
                .filter((n, i, all) => n > 0 && n <= maxAmount && all.indexOf(n) === i)
                .map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setAmount(n)}
                    className={cn("h-9 min-w-12 rounded-full border px-2 tabular text-sm font-bold", amount === n ? "border-accent bg-accent/15 text-accent" : "border-line text-muted")}
                  >
                    {n === maxAmount ? "MAX" : n}
                  </button>
                ))}
              <input
                name="amount"
                type="number"
                inputMode="numeric"
                min={1}
                max={maxAmount}
                value={amount}
                onChange={(e) => setAmount(Math.max(0, Math.min(maxAmount, Math.floor(Number(e.target.value) || 0))))}
                className="h-9 w-20 flex-1 border border-line bg-bg px-2 text-right tabular text-sm rounded-2xl"
                aria-label={fill(c.amount, { currency })}
              />
            </span>
          </label>
          <SubmitButton size="md" className="w-full" pendingLabel={c.locking} disabled={amount < 1}>
            {c.lockIn} · {fill(c.potential, { n: String(Math.round(amount * chosen.multiplier)) })}
          </SubmitButton>
          {state.status === "error" ? (
            <p role="alert" className="text-xs text-danger">
              {state.message}
            </p>
          ) : null}
        </form>
      ) : null}
    </article>
  );
}
