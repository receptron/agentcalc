/**
 * The half-width of the normal posterior's interval for its mean: a t critical value times √(β/(α·κ)). Where α·κ or
 * the ratio passes the largest double or falls below the normal ones the scale as a double is 0, infinite or short of
 * digits, though the half-width may be a double; there each factor's power of two is carried apart. Pure.
 */

import { SMALLEST_NORMAL } from "../decimalText";
import { timesPowerOfTwo, type ScaledNumber } from "./scaledNumber";

/** The three posterior shapes the scale is formed from. */
export interface ScaleShapes {
  alpha: number;
  kappa: number;
  beta: number;
}

const isNormalPositive = (value: number): boolean => value >= SMALLEST_NORMAL && Number.isFinite(value);

/** A positive finite `value` as a mantissa within a factor of 2 of 1 and a power of two, exactly. */
function splitBinary(value: number): ScaledNumber {
  const exponent = Math.floor(Math.log2(value));
  return { mantissa: timesPowerOfTwo(value, -exponent), exponent };
}

/** `critical` × √(β/(α·κ)) from the factors' mantissas and powers of two, the halved power applied once at the end. */
function reachFromPowersOfTwo(critical: ScaledNumber, { alpha, kappa, beta }: ScaleShapes): number {
  const [c, a, k, b] = [critical.mantissa, alpha, kappa, beta].map(splitBinary);
  const ratioExponent = b.exponent - a.exponent - k.exponent;
  const odd = Math.abs(ratioExponent % 2);
  const ratioMantissa = (b.mantissa * 2 ** odd) / (a.mantissa * k.mantissa);
  return timesPowerOfTwo(c.mantissa * Math.sqrt(ratioMantissa), critical.exponent + c.exponent + (ratioExponent - odd) / 2);
}

const isFinitePositive = (value: number): boolean => value > 0 && Number.isFinite(value);

/** `critical` (≥ 0) × √(β/(α·κ)): the plain product where α·κ and the ratio are normal doubles, or where a shape is
 *  not a positive finite number. */
export function normalPosteriorReach(critical: number, shapes: ScaleShapes): number {
  const { alpha, kappa, beta } = shapes;
  const ratio = beta / (alpha * kappa);
  const plain = isNormalPositive(alpha * kappa) && isNormalPositive(ratio);
  if (plain || ![alpha, kappa, beta].every(isFinitePositive)) return critical * Math.sqrt(ratio);
  return critical > 0 ? reachFromPowersOfTwo({ mantissa: critical, exponent: 0 }, shapes) : critical;
}

/** A positive `critical`, mantissa × 2^exponent, times √(β/(α·κ)), rounded once at the end: a critical value below the
 *  normal doubles keeps its digits through a large scale. */
export function scaledPosteriorReach(critical: ScaledNumber, shapes: ScaleShapes): number {
  const { alpha, kappa, beta } = shapes;
  if (![alpha, kappa, beta].every(isFinitePositive)) return timesPowerOfTwo(critical.mantissa * Math.sqrt(beta / (alpha * kappa)), critical.exponent);
  return reachFromPowersOfTwo(critical, shapes);
}
