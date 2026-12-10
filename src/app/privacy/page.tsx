import type { Metadata } from "next";
import { getBranding } from "@/server/branding";
import { BrandMark } from "@/components/brand-mark";

export const metadata: Metadata = { title: "Privacy" };

/**
 * A plain-language privacy page template. Whoever runs an instance should read
 * it and adjust it for their situation (see docs/SAFETY.md).
 */
export default async function PrivacyPage() {
  const { appName } = await getBranding();
  return (
    <main className="mx-auto max-w-2xl space-y-6 px-5 py-10 leading-relaxed">
      <BrandMark />
      <h1 className="font-display text-[2rem] font-bold uppercase leading-none">Privacy</h1>
      <p className="text-muted">
        {appName} is a private fantasy football app run by an individual for their friends, using open-source
        software. This page explains, in plain language, what it stores and why.
      </p>
      <Section title="Who can use it">
        You must be at least 13. We ask for your birth month and year before you create an account. If you are under
        13, we don&apos;t create an account and we don&apos;t keep anything you entered.
      </Section>
      <Section title="What we store">
        Your email address (to sign in), a display name you choose, a built-in avatar, your birth month and year (to
        apply safety settings), your time zone, and the things you do in your leagues: rosters, lineups, trades,
        messages and picks.
      </Section>
      <Section title="What we don't do">
        No ads. No selling or sharing your data. No tracking or analytics scripts. No real money: coins in this app are
        fake, can&apos;t be bought, and can&apos;t be cashed in.
      </Section>
      <Section title="Who can see your stuff">
        Only people in your leagues see your display name, avatar, team and league activity. There are no public
        profiles and no direct messages. League commissioners can remove messages that break the rules.
      </Section>
      <Section title="Your choices">
        You can change your display name, avatar and notification quiet hours at any time. You can download your data
        or delete your account from your profile. Deleting your account removes your personal information.
      </Section>
      <Section title="Contact">Questions? Ask the person who runs this app (they invited you).</Section>
    </main>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="font-display text-xl font-bold">{title}</h2>
      <p className="text-muted">{children}</p>
    </section>
  );
}
