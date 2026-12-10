import { describe, expect, it } from "vitest";
import { ago, isStale } from "./staleness";

const NOW = Date.parse("2026-12-09T12:00:00Z");

describe("staleness", () => {
  it("flags jobs that never ran or ran too long ago", () => {
    expect(isStale("stats", null, NOW)).toBe(true);
    expect(isStale("stats", "2026-12-09T00:00:00Z", NOW)).toBe(false);
    expect(isStale("stats", "2026-12-07T00:00:00Z", NOW)).toBe(true);
    expect(isStale("projections", "2026-12-07T00:00:00Z", NOW)).toBe(false);
    expect(isStale("unknown-job", "2020-01-01T00:00:00Z", NOW)).toBe(false);
  });

  it("says how long ago in plain words", () => {
    expect(ago(null, NOW)).toBe("never");
    expect(ago("2026-12-09T11:59:30Z", NOW)).toBe("just now");
    expect(ago("2026-12-09T11:15:00Z", NOW)).toBe("45 minutes ago");
    expect(ago("2026-12-09T05:00:00Z", NOW)).toBe("7 hours ago");
    expect(ago("2026-12-06T12:00:00Z", NOW)).toBe("3 days ago");
  });
});
