import { describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { defaultSettings } from "@/domain/settings";

// Referenced by the components, never called during a render.
vi.mock("@/server/actions/season", () => ({ saveLineup: vi.fn(), generateSchedule: vi.fn(), startSeason: vi.fn() }));

const { LineupEditor } = await import("@/components/season/lineup-editor");
const { gameDetail } = await import("@/components/season/format");

const slots = defaultSettings().roster.slots;
const player = (over: Partial<import("@/components/season/lineup-editor").EditorPlayer> & { playerId: string; name: string }) => ({
  position: "RB" as const,
  team: "KC",
  injuryStatus: null,
  slot: "BENCH" as const,
  points: 0,
  projected: 0,
  locked: false,
  detail: "vs BUF · Sun 1:00 PM",
  ...over,
});

describe("lineup editor", () => {
  it("shows starters, bench, locks and the projected total", () => {
    const html = renderToString(
      <LineupEditor
        leagueId="l"
        teamId="t"
        week={3}
        slots={slots}
        editable
        players={[
          player({ playerId: "qb", name: "Quinn Back", position: "QB", slot: "QB", projected: 20.5, locked: true, points: 12 }),
          player({ playerId: "rb", name: "Runner Bee", slot: "RB", projected: 11.25 }),
          player({ playerId: "bn", name: "Bench Guy", slot: "BENCH", projected: 4 }),
        ]}
      />,
    );
    expect(html).toContain("Quinn Back");
    expect(html).toContain("Locked");
    expect(html).toContain("Bench Guy");
    // Starters' projections: 20.5 + 11.25.
    expect(html).toContain("31.8"); // 20.5 + 11.25, shown with one decimal
    expect(html).toContain("Save lineup");
  });

  it("read-only weeks explain why and hide the controls", () => {
    const html = renderToString(
      <LineupEditor leagueId="l" teamId="t" week={1} slots={slots} editable={false} readOnlyReason="This week is over." players={[player({ playerId: "rb", name: "Runner Bee", slot: "RB" })]} />,
    );
    expect(html).toContain("This week is over.");
    expect(html).not.toContain("Save lineup");
    expect(html).not.toContain(">Move<");
  });
});

describe("gameDetail", () => {
  it("formats kickoffs in the league's time zone, and byes", () => {
    const base = { opponent: "BUF", isHome: true, kickoff: "2026-09-13T17:00:00Z", done: false };
    expect(gameDetail({ ...base, game: "scheduled" }, "America/New_York")).toBe("vs BUF · Sun 1:00 PM");
    expect(gameDetail({ ...base, isHome: false, game: "final", done: true }, "UTC")).toBe("@ BUF · Final");
    expect(gameDetail({ ...base, game: "final" }, "UTC")).toBe("vs BUF · Final, stats pending");
    expect(gameDetail({ ...base, game: "bye", opponent: null }, "UTC")).toBe("Bye");
  });
});
