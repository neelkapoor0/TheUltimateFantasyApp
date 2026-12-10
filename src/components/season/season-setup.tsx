"use client";

import { useActionState } from "react";
import { fill } from "@/copy/en";
import { seasonCopy } from "@/copy/season";
import { generateSchedule, startSeason } from "@/server/actions/season";
import { idleState } from "@/server/actions/form-state";
import { FormMessage } from "@/components/ui/form-message";
import { Label, Select } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";

/** Commissioner card: make the schedule, then start the season. */
export function SeasonSetup({
  leagueId,
  seasonId,
  regularSeasonWeeks,
  firstStartWeek,
  lastStartWeek,
  schedule,
}: {
  leagueId: string;
  seasonId: string;
  regularSeasonWeeks: number;
  firstStartWeek: number;
  lastStartWeek: number;
  schedule: { count: number; first: number; last: number } | null;
}) {
  const [made, makeAction] = useActionState(generateSchedule, idleState);
  const [started, startAction] = useActionState(startSeason, idleState);
  const startWeeks = Array.from({ length: Math.max(0, lastStartWeek - firstStartWeek + 1) }, (_, i) => firstStartWeek + i);
  const fits = startWeeks.length > 0;

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        {schedule
          ? fill(seasonCopy.schedule.made, { count: String(schedule.count), first: String(schedule.first), last: String(schedule.last) })
          : seasonCopy.schedule.none}
      </p>

      {!fits ? <FormMessage tone="info">{seasonCopy.schedule.noRoom}</FormMessage> : null}
      {fits ? (
        <form
          action={makeAction}
          onSubmit={(e) => {
            if (schedule && !window.confirm(seasonCopy.schedule.regenerateConfirm)) e.preventDefault();
          }}
          className="flex flex-wrap items-end gap-3"
        >
          <input type="hidden" name="leagueId" value={leagueId} />
          <div className="space-y-1">
            <Label htmlFor="startWeek">{seasonCopy.schedule.startWeek}</Label>
            <Select
              id="startWeek"
              name="startWeek"
              defaultValue={String(schedule && schedule.first >= firstStartWeek && schedule.first <= lastStartWeek ? schedule.first : firstStartWeek)}
              className="w-28"
            >
              {startWeeks.map((w) => (
                <option key={w} value={w}>
                  {fill(seasonCopy.week, { week: String(w) })}
                </option>
              ))}
            </Select>
          </div>
          <SubmitButton variant={schedule ? "secondary" : "primary"} size="md">
            {schedule ? seasonCopy.schedule.regenerate : seasonCopy.schedule.generate}
          </SubmitButton>
          <span className="text-xs text-faint">{regularSeasonWeeks} weeks</span>
        </form>
      ) : null}
      {made.status !== "idle" ? <FormMessage tone={made.status === "success" ? "success" : "error"}>{made.message ?? null}</FormMessage> : null}

      {schedule ? (
        <form
          action={startAction}
          onSubmit={(e) => {
            if (!window.confirm(seasonCopy.schedule.startConfirm)) e.preventDefault();
          }}
        >
          <input type="hidden" name="leagueId" value={leagueId} />
          <input type="hidden" name="seasonId" value={seasonId} />
          <SubmitButton size="md" className="w-full">
            {seasonCopy.schedule.start}
          </SubmitButton>
        </form>
      ) : null}
      {started.status !== "idle" ? <FormMessage tone={started.status === "success" ? "success" : "error"}>{started.message ?? null}</FormMessage> : null}
    </div>
  );
}
