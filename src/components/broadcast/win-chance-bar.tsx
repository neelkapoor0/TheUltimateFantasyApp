import { cn } from "@/lib/cn";

/** Two-color bar for win chance. `home` is 0–1. Colors are each team's logo color. */
export function WinChanceBar({
  home,
  homeColor,
  awayColor,
  label = "Win chance",
  className,
}: {
  home: number;
  homeColor: string;
  awayColor: string;
  label?: string;
  className?: string;
}) {
  const pct = Math.round(home * 100);
  return (
    <div className={cn("space-y-1", className)}>
      <div className="flex items-center justify-between text-[11px] font-semibold text-muted">
        <span className="score text-sm text-text">{pct}%</span>
        <span className="chyron text-faint">{label}</span>
        <span className="score text-sm text-text">{100 - pct}%</span>
      </div>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        className="flex h-2.5 gap-1 overflow-hidden rounded-full bg-surface-3"
      >
        <span className="h-full rounded-full transition-[width] duration-700" style={{ width: `${pct}%`, background: homeColor }} />
        <span className="h-full flex-1 rounded-full" style={{ background: awayColor }} />
      </div>
    </div>
  );
}
