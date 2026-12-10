import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** A stats block: a numbered kicker, a loud title, a one-line explanation, then the rows. */
export function StatSection({ index, title, hint, children, className }: { index: number; title: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-sm border border-line bg-surface", className)}>
      <header className="border-b border-line px-4 pb-3 pt-4">
        <p className="chyron text-faint">{String(index).padStart(2, "0")}</p>
        <h2 className="headline text-3xl">{title}</h2>
        {hint ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
      </header>
      {children}
    </section>
  );
}

/** A thin horizontal meter, 0–1. */
export function Meter({ value, tone = "accent", className }: { value: number; tone?: "accent" | "hot" | "cold" | "gold" | "muted"; className?: string }) {
  const fill = { accent: "bg-accent", hot: "bg-hot", cold: "bg-cold", gold: "bg-gold", muted: "bg-faint" }[tone];
  return (
    <span className={cn("block h-1.5 w-full overflow-hidden bg-surface-3", className)} aria-hidden>
      <span className={cn("block h-full", fill)} style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
    </span>
  );
}
