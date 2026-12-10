"use client";

import { useActionState } from "react";
import { copy } from "@/copy/en";
import { signUpWithEmail } from "@/server/actions/auth";
import { idleState } from "@/server/actions/form-state";
import { Field, FieldError, Hint, Input, Label } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { SubmitButton } from "@/components/ui/submit-button";

export function SignupForm() {
  const [state, action] = useActionState(signUpWithEmail, idleState);

  if (state.status === "success") {
    return (
      <div className="space-y-2 text-center">
        <p className="text-4xl">📬</p>
        <h2 className="font-display text-xl font-bold">{copy.signup.checkEmailTitle}</h2>
        <p className="text-muted">{state.message}</p>
      </div>
    );
  }

  return (
    <form action={action} className="space-y-4" noValidate>
      <Field>
        <Label htmlFor="email">{copy.signup.email}</Label>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          required
          defaultValue={state.values?.email}
          aria-invalid={Boolean(state.fieldErrors?.email)}
          aria-describedby="email-error"
        />
        <FieldError id="email-error">{state.fieldErrors?.email}</FieldError>
      </Field>
      <Field>
        <Label htmlFor="password">{copy.signup.password}</Label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          aria-invalid={Boolean(state.fieldErrors?.password)}
          aria-describedby="password-hint password-error"
        />
        <Hint id="password-hint">{copy.signup.passwordHint}</Hint>
        <FieldError id="password-error">{state.fieldErrors?.password}</FieldError>
      </Field>
      <FormMessage>{state.status === "error" ? state.message : null}</FormMessage>
      <SubmitButton pendingLabel={copy.common.loading}>{copy.signup.submit}</SubmitButton>
    </form>
  );
}
