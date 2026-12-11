import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { PlayerPhoto } from "@/components/media/player-photo";
import { InjuryBadge, PositionBadge } from "./player-badges";

/**
 * One player in a list: face, position, name, a detail line,
 * and a big number on the right. `action` (e.g. an Add button) sits outside
 * the link so it can be its own form.
 */
export function PlayerRow({
  id,
  name,
  position,
  team,
  injuryStatus,
  tags,
  detail,
  value,
  valueLabel,
  sub,
  action,
  href,
  className,
}: {
  id: string;
  name: string;
  position: string;
  team: string | null;
  injuryStatus?: string | null;
  /** Small chips after the name (heat, matchup). */
  tags?: ReactNode;
  detail?: ReactNode;
  value: string;
  valueLabel: string;
  sub?: ReactNode;
  action?: ReactNode;
  href?: string;
  className?: string;
}) {
  return (
    <li className={cn("flex items-stretch gap-3 px-3 py-2.5 transition hover:bg-surface-2/60", className)}>
      <Link href={href ?? `/players/${id}`} className="flex min-w-0 flex-1 items-center gap-3">
        <PlayerPhoto id={id} name={name} team={team} position={position} size={44} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate font-semibold">{name}</span>
            <InjuryBadge status={injuryStatus ?? null} />
            {tags}
          </span>
          <span className="flex items-center gap-1.5 truncate text-xs text-muted">
            <PositionBadge position={position} className="h-[18px] min-w-0 px-1 text-[10px]" />
            <span className="truncate">{detail}</span>
          </span>
        </span>
        <span className="shrink-0 text-right">
          <span className="score block text-xl">{value}</span>
          <span className="block text-[10px] font-semibold uppercase tracking-wide text-faint">{valueLabel}</span>
          {sub ? <span className="block text-[10px] text-faint">{sub}</span> : null}
        </span>
      </Link>
      {action ? <div className="flex shrink-0 items-center">{action}</div> : null}
    </li>
  );
}
