/**
 * QUADPROG's last step at a vertex: where the working set holds as many constraints as x has entries, x is fixed by
 * them, but the search reached it by a blocking move whose own rounding the other working rows can amplify far past
 * the rounding of the vertex itself. The same least-squares correction as phase 1 puts x back on those rows. A working
 * inequality the search counted as active within its allowance may be slack; forcing it tight would leave the optimum,
 * so the caller's optimality test (no working inequality's multiplier negative) must still hold there. Pure.
 */

import type { Constraint, Point } from "./active-set-math";
import { correctedPoint } from "./feasibility-correction-math";
import type { VariableBound } from "./linear-program-math";
import { meetsEveryRow } from "./quadratic-feasibility-math";

/** The working set's non-box constraints, each held as an equality (the working boxes are held by `held`). */
const workingRows = (constraints: readonly Constraint[], working: readonly number[]): Constraint[] =>
  working.flatMap((index) => {
    const constraint = constraints[index];
    return constraint !== undefined && constraint.bound === undefined ? [{ ...constraint, equality: true }] : [];
  });

/** At a vertex, the point corrected onto its working rows with the held boxes fixed, kept only where it still meets
 *  every stated row and stays optimal; elsewhere, or where the correction does not, the point itself. */
export function refinedAtVertex(
  rows: readonly Constraint[],
  constraints: readonly Constraint[],
  working: readonly number[],
  held: readonly VariableBound[],
  point: Point,
  staysOptimal: (refined: Point) => boolean,
): Point {
  const vertexRows = workingRows(constraints, working);
  if (working.length !== point.x.length || vertexRows.length === 0) return point;
  const refined = correctedPoint(vertexRows, held, point);
  return meetsEveryRow(rows, refined) && staysOptimal(refined) ? refined : point;
}
