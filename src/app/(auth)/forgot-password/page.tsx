import type { Metadata } from "next";
import { copy } from "@/copy/en";
import { ForgotPasswordForm } from "@/components/auth/simple-email-form";

export const metadata: Metadata = { title: "Reset password" };

export default function ForgotPasswordPage() {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="font-display text-[2rem] font-bold uppercase leading-none tracking-tight">{copy.forgot.title}</h1>
        <p className="text-muted">{copy.forgot.body}</p>
      </div>
      <ForgotPasswordForm />
    </div>
  );
}
