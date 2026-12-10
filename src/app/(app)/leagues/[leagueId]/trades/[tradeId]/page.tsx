import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import type { Metadata } from "next";
import { txCopy } from "@/copy/transactions";
import { requireOnboardedUser } from "@/server/auth";
import { getLeague } from "@/server/leagues";
import { getTrade } from "@/server/transactions";
import { tradeReceipts } from "@/server/insights";
import { BroadcastTitle } from "@/components/broadcast/broadcast-title";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { TradeCard } from "@/components/transactions/trade-card";

export const metadata: Metadata = { title: "Trade" };

export default function TradePage({ params, searchParams }: PageProps<"/leagues/[leagueId]/trades/[tradeId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Trade params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Trade({
  params,
  searchParams,
}: {
  params: Promise<{ leagueId: string; tradeId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { leagueId, tradeId } = await params;
  const done = (await searchParams).done;
  const flash = typeof done === "string" && done in txCopy.trades.result ? txCopy.trades.result[done as keyof typeof txCopy.trades.result] : null;
  const user = await requireOnboardedUser();
  const league = await getLeague(leagueId, user);
  const trade = await getTrade(tradeId);
  // RLS hides offers between other teams; a trade from another league is a 404 too.
  if (!trade || !league.teams.some((t) => t.id === trade.proposerTeamId)) notFound();
  return (
    <div className="space-y-5">
      <BroadcastTitle kicker={txCopy.trades.kicker} title={txCopy.trades.status[trade.status]} />
      {flash ? (
        <p role="status" className="rise rounded-2xl bg-success/10 px-4 py-3 text-sm font-medium text-success">
          {flash}
        </p>
      ) : null}
      <TradeCard trade={trade} league={league} timeZone={user.profile.time_zone} receipt={(await tradeReceipts(league, [trade])).get(trade.id)} />
      <Link href={`/leagues/${league.id}/trades`} className="block text-center text-sm font-semibold text-accent">
        ← {txCopy.trades.title}
      </Link>
    </div>
  );
}
