import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** A rounded panel with a soft shadow. */
export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cn("lift rounded-[var(--radius-card)] border border-line bg-surface p-5", className)}>{children}</section>;
}

export function CardTitle({ children, className }: { children: ReactNode; className?: string }) {
  return <h2 className={cn("headline text-2xl", className)}>{children}</h2>;
}
