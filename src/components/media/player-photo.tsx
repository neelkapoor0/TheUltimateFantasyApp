/* eslint-disable @next/next/no-img-element -- proxied images from our own /img routes; fixed sizes, lazy. */
import { nflColor } from "@/lib/nfl-colors";
import { cn } from "@/lib/cn";

/** "Patrick Mahomes" → "PM"; "Kansas City Chiefs D/ST" → "KC" is handled by the route. */
export function initials(name: string): string {
  const parts = name.replace(/\b(Jr\.?|Sr\.?|II|III|IV|V)$/i, "").trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts.at(-1)![0] : "")).toUpperCase();
}

export function playerPhotoSrc(id: string, name: string, team: string | null | undefined): string {
  const q = new URLSearchParams();
  if (team) q.set("t", team);
  const i = initials(name);
  if (i) q.set("i", i);
  return `/img/player/${encodeURIComponent(id)}?${q}`;
}

export function teamLogoSrc(team: string): string {
  return `/img/team/${encodeURIComponent(team)}`;
}

/**
 * A player's face: round headshot on a soft team-color disc, with a team-color
 * ring and (optionally) a small NFL logo in the corner. D/ST shows the logo.
 */
export function PlayerPhoto({
  id,
  name,
  team,
  position,
  size = 40,
  badge = true,
  className,
}: {
  id: string;
  name: string;
  team: string | null | undefined;
  position?: string;
  size?: number;
  badge?: boolean;
  className?: string;
}) {
  const color = nflColor(team);
  const isDst = position === "DST" || (!/^\d+$/.test(id) && !id.startsWith("fx-"));
  const logo = Math.max(14, Math.round(size * 0.42));
  return (
    <span className={cn("relative inline-block shrink-0", className)} style={{ width: size, height: size }}>
      <span
        className="block size-full overflow-hidden rounded-full"
        style={{ background: `color-mix(in srgb, ${color} 22%, var(--color-surface-2))`, boxShadow: `inset 0 0 0 2px ${color}` }}
      >
        <img
          src={isDst && team ? teamLogoSrc(team) : playerPhotoSrc(id, name, team)}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          className={cn("size-full", isDst ? "object-contain p-[14%]" : "object-cover object-top")}
        />
      </span>
      {badge && team && !isDst ? (
        <span
          className="absolute -bottom-0.5 -right-0.5 rounded-full bg-surface p-[2px] shadow-sm"
          style={{ width: logo, height: logo }}
          aria-hidden
        >
          <img src={teamLogoSrc(team)} alt="" width={logo} height={logo} loading="lazy" decoding="async" className="size-full object-contain" />
        </span>
      ) : null}
    </span>
  );
}

/** An NFL team logo. */
export function NflLogo({ team, size = 24, className }: { team: string; size?: number; className?: string }) {
  return (
    <img
      src={teamLogoSrc(team)}
      alt={team}
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      className={cn("inline-block shrink-0 object-contain", className)}
      style={{ width: size, height: size }}
    />
  );
}
