import Link from "next/link";
import { playerCopy } from "@/copy/players";
import { shortName } from "@/server/broadcast";
import type { TrendingPlayer } from "@/server/players";
import { PlayerPhoto } from "@/components/media/player-photo";

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumSignificantDigits: 3 });

/** Most added / dropped right now: two short lists side by side, plus this instance's own adds. */
export function Trending({ added, dropped, here }: { added: TrendingPlayer[]; dropped: TrendingPlayer[]; here: TrendingPlayer[] }) {
  if (added.length === 0 && dropped.length === 0 && here.length === 0) return null;
  const c = playerCopy.trending;
  return (
    <section aria-label={c.title} className="lift space-y-3 rounded-[var(--radius-card)] border border-line bg-surface p-4">
      <h2 className="headline flex items-center gap-2 text-xl">
        <span aria-hidden>📈</span>
        {c.title}
      </h2>
      <div className="grid grid-cols-2 gap-3">
        <List title={c.added} players={added} sign="+" tone="text-success" />
        <List title={c.dropped} players={dropped} sign="−" tone="text-danger" />
      </div>
      {here.length ? <List title={c.here} players={here} sign="+" tone="text-accent" /> : null}
      {added.length || dropped.length ? <p className="text-[11px] text-faint">{c.source}</p> : null}
    </section>
  );
}

function List({ title, players, sign, tone }: { title: string; players: TrendingPlayer[]; sign: string; tone: string }) {
  if (players.length === 0) return null;
  return (
    <div className="min-w-0">
      <p className="chyron mb-1 text-faint">{title}</p>
      <ol className="space-y-1.5">
        {players.map((p) => (
          <li key={p.id} className="flex min-w-0 items-center gap-1.5 text-sm">
            <PlayerPhoto id={p.id} name={p.name} team={p.team} position={p.position} size={28} badge={false} />
            <Link href={`/players/${p.id}`} className="min-w-0 flex-1 truncate font-semibold hover:underline">
              {p.position === "DST" && p.team ? `${p.team} D/ST` : shortName(p.name)}
            </Link>
            <span className={`shrink-0 tabular text-[11px] font-bold tabular-nums ${tone}`}>
              {sign}
              {compact.format(p.count)}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
