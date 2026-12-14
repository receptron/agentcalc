/**
 * The correction of a point phase 1 found: phase 1 meets every row only to one shared excess t, so a row whose figures
 * are far smaller than another's is met only to the larger row's rounding. The correction moves x by least-squares
 * steps that zero the exact excess of every row x holds (each equality, and each inequality x is past). A variable a
 * step would carry past a bound is set onto it and held there for the steps after, so the others take up the excess,
 * and an inequality a step carries x past is zeroed from then on.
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

/** Where the correction is: x, which variables are held on the bound a step carried them to, and which rows are to
 *  be zeroed (each equality, and each inequality x has been past). */
interface Correction {
  x: number[];
  held: boolean[];
  zeroing: boolean[];
}

/** normal·x − rhs rounded once, so a row of large terms does not hand the solve its own rounding as excess. */
const exactExcess = (row: Constraint, x: readonly number[]): number => sumOfProducts(-row.rhs, row.normal, x);

const plus = (x: readonly number[], step: readonly number[]): number[] => x.map((value, at) => value + (step[at] ?? 0));

const clipped = (value: number, bound: VariableBound | undefined): number => Math.min(bound?.upper ?? Infinity, Math.max(bound?.lower ?? -Infinity, value));

/** Which rows to zero at x: those already zeroed, each equality, and each inequality x misses. An inequality x meets
 *  with equality may go slack; one a step carries x past is zeroed from then on. */
const zeroingAt = (rows: readonly Constraint[], x: readonly number[], before: readonly boolean[]): boolean[] =>
  rows.map((row, at) => before[at] === true || row.equality || exactExcess(row, x) > 0);

/** The least-squares step over the variables not held that zeroes the rows' exact excess; none when the solve fails. */
function stepFor(rows: readonly Constraint[], state: Correction): number[] {
  const free = (normal: readonly number[]): number[] => normal.map((value, at) => (state.held[at] === true ? 0 : value));
  const zeroed = rows.filter((_, at) => state.zeroing[at] === true);
  const step = leastSquaresSolution(
    zeroed.map((row) => free(row.normal)),
    zeroed.map((row) => -exactExcess(row, state.x)),
    (candidate) => zeroed.map((row) => -exactExcess(row, plus(state.x, candidate))),
  );
  return isSpreadsheetErrorValue(step) ? state.x.map(() => 0) : step.map((value, at) => (state.held[at] === true ? 0 : value));
}

/** One step, clipped: a variable it carries past a bound is set onto it and held, and a row it carries x past is
 *  zeroed, from now on. */
function corrected(rows: readonly Constraint[], bounds: readonly VariableBound[], state: Correction): Correction {
  const moved = plus(state.x, stepFor(rows, state));
  const x = moved.map((value, at) => clipped(value, bounds[at]));
  return { x, held: state.held.map((isHeld, at) => isHeld || x[at] !== moved[at]), zeroing: zeroingAt(rows, x, state.zeroing) };
}

const gained = (after: readonly boolean[], before: readonly boolean[]): boolean => after.some((flag, at) => flag && before[at] !== true);

/** Steps until CORRECTION_STEPS pass without a new variable held or row zeroed (at most one more per variable or row). */
function correctedUntilSettled(rows: readonly Constraint[], bounds: readonly VariableBound[], state: Correction, stepsLeft: number): Correction {
  if (stepsLeft === 0) return state;
  const next = corrected(rows, bounds, state);
  const grew = gained(next.held, state.held) || gained(next.zeroing, state.zeroing);
  return correctedUntilSettled(rows, bounds, next, grew ? stepsLeft : stepsLeft - 1);
}

/** The corrected point; each moved entry's drift grows by ROUNDING_SHARE of its value and move. The point itself when
 *  no row is to be zeroed. */
export function correctedPoint(rows: readonly Constraint[], bounds: readonly VariableBound[], point: Point): Point {
  const zeroing = zeroingAt(rows, point.x, []);
  if (!zeroing.includes(true)) return point;
  const { x } = correctedUntilSettled(rows, bounds, { x: [...point.x], held: point.x.map(() => false), zeroing }, CORRECTION_STEPS);
  const drift = point.drift.map((value, at) => {
    const shift = (x[at] ?? 0) - (point.x[at] ?? 0);
    return shift === 0 ? value : value + ROUNDING_SHARE * (Math.abs(x[at] ?? 0) + Math.abs(shift));
  });
  return { x, drift };
}
