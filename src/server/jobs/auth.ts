import "server-only";
import { timingSafeEqual } from "node:crypto";
import { serverEnv } from "@/lib/server-env";

/** Jobs are called by pg_cron (or Vercel Cron) with `Authorization: Bearer <CRON_SECRET>`. */
export function isAuthorizedJobRequest(header: string | null): boolean {
  const secret = serverEnv.cronSecret;
  if (!secret || secret.length < 16 || !header?.startsWith("Bearer ")) return false;
  const given = Buffer.from(header.slice(7));
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
