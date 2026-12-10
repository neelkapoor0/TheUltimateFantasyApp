"use client";

import { useId, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";

/** Controlled building blocks for the settings editors. */

export function Row({ label, hint, children, htmlFor }: { label: ReactNode; hint?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <div className="min-w-0 space-y-0.5">
        <label htmlFor={htmlFor} className="block font-semibold">
          {label}
        </label>
        {hint ? <p className="text-sm text-muted">{hint}</p> : null}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export function Switch({
  label,
  hint,
  checked,
  onChange,
  disabled,
}: {
  label: ReactNode;
  hint?: ReactNode;
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <Row label={label} hint={hint} htmlFor={id}>
      <span className="relative inline-flex">
        <input
          id={id}
          type="checkbox"
          role="switch"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          className="peer sr-only"
        />
        <span className="h-7 w-12 rounded-sm bg-surface-3 transition peer-checked:bg-accent peer-focus-visible:ring-2 peer-focus-visible:ring-accent peer-disabled:opacity-50" />
        <span className="pointer-events-none absolute left-1 top-1 h-5 w-5 rounded-sm bg-text transition peer-checked:translate-x-5 peer-checked:bg-accent-contrast" />
      </span>
    </Row>
  );
}

const selectClass =
  "h-10 appearance-none rounded-xl border border-line bg-surface-2 pl-3 pr-8 text-[15px] font-semibold text-text outline-none focus:border-accent disabled:opacity-50";

export function SelectRow<T extends string | number>({
  label,
  hint,
  value,
  options,
  onChange,
  disabled,
}: {
  label: ReactNode;
  hint?: ReactNode;
  value: T;
  options: ReadonlyArray<{ value: T; label: string; disabled?: boolean }>;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <Row label={label} hint={hint} htmlFor={id}>
      <span className="relative inline-flex">
        <select
          id={id}
          className={selectClass}
          value={String(value)}
          disabled={disabled}
          onChange={(e) => {
            const picked = options.find((o) => String(o.value) === e.target.value);
            if (picked) onChange(picked.value);
          }}
        >
          {options.map((o) => (
            <option key={String(o.value)} value={String(o.value)} disabled={o.disabled}>
              {o.label}
            </option>
          ))}
        </select>
        <svg aria-hidden className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="m5 8 5 5 5-5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    </Row>
  );
}

/**
 * A number box that lets people type freely ("-", "0.") and only reports
 * valid numbers. Clamps to min/max when focus leaves.
 */
export function NumberInput({
  value,
  onChange,
  min,
  max,
  step = 1,
  integer = false,
  className,
  id,
  label,
  disabled,
}: {
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  integer?: boolean;
  className?: string;
  id?: string;
  label?: string;
  disabled?: boolean;
}) {
  const [text, setText] = useState(String(value));
  const [lastValue, setLastValue] = useState(value);
  // Follow outside changes (preset buttons, reset) without an effect.
  if (value !== lastValue) {
    setLastValue(value);
    setText(String(value));
  }
  const commit = (raw: string) => {
    const n = Number(raw);
    if (raw.trim() === "" || !Number.isFinite(n)) return;
    const clamped = Math.min(max, Math.max(min, integer ? Math.round(n) : n));
    setLastValue(clamped);
    onChange(clamped);
  };
  return (
    <input
      id={id}
      aria-label={label}
      inputMode={integer && min >= 0 ? "numeric" : "decimal"}
      type="text"
      value={text}
      disabled={disabled}
      onChange={(e) => {
        setText(e.target.value);
        const n = Number(e.target.value);
        if (e.target.value.trim() !== "" && Number.isFinite(n) && n >= min && n <= max && (!integer || Number.isInteger(n))) {
          setLastValue(n);
          onChange(n);
        }
      }}
      onBlur={(e) => {
        commit(e.target.value);
        setText(String(Math.min(max, Math.max(min, Number(e.target.value) || 0))));
      }}
      data-step={step}
      className={cn(
        "h-10 w-20 rounded-xl border border-line bg-surface-2 px-3 text-right text-[15px] font-semibold tabular-nums outline-none focus:border-accent disabled:opacity-50",
        className,
      )}
    />
  );
}

export function NumberRow({
  label,
  hint,
  value,
  onChange,
  min,
  max,
  integer = true,
  suffix,
  disabled,
}: {
  label: ReactNode;
  hint?: ReactNode;
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  integer?: boolean;
  suffix?: string;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <Row label={label} hint={hint} htmlFor={id}>
      <span className="inline-flex items-center gap-2">
        <NumberInput id={id} value={value} onChange={onChange} min={min} max={max} integer={integer} disabled={disabled} />
        {suffix ? <span className="text-sm text-muted">{suffix}</span> : null}
      </span>
    </Row>
  );
}

export function Stepper({
  label,
  value,
  onChange,
  min,
  max,
  display,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  /** Shown instead of the number (e.g. "No limit"). */
  display?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <span className="font-semibold">{label}</span>
      <span className="inline-flex items-center gap-1">
        <StepButton label={`Fewer ${label}`} disabled={value <= min} onClick={() => onChange(value - 1)}>
          −
        </StepButton>
        <span className={display ? "w-16 text-center font-mono text-[11px] font-bold uppercase text-muted" : "w-8 text-center text-lg font-bold tabular-nums"} aria-live="polite">
          {display ?? value}
        </span>
        <StepButton label={`More ${label}`} disabled={value >= max} onClick={() => onChange(value + 1)}>
          +
        </StepButton>
      </span>
    </div>
  );
}

function StepButton({ children, onClick, disabled, label }: { children: ReactNode; onClick: () => void; disabled?: boolean; label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className="flex h-9 w-9 items-center justify-center rounded-sm bg-surface-3 text-lg font-bold transition hover:brightness-125 disabled:opacity-30"
    >
      {children}
    </button>
  );
}

/** A row of mutually exclusive choices, like iOS segmented controls. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: ReadonlyArray<{ value: T; label: string; disabled?: boolean }>;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="grid auto-cols-fr grid-flow-col gap-1 rounded-2xl bg-surface-2 p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          disabled={o.disabled}
          onClick={() => onChange(o.value)}
          className={cn(
            "h-10 rounded-xl px-3 text-sm font-semibold transition disabled:opacity-40",
            value === o.value ? "bg-text text-bg" : "text-muted hover:text-text",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Divider() {
  return <div className="my-1 border-t border-line" />;
}
