import { Suspense } from "react";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { copy } from "@/copy/en";
import { getCurrentUser } from "@/server/auth";
import { BrandMark } from "@/components/brand-mark";
import { UpdatePasswordForm } from "@/components/auth/simple-email-form";

export const metadata: Metadata = { title: "New password" };

export default function UpdatePasswordPage() {
  return (
    <main className="mx-auto min-h-dvh w-full max-w-md space-y-8 px-5 py-10">
      <BrandMark />
      <h1 className="font-display text-[2rem] font-bold uppercase leading-none tracking-tight">{copy.resetPassword.title}</h1>
      <Suspense fallback={null}>
        <RequireRecoverySession />
      </Suspense>
    </main>
  );
}

async function RequireRecoverySession() {
  if (!(await getCurrentUser())) redirect("/login");
  return <UpdatePasswordForm />;
}
