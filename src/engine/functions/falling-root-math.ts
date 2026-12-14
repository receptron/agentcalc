/**
 * The double nearest the root of a function that falls, told only by its exact sign at exact points: above 0 at
 * 0, a root at or above 0. The root is bracketed between powers of two by steps that double out from a starting
 * exponent, then between two adjacent doubles by halving the doubles between (ordered as their bit patterns
 * are), and rounded by the sign at the halfway point between them. Every step is an exact sign, so nothing
 * underflows, stalls or runs out of steps, and the count of signs is bounded by the doubles' bit width. Pure.
 */

import { bitsOf, fromBits, isEvenDouble, OVERFLOW_UNITS } from "./double-bits-math";
import { ratio, unitsOf, type Rational } from "./exactRational";

/** The function's sign at a point in units of 2^−1074: 1, 0 or −1. */
export type SignAt = (units: Rational) => number;

const LEAST_EXPONENT = -1074;
const PAST_LARGEST_EXPONENT = 1024;

const powerAt = (exponent: number): number => Math.min(2 ** exponent, Number.MAX_VALUE);
const unitsAt = (value: number): Rational => ratio(unitsOf(value), 1n);

/** Between exponents low and high, the sign above 0 at the first and not at the second, the two adjacent ones
 *  where it changes. */
function powersBetween(signAt: SignAt, low: number, high: number): [number, number] {
  if (high - low <= 1) return [powerAt(low), powerAt(high)];
  const middle = Math.floor((low + high) / 2);
  return signAt(unitsAt(powerAt(middle))) > 0 ? powersBetween(signAt, middle, high) : powersBetween(signAt, low, middle);
}

/** Up from an exponent where the sign is above 0, by steps that double; undefined when it is still above 0 at
 *  the largest double. */
function gallopUp(signAt: SignAt, low: number, step: number): [number, number] | undefined {
  const high = Math.min(low + step, PAST_LARGEST_EXPONENT);
  if (signAt(unitsAt(powerAt(high))) > 0) return high === PAST_LARGEST_EXPONENT ? undefined : gallopUp(signAt, high, 2 * step);
  return powersBetween(signAt, low, high);
}

/** Down from an exponent where the sign is not above 0, by steps that double; 0 and the least double when it
 *  is not above 0 even there. */
function gallopDown(signAt: SignAt, high: number, step: number): [number, number] {
  const low = Math.max(high - step, LEAST_EXPONENT);
  if (signAt(unitsAt(powerAt(low))) > 0) return powersBetween(signAt, low, high);
  return low === LEAST_EXPONENT ? [0, powerAt(LEAST_EXPONENT)] : gallopDown(signAt, low, 2 * step);
}

/** Between two doubles with the sign above 0 at the first and not at the second, the double nearest the root
 *  (on the halfway point, the even one). */
function nearestBetween(signAt: SignAt, low: number, high: number): number {
  const [lowBits, highBits] = [bitsOf(low), bitsOf(high)];
  if (highBits - lowBits > 1n) {
    const middle = fromBits((lowBits + highBits) / 2n);
    return signAt(unitsAt(middle)) > 0 ? nearestBetween(signAt, middle, high) : nearestBetween(signAt, low, middle);
  }
  const halfway = signAt(ratio(unitsOf(low) + unitsOf(high), 2n));
  if (halfway === 0) return isEvenDouble(low) ? low : high;
  return halfway > 0 ? high : low;
}

/** The double nearest the root, searched for from 2^startExponent; undefined where the root rounds to
 *  infinity, at or past halfway from the largest double to 2^1024 (between, it rounds to the largest). */
export function nearestFallingRoot(signAt: SignAt, startExponent: number): number | undefined {
  const first = Math.max(LEAST_EXPONENT, Math.min(startExponent, PAST_LARGEST_EXPONENT - 1));
  const bracket = signAt(unitsAt(powerAt(first))) > 0 ? gallopUp(signAt, first, 1) : gallopDown(signAt, first, 1);
  if (bracket !== undefined) return nearestBetween(signAt, bracket[0], bracket[1]);
  return signAt(ratio(OVERFLOW_UNITS, 1n)) < 0 ? Number.MAX_VALUE : undefined;
}
