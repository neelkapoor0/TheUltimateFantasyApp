import { cn } from "@/lib/cn";

/** A team's preset logo: an emoji on a colored, rounded tile with a soft glow in its color. */
export function TeamLogo({ emoji, color, size = 40, className, label }: { emoji: string; color: string; size?: number; className?: string; label?: string }) {
  return (
    <span
      role="img"
      aria-label={label ?? "team logo"}
      className={cn("inline-flex shrink-0 items-center justify-center", className)}
      style={{
        background: `linear-gradient(145deg, color-mix(in srgb, ${color} 80%, white), ${color})`,
        width: size,
        height: size,
        fontSize: Math.round(size * 0.55),
        borderRadius: Math.round(size * 0.3),
        boxShadow: `0 ${Math.round(size / 8)}px ${Math.round(size / 3)}px -${Math.round(size / 6)}px ${color}`,
      }}
    >
      {emoji}
    </span>
  );
}
