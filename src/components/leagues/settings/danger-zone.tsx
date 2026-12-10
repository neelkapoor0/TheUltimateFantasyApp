"use client";

import { useActionState, useState } from "react";
import { leagueCopy } from "@/copy/leagues";
import { deleteLeague } from "@/server/actions/leagues";
import { idleState } from "@/server/actions/form-state";
import { Field, Input, Label } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { SubmitButton } from "@/components/ui/submit-button";

/** Delete requires typing the league's exact name (checked again in the database). */
export function DeleteLeagueForm({ leagueId, leagueName }: { leagueId: string; leagueName: string }) {
  const [state, action] = useActionState(deleteLeague, idleState);
  const [typed, setTyped] = useState("");
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="leagueId" value={leagueId} />
      <Field>
        <Label htmlFor="confirmName">{leagueCopy.settings.danger.confirmLabel}</Label>
        <Input id="confirmName" name="confirmName" autoComplete="off" placeholder={leagueName} value={typed} onChange={(e) => setTyped(e.target.value)} />
      </Field>
      <FormMessage>{state.status === "error" ? state.message || null : null}</FormMessage>
      <SubmitButton variant="danger" size="md" disabled={typed.trim() !== leagueName}>
        {leagueCopy.settings.danger.delete}
      </SubmitButton>
    </form>
  );
}
