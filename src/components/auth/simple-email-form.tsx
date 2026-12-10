"use client";

import { useActionState } from "react";
import { copy } from "@/copy/en";
import { requestPasswordReset, updatePassword } from "@/server/actions/auth";
import { idleState } from "@/server/actions/form-state";
import { Field, FieldError, Hint, Input, Label } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { SubmitButton } from "@/components/ui/submit-button";

export function ForgotPasswordForm() {
  const [state, action] = useActionState(requestPasswordReset, idleState);
  if (state.status === "success") return <FormMessage tone="success">{state.message ?? null}</FormMessage>;
  return (
    <form action={action} className="space-y-4">
      <Field>
        <Label htmlFor="email">{copy.login.email}</Label>
        <Input id="email" name="email" type="email" autoComplete="email" required />
      </Field>
      <SubmitButton>{copy.forgot.submit}</SubmitButton>
    </form>
  );
}

export function UpdatePasswordForm() {
  const [state, action] = useActionState(updatePassword, idleState);
  return (
    <form action={action} className="space-y-4">
      <Field>
        <Label htmlFor="password">{copy.signup.password}</Label>
        <Input id="password" name="password" type="password" autoComplete="new-password" required minLength={8} aria-describedby="pw-hint pw-error" />
        <Hint id="pw-hint">{copy.signup.passwordHint}</Hint>
        <FieldError id="pw-error">{state.fieldErrors?.password}</FieldError>
      </Field>
      <FormMessage>{state.status === "error" ? state.message || null : null}</FormMessage>
      <SubmitButton>{copy.resetPassword.submit}</SubmitButton>
    </form>
  );
}
