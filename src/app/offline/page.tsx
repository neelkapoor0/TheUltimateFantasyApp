import type { Metadata } from "next";
import { copy } from "@/copy/en";
import { ButtonLink } from "@/components/ui/button";

export const metadata: Metadata = { title: "Offline" };

/** Cached by the service worker and shown when there's no connection. */
export default function OfflinePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-5 text-center">
      <p className="text-6xl" aria-hidden>
        📡
      </p>
      <h1 className="font-display text-2xl font-bold">{copy.offline.title}</h1>
      <p className="text-muted">{copy.offline.body}</p>
      <ButtonLink href="/home">{copy.offline.retry}</ButtonLink>
    </main>
  );
}
