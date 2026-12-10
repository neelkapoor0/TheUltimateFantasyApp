import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export type TagTone = "accent" | "hot" | "cold" | "live" | "gold" | "muted" | "good" | "bad";

const TONES: Record<TagTone, string> = {
  accent: "border-accent bg-accent text-accent-contrast",
  hot: "border-hot/70 bg-hot/15 text-hot",
  cold: "border-cold/70 bg-cold/10 text-cold",
  live: "border-live bg-live text-white",
  gold: "border-gold/80 bg-gold/15 text-gold",
  muted: "border-line bg-surface-2 text-muted",
  good: "border-success/70 bg-success/10 text-success",
  bad: "border-danger/70 bg-danger/10 text-danger",
};

/** A sticker label like [HEATING UP] or [FRAUD WATCH]: mono, uppercase, boxed. */
export function Tag({ tone = "muted", children, className, title }: { tone?: TagTone; children: ReactNode; className?: string; title?: string }) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase leading-none tracking-wider",
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
