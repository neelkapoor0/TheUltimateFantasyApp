/**
 * Route access rules, shared by the proxy and tests.
 * Public routes work signed out; everything else needs a session.
 */

const PUBLIC_EXACT = new Set(["/", "/login", "/signup", "/forgot-password", "/offline", "/privacy", "/blocked"]);
const PUBLIC_PREFIXES = ["/auth/", "/api/jobs/", "/invite/"];
/** Signed-in users are bounced away from these to the app home. */
const AUTH_PAGES = new Set(["/login", "/signup"]);

export function isPublicPath(pathname: string): boolean {
  if (PUBLIC_EXACT.has(pathname)) return true;
  return PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

export function isAuthPage(pathname: string): boolean {
  return AUTH_PAGES.has(pathname);
}

/**
 * Only allow redirects to same-site relative paths, so a crafted
 * `?next=https://evil.example` link can't send people off-site.
 */
export function safeNextPath(next: string | null | undefined, fallback = "/home"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) {
    return fallback;
  }
  return next;
}
