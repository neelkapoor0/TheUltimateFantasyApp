"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";

/** Sub-navigation inside a league. Scrolls sideways as more tabs arrive. */
export function LeagueTabs({ tabs }: { tabs: Array<{ href: string; label: string; exact?: boolean }> }) {
  const pathname = usePathname();
  return (
    <nav aria-label="League" className="no-scrollbar -mx-5 overflow-x-auto border-b border-line px-5">
      <ul className="flex gap-5">
        {tabs.map((tab) => {
          const active = tab.exact ? pathname === tab.href : pathname === tab.href || pathname.startsWith(`${tab.href}/`);
          return (
            <li key={tab.href}>
              <Link
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative inline-flex h-10 items-center whitespace-nowrap font-display text-lg font-extrabold uppercase tracking-wide transition",
                  active ? "text-text after:absolute after:inset-x-0 after:-bottom-px after:h-[3px] after:bg-accent" : "text-faint hover:text-text",
                )}
              >
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
