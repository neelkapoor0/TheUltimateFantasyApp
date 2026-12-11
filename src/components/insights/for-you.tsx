import Link from "next/link";
import { insightsCopy } from "@/copy/insights";
import { cn } from "@/lib/cn";
import { PlayerPhoto } from "@/components/media/player-photo";
import { TeamLogo } from "@/components/leagues/team-logo";
import type { FeedCard } from "@/server/insights";

const EDGE: Record<FeedCard["tone"], string> = {
  accent: "border-t-accent",
  hot: "border-t-hot",
  cold: "border-t-cold",
  gold: "border-t-gold",
  muted: "border-t-line",
};
const BIG: Record<FeedCard["tone"], string> = {
  accent: "text-accent",
  hot: "text-hot",
  cold: "text-cold",
  gold: "text-gold",
  muted: "text-text",
};

/** Swipeable insight cards: the reason to open the app between Sundays. */
export function ForYou({ cards }: { cards: FeedCard[] }) {
  if (cards.length === 0) return null;
  return (
    <section aria-label={insightsCopy.forYou.title} className="space-y-2">
      <h2 className="chyron flex items-center gap-1.5 text-accent">
        <span aria-hidden>{"//"}</span>
        {insightsCopy.forYou.title}
      </h2>
      <ul className="no-scrollbar -mx-5 flex snap-x snap-mandatory gap-3 overflow-x-auto px-5 pb-1">
        {cards.map((c) => (
          <li key={c.key} className="w-60 shrink-0 snap-start">
            <Link
              href={c.href}
              className={cn("flex h-full flex-col justify-between gap-3 border border-line border-t-4 bg-surface p-4 transition hover:bg-surface-2", EDGE[c.tone])}
            >
              <span className="chyron truncate text-faint">{c.kicker}</span>
              {c.big || c.media ? (
                <span className="flex items-center gap-3">
                  {c.media?.kind === "player" ? <PlayerPhoto id={c.media.id} name={c.media.name} team={c.media.team} position={c.media.position} size={56} /> : null}
                  {c.media?.kind === "fantasy" ? <TeamLogo emoji={c.media.emoji} color={c.media.color} size={56} label={c.media.name} /> : null}
                  {c.big ? <span className={cn("score text-5xl leading-none", BIG[c.tone])}>{c.big}</span> : null}
                </span>
              ) : null}
              <span>
                <span className="block font-display text-xl font-extrabold uppercase leading-tight">{c.title}</span>
                {c.sub ? <span className="mt-1 block text-xs text-muted">{c.sub}</span> : null}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
