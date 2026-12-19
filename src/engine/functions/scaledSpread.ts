/**
 * The spread of a sample about its mean (DEVSQ, VAR, STDEV and their population forms) anywhere in the
 * number range. The plain mean, deviations and corrected sum of squares are kept wherever their sum is finite and
 * well above the subnormal numbers. Otherwise the values are shifted by the power of two that brings
 * the largest into [1, 2), exact but for digits below the smallest number, and taken about one of them, so
 * neither the mean nor a square overflows or underflows and near-equal values keep their gaps; the shift is
 * undone once, on the answer. Pure.
 */

import { correctedSumOfSquares } from "./centredDeviations";
import { scaleExponent } from "./equilibration";
import { compensatedSum } from "./multivariate-sample-math";
import { sampleMean } from "./sampleMean";
import { timesPowerOfTwo, type ScaledNumber } from "./scaledNumber";

// A square rounded among the subnormal numbers loses under 2^-1075, so n of them stay below the last digit of a sum of n · 2^-1022.
const HELD_SQUARES_PER_VALUE = 2 ** -1022;

/** Whether a plain Σ(x − x̄)² of `count` values is finite and far enough above the subnormal numbers to keep every digit. */
export const plainSumHolds = (sum: number, count: number): boolean => Number.isFinite(sum) && sum >= count * HELD_SQUARES_PER_VALUE;

/** `values` times 2^-shift; the same array for a shift of 0. */
export const shiftedDown = (values: readonly number[], shift: number): readonly number[] =>
  shift === 0 ? values : values.map((value) => timesPowerOfTwo(value, -shift));

/** Σ(x − x̄)² by the plain mean, its deviations and their corrected sum of squares. */
export const plainSquaredDeviations = (values: readonly number[]): number => {
  const center = sampleMean(values);
  return correctedSumOfSquares(values.map((value) => value - center));
};

/** Σ(x − x̄)² as mantissa × 2^exponent, the exponent even: the plain sum where it holds, or where a value is not finite
 *  (the plain arithmetic answers that), else the sum over the shifted values. */
export function scaledSquaredDeviations(values: readonly number[]): ScaledNumber {
  const plain = plainSquaredDeviations(values);
  if (plainSumHolds(plain, values.length) || !values.every(Number.isFinite)) return { mantissa: plain, exponent: 0 };
  const shift = scaleExponent(values);
  const shifted = shiftedDown(values, shift);
  // A compensated mean: a plain one of near-equal values drifts by many gaps, which the correction then cannot take back.
  const center = compensatedSum(shifted) / shifted.length;
  return { mantissa: correctedSumOfSquares(shifted.map((value) => value - center)), exponent: 2 * shift };
}

const shiftedBack = (value: number, exponent: number): number => (exponent === 0 ? value : timesPowerOfTwo(value, exponent));

/** Σ(x − x̄)², rounded once. */
export const squaredDeviationSum = (values: readonly number[]): number => {
  const { mantissa, exponent } = scaledSquaredDeviations(values);
  return shiftedBack(mantissa, exponent);
};

/** Σ(x − x̄)² / divisor, rounded once. */
export const varianceOver = (values: readonly number[], divisor: number): number => {
  const { mantissa, exponent } = scaledSquaredDeviations(values);
  return shiftedBack(mantissa / divisor, exponent);
};

/** √(Σ(x − x̄)² / divisor): the root is taken before the shift is undone, so a deviation whose square
 *  would overflow or underflow is still reached. */
export const deviationOver = (values: readonly number[], divisor: number): number => {
  const { mantissa, exponent } = scaledSquaredDeviations(values);
  return shiftedBack(Math.sqrt(mantissa / divisor), exponent / 2);
};

/** √(Σ(x − x̄)² / divisor) by the plain arithmetic alone, as the spread was taken before the shift. */
export const plainDeviationOver = (values: readonly number[], divisor: number): number => Math.sqrt(plainSquaredDeviations(values) / divisor);
