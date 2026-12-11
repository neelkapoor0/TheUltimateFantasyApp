import Link from "next/link";
import type { ReactNode } from "react";
import { winChance } from "@/features/commentary";
import { cn } from "@/lib/cn";
import { TeamLogo } from "@/components/leagues/team-logo";
import { CountUp } from "./count-up";
import { LiveBadge, type BroadcastStatus } from "./live-badge";
import { WinChanceBar } from "./win-chance-bar";

export interface BugTeam {
  name: string;
  emoji: string;
  color: string;
  points: number;
  projected: number;
  /** e.g. "7-5" */
  record?: string;
  mine?: boolean;
}

/**
 * The TV score bug: two teams, big numbers, status and win chance.
 * "lg" for a matchup header, "sm" for lists (scoreboard, home).
 */
export function ScoreBug({
  home,
  away,
  status,
  kicker,
  line,
  href,
  size = "sm",
  className,
}: {
  home: BugTeam;
  away: BugTeam | null;
  status: BroadcastStatus;
  kicker?: ReactNode;
  line?: string | null;
  href?: string;
  size?: "sm" | "lg";
  className?: string;
}) {
  const final = status === "final";
  const chance = away ? winChance(home, away, final) : null;
  const homeWins = final && away ? home.points > away.points : false;
  const awayWins = final && away ? away.points > home.points : false;

  const body = (
    <div
      className={cn(
        "lift relative overflow-hidden rounded-[var(--radius-card)] border-2 bg-surface",
        status === "live" ? "border-live/70" : "border-transparent",
        className,
      )}
      style={{
        // Each side washed in its team color, meeting in the middle.
        backgroundImage: `linear-gradient(100deg, color-mix(in srgb, ${home.color} 20%, transparent) 0%, transparent 46%, transparent 54%, color-mix(in srgb, ${away?.color ?? home.color} ${away ? 20 : 0}%, transparent) 100%)`,
      }}
    >
      <div className={cn("relative space-y-3", size === "lg" ? "p-5" : "p-3.5")}>
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 truncate chyron text-faint">{kicker}</div>
          <LiveBadge status={status} />
        </div>
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          <Side team={home} align="left" size={size} winner={homeWins} dim={final && !homeWins && !!away} status={status} />
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-surface-2 text-[11px] font-extrabold text-muted">{away ? "vs" : ""}</span>
          {away ? (
            <Side team={away} align="right" size={size} winner={awayWins} dim={final && !awayWins} status={status} />
          ) : (
            <div className="text-right">
              <p className="score text-2xl text-muted">BYE</p>
            </div>
          )}
        </div>
        {chance !== null && !final && away ? <WinChanceBar home={chance} homeColor={home.color} awayColor={away.color} /> : null}
        {line ? (
          <p className={cn("flex gap-2 rounded-xl bg-surface-2/70 px-3 py-2 text-[13px] text-muted", size === "lg" && "text-sm")}>
            <span aria-hidden>🎙️</span>
            <span>{line}</span>
          </p>
        ) : null}
      </div>
    </div>
  );

  return href ? (
    <Link href={href} className="block transition hover:-translate-y-0.5 active:scale-[0.99]">
      {body}
    </Link>
  ) : (
    body
  );
}

function Side({
  team,
  align,
  size,
  winner,
  dim,
  status,
}: {
  team: BugTeam;
  align: "left" | "right";
  size: "sm" | "lg";
  winner: boolean;
  dim: boolean;
  status: BroadcastStatus;
}) {
  const logo = size === "lg" ? 44 : 32;
  return (
    <div className={cn("min-w-0 space-y-1.5", align === "right" && "text-right")}>
      <div className={cn("flex flex-col gap-2", align === "right" ? "items-end" : "items-start")}>
        <TeamLogo emoji={team.emoji} color={team.color} size={logo} label={team.name} />
        <div className="min-w-0 max-w-full">
          <p className={cn("line-clamp-2 text-balance font-display font-extrabold leading-[1.1]", size === "lg" ? "text-base" : "text-sm", team.mine && "text-accent")}>{team.name}</p>
          {team.record ? <p className="tabular text-[11px] font-semibold text-faint">{team.record}</p> : null}
        </div>
      </div>
      <p
        className={cn(
          "score",
          size === "lg" ? "text-5xl" : "text-4xl",
          winner ? "text-gold" : dim ? "text-faint" : "text-text",
        )}
      >
        {status === "upcoming" ? <span className="text-muted">{team.projected.toFixed(1)}</span> : <CountUp value={team.points} decimals={1} />}
      </p>
      <p className={cn("chyron", winner ? "text-gold" : "text-faint")}>
        {status === "upcoming" ? "Projected" : status === "live" ? `Proj ${team.projected.toFixed(1)}` : winner ? "W ✓" : dim ? "L" : " "}
      </p>
    </div>
  );
}
