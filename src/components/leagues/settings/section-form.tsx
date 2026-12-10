"use client";

import { useActionState, useState, type ReactNode } from "react";
import { copy } from "@/copy/en";
import { leagueCopy } from "@/copy/leagues";
import { saveLeagueSettings } from "@/server/actions/leagues";
import { idleState } from "@/server/actions/form-state";
import { FormMessage } from "@/components/ui/form-message";
import { SubmitButton } from "@/components/ui/submit-button";
import { Button } from "@/components/ui/button";
import { NumberInput } from "./controls";

/**
 * Wraps one settings section: a collapsible card whose form posts the
 * section's value as JSON. Disabled (view only) when locked or not an admin.
 */
export function SectionForm({
  leagueId,
  section,
  title,
  summary,
  payload,
  dirty,
  onReset,
  lockReason,
  canEdit,
  askApplyMode,
  defaultOpen,
  children,
}: {
  leagueId: string;
  section: string;
  title: string;
  summary?: string;
  payload: unknown;
  dirty: boolean;
  onReset: () => void;
  lockReason: string | null;
  canEdit: boolean;
  askApplyMode?: boolean;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [state, action] = useActionState(saveLeagueSettings, idleState);
  const [applyMode, setApplyMode] = useState<"forward" | "recalculate">("forward");
  const [effectiveWeek, setEffectiveWeek] = useState(1);
  const editable = canEdit && !lockReason;

  return (
    <details open={defaultOpen} className="group rounded-[var(--radius-card)] border border-line bg-surface">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <span className="block font-display text-lg font-bold">{title}</span>
          {summary ? <span className="block truncate text-sm text-muted">{summary}</span> : null}
        </span>
        {lockReason ? (
          <span className="rounded-full bg-surface-3 px-2.5 py-1 text-xs font-bold text-muted">🔒 {leagueCopy.settings.locked}</span>
        ) : dirty ? (
          <span className="h-2.5 w-2.5 rounded-full bg-accent" aria-label="Unsaved changes" />
        ) : null}
        <svg aria-hidden className="h-5 w-5 shrink-0 text-muted transition group-open:rotate-180" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="m5 8 5 5 5-5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </summary>
      <form action={action} className="space-y-4 border-t border-line px-5 pb-5 pt-2">
        <input type="hidden" name="leagueId" value={leagueId} />
        <input type="hidden" name="section" value={section} />
        <input type="hidden" name="payload" value={JSON.stringify(payload)} />
        {lockReason ? <p className="pt-3 text-sm text-muted">{lockReason}</p> : null}
        <fieldset disabled={!editable} className="divide-y divide-line/60 disabled:opacity-70">
          {children}
        </fieldset>
        {editable && askApplyMode && dirty ? (
          <fieldset className="space-y-2 rounded-2xl bg-surface-2 p-4">
            <legend className="sr-only">{leagueCopy.settings.applyTitle}</legend>
            <p className="font-semibold">{leagueCopy.settings.applyTitle}</p>
            <input type="hidden" name="applyMode" value={applyMode} />
            <input type="hidden" name="effectiveWeek" value={effectiveWeek} />
            <label className="flex items-center gap-3 text-sm">
              <input type="radio" checked={applyMode === "forward"} onChange={() => setApplyMode("forward")} className="accent-[var(--accent)]" />
              <span className="flex flex-wrap items-center gap-2">
                {leagueCopy.settings.applyForward}
                <NumberInput value={effectiveWeek} onChange={setEffectiveWeek} min={1} max={18} integer label={leagueCopy.settings.effectiveWeek} className="h-8 w-14" />
              </span>
            </label>
            <label className="flex items-center gap-3 text-sm">
              <input type="radio" checked={applyMode === "recalculate"} onChange={() => setApplyMode("recalculate")} className="accent-[var(--accent)]" />
              {leagueCopy.settings.applyRecalculate}
            </label>
            <p className="text-xs text-muted">{leagueCopy.settings.applyHint}</p>
          </fieldset>
        ) : null}
        {editable ? (
          <>
            <FormMessage tone={state.status === "success" ? "success" : "error"}>{state.message || null}</FormMessage>
            <div className="flex gap-2">
              <SubmitButton size="md" className="flex-1" disabled={!dirty} pendingLabel={copy.common.saving}>
                {copy.common.save}
              </SubmitButton>
              {dirty ? (
                <Button type="button" variant="ghost" onClick={onReset}>
                  {leagueCopy.settings.reset}
                </Button>
              ) : null}
            </div>
          </>
        ) : null}
      </form>
    </details>
  );
}
