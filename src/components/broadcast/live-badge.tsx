import { cn } from "@/lib/cn";

export type BroadcastStatus = "live" | "final" | "upcoming";

const LABEL: Record<BroadcastStatus, string> = { live: "Live", final: "Final", upcoming: "Upcoming" };

/** LIVE (pulsing red), FINAL, or UPCOMING, broadcast style. */
export function LiveBadge({ status, label, className }: { status: BroadcastStatus; label?: string; className?: string }) {
  return (
    <span
      className={cn(
        "chyron inline-flex items-center gap-1.5 rounded-md px-2 py-0.5",
        status === "live" && "bg-live text-white shadow-[0_0_18px_-2px_var(--color-live)]",
        status === "final" && "bg-text text-bg",
        status === "upcoming" && "bg-surface-3 text-muted",
        className,
      )}
    >
      {status === "live" ? <span aria-hidden className="h-1.5 w-1.5 animate-live-pulse rounded-full bg-white" /> : null}
      {label ?? LABEL[status]}
    </span>
  );
}
