"use client";

import { useMemo, useState, useTransition } from "react";
import { seasonCopy } from "@/copy/season";
import { applyMove, canMove, optimalLineup, validateLineup, type Assignment } from "@/domain/lineup";
import type { Position, RosterSlots, SlotType } from "@/domain/settings/schema";
import { cn } from "@/lib/cn";
import { saveLineup } from "@/server/actions/season";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/form-message";
import { formatPoints, PlayerLine } from "./player-line";
import { SLOT_SHORT, STARTER_ORDER } from "./slots";

export interface EditorPlayer {
  playerId: string;
  name: string;
  position: Position;
  team: string | null;
  injuryStatus: string | null;
  slot: SlotType;
  points: number;
  projected: number;
  locked: boolean;
  /** "vs BUF · Sun 1:00 PM", "Bye", "Final"… (formatted on the server). */
  detail: string;
}

interface Row {
  key: string;
  slot: SlotType;
  playerId: string | null;
}

/** Fixed rows for each slot, filled with whoever holds that slot now. */
function buildRows(slots: RosterSlots, assign: Map<string, SlotType>): { starters: Row[]; bench: Row[]; ir: Row[] } {
  const holders = new Map<SlotType, string[]>();
  for (const [id, slot] of assign) holders.set(slot, [...(holders.get(slot) ?? []), id]);
  const rowsFor = (slot: SlotType, count: number): Row[] => {
    const ids = holders.get(slot) ?? [];
    return Array.from({ length: Math.max(count, ids.length) }, (_, i) => ({ key: `${slot}-${i}`, slot, playerId: ids[i] ?? null }));
  };
  return {
    starters: STARTER_ORDER.flatMap((s) => rowsFor(s, slots[s])),
    bench: rowsFor("BENCH", 0),
    ir: rowsFor("IR", slots.IR),
  };
}

export function LineupEditor({
  leagueId,
  teamId,
  week,
  slots,
  players,
  editable,
  readOnlyReason,
}: {
  leagueId: string;
  teamId: string;
  week: number;
  slots: RosterSlots;
  players: EditorPlayer[];
  editable: boolean;
  readOnlyReason?: string | null;
}) {
  const original = useMemo(() => new Map(players.map((p) => [p.playerId, p.slot])), [players]);
  const byId = useMemo(() => new Map(players.map((p) => [p.playerId, p])), [players]);
  const [assign, setAssign] = useState(original);
  const [selected, setSelected] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [flagged, setFlagged] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const rows = buildRows(slots, assign);
  const dirty = [...assign].some(([id, slot]) => original.get(id) !== slot);
  const totalProjected = [...assign]
    .filter(([, slot]) => slot !== "BENCH" && slot !== "IR")
    .reduce((n, [id]) => n + Math.round((byId.get(id)?.projected ?? 0) * 100), 0);

  /** Can the selected player go to this row (swapping with whoever is there)? */
  function canTarget(row: Row): boolean {
    if (!selected || row.playerId === selected) return false;
    return canMove(byId.get(selected)!, assign.get(selected)!, row.slot, row.playerId ? byId.get(row.playerId) : null);
  }

  function moveTo(row: Row) {
    if (!selected) return;
    setAssign(applyMove(assign, selected, row.slot, row.playerId));
    setSelected(null);
    setMessage(null);
    setFlagged(null);
  }

  function toBench() {
    if (!selected) return;
    setAssign(applyMove(assign, selected, "BENCH"));
    setSelected(null);
  }

  function best() {
    const roster = players.map((p) => ({ ...p, points: p.projected }));
    const current: Assignment[] = [...assign].map(([playerId, slot]) => ({ playerId, slot }));
    const result = optimalLineup(roster, slots, current);
    setAssign(new Map(result.map((a) => [a.playerId, a.slot])));
    setSelected(null);
    setMessage(null);
  }

  function save() {
    const proposed: Assignment[] = [...assign].map(([playerId, slot]) => ({ playerId, slot }));
    const errors = validateLineup(
      proposed,
      players,
      slots,
      players.map((p) => ({ playerId: p.playerId, slot: p.slot })),
    );
    if (errors.length > 0) {
      setMessage({ tone: "error", text: errors[0].message });
      setFlagged(errors[0].playerId ?? null);
      return;
    }
    startTransition(async () => {
      const result = await saveLineup({ leagueId, teamId, week, lineup: proposed.map((a) => ({ player_id: a.playerId, slot: a.slot })) });
      setMessage({ tone: result.ok ? "success" : "error", text: result.message });
      setFlagged(result.playerId ?? null);
    });
  }

  const renderRow = (row: Row) => {
    const p = row.playerId ? byId.get(row.playerId) : null;
    const isSelected = !!p && selected === p.playerId;
    const target = canTarget(row);
    return (
      <li
        key={row.key}
        className={cn(
          "flex items-center gap-3 px-3 py-2.5",
          isSelected && "bg-accent/10",
          target && "bg-success/5",
          p && flagged === p.playerId && "bg-danger/10",
        )}
      >
        <span className="w-12 shrink-0 text-center text-[11px] font-bold uppercase text-faint">{SLOT_SHORT[row.slot]}</span>
        {p ? (
          <PlayerLine
            id={p.playerId}
            name={p.name}
            position={p.position}
            team={p.team}
            injuryStatus={p.injuryStatus}
            detail={p.detail}
            className="flex-1"
          />
        ) : (
          <span className="flex-1 text-sm text-faint">{seasonCopy.lineup.empty}</span>
        )}
        {p ? (
          <span className="w-12 text-right text-sm tabular-nums">
            <span className="block font-semibold">{formatPoints(p.locked ? p.points : p.projected)}</span>
            <span className="block text-[10px] uppercase text-faint">{p.locked ? seasonCopy.lineup.points : seasonCopy.lineup.projected}</span>
          </span>
        ) : null}
        {editable ? (
          <span className="w-16 shrink-0 text-right">
            {target ? (
              <Button size="sm" variant="primary" className="h-8 px-3" onClick={() => moveTo(row)}>
                {seasonCopy.lineup.here}
              </Button>
            ) : p?.locked ? (
              <span title={seasonCopy.lineup.lockedHint} className="text-xs font-semibold text-faint">
                🔒 {seasonCopy.lineup.locked}
              </span>
            ) : p ? (
              <Button
                size="sm"
                variant={isSelected ? "secondary" : "ghost"}
                className="h-8 px-3"
                onClick={() => setSelected(isSelected ? null : p.playerId)}
              >
                {isSelected ? seasonCopy.lineup.cancel : seasonCopy.lineup.move}
              </Button>
            ) : null}
          </span>
        ) : null}
      </li>
    );
  };

  const benchTarget = !!selected && assign.get(selected) !== "BENCH";

  return (
    <div className="space-y-4">
      {readOnlyReason ? <FormMessage tone="info">{readOnlyReason}</FormMessage> : null}

      <section className="space-y-2">
        <div className="flex items-baseline justify-between">
          <h2 className="font-display text-lg font-bold">{seasonCopy.lineup.starters}</h2>
          <span className="text-sm text-muted">
            {seasonCopy.lineup.projected} <span className="font-semibold text-text tabular-nums">{formatPoints(totalProjected / 100)}</span>
          </span>
        </div>
        <ul className="divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface">{rows.starters.map(renderRow)}</ul>
      </section>

      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-bold">{seasonCopy.lineup.bench}</h2>
          {editable && benchTarget ? (
            <Button size="sm" variant="primary" className="h-8 px-3" onClick={toBench}>
              {seasonCopy.lineup.here}
            </Button>
          ) : null}
        </div>
        {rows.bench.length > 0 ? (
          <ul className="divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface">{rows.bench.map(renderRow)}</ul>
        ) : (
          <p className="text-sm text-faint">{seasonCopy.lineup.empty}</p>
        )}
      </section>

      {slots.IR > 0 ? (
        <section className="space-y-2">
          <h2 className="font-display text-lg font-bold">{seasonCopy.lineup.ir}</h2>
          <ul className="divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface">{rows.ir.map(renderRow)}</ul>
        </section>
      ) : null}

      {editable ? (
        <div className="sticky bottom-24 z-10 space-y-2 rounded-[var(--radius-card)] border border-line bg-bg/90 p-3 backdrop-blur">
          {message ? <FormMessage tone={message.tone}>{message.text}</FormMessage> : null}
          <div className="flex gap-2">
            <Button variant="secondary" size="md" className="flex-1" onClick={best} title={seasonCopy.lineup.bestHint} disabled={pending}>
              {seasonCopy.lineup.best}
            </Button>
            {dirty ? (
              <Button variant="ghost" size="md" onClick={() => setAssign(original)} disabled={pending}>
                {seasonCopy.lineup.reset}
              </Button>
            ) : null}
            <Button variant="primary" size="md" className="flex-1" onClick={save} disabled={!dirty || pending}>
              {pending ? seasonCopy.lineup.saving : seasonCopy.lineup.save}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
