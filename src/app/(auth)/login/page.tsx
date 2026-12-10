import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { copy } from "@/copy/en";
import { publicEnv } from "@/lib/env";
import { isAuthLinkError } from "@/lib/auth-links";
import { safeNextPath } from "@/lib/routes";
import { GoogleButton } from "@/components/auth/google-button";
import { OrDivider } from "@/components/auth/divider";
import { LoginForm } from "@/components/auth/login-form";
import { FormMessage } from "@/components/ui/form-message";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <div className="space-y-6">
      <h1 className="font-display text-[2rem] font-bold uppercase leading-none tracking-tight">{copy.login.title}</h1>
      <Suspense fallback={<div className="h-72" />}>
        <LoginOptions searchParams={searchParams} />
      </Suspense>
      <p className="text-center text-sm text-muted">
        {copy.login.noAccount}{" "}
        <Link href="/signup" className="font-semibold text-accent">
          {copy.login.signUpLink}
        </Link>
      </p>
    </div>
  );
}

async function LoginOptions({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const params = await searchParams;
  const next = safeNextPath(typeof params.next === "string" ? params.next : null);
  const error = typeof params.error === "string" ? params.error : null;
  const linkError = isAuthLinkError(error) ? error : error ? "link" : null;
  return (
    <div className="space-y-6">
      {linkError ? (
        <FormMessage tone={linkError === "confirmed" ? "success" : "error"}>{copy.login.linkErrors[linkError]}</FormMessage>
      ) : null}
      {publicEnv.googleAuthEnabled ? (
        <>
          <GoogleButton label={copy.login.google} next={next} />
          <OrDivider />
        </>
      ) : null}
      <LoginForm next={next} />
    </div>
  );
}
