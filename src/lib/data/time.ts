/**
 * Convert a wall-clock time in a given IANA zone to a UTC Date.
 * Used for NFL schedules, which list kickoffs in US Eastern time.
 */
export function zonedTimeToUtc(date: string, time: string, timeZone = "America/New_York"): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = (time || "13:00").split(":").map(Number);
  // First guess: treat the wall time as UTC, then correct by the zone's offset.
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const offset = zoneOffsetMinutes(new Date(guess), timeZone);
  const corrected = guess - offset * 60_000;
  // Re-check across DST boundaries.
  const offset2 = zoneOffsetMinutes(new Date(corrected), timeZone);
  return new Date(offset2 === offset ? corrected : guess - offset2 * 60_000);
}

/** Minutes the zone is ahead of UTC at that instant (New York in summer: -240). */
export function zoneOffsetMinutes(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return Math.round((asUtc - at.getTime()) / 60_000);
}
