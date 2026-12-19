/**
 * A spread (a variance, a standard deviation or DEVSQ) answered from the squared deviations summed in doubles while
 * that sum holds, and from the exact rational sum otherwise: past the largest double, or so small that the squares
 * fell among the subnormals and lost their bits. The exact answer is rounded once. Pure.
 */

import { nearestOf, nearestRootOf, ratio, unitsOf, UNIT_EXPONENT } from "./exactRational";

const SMALLEST_NORMAL = 2 ** -1022;
const SQUARED_UNIT_EXPONENT = 2 * UNIT_EXPONENT;

/** What the spread divides the squared deviations by, and whether it answers their root. */
export interface SpreadShape {
  divisor: (count: number) => number;
  root: boolean;
}

/** Whether a sum of squared deviations in doubles is kept: finite, and at least a normal number for each value. */
export const plainSumHolds = (sum: number, count: number): boolean => sum >= count * SMALLEST_NORMAL && sum <= Number.MAX_VALUE;

const plainAnswer = (sum: number, divisor: number, root: boolean): number => (root ? Math.sqrt(sum / divisor) : sum / divisor);

/** n·Σu² − (Σu)² for the values as whole units of 2^−1074: n times their squared deviations, in units squared. */
function countTimesSquaredDeviations(values: readonly number[]): bigint {
  const totals = values.reduce(
    (running, value) => {
      const unit = unitsOf(value);
      return { sum: running.sum + unit, squares: running.squares + unit * unit };
    },
    { sum: 0n, squares: 0n },
  );
  return BigInt(values.length) * totals.squares - totals.sum * totals.sum;
}

/** The spread of finite values worked exactly and rounded once. */
export function exactSpread(values: readonly number[], divisor: number, root: boolean): number {
  const spread = ratio(countTimesSquaredDeviations(values), BigInt(values.length) * BigInt(divisor));
  return root ? nearestRootOf(spread, UNIT_EXPONENT) : nearestOf(spread, SQUARED_UNIT_EXPONENT);
}

const isConstant = (values: readonly number[]): boolean => values.every((value) => value === values[0]);

/** The spread from `plainSum`, the squared deviations in doubles, while it holds; exactly otherwise. Values that
 *  are not all finite keep the plain answer, which carries the infinity or NaN through. */
export function rangeSafeSpread(values: readonly number[], plainSum: number, shape: SpreadShape): number {
  const divisor = shape.divisor(values.length);
  if (plainSumHolds(plainSum, values.length) || !values.every(Number.isFinite)) return plainAnswer(plainSum, divisor, shape.root);
  if (plainSum === 0 && isConstant(values)) return 0;
  return exactSpread(values, divisor, shape.root);
}
