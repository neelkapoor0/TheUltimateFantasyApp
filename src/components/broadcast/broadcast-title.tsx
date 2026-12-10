import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** Page title in lower-third style: a small kicker over a big condensed headline. */
export function BroadcastTitle({ kicker, title, right, className }: { kicker?: ReactNode; title: ReactNode; right?: ReactNode; className?: string }) {
  return (
    <header className={cn("flex items-end justify-between gap-3", className)}>
      <div className="min-w-0">
        {kicker ? (
          <p className="chyron flex items-center gap-2 text-accent">
            <span aria-hidden className="inline-block h-3 w-1 -skew-x-12 bg-accent" />
            {kicker}
          </p>
        ) : null}
        <h1 className="truncate font-display text-[2rem] font-bold uppercase leading-none tracking-tight">{title}</h1>
      </div>
      {right ? <div className="shrink-0">{right}</div> : null}
    </header>
  );
}
