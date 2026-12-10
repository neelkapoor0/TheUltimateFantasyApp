import Link from "next/link";
import { cn } from "@/lib/cn";
import { InjuryBadge, PositionBadge } from "@/components/players/player-badges";

/** One player's name, position, team and game line. Server or client. */
export function PlayerLine({
  id,
  name,
  position,
  team,
  injuryStatus,
  detail,
  align = "left",
  compact = false,
  className,
}: {
  id: string;
  name: string;
  position: string;
  team: string | null;
  injuryStatus?: string | null;
  detail?: string | null;
  align?: "left" | "right";
  /** Side-by-side rows: no position badge (the slot column shows it). */
  compact?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex min-w-0 items-center gap-2", align === "right" && "flex-row-reverse text-right", className)}>
      {compact ? null : <PositionBadge position={position} />}
      <div className="min-w-0">
        <p className={cn("flex items-center gap-1 truncate text-sm font-semibold", align === "right" && "justify-end")}>
          <Link href={`/players/${id}`} className="truncate hover:underline">
            {name}
          </Link>
          <InjuryBadge status={injuryStatus ?? null} />
        </p>
        <p className="truncate text-xs text-muted">
          {team ?? "FA"}
          {detail ? ` · ${detail}` : ""}
        </p>
      </div>
    </div>
  );
}

/** Points with one decimal, like the team totals, so columns line up (23.8, 13.0, 0.0). */
export function formatPoints(n: number): string {
  return (Math.round(n * 10) / 10 || 0).toFixed(1);
}
