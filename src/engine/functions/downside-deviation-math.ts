/**
 * Sortino's downside deviation, √(mean(min(x, 0)²)), carried as a mantissa times a power of two, so shortfalls whose
 * squares pass the largest double or fall below the smallest still reach the root they share. Pure.
 */

import { scaleExponent } from "./equilibration";
import { compensatedSum } from "./multivariate-sample-math";
import { timesPowerOfTwo, type ScaledNumber } from "./scaledNumber";

const rootMeanSquare = (shortfalls: readonly number[]): number => Math.sqrt(shortfalls.reduce((sum, value) => sum + value ** 2, 0) / shortfalls.length);

// Shifted, the largest square is near 1, where a plain sum would drop every square below half its last unit.
const compensatedRootMeanSquare = (shortfalls: readonly number[]): number =>
  Math.sqrt(compensatedSum(shortfalls.map((value) => value ** 2)) / shortfalls.length);

/** The plain root at exponent 0, unless the squares of finite shortfalls made it 0 or infinite: then the root of the
 *  shortfalls shifted down by their largest power of two, which shifts the root by the same power, its squares summed
 *  compensated. */
export function scaledDownsideDeviation(excess: readonly number[]): ScaledNumber {
  const shortfalls = excess.map((value) => Math.min(value, 0));
  const plain = rootMeanSquare(shortfalls);
  const inRange = plain !== 0 && plain !== Number.POSITIVE_INFINITY;
  if (inRange || !shortfalls.every(Number.isFinite)) return { mantissa: plain, exponent: 0 };
  const exponent = scaleExponent(shortfalls);
  return { mantissa: compensatedRootMeanSquare(shortfalls.map((value) => timesPowerOfTwo(value, -exponent))), exponent };
}
