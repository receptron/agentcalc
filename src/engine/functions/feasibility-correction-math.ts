/**
 * The correction of a point phase 1 found: phase 1 meets every row only to one shared excess t, so a row whose figures
 * are far smaller than another's is met only to the larger row's rounding. The correction moves x by least-squares
 * steps that zero the exact excess of every row x holds (each equality, and each inequality x is past). A variable a
 * step would carry past a bound is set onto it and held there for the steps after, so the others take up the excess.
 * The caller keeps the result only if it meets every row. Pure.
 */

import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import type { Constraint, Point } from "./active-set-math";
import { sumOfProducts } from "./exact-residual-math";
import type { VariableBound } from "./linear-program-math";
import { leastSquaresSolution } from "./least-squares-solve-math";
import { ROUNDING_SHARE } from "./quadratic-step-math";

// Each step's residual is exact, so a step takes out all but the solve's own rounding of what is left; a few suffice.
const CORRECTION_STEPS = 3;

/** Where the correction is: x, and which variables are held on the bound a step carried them to. */
interface Correction {
  x: number[];
  held: boolean[];
}

/** normal·x − rhs rounded once, so a row of large terms does not hand the solve its own rounding as excess. */
const exactExcess = (row: Constraint, x: readonly number[]): number => sumOfProducts(-row.rhs, row.normal, x);

const plus = (x: readonly number[], step: readonly number[]): number[] => x.map((value, at) => value + (step[at] ?? 0));

const clipped = (value: number, bound: VariableBound | undefined): number => Math.min(bound?.upper ?? Infinity, Math.max(bound?.lower ?? -Infinity, value));

/** Each equality, and each inequality x misses: an inequality x meets with equality may go slack. */
const rowsToZero = (rows: readonly Constraint[], x: readonly number[]): Constraint[] => rows.filter((row) => row.equality || exactExcess(row, x) > 0);

/** The least-squares step over the variables not held that zeroes the rows' exact excess; none when the solve fails. */
function stepFor(rows: readonly Constraint[], state: Correction): number[] {
  const free = (normal: readonly number[]): number[] => normal.map((value, at) => (state.held[at] === true ? 0 : value));
  const step = leastSquaresSolution(
    rows.map((row) => free(row.normal)),
    rows.map((row) => -exactExcess(row, state.x)),
    (candidate) => rows.map((row) => -exactExcess(row, plus(state.x, candidate))),
  );
  return isSpreadsheetErrorValue(step) ? state.x.map(() => 0) : step.map((value, at) => (state.held[at] === true ? 0 : value));
}

/** One step, clipped: a variable it carries past a bound is set onto it and held from now on. */
function corrected(rows: readonly Constraint[], bounds: readonly VariableBound[], state: Correction): Correction {
  const moved = plus(state.x, stepFor(rows, state));
  const x = moved.map((value, at) => clipped(value, bounds[at]));
  return { x, held: state.held.map((isHeld, at) => isHeld || x[at] !== moved[at]) };
}

/** Steps until CORRECTION_STEPS pass without a new variable held (at most one more per variable). */
function correctedUntilSettled(rows: readonly Constraint[], bounds: readonly VariableBound[], state: Correction, stepsLeft: number): Correction {
  if (stepsLeft === 0) return state;
  const next = corrected(rows, bounds, state);
  const newlyHeld = next.held.some((isHeld, at) => isHeld && state.held[at] !== true);
  return correctedUntilSettled(rows, bounds, next, newlyHeld ? stepsLeft : stepsLeft - 1);
}

/** The corrected point; each moved entry's drift grows by ROUNDING_SHARE of its value and move. The point itself when
 *  no row is to be zeroed. */
export function correctedPoint(rows: readonly Constraint[], bounds: readonly VariableBound[], point: Point): Point {
  const toZero = rowsToZero(rows, point.x);
  if (toZero.length === 0) return point;
  const { x } = correctedUntilSettled(toZero, bounds, { x: [...point.x], held: point.x.map(() => false) }, CORRECTION_STEPS);
  const drift = point.drift.map((value, at) => {
    const shift = (x[at] ?? 0) - (point.x[at] ?? 0);
    return shift === 0 ? value : value + ROUNDING_SHARE * (Math.abs(x[at] ?? 0) + Math.abs(shift));
  });
  return { x, drift };
}
