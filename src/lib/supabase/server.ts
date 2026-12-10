import "server-only";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { publicEnv } from "@/lib/env";

/**
 * A Supabase client for Server Components, Server Actions and Route Handlers.
 * It acts as the signed-in user, so row-level security applies.
 * Create a new one per request; never share it.
 */
export async function createClient() {
  const cookieStore = await cookies();
  // Loading the session compares token expiry with the clock, which is
  // request-time IO: without this, runtime prerendering (instant navigation
  // validation) reports "Date.now() while prerendering".
  await io();
  return createServerClient(publicEnv.supabaseUrl, publicEnv.supabasePublishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Called from a Server Component, where cookies are read-only.
          // The proxy refreshes the session, so this is safe to ignore.
        }
      },
    },
  });
}
