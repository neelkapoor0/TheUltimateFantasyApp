import { describe, expect, it } from "vitest";
import { num, parseCsv } from "./csv";
import { zonedTimeToUtc } from "./time";

describe("parseCsv", () => {
  it("handles quotes, commas and escaped quotes", () => {
    const rows = parseCsv('a,b,c\n1,"x, y","say ""hi"""\r\n2,,3\n');
    expect(rows).toEqual([
      { a: "1", b: "x, y", c: 'say "hi"' },
      { a: "2", b: "", c: "3" },
    ]);
  });
  it("handles newlines inside quotes and a missing final newline", () => {
    expect(parseCsv('a,b\n"line1\nline2",z')).toEqual([{ a: "line1\nline2", b: "z" }]);
  });
  it("reads numbers leniently", () => {
    expect(num("12.5")).toBe(12.5);
    expect(num("NA")).toBe(0);
    expect(num("")).toBe(0);
  });
});

describe("zonedTimeToUtc", () => {
  it("converts Eastern kickoffs in and out of daylight time", () => {
    expect(zonedTimeToUtc("2026-09-13", "13:00").toISOString()).toBe("2026-09-13T17:00:00.000Z");
    expect(zonedTimeToUtc("2026-12-13", "13:00").toISOString()).toBe("2026-12-13T18:00:00.000Z");
    expect(zonedTimeToUtc("2027-01-01", "20:15").toISOString()).toBe("2027-01-02T01:15:00.000Z");
  });
});
