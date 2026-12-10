import { nflColor } from "@/lib/nfl-colors";
import { cn } from "@/lib/cn";

/** A thin NFL team-color bar for the left edge of player rows. */
export function TeamStripe({ team, className }: { team: string | null; className?: string }) {
  return <span aria-hidden className={cn("block w-1 self-stretch rounded-full", className)} style={{ background: nflColor(team) }} />;
}
