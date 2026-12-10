/**
 * Age rules. We store only birth month and year (never a full birth date), so
 * age is a range, not a number. Every check rounds in the SAFE direction:
 *  - the 13+ gate uses the youngest possible age, so a 12-year-old is never let in;
 *  - "is a teen" uses the youngest possible age too, so anyone who might still be
 *    under 18 gets teen protections.
 * Both happen to use the same lower bound, which keeps the rule simple.
 *
 * The same math is mirrored in SQL (public.min_possible_age) so the database
 * enforces it even if someone bypasses the UI. Keep them in sync.
 */

export const MINIMUM_AGE = 13;
export const ADULT_AGE = 18;

export interface BirthMonthYear {
  /** 1-12 */
  month: number;
  year: number;
}

/**
 * Youngest age the person could be today. If today is in their birth month we
 * don't know whether their birthday has passed, so assume it hasn't.
 */
export function minPossibleAge(birth: BirthMonthYear, today: Date = new Date()): number {
  const year = today.getUTCFullYear();
  const month = today.getUTCMonth() + 1;
  const age = year - birth.year;
  return month > birth.month ? age : age - 1;
}

export function meetsMinimumAge(birth: BirthMonthYear, today: Date = new Date()): boolean {
  return minPossibleAge(birth, today) >= MINIMUM_AGE;
}

export function isTeen(birth: BirthMonthYear, today: Date = new Date()): boolean {
  return minPossibleAge(birth, today) < ADULT_AGE;
}

export function isValidBirth(birth: BirthMonthYear, today: Date = new Date()): boolean {
  return (
    Number.isInteger(birth.month) &&
    Number.isInteger(birth.year) &&
    birth.month >= 1 &&
    birth.month <= 12 &&
    birth.year >= 1900 &&
    birth.year <= today.getUTCFullYear()
  );
}

/** Years offered in the birth-year picker, newest first. Neutral: it does not
 * stop at the cutoff year, so the form doesn't telegraph the minimum age. */
export function birthYearOptions(today: Date = new Date()): number[] {
  const current = today.getUTCFullYear();
  const years: number[] = [];
  for (let y = current; y >= current - 100; y--) years.push(y);
  return years;
}
