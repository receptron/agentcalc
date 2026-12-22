/**
 * QUADPROG's last step at a vertex: where the working set holds as many constraints as x has entries, x is fixed by
 * them, but the search reached it by a blocking move whose own rounding the other working rows can amplify far past
 * the rounding of the vertex itself. The same least-squares correction as phase 1 puts x back on those rows. The result
 * is kept only where it misses no stated row more than the point did and the caller still finds an optimum there: a
 * working inequality the search counted as active within its allowance may be slack, and forcing it tight would leave
 * the optimum. Pure.
 */

import type { Constraint, Point } from "./active-set-math";
import { sumOfProducts } from "./exact-residual-math";
import { correctedPoint } from "./feasibility-correction-math";
import type { VariableBound } from "./linear-program-math";
import { meetsEveryRow } from "./quadratic-feasibility-math";

/** The working set's non-box constraints, each held as an equality (the working boxes are held by `held`). */
const workingRows = (constraints: readonly Constraint[], working: readonly number[]): Constraint[] =>
  working.flatMap((index) => {
    const constraint = constraints[index];
    return constraint !== undefined && constraint.bound === undefined ? [{ ...constraint, equality: true }] : [];
  });

// A row's exact excess is off by a few ε of its terms once x itself is rounded.
const EXCESS_ROUNDING_SHARE = 64 * Number.EPSILON;

/** How far x misses the row, rounded once: |excess| for an equality, the excess past its side for an inequality. */
function miss(row: Constraint, x: readonly number[]): number {
  const excess = sumOfProducts(-row.rhs, row.normal, x);
  return row.equality ? Math.abs(excess) : Math.max(0, excess);
}

const termsOf = (row: Constraint, x: readonly number[]): number => row.normal.reduce((sum, value, k) => sum + Math.abs(value * (x[k] ?? 0)), Math.abs(row.rhs));

/** Whether `after` misses no row by more than `before` did, beyond the rounding of the row's terms. */
export const missesNoRowMore = (rows: readonly Constraint[], before: readonly number[], after: readonly number[]): boolean =>
  rows.every((row) => miss(row, after) <= miss(row, before) + EXCESS_ROUNDING_SHARE * termsOf(row, after));

/** At a vertex, the point corrected onto its working rows with the held boxes fixed, kept only where it still meets
 *  every stated row, misses none more, and is an optimum; elsewhere, or where the correction does not, the point itself. */
export function refinedAtVertex(
  rows: readonly Constraint[],
  constraints: readonly Constraint[],
  working: readonly number[],
  held: readonly VariableBound[],
  point: Point,
  isOptimum: (refined: Point) => boolean,
): Point {
  const vertexRows = workingRows(constraints, working);
  if (working.length !== point.x.length || vertexRows.length === 0) return point;
  const refined = correctedPoint(vertexRows, held, point);
  return meetsEveryRow(rows, refined) && missesNoRowMore(rows, point.x, refined.x) && isOptimum(refined) ? refined : point;
}
