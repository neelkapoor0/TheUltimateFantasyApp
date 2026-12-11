import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export type TagTone = "accent" | "hot" | "cold" | "live" | "gold" | "muted" | "good" | "bad";

const TONES: Record<TagTone, string> = {
  accent: "bg-accent-solid text-accent-contrast",
  hot: "bg-hot/15 text-hot",
  cold: "bg-cold/15 text-cold",
  live: "bg-live text-white",
  gold: "bg-gold/20 text-gold",
  muted: "bg-surface-2 text-muted",
  good: "bg-success/15 text-success",
  bad: "bg-danger/15 text-danger",
};

/** A colorful pill label like "🔥 Heating up" or "Fraud watch". */
export function Tag({ tone = "muted", children, className, title }: { tone?: TagTone; children: ReactNode; className?: string; title?: string }) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-1 text-[11px] font-bold leading-none",
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
