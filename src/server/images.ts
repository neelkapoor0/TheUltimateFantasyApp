import "server-only";
import { nflColor } from "@/lib/nfl-colors";
import { normalizeTeam } from "@/providers/teams";

/**
 * Headshots and NFL logos, proxied so phones never talk to Sleeper or ESPN
 * directly. Each image is fetched once, kept in a small in-memory LRU, and
 * served with long cache headers. Anything missing (or a bad id) gets a
 * drawn badge instead, always with a 200 so the page never logs an error.
 */

const MAX_ENTRIES = 400;
const cache = new Map<string, { body: ArrayBuffer; type: string }>();
// Recently missing images (e.g. rookies without a headshot yet), so we don't ask again for an hour.
const misses = new Map<string, number>();
const MISS_MS = 3_600_000;

const HIT_HEADERS = "public, max-age=604800, s-maxage=604800, stale-while-revalidate=86400";
const FALLBACK_HEADERS = "public, max-age=3600, s-maxage=3600";

/** Sleeper player ids are digits; D/ST "players" use their team abbreviation. */
export function isPlayerId(id: string): boolean {
  return /^\d{1,8}$/.test(id);
}

export function playerPhotoUrl(id: string): string {
  return `https://sleepercdn.com/content/nfl/players/thumb/${id}.jpg`;
}

export function teamLogoUrls(team: string): string[] {
  const t = team.toLowerCase();
  return [`https://sleepercdn.com/images/team_logos/nfl/${t}.png`, `https://a.espncdn.com/i/teamlogos/nfl/500/${t}.png`];
}

async function fetchImage(url: string): Promise<{ body: ArrayBuffer; type: string } | null> {
  const hit = cache.get(url);
  if (hit) {
    // Refresh its spot in the LRU.
    cache.delete(url);
    cache.set(url, hit);
    return hit;
  }
  const missedAt = misses.get(url);
  if (missedAt && Date.now() - missedAt < MISS_MS) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(6000), headers: { "user-agent": "szn-fantasy/1.0" } });
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !type.startsWith("image/")) {
      misses.set(url, Date.now());
      if (misses.size > MAX_ENTRIES) misses.delete(misses.keys().next().value!);
      return null;
    }
    const entry = { body: await res.arrayBuffer(), type };
    cache.set(url, entry);
    if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value!);
    return entry;
  } catch {
    return null;
  }
}

/** Up to three letters for a fallback badge. */
export function cleanInitials(raw: string | null | undefined): string {
  return (raw ?? "").replace(/[^A-Za-z0-9]/g, "").slice(0, 3).toUpperCase();
}

function escapeXml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** A square badge: the letters on the team color. */
export function badgeSvg(text: string, team: string | null): string {
  const color = nflColor(team);
  const label = escapeXml(text || "?");
  const size = label.length > 2 ? 34 : 40;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100"><rect width="100" height="100" fill="${color}"/><text x="50" y="50" dy="0.35em" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-weight="800" font-size="${size}" fill="#ffffff">${label}</text></svg>`;
}

function imageResponse(entry: { body: ArrayBuffer; type: string }): Response {
  return new Response(entry.body, { headers: { "content-type": entry.type, "cache-control": HIT_HEADERS } });
}

function badgeResponse(text: string, team: string | null): Response {
  return new Response(badgeSvg(text, team), { headers: { "content-type": "image/svg+xml", "cache-control": FALLBACK_HEADERS } });
}

/** A team logo, or the abbreviation on the team color. */
export async function teamLogoResponse(rawTeam: string): Promise<Response> {
  const team = normalizeTeam(rawTeam);
  if (!team) return badgeResponse(cleanInitials(rawTeam) || "FA", null);
  for (const url of teamLogoUrls(team)) {
    const entry = await fetchImage(url);
    if (entry) return imageResponse(entry);
  }
  return badgeResponse(team, team);
}

/** A player's headshot; D/ST ids get the team logo; anything else gets initials. */
export async function playerPhotoResponse(id: string, team: string | null, initials: string | null): Promise<Response> {
  if (!isPlayerId(id) && normalizeTeam(id)) return teamLogoResponse(id);
  const t = normalizeTeam(team);
  if (isPlayerId(id)) {
    const entry = await fetchImage(playerPhotoUrl(id));
    if (entry) return imageResponse(entry);
  }
  return badgeResponse(cleanInitials(initials), t);
}
