import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { fill } from "@/copy/en";
import { txCopy } from "@/copy/transactions";
import { requireOnboardedUser } from "@/server/auth";
import { getLeague } from "@/server/leagues";
import { leagueCurrentWeek } from "@/server/matchups";
import { listTrades, movesOpen, type TradeRow } from "@/server/transactions";
import { tradeReceipts } from "@/server/insights";
import { BroadcastTitle } from "@/components/broadcast/broadcast-title";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { TradeCard } from "@/components/transactions/trade-card";
import { buttonClasses } from "@/components/ui/button";

export const metadata: Metadata = { title: "Trades" };

export default function TradesPage({ params, searchParams }: PageProps<"/leagues/[leagueId]/trades">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Trades params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Trades({
  params,
  searchParams,
}: {
  params: Promise<{ leagueId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { leagueId } = await params;
  const sp = await searchParams;
  const sent = typeof sp.sent === "string" ? sp.sent : null;
  const user = await requireOnboardedUser();
  const league = await getLeague(leagueId, user);
  const [trades, week] = await Promise.all([listTrades(league.seasonId), leagueCurrentWeek(league.seasonId)]);
  const receipts = await tradeReceipts(league, trades.slice(0, 30));
  const me = league.myTeamId;
  const open = movesOpen(league);
  const deadline = league.settings.trades.deadlineWeek;
  const pastDeadline = deadline !== null && week > deadline;

  const groups: Array<{ title: string; rows: TradeRow[] }> = [
    { title: txCopy.trades.toYou, rows: trades.filter((t) => t.status === "proposed" && t.receiverTeamId === me) },
    { title: txCopy.trades.fromYou, rows: trades.filter((t) => t.status === "proposed" && t.proposerTeamId === me) },
    { title: txCopy.trades.inReview, rows: trades.filter((t) => t.status === "in_review") },
    { title: txCopy.trades.recent, rows: trades.filter((t) => t.status !== "proposed" && t.status !== "in_review").slice(0, 15) },
  ];

  return (
    <div className="space-y-5">
      <BroadcastTitle
        kicker={txCopy.trades.kicker}
        title={txCopy.trades.title}
        right={
          open && me && !pastDeadline ? (
            <Link href={`/leagues/${league.id}/trades/new`} className={buttonClasses("primary", "sm")}>
              {txCopy.trades.new}
            </Link>
          ) : null
        }
      />
      {!open ? (
        <p className="rounded-2xl border border-line bg-surface-2/60 px-4 py-3 text-sm text-muted">{txCopy.trades.notOpen}</p>
      ) : pastDeadline ? (
        <p className="rounded-2xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm font-medium text-warning">{txCopy.trades.deadlinePassed}</p>
      ) : deadline !== null ? (
        <p className="chyron text-muted">{fill(txCopy.trades.deadline, { week: String(deadline) })}</p>
      ) : null}
      {sent ? <p role="status" className="rounded-2xl bg-success/10 px-4 py-3 text-sm font-medium text-success">{txCopy.trades.result.proposed}</p> : null}

      {trades.length === 0 ? (
        <p className="rounded-[var(--radius-card)] border border-dashed border-line px-5 py-10 text-center text-muted">{txCopy.trades.none}</p>
      ) : (
        groups
          .filter((g) => g.rows.length > 0)
          .map((g) => (
            <section key={g.title} className="space-y-3">
              <h2 className="chyron text-muted">{g.title}</h2>
              {g.rows.map((t) => (
                <TradeCard key={t.id} trade={t} league={league} timeZone={user.profile.time_zone} highlight={t.id === sent} receipt={receipts.get(t.id)} />
              ))}
            </section>
          ))
      )}
    </div>
  );
}
