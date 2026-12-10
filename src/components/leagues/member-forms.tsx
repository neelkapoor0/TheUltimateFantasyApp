"use client";

import { useActionState } from "react";
import { leagueCopy } from "@/copy/leagues";
import { fill } from "@/copy/en";
import { assignTeam, createInvite } from "@/server/actions/leagues";
import { idleState } from "@/server/actions/form-state";
import { Field, Label, Select } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { SubmitButton } from "@/components/ui/submit-button";

type TeamOption = { id: string; slot: number; name: string; open: boolean };

export function AssignTeamForm({ leagueId, userId, teams, currentTeamId }: { leagueId: string; userId: string; teams: TeamOption[]; currentTeamId: string | null }) {
  const [state, action] = useActionState(assignTeam, idleState);
  const choices = teams.filter((t) => t.id !== currentTeamId);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="leagueId" value={leagueId} />
      <input type="hidden" name="userId" value={userId} />
      <Field>
        <Label htmlFor={`team-${userId}`}>{leagueCopy.members.assign}</Label>
        <Select id={`team-${userId}`} name="teamId" defaultValue="">
          <option value="" disabled>
            {leagueCopy.members.assignNone}
          </option>
          {choices.map((t) => (
            <option key={t.id} value={t.id}>
              {t.slot}. {t.open ? leagueCopy.home.openTeam : t.name}
            </option>
          ))}
        </Select>
      </Field>
      <fieldset className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
        <label className="inline-flex items-center gap-2">
          <input type="radio" name="mode" value="replace" defaultChecked className="accent-[var(--accent)]" />
          {leagueCopy.members.assignReplace}
        </label>
        <label className="inline-flex items-center gap-2">
          <input type="radio" name="mode" value="add" className="accent-[var(--accent)]" />
          {leagueCopy.members.assignAdd}
        </label>
      </fieldset>
      <FormMessage>{state.status === "error" ? state.message || null : null}</FormMessage>
      <SubmitButton size="sm" variant="secondary">
        {leagueCopy.members.assign}
      </SubmitButton>
    </form>
  );
}

const USE_OPTIONS = [0, 1, 5, 10, 25];
const EXPIRY_OPTIONS = [0, 24, 72, 168, 720];

export function NewInviteForm({ leagueId, teams }: { leagueId: string; teams: TeamOption[] }) {
  const [state, action] = useActionState(createInvite, idleState);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="leagueId" value={leagueId} />
      <Field>
        <Label htmlFor="invite-team">{leagueCopy.members.inviteForTeam}</Label>
        <Select id="invite-team" name="teamId" defaultValue="">
          <option value="">{leagueCopy.members.anyTeam}</option>
          {teams.map((t) => (
            <option key={t.id} value={t.id}>
              {t.slot}. {t.open ? leagueCopy.home.openTeam : t.name}
            </option>
          ))}
        </Select>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field>
          <Label htmlFor="invite-uses">{leagueCopy.members.maxUses}</Label>
          <Select id="invite-uses" name="maxUses" defaultValue="0">
            {USE_OPTIONS.map((n) => (
              <option key={n} value={n}>
                {n === 0 ? leagueCopy.members.unlimited : n}
              </option>
            ))}
          </Select>
        </Field>
        <Field>
          <Label htmlFor="invite-expiry">{leagueCopy.members.expires}</Label>
          <Select id="invite-expiry" name="expiresHours" defaultValue="0">
            {EXPIRY_OPTIONS.map((h) => (
              <option key={h} value={h}>
                {h === 0
                  ? leagueCopy.members.never
                  : h < 72
                    ? fill(leagueCopy.members.hours, { count: String(h) })
                    : fill(leagueCopy.members.days, { count: String(h / 24) })}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <FormMessage tone={state.status === "success" ? "success" : "error"}>{state.message || null}</FormMessage>
      <SubmitButton size="md" variant="secondary">
        {leagueCopy.members.newInvite}
      </SubmitButton>
    </form>
  );
}
