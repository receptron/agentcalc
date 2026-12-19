/**
 * SORTINO's ratio for finite excess returns and finite periods above 0, mean · √periods / √(mean(min(x, 0)²)), worked
 * as one exact rational and rounded once: the squared shortfalls and the periods exactly, the mean as #328 chose it.
 * The computed excesses must be finite. Pure.
 */

import { nearestRootOf, ratio, unitsOf, UNIT_EXPONENT, type Rational } from "./exactRational";
import { sampleMean } from "./sampleMean";

/** Σ min(x, 0)² in units of 2^−2148, exactly: no square overflows, underflows or is dropped beside a larger one. */
export const downsideSquares = (excess: readonly number[]): bigint =>
  excess.reduce((sum, value) => {
    const units = unitsOf(Math.min(value, 0));
    return sum + units * units;
  }, 0n);

const plainMeanSquare = (excess: readonly number[]): number => excess.reduce((sum, value) => sum + Math.min(value, 0) ** 2, 0) / excess.length;

interface Mean {
  units: Rational;
  negative: boolean;
}

/** The mean in units of 2^−1074, by #328's rule: a finite sampleMean (including zero, whose sign is kept) where the
 *  plain mean square is finite and nonzero, so its answers there keep main's mean; otherwise the exact sum over n. */
function selectedMean(excess: readonly number[]): Mean {
  const plain = sampleMean(excess);
  const square = plainMeanSquare(excess);
  if (Number.isFinite(plain) && square !== 0 && Number.isFinite(square)) {
    return { units: ratio(unitsOf(plain), 1n), negative: plain < 0 || Object.is(plain, -0) };
  }
  const sum = excess.reduce((total, value) => total + unitsOf(value), 0n);
  return { units: ratio(sum, BigInt(excess.length)), negative: sum < 0n };
}

/** For finite excesses and Σs² above 0: the ratio's square is mean² · periods · n / Σs², a rational in units², so
 *  one root rounds it; the mean's sign, a −0 included, is the answer's. */
export function sortinoFromSquares(excess: readonly number[], squares: bigint, periodsPerYear: number): number {
  const { units, negative } = selectedMean(excess);
  const numerator = (units.numerator * units.numerator * unitsOf(periodsPerYear) * BigInt(excess.length)) << BigInt(UNIT_EXPONENT);
  const root = nearestRootOf(ratio(numerator, units.denominator * units.denominator * squares), UNIT_EXPONENT);
  return negative ? -root : root;
}
