/**
 * How Excel's comparison operators order two numbers: each rounded to 15 significant digits of its
 * exact decimal value, an exact tie away from 0 (`(71*0.1)=(71/10)` and `(10^15+5)=(10^15+10)` are
 * TRUE, `(10^15+5)=10^15` FALSE), each rounded relative to itself (`0=1E-300` is FALSE). Pure.
 */

import { scientificParts } from "./fifteenDigits";

const SIGNIFICANT_DIGITS = 15;

/** -1, 0 or 1 as `left` is below, equal to or above `right`. */
const signOfGap = (left: number | string, right: number | string): number => {
  if (left === right) return 0;
  return left < right ? -1 : 1;
};

/** Negative, zero or positive as two finite magnitudes above 0 order at 15 digits. */
function compareMagnitudes(left: number, right: number): number {
  const leftParts = scientificParts(left, SIGNIFICANT_DIGITS);
  const rightParts = scientificParts(right, SIGNIFICANT_DIGITS);
  return signOfGap(leftParts.exponent, rightParts.exponent) || signOfGap(leftParts.digits, rightParts.digits);
}

/** Negative, zero or positive as `left` orders before, with or after `right` at 15 significant digits.
 *  Equal values, and a value that is not finite, compare as they are. */
export function compareAtFifteenDigits(left: number, right: number): number {
  if (left === right || !Number.isFinite(left) || !Number.isFinite(right)) return left - right;
  const signGap = signOfGap(Math.sign(left), Math.sign(right));
  if (signGap !== 0) return signGap;
  return left > 0 ? compareMagnitudes(left, right) : compareMagnitudes(-right, -left);
}
