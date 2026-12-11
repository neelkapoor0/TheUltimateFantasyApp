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
import { playerInsights, type PlayerInsights } from "@/server/insights";
import { insightsCopy } from "@/copy/insights";
import { posRankLabel } from "@/domain/rankings";
import { Tag } from "@/components/ui/tag";
import { Meter } from "@/components/insights/stat-section";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { PlayerPhoto } from "@/components/media/player-photo";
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
  const [{ player, season, week, gameLog, games, byeWeek, projection }, ownership] = await Promise.all([getPlayer(playerId), playerOwnership(playerId, user.id)]);
  const color = player.team_info?.color ?? nflColor(player.team);
  const points = gameLog.map((g) => fantasyPoints(g.stats, PPR, player.position));
  const total = points.reduce((n, x) => n + x, 0);
  const best = points.length ? Math.max(...points) : 0;
  const upcoming = games.filter((g) => g.status !== "final").slice(0, 4);
  const next = upcoming[0];
  const nextOpponent = next && player.team ? (next.home_team === player.team ? next.away_team : next.home_team) : null;
  const ins = await playerInsights({ id: player.id, position: player.position }, season, nextOpponent);
  const opp = (g: { home_team: string; away_team: string }) => (g.home_team === player.team ? `${c.vs} ${g.away_team}` : `${c.at} ${g.home_team}`);
  const when = (iso: string) =>
    new Intl.DateTimeFormat("en-US", { timeZone: user.profile.time_zone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(
      new Date(iso),
    );

  return (
    <div className="space-y-5">
      <div className="relative overflow-hidden rounded-[var(--radius-card)] text-white shadow-lg" style={{ background: `linear-gradient(140deg, ${color}, color-mix(in srgb, ${color} 55%, #0b0b1a))` }}>
        <div aria-hidden className="stripes absolute inset-0" />
        {player.jersey_number ? (
          <span aria-hidden className="score absolute -right-2 -top-4 text-[9rem] text-white/10">
            {player.jersey_number}
          </span>
        ) : null}
        <div className="relative space-y-3 p-5">
          <PlayerPhoto id={player.id} name={player.full_name} team={player.team} position={player.position} size={96} className="float-right ml-3 drop-shadow-lg" />
          <div className="flex items-center gap-2">
            <PositionBadge position={player.position} />
            <span className="chyron text-white/80">
              {player.team_info ? `${player.team_info.city} ${player.team_info.name}` : playerCopy.freeAgent}
              {player.jersey_number ? ` · #${player.jersey_number}` : ""}
            </span>
          </div>
          <h1 className="font-display text-4xl font-bold uppercase leading-none tracking-tight drop-shadow">{player.full_name}</h1>
          {ins.rank ? (
            <p className="flex flex-wrap items-center gap-2">
              <Tag tone="accent">{fill(insightsCopy.vibes.rank, { pos: posRankLabel(player.position, ins.rank.posRank) ?? player.position, overall: String(ins.rank.overall) })}</Tag>
              {ins.heat.heat ? <Tag tone={ins.heat.heat === "hot" ? "hot" : "cold"}>{ins.heat.heat === "hot" ? `🔥 ${insightsCopy.vibes.hot}` : `🧊 ${insightsCopy.vibes.cold}`}</Tag> : null}
            </p>
          ) : null}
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

      <Vibes ins={ins} />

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
                  <Link href={`/leagues/${o.leagueId}/players?q=${encodeURIComponent(player.full_name)}`} className="rounded-sm bg-accent/15 px-3 py-1 text-xs font-bold text-accent">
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
                  <span className="mt-1 block h-1 overflow-hidden rounded-sm bg-surface-3">
                    <span
                      className={`block h-full rounded-sm ${points[i] === best && best > 0 ? "bg-gold" : "bg-accent/70"}`}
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

function Vibes({ ins }: { ins: PlayerInsights }) {
  const v = insightsCopy.vibes;
  const x = ins.vibes;
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  return (
    <Card className="space-y-4">
      <div className="flex items-end justify-between gap-3">
        <CardTitle>{v.title}</CardTitle>
        {ins.matchup ? (
          <span className="flex items-center gap-2 text-xs text-muted">
            {v.nextUp} {ins.matchup.opponent}
            <Tag tone={ins.matchup.grade === "smash" || ins.matchup.grade === "good" ? "good" : ins.matchup.grade === "neutral" ? "muted" : "bad"}>
              {insightsCopy.grade[ins.matchup.grade]}
            </Tag>
          </span>
        ) : null}
      </div>
      {x ? (
        <>
          <div className="grid grid-cols-3 gap-px overflow-hidden border border-line bg-line">
            <VibeStat label={v.last3} value={x.last3.toFixed(1)} tone={ins.heat.heat === "hot" ? "text-hot" : ins.heat.heat === "cold" ? "text-cold" : ""} />
            <VibeStat label={v.floor} value={x.floor.toFixed(1)} />
            <VibeStat label={v.ceiling} value={x.ceiling.toFixed(1)} />
          </div>
          <div className="space-y-2.5 text-sm">
            <VibeBar label={v.boom} value={x.boom} text={pct(x.boom)} tone="accent" />
            <VibeBar label={v.bust} value={x.bust} text={pct(x.bust)} tone="hot" />
            <VibeBar label={v.consistency} value={x.consistency / 100} text={String(x.consistency)} tone="cold" />
          </div>
          <p className="text-[11px] text-faint">{fill(v.boomHint, { boom: String(ins.lines.boom), bust: String(ins.lines.bust) })}</p>
        </>
      ) : (
        <p className="text-sm text-muted">{v.notEnough}</p>
      )}
      {ins.buzz ? (
        <p className="flex flex-wrap gap-2 border-t border-line pt-3">
          <Tag>
            {v.rostered} {ins.buzz.rostered}%
          </Tag>
          <Tag>
            {v.started} {ins.buzz.started}%
          </Tag>
          {ins.buzz.adds > 0 ? <Tag tone="good">+{ins.buzz.adds} adds</Tag> : null}
          {ins.buzz.drops > 0 ? <Tag tone="bad">-{ins.buzz.drops} drops</Tag> : null}
        </p>
      ) : null}
    </Card>
  );
}

function VibeStat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="bg-surface p-2.5 text-center">
      <p className={`score text-2xl ${tone ?? ""}`}>{value}</p>
      <p className="chyron mt-0.5 text-faint">{label}</p>
    </div>
  );
}

function VibeBar({ label, value, text, tone }: { label: string; value: number; text: string; tone: "accent" | "hot" | "cold" }) {
  return (
    <div className="grid grid-cols-[4.5rem_1fr_2.5rem] items-center gap-3">
      <span className="chyron text-muted">{label}</span>
      <Meter value={value} tone={tone} />
      <span className="score text-right text-lg">{text}</span>
    </div>
  );
}
