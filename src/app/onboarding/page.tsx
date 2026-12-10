import { Suspense } from "react";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { copy } from "@/copy/en";
import { getCurrentUser } from "@/server/auth";
import { readRememberedAge } from "@/server/age-gate";
import { BrandMark } from "@/components/brand-mark";
import { BirthFields } from "@/components/auth/birth-fields";
import { OnboardingForm } from "@/components/profile/onboarding-form";

export const metadata: Metadata = { title: "Welcome" };

export default function OnboardingPage() {
  return (
    <main className="mx-auto min-h-dvh w-full max-w-md space-y-8 px-5 pb-12 pt-[max(2rem,env(safe-area-inset-top))]">
      <BrandMark />
      <div className="space-y-2">
        <h1 className="font-display text-[2rem] font-bold uppercase leading-none tracking-tight">{copy.onboarding.title}</h1>
        <p className="text-muted">{copy.onboarding.subtitle}</p>
      </div>
      <Suspense fallback={<div className="h-96" />}>
        <Onboarding />
      </Suspense>
    </main>
  );
}

async function Onboarding() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.profile.onboarded_at) redirect("/home");

  // People who signed up with email answered the birthday question already.
  // Google sign-ups (or anyone whose answer expired) answer it here.
  const remembered = await readRememberedAge();
  return (
    <OnboardingForm
      askBirth={!remembered}
      birthFields={<BirthFields defaultMonth={remembered?.month} defaultYear={remembered?.year} />}
    />
  );
}
