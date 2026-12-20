/**
 * Whether a point is an exact KKT point of ½·xᵀ·Q·x + c·x over rows normal·x ≤ rhs (or = rhs), with a working set of
 * n independent rows over n variables: every row met exactly as the doubles are stored, every working row on x, and
 * every working inequality's multiplier exactly 0 or more. For Q positive semidefinite such a point is a minimum. Pure.
 */

import { exactMultiplierSign, residualSign } from "./exact-multiplier-sign-math";
import type { Matrix } from "./matrix-math";

export interface ExactRow {
  normal: number[];
  rhs: number;
  equality: boolean;
}

/** Whether every row holds exactly at x: working rows and equalities on it, other inequalities on or below it. */
const isExactlyFeasible = (rows: readonly ExactRow[], working: readonly number[], x: readonly number[]): boolean =>
  rows.every((row, index) => {
    const sign = residualSign(row.normal, row.rhs, x);
    return row.equality || working.includes(index) ? sign === 0 : sign <= 0;
  });

/** Whether `working` is n independent rows and each inequality among them has a multiplier exactly 0 or more. */
function hasExactDualSigns(rows: readonly ExactRow[], working: readonly number[], q: Matrix, c: readonly number[], x: readonly number[]): boolean {
  const normals = working.map((index) => rows[index]?.normal ?? []);
  if (exactMultiplierSign(normals, q, c, x, 0) === undefined) return false;
  return working.every((index, at) => {
    if (rows[index]?.equality !== false) return true;
    const sign = exactMultiplierSign(normals, q, c, x, at);
    return sign !== undefined && sign >= 0;
  });
}

/** Whether x is an exact KKT point with `working` as its active rows (see the header). */
export const isExactKktVertex = (rows: readonly ExactRow[], working: readonly number[], q: Matrix, c: readonly number[], x: readonly number[]): boolean =>
  isExactlyFeasible(rows, working, x) && hasExactDualSigns(rows, working, q, c, x);
