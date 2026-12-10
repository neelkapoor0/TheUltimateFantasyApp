import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { playerCopy } from "@/copy/players";
import { POSITIONS } from "@/domain/settings/schema";
import { cn } from "@/lib/cn";
import { NFL_TEAM_ABBRS } from "@/providers/teams";
import { requireOnboardedUser } from "@/server/auth";
import { browsePlayers, getNflWeek, PLAYER_SORTS, trendingPlayers, type PlayerSort } from "@/server/players";
import { Trending } from "@/components/players/trending";
import { rowNumbers } from "@/components/players/row-numbers";
import { GradeChip, RowTags } from "@/components/insights/row-tags";
import { rowInsights } from "@/server/insights";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { BroadcastTitle } from "@/components/broadcast/broadcast-title";
import { PlayerRow } from "@/components/players/player-row";

export const metadata: Metadata = { title: "Players" };

export default function PlayersPage({ searchParams }: PageProps<"/players">) {
  return (
    <div className="space-y-5">
      <BroadcastTitle kicker={playerCopy.kicker} title={playerCopy.title} />
      <Suspense fallback={<PageSkeleton />}>
        <Players searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

async function Players({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireOnboardedUser();
  const params = await searchParams;
  const q = one(params.q).slice(0, 40);
  const pos = (POSITIONS as readonly string[]).includes(one(params.pos)) ? one(params.pos) : "";
  const team = (NFL_TEAM_ABBRS as readonly string[]).includes(one(params.team)) ? one(params.team) : "";
  const sort: PlayerSort = (PLAYER_SORTS as readonly string[]).includes(one(params.sort)) ? (one(params.sort) as PlayerSort) : "rank";
  const all = one(params.all) === "1";
  const page = Math.min(20, Math.max(0, Number(one(params.page)) || 0));

  const { season, week } = await getNflWeek();
  const showTrending = !q && !pos && !team && page === 0;
  const [{ players, total }, trending] = await Promise.all([
    browsePlayers({ season, week, q, position: pos, team, sort, includeInactive: all, page }),
    showTrending ? trendingPlayers(season) : null,
  ]);
  const insights = await rowInsights(players, season, week);

  const href = (patch: Record<string, string | number>) => {
    const next = new URLSearchParams({ ...(q && { q }), ...(pos && { pos }), ...(team && { team }), ...(sort !== "rank" && { sort }), ...(all && { all: "1" }) });
    for (const [k, v] of Object.entries(patch)) {
      if (v === "" || v === 0 || (k === "sort" && v === "rank")) next.delete(k);
      else next.set(k, String(v));
    }
    const s = next.toString();
    return `/players${s ? `?${s}` : ""}`;
  };
  const chip = (active: boolean) =>
    cn("inline-flex h-9 items-center rounded-sm px-4 text-sm font-semibold transition", active ? "bg-text text-bg" : "bg-surface-2 text-muted hover:text-text");

  return (
    <div className="space-y-4">
      <form action="/players" className="flex gap-2">
        {pos ? <input type="hidden" name="pos" value={pos} /> : null}
        {sort !== "rank" ? <input type="hidden" name="sort" value={sort} /> : null}
        {all ? <input type="hidden" name="all" value="1" /> : null}
        <input
          name="q"
          type="search"
          defaultValue={q}
          placeholder={playerCopy.search}
          aria-label={playerCopy.search}
          className="h-11 min-w-0 flex-1 rounded-2xl border border-line bg-surface-2 px-4 text-[16px] outline-none focus:border-accent"
        />
        <select name="team" defaultValue={team} aria-label={playerCopy.allTeams} className="h-11 rounded-2xl border border-line bg-surface-2 px-3 text-sm font-semibold">
          <option value="">{playerCopy.allTeams}</option>
          {NFL_TEAM_ABBRS.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <button type="submit" className="sr-only">
          {playerCopy.search}
        </button>
      </form>

      {trending ? <Trending {...trending} /> : null}

      <nav aria-label="Positions" className="-mx-5 overflow-x-auto px-5">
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

      <div className="flex items-center justify-between gap-2">
        <nav aria-label="Sort" className="flex rounded-sm bg-surface-2 p-1">
          {PLAYER_SORTS.map((s) => (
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
        <Link href={href({ all: all ? "" : "1", page: 0 })} className="text-xs font-semibold text-accent">
          {all ? playerCopy.hideInactive : playerCopy.showInactive}
        </Link>
      </div>

      {players.length === 0 ? (
        <p className="rounded-[var(--radius-card)] border border-dashed border-line px-5 py-10 text-center text-muted">
          {total === 0 && !q && !pos && !team ? playerCopy.noData : playerCopy.noResults}
        </p>
      ) : (
        <>
          <ul className="divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface/90 sheen">
            {players.map((p) => {
              const n = rowNumbers(p, sort, undefined, { bye: insights.get(p.id)?.bye });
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
                      {n.detail}
                    </>
                  }
                  value={n.value}
                  valueLabel={n.label}
                  sub={n.sub}
                />
              );
            })}
          </ul>
          {players.length < total ? (
            <Link href={href({ page: page + 1 })} scroll={false} className="block rounded-2xl bg-surface-2 py-3 text-center text-sm font-semibold text-accent">
              {playerCopy.more}
            </Link>
          ) : null}
          <p className="text-center text-xs text-faint">
            {playerCopy.scoringNote} · {Math.min(players.length, total)}/{total}
          </p>
        </>
      )}
    </div>
  );
}
