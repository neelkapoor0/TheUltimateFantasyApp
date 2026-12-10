"use client";

import { useActionState, useState } from "react";
import { fill } from "@/copy/en";
import { draftCopy } from "@/copy/draft";
import { starterSlots, type LeagueSettings } from "@/domain/settings";
import { idleState } from "@/server/actions/form-state";
import { saveLeagueSettings } from "@/server/actions/leagues";
import { Stepper } from "@/components/leagues/settings/controls";
import { FormMessage } from "@/components/ui/form-message";
import { SubmitButton } from "@/components/ui/submit-button";

/** Quick bench-size control in the draft lobby: fewer bench spots, shorter draft. */
export function BenchSizeForm({ leagueId, roster }: { leagueId: string; roster: LeagueSettings["roster"] }) {
  const [state, action] = useActionState(saveLeagueSettings, idleState);
  const [bench, setBench] = useState(roster.slots.BENCH);
  const dirty = bench !== roster.slots.BENCH;
  return (
    <form action={action} className="space-y-1 border-t border-line pt-2">
      <input type="hidden" name="leagueId" value={leagueId} />
      <input type="hidden" name="section" value="roster" />
      <input type="hidden" name="payload" value={JSON.stringify({ ...roster, slots: { ...roster.slots, BENCH: bench } })} />
      <Stepper label={draftCopy.lobby.bench} value={bench} onChange={setBench} min={0} max={15} />
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-muted">{fill(draftCopy.lobby.benchHint, { rounds: String(starterSlots(roster.slots) + bench) })}</p>
        {dirty ? (
          <SubmitButton size="sm" variant="secondary">
            {draftCopy.lobby.benchSave}
          </SubmitButton>
        ) : null}
      </div>
      {state.status === "error" ? <FormMessage>{state.message ?? null}</FormMessage> : null}
    </form>
  );
}
