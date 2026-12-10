import { NextResponse, type NextRequest } from "next/server";
import { INVITE_CODE, rememberInvite } from "@/server/pending-invite";

/** Signed-out visitors pass through here so the invite survives sign-up. */
export async function GET(request: NextRequest, ctx: RouteContext<"/invite/[code]/start">) {
  const { code: raw } = await ctx.params;
  const code = raw.toUpperCase();
  if (!INVITE_CODE.test(code)) return NextResponse.redirect(new URL("/", request.url));
  await rememberInvite(code);
  const to = request.nextUrl.searchParams.get("to");
  const target =
    to === "login" ? `/login?next=${encodeURIComponent(`/invite/${code}`)}` : to === "onboarding" ? "/onboarding" : "/signup";
  return NextResponse.redirect(new URL(target, request.url));
}
