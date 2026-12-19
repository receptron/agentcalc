/**
 * Sortino's downside deviation, √(mean(min(x, 0)²)), carried as a mantissa times a power of two, so shortfalls whose
 * squares pass the largest double or fall below the smallest still reach the root they share. Pure.
 */

import { downsideMeanSquare } from "./downside-mean-square-math";
import { scaleExponent } from "./equilibration";
import { timesPowerOfTwo, type ScaledNumber } from "./scaledNumber";

const rootMeanSquare = (shortfalls: readonly number[]): number => Math.sqrt(downsideMeanSquare(shortfalls));

/** For finite excess returns: the root at exponent 0, unless the squares made it 0 or infinite; then the root of the
 *  shortfalls shifted down by their largest power of two, which shifts the root by the same power. */
export function scaledDownsideDeviation(excess: readonly number[]): ScaledNumber {
  const shortfalls = excess.map((value) => Math.min(value, 0));
  const plain = rootMeanSquare(shortfalls);
  if (plain !== 0 && plain !== Number.POSITIVE_INFINITY) return { mantissa: plain, exponent: 0 };
  const exponent = scaleExponent(shortfalls);
  return { mantissa: rootMeanSquare(shortfalls.map((value) => timesPowerOfTwo(value, -exponent))), exponent };
}
