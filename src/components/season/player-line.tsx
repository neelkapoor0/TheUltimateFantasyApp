import Link from "next/link";
import { cn } from "@/lib/cn";
import { PlayerPhoto } from "@/components/media/player-photo";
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
  /** Side-by-side rows: smaller photo, no position badge (the slot column shows it). */
  compact?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex min-w-0 items-center gap-2.5", align === "right" && "flex-row-reverse text-right", className)}>
      <PlayerPhoto id={id} name={name} team={team} position={position} size={compact ? 32 : 40} badge={!compact} />
      <div className="min-w-0">
        <p className={cn("flex items-center gap-1 truncate text-sm font-semibold", align === "right" && "justify-end")}>
          <Link href={`/players/${id}`} className="truncate hover:underline">
            {name}
          </Link>
          <InjuryBadge status={injuryStatus ?? null} />
        </p>
        <p className={cn("flex items-center gap-1.5 truncate text-xs text-muted", align === "right" && "justify-end")}>
          {compact ? null : <PositionBadge position={position} className="h-[18px] min-w-0 px-1 text-[10px]" />}
          <span className="truncate">
            {team ?? "FA"}
            {detail ? ` · ${detail}` : ""}
          </span>
        </p>
      </div>
    </div>
  );
}

/** Points with one decimal, like the team totals, so columns line up (23.8, 13.0, 0.0). */
export function formatPoints(n: number): string {
  return (Math.round(n * 10) / 10 || 0).toFixed(1);
}
