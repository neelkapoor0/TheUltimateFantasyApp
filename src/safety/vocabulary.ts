/**
 * Words the UI must never use. The app has a fake-coin picks game and no real
 * money, and many players are teens, so we avoid all sportsbook vocabulary.
 * A unit test (vocabulary.test.ts) scans the UI source for these terms.
 *
 * Use instead: "pick", "coins on the line", "playoff chances", "underdog".
 */
export const BANNED_UI_TERMS: readonly string[] = [
  "bet",
  "bets",
  "betting",
  "bettor",
  "wager",
  "wagers",
  "wagering",
  "odds",
  "sportsbook",
  "bookie",
  "parlay",
  "parlays",
  "gamble",
  "gambling",
  "jackpot",
  "casino",
  "cash out",
  "cashout",
];

const termPattern = new RegExp(
  `\\b(${BANNED_UI_TERMS.map((t) => t.replace(/ /g, "\\s+")).join("|")})\\b`,
  "gi",
);

/** Strip // and block comments so code comments can explain the rule itself. */
export function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

export function findBannedTerms(text: string): string[] {
  return [...stripComments(text).matchAll(termPattern)].map((m) => m[0].toLowerCase());
}

/** Money symbols that must never appear in user-facing copy. */
export function findMoneySymbols(text: string): string[] {
  return [...text.matchAll(/[$€£¥]\s?\d|\b(USD|dollars?)\b/gi)].map((m) => m[0]);
}
