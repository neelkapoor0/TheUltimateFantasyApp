"use client";

import { useActionState } from "react";
import { draftCopy } from "@/copy/draft";
import { idleState } from "@/server/actions/form-state";
import { scheduleDraft } from "@/server/actions/draft";
import { FormMessage } from "@/components/ui/form-message";
import { SubmitButton } from "@/components/ui/submit-button";

/** Pick a draft time in your own time zone; the server stores it as an instant. */
export function DraftTimeForm({ leagueId, seasonId, current }: { leagueId: string; seasonId: string; current: string | null }) {
  const [state, formAction] = useActionState(scheduleDraft, idleState);
  const local = current ? toLocalInput(new Date(current)) : "";
  return (
    <form
      action={(fd) => {
        const v = String(fd.get("local") ?? "");
        fd.set("startsAt", v ? new Date(v).toISOString() : "");
        return formAction(fd);
      }}
      className="space-y-2"
    >
      <input type="hidden" name="leagueId" value={leagueId} />
      <input type="hidden" name="seasonId" value={seasonId} />
      <div className="flex gap-2">
        <input
          type="datetime-local"
          name="local"
          defaultValue={local}
          aria-label={draftCopy.lobby.when}
          className="h-11 min-w-0 flex-1 rounded-2xl border border-line bg-surface-2 px-3 text-[16px] text-text"
        />
        <SubmitButton size="md" variant="secondary">
          {draftCopy.lobby.setTime}
        </SubmitButton>
      </div>
      {state.status === "error" ? <FormMessage>{state.message ?? null}</FormMessage> : null}
      {state.status === "success" ? <FormMessage tone="success">{draftCopy.lobby.saved}</FormMessage> : null}
    </form>
  );
}

function toLocalInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
