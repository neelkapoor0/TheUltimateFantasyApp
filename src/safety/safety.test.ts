import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { checkText, isClean, normalizeCustomWord } from "./word-filter";
import { findBannedTerms, findMoneySymbols, stripComments } from "./vocabulary";

const SRC = join(__dirname, "..");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

describe("word filter", () => {
  it("flags common profanity, including obfuscated spellings", () => {
    expect(isClean("what the fuck")).toBe(false);
    expect(isClean("f u c k")).toBe(true); // spaced-out letters are a known gap
    expect(isClean("fuuuuck this team")).toBe(false);
    expect(isClean("sh1t trade")).toBe(false);
  });

  it("leaves normal fantasy talk alone", () => {
    for (const text of [
      "Great pickup off waivers!",
      "My running back is cooked",
      "Hard pass on that trade",
      "Assassins of the gridiron",
      "Scunthorpe United fan here",
    ]) {
      expect(isClean(text), text).toBe(true);
    }
  });

  it("supports an instance's own block list with word boundaries", () => {
    expect(isClean("you are a doofus", ["doofus"])).toBe(false);
    expect(isClean("doofusville is a place", ["doofus"])).toBe(true);
    expect(checkText("doofus doofus", ["doofus"]).matchCount).toBe(2);
  });

  it("only accepts simple custom words", () => {
    expect(normalizeCustomWord("  Bad   Word ")).toBe("bad word");
    expect(normalizeCustomWord("a")).toBeNull();
    expect(normalizeCustomWord("evil|regex")).toBeNull();
  });
});

describe("no gambling vocabulary in the UI", () => {
  const uiDirs = ["app", "components", "copy", "features"].map((d) => join(SRC, d));
  const files = uiDirs
    .flatMap((dir) => {
      try {
        return walk(dir);
      } catch {
        return [];
      }
    })
    .filter((f) => /\.(tsx?|md)$/.test(f) && !f.endsWith(".test.ts"));

  it("finds UI files to scan", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(files.map((f) => [relative(SRC, f), f]))("%s has no banned terms", (_name, file) => {
    expect(findBannedTerms(readFileSync(file, "utf8"))).toEqual([]);
  });

  it("copy files show no real-money amounts", () => {
    for (const file of files.filter((f) => f.includes(`${join("src", "copy")}`))) {
      expect(findMoneySymbols(readFileSync(file, "utf8")), file).toEqual([]);
    }
  });

  it("detects the terms it is meant to catch", () => {
    expect(findBannedTerms("Place your bets! Great odds tonight.")).toEqual(["bets", "odds"]);
    expect(findBannedTerms("Cash  out anytime")).toEqual(["cash  out"]);
    expect(findBannedTerms("A better pick, between friends")).toEqual([]);
    expect(findMoneySymbols("Win $50 today")).toEqual(["$5"]);
    expect(findMoneySymbols("Template `${name}` here")).toEqual([]);
  });

  it("ignores comments that explain the rule", () => {
    expect(stripComments("// no betting here\nconst x = 1; /* odds */")).not.toMatch(/betting|odds/);
  });
});
