import { describe, expect, it } from "vitest";
import { birthYearOptions, isTeen, isValidBirth, meetsMinimumAge, minPossibleAge } from ".";

const on = (iso: string) => new Date(`${iso}T12:00:00Z`);

describe("minPossibleAge", () => {
  it("counts a full year once the birth month has passed", () => {
    expect(minPossibleAge({ month: 3, year: 2013 }, on("2026-12-09"))).toBe(13);
  });

  it("assumes the birthday has not happened yet during the birth month", () => {
    // Born some day in Dec 2013. On Dec 9 2026 they may still be 12.
    expect(minPossibleAge({ month: 12, year: 2013 }, on("2026-12-09"))).toBe(12);
    expect(minPossibleAge({ month: 12, year: 2013 }, on("2027-01-01"))).toBe(13);
  });

  it("subtracts a year before the birth month", () => {
    expect(minPossibleAge({ month: 6, year: 2010 }, on("2026-02-01"))).toBe(15);
  });
});

describe("meetsMinimumAge (13+ gate)", () => {
  it("blocks anyone who might be 12", () => {
    expect(meetsMinimumAge({ month: 12, year: 2013 }, on("2026-12-31"))).toBe(false);
    expect(meetsMinimumAge({ month: 1, year: 2014 }, on("2026-12-31"))).toBe(false);
  });

  it("allows someone who is certainly 13", () => {
    expect(meetsMinimumAge({ month: 11, year: 2013 }, on("2026-12-01"))).toBe(true);
  });
});

describe("isTeen", () => {
  it("treats anyone who might be under 18 as a teen", () => {
    expect(isTeen({ month: 12, year: 2008 }, on("2026-12-09"))).toBe(true);
    expect(isTeen({ month: 11, year: 2008 }, on("2026-12-09"))).toBe(false);
    expect(isTeen({ month: 5, year: 1990 }, on("2026-12-09"))).toBe(false);
  });
});

describe("isValidBirth", () => {
  it("rejects impossible values", () => {
    const today = on("2026-12-09");
    expect(isValidBirth({ month: 0, year: 2000 }, today)).toBe(false);
    expect(isValidBirth({ month: 13, year: 2000 }, today)).toBe(false);
    expect(isValidBirth({ month: 5, year: 2027 }, today)).toBe(false);
    expect(isValidBirth({ month: 5, year: 1899 }, today)).toBe(false);
    expect(isValidBirth({ month: 5.5, year: 2000 }, today)).toBe(false);
    expect(isValidBirth({ month: 5, year: 2000 }, today)).toBe(true);
  });
});

describe("birthYearOptions", () => {
  it("does not reveal the cutoff by starting at the current year", () => {
    const years = birthYearOptions(on("2026-12-09"));
    expect(years[0]).toBe(2026);
    expect(years).toHaveLength(101);
  });
});
