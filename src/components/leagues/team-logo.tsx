import { cn } from "@/lib/cn";

/** A team's preset logo: an emoji on a colored rounded square. */
export function TeamLogo({ emoji, color, size = 40, className, label }: { emoji: string; color: string; size?: number; className?: string; label?: string }) {
  return (
    <span
      role="img"
      aria-label={label ?? "team logo"}
      className={cn("inline-flex shrink-0 items-center justify-center rounded-xl ring-1 ring-white/10", className)}
      style={{ background: color, width: size, height: size, fontSize: Math.round(size * 0.55) }}
    >
      {emoji}
    </span>
  );
}
