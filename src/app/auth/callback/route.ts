import { NextResponse, type NextRequest } from "next/server";
import { authLinkError } from "@/lib/auth-links";
import { safeNextPath } from "@/lib/routes";
import { createClient } from "@/lib/supabase/server";

/**
 * Landing point for email confirmation, password reset and Google sign-in
 * links. Exchanges the one-time code for a session cookie.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const next = safeNextPath(searchParams.get("next"));

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, origin));
    console.warn("[auth] code exchange failed:", error.code ?? error.message);
  }

  const reason = authLinkError({
    errorCode: searchParams.get("error_code"),
    error: searchParams.get("error"),
    hadCode: !!code,
    next,
  });
  return NextResponse.redirect(new URL(`/login?error=${reason}`, origin));
}
