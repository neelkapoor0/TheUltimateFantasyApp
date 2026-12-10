import "server-only";
import { redirect } from "next/navigation";
import { copy } from "@/copy/en";
import { getCurrentUser, type CurrentUser } from "@/server/auth";

/** Shared by the server action modules (which may only export async functions). */

export function str(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function uuid(formData: FormData, key: string): string | null {
  const value = str(formData, key);
  return UUID.test(value) ? value : null;
}

/**
 * Our database functions raise friendly, human-written messages for rule
 * violations. Show those; hide anything else (internal details).
 */
const FRIENDLY_CODES = new Set(["42501", "22023", "54000", "55000", "P0001", "P0002", "23505", "28000"]);
export function dbMessage(error: { code?: string; message?: string } | null): string {
  if (error?.code && FRIENDLY_CODES.has(error.code) && error.message) return error.message;
  if (error) console.error("[actions] database error", error.code, error.message);
  return copy.common.somethingWrong;
}

export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!user.profile.onboarded_at) redirect("/onboarding");
  return user;
}
