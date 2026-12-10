import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { fill } from "@/copy/en";
import { playerCopy } from "@/copy/players";
import { txCopy } from "@/copy/transactions";
import { POSITIONS } from "@/domain/settings/schema";
import { cn } from "@/lib/cn";
import { requireOnboardedUser } from "@/server/auth";
import { getLeague } from "@/server/leagues";
import { leagueCurrentWeek } from "@/server/matchups";
import { PLAYER_SORTS, type PlayerSort } from "@/server/players";
import { leaguePool, movesOpen, playerName, nextWaiverRun, POOL_STATUSES, teamClaims, teamRosters, type PoolStatus } from "@/server/transactions";
import { addPlayer, cancelClaim, dropPlayer, moveClaim, resetWaiverOrder, runWaiversNow, submitClaim } from "@/server/actions/transactions";
import { BroadcastTitle } from "@/components/broadcast/broadcast-title";
import { ActionButton } from "@/components/leagues/action-form";
import { TeamLogo } from "@/components/leagues/team-logo";
import { PlayerRow } from "@/components/players/player-row";
import { rowNumbers } from "@/components/players/row-numbers";
import { GradeChip, RowTags } from "@/components/insights/row-tags";
import { rowInsights } from "@/server/insights";
import { flavorForReception } from "@/domain/rankings";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { MoveForm } from "@/components/transactions/move-form";
import { Card, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = { title: "Players" };

export default function LeaguePlayersPage({ params, searchParams }: PageProps<"/leagues/[leagueId]/players">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <LeaguePlayers params={params} searchParams={searchParams} />
    </Suspense>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

async function LeaguePlayers({
  params,
  searchParams,
}: {
  params: Promise<{ leagueId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { leagueId } = await params;
  const sp = await searchParams;
  const user = await requireOnboardedUser();
  const league = await getLeague(leagueId, user);

  const q = one(sp.q).slice(0, 40);
  const pos = (POSITIONS as readonly string[]).includes(one(sp.pos)) ? one(sp.pos) : "";
  const status: PoolStatus = (POOL_STATUSES as readonly string[]).includes(one(sp.status)) ? (one(sp.status) as PoolStatus) : "available";
  const sort: PlayerSort = (PLAYER_SORTS as readonly string[]).includes(one(sp.sort)) ? (one(sp.sort) as PlayerSort) : "projected";
  const page = Math.min(20, Math.max(0, Number(one(sp.page)) || 0));

  const open = movesOpen(league);
  const deadline = league.settings.trades.deadlineWeek;
  const myTeamId = league.myTeamId;
  const myTeam = league.teams.find((t) => t.id === myTeamId) ?? null;
  const faab = league.settings.waivers.type === "faab";
  const limit = Object.values(league.settings.roster.slots).reduce((n, v) => n + v, 0);

  const [{ players, total }, rosters, claims, nextRun, week] = await Promise.all([
    leaguePool(league.seasonId, { q, position: pos, status, sort, page }),
    teamRosters(league, myTeamId ? [myTeamId] : []),
    myTeamId && open ? teamClaims(myTeamId) : Promise.resolve(null),
    open ? nextWaiverRun(league) : Promise.resolve(null),
    leagueCurrentWeek(league.seasonId),
  ]);
  const insights = await rowInsights(players, league.season, week, flavorForReception(league.settings.scoring.points.rec));
  const tradesOpen = deadline === null || week <= deadline;
  const myRoster = myTeamId ? (rosters.get(myTeamId) ?? []) : [];
  const rosterFull = myRoster.length >= limit;
  const dropChoices = myRoster.map((p) => ({ id: p.id, name: p.name, position: p.position }));

  const tz = user.profile.time_zone;
  const when = (iso: string) =>
    new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
  const teamName = (id: string) => league.teams.find((t) => t.id === id)?.name ?? "";

  const base = `/leagues/${league.id}/players`;
  const href = (patch: Record<string, string | number>) => {
    const next = new URLSearchParams({ ...(q && { q }), ...(pos && { pos }), ...(status !== "available" && { status }), ...(sort !== "projected" && { sort }) });
    for (const [k, v] of Object.entries(patch)) {
      if (v === "" || v === 0 || (k === "sort" && v === "projected") || (k === "status" && v === "available")) next.delete(k);
      else next.set(k, String(v));
    }
    const s = next.toString();
    return `${base}${s ? `?${s}` : ""}`;
  };
  const here = href({});
  // Confirmation after a move (the row may have left this list).
  const done = one(sp.done);
  const flashPlayer = ["add", "claim", "drop"].includes(done) && /^[A-Za-z0-9_-]{1,32}$/.test(one(sp.p)) ? await playerName(one(sp.p)) : null;
  const flash = flashPlayer
    ? fill(done === "add" ? txCopy.players.added : done === "drop" ? txCopy.players.dropped : txCopy.players.claimed, { player: flashPlayer })
    : null;
  const chip = (active: boolean) =>
    cn("inline-flex h-9 items-center whitespace-nowrap rounded-sm px-4 text-sm font-semibold transition", active ? "bg-text text-bg" : "bg-surface-2 text-muted hover:text-text");

  return (
    <div className="space-y-5">
      <BroadcastTitle
        kicker={txCopy.players.kicker}
        title={txCopy.players.title}
        right={
          myTeam ? (
            <span className={cn("rounded-sm px-3 py-1 text-xs font-bold", rosterFull ? "bg-warning/15 text-warning" : "bg-surface-2 text-muted")}>
              {fill(txCopy.players.rosterCount, { count: String(myRoster.length), limit: String(limit) })}
            </span>
          ) : null
        }
      />

      {flash ? (
        <p role="status" className="rise rounded-2xl bg-success/10 px-4 py-3 text-sm font-medium text-success">
          {flash}
        </p>
      ) : null}
      {!open ? (
        <p className="rounded-2xl border border-line bg-surface-2/60 px-4 py-3 text-sm text-muted">{txCopy.players.notOpen}</p>
      ) : !myTeam ? (
        <p className="rounded-2xl border border-line bg-surface-2/60 px-4 py-3 text-sm text-muted">{txCopy.players.noTeam}</p>
      ) : null}

      {myTeam && claims ? (
        <Card className="space-y-3 p-4">
          <div className="flex items-baseline justify-between gap-2">
            <CardTitle>{txCopy.claims.title}</CardTitle>
            <span className="text-xs text-muted">
              {faab
                ? fill(txCopy.claims.coins, { coins: String(myTeam.waiver_coins_remaining) })
                : fill(txCopy.claims.priority, { n: String(myTeam.waiver_priority), teams: String(league.teams.length) })}
            </span>
          </div>
          {nextRun ? <p className="chyron text-gold">{fill(txCopy.claims.runs, { when: when(nextRun) })}</p> : null}
          {claims.pending.length === 0 ? (
            <p className="text-sm text-muted">{txCopy.claims.none}</p>
          ) : (
            <ol className="divide-y divide-line rounded-2xl border border-line">
              {claims.pending.map((c, i) => (
                <li key={c.id} className="flex items-center gap-2 px-3 py-2">
                  <span className="score w-5 text-center text-lg text-faint">{i + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">
                      {c.position} · {c.playerName}
                    </span>
                    <span className="block truncate text-xs text-muted">
                      {[faab ? fill(txCopy.claims.bidOf, { coins: String(c.bid) }) : null, c.dropName ? fill(txCopy.claims.dropping, { player: c.dropName }) : null]
                        .filter(Boolean)
                        .join(" · ") || " "}
                    </span>
                  </span>
                  <div className="flex items-center gap-1">
                    {i > 0 ? (
                      <ActionButton action={moveClaim} fields={{ leagueId: league.id, teamId: myTeam.id, claimId: c.id, dir: "up" }} label="↑" variant="ghost" className="px-2" />
                    ) : null}
                    {i < claims.pending.length - 1 ? (
                      <ActionButton action={moveClaim} fields={{ leagueId: league.id, teamId: myTeam.id, claimId: c.id, dir: "down" }} label="↓" variant="ghost" className="px-2" />
                    ) : null}
                    <ActionButton action={cancelClaim} fields={{ leagueId: league.id, claimId: c.id }} label={txCopy.claims.cancel} variant="ghost" />
                  </div>
                </li>
              ))}
            </ol>
          )}
          {claims.recent.length > 0 ? (
            <details className="text-sm">
              <summary className="cursor-pointer text-xs font-semibold text-accent">{txCopy.claims.history}</summary>
              <ul className="mt-2 space-y-1">
                {claims.recent.map((c) => (
                  <li key={c.id} className="flex justify-between gap-2 text-xs">
                    <span className="truncate">{c.playerName}</span>
                    <span className={cn("shrink-0 font-semibold", c.status === "won" ? "text-success" : "text-muted")} title={c.result ?? undefined}>
                      {txCopy.claims.status[c.status as keyof typeof txCopy.claims.status]}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </Card>
      ) : null}

      <form action={base} className="flex gap-2">
        {pos ? <input type="hidden" name="pos" value={pos} /> : null}
        {status !== "available" ? <input type="hidden" name="status" value={status} /> : null}
        {sort !== "projected" ? <input type="hidden" name="sort" value={sort} /> : null}
        <input
          name="q"
          type="search"
          defaultValue={q}
          placeholder={playerCopy.search}
          aria-label={playerCopy.search}
          className="h-11 min-w-0 flex-1 rounded-2xl border border-line bg-surface-2 px-4 text-[16px] outline-none focus:border-accent"
        />
        <button type="submit" className="sr-only">
          {playerCopy.search}
        </button>
      </form>

      <nav aria-label="Availability" className="-mx-5 overflow-x-auto px-5 [scrollbar-width:none]">
        <ul className="flex gap-2">
          {POOL_STATUSES.map((s) => (
            <li key={s}>
              <Link href={href({ status: s, page: 0 })} aria-current={status === s ? "page" : undefined} className={chip(status === s)}>
                {txCopy.players.status[s as keyof typeof txCopy.players.status]}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <nav aria-label="Positions" className="-mx-5 overflow-x-auto px-5 [scrollbar-width:none]">
        <ul className="flex gap-2">
          {["", ...POSITIONS].map((p) => (
            <li key={p || "all"}>
              <Link href={href({ pos: p, page: 0 })} aria-current={pos === p ? "page" : undefined} className={chip(pos === p)}>
                {p === "" ? playerCopy.allPositions : p === "DST" ? "D/ST" : p}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <nav aria-label="Sort" className="flex w-fit rounded-sm bg-surface-2 p-1">
        {(["projected", "points", "rank"] as const).map((s) => (
          <Link
            key={s}
            href={href({ sort: s, page: 0 })}
            aria-current={sort === s ? "true" : undefined}
            className={cn("rounded-sm px-3 py-1.5 text-xs font-bold uppercase tracking-wide", sort === s ? "bg-accent text-accent-contrast" : "text-muted")}
          >
            {playerCopy.sort[s]}
          </Link>
        ))}
      </nav>

      {players.length === 0 ? (
        <p className="rounded-[var(--radius-card)] border border-dashed border-line px-5 py-10 text-center text-muted">{txCopy.players.empty}</p>
      ) : (
        <>
          <ul className="divide-y divide-line rounded-[var(--radius-card)] border border-line bg-surface/90 sheen">
            {players.map((p) => {
              const n = rowNumbers(p, sort, league.settings.scoring, { showTeam: false, bye: insights.get(p.id)?.bye });
              const owner = p.owner_team_id;
              const ownerLabel = owner
                ? owner === myTeamId
                  ? txCopy.players.mine
                  : teamName(owner)
                : p.waiver_clears_at
                  ? fill(txCopy.players.onWaivers, { when: when(p.waiver_clears_at) })
                  : txCopy.players.free;
              let action = null;
              if (open && myTeam) {
                if (owner === myTeam.id) {
                  action = (
                    <ActionButton
                      action={dropPlayer}
                      fields={{ leagueId: league.id, teamId: myTeam.id, playerId: p.id, back: here }}
                      label={txCopy.players.drop}
                      variant="ghost"
                      confirmText={fill(txCopy.players.confirmDrop, { player: p.full_name })}
                    />
                  );
                } else if (owner && tradesOpen) {
                  action = (
                    <Link
                      href={`/leagues/${league.id}/trades/new?with=${owner}&get=${encodeURIComponent(p.id)}`}
                      className="inline-flex h-8 items-center rounded-sm bg-surface-2 px-3 text-xs font-bold uppercase tracking-wide text-muted hover:text-text"
                    >
                      {txCopy.players.trade}
                    </Link>
                  );
                } else {
                  action = (
                    <MoveForm
                      action={p.waiver_clears_at ? submitClaim : addPlayer}
                      kind={p.waiver_clears_at ? "claim" : "add"}
                      leagueId={league.id}
                      teamId={myTeam.id}
                      playerId={p.id}
                      playerName={p.full_name}
                      roster={dropChoices}
                      rosterFull={rosterFull}
                      coins={faab ? myTeam.waiver_coins_remaining : null}
                      back={here}
                    />
                  );
                }
              }
              return (
                <PlayerRow
                  key={p.id}
                  id={p.id}
                  name={p.full_name}
                  position={p.position}
                  team={p.team}
                  injuryStatus={p.injury_status}
                  tags={<RowTags insight={insights.get(p.id)} />}
                  detail={
                    <>
                      <GradeChip insight={insights.get(p.id)} />
                      <span className={cn(owner === myTeamId && owner ? "text-accent" : p.waiver_clears_at && !owner ? "text-gold" : undefined)}>{ownerLabel}</span>
                      {" · "}
                      {n.detail}
                    </>
                  }
                  value={n.value}
                  valueLabel={n.label}
                  sub={n.sub}
                  action={action}
                />
              );
            })}
          </ul>
          {players.length < total ? (
            <Link href={href({ page: page + 1 })} scroll={false} className="block rounded-2xl bg-surface-2 py-3 text-center text-sm font-semibold text-accent">
              {playerCopy.more}
            </Link>
          ) : null}
        </>
      )}

      {open && league.isAdmin ? (
        <Card className="space-y-3 p-4">
          <CardTitle>{txCopy.commish.title}</CardTitle>
          <p className="text-xs text-muted">{txCopy.commish.runNowHint}</p>
          <ActionButton action={runWaiversNow} fields={{ leagueId: league.id, seasonId: league.seasonId }} label={txCopy.commish.runNow} showSuccess />
          {!faab ? (
            <>
              <p className="text-xs text-muted">{txCopy.commish.resetHint}</p>
              <ActionButton action={resetWaiverOrder} fields={{ leagueId: league.id }} label={txCopy.commish.resetOrder} showSuccess />
            </>
          ) : null}
          <ol className="grid grid-cols-2 gap-1 text-xs text-muted">
            {[...league.teams]
              .sort((a, b) => a.waiver_priority - b.waiver_priority)
              .map((t) => (
                <li key={t.id} className="flex items-center gap-1.5 truncate">
                  <span className="score w-4 text-right text-faint">{t.waiver_priority}</span>
                  <TeamLogo emoji={t.logo_emoji} color={t.logo_color} size={18} className="rounded-md" />
                  <span className="truncate">{t.name}</span>
                  {faab ? <span className="ml-auto text-faint">{t.waiver_coins_remaining}</span> : null}
                </li>
              ))}
          </ol>
        </Card>
      ) : null}
    </div>
  );
}
