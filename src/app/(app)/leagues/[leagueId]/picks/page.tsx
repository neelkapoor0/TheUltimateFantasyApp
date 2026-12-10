import { Suspense } from "react";
import type { Metadata } from "next";
import { fill } from "@/copy/en";
import { picksCopy as c } from "@/copy/picks";
import type { CardKind } from "@/domain/picks";
import { cn } from "@/lib/cn";
import { requireOnboardedUser } from "@/server/auth";
import { getBranding } from "@/server/branding";
import { getLeague } from "@/server/leagues";
import { coinPicksOn, coinStandings, myPicks, myWallet, syncPicks, weekCards } from "@/server/picks";
import { BroadcastTitle } from "@/components/broadcast/broadcast-title";
import { StatSection } from "@/components/insights/stat-section";
import { PickCard } from "@/components/picks/pick-card";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { Avatar } from "@/components/ui/avatar";
import { Card } from "@/components/ui/card";

export const metadata: Metadata = { title: "Picks" };

/** NFL games shown before "N more" (games you've picked always show). Other sections show in full. */
const SHOWN = 4;

export default function PicksPage({ params }: PageProps<"/leagues/[leagueId]/picks">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Picks params={params} />
    </Suspense>
  );
}

const ORDER: CardKind[] = ["matchup", "top_scorer", "high_score", "duel", "nfl_game"];

async function Picks({ params }: { params: Promise<{ leagueId: string }> }) {
  const { leagueId } = await params;
  const user = await requireOnboardedUser();
  const [league, branding] = await Promise.all([getLeague(leagueId, user), getBranding()]);
  const currency = branding.currencyName;
  const title = <BroadcastTitle kicker={fill(c.kicker, { currency })} title={c.title} />;

  if (!coinPicksOn(league, branding.coinPicksEnabled)) {
    const off = !branding.coinPicksEnabled || !league.settings.fun.coinPicks.enabled;
    return (
      <div className="space-y-4">
        {title}
        <Card className="space-y-1">
          <p className="text-muted">{off ? c.off : c.notYet}</p>
          {off && league.isCommissioner && branding.coinPicksEnabled ? <p className="text-sm text-faint">{c.offAdmin}</p> : null}
        </Card>
      </div>
    );
  }

  const week = await syncPicks(league);
  const [balance, cards, picks, standings] = await Promise.all([
    myWallet(league.seasonId),
    week ? weekCards(league.seasonId, week) : Promise.resolve([]),
    myPicks(league.seasonId, user.id),
    coinStandings(league.seasonId),
  ]);
  const rules = league.settings.fun.coinPicks;
  const mineByCard = new Map(picks.map((p) => [p.cardId, p]));
  const cardIds = new Set(cards.map((x) => x.id));
  const usedThisWeek = picks.filter((p) => cardIds.has(p.cardId)).length;
  const inPlay = picks.filter((p) => p.status === "open").reduce((n, p) => n + p.amount, 0);
  const maxAmount = balance ? Math.floor((balance * rules.maxStakePercent) / 100) : 0;
  const when = (iso: string) =>
    new Intl.DateTimeFormat("en-US", { timeZone: user.profile.time_zone, weekday: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));

  const cardFor = (card: (typeof cards)[number]) => (
    <PickCard
      key={card.id}
      leagueId={league.id}
      card={card}
      mine={mineByCard.get(card.id) ?? null}
      locked={card.locked}
      lockLabel={fill(c.locks, { when: when(card.locksAt) })}
      maxAmount={maxAmount}
      atLimit={usedThisWeek >= rules.maxOpenPicksPerWeek}
      currency={currency}
    />
  );

  const sections = new Map<string, typeof cards>();
  for (const kind of ORDER) {
    const label = c.sections[kind];
    const list = cards.filter((x) => x.kind === kind);
    if (list.length) sections.set(label, [...(sections.get(label) ?? []), ...list]);
  }

  return (
    <div className="space-y-5">
      {title}

      <section className="relative overflow-hidden border-2 border-accent bg-surface">
        <div aria-hidden className="stripes-accent absolute inset-0 opacity-30" />
        <div className="relative flex items-end justify-between gap-3 px-4 py-4">
          <div>
            <p className="chyron text-accent">{fill(c.wallet, { currency })}</p>
            <p className="score text-6xl leading-none">{balance ?? 0}</p>
          </div>
          <div className="space-y-1 text-right text-xs text-muted">
            {inPlay ? <p>{fill(c.inPlay, { n: String(inPlay) })}</p> : null}
            <p>{fill(c.weekCount, { n: String(usedThisWeek), max: String(rules.maxOpenPicksPerWeek) })}</p>
            <p>{fill(c.maxPer, { n: String(maxAmount) })}</p>
          </div>
        </div>
      </section>

      {cards.length === 0 ? (
        <Card>
          <p className="text-muted">{c.noCards}</p>
        </Card>
      ) : (
        [...sections].map(([label, list]) => {
          const shown = list.filter((card, i) => card.kind !== "nfl_game" || i < SHOWN || mineByCard.has(card.id));
          const rest = list.filter((card) => !shown.includes(card));
          return (
            <section key={label} className="space-y-2">
              <h2 className="chyron flex items-center gap-1.5 text-faint">
                <span aria-hidden>{"//"}</span>
                {label}
              </h2>
              <div className="space-y-3">{shown.map(cardFor)}</div>
              {rest.length ? (
                <details className="group">
                  <summary className="chyron cursor-pointer list-none border border-line px-3 py-2.5 text-center text-muted hover:text-text group-open:hidden">
                    {fill(c.more, { n: String(rest.length) })}
                  </summary>
                  <div className="space-y-3">{rest.map(cardFor)}</div>
                </details>
              ) : null}
            </section>
          );
        })
      )}

      {standings.length > 0 ? (
        <StatSection index={1} title={c.standings} hint={fill(c.standingsHint, { currency })}>
          <ol className="divide-y divide-line">
            {standings.map((s, i) => (
              <li key={s.userId} className={cn("grid grid-cols-[1.75rem_1fr_auto] items-center gap-3 px-4 py-2.5", s.userId === user.id && "bg-accent/5")}>
                <span className={cn("score text-2xl", i === 0 ? "text-gold" : "text-faint")}>{i + 1}</span>
                <span className="flex min-w-0 items-center gap-2">
                  <Avatar emoji={s.emoji} color={s.color} size={26} />
                  <span className={cn("truncate font-semibold", s.userId === user.id && "text-accent")}>{s.name}</span>
                  <span className="shrink-0 text-[11px] text-muted">{fill(c.record, { w: String(s.won), l: String(s.lost) })}</span>
                </span>
                <span className="text-right">
                  <span className="score block text-2xl leading-none">{s.balance + s.inPlay}</span>
                  {s.inPlay ? <span className="text-[10px] text-faint">{fill(c.inPlay, { n: String(s.inPlay) })}</span> : null}
                </span>
              </li>
            ))}
          </ol>
        </StatSection>
      ) : null}

      <p className="text-xs text-faint">{fill(c.rules, { currency })}</p>
    </div>
  );
}
