import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { fill } from "@/copy/en";
import { txCopy } from "@/copy/transactions";
import { requireOnboardedUser } from "@/server/auth";
import { getLeague } from "@/server/leagues";
import { leagueCurrentWeek } from "@/server/matchups";
import { getTrade, movesOpen, teamRosters } from "@/server/transactions";
import { BroadcastTitle } from "@/components/broadcast/broadcast-title";
import { TeamLogo } from "@/components/leagues/team-logo";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { TradeBuilder } from "@/components/transactions/trade-builder";

export const metadata: Metadata = { title: "New trade" };

export default function NewTradePage({ params, searchParams }: PageProps<"/leagues/[leagueId]/trades/new">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewTrade params={params} searchParams={searchParams} />
    </Suspense>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

async function NewTrade({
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
  const me = league.teams.find((t) => t.id === league.myTeamId);
  const back = (
    <Link href={`/leagues/${league.id}/trades`} className="block text-center text-sm font-semibold text-accent">
      ← {txCopy.trades.title}
    </Link>
  );
  const deadline = league.settings.trades.deadlineWeek;
  const pastDeadline = deadline !== null && (await leagueCurrentWeek(league.seasonId)) > deadline;
  if (!me || !movesOpen(league) || pastDeadline) {
    return (
      <div className="space-y-5">
        <BroadcastTitle kicker={txCopy.trades.kicker} title={txCopy.trades.builder.title} />
        <p className="rounded-2xl border border-line bg-surface-2/60 px-4 py-3 text-sm text-muted">{!me ? txCopy.players.noTeam : pastDeadline ? txCopy.trades.deadlinePassed : txCopy.trades.notOpen}</p>
        {back}
      </div>
    );
  }

  const other = league.teams.find((t) => t.id === one(sp.with) && t.id !== me.id);
  if (!other) {
    return (
      <div className="space-y-5">
        <BroadcastTitle kicker={txCopy.trades.kicker} title={txCopy.trades.builder.pickTeam} />
        <ul className="divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface/90 sheen">
          {league.teams
            .filter((t) => t.id !== me.id)
            .map((t) => (
              <li key={t.id}>
                <Link href={`/leagues/${league.id}/trades/new?with=${t.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
                  <TeamLogo emoji={t.logo_emoji} color={t.logo_color} size={32} />
                  <span className="min-w-0 flex-1 truncate font-semibold">{t.name}</span>
                  <span className="text-sm text-faint">{t.managers.map((m) => m.display_name).filter(Boolean).join(", ")}</span>
                </Link>
              </li>
            ))}
        </ul>
        {back}
      </div>
    );
  }

  // Countering: start from the offer, flipped to this side.
  const counterId = one(sp.counter);
  const parent = counterId ? await getTrade(counterId) : null;
  const counter = parent && parent.status === "proposed" && parent.receiverTeamId === me.id && parent.proposerTeamId === other.id ? parent : null;
  const rosters = await teamRosters(league, [me.id, other.id]);
  const getParam = one(sp.get);
  const initialGet = counter ? counter.items.filter((i) => i.fromTeamId === other.id).map((i) => i.playerId) : getParam ? [getParam] : [];
  const initialGive = counter ? counter.items.filter((i) => i.fromTeamId === me.id).map((i) => i.playerId) : [];

  return (
    <div className="space-y-5">
      <BroadcastTitle kicker={txCopy.trades.kicker} title={txCopy.trades.builder.title} />
      {counter ? <p className="chyron text-gold">{fill(txCopy.trades.builder.counterOf, { team: other.name })}</p> : null}
      <TradeBuilder
        leagueId={league.id}
        myTeam={{ id: me.id, name: me.name }}
        theirTeam={{ id: other.id, name: other.name }}
        myRoster={rosters.get(me.id) ?? []}
        theirRoster={rosters.get(other.id) ?? []}
        initialGive={initialGive}
        initialGet={initialGet}
        parentId={counter?.id}
      />
      {back}
    </div>
  );
}
