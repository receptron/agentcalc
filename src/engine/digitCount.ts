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

/** ROUND's places: the count snapped to a near whole number, then truncated (`ROUND(x,1.9999999)` keeps two). */
export const roundDigits = (digits: number): number => Math.trunc(snappedToWhole(digits));
