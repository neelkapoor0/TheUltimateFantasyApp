"use client";

import { useActionState, useEffect, useRef } from "react";
import { fill } from "@/copy/en";
import { txCopy } from "@/copy/transactions";
import { idleState, type FormState } from "@/server/actions/form-state";
import { FormMessage } from "@/components/ui/form-message";
import { SubmitButton } from "@/components/ui/submit-button";
import { cn } from "@/lib/cn";

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;

/**
 * Add a free agent or put in a waiver claim. Opens a small panel to pick
 * who to drop (required when the roster is full) and, in bidding leagues,
 * how many waiver coins to offer.
 */
export function MoveForm({
  action,
  kind,
  leagueId,
  teamId,
  playerId,
  playerName,
  roster,
  rosterFull,
  coins,
  back,
}: {
  action: Action;
  kind: "add" | "claim";
  leagueId: string;
  teamId: string;
  playerId: string;
  playerName: string;
  roster: Array<{ id: string; name: string; position: string }>;
  rosterFull: boolean;
  /** Waiver coins left, in bidding leagues (null: rolling priority). */
  coins: number | null;
  /** The list URL to come back to (with a confirmation) after the move. */
  back: string;
}) {
  const [state, formAction] = useActionState(action, idleState);
  const details = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (state.status === "success" && details.current) details.current.open = false;
  }, [state]);
  const label = kind === "add" ? txCopy.players.add : txCopy.players.claim;

  return (
    <details ref={details} className="group relative">
      <summary
        className={cn(
          "inline-flex h-8 cursor-pointer list-none items-center rounded-full px-3 text-xs font-bold uppercase tracking-wide transition [&::-webkit-details-marker]:hidden",
          kind === "add" ? "bg-accent text-accent-contrast" : "bg-gold/15 text-gold ring-1 ring-gold/40",
        )}
        aria-label={`${label} ${playerName}`}
      >
        {label}
      </summary>
      <form
        action={formAction}
        className="absolute right-0 top-10 z-20 w-72 space-y-3 rounded-2xl border border-line bg-surface p-4 shadow-2xl shadow-black/50"
      >
        <input type="hidden" name="leagueId" value={leagueId} />
        <input type="hidden" name="teamId" value={teamId} />
        <input type="hidden" name="playerId" value={playerId} />
        <input type="hidden" name="back" value={back} />
        <p className="font-display text-base font-semibold uppercase leading-tight">{playerName}</p>
        {roster.length > 0 ? (
          <label className="block space-y-1 text-xs font-semibold text-muted">
            <span>{rosterFull ? txCopy.players.dropRequired : txCopy.players.dropFor}</span>
            <select name="drop" required={rosterFull} defaultValue="" className="h-10 w-full rounded-xl border border-line bg-surface-2 px-2 text-sm text-text">
              {rosterFull ? <option value="" disabled>{txCopy.players.dropRequired}</option> : <option value="">{txCopy.players.dropNobody}</option>}
              {roster.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.position} · {p.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {kind === "claim" && coins !== null ? (
          <label className="block space-y-1 text-xs font-semibold text-muted">
            <span>{txCopy.players.bid}</span>
            <input
              name="bid"
              type="number"
              inputMode="numeric"
              min={0}
              max={coins}
              defaultValue={0}
              className="h-10 w-full rounded-xl border border-line bg-surface-2 px-3 text-[16px] text-text"
            />
            <span className="block font-normal text-faint">{fill(txCopy.players.bidHint, { coins: String(coins) })}</span>
          </label>
        ) : null}
        <SubmitButton size="md" className="w-full" variant={kind === "add" ? "primary" : "secondary"}>
          {kind === "add" ? txCopy.players.confirmAdd : txCopy.players.confirmClaim}
        </SubmitButton>
        {state.status === "error" && state.message ? <FormMessage>{state.message}</FormMessage> : null}
      </form>
      {state.status === "success" && state.message ? (
        <p role="status" className="sr-only">
          {state.message}
        </p>
      ) : null}
    </details>
  );
}
