"use client";

import { useActionState } from "react";
import { copy } from "@/copy/en";
import { updateProfile } from "@/server/actions/profile";
import { idleState } from "@/server/actions/form-state";
import { Field, FieldError, Hint, Input, Label, Select } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { SubmitButton } from "@/components/ui/submit-button";
import { AvatarPicker } from "./avatar-picker";

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const hourLabel = (h: number) => new Date(Date.UTC(2000, 0, 1, h)).toLocaleTimeString("en-US", { hour: "numeric", timeZone: "UTC" });

export interface ProfileFormValues {
  displayName: string;
  avatarEmoji: string;
  avatarColor: string;
  quietStart: number | null;
  quietEnd: number | null;
  timeZone: string;
  isTeen: boolean;
}

export function ProfileForm({ initial, timeZones }: { initial: ProfileFormValues; timeZones: string[] }) {
  const [state, action] = useActionState(updateProfile, idleState);
  return (
    <form action={action} className="space-y-6">
      <AvatarPicker defaultEmoji={initial.avatarEmoji} defaultColor={initial.avatarColor} />
      <Field>
        <Label htmlFor="displayName">{copy.onboarding.displayName}</Label>
        <Input id="displayName" name="displayName" required minLength={2} maxLength={24} defaultValue={initial.displayName} aria-describedby="dn-error" />
        <FieldError id="dn-error">{state.fieldErrors?.displayName}</FieldError>
      </Field>
      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold">{copy.profile.quietHours}</legend>
        <Hint>{copy.profile.quietHoursHint}</Hint>
        {initial.isTeen ? <Hint>{copy.profile.teenNote}</Hint> : null}
        <div className="grid grid-cols-2 gap-3">
          <Field>
            <Label htmlFor="quietStart">{copy.profile.quietFrom}</Label>
            <Select id="quietStart" name="quietStart" defaultValue={initial.quietStart === null ? "off" : String(initial.quietStart)}>
              <option value="off">{copy.profile.quietOff}</option>
              {HOURS.map((h) => (
                <option key={h} value={h}>
                  {hourLabel(h)}
                </option>
              ))}
            </Select>
          </Field>
          <Field>
            <Label htmlFor="quietEnd">{copy.profile.quietTo}</Label>
            <Select id="quietEnd" name="quietEnd" defaultValue={initial.quietEnd === null ? "off" : String(initial.quietEnd)}>
              <option value="off">{copy.profile.quietOff}</option>
              {HOURS.map((h) => (
                <option key={h} value={h}>
                  {hourLabel(h)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </fieldset>
      <Field>
        <Label htmlFor="timeZone">{copy.profile.timeZone}</Label>
        <Select id="timeZone" name="timeZone" defaultValue={initial.timeZone}>
          {timeZones.map((tz) => (
            <option key={tz} value={tz}>
              {tz.replace(/_/g, " ")}
            </option>
          ))}
        </Select>
      </Field>
      <FormMessage tone={state.status === "success" ? "success" : "error"}>{state.message || null}</FormMessage>
      <SubmitButton pendingLabel={copy.common.saving}>{copy.common.save}</SubmitButton>
    </form>
  );
}
