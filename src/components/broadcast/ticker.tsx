import { cn } from "@/lib/cn";

export interface TickerItem {
  key: string;
  text: string;
  tone?: "live" | "final" | "news";
}

/**
 * The scrolling bottom-line ticker. Screen readers get a plain list; the
 * moving copy is decorative. Pauses on hover; static for reduced motion.
 */
export function Ticker({ items, label = "League ticker", className }: { items: TickerItem[]; label?: string; className?: string }) {
  if (items.length === 0) return null;
  const row = (hidden: boolean) => (
    <ul aria-hidden={hidden || undefined} className="flex shrink-0 items-center gap-6 pr-6">
      {items.map((item) => (
        <li key={item.key} className="flex items-center gap-2 whitespace-nowrap text-[13px]">
          <span
            aria-hidden
            className={cn(
              "h-1.5 w-1.5 rounded-full",
              item.tone === "live" ? "bg-live" : item.tone === "final" ? "bg-gold" : "bg-accent",
            )}
          />
          <span className="font-medium text-text/90">{item.text}</span>
        </li>
      ))}
    </ul>
  );
  return (
    <section aria-label={label} className={cn("group relative overflow-hidden rounded-xl border border-line bg-surface/80 sheen", className)}>
      <div className="flex items-center">
        <span className="chyron z-10 shrink-0 self-stretch bg-accent px-3 py-2 text-accent-contrast">Ticker</span>
        <div className="relative flex-1 overflow-hidden py-2 [mask-image:linear-gradient(90deg,transparent,black_6%,black_94%,transparent)]">
          <div className="flex w-max animate-ticker group-hover:[animation-play-state:paused]">
            {row(false)}
            {row(true)}
          </div>
        </div>
      </div>
    </section>
  );
}
