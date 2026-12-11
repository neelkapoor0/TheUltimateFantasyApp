import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** Page title: a small colorful kicker over a big chunky headline. */
export function BroadcastTitle({ kicker, title, right, className }: { kicker?: ReactNode; title: ReactNode; right?: ReactNode; className?: string }) {
  return (
    <header className={cn("flex items-end justify-between gap-3", className)}>
      <div className="min-w-0">
        {kicker ? <p className="chyron mb-1 text-accent">{kicker}</p> : null}
        <h1 className="headline truncate text-4xl">{title}</h1>
      </div>
      {right ? <div className="shrink-0">{right}</div> : null}
    </header>
  );
}
