import { cn } from "@/lib/cn";

/** Preset avatar: an emoji on a colored circle. No photos by default. */
export function Avatar({
  emoji,
  color,
  size = 40,
  className,
  label,
}: {
  emoji: string;
  color: string;
  size?: number;
  className?: string;
  label?: string;
}) {
  return (
    <span
      role="img"
      aria-label={label ?? "avatar"}
      className={cn("inline-flex shrink-0 items-center justify-center rounded-full ring-2 ring-black/20", className)}
      style={{ background: color, width: size, height: size, fontSize: Math.round(size * 0.55) }}
    >
      {emoji}
    </span>
  );
}
