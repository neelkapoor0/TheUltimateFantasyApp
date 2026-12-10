"use client";

import { useActionState } from "react";
import { leagueCopy } from "@/copy/leagues";
import { FORMAT_LABELS } from "@/domain/settings/defaults";
import { MAX_TEAMS, MIN_TEAMS } from "@/domain/settings/schema";
import { createLeague } from "@/server/actions/leagues";
import { idleState } from "@/server/actions/form-state";
import { Field, FieldError, Hint, Input, Label, Select } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { SubmitButton } from "@/components/ui/submit-button";
import { TimeZoneInput } from "@/components/profile/time-zone-input";

const COUNTS = Array.from({ length: MAX_TEAMS - MIN_TEAMS + 1 }, (_, i) => MIN_TEAMS + i);
const FORMATS = ["ppr", "half_ppr", "standard", "superflex"] as const;

export function CreateLeagueForm({ defaultTimeZone }: { defaultTimeZone: string }) {
  const [state, action] = useActionState(createLeague, idleState);
  const v = state.values ?? {};
  return (
    <form action={action} className="space-y-5">
      <TimeZoneInput defaultValue={v.timeZone || defaultTimeZone} />
      <Field>
        <Label htmlFor="name">{leagueCopy.create.name}</Label>
        <Input id="name" name="name" required minLength={3} maxLength={40} placeholder={leagueCopy.create.namePlaceholder} defaultValue={v.name} aria-invalid={!!state.fieldErrors?.name} aria-describedby="name-error" />
        <FieldError id="name-error">{state.fieldErrors?.name}</FieldError>
      </Field>
      <Field>
        <Label htmlFor="teamCount">{leagueCopy.create.teamCount}</Label>
        <Select id="teamCount" name="teamCount" defaultValue={v.teamCount || "10"} aria-describedby="tc-hint">
          {COUNTS.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </Select>
        <Hint id="tc-hint">{leagueCopy.create.teamCountHint}</Hint>
        <FieldError>{state.fieldErrors?.teamCount}</FieldError>
      </Field>
      <Field>
        <Label htmlFor="preset">{leagueCopy.create.scoring}</Label>
        <Select id="preset" name="preset" defaultValue={v.preset || "ppr"}>
          {FORMATS.map((p) => (
            <option key={p} value={p}>
              {FORMAT_LABELS[p]}
            </option>
          ))}
        </Select>
      </Field>
      <Field>
        <Label htmlFor="teamName">{leagueCopy.create.teamName}</Label>
        <Input id="teamName" name="teamName" required minLength={2} maxLength={30} placeholder={leagueCopy.create.teamNamePlaceholder} defaultValue={v.teamName} aria-invalid={!!state.fieldErrors?.teamName} aria-describedby="team-error" />
        <FieldError id="team-error">{state.fieldErrors?.teamName}</FieldError>
      </Field>
      <FormMessage>{state.status === "error" ? state.message || null : null}</FormMessage>
      <SubmitButton pendingLabel={leagueCopy.create.submitting}>{leagueCopy.create.submit}</SubmitButton>
    </form>
  );
}
