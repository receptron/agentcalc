/**
 * The correction of a point phase 1 found: phase 1 meets every row only to one shared excess t, so a row whose figures
 * are far smaller than another's is met only to the larger row's rounding. The correction moves x by least-squares
 * steps that zero the exact excess of the rows it holds (each equality, and each inequality x is past). As in an
 * active-set search, a step stops at the first bound or inequality it would cross: the variable is set on the bound
 * and held there while the rows push it past, the row zeroed, so the others take up the excess. A held inequality a
 * step leaves clear of (it was overshot to meet a stronger one) is released.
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
// Releasing a row and reaching a bound do not use up CORRECTION_STEPS; this caps the steps so they cannot cycle.
const MOST_CORRECTION_STEPS = 256;

/** Where the correction is: x, and which rows are to be zeroed. */
interface Correction {
  x: number[];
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
function stepFor(rows: readonly Constraint[], state: Correction, held: readonly boolean[]): number[] {
  const free = (normal: readonly number[]): number[] => normal.map((value, at) => (held[at] === true ? 0 : value / largest(normal)));
  const zeroed = rows.filter((_, at) => state.zeroing[at] === true);
  const scaledExcess = (row: Constraint, x: readonly number[]): number => exactExcess(row, x) / largest(row.normal);
  const step = leastSquaresSolution(
    zeroed.map((row) => free(row.normal)),
    zeroed.map((row) => -scaledExcess(row, state.x)),
    (candidate) => zeroed.map((row) => -scaledExcess(row, plus(state.x, candidate))),
  );
  return isSpreadsheetErrorValue(step) ? state.x.map(() => 0) : step.map((value, at) => (held[at] === true ? 0 : value));
}

/** Whether x sits on a bound of the variable that the step would carry it past. */
const pushesPast = (bound: VariableBound | undefined, value: number, delta: number): boolean =>
  bound !== undefined && ((delta < 0 && value === bound.lower) || (delta > 0 && value === bound.upper));

/** The variables held on their bound for this step: those on a bound the step would push past, found afresh each step
 *  (adding one changes the step, so until none is added), so a variable leaves its bound once the rows pull it inward. */
function heldFor(rows: readonly Constraint[], bounds: readonly VariableBound[], state: Correction, held: readonly boolean[]): boolean[] {
  const step = stepFor(rows, state, held);
  const next = held.map((isHeld, at) => isHeld || pushesPast(bounds[at], state.x[at] ?? 0, step[at] ?? 0));
  return next.some((isHeld, at) => isHeld && held[at] !== true) ? heldFor(rows, bounds, state, next) : next;
}

/** The bounds the step would carry a free variable past, each with the share of the step that reaches it. */
const boundStops = (bounds: readonly VariableBound[], x: readonly number[], step: readonly number[]): Stop[] =>
  step.flatMap((delta, variable) => {
    const bound = bounds[variable];
    const from = x[variable] ?? 0;
    if (bound === undefined || delta === 0) return [];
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

/** One step, up to the first bound or inequality it reaches (the variable set on that bound, the row zeroed); the whole
 *  step when none. A held inequality the step leaves clear of is released. Whether the held rows changed or a stop
 *  was reached comes with it. */
function corrected(rows: readonly Constraint[], bounds: readonly VariableBound[], state: Correction): { next: Correction; changed: boolean } {
  const step = stepFor(
    rows,
    state,
    heldFor(
      rows,
      bounds,
      state,
      state.x.map(() => false),
    ),
  );
  const stops = [...boundStops(bounds, state.x, step), ...rowStops(rows, state, step)];
  const first = stops.reduce<Stop | undefined>((earliest, stop) => (earliest === undefined || stop.share < earliest.share ? stop : earliest), undefined);
  const moved = plus(state.x, step, first?.share ?? 1).map((value, at) => (at === first?.variable ? (first.value ?? value) : clipped(value, bounds[at])));
  const zeroing = state.zeroing.map((isZeroed, at) => at === first?.row || (isZeroed && !isClearOf(rows[at] ?? EMPTY_ROW, moved)));
  const changed = first !== undefined || zeroing.some((isZeroed, at) => isZeroed !== state.zeroing[at]);
  return { next: { x: moved, zeroing }, changed };
}

/** Steps until CORRECTION_STEPS in a row change nothing held and reach no stop, or MOST_CORRECTION_STEPS in all. */
function correctedUntilSettled(
  rows: readonly Constraint[],
  bounds: readonly VariableBound[],
  state: Correction,
  quietLeft: number,
  stepsLeft: number,
): Correction {
  if (quietLeft === 0 || stepsLeft === 0) return state;
  const { next, changed } = corrected(rows, bounds, state);
  return correctedUntilSettled(rows, bounds, next, changed ? CORRECTION_STEPS : quietLeft - 1, stepsLeft - 1);
}

/** The corrected point; each moved entry's drift grows by ROUNDING_SHARE of its value and move. The point itself when
 *  no row is to be zeroed. */
export function correctedPoint(rows: readonly Constraint[], bounds: readonly VariableBound[], point: Point): Point {
  const zeroing = rows.map((row) => row.equality || exactExcess(row, point.x) > 0);
  if (!zeroing.includes(true)) return point;
  const { x } = correctedUntilSettled(rows, bounds, { x: [...point.x], zeroing }, CORRECTION_STEPS, MOST_CORRECTION_STEPS);
  const drift = point.drift.map((value, at) => {
    const shift = (x[at] ?? 0) - (point.x[at] ?? 0);
    return shift === 0 ? value : value + ROUNDING_SHARE * (Math.abs(x[at] ?? 0) + Math.abs(shift));
  });
  return { x, drift };
}
