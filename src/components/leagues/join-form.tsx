"use client";

import { useActionState } from "react";
import { leagueCopy } from "@/copy/leagues";
import { joinLeague } from "@/server/actions/leagues";
import { idleState } from "@/server/actions/form-state";
import { Field, FieldError, Input, Label } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { SubmitButton } from "@/components/ui/submit-button";

/** Join by code. With a fixed code (invite page), it's just a button. */
export function JoinForm({ code }: { code?: string }) {
  const [state, action] = useActionState(joinLeague, idleState);
  return (
    <form action={action} className="space-y-4">
      {code ? (
        <input type="hidden" name="code" value={code} />
      ) : (
        <Field>
          <Label htmlFor="code">{leagueCopy.join.code}</Label>
          <Input
            id="code"
            name="code"
            required
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            maxLength={12}
            placeholder="ABCD2345"
            className="text-center font-mono text-xl tracking-[0.3em] uppercase"
            defaultValue={state.values?.code}
            aria-invalid={!!state.fieldErrors?.code}
            aria-describedby="code-error"
          />
          <FieldError id="code-error">{state.fieldErrors?.code}</FieldError>
        </Field>
      )}
      <FormMessage>{state.status === "error" ? state.message || null : null}</FormMessage>
      <SubmitButton pendingLabel={leagueCopy.join.submitting}>{code ? leagueCopy.invite.join : leagueCopy.join.submit}</SubmitButton>
    </form>
  );
}
