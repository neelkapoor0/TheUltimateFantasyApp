"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { copy } from "@/copy/en";
import { isValidBirth, meetsMinimumAge } from "@/domain/age";
import { publicEnv } from "@/lib/env";
import { safeNextPath } from "@/lib/routes";
import { createClient } from "@/lib/supabase/server";
import { blockSignup, isSignupBlocked, readRememberedAge, rememberAge } from "@/server/age-gate";
import { errorState, type FormState } from "./form-state";

const emailSchema = z.email().max(254);
const passwordSchema = z
  .string()
  .min(8)
  .max(72)
  .regex(/[A-Za-z]/)
  .regex(/\d/);

function str(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

/** Step 1 of sign-up: the neutral birthday question. */
export async function submitAgeGate(_prev: FormState, formData: FormData): Promise<FormState> {
  if (await isSignupBlocked()) redirect("/blocked");

  const birth = { month: Number(str(formData, "birthMonth")), year: Number(str(formData, "birthYear")) };
  if (!isValidBirth(birth)) {
    return errorState(copy.signup.errors.ageRequired);
  }
  if (!meetsMinimumAge(birth)) {
    await blockSignup();
    redirect("/blocked");
  }
  await rememberAge(birth);
  redirect("/signup");
}

/** Step 2 of sign-up: email and password. */
export async function signUpWithEmail(_prev: FormState, formData: FormData): Promise<FormState> {
  if (await isSignupBlocked()) redirect("/blocked");
  if (!(await readRememberedAge())) return errorState(copy.signup.errors.ageRequired);

  const email = str(formData, "email");
  const password = typeof formData.get("password") === "string" ? (formData.get("password") as string) : "";
  const fieldErrors: Record<string, string> = {};
  if (!emailSchema.safeParse(email).success) fieldErrors.email = copy.signup.errors.invalidEmail;
  if (!passwordSchema.safeParse(password).success) fieldErrors.password = copy.signup.errors.weakPassword;
  if (Object.keys(fieldErrors).length) return errorState("", { fieldErrors, values: { email } });

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: `${publicEnv.siteUrl}/auth/callback?next=/onboarding` },
  });

  if (error) {
    const message = /weak|password/i.test(error.message)
      ? copy.signup.errors.weakPassword
      : /registered|exists/i.test(error.message)
        ? copy.signup.errors.taken
        : copy.common.somethingWrong;
    return errorState(message, { values: { email } });
  }

  // Email confirmation off: we're signed in already.
  if (data.session) redirect("/onboarding");
  return { status: "success", message: copy.signup.checkEmailBody };
}

export async function signInWithEmail(_prev: FormState, formData: FormData): Promise<FormState> {
  const email = str(formData, "email");
  const password = typeof formData.get("password") === "string" ? (formData.get("password") as string) : "";
  const next = safeNextPath(str(formData, "next"));

  if (!emailSchema.safeParse(email).success || !password) {
    return errorState(copy.login.errors.invalid, { values: { email } });
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    const message = /confirm/i.test(error.message) ? copy.login.errors.unconfirmed : copy.login.errors.invalid;
    return errorState(message, { values: { email } });
  }
  redirect(next);
}

/** Starts Google sign-in. Age is asked during onboarding if we don't have it yet. */
export async function signInWithGoogle(formData: FormData): Promise<void> {
  if (await isSignupBlocked()) redirect("/blocked");
  const next = safeNextPath(str(formData, "next"));
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${publicEnv.siteUrl}/auth/callback?next=${encodeURIComponent(next)}` },
  });
  if (error || !data.url) redirect("/login?error=oauth");
  redirect(data.url);
}

export async function requestPasswordReset(_prev: FormState, formData: FormData): Promise<FormState> {
  const email = str(formData, "email");
  if (emailSchema.safeParse(email).success) {
    const supabase = await createClient();
    await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${publicEnv.siteUrl}/auth/callback?next=/auth/update-password`,
    });
  }
  // Same answer either way, so this can't be used to discover who has an account.
  return { status: "success", message: copy.forgot.sent };
}

export async function updatePassword(_prev: FormState, formData: FormData): Promise<FormState> {
  const password = typeof formData.get("password") === "string" ? (formData.get("password") as string) : "";
  if (!passwordSchema.safeParse(password).success) {
    return errorState("", { fieldErrors: { password: copy.signup.errors.weakPassword } });
  }
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return errorState(copy.common.somethingWrong);
  redirect("/home");
}

export async function signOut(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/");
}
