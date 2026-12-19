/**
 * A sample mean that stays finite where the plain sum of finite values overflows. Pure.
 */

import { dyadicScaledSum } from "./dyadic-sum-math";
import { sampleMean } from "./sampleMean";
import { timesPowerOfTwo } from "./scaledNumber";

/** The plain mean wherever it is finite or a value is not; else the exact sum rounded once to 53 bits, divided
 *  before its power of two is restored, so values that cancel keep the digits a rescaled sum would round away. */
export function overflowFreeMean(values: readonly number[]): number {
  const plain = sampleMean(values);
  if (Number.isFinite(plain) || !values.every(Number.isFinite)) return plain;
  const { mantissa, exponent } = dyadicScaledSum(values.map((value): [number, number] => [value, 0]));
  return timesPowerOfTwo(mantissa / values.length, exponent);
}
