import Link from "next/link";
import { fill } from "@/copy/en";
import { txCopy } from "@/copy/transactions";
import { cn } from "@/lib/cn";
import type { LeagueDetail } from "@/server/leagues";
import type { TradeRow } from "@/server/transactions";
import { cancelTrade, respondTrade, reviewTrade, voteTrade } from "@/server/actions/transactions";
import { ActionButton } from "@/components/leagues/action-form";
import { TeamLogo } from "@/components/leagues/team-logo";
import { PlayerPhoto } from "@/components/media/player-photo";
import type { TradeReceipt } from "@/server/insights";

const STATUS_TONE: Record<TradeRow["status"], string> = {
  proposed: "bg-info/15 text-info",
  in_review: "bg-gold/15 text-gold",
  completed: "bg-success/15 text-success",
  rejected: "bg-surface-3 text-muted",
  cancelled: "bg-surface-3 text-muted",
  countered: "bg-surface-3 text-muted",
  vetoed: "bg-live/15 text-live",
  failed: "bg-danger/15 text-danger",
};

/** One trade: both sides, its status, and the buttons this viewer can use. */
export function TradeCard({
  trade,
  league,
  timeZone,
  highlight = false,
  receipt,
}: {
  trade: TradeRow;
  league: LeagueDetail;
  timeZone: string;
  highlight?: boolean;
  /** Grades and points since, for completed trades. */
  receipt?: TradeReceipt;
}) {
  const team = (id: string) => league.teams.find((t) => t.id === id);
  const proposer = team(trade.proposerTeamId);
  const receiver = team(trade.receiverTeamId);
  const me = league.myTeamId;
  const party = me === trade.proposerTeamId || me === trade.receiverTeamId;
  const fields = { leagueId: league.id, tradeId: trade.id };
  const when = (iso: string) =>
    new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
  const vetoMode = league.settings.trades.vetoMode;
  const needed = league.settings.trades.vetoVotesRequired;
  const deferred = trade.deferred;

  // Each side lists what that team receives (the other team's players).
  const sides = [
    { team: proposer, gets: trade.items.filter((i) => i.fromTeamId === trade.receiverTeamId) },
    { team: receiver, gets: trade.items.filter((i) => i.fromTeamId === trade.proposerTeamId) },
  ];

  return (
    <article
      id={`trade-${trade.id}`}
      className={cn("space-y-3 rounded-[var(--radius-card)] border bg-surface/90 p-4 sheen", highlight ? "border-accent" : "border-line")}
    >
      <header className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className={cn("rounded-sm px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider", STATUS_TONE[trade.status])}>
            {txCopy.trades.status[trade.status]}
          </span>
          <time dateTime={trade.createdAt} className="text-[11px] text-faint">
            {new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric" }).format(new Date(trade.createdAt))}
          </time>
        </div>
        <Link href={`/leagues/${league.id}/trades/${trade.id}`} className="flex min-w-0 items-center gap-2 text-sm font-semibold">
          {proposer ? <TeamLogo emoji={proposer.logo_emoji} color={proposer.logo_color} size={24} className="rounded-lg" /> : null}
          <span className="min-w-0 truncate">{proposer?.name}</span>
          <span aria-hidden className="shrink-0 text-faint">
            ⇄
          </span>
          {receiver ? <TeamLogo emoji={receiver.logo_emoji} color={receiver.logo_color} size={24} className="rounded-lg" /> : null}
          <span className="min-w-0 truncate">{receiver?.name}</span>
        </Link>
      </header>

      <div className="grid grid-cols-2 gap-3">
        {sides.map(({ team: t, gets }) => (
          <div key={t?.id ?? "x"} className="flex min-w-0 flex-col rounded-2xl bg-surface-2/70 p-3">
            <div className="mb-2 flex items-start justify-between gap-2">
              <p className="chyron line-clamp-3 min-w-0 break-words text-muted">{fill(txCopy.trades.gives, { team: t?.name ?? "" })}</p>
              {receipt && t ? <GradeBox grade={receipt.grades[t.id]} /> : null}
            </div>
            {gets.length === 0 ? (
              <p className="text-sm text-faint">{txCopy.trades.nothing}</p>
            ) : (
              <ul className="mb-2 space-y-1.5">
                {gets.map((i) => (
                  <li key={i.playerId} className="flex min-w-0 items-center gap-2">
                    <PlayerPhoto id={i.playerId} name={i.name} team={i.team} position={i.position} size={32} badge={false} />
                    <Link href={`/players/${i.playerId}`} className="line-clamp-2 min-w-0 break-words text-sm font-semibold leading-tight hover:underline">
                      {i.name}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {receipt && t && receipt.fromWeek !== null ? (
              <p className="mt-auto border-t border-line pt-2 text-[11px] text-muted">
                {fill(txCopy.trades.since, { week: String(receipt.fromWeek) })}{" "}
                <span className="score text-base text-text">{(receipt.since[t.id] ?? 0).toFixed(1)}</span>
              </p>
            ) : null}
          </div>
        ))}
      </div>
      {receipt ? <p className="text-[11px] text-faint">{txCopy.trades.gradeHint}</p> : null}

      {trade.note ? <p className="rounded-xl border-l-2 border-accent/60 bg-surface-2/50 px-3 py-2 text-sm italic text-muted">“{trade.note}”</p> : null}

      {trade.status === "in_review" ? (
        <p className="text-xs text-muted">
          {deferred
            ? txCopy.trades.deferred
            : fill(vetoMode === "commissioner" ? txCopy.trades.reviewEndsCommish : txCopy.trades.reviewEnds, { when: when(trade.reviewEndsAt ?? trade.createdAt) })}
          {vetoMode === "league_vote" ? ` · ${fill(txCopy.trades.votes, { n: String(trade.voteTeamIds.length), needed: String(needed) })}` : null}
        </p>
      ) : null}
      {trade.status === "failed" && trade.result ? <p className="text-xs text-danger">{trade.result}</p> : null}

      <div className="flex flex-wrap gap-2 empty:hidden">
        {trade.status === "proposed" && me === trade.receiverTeamId ? (
          <>
            <ActionButton action={respondTrade} fields={{ ...fields, accept: "1" }} label={txCopy.trades.accept} variant="primary" showSuccess />
            <ActionButton action={respondTrade} fields={{ ...fields, accept: "0" }} label={txCopy.trades.reject} variant="ghost" />
            <Link
              href={`/leagues/${league.id}/trades/new?with=${trade.proposerTeamId}&counter=${trade.id}`}
              className="inline-flex h-9 items-center rounded-sm bg-surface-2 px-4 text-sm font-semibold text-text"
            >
              {txCopy.trades.counter}
            </Link>
          </>
        ) : null}
        {trade.status === "proposed" && me === trade.proposerTeamId ? (
          <ActionButton action={cancelTrade} fields={fields} label={txCopy.trades.cancel} variant="ghost" />
        ) : null}
        {trade.status === "in_review" && vetoMode === "league_vote" && me && !party ? (
          trade.voteTeamIds.includes(me) ? (
            <span className="text-xs font-semibold text-live">{txCopy.trades.vetoed}</span>
          ) : (
            <ActionButton action={voteTrade} fields={fields} label={txCopy.trades.veto} variant="danger" showSuccess />
          )
        ) : null}
        {trade.status === "in_review" && league.isAdmin && !party ? (
          <>
            <ActionButton action={reviewTrade} fields={{ ...fields, approve: "1" }} label={txCopy.trades.approve} showSuccess />
            <ActionButton action={reviewTrade} fields={{ ...fields, approve: "0" }} label={txCopy.trades.commishVeto} variant="danger" showSuccess />
          </>
        ) : null}
      </div>
    </article>
  );
}

function GradeBox({ grade }: { grade: string | undefined }) {
  if (!grade) return null;
  const tone = grade.startsWith("A") ? "border-accent text-accent" : grade.startsWith("B") ? "border-success/70 text-success" : grade === "C" ? "border-gold/70 text-gold" : "border-danger/70 text-danger";
  return <span className={cn("score shrink-0 border px-1.5 text-lg leading-tight", tone)}>{grade}</span>;
}
