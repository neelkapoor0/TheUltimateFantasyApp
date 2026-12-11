import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** The one section heading style: emoji, title, optional "see all" link or action. */
export function SectionHeader({
  emoji,
  title,
  hint,
  href,
  linkLabel,
  right,
  className,
}: {
  emoji?: string;
  title: ReactNode;
  hint?: ReactNode;
  href?: string;
  linkLabel?: string;
  right?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-end justify-between gap-3", className)}>
      <div className="min-w-0">
        <h2 className="headline flex items-center gap-2 text-xl">
          {emoji ? <span aria-hidden>{emoji}</span> : null}
          <span className="truncate">{title}</span>
        </h2>
        {hint ? <p className="mt-0.5 text-xs text-muted">{hint}</p> : null}
      </div>
      {right ?? (href ? (
        <Link href={href} className="shrink-0 text-sm font-bold text-accent hover:underline">
          {linkLabel ?? "See all"} →
        </Link>
      ) : null)}
    </div>
  );
}
