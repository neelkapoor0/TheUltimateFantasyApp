import { describe, expect, it } from "vitest";
import { moveSentence, shortName } from "./broadcast";
import type { MoveRow } from "./transactions";

describe("shortName", () => {
  it("abbreviates first names and keeps suffixes and defenses", () => {
    expect(shortName("Patrick Mahomes")).toBe("P. Mahomes");
    expect(shortName("Amon-Ra St. Brown")).toBe("A. St. Brown");
    expect(shortName("Kenneth Walker III")).toBe("K. Walker III");
    expect(shortName("Seattle Seahawks D/ST")).toBe("Seahawks D/ST");
    expect(shortName("Cher")).toBe("Cher");
  });
});

describe("moveSentence", () => {
  const names: Record<string, string> = { a: "Gridiron Gang", b: "Sunday Scaries" };
  const teamName = (id: string) => names[id];
  const base: Omit<MoveRow, "kind"> = { id: "m1", teamId: "a", otherTeamId: null, coins: null, createdAt: "", items: [] };
  const item = (name: string, from: string | null, to: string | null) => ({ playerId: name, name, position: null, team: null, from, to });

  it("describes adds, drops, claims and trades with the right names", () => {
    const add = moveSentence({ ...base, kind: "add", items: [item("Puka Nacua", null, "a"), item("Zay Flowers", "a", null)] }, teamName);
    expect(add).toMatch(/Gridiron Gang/);
    expect(add).toMatch(/P\. Nacua/);
    expect(add).toMatch(/Z\. Flowers out/);
    expect(moveSentence({ ...base, kind: "drop", items: [item("Zay Flowers", "a", null)] }, teamName)).toMatch(/Z\. Flowers/);
    expect(moveSentence({ ...base, kind: "claim", coins: 12, items: [item("Puka Nacua", null, "a")] }, teamName)).toMatch(/12 coins/);
    const trade = moveSentence({ ...base, kind: "trade", otherTeamId: "b", items: [item("X Y", "a", "b")] }, teamName);
    expect(trade).toMatch(/Gridiron Gang/);
    expect(trade).toMatch(/Sunday Scaries/);
  });
});
