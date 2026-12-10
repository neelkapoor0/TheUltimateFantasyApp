import type { ReactNode } from "react";
import { requireOnboardedUser, type CurrentUser } from "@/server/auth";

/**
 * Renders children with the signed-in, onboarded user, redirecting otherwise.
 * Always place inside <Suspense>: it reads the session cookie.
 */
export async function Authed({ children }: { children: (user: CurrentUser) => ReactNode | Promise<ReactNode> }) {
  const user = await requireOnboardedUser();
  return <>{await children(user)}</>;
}
