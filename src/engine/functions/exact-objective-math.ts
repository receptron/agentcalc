/**
 * ½·xᵀ·Q·x + c·x summed exactly over the doubles as stored and rounded once, so terms that cancel cancel before any
 * rounding. Pure.
 */

import { dyadicOf, exactTotal, productOf, roundedToDouble } from "./dyadic-sum-math";
import type { Matrix } from "./matrix-math";

/** The objective at x, rounded once, to ±Infinity where it rounds past the largest double. */
export function exactObjective(q: Matrix, c: readonly number[], x: readonly number[]): number {
  const at = x.map(dyadicOf);
  const half = at.map((entry) => ({ ...entry, power: entry.power - 1 }));
  const zero = dyadicOf(0);
  const quadratic = q.flatMap((row, i) => row.map((entry, j) => productOf(productOf(half[i] ?? zero, dyadicOf(entry)), at[j] ?? zero)));
  const linear = c.map((entry, i) => productOf(dyadicOf(entry), at[i] ?? zero));
  return roundedToDouble(exactTotal([...quadratic, ...linear]));
}
