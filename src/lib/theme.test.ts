import { describe, expect, it } from "vitest";
import { parseTheme, themeFromCookie } from "./theme";

describe("theme cookie", () => {
  it("reads light/dark and falls back to system", () => {
    expect(themeFromCookie("a=1; szn-theme=dark; b=2")).toBe("dark");
    expect(themeFromCookie("szn-theme=light")).toBe("light");
    expect(themeFromCookie("szn-theme=neon")).toBe("system");
    expect(themeFromCookie("")).toBe("system");
    expect(parseTheme(undefined)).toBe("system");
  });
});
