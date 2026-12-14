/**
 * An interval end centre ± c·√s rounded to a double once: the centre exact, c the double it is, and √s
 * bracketed between two integers at a precision raised until both ends of the bracket round alike. Pure.
 */

import { integerRoot, nearestOf, plus, ratio, unitsOf, UNIT_EXPONENT, type Rational } from "./exactRational";

// √s is first taken this many binary digits finer than a unit, and twice as fine each time it is not enough.
const FIRST_EXTRA_BITS = 64n;
// An end that is irrational is never a rounding boundary, so the bracket parts from it; this bounds the work.
const MOST_EXTRA_BITS = 1n << 13n;
const UNIT_DENOMINATOR = 1n << BigInt(UNIT_EXPONENT);

/** centre + direction·critical·√spreadSquared: centre in units of 2^−1074, spreadSquared in 2^−2148. */
export function nearestEndOf(centre: Rational, spreadSquared: Rational, critical: number, direction: number): number {
  const factor = BigInt(direction) * unitsOf(critical);
  const attempt = (extraBits: bigint): number => {
    const scaled = spreadSquared.numerator << (2n * extraBits);
    const root = integerRoot(scaled / spreadSquared.denominator);
    const exact = root * root * spreadSquared.denominator === scaled;
    const finerCentre = ratio(centre.numerator << extraBits, centre.denominator);
    const endWith = (candidate: bigint): number => nearestOf(plus(finerCentre, ratio(factor * candidate, UNIT_DENOMINATOR)), UNIT_EXPONENT + Number(extraBits));
    const near = endWith(root);
    if (exact || extraBits >= MOST_EXTRA_BITS || near === endWith(root + 1n)) return near;
    return attempt(2n * extraBits);
  };
  return attempt(FIRST_EXTRA_BITS);
}
