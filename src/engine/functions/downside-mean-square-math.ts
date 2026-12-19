/**
 * The mean of the squared shortfalls, mean(min(x, 0)²), that SORTINO's downside deviation roots. Pure.
 */

import { ddDivideBy, ddValue, twoProduct, type DoubleDouble } from "./double-double-math";
import { scaleExponent } from "./equilibration";
import { exactSum } from "./exact-residual-math";
import { timesPowerOfTwo } from "./scaledNumber";

const SMALLEST_NORMAL = 2 ** -1022;

/** Σ t² as a pair: each square split exactly (Dekker) and the parts summed exactly, so only the pair's tail rounds. */
function sumOfSquaresPair(values: readonly number[]): DoubleDouble {
  const parts = values.flatMap((value) => twoProduct(value, value));
  const hi = exactSum(parts);
  return { hi, lo: exactSum([...parts, -hi]) };
}

/** Σ x² / n near-correctly rounded: worked on x shifted so the largest is near 1, as its squares then neither
 *  overflow nor underflow, and the quotient taken in pairs before the shift is restored. */
function accurateMeanSquare(shortfalls: readonly number[]): number {
  const exponent = scaleExponent(shortfalls);
  const shifted = shortfalls.map((value) => timesPowerOfTwo(value, -exponent));
  const mean = ddValue(ddDivideBy(sumOfSquaresPair(shifted), shortfalls.length));
  return timesPowerOfTwo(mean, 2 * exponent);
}

/** The plain sum's 0, ∞ or NaN stays, as the rescue and the errors key on them; a mean square that would be
 *  subnormal keeps the plain quotient, as restoring the shift there would round twice. */
export function downsideMeanSquare(excess: readonly number[]): number {
  const shortfalls = excess.map((value) => Math.min(value, 0));
  const plain = shortfalls.reduce((sum, value) => sum + value ** 2, 0) / shortfalls.length;
  if (plain === 0 || !Number.isFinite(plain)) return plain;
  const accurate = accurateMeanSquare(shortfalls);
  return Number.isFinite(accurate) && accurate >= SMALLEST_NORMAL ? accurate : plain;
}
