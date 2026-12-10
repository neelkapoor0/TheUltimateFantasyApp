import { describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { defaultSettings } from "@/domain/settings";

// The editors only reference these server actions; they're never called here.
vi.mock("@/server/actions/leagues", () => ({ saveLeagueSettings: vi.fn(), deleteLeague: vi.fn() }));

const editors = await import("@/components/leagues/settings/editors");

const ctx = (overrides: Partial<import("@/components/leagues/settings/editors").EditorContext> = {}) => ({
  leagueId: "00000000-0000-0000-0000-000000000000",
  canEdit: true,
  locks: {},
  askApplyMode: false,
  currencyName: "Coins",
  coinPicksAllowed: true,
  aiAllowed: true,
  hasMinor: false,
  ...overrides,
});

describe("settings editors render", () => {
  const settings = defaultSettings({ teamCount: 10 });

  it("renders every section with default settings", () => {
    const html = renderToString(
      <>
        <editors.GeneralEditor ctx={ctx()} saved={{ name: "Test", timeZone: "UTC", teamCount: 10 }} timeZones={["UTC"]} />
        <editors.ScoringEditor ctx={ctx()} saved={settings.scoring} />
        <editors.RosterEditor ctx={ctx()} saved={settings.roster} />
        <editors.LineupEditor ctx={ctx()} saved={settings.lineup} />
        <editors.WaiversEditor ctx={ctx()} saved={settings.waivers} />
        <editors.TradesEditor ctx={ctx()} saved={settings.trades} teamCount={10} />
        <editors.ScheduleEditor ctx={ctx()} saved={settings.schedule} teamCount={10} />
        <editors.DraftEditor ctx={ctx()} saved={settings.draft} />
        <editors.FunEditor ctx={ctx()} saved={settings.fun} />
      </>,
    );
    for (const title of ["Scoring", "Roster", "Waivers", "Trades", "Schedule &amp; playoffs", "Draft", "Fun &amp; safety"]) {
      expect(html).toContain(title);
    }
    expect(html).toContain("Passing yards");
  });

  it("shows locks and the teen AI cap", () => {
    const html = renderToString(
      <>
        <editors.RosterEditor ctx={ctx({ locks: { roster: "Locked for testing." } })} saved={settings.roster} />
        <editors.FunEditor ctx={ctx({ hasMinor: true })} saved={settings.fun} />
      </>,
    );
    expect(html).toContain("Locked for testing.");
    expect(html).toContain("under 18");
  });

  it("never uses money symbols or gambling words in rendered output", () => {
    const html = renderToString(<editors.FunEditor ctx={ctx()} saved={settings.fun} />);
    // Visible text only: drop React's inline script and all tags/attributes.
    const text = html.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<[^>]+>/g, " ");
    expect(text).toContain("Coin picks");
    expect(text).not.toMatch(/\$|\bbet\b|\bodds\b|\bwager/i);
  });
});
