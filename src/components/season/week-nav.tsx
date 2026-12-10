import Link from "next/link";
import { fill } from "@/copy/en";
import { seasonCopy } from "@/copy/season";
import { cn } from "@/lib/cn";

/** ‹ Week 5 › links, limited to the weeks that exist. Keeps other query params. */
export function WeekNav({
  week,
  weeks,
  href,
  className,
}: {
  week: number;
  weeks: number[];
  href: (week: number) => string;
  className?: string;
}) {
  const i = weeks.indexOf(week);
  const prev = i > 0 ? weeks[i - 1] : weeks.filter((w) => w < week).at(-1);
  const next = i >= 0 ? weeks[i + 1] : weeks.find((w) => w > week);
  const arrow = "inline-flex h-9 w-9 items-center justify-center rounded-full bg-surface-2 text-lg font-bold";
  return (
    <div className={cn("flex items-center justify-between gap-3", className)}>
      {prev ? (
        <Link href={href(prev)} aria-label={seasonCopy.prevWeek} className={arrow}>
          ‹
        </Link>
      ) : (
        <span className={cn(arrow, "opacity-30")} aria-hidden>
          ‹
        </span>
      )}
      <span className="font-display text-lg font-bold">{fill(seasonCopy.week, { week: String(week) })}</span>
      {next ? (
        <Link href={href(next)} aria-label={seasonCopy.nextWeek} className={arrow}>
          ›
        </Link>
      ) : (
        <span className={cn(arrow, "opacity-30")} aria-hidden>
          ›
        </span>
      )}
    </div>
  );
}
