import "server-only";
import { cookies } from "next/headers";

/**
 * Remembers an invite code while someone signs up (which can involve an email
 * round trip), so they land back on the invite once onboarding is done.
 */
const PENDING_INVITE = "pending_invite";
export const INVITE_CODE = /^[A-Z2-9]{8}$/;

export async function rememberInvite(code: string) {
  if (!INVITE_CODE.test(code)) return;
  (await cookies()).set(PENDING_INVITE, code, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 3,
  });
}

/** Reads and clears the pending invite. */
export async function takePendingInvite(): Promise<string | null> {
  const store = await cookies();
  const code = store.get(PENDING_INVITE)?.value ?? null;
  if (code) store.delete(PENDING_INVITE);
  return code && INVITE_CODE.test(code) ? code : null;
}
