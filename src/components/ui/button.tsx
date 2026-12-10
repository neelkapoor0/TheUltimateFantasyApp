import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "md" | "lg" | "sm";

// Sharp, uppercase, condensed. Primary buttons carry a hard shadow and press down on tap.
const base =
  "inline-flex items-center justify-center gap-2 rounded-sm font-display font-extrabold uppercase tracking-wide transition-[transform,box-shadow,background-color] disabled:pointer-events-none disabled:opacity-40 select-none";

const variants: Record<Variant, string> = {
  primary: "bg-accent text-accent-contrast hard active:translate-x-[3px] active:translate-y-[3px] active:shadow-none",
  secondary: "border border-text/80 bg-transparent text-text hover:bg-surface-2 active:translate-y-px",
  ghost: "text-muted hover:text-text hover:bg-surface-2",
  danger: "border border-danger/60 bg-danger/10 text-danger hover:bg-danger/20 active:translate-y-px",
};

const sizes: Record<Size, string> = {
  sm: "h-9 px-4 text-[15px]",
  md: "h-11 px-5 text-lg",
  lg: "h-13 px-6 text-xl w-full",
};

export function buttonClasses(variant: Variant = "primary", size: Size = "md", className?: string) {
  return cn(base, variants[variant], sizes[size], className);
}

export function Button({
  variant = "primary",
  size = "md",
  className,
  ...props
}: ComponentProps<"button"> & { variant?: Variant; size?: Size }) {
  return <button className={buttonClasses(variant, size, className)} {...props} />;
}

export function ButtonLink({
  href,
  variant = "primary",
  size = "md",
  className,
  children,
  prefetch,
}: {
  href: string;
  variant?: Variant;
  size?: Size;
  className?: string;
  children: ReactNode;
  prefetch?: boolean;
}) {
  return (
    <Link href={href} prefetch={prefetch} className={buttonClasses(variant, size, className)}>
      {children}
    </Link>
  );
}
