"use client";

import { useEffect, useState } from "react";
import { copy, fill } from "@/copy/en";
import { Button } from "@/components/ui/button";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const DISMISS_KEY = "install-prompt-dismissed";

/**
 * Nudges people to install the PWA. iOS has no install API, so we show the
 * Share > Add to Home Screen steps. Hidden once installed or dismissed.
 */
export function InstallPrompt({ appName }: { appName: string }) {
  const [mode, setMode] = useState<"hidden" | "ios" | "prompt">("hidden");
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (standalone || localStorage.getItem(DISMISS_KEY)) return;

    const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent);
    // Deferred so the state change happens after mount, not during the effect body.
    const showIos = isIos ? window.setTimeout(() => setMode("ios"), 0) : undefined;

    const onPrompt = (event: Event) => {
      event.preventDefault();
      setDeferred(event as BeforeInstallPromptEvent);
      setMode("prompt");
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => {
      window.clearTimeout(showIos);
      window.removeEventListener("beforeinstallprompt", onPrompt);
    };
  }, []);

  if (mode === "hidden") return null;

  const dismiss = () => {
    localStorage.setItem(DISMISS_KEY, "1");
    setMode("hidden");
  };

  return (
    <div className="rounded-[var(--radius-card)] border border-accent/30 bg-accent/10 p-4">
      <p className="font-display font-bold">{fill(copy.home.installTitle, { app: appName })}</p>
      <p className="mt-1 text-sm text-muted">{mode === "ios" ? copy.home.installBodyIos : copy.home.installBody}</p>
      <div className="mt-3 flex gap-2">
        {mode === "prompt" && deferred ? (
          <Button
            size="sm"
            onClick={async () => {
              await deferred.prompt();
              await deferred.userChoice;
              dismiss();
            }}
          >
            {copy.home.installButton}
          </Button>
        ) : null}
        <Button size="sm" variant="ghost" onClick={dismiss}>
          {copy.common.cancel}
        </Button>
      </div>
    </div>
  );
}
