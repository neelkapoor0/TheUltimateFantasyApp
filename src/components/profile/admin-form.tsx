"use client";

import { useActionState } from "react";
import { copy } from "@/copy/en";
import { updateInstanceSettings } from "@/server/actions/admin";
import { idleState } from "@/server/actions/form-state";
import { Field, FieldError, Hint, Input, Label, Toggle } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { SubmitButton } from "@/components/ui/submit-button";

export interface AdminFormValues {
  appName: string;
  accentColor: string;
  logoUrl: string;
  currencyName: string;
  coinPicksEnabled: boolean;
  aiEnabled: boolean;
  photoUploadsEnabled: boolean;
  defaults: { appName: string; accentColor: string; currencyName: string };
}

export function AdminForm({ initial }: { initial: AdminFormValues }) {
  const [state, action] = useActionState(updateInstanceSettings, idleState);
  return (
    <form action={action} className="space-y-8">
      <fieldset className="space-y-4">
        <legend className="font-display text-lg font-bold">{copy.admin.branding}</legend>
        <Hint>{copy.admin.useDefault}</Hint>
        <Field>
          <Label htmlFor="appName">{copy.admin.appName}</Label>
          <Input id="appName" name="appName" maxLength={40} defaultValue={initial.appName} placeholder={initial.defaults.appName} />
          <FieldError>{state.fieldErrors?.appName}</FieldError>
        </Field>
        <Field>
          <Label htmlFor="accentColor">{copy.admin.accent}</Label>
          <div className="flex gap-3">
            <Input id="accentColor" name="accentColor" maxLength={7} defaultValue={initial.accentColor} placeholder={initial.defaults.accentColor} className="font-mono" />
          </div>
          <FieldError>{state.fieldErrors?.accentColor}</FieldError>
        </Field>
        <Field>
          <Label htmlFor="logoUrl">{copy.admin.logoUrl}</Label>
          <Input id="logoUrl" name="logoUrl" type="url" defaultValue={initial.logoUrl} placeholder="https://" />
          <Hint>{copy.admin.logoUrlHint}</Hint>
          <FieldError>{state.fieldErrors?.logoUrl}</FieldError>
        </Field>
        <Field>
          <Label htmlFor="currencyName">{copy.admin.currencyName}</Label>
          <Input id="currencyName" name="currencyName" maxLength={20} defaultValue={initial.currencyName} placeholder={initial.defaults.currencyName} />
          <Hint>{copy.admin.currencyHint}</Hint>
          <FieldError>{state.fieldErrors?.currencyName}</FieldError>
        </Field>
      </fieldset>
      <fieldset className="divide-y divide-line">
        <legend className="mb-2 font-display text-lg font-bold">{copy.admin.safety}</legend>
        <Toggle name="coinPicksEnabled" label={copy.admin.coinPicks} hint={copy.admin.coinPicksHint} defaultChecked={initial.coinPicksEnabled} />
        <Toggle name="aiEnabled" label={copy.admin.ai} hint={copy.admin.aiHint} defaultChecked={initial.aiEnabled} />
        <Toggle name="photoUploadsEnabled" label={copy.admin.photoUploads} hint={copy.admin.photoUploadsHint} defaultChecked={initial.photoUploadsEnabled} />
      </fieldset>
      <FormMessage tone={state.status === "success" ? "success" : "error"}>{state.message || null}</FormMessage>
      <SubmitButton pendingLabel={copy.common.saving}>{copy.common.save}</SubmitButton>
    </form>
  );
}
