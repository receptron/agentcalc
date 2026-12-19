/**
 * The spread of a sample about its mean (DEVSQ, VAR, STDEV and their population forms) anywhere in the
 * number range. The values are shifted by the power of two that brings the largest into [1, 2), which is
 * exact but for digits below the smallest number, so neither the mean nor a squared deviation overflows
 * or underflows, and neighbouring values keep their gap; the shift is undone once, on the answer. Pure.
 */

import { correctedSumOfSquares } from "./centredDeviations";
import { scaleExponent } from "./equilibration";
import { sampleMean } from "./sampleMean";
import { timesPowerOfTwo, type ScaledNumber } from "./scaledNumber";

/** Σ(x − x̄)² as mantissa × 2^exponent, the exponent even. */
export function scaledSquaredDeviations(values: readonly number[]): ScaledNumber {
  const shift = scaleExponent(values);
  const shifted = values.map((value) => timesPowerOfTwo(value, -shift));
  const center = sampleMean(shifted);
  const deviations = shifted.map((value) => value - center);
  return { mantissa: correctedSumOfSquares(deviations), exponent: 2 * shift };
}

/** Σ(x − x̄)², rounded once. */
export const squaredDeviationSum = (values: readonly number[]): number => {
  const { mantissa, exponent } = scaledSquaredDeviations(values);
  return timesPowerOfTwo(mantissa, exponent);
};

/** Σ(x − x̄)² / divisor, rounded once. */
export const varianceOver = (values: readonly number[], divisor: number): number => {
  const { mantissa, exponent } = scaledSquaredDeviations(values);
  return timesPowerOfTwo(mantissa / divisor, exponent);
};

/** √(Σ(x − x̄)² / divisor): the root is taken before the shift is undone, so a deviation whose square
 *  would overflow or underflow is still reached. */
export const deviationOver = (values: readonly number[], divisor: number): number => {
  const { mantissa, exponent } = scaledSquaredDeviations(values);
  return timesPowerOfTwo(Math.sqrt(mantissa / divisor), exponent / 2);
};
