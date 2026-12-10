"use client";

import { useActionState } from "react";
import { leagueCopy } from "@/copy/leagues";
import { copy } from "@/copy/en";
import { updateTeam } from "@/server/actions/leagues";
import { idleState } from "@/server/actions/form-state";
import { AvatarPicker } from "@/components/profile/avatar-picker";
import { Field, FieldError, Input, Label } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { SubmitButton } from "@/components/ui/submit-button";

export function TeamForm({ leagueId, team }: { leagueId: string; team: { id: string; name: string; logo_emoji: string; logo_color: string } }) {
  const [state, action] = useActionState(updateTeam, idleState);
  return (
    <form action={action} className="space-y-6">
      <input type="hidden" name="leagueId" value={leagueId} />
      <input type="hidden" name="teamId" value={team.id} />
      <AvatarPicker
        defaultEmoji={state.values?.logoEmoji || team.logo_emoji}
        defaultColor={state.values?.logoColor || team.logo_color}
        emojiName="logoEmoji"
        colorName="logoColor"
        emojiLabel={leagueCopy.team.logo}
      />
      <Field>
        <Label htmlFor="name">{leagueCopy.team.name}</Label>
        <Input id="name" name="name" required minLength={2} maxLength={30} defaultValue={state.values?.name ?? team.name} aria-invalid={!!state.fieldErrors?.name} aria-describedby="team-name-error" />
        <FieldError id="team-name-error">{state.fieldErrors?.name}</FieldError>
      </Field>
      <FormMessage tone={state.status === "success" ? "success" : "error"}>{state.message || null}</FormMessage>
      <SubmitButton pendingLabel={copy.common.saving}>{copy.common.save}</SubmitButton>
    </form>
  );
}
