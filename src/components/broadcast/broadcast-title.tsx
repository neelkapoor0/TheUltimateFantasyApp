import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** Page title in lower-third style: a small kicker over a big condensed headline. */
export function BroadcastTitle({ kicker, title, right, className }: { kicker?: ReactNode; title: ReactNode; right?: ReactNode; className?: string }) {
  return (
    <header className={cn("flex items-end justify-between gap-3", className)}>
      <div className="min-w-0">
        {kicker ? (
          <p className="chyron mb-1 flex items-center gap-1.5 text-accent">
            <span aria-hidden>{"//"}</span>
            {kicker}
          </p>
        ) : null}
        <h1 className="headline truncate text-5xl">{title}</h1>
      </div>
      {right ? <div className="shrink-0">{right}</div> : null}
    </header>
  );
}
