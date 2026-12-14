/**
 * An interval end centre ± c·√s rounded to a double once, the centre exact and c the double it is: √s is
 * bracketed so finely that the bracket's ends round to the same double or to two adjacent ones, and then the
 * end's side of the halfway point between those two is decided exactly, by squares (on it, ties to even). Pure.
 */

import { isEvenDouble } from "./double-bits-math";
import { integerRoot, nearestOf, plus, ratio, unitsOf, UNIT_EXPONENT, type Rational } from "./exactRational";

// √s is bracketed this many binary digits finer than a unit, more by c's own digits above 1: the bracket's
// width is then below a unit, so its ends round at most one double apart.
const EXTRA_BITS = 64n;
const UNIT_SHIFT = BigInt(UNIT_EXPONENT);
// The largest double is 2^1024 − 2^971; from 2^970 above it, halfway to 2^1024, a double rounds to infinity.
const HALF_TOP_STEP_EXPONENT = 970;
const OVERFLOW_UNITS = unitsOf(Number.MAX_VALUE) + (1n << BigInt(HALF_TOP_STEP_EXPONENT + UNIT_EXPONENT));

const bitLength = (value: bigint): bigint => BigInt(value.toString(2).length);
const magnitude = (value: bigint): bigint => (value < 0n ? -value : value);
const signOf = (value: bigint): number => Number(value > 0n) - Number(value < 0n);

/** The halfway point between two adjacent doubles, in units of 2^−1074; an infinite one stands for 2^1024. */
function halfwayUnits(low: number, high: number): bigint {
  if (high === Infinity) return OVERFLOW_UNITS;
  if (low === -Infinity) return -OVERFLOW_UNITS;
  return (unitsOf(low) + unitsOf(high)) / 2n;
}

/** The sign of gap + step·√s/2^1074, gap in units of 2^−1074 and s (above 0) in units of 2^−2148. */
function sumSign(gap: Rational, step: bigint, spreadSquared: Rational): number {
  if (signOf(gap.numerator) === 0 || signOf(gap.numerator) === signOf(step)) return signOf(step);
  const gapSquared = (gap.numerator * gap.numerator * spreadSquared.denominator) << (2n * UNIT_SHIFT);
  const stepSquared = step * step * spreadSquared.numerator * gap.denominator * gap.denominator;
  if (gapSquared === stepSquared) return 0;
  return gapSquared > stepSquared ? signOf(gap.numerator) : signOf(step);
}

/** centre + direction·critical·√spreadSquared: centre in units of 2^−1074, spreadSquared in 2^−2148. */
export function nearestEndOf(centre: Rational, spreadSquared: Rational, critical: number, direction: number): number {
  const step = BigInt(direction) * unitsOf(critical);
  const extraBits = EXTRA_BITS + (bitLength(magnitude(step)) > UNIT_SHIFT ? bitLength(magnitude(step)) - UNIT_SHIFT : 0n);
  const root = integerRoot((spreadSquared.numerator << (2n * extraBits)) / spreadSquared.denominator);
  const finerCentre = ratio(centre.numerator << extraBits, centre.denominator);
  const endWith = (candidate: bigint): number => nearestOf(plus(finerCentre, ratio(step * candidate, 1n << UNIT_SHIFT)), UNIT_EXPONENT + Number(extraBits));
  const [first, second] = [endWith(root), endWith(root + 1n)];
  if (first === second) return first;
  const [low, high] = first < second ? [first, second] : [second, first];
  const gap = ratio(centre.numerator - halfwayUnits(low, high) * centre.denominator, centre.denominator);
  const side = sumSign(gap, step, spreadSquared);
  if (side === 0) return isEvenDouble(low) ? low : high;
  return side > 0 ? high : low;
}
