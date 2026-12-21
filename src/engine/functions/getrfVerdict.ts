/**
 * Whether LAPACK's getrf, the LU elimination numpy.linalg's inv, solve and det run, reaches an exact 0 pivot:
 * where numpy refuses a matrix as singular. Each pivot is the entry of largest magnitude in the matrix as
 * written, the first of those that tie (BLAS idamax), and each multiplier is taken times 1/pivot (getf2), so an
 * exactly dependent column cancels to an exact 0 where a scaled elimination can leave a rounding residual.
 * Worked on an equilibrated matrix, each row weighed back by 2^its exponent, which shifts every value of the
 * elimination by a power of two and so leaves its digits unchanged. Pure.
 */

import { scaleExponent } from "./equilibration";
import { timesPowerOfTwo } from "./scaledNumber";

// LAPACK's sfmin: from here up 1/pivot cannot overflow, and getf2 multiplies by it rather than dividing.
const SMALLEST_NORMAL = 2 ** -1022;

/** |value| × 2^rowExponent as an exponent and a mantissa in [1, 2), so no weight over- or underflows. */
interface Magnitude {
  readonly exponent: number;
  readonly mantissa: number;
}

function magnitudeOf(value: number, rowExponent: number): Magnitude | null {
  const size = Math.abs(value);
  if (!(size > 0)) return null;
  const exponent = scaleExponent([size]);
  return { exponent: exponent + rowExponent, mantissa: timesPowerOfTwo(size, -exponent) };
}

const isLarger = (candidate: Magnitude, largest: Magnitude): boolean =>
  candidate.exponent > largest.exponent || (candidate.exponent === largest.exponent && candidate.mantissa > largest.mantissa);

/** getrf's pivot in `column`, entry i weighed by 2^rowExponents[i] (0 when left out); -1 when every entry is 0. */
export const getrfPivotIndex = (column: readonly number[], rowExponents: readonly number[] = []): number =>
  column.reduce<{ index: number; magnitude: Magnitude | null }>(
    (largest, value, index) => {
      const magnitude = magnitudeOf(value, rowExponents[index] ?? 0);
      const wins = magnitude !== null && (largest.magnitude === null || isLarger(magnitude, largest.magnitude));
      return wins ? { index, magnitude } : largest;
    },
    { index: -1, magnitude: null },
  ).index;

/** `entry`'s multiplier of the pivot row as getf2 forms it: times 1/pivot, or divided by a pivot below sfmin. */
export const getrfMultiplier = (entry: number, pivot: number): number => (Math.abs(pivot) >= SMALLEST_NORMAL ? entry * (1 / pivot) : entry / pivot);

type Step = "going" | "zero pivot" | "no verdict";

/** Each row below `k` takes its multiple of row `k`. */
function eliminateBelow(lu: number[][], k: number): void {
  const pivotRowValues = lu[k] ?? [];
  const pivotValue = pivotRowValues[k] ?? 0;
  lu.slice(k + 1).forEach((row) => {
    const factor = getrfMultiplier(row[k] ?? 0, pivotValue);
    row.forEach((value, col) => {
      if (col > k) row[col] = value - factor * (pivotRowValues[col] ?? 0);
    });
  });
}

/** Column `k`'s step: its pivot row brought up and the rows below eliminated, unless it has no pivot. */
function step(lu: number[][], weights: number[], k: number): Step {
  const column = lu.slice(k).map((row) => row[k] ?? 0);
  // Past the largest number the weighed elimination is not getrf's, so it decides nothing.
  if (!column.every(Number.isFinite)) return "no verdict";
  const offset = getrfPivotIndex(column, weights.slice(k));
  if (offset === -1) return "zero pivot";
  [lu, weights].forEach((items: unknown[]) => {
    const held = items[k];
    items[k] = items[k + offset];
    items[k + offset] = held;
  });
  eliminateBelow(lu, k);
  return "going";
}

/** Whether getrf on `matrix`, row i weighed by 2^rowExponents[i] (0 when left out), reaches an exact 0 pivot. */
export function getrfReachesZeroPivot(matrix: readonly (readonly number[])[], rowExponents: readonly number[] = []): boolean {
  const lu = matrix.map((row) => [...row]);
  const weights = lu.map((_, index) => rowExponents[index] ?? 0);
  const outcome = lu.reduce<Step>((state, _, k) => (state === "going" ? step(lu, weights, k) : state), "going");
  return outcome === "zero pivot";
}
