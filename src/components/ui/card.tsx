import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** A flat panel with a hairline border and sharp corners. */
export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cn("rounded-sm border border-line bg-surface p-5", className)}>{children}</section>;
}

export function CardTitle({ children, className }: { children: ReactNode; className?: string }) {
  return <h2 className={cn("font-display text-2xl font-black uppercase leading-none tracking-tight", className)}>{children}</h2>;
}
