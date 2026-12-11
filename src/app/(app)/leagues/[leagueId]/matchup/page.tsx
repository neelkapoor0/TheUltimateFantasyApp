import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { fill } from "@/copy/en";
import { seasonCopy } from "@/copy/season";
import type { PlayerWeekScore } from "@/domain/matchup";
import type { SlotType } from "@/domain/settings/schema";
import { cn } from "@/lib/cn";
import { requireOnboardedUser } from "@/server/auth";
import { getLeague, type LeagueDetail } from "@/server/leagues";
import { getStandings, getWeekView, matchupScore, pickWeek, type WeekView } from "@/server/matchups";
import { bugFor, recordMap, shortName } from "@/server/broadcast";
import { lineupNote } from "@/features/commentary";
import { insightsCopy } from "@/copy/insights";
import { positionBattle, rivalry, sweat } from "@/domain/insights";
import { Meter } from "@/components/insights/stat-section";
import { Reactions } from "@/components/social/reactions";
import { ShareButton } from "@/components/social/share-button";
import { reactionsFor } from "@/server/reactions";
import { ScoreBug } from "@/components/broadcast/score-bug";
import { Confetti } from "@/components/broadcast/confetti";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { gameDetail } from "@/components/season/format";
import { SLOT_SHORT, STARTER_ORDER } from "@/components/season/slots";
import { formatPoints, PlayerLine } from "@/components/season/player-line";
import { WeekNav } from "@/components/season/week-nav";
import { Card } from "@/components/ui/card";

export const metadata: Metadata = { title: "Matchup" };

export default function MatchupPage({ params, searchParams }: PageProps<"/leagues/[leagueId]/matchup">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Matchup params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Matchup({
  params,
  searchParams,
}: {
  params: Promise<{ leagueId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ leagueId }, query] = await Promise.all([params, searchParams]);
  const user = await requireOnboardedUser();
  const league = await getLeague(leagueId, user);
  const view = await getWeekView(league, pickWeek(query.week, 0) || undefined);
  const base = `/leagues/${league.id}`;

  if (view.weeks.length === 0) {
    return (
      <Card>
        <p className="text-muted">{seasonCopy.noSeasonYet}</p>
      </Card>
    );
  }

  const wanted = typeof query.m === "string" ? query.m : null;
  const m =
    view.matchups.find((x) => x.id === wanted) ??
    view.matchups.find((x) => x.homeTeamId === league.myTeamId || x.awayTeamId === league.myTeamId) ??
    view.matchups[0];

  const nav = (
    <div className="space-y-3">
      <WeekNav week={view.week} weeks={view.weeks} href={(w) => `${base}/matchup?week=${w}`} />
      <div className="text-center">
        <Link href={`${base}/scoreboard?week=${view.week}`} className="text-sm font-semibold text-accent">
          {seasonCopy.matchup.scoreboard} →
        </Link>
      </div>
    </div>
  );

  if (!m) {
    return (
      <div className="space-y-5">
        {nav}
        <Card>
          <p className="text-muted">{seasonCopy.matchup.noMatchup}</p>
        </Card>
      </div>
    );
  }

  const records = recordMap((await getStandings(league)).rows);
  const bug = bugFor(league, view, m, records);
  const myTeamScore = league.myTeamId ? view.scores.teams.get(league.myTeamId) : undefined;
  const note =
    bug.mine && bug.status === "final" && myTeamScore
      ? lineupNote(`${m.id}-mine`, { points: myTeamScore.points, benchPoints: myTeamScore.benchPoints, optimalPoints: myTeamScore.optimalPoints })
      : null;
  const teamOf = (id: string) => league.teams.find((t) => t.id === id)!;
  const home = teamOf(m.homeTeamId);
  const away = m.awayTeamId ? teamOf(m.awayTeamId) : null;
  const homePlayers = view.scores.teams.get(home.id)?.players ?? [];
  const awayPlayers = away ? (view.scores.teams.get(away.id)?.players ?? []) : [];
  const waiting = !m.isFinal && view.scores.started && [...homePlayers, ...awayPlayers].some((p) => p.game === "final" && !p.done);

  return (
    <div className="space-y-5">
      {nav}

      <ScoreBug
        size="lg"
        home={bug.home}
        away={bug.away}
        status={bug.status}
        kicker={`${league.name} · Week ${view.week}`}
        line={[bug.line, note].filter(Boolean).join(" ")}
      />
      {waiting ? <p className="text-center text-xs text-muted">{seasonCopy.matchup.waitingHint}</p> : null}
      {bug.iWon ? <Confetti /> : null}
      {m.isFinal ? (
        <div className="flex flex-wrap items-center justify-center gap-2">
          <MatchupReactions matchupId={m.id} userId={user.id} />
          {away ? <ShareButton href={`/api/share/${league.id}/matchup/${m.id}`} filename={`week-${view.week}.png`} /> : null}
        </div>
      ) : null}
      {away && league.myTeamId && (home.id === league.myTeamId || away.id === league.myTeamId) ? (
        <RivalryLine
          me={league.myTeamId}
          them={home.id === league.myTeamId ? away.id : home.id}
          themName={home.id === league.myTeamId ? away.name : home.name}
          view={view}
        />
      ) : null}

      {away ? (
        <>
          <Sweat
            home={{ name: home.name, color: home.logo_color, players: homePlayers }}
            away={{ name: away.name, color: away.logo_color, players: awayPlayers }}
            score={matchupScore(view, m)}
          />
          <SideBySide league={league} view={view} left={homePlayers} right={awayPlayers} bench={false} />
          <h2 className="font-display text-lg font-bold">{seasonCopy.lineup.bench}</h2>
          <SideBySide league={league} view={view} left={homePlayers} right={awayPlayers} bench />
        </>
      ) : (
        <p className="text-sm text-muted">{fill(seasonCopy.matchup.byeBody, { team: home.name })}</p>
      )}
    </div>
  );
}

/** Starters lined up slot by slot (or the two benches), home on the left. */
function SideBySide({
  league,
  view,
  left,
  right,
  bench,
}: {
  league: LeagueDetail;
  view: WeekView;
  left: PlayerWeekScore[];
  right: PlayerWeekScore[];
  bench: boolean;
}) {
  const slots = league.settings.roster.slots;
  let rows: Array<{ slot: SlotType; a: PlayerWeekScore | null; b: PlayerWeekScore | null }>;
  if (bench) {
    const isBench = (p: PlayerWeekScore) => p.slot === "BENCH" || p.slot === "IR";
    const a = left.filter(isBench).sort((x, y) => y.points - x.points);
    const b = right.filter(isBench).sort((x, y) => y.points - x.points);
    rows = Array.from({ length: Math.max(a.length, b.length) }, (_, i) => ({ slot: (a[i] ?? b[i])!.slot, a: a[i] ?? null, b: b[i] ?? null }));
  } else {
    rows = STARTER_ORDER.flatMap((slot) => {
      const a = left.filter((p) => p.slot === slot);
      const b = right.filter((p) => p.slot === slot);
      return Array.from({ length: Math.max(slots[slot], a.length, b.length) }, (_, i) => ({ slot, a: a[i] ?? null, b: b[i] ?? null }));
    });
  }
  if (rows.length === 0) return null;

  const cell = (p: PlayerWeekScore | null, align: "left" | "right") => {
    if (!p) return <span className={cn("text-sm text-faint", align === "right" && "text-right")}>{seasonCopy.lineup.empty}</span>;
    const info = view.players.get(p.playerId);
    if (!info) return <span />;
    return (
      <div className={cn("flex min-w-0 items-center gap-2", align === "right" && "flex-row-reverse")}>
        <PlayerLine
          id={p.playerId}
          name={shortName(info.name)}
          position={info.position}
          team={info.team}
          injuryStatus={info.injuryStatus}
          detail={gameDetail(p, league.timeZone)}
          align={align}
          compact
          className="min-w-0 flex-1"
        />
        <span className={cn("w-10 shrink-0 text-sm tabular-nums", align === "right" ? "text-left" : "text-right")}>
          <span className={cn("block font-semibold", !p.done && "text-muted")}>{formatPoints(p.done || p.game !== "scheduled" ? p.points : p.projected)}</span>
        </span>
      </div>
    );
  };

  return (
    <ul className="divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface">
      {rows.map((r, i) => (
        <li key={`${r.slot}-${i}`} className="grid grid-cols-[1fr_2.5rem_1fr] items-center gap-2 px-3 py-2.5">
          {cell(r.a, "left")}
          <span className="text-center text-[10px] font-bold text-faint">{SLOT_SHORT[r.slot]}</span>
          {cell(r.b, "right")}
        </li>
      ))}
    </ul>
  );
}

/** Live win chance, who's still to play, and the position-by-position battle. */
function Sweat({
  home,
  away,
  score,
}: {
  home: { name: string; color: string; players: PlayerWeekScore[] };
  away: { name: string; color: string; players: PlayerWeekScore[] };
  score: ReturnType<typeof matchupScore>;
}) {
  const s = insightsCopy.sweat;
  const final = score.status === "final";
  const hs = sweat(home.players);
  const as = sweat(away.players);
  const battle = positionBattle(home.players, away.players, final);
  const left = (x: { toPlay: number }) => (x.toPlay ? fill(s.toPlay, { n: String(x.toPlay) }) : s.allDone);
  // The score bug above already shows win chance; this adds who's left and where it's being won.
  return (
    <section className="rounded-xl border border-line bg-surface">
      <header className="border-b border-line px-4 pb-3 pt-4">
        <h2 className="headline text-3xl">{score.status === "live" ? s.title : s.h2h}</h2>
        {!final ? (
          <div className="mt-1 flex justify-between text-[11px] text-muted">
            <span>
              {home.name}: {left(hs)}
            </span>
            <span>
              {away.name}: {left(as)}
            </span>
          </div>
        ) : null}
      </header>
      {battle.length > 0 ? (
        <div className="px-4 py-3">
          <ul className="space-y-1.5">
            {battle.map((b) => {
              const total = b.home + b.away;
              return (
                <li key={b.group} className="grid grid-cols-[3rem_1fr_2.5rem_1fr_3rem] items-center gap-2 text-sm">
                  <span className={cn("score text-right text-lg", b.home > b.away ? "text-text" : "text-faint")}>{b.home.toFixed(1)}</span>
                  <Meter value={total ? b.home / total : 0} tone={b.home > b.away ? "accent" : "muted"} className="rotate-180" />
                  <span className="text-center tabular text-[10px] font-bold text-faint">{b.group === "DST" ? "D/ST" : b.group}</span>
                  <Meter value={total ? b.away / total : 0} tone={b.away > b.home ? "accent" : "muted"} />
                  <span className={cn("score text-lg", b.away > b.home ? "text-text" : "text-faint")}>{b.away.toFixed(1)}</span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function RivalryLine({ me, them, themName, view }: { me: string; them: string; themName: string; view: WeekView }) {
  const c = insightsCopy.rivalry;
  const r = rivalry(
    view.allMatchups.map((m) => ({ week: m.week, home: m.homeTeamId, away: m.awayTeamId, homePoints: m.homePoints, awayPoints: m.awayPoints, final: m.isFinal })),
    me,
    them,
    view.week,
  );
  const last = r.meetings[0];
  const record = `${r.wins}-${r.losses}${r.ties ? `-${r.ties}` : ""}`;
  return (
    <section className="flex items-center gap-3 border border-line bg-surface px-4 py-3 rounded-2xl" aria-label={c.title}>
      <span className="chyron shrink-0 text-hot">{c.title}</span>
      <span className="min-w-0 text-sm">
        <span className="block font-semibold">{last ? fill(c.record, { record, team: themName }) : fill(c.first, { team: themName })}</span>
        {last ? (
          <span className="block text-xs text-muted">
            {fill(c.last, {
              result: last.mine > last.theirs ? c.w : last.mine < last.theirs ? c.l : c.t,
              mine: last.mine.toFixed(1),
              theirs: last.theirs.toFixed(1),
              week: String(last.week),
            })}
          </span>
        ) : null}
      </span>
    </section>
  );
}

async function MatchupReactions({ matchupId, userId }: { matchupId: string; userId: string }) {
  const r = (await reactionsFor("matchup", [matchupId], userId)).get(matchupId);
  return <Reactions kind="matchup" targetId={matchupId} counts={r?.counts ?? {}} mine={r?.mine ?? []} />;
}
