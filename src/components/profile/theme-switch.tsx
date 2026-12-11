"use client";

import { useSyncExternalStore } from "react";
import { copy } from "@/copy/en";
import { cn } from "@/lib/cn";
import { THEME_COOKIE, THEMES, themeFromCookie, type Theme } from "@/lib/theme";

const ICON: Record<Theme, string> = { system: "📱", light: "☀️", dark: "🌙" };

const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

/** Save the choice and apply it right away. */
function applyTheme(next: Theme) {
  document.cookie = `${THEME_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
  if (next === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = next;
  listeners.forEach((fn) => fn());
}

/** System / Light / Dark. Saved in a cookie that the root layout's script applies before paint. */
export function ThemeSwitch() {
  const theme = useSyncExternalStore(
    subscribe,
    () => themeFromCookie(document.cookie),
    () => "system" as Theme,
  );
  const choose = applyTheme;

  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold">{copy.profile.theme}</legend>
      <div role="radiogroup" className="grid grid-cols-3 gap-1 rounded-full bg-surface-2 p-1">
        {THEMES.map((t) => (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={theme === t}
            onClick={() => choose(t)}
            className={cn("flex h-10 items-center justify-center gap-1.5 rounded-full text-sm font-bold transition", theme === t ? "bg-surface text-text shadow" : "text-muted hover:text-text")}
          >
            <span aria-hidden>{ICON[t]}</span>
            {copy.profile.themes[t]}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
