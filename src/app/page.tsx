import { Suspense } from "react";
import { copy, fill } from "@/copy/en";
import { isSupabaseConfigured } from "@/lib/env";
import { getBranding } from "@/server/branding";
import { getCurrentUser } from "@/server/auth";
import { BrandMark } from "@/components/brand-mark";
import { ButtonLink } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/form-message";

export default async function LandingPage() {
  const branding = await getBranding();
  return (
    <main className="relative mx-auto flex min-h-dvh max-w-lg flex-col overflow-hidden px-5 pb-10 pt-[max(2rem,env(safe-area-inset-top))]">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-40 left-1/2 h-96 w-[40rem] -translate-x-1/2 rounded-full bg-accent/20 blur-3xl"
      />
      <BrandMark size="lg" />
      <section className="relative mt-14 space-y-5">
        <h1 className="font-display text-5xl font-bold leading-[0.95] tracking-tight">
          Your league.
          <br />
          <span className="text-accent">Your rules.</span>
        </h1>
        <p className="text-lg text-muted">{copy.landing.tagline}</p>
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

      <ul className="relative mt-12 grid gap-3">
        {copy.landing.features.map((feature) => (
          <li key={feature.title} className="flex gap-4 rounded-[var(--radius-card)] border border-line bg-surface p-4">
            <span className="text-3xl" aria-hidden>
              {feature.emoji}
            </span>
            <span>
              <span className="block font-display font-bold">{feature.title}</span>
              <span className="block text-sm text-muted">{fill(feature.body, { currency: branding.currencyName })}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-10 text-center text-xs text-faint">{copy.landing.footer}</p>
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
