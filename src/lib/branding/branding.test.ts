import { describe, expect, it } from "vitest";
import { contrastText, resolveBranding } from ".";

describe("contrastText", () => {
  it("uses dark text on light accents and white on dark ones", () => {
    expect(contrastText("#a3e635")).toBe("#0b0d10");
    expect(contrastText("#ffffff")).toBe("#0b0d10");
    expect(contrastText("#1e3a8a")).toBe("#ffffff");
    expect(contrastText("#000000")).toBe("#ffffff");
  });
});

describe("resolveBranding", () => {
  it("falls back to env defaults when nothing is saved", () => {
    const b = resolveBranding(null);
    expect(b.appName).toBe("Fantasy League");
    expect(b.currencyName).toBe("Coins");
    expect(b.photoUploadsEnabled).toBe(false);
  });

  it("prefers the admin's saved values", () => {
    const b = resolveBranding({
      app_name: "Sunday Squad",
      logo_url: null,
      accent_color: "#1e3a8a",
      currency_name: "Clout",
      coin_picks_enabled: false,
      ai_enabled: true,
      photo_uploads_enabled: false,
    });
    expect(b).toMatchObject({ appName: "Sunday Squad", currencyName: "Clout", accentContrast: "#ffffff", coinPicksEnabled: false });
  });
});
