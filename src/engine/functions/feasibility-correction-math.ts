/**
 * One correction of a point phase 1 found: phase 1 meets every row only to one shared excess t, so a row whose figures
 * are far smaller than another's is met only to the larger row's rounding. The correction moves x by the least-squares
 * step that zeroes the excess of every row x holds (each equality, and each inequality x is past), then clips x
 * into its bounds. The caller keeps it only if it meets every row. Pure.
 */

import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import type { Constraint, Point } from "./active-set-math";
import { dot } from "./linear-algebra-math";
import type { VariableBound } from "./linear-program-math";
import { leastSquaresSolution } from "./least-squares-solve-math";
import { ROUNDING_SHARE } from "./quadratic-step-math";

/** A row the correction holds: its normal and the excess to take out. */
interface HeldRow {
  normal: number[];
  excess: number;
}

/** Each equality, and each inequality x misses, with its excess at x: an inequality x meets with equality may go slack. */
function heldRows(rows: readonly Constraint[], x: readonly number[]): HeldRow[] {
  return rows.flatMap((row) => {
    const excess = dot(row.normal, x) - row.rhs;
    return row.equality || excess > 0 ? [{ normal: row.normal, excess }] : [];
  });
}

/** x moved by the least-squares step that zeroes the held rows' excess, clipped into its bounds; each moved entry's
 *  drift grows by ROUNDING_SHARE of its value and step. The point itself when nothing is held or the solve fails. */
export function correctedPoint(rows: readonly Constraint[], bounds: readonly VariableBound[], point: Point): Point {
  const held = heldRows(rows, point.x);
  if (held.length === 0) return point;
  const step = leastSquaresSolution(
    held.map((row) => row.normal),
    held.map((row) => -row.excess),
  );
  if (isSpreadsheetErrorValue(step)) return point;
  const x = point.x.map((value, at) => Math.min(bounds[at]?.upper ?? Infinity, Math.max(bounds[at]?.lower ?? -Infinity, value + (step[at] ?? 0))));
  const drift = point.drift.map((value, at) => {
    const moved = (x[at] ?? 0) - (point.x[at] ?? 0);
    return moved === 0 ? value : value + ROUNDING_SHARE * (Math.abs(x[at] ?? 0) + Math.abs(moved));
  });
  return { x, drift };
}
