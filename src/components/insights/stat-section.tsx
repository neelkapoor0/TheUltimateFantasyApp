import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

const BADGES = ["grad-hype", "grad-win", "grad-heat", "grad-cool"];

/** A stats block: a colorful numbered badge, a chunky title, a one-line explanation, then the rows. */
export function StatSection({ index, title, hint, children, className }: { index: number; title: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("lift overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface", className)}>
      <header className="flex items-start gap-3 border-b border-line px-4 pb-3 pt-4">
        <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-extrabold", BADGES[(index - 1) % BADGES.length])}>{index}</span>
        <span className="min-w-0">
          <h2 className="headline text-2xl">{title}</h2>
          {hint ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
        </span>
      </header>
      {children}
    </section>
  );
}

/** A thin horizontal meter, 0–1. */
export function Meter({ value, tone = "accent", className }: { value: number; tone?: "accent" | "hot" | "cold" | "gold" | "muted"; className?: string }) {
  const fill = { accent: "bg-accent", hot: "bg-hot", cold: "bg-cold", gold: "bg-gold", muted: "bg-faint" }[tone];
  return (
    <span className={cn("block h-2 w-full overflow-hidden rounded-full bg-surface-3", className)} aria-hidden>
      <span className={cn("block h-full rounded-full", fill)} style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
    </span>
  );
}
