/**
 * SORTINO's ratio for finite excess returns and finite periods above 0, mean · √periods / √(mean(min(x, 0)²)), worked
 * as one exact rational and rounded once: the squared shortfalls and the periods exactly, the mean as #328 chose it.
 * Pure.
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

/** The mean in units of 2^−1074, by #328's rule: main's sampleMean wherever main's plain mean and plain mean square
 *  were doubles other than 0, so its answers there keep main's mean; else the exact sum over n. */
function meanUnits(excess: readonly number[]): Rational {
  const plain = sampleMean(excess);
  const square = plainMeanSquare(excess);
  if (Number.isFinite(plain) && square !== 0 && Number.isFinite(square)) return ratio(unitsOf(plain), 1n);
  return ratio(
    excess.reduce((sum, value) => sum + unitsOf(value), 0n),
    BigInt(excess.length),
  );
}

/** For Σs² above 0: the ratio's square is mean² · periods · n / Σs², a rational in units², so one root rounds it. */
export function sortinoFromSquares(excess: readonly number[], squares: bigint, periodsPerYear: number): number {
  const mean = meanUnits(excess);
  const numerator = (mean.numerator * mean.numerator * unitsOf(periodsPerYear) * BigInt(excess.length)) << BigInt(UNIT_EXPONENT);
  const root = nearestRootOf(ratio(numerator, mean.denominator * mean.denominator * squares), UNIT_EXPONENT);
  return mean.numerator < 0n ? -root : root;
}
