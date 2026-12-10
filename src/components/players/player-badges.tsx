import { cn } from "@/lib/cn";

const POSITION_COLORS: Record<string, string> = {
  QB: "bg-rose-500/15 text-rose-300",
  RB: "bg-emerald-500/15 text-emerald-300",
  WR: "bg-sky-500/15 text-sky-300",
  TE: "bg-amber-500/15 text-amber-300",
  K: "bg-violet-500/15 text-violet-300",
  DST: "bg-slate-500/20 text-slate-300",
};

export function PositionBadge({ position, className }: { position: string; className?: string }) {
  return (
    <span className={cn("inline-flex h-6 min-w-9 items-center justify-center rounded-md px-1.5 text-[11px] font-bold", POSITION_COLORS[position] ?? "bg-surface-3", className)}>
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
    <span title={status} className={cn("rounded px-1 text-[10px] font-bold", severe ? "bg-danger/20 text-danger" : "bg-warning/20 text-warning")}>
      {short}
    </span>
  );
}
