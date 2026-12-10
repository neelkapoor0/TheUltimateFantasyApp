"use client";

import { useState } from "react";
import { fill } from "@/copy/en";
import { leagueCopy } from "@/copy/leagues";
import { STAT_CATEGORY_LABELS, STAT_DEFINITIONS, statLabel, type StatCategory, type StatKey } from "@/domain/scoring/stats";
import { detectPreset, PRESET_LABELS, presetPoints, type ScoringPreset } from "@/domain/settings/defaults";
import {
  MAX_TEAMS,
  MIN_TEAMS,
  NFL_WEEKS,
  playoffByes,
  playoffRounds,
  playoffWeeks,
  rosterSize,
  POSITIONS,
  SLOT_LABELS,
  SLOT_TYPES,
  starterSlots,
  TIEBREAKER_LABELS,
  TIEBREAKERS,
  type LeagueSettings,
  type Tier,
  type Tiebreaker,
} from "@/domain/settings/schema";
import { SECTION_LABELS } from "@/domain/settings/rules";
import { cn } from "@/lib/cn";
import { Divider, NumberInput, NumberRow, Segmented, SelectRow, Stepper, Switch } from "./controls";
import { SectionForm } from "./section-form";

const s = leagueCopy.settings;

export interface EditorContext {
  leagueId: string;
  canEdit: boolean;
  locks: Record<string, string | null>;
  askApplyMode: boolean;
  currencyName: string;
  coinPicksAllowed: boolean;
  aiAllowed: boolean;
  hasMinor: boolean;
}

/** Local editable copy of a section that resets when the saved value changes. */
function useSection<T>(saved: T) {
  const savedJson = JSON.stringify(saved);
  const [value, setValue] = useState<T>(saved);
  const [base, setBase] = useState(savedJson);
  if (base !== savedJson) {
    setBase(savedJson);
    setValue(saved);
  }
  const dirty = JSON.stringify(value) !== savedJson;
  return { value, setValue, dirty, reset: () => setValue(JSON.parse(savedJson) as T) };
}

function hourLabel(h: number) {
  const suffix = h < 12 ? "AM" : "PM";
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:00 ${suffix}`;
}
const HOURS = Array.from({ length: 24 }, (_, h) => ({ value: h, label: hourLabel(h) }));
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// ---------------------------------------------------------------------------
// General

export function GeneralEditor({
  ctx,
  saved,
  timeZones,
}: {
  ctx: EditorContext;
  saved: { name: string; timeZone: string; teamCount: number };
  timeZones: string[];
}) {
  const { value, setValue, dirty, reset } = useSection(saved);
  const set = (patch: Partial<typeof value>) => setValue({ ...value, ...patch });
  const countLocked = ctx.locks.general;
  return (
    <SectionForm
      leagueId={ctx.leagueId}
      section="general"
      title={s.general.title}
      summary={`${saved.teamCount} teams · ${saved.timeZone.replace(/_/g, " ")}`}
      payload={value}
      dirty={dirty}
      onReset={reset}
      lockReason={null}
      canEdit={ctx.canEdit}
      defaultOpen={false}
    >
      <div className="space-y-2 py-3">
        <label htmlFor="league-name" className="block font-semibold">
          {s.general.name}
        </label>
        <input
          id="league-name"
          value={value.name}
          maxLength={40}
          onChange={(e) => set({ name: e.target.value })}
          className="h-11 w-full rounded-xl border border-line bg-surface-2 px-3 text-[16px] outline-none focus:border-accent"
        />
      </div>
      <SelectRow
        label={s.general.timeZone}
        value={value.timeZone}
        options={timeZones.map((tz) => ({ value: tz, label: tz.replace(/_/g, " ") }))}
        onChange={(timeZone) => set({ timeZone })}
      />
      <SelectRow
        label={s.general.teamCount}
        hint={countLocked ?? s.general.teamCountHint}
        value={value.teamCount}
        disabled={!!countLocked}
        options={Array.from({ length: MAX_TEAMS - MIN_TEAMS + 1 }, (_, i) => ({ value: MIN_TEAMS + i, label: String(MIN_TEAMS + i) }))}
        onChange={(teamCount) => set({ teamCount })}
      />
    </SectionForm>
  );
}

// ---------------------------------------------------------------------------
// Scoring

const CATEGORIES = Object.keys(STAT_CATEGORY_LABELS) as StatCategory[];

export function ScoringEditor({ ctx, saved }: { ctx: EditorContext; saved: LeagueSettings["scoring"] }) {
  const { value, setValue, dirty, reset } = useSection(saved);
  const [showAll, setShowAll] = useState(false);

  const update = (patch: Partial<typeof value>) => {
    const next = { ...value, ...patch };
    next.preset = detectPreset(next);
    setValue(next);
  };
  const setPoint = (key: StatKey, points: number) => update({ points: { ...value.points, [key]: points } });

  return (
    <SectionForm
      leagueId={ctx.leagueId}
      section="scoring"
      title={SECTION_LABELS.scoring}
      summary={PRESET_LABELS[saved.preset]}
      payload={value}
      dirty={dirty}
      onReset={reset}
      lockReason={ctx.locks.scoring}
      canEdit={ctx.canEdit}
      askApplyMode={ctx.askApplyMode}
    >
      <div className="space-y-3 py-3">
        <p className="font-semibold">{s.scoring.preset}</p>
        <Segmented
          label={s.scoring.preset}
          value={value.preset}
          options={[
            { value: "ppr", label: "PPR" },
            { value: "half_ppr", label: "Half" },
            { value: "standard", label: "Standard" },
            { value: "custom", label: s.scoring.custom, disabled: true },
          ]}
          onChange={(preset) => {
            if (preset === "custom") return;
            update({ points: presetPoints(preset as ScoringPreset) });
          }}
        />
        <p className="text-sm text-muted">{s.scoring.presetHint}</p>
      </div>

      {CATEGORIES.map((category) => {
        const stats = STAT_DEFINITIONS.filter((d) => d.category === category).filter(
          (d) => showAll || value.points[d.key as StatKey] !== 0 || saved.points[d.key as StatKey] !== 0,
        );
        if (stats.length === 0) return null;
        return (
          <div key={category} className="py-3">
            <p className="pb-1 text-xs font-bold uppercase tracking-wider text-faint">{STAT_CATEGORY_LABELS[category]}</p>
            {stats.map((d) => (
              <div key={d.key} className="flex items-center justify-between gap-3 py-1.5">
                <span className="min-w-0">
                  <span className="block text-[15px]">{d.label}</span>
                  {"hint" in d && d.hint ? <span className="block text-xs text-muted">{d.hint}</span> : null}
                </span>
                <NumberInput
                  value={value.points[d.key as StatKey]}
                  onChange={(n) => setPoint(d.key as StatKey, n)}
                  min={-100}
                  max={100}
                  step={0.01}
                  label={d.label}
                />
              </div>
            ))}
          </div>
        );
      })}
      <div className="py-2">
        <button type="button" className="text-sm font-semibold text-accent" onClick={() => setShowAll(!showAll)}>
          {showAll ? s.scoring.showScoring : s.scoring.showAll}
        </button>
      </div>

      <TierEditor title={s.scoring.dstPoints} tiers={value.dstPointsAllowed} onChange={(dstPointsAllowed) => update({ dstPointsAllowed })} />
      <TierEditor title={s.scoring.dstYards} tiers={value.dstYardsAllowed} onChange={(dstYardsAllowed) => update({ dstYardsAllowed })} />

      <div className="space-y-3 py-3">
        <div>
          <p className="font-semibold">{s.scoring.bonuses}</p>
          <p className="text-sm text-muted">{s.scoring.bonusesHint}</p>
        </div>
        {value.bonuses.map((bonus, i) => (
          <div key={bonus.id} className="grid grid-cols-[1fr_auto_auto_auto] items-end gap-2">
            <label className="min-w-0 space-y-1 text-xs text-muted">
              {s.scoring.bonusStat}
              <select
                value={bonus.stat}
                onChange={(e) => {
                  const bonuses = value.bonuses.slice();
                  bonuses[i] = { ...bonus, stat: e.target.value as StatKey };
                  update({ bonuses });
                }}
                className="h-10 w-full rounded-xl border border-line bg-surface-2 px-2 text-sm text-text"
              >
                {STAT_DEFINITIONS.map((d) => (
                  <option key={d.key} value={d.key}>
                    {d.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs text-muted">
              {s.scoring.bonusMin}
              <NumberInput
                value={bonus.min}
                min={1}
                max={10000}
                onChange={(min) => {
                  const bonuses = value.bonuses.slice();
                  bonuses[i] = { ...bonus, min };
                  update({ bonuses });
                }}
                className="block w-20"
              />
            </label>
            <label className="space-y-1 text-xs text-muted">
              {s.scoring.bonusPoints}
              <NumberInput
                value={bonus.points}
                min={-100}
                max={100}
                onChange={(points) => {
                  const bonuses = value.bonuses.slice();
                  bonuses[i] = { ...bonus, points };
                  update({ bonuses });
                }}
                className="block w-16"
              />
            </label>
            <button
              type="button"
              aria-label={`${s.scoring.remove} ${statLabel(bonus.stat)}`}
              onClick={() => update({ bonuses: value.bonuses.filter((_, j) => j !== i) })}
              className="h-10 w-10 rounded-xl text-muted hover:bg-surface-3 hover:text-danger"
            >
              ✕
            </button>
          </div>
        ))}
        {value.bonuses.length < 30 ? (
          <button
            type="button"
            className="text-sm font-semibold text-accent"
            onClick={() =>
              update({
                bonuses: [...value.bonuses, { id: `b${Date.now().toString(36)}`, stat: "pass_yd", min: 300, points: 2 }],
              })
            }
          >
            + {s.scoring.addBonus}
          </button>
        ) : null}
      </div>
    </SectionForm>
  );
}

function TierEditor({ title, tiers, onChange }: { title: string; tiers: Tier[]; onChange: (tiers: Tier[]) => void }) {
  const setTier = (i: number, patch: Partial<Tier>) => {
    const next = tiers.slice();
    next[i] = { ...next[i], ...patch };
    onChange(next);
  };
  return (
    <div className="space-y-1 py-3">
      <p className="pb-1 font-semibold">{title}</p>
      {tiers.map((tier, i) => {
        const prevMax = i === 0 ? null : tiers[i - 1].max;
        const last = tier.max === null;
        return (
          <div key={i} className="flex items-center justify-between gap-2 py-1">
            <span className="flex items-center gap-2 text-[15px]">
              {last ? (
                fill(s.scoring.tierAbove, { value: String(prevMax ?? 0) })
              ) : (
                <>
                  {s.scoring.tierUpTo}
                  <NumberInput value={tier.max ?? 0} min={0} max={2000} integer onChange={(max) => setTier(i, { max })} className="w-20" label={`${title} ${s.scoring.tierUpTo}`} />
                </>
              )}
            </span>
            <span className="flex items-center gap-1">
              <NumberInput value={tier.points} min={-100} max={100} onChange={(points) => setTier(i, { points })} className="w-16" label={`${title} points`} />
              {!last && tiers.length > 2 ? (
                <button type="button" aria-label={s.scoring.remove} onClick={() => onChange(tiers.filter((_, j) => j !== i))} className="h-9 w-9 rounded-xl text-muted hover:text-danger">
                  ✕
                </button>
              ) : (
                <span className="w-9" />
              )}
            </span>
          </div>
        );
      })}
      {tiers.length < 15 ? (
        <button
          type="button"
          className="text-sm font-semibold text-accent"
          onClick={() => {
            const closed = tiers.filter((t) => t.max !== null);
            const lastMax = closed.length ? (closed[closed.length - 1].max ?? 0) : 0;
            onChange([...closed, { max: lastMax + 10, points: 0 }, tiers[tiers.length - 1]]);
          }}
        >
          + {s.scoring.addTier}
        </button>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Roster

const SLOT_MAX: Record<(typeof SLOT_TYPES)[number], number> = {
  QB: 4, RB: 6, WR: 6, TE: 4, FLEX: 4, SUPERFLEX: 2, RB_WR: 3, WR_TE: 3, K: 2, DST: 2, BENCH: 15, IR: 5,
};

export function RosterEditor({ ctx, saved }: { ctx: EditorContext; saved: LeagueSettings["roster"] }) {
  const { value, setValue, dirty, reset } = useSection(saved);
  const slots = value.slots;
  return (
    <SectionForm
      leagueId={ctx.leagueId}
      section="roster"
      title={SECTION_LABELS.roster}
      summary={fill(s.roster.hint, { starters: String(starterSlots(saved.slots)), total: String(rosterSize(saved.slots)) })}
      payload={value}
      dirty={dirty}
      onReset={reset}
      lockReason={ctx.locks.roster}
      canEdit={ctx.canEdit}
    >
      <p className="py-3 text-sm text-muted">
        {fill(s.roster.hint, { starters: String(starterSlots(slots)), total: String(rosterSize(slots)) })}
      </p>
      {SLOT_TYPES.map((slot) => (
        <Stepper
          key={slot}
          label={SLOT_LABELS[slot]}
          value={slots[slot]}
          min={0}
          max={SLOT_MAX[slot]}
          onChange={(n) => setValue({ ...value, slots: { ...slots, [slot]: n } })}
        />
      ))}
      <div className="mt-4 border-t border-line pt-4">
        <p className="chyron text-accent">{s.roster.limitsTitle}</p>
        <p className="pb-2 pt-1 text-sm text-muted">{s.roster.limitsHint}</p>
        {POSITIONS.map((pos) => {
          const limit = value.positionLimits[pos];
          const floor = Math.max(1, slots[pos]);
          return (
            <Stepper
              key={pos}
              label={`${SLOT_LABELS[pos]} max`}
              // 0 on the stepper means "no limit".
              value={limit ?? 0}
              display={limit === null ? s.roster.noLimit : undefined}
              min={0}
              max={25}
              onChange={(n) => {
                // Below the starting spots means "no limit"; up from "no limit" starts at the floor.
                const next = n === 0 || (limit !== null && n < floor) ? null : limit === null ? floor : n;
                setValue({ ...value, positionLimits: { ...value.positionLimits, [pos]: next } });
              }}
            />
          );
        })}
      </div>
    </SectionForm>
  );
}

// ---------------------------------------------------------------------------
// Lineups

export function LineupEditor({ ctx, saved }: { ctx: EditorContext; saved: LeagueSettings["lineup"] }) {
  const { value, setValue, dirty, reset } = useSection(saved);
  return (
    <SectionForm leagueId={ctx.leagueId} section="lineup" title={SECTION_LABELS.lineup} summary={s.lineup.lockModeValue} payload={value} dirty={dirty} onReset={reset} lockReason={ctx.locks.lineup} canEdit={ctx.canEdit}>
      <div className="py-3">
        <p className="font-semibold">{s.lineup.lockMode}</p>
        <p className="text-sm text-muted">{s.lineup.lockModeValue}</p>
      </div>
      <Switch label={s.lineup.allowFutureWeeks} hint={s.lineup.allowFutureWeeksHint} checked={value.allowFutureWeeks} onChange={(allowFutureWeeks) => setValue({ ...value, allowFutureWeeks })} />
    </SectionForm>
  );
}

// ---------------------------------------------------------------------------
// Waivers

export function WaiversEditor({ ctx, saved }: { ctx: EditorContext; saved: LeagueSettings["waivers"] }) {
  const { value, setValue, dirty, reset } = useSection(saved);
  const set = (patch: Partial<typeof value>) => setValue({ ...value, ...patch });
  const typeLabel = value.type === "rolling" ? s.waivers.rolling : s.waivers.faab;
  return (
    <SectionForm
      leagueId={ctx.leagueId}
      section="waivers"
      title={SECTION_LABELS.waivers}
      summary={`${saved.type === "rolling" ? s.waivers.rolling : s.waivers.faab} · ${hourLabel(saved.runHour)}`}
      payload={value}
      dirty={dirty}
      onReset={reset}
      lockReason={ctx.locks.waivers}
      canEdit={ctx.canEdit}
    >
      <div className="space-y-3 py-3">
        <p className="font-semibold">{s.waivers.type}</p>
        <Segmented
          label={s.waivers.type}
          value={value.type}
          options={[
            { value: "rolling", label: s.waivers.rolling },
            { value: "faab", label: s.waivers.faab },
          ]}
          onChange={(type) => set({ type })}
        />
        <p className="text-sm text-muted" aria-live="polite">
          <span className="sr-only">{typeLabel}: </span>
          {value.type === "rolling" ? s.waivers.rollingHint : fill(s.waivers.faabHint, { currency: ctx.currencyName })}
        </p>
      </div>
      {value.type === "faab" ? (
        <>
          <NumberRow label={s.waivers.budget} value={value.waiverCoinBudget} min={1} max={10000} onChange={(waiverCoinBudget) => set({ waiverCoinBudget })} />
          <Switch label={s.waivers.allowZero} checked={value.allowZeroBids} onChange={(allowZeroBids) => set({ allowZeroBids })} />
        </>
      ) : null}
      <SelectRow
        label={s.waivers.period}
        value={value.waiverPeriodHours}
        options={[0, 24, 48, 72].map((h) => ({ value: h, label: h === 0 ? "None" : `${h / 24} day${h === 24 ? "" : "s"}` }))}
        onChange={(waiverPeriodHours) => set({ waiverPeriodHours })}
      />
      <div className="space-y-2 py-3">
        <p className="font-semibold">{s.waivers.runDays}</p>
        <div className="grid grid-cols-7 gap-1">
          {DAYS.map((day, i) => {
            const on = value.runDays.includes(i);
            return (
              <button
                key={day}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  const runDays = on ? value.runDays.filter((d) => d !== i) : [...value.runDays, i].sort();
                  if (runDays.length > 0) set({ runDays });
                }}
                className={cn("h-10 rounded-xl text-xs font-bold transition", on ? "bg-accent text-accent-contrast" : "bg-surface-2 text-muted")}
              >
                {day}
              </button>
            );
          })}
        </div>
      </div>
      <SelectRow label={s.waivers.runHour} value={value.runHour} options={HOURS} onChange={(runHour) => set({ runHour })} />
      <Switch label={s.waivers.lockAfterKickoff} hint={s.waivers.lockAfterKickoffHint} checked={value.lockAfterKickoff} onChange={(lockAfterKickoff) => set({ lockAfterKickoff })} />
    </SectionForm>
  );
}

// ---------------------------------------------------------------------------
// Trades

export function TradesEditor({ ctx, saved, teamCount }: { ctx: EditorContext; saved: LeagueSettings["trades"]; teamCount: number }) {
  const { value, setValue, dirty, reset } = useSection(saved);
  const set = (patch: Partial<typeof value>) => setValue({ ...value, ...patch });
  const maxVotes = Math.max(1, teamCount - 2);
  return (
    <SectionForm
      leagueId={ctx.leagueId}
      section="trades"
      title={SECTION_LABELS.trades}
      summary={`${saved.reviewHours}h review · ${s.trades[saved.vetoMode]}`}
      payload={value}
      dirty={dirty}
      onReset={reset}
      lockReason={ctx.locks.trades}
      canEdit={ctx.canEdit}
    >
      <SelectRow
        label={s.trades.reviewHours}
        hint={s.trades.reviewHint}
        value={value.reviewHours}
        options={[0, 12, 24, 36, 48, 72].map((h) => ({ value: h, label: h === 0 ? "None" : `${h} hours` }))}
        onChange={(reviewHours) => set({ reviewHours })}
      />
      <SelectRow
        label={s.trades.vetoMode}
        value={value.vetoMode}
        options={(["league_vote", "commissioner", "none"] as const).map((m) => ({ value: m, label: s.trades[m] }))}
        onChange={(vetoMode) => set({ vetoMode })}
      />
      {value.vetoMode === "league_vote" ? (
        <NumberRow label={s.trades.vetoVotes} value={Math.min(value.vetoVotesRequired, maxVotes)} min={1} max={maxVotes} onChange={(vetoVotesRequired) => set({ vetoVotesRequired })} />
      ) : null}
      <SelectRow
        label={s.trades.deadline}
        value={value.deadlineWeek ?? 0}
        options={[{ value: 0, label: s.trades.noDeadline }, ...Array.from({ length: NFL_WEEKS }, (_, i) => ({ value: i + 1, label: fill(s.trades.week, { week: String(i + 1) }) }))]}
        onChange={(w) => set({ deadlineWeek: w === 0 ? null : w })}
      />
      <Switch label={s.trades.allowPicks} checked={value.allowDraftPickTrades} onChange={(allowDraftPickTrades) => set({ allowDraftPickTrades })} />
    </SectionForm>
  );
}

// ---------------------------------------------------------------------------
// Schedule & playoffs

export function ScheduleEditor({ ctx, saved, teamCount }: { ctx: EditorContext; saved: LeagueSettings["schedule"]; teamCount: number }) {
  const { value, setValue, dirty, reset } = useSection(saved);
  const set = (patch: Partial<typeof value>) => setValue({ ...value, ...patch });
  const pWeeks = playoffWeeks(value.playoffTeams, value.weeksPerPlayoffRound);
  const start = value.regularSeasonWeeks + 1;
  const end = value.regularSeasonWeeks + pWeeks;
  const unused = TIEBREAKERS.filter((t) => !value.tiebreakers.includes(t));

  const move = (i: number, dir: -1 | 1) => {
    const list = value.tiebreakers.slice();
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    set({ tiebreakers: list });
  };

  return (
    <SectionForm
      leagueId={ctx.leagueId}
      section="schedule"
      title={SECTION_LABELS.schedule}
      summary={`${saved.regularSeasonWeeks} weeks · ${saved.playoffTeams} playoff teams`}
      payload={value}
      dirty={dirty}
      onReset={reset}
      lockReason={ctx.locks.schedule}
      canEdit={ctx.canEdit}
    >
      <SelectRow
        label={s.schedule.regularWeeks}
        value={value.regularSeasonWeeks}
        options={Array.from({ length: NFL_WEEKS - 1 }, (_, i) => ({ value: i + 1, label: String(i + 1) }))}
        onChange={(regularSeasonWeeks) => set({ regularSeasonWeeks })}
      />
      <SelectRow
        label={s.schedule.playoffTeams}
        value={value.playoffTeams}
        options={Array.from({ length: teamCount - 1 }, (_, i) => ({ value: i + 2, label: String(i + 2) }))}
        onChange={(playoffTeams) => set({ playoffTeams })}
      />
      <SelectRow
        label={s.schedule.weeksPerRound}
        value={value.weeksPerPlayoffRound}
        options={[
          { value: 1 as const, label: "1" },
          { value: 2 as const, label: "2" },
        ]}
        onChange={(weeksPerPlayoffRound) => set({ weeksPerPlayoffRound })}
      />
      <p className={cn("py-3 text-sm", end > NFL_WEEKS ? "font-semibold text-danger" : "text-muted")}>
        {fill(s.schedule.summary, {
          rounds: String(playoffRounds(value.playoffTeams)),
          byes: String(playoffByes(value.playoffTeams)),
          start: String(start),
          end: String(end),
        })}
      </p>
      <div className="space-y-2 py-3">
        <p className="font-semibold">{s.schedule.tiebreakers}</p>
        <ol className="space-y-1">
          {value.tiebreakers.map((t, i) => (
            <li key={t} className="flex items-center gap-2 rounded-xl bg-surface-2 px-3 py-2">
              <span className="w-5 text-sm font-bold text-faint">{i + 1}</span>
              <span className="flex-1 text-[15px]">{TIEBREAKER_LABELS[t]}</span>
              <button type="button" aria-label={s.schedule.moveUp} disabled={i === 0} onClick={() => move(i, -1)} className="h-8 w-8 rounded-lg text-muted disabled:opacity-30">
                ↑
              </button>
              <button type="button" aria-label={s.schedule.moveDown} disabled={i === value.tiebreakers.length - 1} onClick={() => move(i, 1)} className="h-8 w-8 rounded-lg text-muted disabled:opacity-30">
                ↓
              </button>
              <button
                type="button"
                aria-label={leagueCopy.settings.scoring.remove}
                disabled={value.tiebreakers.length === 1}
                onClick={() => set({ tiebreakers: value.tiebreakers.filter((x) => x !== t) })}
                className="h-8 w-8 rounded-lg text-muted hover:text-danger disabled:opacity-30"
              >
                ✕
              </button>
            </li>
          ))}
        </ol>
        {unused.length ? (
          <div className="flex flex-wrap gap-2">
            {unused.map((t: Tiebreaker) => (
              <button key={t} type="button" onClick={() => set({ tiebreakers: [...value.tiebreakers, t] })} className="rounded-sm bg-surface-2 px-3 py-1.5 text-sm font-semibold text-accent">
                + {TIEBREAKER_LABELS[t]}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <Switch label={s.schedule.consolation} hint={s.schedule.consolationHint} checked={value.consolationBracket} onChange={(consolationBracket) => set({ consolationBracket })} />
    </SectionForm>
  );
}

// ---------------------------------------------------------------------------
// Draft

export function DraftEditor({ ctx, saved }: { ctx: EditorContext; saved: LeagueSettings["draft"] }) {
  const { value, setValue, dirty, reset } = useSection(saved);
  const set = (patch: Partial<typeof value>) => setValue({ ...value, ...patch });
  return (
    <SectionForm
      leagueId={ctx.leagueId}
      section="draft"
      title={SECTION_LABELS.draft}
      summary={`${s.draft[saved.type]} · ${s.draft[saved.mode]} · ${saved.pickSeconds}s`}
      payload={value}
      dirty={dirty}
      onReset={reset}
      lockReason={ctx.locks.draft}
      canEdit={ctx.canEdit}
    >
      <SelectRow label={s.draft.type} value={value.type} options={(["snake", "linear"] as const).map((v) => ({ value: v, label: s.draft[v] }))} onChange={(type) => set({ type })} />
      <SelectRow label={s.draft.mode} value={value.mode} options={(["live", "offline"] as const).map((v) => ({ value: v, label: s.draft[v] }))} onChange={(mode) => set({ mode })} />
      <SelectRow
        label={s.draft.pickSeconds}
        value={value.pickSeconds}
        options={[30, 45, 60, 90, 120, 180, 300, 600].map((n) => ({ value: n, label: n < 120 ? `${n} sec` : `${n / 60} min` }))}
        onChange={(pickSeconds) => set({ pickSeconds })}
      />
      <SelectRow label={s.draft.orderMethod} value={value.orderMethod} options={(["manual", "random"] as const).map((v) => ({ value: v, label: s.draft[v] }))} onChange={(orderMethod) => set({ orderMethod })} />
      <Switch label={s.draft.autopick} checked={value.autopickWhenAway} onChange={(autopickWhenAway) => set({ autopickWhenAway })} />
    </SectionForm>
  );
}

// ---------------------------------------------------------------------------
// Fun & safety

export function FunEditor({ ctx, saved }: { ctx: EditorContext; saved: LeagueSettings["fun"] }) {
  const { value, setValue, dirty, reset } = useSection(saved);
  const coins = value.coinPicks;
  const setCoins = (patch: Partial<typeof coins>) => setValue({ ...value, coinPicks: { ...coins, ...patch } });
  const currency = { currency: ctx.currencyName };
  return (
    <SectionForm
      leagueId={ctx.leagueId}
      section="fun"
      title={SECTION_LABELS.fun}
      summary={[saved.coinPicks.enabled && ctx.coinPicksAllowed ? s.fun.coinPicks : null, saved.challenges.enabled ? s.fun.challenges : null, saved.chat.enabled ? s.fun.chat : null]
        .filter(Boolean)
        .join(" · ")}
      payload={value}
      dirty={dirty}
      onReset={reset}
      lockReason={ctx.locks.fun}
      canEdit={ctx.canEdit}
    >
      <Switch
        label={s.fun.coinPicks}
        hint={ctx.coinPicksAllowed ? fill(s.fun.coinPicksHint, currency) : s.fun.coinPicksDisabled}
        checked={coins.enabled && ctx.coinPicksAllowed}
        disabled={!ctx.coinPicksAllowed}
        onChange={(enabled) => setCoins({ enabled })}
      />
      {coins.enabled && ctx.coinPicksAllowed ? (
        <div className="pl-3">
          <NumberRow label={fill(s.fun.startCoins, currency)} value={coins.seasonStartCoins} min={100} max={5000} onChange={(seasonStartCoins) => setCoins({ seasonStartCoins })} />
          <NumberRow label={s.fun.topUp} value={coins.weeklyTopUp} min={0} max={500} onChange={(weeklyTopUp) => setCoins({ weeklyTopUp })} />
          <NumberRow label={s.fun.floor} value={coins.bailoutFloor} min={0} max={500} onChange={(bailoutFloor) => setCoins({ bailoutFloor })} />
          <NumberRow label={s.fun.maxStake} value={coins.maxStakePercent} min={1} max={20} suffix="%" onChange={(maxStakePercent) => setCoins({ maxStakePercent })} />
          <NumberRow label={s.fun.maxOpen} value={coins.maxOpenPicksPerWeek} min={1} max={10} onChange={(maxOpenPicksPerWeek) => setCoins({ maxOpenPicksPerWeek })} />
        </div>
      ) : null}
      <Switch label={s.fun.challenges} hint={s.fun.challengesHint} checked={value.challenges.enabled} onChange={(enabled) => setValue({ ...value, challenges: { enabled } })} />
      <div className="space-y-2 py-3">
        <p className="font-semibold">{s.fun.aiTone}</p>
        <Segmented
          label={s.fun.aiTone}
          value={ctx.aiAllowed ? value.ai.tone : "off"}
          options={[
            { value: "off", label: s.fun.off, disabled: !ctx.aiAllowed },
            { value: "friendly", label: s.fun.friendly, disabled: !ctx.aiAllowed },
            { value: "spicy", label: s.fun.spicy, disabled: !ctx.aiAllowed || ctx.hasMinor },
          ]}
          onChange={(tone) => setValue({ ...value, ai: { tone } })}
        />
        {!ctx.aiAllowed ? <p className="text-sm text-muted">{s.fun.aiUnavailable}</p> : ctx.hasMinor ? <p className="text-sm text-muted">{s.fun.teenCap}</p> : null}
      </div>
      <Divider />
      <Switch label={s.fun.chat} checked={value.chat.enabled} onChange={(enabled) => setValue({ ...value, chat: { enabled } })} />
    </SectionForm>
  );
}
