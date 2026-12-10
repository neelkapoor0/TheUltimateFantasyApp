"use client";

import { useActionState, type ReactNode } from "react";
import { copy } from "@/copy/en";
import { completeOnboarding } from "@/server/actions/profile";
import { idleState } from "@/server/actions/form-state";
import { Field, FieldError, Hint, Input, Label } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { SubmitButton } from "@/components/ui/submit-button";
import { AvatarPicker } from "./avatar-picker";
import { TimeZoneInput } from "./time-zone-input";

export function OnboardingForm({ askBirth, birthFields }: { askBirth: boolean; birthFields: ReactNode }) {
  const [state, action] = useActionState(completeOnboarding, idleState);
  return (
    <form action={action} className="space-y-6">
      <TimeZoneInput />
      <AvatarPicker defaultEmoji={state.values?.avatarEmoji || "🏈"} defaultColor={state.values?.avatarColor || "#3b82f6"} />
      <Field>
        <Label htmlFor="displayName">{copy.onboarding.displayName}</Label>
        <Input
          id="displayName"
          name="displayName"
          required
          minLength={2}
          maxLength={24}
          autoComplete="nickname"
          defaultValue={state.values?.displayName}
          aria-invalid={Boolean(state.fieldErrors?.displayName)}
          aria-describedby="name-hint name-error"
        />
        <Hint id="name-hint">{copy.onboarding.displayNameHint}</Hint>
        <FieldError id="name-error">{state.fieldErrors?.displayName}</FieldError>
      </Field>
      {/* Hidden when sign-up already asked; still submitted so the database can check it. */}
      <fieldset className={askBirth ? "space-y-3" : "hidden"}>
        <legend className="text-sm font-semibold">{copy.ageGate.question}</legend>
        {birthFields}
        <Hint>{copy.ageGate.why}</Hint>
        <FieldError>{state.fieldErrors?.birth}</FieldError>
      </fieldset>
      <FormMessage>{state.status === "error" ? state.message || null : null}</FormMessage>
      <SubmitButton pendingLabel={copy.common.saving}>{copy.onboarding.submit}</SubmitButton>
    </form>
  );
}
