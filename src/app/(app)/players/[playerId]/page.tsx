import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { fill } from "@/copy/en";
import { playerCopy } from "@/copy/players";
import { fantasyPoints } from "@/domain/scoring/engine";
import { defaultScoring } from "@/domain/settings/defaults";
import { summarizeLine } from "@/domain/stats/summary";
import { nflColor } from "@/lib/nfl-colors";
import { requireOnboardedUser } from "@/server/auth";
import { getPlayer, playerOwnership } from "@/server/players";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { InjuryBadge, PositionBadge } from "@/components/players/player-badges";
import { TeamLogo } from "@/components/leagues/team-logo";
import { Card, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = { title: "Player" };

const PPR = defaultScoring("ppr");
const c = playerCopy.card;

export default function PlayerPage({ params }: PageProps<"/players/[playerId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Player params={params} />
    </Suspense>
  );
}

async function Player({ params }: { params: Promise<{ playerId: string }> }) {
  const { playerId } = await params;
  const user = await requireOnboardedUser();
  const [{ player, week, gameLog, games, byeWeek, projection }, ownership] = await Promise.all([getPlayer(playerId), playerOwnership(playerId, user.id)]);
  const color = player.team_info?.color ?? nflColor(player.team);
  const points = gameLog.map((g) => fantasyPoints(g.stats, PPR, player.position));
  const total = points.reduce((n, x) => n + x, 0);
  const best = points.length ? Math.max(...points) : 0;
  const upcoming = games.filter((g) => g.status !== "final").slice(0, 4);
  const opp = (g: { home_team: string; away_team: string }) => (g.home_team === player.team ? `${c.vs} ${g.away_team}` : `${c.at} ${g.home_team}`);
  const when = (iso: string) =>
    new Intl.DateTimeFormat("en-US", { timeZone: user.profile.time_zone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(
      new Date(iso),
    );

  return (
    <div className="space-y-5">
      <div className="relative overflow-hidden rounded-[var(--radius-card)] border border-line sheen" style={{ background: `linear-gradient(140deg, ${color}cc, ${color}33 55%, transparent 85%)` }}>
        <div aria-hidden className="stripes absolute inset-0" />
        {player.jersey_number ? (
          <span aria-hidden className="score absolute -right-2 -top-4 text-[9rem] text-white/10">
            {player.jersey_number}
          </span>
        ) : null}
        <div className="relative space-y-3 p-5">
          <div className="flex items-center gap-2">
            <PositionBadge position={player.position} />
            <span className="chyron text-white/80">
              {player.team_info ? `${player.team_info.city} ${player.team_info.name}` : playerCopy.freeAgent}
              {player.jersey_number ? ` · #${player.jersey_number}` : ""}
            </span>
          </div>
          <h1 className="font-display text-4xl font-bold uppercase leading-none tracking-tight drop-shadow">{player.full_name}</h1>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-white/75">
            {byeWeek ? <span>{fill(c.bye, { week: String(byeWeek) })}</span> : null}
            {player.age ? <span>Age {player.age}</span> : null}
            {player.years_exp !== null && player.position !== "DST" ? <span>{player.years_exp === 0 ? "Rookie" : `${player.years_exp} yrs exp`}</span> : null}
            {player.college ? <span>{player.college}</span> : null}
          </p>
          {player.injury_status ? (
            <div className="rounded-xl bg-black/30 p-3 text-sm">
              <p className="flex items-center gap-2 font-semibold">
                <InjuryBadge status={player.injury_status} />
                {player.injury_status}
                {player.injury_body_part ? ` · ${player.injury_body_part}` : ""}
              </p>
              {player.injury_notes ? <p className="mt-1 text-white/70">{player.injury_notes}</p> : null}
            </div>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-2">
        <Stat label={c.seasonTotal} value={total ? total.toFixed(1) : "–"} />
        <Stat label={c.average} value={points.length ? (total / points.length).toFixed(1) : "–"} />
        <Stat label={c.best} value={points.length ? best.toFixed(1) : "–"} />
        <Stat label={playerCopy.projected} value={projection && week ? fantasyPoints(projection, PPR, player.position).toFixed(1) : "–"} accent />
      </div>

      {ownership.length > 0 ? (
        <Card className="space-y-3">
          <CardTitle>In your leagues</CardTitle>
          <ul className="space-y-2">
            {ownership.map((o) => (
              <li key={o.leagueId} className="flex items-center justify-between gap-3 text-sm">
                <Link href={`/leagues/${o.leagueId}`} className="truncate font-semibold hover:underline">
                  {o.leagueName}
                </Link>
                {o.team ? (
                  <span className="flex items-center gap-2">
                    <TeamLogo emoji={o.team.logo_emoji} color={o.team.logo_color} size={22} label={o.team.name} />
                    <span className={o.mine ? "font-semibold text-accent" : "text-muted"}>{o.mine ? "Your team" : o.team.name}</span>
                  </span>
                ) : (
                  <Link href={`/leagues/${o.leagueId}/players?q=${encodeURIComponent(player.full_name)}`} className="rounded-full bg-accent/15 px-3 py-1 text-xs font-bold text-accent">
                    Available
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {upcoming.length > 0 ? (
        <Card className="space-y-3">
          <CardTitle>{c.upcoming}</CardTitle>
          <ul className="space-y-2 text-sm">
            {upcoming.map((g, i) => (
              <li key={g.id} className={`flex items-center justify-between gap-3 ${i === 0 ? "rounded-xl bg-surface-2 px-3 py-2.5" : "px-3"}`}>
                <span className="font-semibold">
                  <span className="text-faint">
                    {c.week} {g.week}
                  </span>{" "}
                  {opp(g)}
                </span>
                <span className="text-muted">{g.status === "in_progress" ? "Live now" : when(g.kickoff)}</span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card className="space-y-3">
        <CardTitle>{c.gameLog}</CardTitle>
        {gameLog.length === 0 ? (
          <p className="text-sm text-muted">{c.noGames}</p>
        ) : (
          <ul className="space-y-1.5">
            {gameLog.map((g, i) => (
              <li key={g.game_id} className="grid grid-cols-[2.25rem_1fr_3.25rem] items-center gap-2 text-sm">
                <span className="score text-base text-faint">{g.week}</span>
                <span className="min-w-0">
                  <span className="block truncate font-semibold">
                    {g.opponent ? `${c.vs} ${g.opponent}` : "–"}
                    <span className="ml-2 font-normal text-muted">{summarizeLine(g.stats, player.position)}</span>
                  </span>
                  <span className="mt-1 block h-1 overflow-hidden rounded-full bg-surface-3">
                    <span
                      className={`block h-full rounded-full ${points[i] === best && best > 0 ? "bg-gold" : "bg-accent/70"}`}
                      style={{ width: `${best > 0 ? Math.max(3, (Math.max(0, points[i]) / best) * 100) : 0}%` }}
                    />
                  </span>
                </span>
                <span className={`score text-right text-lg ${points[i] === best && best > 0 ? "text-gold" : ""}`}>{points[i].toFixed(1)}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-faint">
          {playerCopy.scoringNote} {c.statsNote}
        </p>
      </Card>
      <p className="text-xs text-faint">{c.projectionNote}</p>
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="rounded-2xl border border-line bg-surface/90 p-2.5 text-center sheen">
      <p className={`score text-2xl ${accent ? "text-accent" : ""}`}>{value}</p>
      <p className="mt-1 text-[10px] font-semibold uppercase leading-tight tracking-wide text-muted">{label}</p>
    </div>
  );
}
