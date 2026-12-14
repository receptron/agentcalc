/**
 * The correction of a point phase 1 found: phase 1 meets every row only to one shared excess t, so a row whose figures
 * are far smaller than another's is met only to the larger row's rounding. The correction moves x by least-squares
 * steps that zero the exact excess of the rows it holds (each equality, and each inequality x is past). As in an
 * active-set search, a step stops at the first bound or inequality it would cross, which is then held (the variable on
 * its bound, the row zeroed) for the steps after, so the others take up the excess. A held inequality a step leaves
 * clear of (it was overshot to meet a stronger one) is released.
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

/** Where the correction is: x, which variables are held on a bound, and which rows are to be zeroed. */
interface Correction {
  x: number[];
  held: boolean[];
  zeroing: boolean[];
}

/** What first stops a step: the share of it taken, and the bound (its variable and value) or row reached there. */
interface Stop {
  share: number;
  variable?: number;
  value?: number;
  row?: number;
}

const EMPTY_ROW: Constraint = { normal: [], rhs: 0, equality: true };

/** normal·x − rhs rounded once, so a row of large terms does not hand the solve its own rounding as excess. */
const exactExcess = (row: Constraint, x: readonly number[]): number => sumOfProducts(-row.rhs, row.normal, x);

// A row's exact excess is off by a few ε of its terms once x itself is rounded.
const RELEASE_SHARE = 64 * Number.EPSILON;

/** Whether a held inequality is met with room beyond its rounding at x: the step overshot it to satisfy another held
 *  row, so it is let go and the others decide x. */
const isClearOf = (row: Constraint, x: readonly number[]): boolean => {
  const terms = row.normal.reduce((sum, value, k) => sum + Math.abs(value * (x[k] ?? 0)), Math.abs(row.rhs));
  return !row.equality && exactExcess(row, x) < -RELEASE_SHARE * terms;
};

const plus = (x: readonly number[], step: readonly number[], share = 1): number[] => x.map((value, at) => value + share * (step[at] ?? 0));

const clipped = (value: number, bound: VariableBound | undefined): number => Math.min(bound?.upper ?? Infinity, Math.max(bound?.lower ?? -Infinity, value));

const largest = (normal: readonly number[]): number => normal.reduce((most, value) => Math.max(most, Math.abs(value)), 0) || 1;

/** The least-squares step over the variables not held that zeroes the held rows' exact excess; none when it fails. Each
 *  row is scaled to its largest entry, so held inequalities that cannot all be met split the miss instead of the row
 *  with the larger figures taking all of it, which lets the one left clear be released. */
function stepFor(rows: readonly Constraint[], state: Correction): number[] {
  const free = (normal: readonly number[]): number[] => normal.map((value, at) => (state.held[at] === true ? 0 : value / largest(normal)));
  const zeroed = rows.filter((_, at) => state.zeroing[at] === true);
  const scaledExcess = (row: Constraint, x: readonly number[]): number => exactExcess(row, x) / largest(row.normal);
  const step = leastSquaresSolution(
    zeroed.map((row) => free(row.normal)),
    zeroed.map((row) => -scaledExcess(row, state.x)),
    (candidate) => zeroed.map((row) => -scaledExcess(row, plus(state.x, candidate))),
  );
  return isSpreadsheetErrorValue(step) ? state.x.map(() => 0) : step.map((value, at) => (state.held[at] === true ? 0 : value));
}

/** The bounds the step would carry a free variable past, each with the share of the step that reaches it. */
const boundStops = (bounds: readonly VariableBound[], state: Correction, step: readonly number[]): Stop[] =>
  step.flatMap((delta, variable) => {
    const bound = bounds[variable];
    const from = state.x[variable] ?? 0;
    if (state.held[variable] === true || bound === undefined || delta === 0) return [];
    const value = delta > 0 ? bound.upper : bound.lower;
    return from + delta === clipped(from + delta, bound) ? [] : [{ share: (value - from) / delta, variable, value }];
  });

/** The inequalities not held that x meets and the full step would miss, each with the share of the step that reaches it. */
const rowStops = (rows: readonly Constraint[], state: Correction, step: readonly number[]): Stop[] =>
  rows.flatMap((constraint, row) => {
    if (state.zeroing[row] === true) return [];
    const before = exactExcess(constraint, state.x);
    const after = exactExcess(constraint, plus(state.x, step));
    return after > 0 && before <= 0 ? [{ share: before / (before - after), row }] : [];
  });

/** One step, up to the first bound or inequality it reaches, which is then held; the whole step when none. A held
 *  inequality the step leaves clear of is released. */
function corrected(rows: readonly Constraint[], bounds: readonly VariableBound[], state: Correction): Correction {
  const step = stepFor(rows, state);
  const stops = [...boundStops(bounds, state, step), ...rowStops(rows, state, step)];
  const first = stops.reduce<Stop | undefined>((earliest, stop) => (earliest === undefined || stop.share < earliest.share ? stop : earliest), undefined);
  const moved = plus(state.x, step, first?.share ?? 1).map((value, at) => (at === first?.variable ? (first.value ?? value) : clipped(value, bounds[at])));
  return {
    x: moved,
    held: state.held.map((isHeld, at) => isHeld || at === first?.variable),
    zeroing: state.zeroing.map((isZeroed, at) => at === first?.row || (isZeroed && !isClearOf(rows[at] ?? EMPTY_ROW, moved))),
  };
}

const gained = (after: readonly boolean[], before: readonly boolean[]): boolean => after.some((flag, at) => flag && before[at] !== true);

/** Steps until CORRECTION_STEPS pass without a new bound or row held (at most one more per variable and row); a step
 *  that releases a row counts as one of them, so holding and releasing cannot go on without end. */
function correctedUntilSettled(rows: readonly Constraint[], bounds: readonly VariableBound[], state: Correction, stepsLeft: number): Correction {
  if (stepsLeft === 0) return state;
  const next = corrected(rows, bounds, state);
  const released = gained(state.zeroing, next.zeroing);
  const grew = !released && (gained(next.held, state.held) || gained(next.zeroing, state.zeroing));
  return correctedUntilSettled(rows, bounds, next, grew ? stepsLeft : stepsLeft - 1);
}

/** The corrected point; each moved entry's drift grows by ROUNDING_SHARE of its value and move. The point itself when
 *  no row is to be zeroed. */
export function correctedPoint(rows: readonly Constraint[], bounds: readonly VariableBound[], point: Point): Point {
  const zeroing = rows.map((row) => row.equality || exactExcess(row, point.x) > 0);
  if (!zeroing.includes(true)) return point;
  const { x } = correctedUntilSettled(rows, bounds, { x: [...point.x], held: point.x.map(() => false), zeroing }, CORRECTION_STEPS);
  const drift = point.drift.map((value, at) => {
    const shift = (x[at] ?? 0) - (point.x[at] ?? 0);
    return shift === 0 ? value : value + ROUNDING_SHARE * (Math.abs(x[at] ?? 0) + Math.abs(shift));
  });
  return { x, drift };
}
