import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { copy } from "@/copy/en";
import { publicEnv } from "@/lib/env";
import { isSignupBlocked, readRememberedAge } from "@/server/age-gate";
import { AgeGateForm } from "@/components/auth/age-gate-form";
import { BirthFields } from "@/components/auth/birth-fields";
import { GoogleButton } from "@/components/auth/google-button";
import { OrDivider } from "@/components/auth/divider";
import { SignupForm } from "@/components/auth/signup-form";

export const metadata: Metadata = { title: "Create an account" };

export default function SignupPage() {
  return (
    <div className="space-y-6">
      <h1 className="font-display text-[2rem] font-bold uppercase leading-none tracking-tight">{copy.signup.title}</h1>
      <Suspense fallback={<div className="h-72" />}>
        <SignupSteps />
      </Suspense>
      <p className="text-center text-sm text-muted">
        {copy.signup.haveAccount}{" "}
        <Link href="/login" className="font-semibold text-accent">
          {copy.signup.signInLink}
        </Link>
      </p>
    </div>
  );
}

/** Step 1: birthday question (before any account exists). Step 2: account. */
async function SignupSteps() {
  if (await isSignupBlocked()) redirect("/blocked");
  const age = await readRememberedAge();

  if (!age) return <AgeGateForm birthFields={<BirthFields />} />;

  return (
    <div className="space-y-6">
      {publicEnv.googleAuthEnabled ? (
        <>
          <GoogleButton label={copy.signup.google} next="/onboarding" />
          <OrDivider />
        </>
      ) : null}
      <SignupForm />
    </div>
  );
}
