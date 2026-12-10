"use client";

import { useState, useSyncExternalStore } from "react";
import { leagueCopy } from "@/copy/leagues";
import { fill } from "@/copy/en";
import { Button } from "@/components/ui/button";

/** Shows an invite link with Copy and (on phones) native Share. */
export function InviteLink({ url, code, leagueName }: { url: string; code: string; leagueName: string }) {
  const [copied, setCopied] = useState(false);
  // Read on the client only, so server and client HTML match.
  const canShare = useSyncExternalStore(noopSubscribe, () => "share" in navigator, () => false);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked: the link is still visible to copy by hand */
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface-2 px-4 py-3">
        <span className="truncate text-sm text-muted" title={url}>
          {url.replace(/^https?:\/\//, "")}
        </span>
        <span className="shrink-0 font-mono text-sm font-bold tracking-widest">{code}</span>
      </div>
      <div className="flex gap-2">
        <Button type="button" variant="secondary" size="sm" className="flex-1" onClick={copyLink}>
          {copied ? leagueCopy.home.copied : leagueCopy.home.copy}
        </Button>
        {canShare ? (
          <Button
            type="button"
            size="sm"
            className="flex-1"
            onClick={() => navigator.share({ title: leagueName, text: fill(leagueCopy.home.shareText, { league: leagueName }), url }).catch(() => {})}
          >
            {leagueCopy.home.share}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

const noopSubscribe = () => () => {};
