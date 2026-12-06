/**
 * A mixed fraction written as text, as Excel's VALUE and arithmetic read it: a whole number, spaces,
 * then a fraction (`1 1/2`, `1,000 1/2`, `1 100/1`). The numerator and the denominator have up to
 * five digits each and are at most 32767; a zero denominator is no number. A sign stands before the
 * whole number and applies to the sum. The whole number is read by the caller. Pure.
 */

/** Reads a whole number (digits, perhaps in comma groups); null when it is none. */
export type WholeReader = (text: string) => number | null;

const MIXED_FRACTION = /^([-+]?)([\d,]+) +(\d{1,5})\/(\d{1,5})$/;
const LARGEST_PART = 32767;

/** Whether a numerator and denominator make a fraction Excel reads. */
const readableFraction = (numerator: number, denominator: number): boolean => denominator !== 0 && numerator <= LARGEST_PART && denominator <= LARGEST_PART;

/** The number the mixed fraction `text` stands for, or null when it is none. */
export function mixedFractionValue(text: string, readWhole: WholeReader): number | null {
  const [, sign = "", whole = "", numerator = "", denominator = ""] = MIXED_FRACTION.exec(text) ?? [];
  const wholeValue = whole === "" ? null : readWhole(whole);
  if (wholeValue === null || !readableFraction(Number(numerator), Number(denominator))) return null;
  const magnitude = wholeValue + Number(numerator) / Number(denominator);
  return sign === "-" ? -magnitude : magnitude;
}
