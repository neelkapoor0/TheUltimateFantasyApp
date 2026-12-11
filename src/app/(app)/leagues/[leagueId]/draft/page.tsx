import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { fill } from "@/copy/en";
import { draftCopy } from "@/copy/draft";
import { startWeekRange } from "@/domain/schedule";
import { rosterSize } from "@/domain/settings";
import { cn } from "@/lib/cn";
import { requireOnboardedUser } from "@/server/auth";
import { ShareButton } from "@/components/social/share-button";
import { byeWeeks, draftablePlayers, getDraft, myQueue, type DraftInfo, type DraftPick } from "@/server/draft";
import { draftGrades, type Grade } from "@/domain/draft";
import { Tag } from "@/components/ui/tag";
import { getLeague, type LeagueDetail } from "@/server/leagues";
import { leagueCurrentWeek } from "@/server/matchups";
import { moveDraftOrder, pauseDraft, resumeDraft, setAutopilot, startDraft, undoPick } from "@/server/actions/draft";
import { BroadcastTitle } from "@/components/broadcast/broadcast-title";
import { Confetti } from "@/components/broadcast/confetti";
import { DraftRoom, type RoomTeam } from "@/components/draft/draft-room";
import { BenchSizeForm } from "@/components/draft/bench-size-form";
import { DraftTimeForm } from "@/components/draft/draft-time-form";
import { ActionButton } from "@/components/leagues/action-form";
import { TeamLogo } from "@/components/leagues/team-logo";
import { PlayerPhoto } from "@/components/media/player-photo";
import { PositionBadge } from "@/components/players/player-badges";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { buttonClasses } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = { title: "Draft" };

export default function DraftPage({ params }: PageProps<"/leagues/[leagueId]/draft">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Draft params={params} />
    </Suspense>
  );
}

async function Draft({ params }: { params: Promise<{ leagueId: string }> }) {
  const { leagueId } = await params;
  const user = await requireOnboardedUser();
  const league = await getLeague(leagueId, user);
  const draft = await getDraft(league);
  const tz = user.profile.time_zone;

  if (!draft || draft.clock.status === "scheduled") {
    // A league that drafted before this feature (or set rosters by hand) has no lobby to show.
    if (league.phase !== "predraft") return <Recap league={league} draft={draft} />;
    return <Lobby league={league} draft={draft} timeZone={tz} />;
  }
  if (draft.clock.status === "complete") return <Recap league={league} draft={draft} />;

  const [available, queue, byes] = await Promise.all([
    draftablePlayers(league),
    league.myTeamId ? myQueue(league.myTeamId) : Promise.resolve([]),
    byeWeeks(league.season),
  ]);
  const teams: RoomTeam[] = league.teams.map((t) => ({ id: t.id, name: t.name, emoji: t.logo_emoji, color: t.logo_color, managed: t.managers.length > 0 }));
  const fields = { leagueId: league.id, seasonId: league.seasonId };
  return (
    <div className="space-y-4">
      <BroadcastTitle kicker={draftCopy.kicker} title={league.name} />
      <DraftRoom
        leagueId={league.id}
        seasonId={league.seasonId}
        draftId={draft.id}
        myTeamId={league.myTeamId}
        isAdmin={league.isAdmin}
        teams={teams}
        teamOrder={draft.teamOrder}
        rounds={draft.rounds}
        type={draft.type}
        snapshot={{ ...draft.clock, botSeconds: 2, picks: draft.picks }}
        available={available}
        queue={queue}
        byes={byes}
        slots={league.settings.roster.slots}
        limits={league.settings.roster.positionLimits}
        adminControls={
          league.isAdmin ? (
            <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
              {draft.clock.status === "live" ? (
                <ActionButton action={pauseDraft} fields={fields} label={draftCopy.room.pause} variant="ghost" />
              ) : (
                <ActionButton action={resumeDraft} fields={fields} label={draftCopy.room.resume} variant="primary" />
              )}
              {draft.picks.length > 0 ? <ActionButton action={undoPick} fields={fields} label={draftCopy.room.undo} variant="ghost" confirmText={draftCopy.room.undoConfirm} /> : null}
            </div>
          ) : null
        }
      />
    </div>
  );
}

async function Lobby({ league, draft, timeZone }: { league: LeagueDetail; draft: DraftInfo | null; timeZone: string }) {
  const s = league.settings.draft;
  // From settings, not the stored draft: rounds are recalculated when the draft starts.
  const rounds = rosterSize(league.settings.roster.slots);
  const order = draft?.teamOrder.length ? draft.teamOrder : league.teams.map((t) => t.id);
  const auto = new Set(draft?.clock.autoTeams ?? []);
  const startsAt = draft?.clock.startsAt ?? null;
  const range = startWeekRange(league.settings, await leagueCurrentWeek(league.seasonId));
  const fields = { leagueId: league.id, seasonId: league.seasonId };
  // Rough length: humans use about half their clock, bots take ~2s.
  const humans = league.teams.filter((t) => t.managers.length > 0 && !auto.has(t.id)).length;
  const bots = league.teams.length - humans;
  const minutes = Math.max(1, Math.round((rounds * (humans * Math.min(s.pickSeconds, 90) * 0.5 + bots * 2)) / 60));
  const when = (iso: string) =>
    new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(iso));

  return (
    <div className="space-y-5">
      <BroadcastTitle kicker={draftCopy.kicker} title={draftCopy.lobby.title} />

      <Card className="space-y-3 p-4">
        <p className="chyron text-gold">{startsAt ? fill(draftCopy.lobby.startsAt, { when: when(startsAt) }) : draftCopy.lobby.notScheduled}</p>
        <p className="headline text-3xl">{fill(draftCopy.length, { rounds: String(rounds), minutes: String(minutes) })}</p>
        <p className="text-sm text-muted">
          {fill(draftCopy.lobby.format, {
            type: s.type === "snake" ? draftCopy.lobby.snake : draftCopy.lobby.linear,
            rounds: String(rounds),
            seconds: String(s.pickSeconds),
            mode: s.mode === "live" ? draftCopy.lobby.live : draftCopy.lobby.offline,
          })}
          {league.isAdmin ? (
            <>
              {" · "}
              <Link href={`/leagues/${league.id}/settings`} className="font-semibold text-accent">
                {draftCopy.lobby.changeSettings}
              </Link>
            </>
          ) : null}
        </p>
        {league.isAdmin ? <BenchSizeForm key={league.settings.roster.slots.BENCH} leagueId={league.id} roster={league.settings.roster} /> : null}
        {startsAt ? <p className="text-xs text-faint">{draftCopy.lobby.startsSoon}</p> : null}
        {league.isAdmin ? <DraftTimeForm leagueId={league.id} seasonId={league.seasonId} current={startsAt} /> : <p className="text-sm text-muted">{draftCopy.lobby.waiting}</p>}
      </Card>

      {range.first > range.last ? (
        <p className="rounded-2xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-warning">{draftCopy.lobby.lateSeason}</p>
      ) : null}

      <Card className="space-y-3 p-4">
        <div className="flex items-baseline justify-between gap-2">
          <CardTitle>{draftCopy.lobby.order}</CardTitle>
          {league.isAdmin ? <ActionButton action={moveDraftOrder} fields={{ ...fields, dir: "shuffle" }} label={draftCopy.lobby.randomize} variant="ghost" /> : null}
        </div>
        <ol className="divide-y divide-line rounded-2xl border border-line">
          {order.map((id, i) => {
            const t = league.teams.find((x) => x.id === id);
            if (!t) return null;
            const managed = t.managers.length > 0;
            const canToggle = managed && (league.isAdmin || t.id === league.myTeamId);
            return (
              <li key={id} className={cn("space-y-1.5 px-3 py-2", t.id === league.myTeamId && "bg-accent/5")}>
                <div className="flex items-center gap-2">
                  <span className="score w-5 text-center text-lg text-faint">{i + 1}</span>
                  <TeamLogo emoji={t.logo_emoji} color={t.logo_color} size={28} className="rounded-lg" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{t.name}</span>
                    <span className="block truncate text-[11px] text-muted">{managed ? t.managers.map((m) => m.display_name).join(", ") : draftCopy.lobby.noManager}</span>
                  </span>
                  {auto.has(t.id) || !managed ? <span className="shrink-0 rounded-sm bg-gold/15 px-2 py-0.5 text-[10px] font-bold uppercase text-gold">{draftCopy.lobby.autopilot}</span> : null}
                </div>
                {canToggle || league.isAdmin ? (
                  <div className="flex items-center justify-end gap-1 pl-7">
                    {canToggle ? (
                      <ActionButton
                        action={setAutopilot}
                        fields={{ leagueId: league.id, teamId: t.id, on: auto.has(t.id) ? "0" : "1" }}
                        label={`${draftCopy.lobby.autopilot}: ${auto.has(t.id) ? draftCopy.lobby.autopilotOn : draftCopy.lobby.autopilotOff}`}
                        variant="ghost"
                      />
                    ) : null}
                    {league.isAdmin && i > 0 ? (
                      <ActionButton action={moveDraftOrder} fields={{ ...fields, dir: "up", teamId: t.id, order: order.join(",") }} label="↑" variant="ghost" className="px-2" />
                    ) : null}
                    {league.isAdmin && i < order.length - 1 ? (
                      <ActionButton action={moveDraftOrder} fields={{ ...fields, dir: "down", teamId: t.id, order: order.join(",") }} label="↓" variant="ghost" className="px-2" />
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
        <p className="text-xs text-faint">{draftCopy.lobby.autopilotHint}</p>
      </Card>

      {league.isAdmin ? (
        <ActionButton action={startDraft} fields={fields} label={draftCopy.lobby.start} variant="primary" size="lg" className="w-full" confirmText={draftCopy.lobby.startConfirm} />
      ) : null}
    </div>
  );
}

function Recap({ league, draft }: { league: LeagueDetail; draft: DraftInfo | null }) {
  const picks = draft?.picks ?? [];
  const ranked = picks.filter((p) => p.rank !== null && p.rank < 1000);
  const value = ranked.reduce<DraftPick | null>((best, p) => (p.overall - p.rank! > (best ? best.overall - best.rank! : 0) ? p : best), null);
  const bold = ranked.reduce<DraftPick | null>((best, p) => (p.rank! - p.overall > (best ? best.rank! - best.overall : 0) ? p : best), null);
  const team = (id: string) => league.teams.find((t) => t.id === id);
  const grades = picks.length ? draftGrades(picks.map((p) => ({ teamId: p.teamId, overall: p.overall, value: p.value }))) : [];
  const gradeOf = new Map(grades.map((g) => [g.teamId, g]));
  return (
    <div className="space-y-5">
      {picks.length > 0 ? <Confetti /> : null}
      <BroadcastTitle kicker={draftCopy.kicker} title={draftCopy.recap.title} />
      <p className="text-sm text-muted">{draftCopy.recap.done}</p>
      {league.phase === "drafting" ? (
        <Card className="space-y-3 p-4">
          <p className="text-sm">{draftCopy.recap.nextSteps}</p>
          <Link href={`/leagues/${league.id}`} className={buttonClasses("primary", "md", "w-full")}>
            {draftCopy.recap.toLeague}
          </Link>
        </Card>
      ) : null}
      {value || bold ? (
        <div className="grid grid-cols-2 gap-3">
          {[
            { label: draftCopy.recap.bestValue, p: value, tone: "text-success" },
            { label: draftCopy.recap.boldest, p: bold, tone: "text-gold" },
          ].map(({ label, p, tone }) =>
            p ? (
              <Card key={label} className="space-y-1 p-3">
                <p className={cn("chyron", tone)}>{label}</p>
                <PlayerPhoto id={p.playerId} name={p.name} team={p.team} position={p.position} size={48} />
                <p className="font-display text-lg font-semibold uppercase leading-tight">{p.name}</p>
                <p className="text-xs text-muted">
                  {team(p.teamId)?.name} · {fill(draftCopy.recap.valueLine, { player: "", overall: String(p.overall), rank: String(p.rank) }).trim()}
                </p>
              </Card>
            ) : null,
          )}
        </div>
      ) : null}
      {grades.length ? (
        <section className="space-y-2">
          <div className="flex items-center justify-between gap-3">
            <h2 className="headline text-3xl">{draftCopy.recap.grades}</h2>
            {draft?.clock.status === "complete" ? <ShareButton href={`/api/share/${league.id}/draft`} filename="draft-grades.png" label="Share" /> : null}
          </div>
          <p className="text-xs text-faint">{draftCopy.recap.gradesHint}</p>
          <ol className="divide-y divide-line border border-line">
            {grades.map((g) => {
              const t = team(g.teamId);
              if (!t) return null;
              return (
                <li key={g.teamId} className={cn("flex items-center gap-3 px-3 py-2.5", t.id === league.myTeamId && "bg-accent/10")}>
                  <GradeBadge grade={g.grade} />
                  <TeamLogo emoji={t.logo_emoji} color={t.logo_color} size={28} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-display text-lg font-extrabold uppercase leading-tight">{t.name}</span>
                    <span className="block truncate text-xs text-muted">{draftCopy.recap.gradeLines[g.grade[0] as keyof typeof draftCopy.recap.gradeLines]}</span>
                  </span>
                  <span className={cn("font-mono text-xs font-bold", g.overExpected >= 0 ? "text-success" : "text-danger")}>
                    {g.overExpected >= 0 ? "+" : ""}
                    {g.overExpected.toFixed(1)}
                  </span>
                </li>
              );
            })}
          </ol>
        </section>
      ) : null}
      <section className="space-y-3">
        <h2 className="chyron text-muted">{draftCopy.recap.byTeam}</h2>
        {league.teams.map((t) => {
          const mine = picks.filter((p) => p.teamId === t.id);
          if (mine.length === 0) return null;
          return (
            <Card key={t.id} className="space-y-2 p-4">
              <p className="flex items-center gap-2 font-semibold">
                <TeamLogo emoji={t.logo_emoji} color={t.logo_color} size={24} />
                <span className="flex-1">{t.name}</span>
                {gradeOf.get(t.id) ? <Tag tone="muted">{gradeOf.get(t.id)!.grade}</Tag> : null}
              </p>
              <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                {mine.map((p) => (
                  <li key={p.overall} className="flex items-center gap-2 text-sm">
                    <span className="score w-6 text-right text-xs text-faint">{p.overall}</span>
                    <PlayerPhoto id={p.playerId} name={p.name} team={p.team} position={p.position} size={24} badge={false} />
                    <PositionBadge position={p.position} className="h-[18px] min-w-0 px-1 text-[10px]" />
                    <span className="truncate">{p.name}</span>
                  </li>
                ))}
              </ul>
            </Card>
          );
        })}
      </section>
    </div>
  );
}

function GradeBadge({ grade }: { grade: Grade }) {
  const tone = grade.startsWith("A") ? "bg-accent text-accent-contrast" : grade.startsWith("B") ? "bg-text text-bg" : grade.startsWith("C") ? "bg-surface-3 text-text" : "bg-danger text-white";
  return <span className={cn("score flex h-10 w-12 shrink-0 items-center justify-center text-2xl", tone)}>{grade}</span>;
}
