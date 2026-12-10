import { describe, expect, it } from "vitest";
import { gradeForShare, gradeTrade, haulValue } from "./trade";

describe("trade grades", () => {
  it("calls an even swap fair for both sides", () => {
    expect(gradeTrade([5], [5])).toMatchObject({ a: "B", b: "B", aShare: 0.5 });
  });
  it("gives the star side the better grade", () => {
    const g = gradeTrade([8], [3]);
    expect(g.a).toBe("A+");
    expect(g.b).toBe("F");
  });
  it("discounts depth so bench filler doesn't beat a star", () => {
    expect(haulValue([3, 3, 3])).toBeLessThan(haulValue([7]));
    expect(gradeTrade([7], [3, 3, 3]).a).not.toBe("F");
  });
  it("ignores negative values and handles empty sides", () => {
    expect(haulValue([-2, 4])).toBe(4);
    expect(gradeTrade([], [])).toMatchObject({ a: "B", b: "B" });
    expect(gradeForShare(0.3)).toBe("F");
  });
});
