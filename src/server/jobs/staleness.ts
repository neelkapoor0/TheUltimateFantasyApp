/** How old each job's last success can get before the admin page flags it, in hours. */
export const STALE_AFTER_HOURS: Record<string, number> = {
  players: 36,
  schedule: 24,
  stats: 36,
  projections: 24 * 7,
  score: 24,
};

export function isStale(job: string, lastSuccessAt: string | null, now: number): boolean {
  if (!lastSuccessAt) return true;
  const limit = STALE_AFTER_HOURS[job];
  return limit !== undefined && now - Date.parse(lastSuccessAt) > limit * 3_600_000;
}

/** "3 hours ago", "2 days ago", "just now". */
export function ago(iso: string | null, now: number): string {
  if (!iso) return "never";
  const minutes = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (minutes < 2) return "just now";
  if (minutes < 90) return `${minutes} minutes ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 36) return `${hours} hours ago`;
  return `${Math.round(hours / 24)} days ago`;
}

/** Annotate sync rows with age and staleness, using the clock at call time. */
export function describeJobs<T extends { job: string; last_success_at: string | null }>(rows: T[]): Array<T & { stale: boolean; age: string }> {
  const now = Date.now();
  return rows.map((r) => ({ ...r, stale: isStale(r.job, r.last_success_at, now), age: ago(r.last_success_at, now) }));
}
