import "server-only";
import { cookies } from "next/headers";
import type { BirthMonthYear } from "@/domain/age";

/**
 * The age question is asked BEFORE an account exists, so we never collect an
 * email from someone under 13. The answer rides along in a short-lived,
 * httpOnly cookie until onboarding saves it to the profile.
 *
 * A blocked answer sets a separate cookie so the form can't simply be
 * resubmitted with a different year (a common age-gate recommendation).
 */
const AGE_OK = "age_ok";
const AGE_BLOCK = "age_block";

const secure = process.env.NODE_ENV === "production";

export async function rememberAge(birth: BirthMonthYear) {
  (await cookies()).set(AGE_OK, `${birth.month}-${birth.year}`, {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: 60 * 60, // one hour to finish signing up
  });
}

export async function readRememberedAge(): Promise<BirthMonthYear | null> {
  const value = (await cookies()).get(AGE_OK)?.value;
  const match = value?.match(/^(\d{1,2})-(\d{4})$/);
  if (!match) return null;
  return { month: Number(match[1]), year: Number(match[2]) };
}

export async function forgetAge() {
  (await cookies()).delete(AGE_OK);
}

export async function blockSignup() {
  const store = await cookies();
  store.delete(AGE_OK);
  store.set(AGE_BLOCK, "1", {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: 60 * 60 * 24, // a day
  });
}

export async function isSignupBlocked(): Promise<boolean> {
  return (await cookies()).get(AGE_BLOCK)?.value === "1";
}
