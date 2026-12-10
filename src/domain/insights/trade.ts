/**
 * Trade grades: each side's haul by rest-of-season value (value over a
 * replacement player, per game), with depth discounted so three bench guys
 * don't "beat" one star. Re-graded as values change, so old trades get
 * receipts.
 */

export type TradeGrade = "A+" | "A" | "B+" | "B" | "C" | "D" | "F";

/** Each extra player counts for less: 1, 0.6, 0.35, 0.2… */
const DEPTH = [1, 0.6, 0.35, 0.2, 0.1];

export function haulValue(values: number[]): number {
  return [...values]
    .map((v) => Math.max(0, v))
    .sort((a, b) => b - a)
    .reduce((n, v, i) => n + v * (DEPTH[i] ?? 0.05), 0);
}

/** Grade from a side's share of the total value (0.5 = dead even). */
export function gradeForShare(share: number): TradeGrade {
  if (share >= 0.66) return "A+";
  if (share >= 0.58) return "A";
  if (share >= 0.53) return "B+";
  if (share >= 0.47) return "B";
  if (share >= 0.42) return "C";
  if (share >= 0.34) return "D";
  return "F";
}

/** Grades for both sides from the values of what each receives. */
export function gradeTrade(aGets: number[], bGets: number[]): { a: TradeGrade; b: TradeGrade; aShare: number } {
  const a = haulValue(aGets);
  const b = haulValue(bGets);
  const share = a + b > 0 ? a / (a + b) : 0.5;
  return { a: gradeForShare(share), b: gradeForShare(1 - share), aShare: Math.round(share * 1000) / 1000 };
}
