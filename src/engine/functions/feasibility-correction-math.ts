/**
 * The correction of a point phase 1 found: phase 1 meets every row only to one shared excess t, so a row whose figures
 * are far smaller than another's is met only to the larger row's rounding. The correction moves x by least-squares
 * steps that zero the exact excess of every row x holds (each equality, and each inequality x is past), then clips x
 * into its bounds. The caller keeps it only if it meets every row. Pure.
 */

import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import type { Constraint, Point } from "./active-set-math";
import { sumOfProducts } from "./exact-residual-math";
import type { VariableBound } from "./linear-program-math";
import { leastSquaresSolution } from "./least-squares-solve-math";
import { ROUNDING_SHARE } from "./quadratic-step-math";

// Each step's residual is exact, so a step takes out all but the solve's own rounding of what is left; a few suffice.
const CORRECTION_STEPS = 3;

/** normal·x − rhs rounded once, so a row of large terms does not hand the solve its own rounding as excess. */
const exactExcess = (row: Constraint, x: readonly number[]): number => sumOfProducts(-row.rhs, row.normal, x);

const plus = (x: readonly number[], step: readonly number[]): number[] => x.map((value, at) => value + (step[at] ?? 0));

/** Each equality, and each inequality x misses: an inequality x meets with equality may go slack. */
const heldRows = (rows: readonly Constraint[], x: readonly number[]): Constraint[] => rows.filter((row) => row.equality || exactExcess(row, x) > 0);

/** x moved by the least-squares step that zeroes the held rows' exact excess; x itself when the solve fails. */
function correctedOnce(held: readonly Constraint[], x: readonly number[]): number[] {
  const normals = held.map((row) => row.normal);
  const step = leastSquaresSolution(
    normals,
    held.map((row) => -exactExcess(row, x)),
    (candidate) => held.map((row) => -exactExcess(row, plus(x, candidate))),
  );
  return isSpreadsheetErrorValue(step) ? [...x] : plus(x, step);
}

/** x moved by CORRECTION_STEPS such steps, clipped into its bounds; each moved entry's drift grows by ROUNDING_SHARE of
 *  its value and move. The point itself when nothing is held. */
export function correctedPoint(rows: readonly Constraint[], bounds: readonly VariableBound[], point: Point): Point {
  const held = heldRows(rows, point.x);
  if (held.length === 0) return point;
  const steps = Array.from({ length: CORRECTION_STEPS });
  const moved = steps.reduce<number[]>((x) => correctedOnce(held, x), point.x);
  const x = moved.map((value, at) => Math.min(bounds[at]?.upper ?? Infinity, Math.max(bounds[at]?.lower ?? -Infinity, value)));
  const drift = point.drift.map((value, at) => {
    const shift = (x[at] ?? 0) - (point.x[at] ?? 0);
    return shift === 0 ? value : value + ROUNDING_SHARE * (Math.abs(x[at] ?? 0) + Math.abs(shift));
  });
  return { x, drift };
}
