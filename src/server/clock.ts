import "server-only";
import { cacheLife } from "next/cache";

/**
 * The current year, cached for a day. Cache Components forbids reading the
 * clock while prerendering a page (it would freeze at build time), so UI that
 * only needs the year uses this. Rule enforcement (lineup locks, waivers) must
 * NEVER use cached time: it uses the database clock instead.
 */
export async function getCurrentYear(): Promise<number> {
  "use cache";
  cacheLife("days");
  return new Date().getUTCFullYear();
}
