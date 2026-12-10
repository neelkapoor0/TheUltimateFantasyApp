"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";

/**
 * Share an image card: the phone's share sheet when it can take files
 * (straight into a group chat or a story), otherwise open the image.
 */
export function ShareButton({ href, filename, label = "Share", className }: { href: string; filename: string; label?: string; className?: string }) {
  const [busy, setBusy] = useState(false);
  async function share() {
    setBusy(true);
    try {
      const res = await fetch(href);
      if (!res.ok) throw new Error(String(res.status));
      const file = new File([await res.blob()], filename, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file] });
      } else {
        window.open(href, "_blank", "noopener");
      }
    } catch (e) {
      // Closing the share sheet is not an error worth showing.
      if (!(e instanceof DOMException && e.name === "AbortError")) window.open(href, "_blank", "noopener");
    } finally {
      setBusy(false);
    }
  }
  return (
    <button
      type="button"
      onClick={share}
      disabled={busy}
      className={cn("inline-flex h-8 items-center gap-1.5 border border-line bg-surface-2 px-3 font-mono text-[11px] font-bold uppercase tracking-wider text-text hover:border-accent", className)}
    >
      <span aria-hidden>↗</span>
      {busy ? "…" : label}
    </button>
  );
}
