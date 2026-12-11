import { cn } from "@/lib/cn";

// Solid pops so positions read at a glance in both themes.
const POSITION_COLORS: Record<string, string> = {
  QB: "bg-pink text-white",
  RB: "bg-mint text-[#03261c]",
  WR: "bg-sky text-white",
  TE: "bg-tangerine text-white",
  K: "bg-accent-solid text-white",
  DST: "bg-muted text-bg",
};

export function PositionBadge({ position, className }: { position: string; className?: string }) {
  return (
    <span className={cn("inline-flex h-6 min-w-9 items-center justify-center rounded-full px-1.5 text-[11px] font-extrabold", POSITION_COLORS[position] ?? "bg-surface-3", className)}>
      {position === "DST" ? "D/ST" : position}
    </span>
  );
}

const INJURY_SHORT: Record<string, string> = { questionable: "Q", doubtful: "D", out: "O", ir: "IR", pup: "PUP", sus: "SUS", na: "NA" };

export function InjuryBadge({ status }: { status: string | null }) {
  if (!status) return null;
  const short = INJURY_SHORT[status.toLowerCase()] ?? status.slice(0, 3).toUpperCase();
  const severe = ["out", "ir", "pup", "sus", "na"].includes(status.toLowerCase());
  return (
    <span title={status} className={cn("rounded-full px-1.5 text-[10px] font-bold", severe ? "bg-danger/20 text-danger" : "bg-warning/20 text-warning")}>
      {short}
    </span>
  );
}
