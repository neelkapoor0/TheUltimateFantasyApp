import type { Metadata } from "next";
import { copy } from "@/copy/en";
import { ButtonLink } from "@/components/ui/button";

export const metadata: Metadata = { title: "Sign up unavailable" };

/** Neutral message for anyone who doesn't meet the minimum age. */
export default function BlockedPage() {
  return (
    <div className="space-y-4">
      <h1 className="font-display text-2xl font-bold uppercase tracking-tight">{copy.blocked.title}</h1>
      <p className="text-muted">{copy.blocked.body}</p>
      <ButtonLink href="/" variant="secondary">
        {copy.blocked.home}
      </ButtonLink>
    </div>
  );
}
