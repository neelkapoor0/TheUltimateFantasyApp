import { Suspense } from "react";
import { copy, fill } from "@/copy/en";
import { isSupabaseConfigured } from "@/lib/env";
import { getBranding } from "@/server/branding";
import { getCurrentUser } from "@/server/auth";
import { BrandMark } from "@/components/brand-mark";
import { ButtonLink } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/form-message";
import { Tag } from "@/components/ui/tag";

/** Sample stats for the hero: what the app shows you every week. */
const HERO_STATS = [
  { tag: "FRAUD WATCH", tone: "bad" as const, text: "9-4 with the 8th most points. The schedule is carrying." },
  { tag: "HEATING UP", tone: "hot" as const, text: "Your RB1 is +38% over his last 3 games." },
  { tag: "BENCHED IT", tone: "gold" as const, text: "31.4 points left on your bench. Again." },
];

export default async function LandingPage() {
  const branding = await getBranding();
  return (
    <main className="relative mx-auto flex min-h-dvh max-w-lg flex-col px-5 pb-10 pt-[max(1.5rem,env(safe-area-inset-top))]">
      <div className="flex items-center justify-between">
        <BrandMark />
        <span className="chyron text-faint">13+ · free · no real money</span>
      </div>

      <section className="relative mt-12">
        <h1 className="headline text-[5.5rem]">
          It&apos;s
          <br />
          <span className="bg-accent px-2 text-accent-contrast">your</span>
          <br />
          SZN.
        </h1>
        <p className="mt-5 max-w-sm text-lg text-muted">{copy.landing.tagline}</p>
      </section>

      {!isSupabaseConfigured() ? (
        <div className="mt-8 space-y-2">
          <FormMessage tone="info">{copy.setup.body}</FormMessage>
        </div>
      ) : (
        <div className="relative mt-8 space-y-3">
          <Suspense fallback={<div className="h-28" />}>
            <CallToAction />
          </Suspense>
        </div>
      )}

      <ul className="mt-10 space-y-2" aria-label="What you'll see every week">
        {HERO_STATS.map((s, i) => (
          <li key={s.tag} className="animate-rise flex items-start gap-3 border border-line bg-surface p-3 rounded-2xl" style={{ animationDelay: `${i * 90}ms` }}>
            <Tag tone={s.tone}>{s.tag}</Tag>
            <span className="text-sm text-text/90">{s.text}</span>
          </li>
        ))}
      </ul>

      <ul className="mt-10 grid gap-px border border-line bg-line rounded-2xl">
        {copy.landing.features.map((feature, i) => (
          <li key={feature.title} className="flex gap-4 bg-bg p-4">
            <span className="score w-8 shrink-0 text-3xl text-accent">{String(i + 1).padStart(2, "0")}</span>
            <span>
              <span className="block font-display text-xl font-extrabold leading-tight">
                <span aria-hidden className="mr-1.5">
                  {feature.emoji}
                </span>
                {feature.title}
              </span>
              <span className="mt-1 block text-sm text-muted">{fill(feature.body, { currency: branding.currencyName })}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="chyron mt-10 text-center text-faint">{copy.landing.footer}</p>
    </main>
  );
}

async function CallToAction() {
  const user = await getCurrentUser();
  if (user) {
    return (
      <ButtonLink href="/home" size="lg">
        {copy.landing.openApp}
      </ButtonLink>
    );
  }
  return (
    <>
      <ButtonLink href="/signup" size="lg">
        {copy.landing.getStarted}
      </ButtonLink>
      <ButtonLink href="/login" size="lg" variant="secondary">
        {copy.landing.signIn}
      </ButtonLink>
    </>
  );
}
