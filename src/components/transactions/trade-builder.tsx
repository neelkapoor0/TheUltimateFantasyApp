"use client";

import { useActionState, useState } from "react";
import { fill } from "@/copy/en";
import { txCopy } from "@/copy/transactions";
import { cn } from "@/lib/cn";
import { idleState } from "@/server/actions/form-state";
import { proposeTrade } from "@/server/actions/transactions";
import { FormMessage } from "@/components/ui/form-message";
import { SubmitButton } from "@/components/ui/submit-button";
import { PlayerPhoto } from "@/components/media/player-photo";
import { InjuryBadge, PositionBadge } from "@/components/players/player-badges";

export interface BuilderPlayer {
  id: string;
  name: string;
  position: string;
  team: string | null;
  projected: number | null;
  injuryStatus?: string | null;
  bye?: boolean;
}

/**
 * Pick players from both rosters. The projected-points hint updates as you
 * go; the database re-checks everything when the offer is accepted.
 */
export function TradeBuilder({
  leagueId,
  myTeam,
  theirTeam,
  myRoster,
  theirRoster,
  initialGive = [],
  initialGet = [],
  parentId,
}: {
  leagueId: string;
  myTeam: { id: string; name: string };
  theirTeam: { id: string; name: string };
  myRoster: BuilderPlayer[];
  theirRoster: BuilderPlayer[];
  initialGive?: string[];
  initialGet?: string[];
  parentId?: string;
}) {
  const [state, formAction] = useActionState(proposeTrade, idleState);
  const [give, setGive] = useState(() => new Set(initialGive));
  const [get, setGet] = useState(() => new Set(initialGet));

  const sum = (roster: BuilderPlayer[], ids: Set<string>) => roster.filter((p) => ids.has(p.id)).reduce((n, p) => n + (p.projected ?? 0), 0);
  const giveTotal = sum(myRoster, give);
  const getTotal = sum(theirRoster, get);
  const any = give.size + get.size > 0;
  const diff = getTotal - giveTotal;
  const scale = Math.max(giveTotal, getTotal, 1);
  const verdict = Math.abs(diff) / scale < 0.1 ? txCopy.trades.builder.even : diff > 0 ? txCopy.trades.builder.youWin : txCopy.trades.builder.theyWin;

  const toggle = (set: Set<string>, update: (s: Set<string>) => void, id: string) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    update(next);
  };

  const column = (title: string, team: string, roster: BuilderPlayer[], picked: Set<string>, name: "give" | "get", update: (s: Set<string>) => void) => (
    <fieldset className="min-w-0 space-y-2">
      <legend className="chyron mb-1 truncate text-muted">
        {title} · {team}
      </legend>
      {roster.length === 0 ? (
        <p className="text-sm text-faint">{txCopy.trades.builder.noRoster}</p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface/80">
          {roster.map((p) => {
            const on = picked.has(p.id);
            return (
              <li key={p.id}>
                <label className={cn("flex cursor-pointer items-center gap-2 px-2.5 py-2 transition", on ? "bg-accent/10" : "hover:bg-surface-2")}>
                  <input type="checkbox" name={name} value={p.id} checked={on} onChange={() => toggle(picked, update, p.id)} className="size-4 accent-[var(--accent)]" />
                  <PlayerPhoto id={p.id} name={p.name} team={p.team} position={p.position} size={32} badge={false} />
                  <PositionBadge position={p.position} className="h-[18px] min-w-0 px-1 text-[10px]" />
                  <span className="flex min-w-0 flex-1 items-center gap-1.5">
                    <span className="truncate text-sm font-semibold">{p.name}</span>
                    <InjuryBadge status={p.injuryStatus ?? null} />
                  </span>
                  <span className="score shrink-0 text-sm text-muted">{p.bye ? "BYE" : p.projected !== null ? p.projected.toFixed(1) : "–"}</span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
    </fieldset>
  );

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="leagueId" value={leagueId} />
      <input type="hidden" name="fromTeam" value={myTeam.id} />
      <input type="hidden" name="toTeam" value={theirTeam.id} />
      {parentId ? <input type="hidden" name="parent" value={parentId} /> : null}

      <div className="grid gap-4 sm:grid-cols-2">
        {column(txCopy.trades.builder.youGive, myTeam.name, myRoster, give, "give", setGive)}
        {column(txCopy.trades.builder.youGet, theirTeam.name, theirRoster, get, "get", setGet)}
      </div>

      <div className="rounded-2xl border border-line bg-surface-2/60 p-3" aria-live="polite">
        <div className="flex items-center justify-between gap-3">
          <div className="text-center">
            <p className="chyron text-faint">{txCopy.trades.builder.youGive}</p>
            <p className="score text-2xl">{giveTotal.toFixed(1)}</p>
          </div>
          <p className={cn("flex-1 text-center text-sm font-semibold", !any ? "text-faint" : diff >= 0 ? "text-success" : "text-warning")}>
            {any ? verdict : txCopy.trades.builder.empty}
          </p>
          <div className="text-center">
            <p className="chyron text-faint">{txCopy.trades.builder.youGet}</p>
            <p className="score text-2xl">{getTotal.toFixed(1)}</p>
          </div>
        </div>
        <p className="mt-1 text-center text-[11px] text-faint">
          {fill(txCopy.trades.builder.hint, { give: giveTotal.toFixed(1), get: getTotal.toFixed(1) })}
        </p>
      </div>

      <label className="block space-y-1">
        <span className="text-sm font-semibold">{txCopy.trades.builder.note}</span>
        <textarea
          name="note"
          maxLength={280}
          rows={2}
          defaultValue={state.values?.note ?? ""}
          placeholder={txCopy.trades.builder.notePlaceholder}
          className="w-full rounded-2xl border border-line bg-surface-2 px-3 py-2 text-[16px] outline-none focus:border-accent"
        />
        {state.fieldErrors?.note ? <FormMessage>{state.fieldErrors.note}</FormMessage> : null}
      </label>

      <SubmitButton className="w-full" disabled={!any}>
        {parentId ? txCopy.trades.builder.sendCounter : txCopy.trades.builder.send}
      </SubmitButton>
      {state.status === "error" && state.message ? <FormMessage>{state.message}</FormMessage> : null}
    </form>
  );
}
