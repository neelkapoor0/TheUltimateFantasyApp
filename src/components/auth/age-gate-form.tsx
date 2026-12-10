"use client";

import { useActionState } from "react";
import { copy } from "@/copy/en";
import { submitAgeGate } from "@/server/actions/auth";
import { idleState } from "@/server/actions/form-state";
import { FormMessage } from "@/components/ui/form-message";
import { SubmitButton } from "@/components/ui/submit-button";
import type { ReactNode } from "react";

export function AgeGateForm({ birthFields }: { birthFields: ReactNode }) {
  const [state, action] = useActionState(submitAgeGate, idleState);
  return (
    <form action={action} className="space-y-5">
      <fieldset className="space-y-4">
        <legend className="font-display text-xl font-bold">{copy.ageGate.question}</legend>
        {birthFields}
        <p className="text-sm text-muted">{copy.ageGate.why}</p>
      </fieldset>
      <FormMessage>{state.status === "error" ? state.message : null}</FormMessage>
      <SubmitButton>{copy.common.continue}</SubmitButton>
    </form>
  );
}
