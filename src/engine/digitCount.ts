/**
 * How ROUND, ROUNDUP, ROUNDDOWN and TRUNC read their digit count. Excel truncates it toward zero, so
 * `ROUND(2.567,1.9)` rounds to one place; used as written, 10^1.9 scaled the number instead.
 */

// Excel's tolerance for a count that is a whole number but for binary noise (formulon's kNearIntegerSnap).
const NEAR_WHOLE_TOLERANCE = 2 ** -22;

/** `value` as the whole number it lies within the tolerance of, or `value` itself. */
export function snappedToWhole(value: number): number {
  const nearest = Math.round(value);
  return Math.abs(value - nearest) <= NEAR_WHOLE_TOLERANCE ? nearest : value;
}

/** ROUNDUP's, ROUNDDOWN's and TRUNC's places: the count truncated toward zero. */
export const truncatedDigits = (digits: number): number => Math.trunc(digits);

/** A whole-number argument as Excel reads most of them: snapped to a near whole number, then
 *  truncated toward zero (`INDEX(x,1.9999999)` is row 2, `INDEX(x,1.9)` row 1). */
export const snappedWhole = (value: number): number => Math.trunc(snappedToWhole(value));

/** ROUND's places: the count read as `snappedWhole` reads it (`ROUND(x,1.9999999)` keeps two). */
export const roundDigits = snappedWhole;
