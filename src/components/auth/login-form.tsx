"use client";

import Link from "next/link";
import { useActionState } from "react";
import { copy } from "@/copy/en";
import { signInWithEmail } from "@/server/actions/auth";
import { idleState } from "@/server/actions/form-state";
import { Field, Input, Label } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { SubmitButton } from "@/components/ui/submit-button";

export function LoginForm({ next }: { next: string }) {
  const [state, action] = useActionState(signInWithEmail, idleState);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="next" value={next} />
      <Field>
        <Label htmlFor="email">{copy.login.email}</Label>
        <Input id="email" name="email" type="email" autoComplete="email" inputMode="email" required defaultValue={state.values?.email} />
      </Field>
      <Field>
        <div className="flex items-center justify-between">
          <Label htmlFor="password">{copy.login.password}</Label>
          <Link href="/forgot-password" className="text-sm font-medium text-accent">
            {copy.login.forgot}
          </Link>
        </div>
        <Input id="password" name="password" type="password" autoComplete="current-password" required />
      </Field>
      <FormMessage>{state.status === "error" ? state.message : null}</FormMessage>
      <SubmitButton pendingLabel={copy.common.loading}>{copy.login.submit}</SubmitButton>
    </form>
  );
}
