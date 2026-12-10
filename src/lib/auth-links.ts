/**
 * Why an email or sign-in link didn't finish signing someone in, so the
 * login page can say something useful instead of "something went wrong".
 */
export type AuthLinkError = "confirmed" | "expired" | "reset_elsewhere" | "link";

export const AUTH_LINK_ERRORS: readonly AuthLinkError[] = ["confirmed", "expired", "reset_elsewhere", "link"];

export function authLinkError({
  errorCode,
  error,
  hadCode,
  next,
}: {
  /** Supabase's `error_code` query param (e.g. "otp_expired"). */
  errorCode: string | null;
  /** Supabase's `error` query param (e.g. "access_denied"). */
  error: string | null;
  /** A one-time code arrived, but exchanging it failed. */
  hadCode: boolean;
  next: string;
}): AuthLinkError {
  if (errorCode === "otp_expired" || /expired|invalid/i.test(errorCode ?? "")) return "expired";
  if (error) return "link";
  if (hadCode) {
    // The code only works in the browser that started the flow (PKCE). For
    // sign-up, Supabase has already confirmed the email before redirecting
    // here, so the person just needs to sign in.
    return next.startsWith("/auth/update-password") ? "reset_elsewhere" : "confirmed";
  }
  return "link";
}

export function isAuthLinkError(value: string | null | undefined): value is AuthLinkError {
  return !!value && (AUTH_LINK_ERRORS as readonly string[]).includes(value);
}
