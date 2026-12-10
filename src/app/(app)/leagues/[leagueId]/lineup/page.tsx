import Link from "next/link";
import { Suspense, type ComponentProps } from "react";
import type { Metadata } from "next";
import { fill } from "@/copy/en";
import { seasonCopy } from "@/copy/season";
import { NFL_WEEKS } from "@/domain/settings/schema";
import { requireOnboardedUser } from "@/server/auth";
import { getLeague } from "@/server/leagues";
import { getWeekView, pickWeek } from "@/server/matchups";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { TeamLogo } from "@/components/leagues/team-logo";
import { gameDetail } from "@/components/season/format";
import { LineupEditor, type EditorPlayer } from "@/components/season/lineup-editor";
import { BestLineupButton } from "@/components/season/best-lineup-button";
import { WeekNav } from "@/components/season/week-nav";
import { Card } from "@/components/ui/card";
import { Tag } from "@/components/ui/tag";
import { insightsCopy } from "@/copy/insights";
import { lineupCheckup, needsAttention, type Checkup } from "@/domain/lineup/checkup";
import { cn } from "@/lib/cn";

export const metadata: Metadata = { title: "Lineup" };

export default function LineupPage({ params, searchParams }: PageProps<"/leagues/[leagueId]/lineup">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Lineup params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Lineup({
  params,
  searchParams,
}: {
  params: Promise<{ leagueId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ leagueId }, query] = await Promise.all([params, searchParams]);
  const user = await requireOnboardedUser();
  const league = await getLeague(leagueId, user);

  // Managers see their own team; commissioners can open any team's lineup.
  const requested = typeof query.team === "string" ? query.team : null;
  const team = league.teams.find((t) => t.id === (requested && league.isAdmin ? requested : league.myTeamId));
  if (!team) {
    return (
      <Card>
        <p className="text-muted">{seasonCopy.noTeam}</p>
      </Card>
    );
  }

  const view = await getWeekView(league, pickWeek(query.week, 0) || undefined);
  const week = view.week;
  const score = view.scores.teams.get(team.id);
  const players: EditorPlayer[] = (score?.players ?? []).flatMap((p) => {
    const info = view.players.get(p.playerId);
    if (!info) return [];
    return [
      {
        playerId: p.playerId,
        name: info.name,
        position: info.position,
        team: info.team,
        injuryStatus: info.injuryStatus,
        slot: p.slot,
        points: p.points,
        projected: p.projected,
        locked: view.locked.has(p.playerId),
        detail: gameDetail(p, league.timeZone),
      },
    ];
  });

  const canManage = team.id === league.myTeamId || league.isAdmin;
  const active = league.status === "active" && league.phase !== "complete";
  const past = week < view.currentWeek;
  const futureBlocked = week > view.currentWeek && !league.settings.lineup.allowFutureWeeks;
  const editable = canManage && active && !past && !futureBlocked && players.length > 0;
  const reason = past ? seasonCopy.lineup.pastWeek : futureBlocked ? seasonCopy.lineup.futureOff : null;

  const checkup = editable
    ? lineupCheckup(
        (score?.players ?? []).flatMap((p) => {
          const info = view.players.get(p.playerId);
          return info ? [{ ...p, name: info.name, position: info.position, injuryStatus: info.injuryStatus, locked: view.locked.has(p.playerId) }] : [];
        }),
        league.settings.roster.slots,
      )
    : null;

  const weeks = view.weeks.length > 0 ? view.weeks : Array.from({ length: NFL_WEEKS }, (_, i) => i + 1);
  const base = `/leagues/${league.id}/lineup`;
  const href = (w: number) => `${base}?week=${w}${requested && league.isAdmin ? `&team=${team.id}` : ""}`;

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <TeamLogo emoji={team.logo_emoji} color={team.logo_color} size={44} label={team.name} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-display text-xl font-bold uppercase tracking-wide">{team.name}</h1>
          <p className="truncate text-sm text-muted">
            {team.id !== league.myTeamId && league.isAdmin ? seasonCopy.lineup.commishEditing : team.managers.map((m) => m.display_name).join(" & ")}
          </p>
        </div>
        <Link href={`/leagues/${league.id}/teams/${team.id}`} className="text-sm font-semibold text-accent">
          {seasonCopy.roster.title}
        </Link>
      </div>

      {league.isAdmin && league.teams.length > 1 ? (
        <nav aria-label="Teams" className="-mx-5 overflow-x-auto px-5 [scrollbar-width:none]">
          <ul className="flex gap-2">
            {league.teams.map((t) => (
              <li key={t.id}>
                <Link
                  href={`${base}?week=${week}&team=${t.id}`}
                  aria-current={t.id === team.id ? "page" : undefined}
                  className={`inline-flex h-8 items-center whitespace-nowrap rounded-sm px-3 text-xs font-semibold ${t.id === team.id ? "bg-surface-3 text-text" : "bg-surface-2 text-muted"}`}
                >
                  {t.logo_emoji} {t.name}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}

      <WeekNav week={week} weeks={weeks} href={href} />

      {checkup && (checkup.problems.length > 0 || checkup.emptySlots > 0 || checkup.gain >= 1) ? <CheckupBanner checkup={checkup} fix={{ leagueId: league.id, teamId: team.id, week, slots: league.settings.roster.slots, players }} /> : null}

      {players.length === 0 ? (
        <Card>
          <p className="text-muted">{seasonCopy.lineup.noPlayers}</p>
        </Card>
      ) : (
        <LineupEditor
          // A saved lineup (from here or the checkup's one-tap fix) remounts the editor with it.
          key={`${team.id}-${week}-${players.map((p) => `${p.playerId}:${p.slot}`).join(",")}`}
          leagueId={league.id}
          teamId={team.id}
          week={week}
          slots={league.settings.roster.slots}
          players={players}
          editable={editable}
          readOnlyReason={reason}
        />
      )}
      {score && !editable && players.length > 0 ? (
        <p className="text-center text-sm text-muted">
          {fill(seasonCopy.matchup.projected, { points: score.projected.toFixed(2) })}
        </p>
      ) : null}
    </div>
  );
}

function CheckupBanner({ checkup, fix }: { checkup: Checkup; fix: ComponentProps<typeof BestLineupButton> }) {
  const c = insightsCopy.checkup;
  const out = checkup.problems.filter((p) => p.reason !== "doubtful").length;
  const loud = needsAttention(checkup);
  return (
    <section className={cn("space-y-2 border-l-4 bg-surface px-4 py-3", loud ? "border-hot" : "border-gold")} aria-label={c.title}>
      <p className="chyron text-faint">{c.title}</p>
      <h2 className="font-display text-2xl font-extrabold uppercase leading-none">
        {out > 0 ? (out === 1 ? c.cookedOne : fill(c.cooked, { n: String(out) })) : checkup.emptySlots > 0 ? (checkup.emptySlots === 1 ? c.emptyOne : fill(c.empty, { n: String(checkup.emptySlots) })) : fill(c.gain, { points: checkup.gain.toFixed(1) })}
      </h2>
      {checkup.problems.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5">
          {checkup.problems.map((p) => (
            <li key={p.playerId}>
              <Tag tone={p.reason === "doubtful" ? "gold" : "bad"}>
                {p.name} · {c.reason[p.reason]}
              </Tag>
            </li>
          ))}
        </ul>
      ) : null}
      {checkup.gain >= 1 ? (
        <>
          <p className="text-sm text-muted">
            {out > 0 || checkup.emptySlots > 0 ? `${fill(c.gain, { points: checkup.gain.toFixed(1) })}. ` : ""}
            {c.hint}
          </p>
          <BestLineupButton {...fix} />
        </>
      ) : null}
    </section>
  );
}
