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
        "relative overflow-hidden rounded-[var(--radius-card)] border bg-gradient-to-b from-surface-2 to-surface sheen",
        status === "live" ? "border-live/40" : "border-line",
        className,
      )}
    >
      {/* Team-color wash from each side, like a broadcast split screen. */}
      <div
        aria-hidden
        className="absolute inset-0 opacity-25"
        style={{ background: `linear-gradient(90deg, ${home.color}55, transparent 45%, transparent 55%, ${away?.color ?? "transparent"}55)` }}
      />
      <div className={cn("relative space-y-3", size === "lg" ? "p-5" : "p-3.5")}>
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 truncate chyron text-faint">{kicker}</div>
          <LiveBadge status={status} />
        </div>
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          <Side team={home} align="left" size={size} winner={homeWins} dim={final && !homeWins && !!away} status={status} />
          <span className="chyron text-faint">{away ? "vs" : ""}</span>
          {away ? (
            <Side team={away} align="right" size={size} winner={awayWins} dim={final && !awayWins} status={status} />
          ) : (
            <div className="text-right">
              <p className="score text-2xl text-muted">BYE</p>
            </div>
          )}
        </div>
        {chance !== null && !final && away ? <WinChanceBar home={chance} homeColor={home.color} awayColor={away.color} /> : null}
        {line ? <p className={cn("border-t border-line/70 pt-2.5 text-[13px] text-muted", size === "lg" && "text-sm")}>{line}</p> : null}
      </div>
    </div>
  );

  return href ? (
    <Link href={href} className="block transition active:scale-[0.99]">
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
      <div className={cn("flex items-center gap-2", align === "right" && "flex-row-reverse")}>
        <TeamLogo emoji={team.emoji} color={team.color} size={logo} label={team.name} />
        <div className="min-w-0">
          <p className={cn("truncate font-semibold leading-tight", size === "lg" ? "text-[15px]" : "text-sm", team.mine && "text-accent")}>{team.name}</p>
          {team.record ? <p className="text-[11px] font-semibold text-faint">{team.record}</p> : null}
        </div>
      </div>
      <p
        className={cn(
          "score",
          size === "lg" ? "text-5xl" : "text-3xl",
          winner ? "text-gold drop-shadow-[0_0_14px_rgb(252_211_77/0.35)]" : dim ? "text-muted" : "text-text",
        )}
      >
        {status === "upcoming" ? <span className="text-muted">{team.projected.toFixed(1)}</span> : <CountUp value={team.points} decimals={1} />}
      </p>
      <p className="text-[11px] font-semibold text-faint">
        {status === "upcoming" ? "Projected" : status === "live" ? `Proj ${team.projected.toFixed(1)}` : winner ? "Winner" : " "}
      </p>
    </div>
  );
}
