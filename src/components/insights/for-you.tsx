import Link from "next/link";
import { insightsCopy } from "@/copy/insights";
import { cn } from "@/lib/cn";
import { PlayerPhoto } from "@/components/media/player-photo";
import { TeamLogo } from "@/components/leagues/team-logo";
import type { FeedCard } from "@/server/insights";

// Each tone is a full-bleed gradient card; "muted" stays a plain card.
const FILL: Record<FeedCard["tone"], string> = {
  accent: "grad-hype",
  hot: "grad-heat",
  cold: "grad-cool",
  gold: "grad-heat",
  muted: "bg-surface border border-line text-text",
};

/** Swipeable insight cards: the reason to open the app between Sundays. */
export function ForYou({ cards }: { cards: FeedCard[] }) {
  if (cards.length === 0) return null;
  return (
    <section aria-label={insightsCopy.forYou.title} className="space-y-2">
      <h2 className="chyron flex items-center gap-1.5 text-accent">
        {insightsCopy.forYou.title}
      </h2>
      <ul className="no-scrollbar -mx-5 flex snap-x snap-mandatory gap-3 overflow-x-auto px-5 pb-1">
        {cards.map((c) => (
          <li key={c.key} className="w-60 shrink-0 snap-start">
            <Link
              href={c.href}
              className={cn("lift relative flex h-full min-h-44 flex-col justify-between gap-3 overflow-hidden rounded-3xl p-4 transition hover:-translate-y-0.5 active:scale-[0.98]", FILL[c.tone])}
            >
              <span aria-hidden className="pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full bg-white/15" />
              <span className="chyron relative truncate opacity-80">{c.kicker}</span>
              {c.big || c.media ? (
                <span className="relative flex items-center gap-3">
                  {c.media?.kind === "player" ? <PlayerPhoto id={c.media.id} name={c.media.name} team={c.media.team} position={c.media.position} size={56} /> : null}
                  {c.media?.kind === "fantasy" ? <TeamLogo emoji={c.media.emoji} color={c.media.color} size={56} label={c.media.name} /> : null}
                  {c.big ? <span className="score text-5xl leading-none">{c.big}</span> : null}
                </span>
              ) : null}
              <span className="relative">
                <span className="block font-display text-xl font-extrabold leading-tight">{c.title}</span>
                {c.sub ? <span className="mt-1 block text-xs opacity-80">{c.sub}</span> : null}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
