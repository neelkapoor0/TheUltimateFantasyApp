"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { fill } from "@/copy/en";
import { draftCopy } from "@/copy/draft";
import { draftPickLine } from "@/features/commentary";
import { cn } from "@/lib/cn";
import { createClient } from "@/lib/supabase/browser";
import { autopickNow, makePick, pollDraft, saveQueue, setAutopilotDirect } from "@/server/actions/draft";
import type { DraftablePlayerRow, DraftClock, DraftPick } from "@/server/draft";
import { draftOrder } from "@/domain/draft";
import { PositionBadge } from "@/components/players/player-badges";
import { TeamLogo } from "@/components/leagues/team-logo";
import { Ticker } from "@/components/broadcast/ticker";

export interface RoomTeam {
  id: string;
  name: string;
  emoji: string;
  color: string;
  managed: boolean;
}

type Tab = "players" | "queue" | "board" | "team";
const POSITIONS = ["", "QB", "RB", "WR", "TE", "K", "DST"] as const;

/**
 * The live draft room. The server renders the board; this keeps a
 * database-driven countdown, polls a cheap clock every few seconds (and
 * listens to Realtime when it can), and refreshes the page when a pick lands.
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
  clock: serverClock,
  picks,
  available,
  queue: initialQueue,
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
  clock: DraftClock;
  picks: DraftPick[];
  available: DraftablePlayerRow[];
  queue: string[];
  adminControls?: React.ReactNode;
}) {
  const router = useRouter();
  const [clock, setClock] = useState(serverClock);
  const [left, setLeft] = useState(serverClock.secondsLeft);
  const [tab, setTab] = useState<Tab>("players");
  const [q, setQ] = useState("");
  const [pos, setPos] = useState<(typeof POSITIONS)[number]>("");
  const [queue, setQueue] = useState(initialQueue);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const seen = useRef(serverClock.picksMade);

  // New server render: adopt its clock and queue.
  const [prevClock, setPrevClock] = useState(serverClock);
  if (prevClock !== serverClock) {
    setPrevClock(serverClock);
    setClock(serverClock);
    setLeft(serverClock.secondsLeft);
  }
  const [prevQueue, setPrevQueue] = useState(initialQueue);
  if (prevQueue !== initialQueue) {
    setPrevQueue(initialQueue);
    setQueue(initialQueue);
  }
  useEffect(() => {
    seen.current = serverClock.picksMade;
  }, [serverClock]);

  const check = useCallback(async () => {
    const next = await pollDraft(seasonId);
    if (!next) return;
    setClock(next);
    setLeft(next.secondsLeft);
    if (next.picksMade !== seen.current || next.status !== serverClock.status) {
      seen.current = next.picksMade;
      router.refresh();
    }
  }, [seasonId, router, serverClock.status]);

  // Countdown (display only; the database owns the deadline).
  useEffect(() => {
    if (clock.status !== "live" || left === null) return;
    if (left <= 0) {
      const id = setTimeout(check, 800);
      return () => clearTimeout(id);
    }
    const id = setTimeout(() => setLeft((s) => (s === null ? s : Math.max(0, s - 1))), 1000);
    return () => clearTimeout(id);
  }, [left, clock.status, check]);

  // Poll every 5s as a fallback; Realtime makes it instant where available.
  useEffect(() => {
    if (clock.status === "complete") return;
    const id = setInterval(check, 5000);
    return () => clearInterval(id);
  }, [check, clock.status]);
  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel(`draft-${draftId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "draft_picks", filter: `draft_id=eq.${draftId}` }, () => void check())
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "drafts", filter: `id=eq.${draftId}` }, () => void check())
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [draftId, check]);

  const teamById = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);
  const onClock = clock.onClock ? teamById.get(clock.onClock) : null;
  const mine = !!myTeamId && clock.onClock === myTeamId;
  // Commissioners can pick for anyone; managers on their own turn (live drafts only).
  const canPick = clock.status === "live" && (isAdmin || (mine && clock.mode === "live"));
  const onAutopilot = !!myTeamId && clock.autoTeams.includes(myTeamId);
  const round = Math.floor((clock.currentPick - 1) / Math.max(1, teamOrder.length)) + 1;
  const drafted = useMemo(() => new Set(picks.map((p) => p.playerId)), [picks]);
  const pool = available.filter((p) => !drafted.has(p.id));
  const shown = pool.filter((p) => (!pos || p.position === pos) && (!q || p.name.toLowerCase().includes(q.toLowerCase()))).slice(0, 120);
  const myPicks = picks.filter((p) => p.teamId === myTeamId);

  function draft(playerId: string) {
    setError(null);
    startTransition(async () => {
      const res = await makePick({ leagueId, seasonId, overall: clock.currentPick, playerId });
      if (!res.ok) setError(res.message ?? null);
      router.refresh();
    });
  }
  function autopick() {
    setError(null);
    startTransition(async () => {
      const res = await autopickNow({ leagueId, seasonId, overall: clock.currentPick });
      if (!res.ok) setError(res.message ?? null);
      router.refresh();
    });
  }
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

  const recent = [...picks].reverse().slice(0, 6);
  const tickerItems = recent.map((p) => ({
    key: `pick-${p.overall}`,
    text: draftPickLine(String(p.overall), { team: teamById.get(p.teamId)?.name ?? "", player: p.name, overall: p.overall, rank: p.rank, auto: p.auto }),
    tone: "news" as const,
  }));
  const urgent = clock.status === "live" && left !== null && left <= 10;

  return (
    <div className="space-y-4">
      {/* On the clock */}
      <section
        className={cn(
          "relative overflow-hidden rounded-[var(--radius-card)] border p-4 sheen",
          mine ? "border-accent bg-accent/10" : "border-line bg-surface/90",
          mine && clock.status === "live" && "shadow-[0_0_40px_-10px_var(--accent)]",
        )}
        aria-live="polite"
      >
        <div className="flex items-center gap-3">
          {onClock ? <TeamLogo emoji={onClock.emoji} color={onClock.color} size={48} label={onClock.name} /> : null}
          <div className="min-w-0 flex-1">
            <p className={cn("chyron", mine ? "text-accent" : "text-muted")}>
              {clock.status === "paused" ? draftCopy.room.paused : mine ? draftCopy.room.youreUp : draftCopy.room.onClock}
            </p>
            <p className="truncate font-display text-xl font-bold uppercase leading-tight">{onClock?.name ?? "—"}</p>
            <p className="text-xs text-muted">
              {fill(draftCopy.room.pick, { overall: String(clock.currentPick) })} · {fill(draftCopy.room.round, { round: String(round) })} · {clock.picksMade}/
              {clock.total}
            </p>
          </div>
          {clock.mode === "live" && left !== null ? (
            <div className={cn("score min-w-16 text-right text-5xl leading-none tabular-nums", urgent ? "animate-pulse text-live" : clock.status === "paused" ? "text-faint" : "text-text")}>
              {left}
              <span className="text-lg text-faint">s</span>
            </div>
          ) : null}
        </div>
        {onAutopilot && clock.status !== "complete" ? (
          <AutopilotBanner leagueId={leagueId} teamId={myTeamId!} />
        ) : null}
        {error ? (
          <p role="alert" className="mt-3 rounded-xl bg-danger/10 px-3 py-2 text-sm font-medium text-danger">
            {error}
          </p>
        ) : null}
        {isAdmin && clock.status === "live" ? (
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={autopick} disabled={pending} className="h-8 rounded-full bg-surface-2 px-3 text-xs font-bold uppercase tracking-wide text-muted hover:text-text disabled:opacity-50">
              {draftCopy.room.autopick}
            </button>
          </div>
        ) : null}
        {adminControls}
      </section>

      {tickerItems.length > 0 ? <Ticker items={tickerItems} label={draftCopy.room.recentPicks} /> : null}

      <nav aria-label="Draft room" className="flex rounded-full bg-surface-2 p-1">
        {(Object.keys(draftCopy.room.tabs) as Tab[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            aria-pressed={tab === t}
            className={cn("flex-1 rounded-full py-2 text-xs font-bold uppercase tracking-wide", tab === t ? "bg-accent text-accent-contrast" : "text-muted")}
          >
            {draftCopy.room.tabs[t]}
            {t === "queue" && queue.length > 0 ? ` (${queue.length})` : null}
          </button>
        ))}
      </nav>

      {tab === "players" ? (
        <section className="space-y-3">
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={draftCopy.room.search}
            aria-label={draftCopy.room.search}
            className="h-11 w-full rounded-2xl border border-line bg-surface-2 px-4 text-[16px] outline-none focus:border-accent"
          />
          <div className="-mx-5 overflow-x-auto px-5 [scrollbar-width:none]">
            <div className="flex gap-2">
              {POSITIONS.map((p) => (
                <button
                  key={p || "all"}
                  type="button"
                  onClick={() => setPos(p)}
                  aria-pressed={pos === p}
                  className={cn("h-9 shrink-0 rounded-full px-4 text-sm font-semibold", pos === p ? "bg-text text-bg" : "bg-surface-2 text-muted")}
                >
                  {p === "" ? draftCopy.room.all : p === "DST" ? "D/ST" : p}
                </button>
              ))}
            </div>
          </div>
          {shown.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-line px-4 py-8 text-center text-sm text-muted">{draftCopy.room.noPlayers}</p>
          ) : (
            <ul className="divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface/90">
              {shown.map((p) => (
                <li key={p.id} className="flex items-center gap-2 px-3 py-2">
                  <span className="score w-8 shrink-0 text-right text-sm text-faint">{p.rank !== null && p.rank < 1000 ? p.rank : "–"}</span>
                  <PositionBadge position={p.position} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{p.name}</span>
                    <span className="block truncate text-[11px] text-muted">
                      {p.team ?? "FA"} · {draftCopy.room.season} {p.seasonPoints.toFixed(0)}
                      {p.projected !== null ? ` · ${draftCopy.room.proj} ${p.projected.toFixed(1)}` : ""}
                      {p.injury ? ` · ${p.injury}` : ""}
                    </span>
                  </span>
                  {myTeamId ? (
                    <button
                      type="button"
                      onClick={() => toggleQueue(p.id)}
                      className={cn("h-8 shrink-0 rounded-full px-2.5 text-[11px] font-bold uppercase", queue.includes(p.id) ? "bg-gold/15 text-gold" : "bg-surface-2 text-muted")}
                    >
                      {queue.includes(p.id) ? draftCopy.room.queued : draftCopy.room.queueAdd}
                    </button>
                  ) : null}
                  {canPick ? (
                    <button
                      type="button"
                      onClick={() => draft(p.id)}
                      disabled={pending}
                      className="h-8 shrink-0 rounded-full bg-accent px-3 text-xs font-bold uppercase tracking-wide text-accent-contrast disabled:opacity-50"
                    >
                      {draftCopy.room.draft}
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {tab === "queue" ? (
        queue.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-line px-4 py-8 text-center text-sm text-muted">{draftCopy.room.queueEmpty}</p>
        ) : (
          <ol className="divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface/90">
            {queue.map((id, i) => {
              const p = available.find((x) => x.id === id);
              const gone = drafted.has(id);
              return (
                <li key={id} className={cn("flex items-center gap-2 px-3 py-2", gone && "opacity-40")}>
                  <span className="score w-5 text-center text-faint">{i + 1}</span>
                  {p ? <PositionBadge position={p.position} /> : null}
                  <span className={cn("min-w-0 flex-1 truncate text-sm font-semibold", gone && "line-through")}>{p?.name ?? id}</span>
                  <button type="button" onClick={() => moveQueue(id, -1)} aria-label="Move up" className="h-8 w-8 rounded-full bg-surface-2 text-muted">
                    ↑
                  </button>
                  <button type="button" onClick={() => moveQueue(id, 1)} aria-label="Move down" className="h-8 w-8 rounded-full bg-surface-2 text-muted">
                    ↓
                  </button>
                  <button type="button" onClick={() => toggleQueue(id)} className="h-8 rounded-full px-2 text-xs font-semibold text-muted">
                    {draftCopy.room.remove}
                  </button>
                  {canPick && !gone ? (
                    <button type="button" onClick={() => draft(id)} disabled={pending} className="h-8 rounded-full bg-accent px-3 text-xs font-bold uppercase text-accent-contrast">
                      {draftCopy.room.draft}
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ol>
        )
      ) : null}

      {tab === "board" ? <Board teams={teams} teamOrder={teamOrder} rounds={rounds} type={type} picks={picks} current={clock.currentPick} myTeamId={myTeamId} /> : null}

      {tab === "team" ? (
        myPicks.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-line px-4 py-8 text-center text-sm text-muted">{draftCopy.room.emptyRoster}</p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface/90">
            {[...myPicks]
              .sort((a, b) => POSITIONS.indexOf(a.position as (typeof POSITIONS)[number]) - POSITIONS.indexOf(b.position as (typeof POSITIONS)[number]) || a.overall - b.overall)
              .map((p) => (
                <li key={p.overall} className="flex items-center gap-2 px-3 py-2">
                  <PositionBadge position={p.position} />
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold">{p.name}</span>
                  <span className="text-xs text-faint">#{p.overall}</span>
                </li>
              ))}
          </ul>
        )
      ) : null}
    </div>
  );
}

function AutopilotBanner({ leagueId, teamId }: { leagueId: string; teamId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <div className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-gold/10 px-3 py-2 text-sm text-gold">
      <span>{draftCopy.room.autopilotBanner}</span>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            await setAutopilotDirect({ leagueId, teamId, on: false });
            router.refresh();
          })
        }
        className="h-8 shrink-0 rounded-full bg-gold px-3 text-xs font-bold uppercase text-bg"
      >
        {draftCopy.room.takeControl}
      </button>
    </div>
  );
}

/** Rounds down, teams across; the pick on the clock glows. */
function Board({
  teams,
  teamOrder,
  rounds,
  type,
  picks,
  current,
  myTeamId,
}: {
  teams: RoomTeam[];
  teamOrder: string[];
  rounds: number;
  type: "snake" | "linear";
  picks: DraftPick[];
  current: number;
  myTeamId: string | null;
}) {
  const byOverall = new Map(picks.map((p) => [p.overall, p]));
  const order = draftOrder(teamOrder, rounds, type === "snake");
  const n = teamOrder.length;
  const teamById = new Map(teams.map((t) => [t.id, t]));
  return (
    <div className="-mx-5 overflow-x-auto px-5">
      <table className="border-separate border-spacing-1 text-[11px]">
        <thead>
          <tr>
            <th className="w-6" />
            {teamOrder.map((id) => {
              const t = teamById.get(id);
              return (
                <th key={id} className={cn("w-24 min-w-24 truncate px-1 text-left font-semibold", id === myTeamId ? "text-accent" : "text-muted")}>
                  {t?.emoji} {t?.name}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: rounds }, (_, r) => (
            <tr key={r}>
              <td className="score text-center text-faint">{r + 1}</td>
              {teamOrder.map((teamId) => {
                // Find this team's pick in round r.
                const idx = order.findIndex((t, i) => t === teamId && Math.floor(i / n) === r);
                const overall = idx + 1;
                const p = byOverall.get(overall);
                const color = teamById.get(teamId)?.color;
                return (
                  <td
                    key={teamId}
                    className={cn("h-11 w-24 min-w-24 rounded-lg px-1.5 align-top", overall === current ? "ring-2 ring-accent" : "", p ? "bg-surface-2" : "bg-surface/60")}
                    style={p && color ? { boxShadow: `inset 3px 0 0 ${color}` } : undefined}
                  >
                    {p ? (
                      <>
                        <span className="block truncate font-semibold">{p.name.split(" ").slice(-1)[0]}</span>
                        <span className="text-faint">
                          {p.position} · {overall}
                        </span>
                      </>
                    ) : (
                      <span className="text-faint">{overall}</span>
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
