"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { fill } from "@/copy/en";
import { draftCopy } from "@/copy/draft";
import { draftPickLine } from "@/features/commentary";
import { cn } from "@/lib/cn";
import { createClient } from "@/lib/supabase/browser";
import { autopickNow, makePick, pollDraft, saveQueue, setAutopilotDirect, simToMyPick } from "@/server/actions/draft";
import type { DraftablePlayerRow, DraftPick, DraftSnapshot } from "@/server/draft";
import { draftOrder, rosterFill, type FillSlot } from "@/domain/draft";
import { posRankLabel } from "@/domain/rankings";
import type { Position } from "@/domain/settings/schema";
import { PlayerPhoto } from "@/components/media/player-photo";
import { PositionBadge, InjuryBadge } from "@/components/players/player-badges";
import { TeamLogo } from "@/components/leagues/team-logo";

export interface RoomTeam {
  id: string;
  name: string;
  emoji: string;
  color: string;
  managed: boolean;
}

type Tab = "players" | "queue" | "board" | "team";
const POSITIONS = ["", "QB", "RB", "WR", "TE", "FLEX", "K", "DST"] as const;
type PosFilter = (typeof POSITIONS)[number];
const SLOT_SHORT: Record<FillSlot, string> = {
  QB: "QB", RB: "RB", WR: "WR", TE: "TE", FLEX: "FLEX", SUPERFLEX: "SFLX", RB_WR: "R/W", WR_TE: "W/T", K: "K", DST: "D/ST", BENCH: "BN",
};

/**
 * The live draft room. The page renders once; after that this polls one
 * cheap snapshot (clock + new picks) every second while the draft is live,
 * listens to Realtime where it can, and only re-renders the page when the
 * draft finishes or the player pool needs a refill.
 */
export function DraftRoom({
  leagueId,
  seasonId,
  draftId,
  myTeamId,
  isAdmin,
  teams,
  teamOrder,
  rounds,
  type,
  snapshot,
  available,
  queue: initialQueue,
  byes,
  slots,
  limits,
  adminControls,
}: {
  leagueId: string;
  seasonId: string;
  draftId: string;
  myTeamId: string | null;
  isAdmin: boolean;
  teams: RoomTeam[];
  teamOrder: string[];
  rounds: number;
  type: "snake" | "linear";
  snapshot: DraftSnapshot;
  available: DraftablePlayerRow[];
  queue: string[];
  byes: Record<string, number>;
  slots: Partial<Record<FillSlot, number>>;
  limits: Partial<Record<Position, number | null>>;
  adminControls?: React.ReactNode;
}) {
  const router = useRouter();
  const [clock, setClock] = useState(snapshot);
  const [picks, setPicks] = useState(snapshot.picks);
  const [left, setLeft] = useState(snapshot.secondsLeft);
  const [tab, setTab] = useState<Tab>("players");
  const [q, setQ] = useState("");
  const [pos, setPos] = useState<PosFilter>("");
  const [queue, setQueue] = useState(initialQueue);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const refilled = useRef(false);

  // A fresh server render (after our own pick, or a refresh): adopt it.
  const [prevSnap, setPrevSnap] = useState(snapshot);
  if (prevSnap !== snapshot) {
    setPrevSnap(snapshot);
    setClock(snapshot);
    setLeft(snapshot.secondsLeft);
    setPicks(snapshot.picks);
  }
  const [prevQueue, setPrevQueue] = useState(initialQueue);
  if (prevQueue !== initialQueue) {
    setPrevQueue(initialQueue);
    setQueue(initialQueue);
  }

  const picksRef = useRef(picks);
  useEffect(() => {
    picksRef.current = picks;
  }, [picks]);

  const check = useCallback(async () => {
    const known = picksRef.current;
    const since = known.length ? known[known.length - 1].overall : 0;
    const next = await pollDraft(seasonId, since);
    if (!next) return;
    if (next.picksMade < known.length) {
      // A pick was undone: start over from scratch.
      const full = await pollDraft(seasonId, 0);
      if (full) {
        setPicks(full.picks);
        setClock(full);
        setLeft(full.secondsLeft);
      }
      return;
    }
    if (next.picks.length) setPicks((cur) => [...cur, ...next.picks.filter((p) => !cur.some((c) => c.overall === p.overall))]);
    setClock(next);
    setLeft(next.secondsLeft);
    if (next.status === "complete") router.refresh();
  }, [seasonId, router]);

  // Countdown (display only; the database owns the deadline).
  useEffect(() => {
    if (clock.status !== "live" || left === null) return;
    if (left <= 0) {
      const id = setTimeout(check, 400);
      return () => clearTimeout(id);
    }
    const id = setTimeout(() => setLeft((s) => (s === null ? s : Math.max(0, s - 1))), 1000);
    return () => clearTimeout(id);
  }, [left, clock.status, check]);

  // Poll: every second while live (bots pick every couple of seconds), slower otherwise.
  useEffect(() => {
    if (clock.status === "complete") return;
    const id = setInterval(check, clock.status === "live" ? 1000 : 4000);
    return () => clearInterval(id);
  }, [check, clock.status]);
  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel(`draft-${draftId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "draft_picks", filter: `draft_id=eq.${draftId}` }, () => void check())
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "drafts", filter: `id=eq.${draftId}` }, () => void check())
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [draftId, check]);

  const teamById = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);
  const order = useMemo(() => draftOrder(teamOrder, rounds, type === "snake"), [teamOrder, rounds, type]);
  const isBot = (id: string) => clock.autoTeams.includes(id) || !teamById.get(id)?.managed;
  const onClock = clock.onClock ? teamById.get(clock.onClock) : null;
  const live = clock.status === "live";
  const mine = !!myTeamId && clock.onClock === myTeamId && live;
  const canPick = live && (isAdmin || (mine && clock.mode === "live"));
  const onAutopilot = !!myTeamId && clock.autoTeams.includes(myTeamId);
  const n = Math.max(1, teamOrder.length);
  const round = Math.min(rounds, Math.floor((clock.currentPick - 1) / n) + 1);

  // When am I up next, and is everyone before me a bot?
  const ahead = order.slice(clock.currentPick - 1);
  const myNextIdx = myTeamId ? ahead.findIndex((t) => t === myTeamId) : -1;
  // On autodraft yourself, you're a bot too: skipping runs to the end.
  const canSim =
    live &&
    clock.mode === "live" &&
    !!myTeamId &&
    (onAutopilot ? ahead.length > 0 && ahead.every(isBot) : myNextIdx > 0 && ahead.slice(0, myNextIdx).every(isBot));

  // Your turn: buzz the phone and flag the tab.
  useEffect(() => {
    if (!mine) return;
    if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.([120, 60, 120]);
    const before = document.title;
    document.title = `${draftCopy.room.youreUpTitle} · ${before}`;
    return () => {
      document.title = before;
    };
  }, [mine]);

  const drafted = useMemo(() => new Set(picks.map((p) => p.playerId)), [picks]);
  const pool = available.filter((p) => !drafted.has(p.id));
  // Running low on players: reload the page for a fresh top 300.
  useEffect(() => {
    if (pool.length < 40 && clock.status !== "complete" && !refilled.current) {
      refilled.current = true;
      router.refresh();
    }
  }, [pool.length, clock.status, router]);

  const matchesPos = (p: DraftablePlayerRow) =>
    !pos || (pos === "FLEX" ? p.position === "RB" || p.position === "WR" || p.position === "TE" : p.position === pos);
  const shown = pool.filter((p) => matchesPos(p) && (!q || p.name.toLowerCase().includes(q.toLowerCase()))).slice(0, 150);
  const myPicks = picks.filter((p) => p.teamId === myTeamId);
  const myCounts = myPicks.reduce<Record<string, number>>((m, p) => ({ ...m, [p.position]: (m[p.position] ?? 0) + 1 }), {});
  const atLimit = (position: Position) => {
    const lim = limits[position];
    return lim !== null && lim !== undefined && (myCounts[position] ?? 0) >= lim;
  };
  const latest = picks.length ? picks[picks.length - 1] : null;

  function run(fn: () => Promise<{ ok: boolean; message?: string }>, after?: () => void) {
    setError(null);
    startTransition(async () => {
      const res = await fn();
      if (!res.ok) setError(res.message ?? null);
      await check();
      after?.();
    });
  }
  const draft = (playerId: string) => run(() => makePick({ leagueId, seasonId, overall: clock.currentPick, playerId }));
  const autopick = () => run(() => autopickNow({ leagueId, seasonId, overall: clock.currentPick }));
  const sim = () => run(() => simToMyPick({ leagueId, seasonId }));
  const toggleAutodraft = () => myTeamId && run(() => setAutopilotDirect({ leagueId, teamId: myTeamId, on: !onAutopilot }));

  function updateQueue(next: string[]) {
    if (!myTeamId) return;
    setQueue(next);
    startTransition(async () => {
      const res = await saveQueue({ teamId: myTeamId, players: next });
      if (!res.ok) setError(res.message ?? null);
    });
  }
  const toggleQueue = (id: string) => updateQueue(queue.includes(id) ? queue.filter((x) => x !== id) : [...queue, id]);
  const moveQueue = (id: string, dir: -1 | 1) => {
    const i = queue.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= queue.length) return;
    const next = [...queue];
    [next[i], next[j]] = [next[j], next[i]];
    updateQueue(next);
  };

  return (
    <div className="space-y-3">
      {/* Pick ribbon: the next picks, with your spot called out. */}
      <PickRibbon order={order} current={clock.currentPick} teamById={teamById} myTeamId={myTeamId} isBot={isBot} done={clock.status === "complete"} />

      {/* On the clock */}
      <section
        aria-live="polite"
        className={cn("relative overflow-hidden border p-4", mine ? "border-accent bg-accent text-accent-contrast" : "border-line bg-surface")}
      >
        {mine ? <div aria-hidden className="stripes absolute inset-0 opacity-60" /> : null}
        <div className="relative flex items-center gap-3">
          {onClock ? <TeamLogo emoji={onClock.emoji} color={onClock.color} size={52} label={onClock.name} /> : null}
          <div className="min-w-0 flex-1">
            <p className={cn("chyron", mine ? "text-accent-contrast" : "text-muted")}>
              {clock.status === "paused" ? draftCopy.room.paused : mine ? draftCopy.room.youreUp : draftCopy.room.onClock}
            </p>
            <p className="headline truncate text-3xl">{onClock?.name ?? "—"}</p>
            <p className={cn("font-mono text-[11px] font-semibold uppercase tracking-wider", mine ? "text-accent-contrast/80" : "text-faint")}>
              {fill(draftCopy.room.roundOf, { round: String(round), rounds: String(rounds) })} · {fill(draftCopy.room.pick, { overall: String(clock.currentPick) })} ·{" "}
              {clock.picksMade}/{clock.total}
            </p>
          </div>
          {clock.mode === "live" && left !== null ? (
            <div className="text-right">
              <div className={cn("score text-6xl tabular-nums", !mine && left <= 10 && live ? "animate-live-pulse text-live" : clock.status === "paused" ? "opacity-40" : "")}>{left}</div>
              {onClock && isBot(onClock.id) && live ? <p className="chyron text-faint">{draftCopy.room.thinking}</p> : null}
            </div>
          ) : null}
        </div>

        {myTeamId && clock.status !== "complete" ? (
          <div className="relative mt-3 flex flex-wrap items-center gap-2">
            {!mine && myNextIdx > 0 ? (
              <span className={cn("chyron border px-2 py-1", "border-line text-text")}>
                {myNextIdx === 1 ? draftCopy.room.upNext : fill(draftCopy.room.upIn, { n: String(myNextIdx) })}
              </span>
            ) : null}
            {canSim ? (
              <button type="button" onClick={sim} disabled={pending} className="hard h-9 bg-accent px-3 font-display text-base font-extrabold uppercase text-accent-contrast active:translate-x-[3px] active:translate-y-[3px] active:shadow-none disabled:opacity-50">
                {pending ? draftCopy.room.simming : `⏩ ${onAutopilot ? draftCopy.room.simToEnd : draftCopy.room.sim}`}
              </button>
            ) : null}
            <button
              type="button"
              onClick={toggleAutodraft}
              disabled={pending}
              aria-pressed={onAutopilot}
              className={cn(
                "ml-auto h-9 border px-3 font-mono text-[11px] font-bold uppercase tracking-wider disabled:opacity-50",
                onAutopilot ? "border-gold bg-gold text-bg" : mine ? "border-accent-contrast/60 text-accent-contrast" : "border-line text-muted",
              )}
            >
              {draftCopy.room.autodraft}: {onAutopilot ? draftCopy.room.autodraftOn : draftCopy.room.autodraftOff}
            </button>
          </div>
        ) : null}
        {onAutopilot && clock.status !== "complete" ? <p className="relative mt-2 text-sm font-semibold text-gold">{draftCopy.room.autopilotBanner}</p> : null}
        {error ? (
          <p role="alert" className="relative mt-3 border border-danger/50 bg-bg px-3 py-2 text-sm font-medium text-danger">
            {error}
          </p>
        ) : null}
      </section>

      {isAdmin && clock.status !== "complete" ? (
        <div className="flex flex-wrap items-center gap-2 border border-dashed border-line px-3 py-2 [&>div]:mt-0 [&>div]:border-0 [&>div]:pt-0">
          <span className="chyron text-faint">{draftCopy.room.commishTools}</span>
          {live ? (
            <button type="button" onClick={autopick} disabled={pending} className="h-8 border border-line px-3 font-mono text-[11px] font-bold uppercase tracking-wider text-muted hover:text-text disabled:opacity-50">
              {draftCopy.room.autopick}
            </button>
          ) : null}
          {adminControls}
        </div>
      ) : null}

      {/* Just picked */}
      <JustPicked pick={latest} team={latest ? teamById.get(latest.teamId) : undefined} />

      <nav aria-label="Draft room" className="grid grid-cols-4 border border-line">
        {(Object.keys(draftCopy.room.tabs) as Tab[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            aria-pressed={tab === t}
            className={cn("h-10 font-display text-base font-extrabold uppercase tracking-wide", tab === t ? "bg-text text-bg" : "text-muted")}
          >
            {draftCopy.room.tabs[t]}
            {t === "queue" && queue.length > 0 ? ` ${queue.length}` : null}
          </button>
        ))}
      </nav>

      {tab === "players" ? (
        <section className="space-y-2">
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={draftCopy.room.search}
            aria-label={draftCopy.room.search}
            className="h-11 w-full border border-line bg-surface px-3 text-[16px] outline-none focus:border-accent"
          />
          <div className="no-scrollbar -mx-5 overflow-x-auto px-5">
            <div className="flex gap-1">
              {POSITIONS.map((p) => (
                <button
                  key={p || "all"}
                  type="button"
                  onClick={() => setPos(p)}
                  aria-pressed={pos === p}
                  className={cn("h-8 shrink-0 border px-3 font-mono text-[11px] font-bold uppercase tracking-wider", pos === p ? "border-text bg-text text-bg" : "border-line text-muted")}
                >
                  {p === "" ? draftCopy.room.all : p === "DST" ? "D/ST" : p}
                </button>
              ))}
            </div>
          </div>
          {shown.length === 0 ? (
            <p className="border border-dashed border-line px-4 py-8 text-center text-sm text-muted">{draftCopy.room.noPlayers}</p>
          ) : (
            <div className="border border-line">
              <div className="grid grid-cols-[2rem_1fr_3rem_2rem_auto] items-center gap-2 border-b border-line bg-surface-2 px-2 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-faint">
                <span className="text-right">{draftCopy.room.cols.rank}</span>
                <span>{draftCopy.room.cols.player}</span>
                <span className="text-right">{draftCopy.room.cols.ppg}</span>
                <span />
                <span className="w-16" />
              </div>
              <ul className="divide-y divide-line">
                {shown.map((p) => {
                  const blocked = canPick && mine && atLimit(p.position);
                  const bye = p.team ? byes[p.team] : undefined;
                  return (
                    <li key={p.id} className={cn("grid grid-cols-[2rem_1fr_3rem_2rem_auto] items-center gap-2 px-2 py-2", queue.includes(p.id) && "bg-gold/5")}>
                      <span className="score text-right text-lg text-faint">{p.rank ?? "–"}</span>
                      <span className="flex min-w-0 items-center gap-2.5">
                        <PlayerPhoto id={p.id} name={p.name} team={p.team} position={p.position} size={36} />
                        <span className="min-w-0">
                          <span className="flex items-center gap-1.5">
                            <PositionBadge position={p.position} className="h-[18px] min-w-0 px-1 text-[10px]" />
                            <span className="truncate text-sm font-semibold">{p.name}</span>
                            {p.injury ? <InjuryBadge status={p.injury} /> : null}
                          </span>
                          <span className="mt-0.5 block truncate font-mono text-[10px] uppercase tracking-wide text-faint">
                            {posRankLabel(p.position, p.posRank) ?? "—"} · {p.team ?? "FA"}
                            {bye ? ` · ${draftCopy.room.cols.bye} ${bye}` : ""}
                            {p.projected !== null ? ` · ${draftCopy.room.proj} ${p.projected.toFixed(1)}` : ""}
                          </span>
                        </span>
                      </span>
                      <span className="score text-right text-xl">{p.ppg !== null ? p.ppg.toFixed(1) : "–"}</span>
                      {myTeamId ? (
                        <button
                          type="button"
                          onClick={() => toggleQueue(p.id)}
                          aria-label={queue.includes(p.id) ? draftCopy.room.unstar : draftCopy.room.star}
                          aria-pressed={queue.includes(p.id)}
                          className={cn("h-8 w-8 text-lg leading-none", queue.includes(p.id) ? "text-gold" : "text-faint hover:text-text")}
                        >
                          {queue.includes(p.id) ? "★" : "☆"}
                        </button>
                      ) : (
                        <span />
                      )}
                      {canPick ? (
                        <button
                          type="button"
                          onClick={() => draft(p.id)}
                          disabled={pending || blocked}
                          title={blocked ? fill(draftCopy.room.limit, { n: String(limits[p.position]) }) : undefined}
                          className="h-8 w-16 bg-accent font-display text-base font-extrabold uppercase text-accent-contrast disabled:opacity-30"
                        >
                          {draftCopy.room.draft}
                        </button>
                      ) : (
                        <span className="w-16" />
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </section>
      ) : null}

      {tab === "queue" ? (
        queue.length === 0 ? (
          <p className="border border-dashed border-line px-4 py-8 text-center text-sm text-muted">{draftCopy.room.queueEmpty}</p>
        ) : (
          <ol aria-label={draftCopy.room.tabs.queue} className="divide-y divide-line border border-line">
            {queue.map((id, i) => {
              const p = available.find((x) => x.id === id);
              const gone = drafted.has(id);
              return (
                <li key={id} className={cn("flex items-center gap-2 px-2 py-2", gone && "opacity-40")}>
                  <span className="score w-6 text-center text-lg text-faint">{i + 1}</span>
                  {p ? <PlayerPhoto id={p.id} name={p.name} team={p.team} position={p.position} size={30} badge={false} /> : null}
                  <span className={cn("min-w-0 flex-1 truncate text-sm font-semibold", gone && "line-through")}>{p?.name ?? id}</span>
                  <button type="button" onClick={() => moveQueue(id, -1)} aria-label="Move up" className="h-8 w-8 border border-line text-muted">
                    ↑
                  </button>
                  <button type="button" onClick={() => moveQueue(id, 1)} aria-label="Move down" className="h-8 w-8 border border-line text-muted">
                    ↓
                  </button>
                  <button type="button" onClick={() => toggleQueue(id)} aria-label={draftCopy.room.remove} className="h-8 w-8 text-faint hover:text-text">
                    ✕
                  </button>
                  {canPick && !gone ? (
                    <button type="button" onClick={() => draft(id)} disabled={pending} className="h-8 bg-accent px-3 font-display text-base font-extrabold uppercase text-accent-contrast">
                      {draftCopy.room.draft}
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ol>
        )
      ) : null}

      {tab === "board" ? <Board teams={teams} teamOrder={teamOrder} rounds={rounds} order={order} picks={picks} current={clock.currentPick} myTeamId={myTeamId} /> : null}

      {tab === "team" ? <MyTeam slots={slots} picks={myPicks} counts={myCounts} limits={limits} /> : null}
    </div>
  );
}

function PickRibbon({
  order,
  current,
  teamById,
  myTeamId,
  isBot,
  done,
}: {
  order: string[];
  current: number;
  teamById: Map<string, RoomTeam>;
  myTeamId: string | null;
  isBot: (id: string) => boolean;
  done: boolean;
}) {
  if (done) return null;
  const upcoming = order.slice(current - 1, current - 1 + 12);
  return (
    <ol aria-label="Upcoming picks" className="no-scrollbar -mx-5 flex gap-1 overflow-x-auto px-5">
      {upcoming.map((teamId, i) => {
        const t = teamById.get(teamId);
        const overall = current + i;
        const me = teamId === myTeamId;
        return (
          <li
            key={overall}
            className={cn(
              "flex w-14 shrink-0 flex-col items-center gap-1 border py-1.5",
              i === 0 ? "border-text bg-text text-bg" : me ? "border-accent bg-accent/15" : "border-line bg-surface",
            )}
          >
            <span className={cn("font-mono text-[9px] font-bold", i === 0 ? "text-bg" : me ? "text-accent" : "text-faint")}>{overall}</span>
            {t ? <TeamLogo emoji={t.emoji} color={t.color} size={26} label={t.name} /> : null}
            <span className={cn("max-w-12 truncate font-mono text-[9px] font-bold uppercase", i === 0 ? "text-bg" : me ? "text-accent" : "text-muted")}>
              {me ? "YOU" : isBot(teamId) ? "BOT" : (t?.name ?? "").slice(0, 6)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function JustPicked({ pick, team }: { pick: DraftPick | null; team: RoomTeam | undefined }) {
  if (!pick) {
    return <p className="border border-dashed border-line px-3 py-3 text-center font-mono text-[11px] uppercase tracking-wider text-faint">{draftCopy.room.noPicksYet}</p>;
  }
  const line = draftPickLine(String(pick.overall), { team: team?.name ?? "", player: pick.name, overall: pick.overall, rank: pick.rank, auto: pick.auto });
  return (
    <section key={pick.overall} className="animate-slam flex items-center gap-3 border border-line border-l-4 bg-surface p-3" style={{ borderLeftColor: team?.color }}>
      <PlayerPhoto id={pick.playerId} name={pick.name} team={pick.team} position={pick.position} size={60} />
      <div className="min-w-0 flex-1">
        <p className="chyron text-accent">
          {draftCopy.room.justPicked} · R{pick.round} · #{pick.overall}
          {pick.rank ? ` · RK ${pick.rank}` : ""}
        </p>
        <p className="flex items-center gap-2">
          <PositionBadge position={pick.position} />
          <span className="headline truncate text-2xl">{pick.name}</span>
        </p>
        <p className="truncate text-xs text-muted">{line}</p>
      </div>
      {team ? <TeamLogo emoji={team.emoji} color={team.color} size={40} label={team.name} /> : null}
    </section>
  );
}

function MyTeam({
  slots,
  picks,
  counts,
  limits,
}: {
  slots: Partial<Record<FillSlot, number>>;
  picks: DraftPick[];
  counts: Record<string, number>;
  limits: Partial<Record<Position, number | null>>;
}) {
  const filled = rosterFill(slots, picks);
  const open = filled.filter((f) => !f.player && f.slot !== "BENCH").map((f) => SLOT_SHORT[f.slot]);
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap gap-1">
        {(["QB", "RB", "WR", "TE", "K", "DST"] as const).map((p) => {
          const lim = limits[p];
          const full = lim !== null && lim !== undefined && (counts[p] ?? 0) >= lim;
          return (
            <span key={p} className={cn("border px-2 py-1 font-mono text-[11px] font-bold uppercase", full ? "border-danger/60 text-danger" : "border-line text-muted")}>
              {p === "DST" ? "D/ST" : p} {counts[p] ?? 0}
              {lim ? `/${lim}` : ""}
            </span>
          );
        })}
      </div>
      {open.length ? (
        <p className="text-sm">
          <span className="chyron mr-2 text-accent">{draftCopy.room.needs}</span>
          {[...new Set(open)].join(" · ")}
        </p>
      ) : null}
      <ul className="divide-y divide-line border border-line">
        {filled.map((f, i) => (
          <li key={i} className="flex items-center gap-3 px-3 py-2">
            <span className="w-10 font-mono text-[11px] font-bold uppercase text-faint">{SLOT_SHORT[f.slot]}</span>
            {f.player ? (
              <>
                <PlayerPhoto id={f.player.playerId} name={f.player.name} team={f.player.team} position={f.player.position} size={30} badge={false} />
                <span className="min-w-0 flex-1 truncate text-sm font-semibold">{f.player.name}</span>
                <span className="font-mono text-[11px] text-faint">#{f.player.overall}</span>
              </>
            ) : (
              <span className="text-sm text-faint">—</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Rounds down, teams across; the pick on the clock is outlined. */
function Board({
  teams,
  teamOrder,
  rounds,
  order,
  picks,
  current,
  myTeamId,
}: {
  teams: RoomTeam[];
  teamOrder: string[];
  rounds: number;
  order: string[];
  picks: DraftPick[];
  current: number;
  myTeamId: string | null;
}) {
  const byOverall = new Map(picks.map((p) => [p.overall, p]));
  const n = teamOrder.length;
  const teamById = new Map(teams.map((t) => [t.id, t]));
  const POS_BG: Record<string, string> = { QB: "#ff5c8a", RB: "#3ddc84", WR: "#5ab4ff", TE: "#ffb020", K: "#a78bfa", DST: "#a1a19a" };
  return (
    <div className="no-scrollbar -mx-5 overflow-x-auto px-5">
      <table className="border-separate border-spacing-0.5 text-[11px]">
        <thead>
          <tr>
            <th className="w-6" />
            {teamOrder.map((id) => {
              const t = teamById.get(id);
              return (
                <th key={id} className={cn("w-24 min-w-24 truncate px-1 pb-1 text-left font-mono text-[10px] font-bold uppercase", id === myTeamId ? "text-accent" : "text-muted")}>
                  {t?.emoji} {t?.name}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: rounds }, (_, r) => (
            <tr key={r}>
              <td className="score text-center text-base text-faint">{r + 1}</td>
              {teamOrder.map((teamId) => {
                const idx = order.findIndex((t, i) => t === teamId && Math.floor(i / n) === r);
                const overall = idx + 1;
                const p = byOverall.get(overall);
                return (
                  <td
                    key={teamId}
                    className={cn("h-11 w-24 min-w-24 px-1.5 align-top", overall === current ? "outline outline-2 outline-accent" : "", p ? "text-bg" : "bg-surface")}
                    style={p ? { background: POS_BG[p.position] ?? "#a1a19a" } : undefined}
                  >
                    {p ? (
                      <>
                        <span className="flex items-center gap-1">
                          <PlayerPhoto id={p.playerId} name={p.name} team={p.team} position={p.position} size={18} badge={false} />
                          <span className="truncate font-bold">{p.name.split(" ").slice(-1)[0]}</span>
                        </span>
                        <span className="font-mono text-[9px] font-bold opacity-70">
                          {p.position} · {overall}
                        </span>
                      </>
                    ) : (
                      <span className="font-mono text-[10px] text-faint">{overall}</span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
