/**
 * The correction of a point phase 1 found: phase 1 meets every row only to one shared excess t, so a row whose figures
 * are far smaller than another's is met only to the larger row's rounding. The correction moves x by least-squares
 * steps, bounded to x's boxes, that zero the exact excess of the rows it holds (each equality, and each inequality x
 * is past). As in an active-set search, a step stops at the first inequality it would cross, which is zeroed from then
 * on, so the others take up the excess. A held inequality a step leaves clear of (it was overshot to meet a stronger
 * one) is released.
 * The caller keeps the result only if it meets every row. Pure.
 */

import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { constraintNoise, type Constraint, type Point } from "./active-set-math";
import { boundedLeastSquares } from "./bounded-least-squares-math";
import { sumOfProducts } from "./exact-residual-math";
import type { VariableBound } from "./linear-program-math";
import { ROUNDING_SHARE } from "./quadratic-step-math";

// Each step's residual is exact, so a step takes out all but the solve's own rounding of what is left; a few suffice.
const CORRECTION_STEPS = 3;
// Holding or releasing a row does not use up CORRECTION_STEPS; this caps the steps so they cannot cycle.
const MOST_CORRECTION_STEPS = 256;

// A solve's entries are off by a few ε of its largest one; an entry below that is its rounding, not a move.
const STEP_NOISE_SHARE = 64 * Number.EPSILON;

/** Which held rows a step zeroes: every one, so rows that cannot all be met split the miss; or only those that have
 *  been past their own rounding, at this x or an earlier one, so a row of small figures is not left a share of a miss
 *  another row holds within its rounding, and a row once zeroed stays zeroed while a coupled one is corrected. */
export type CorrectionTarget = "every held row" | "rows past their rounding";

/** Where the correction is: x, the drift its moves have carried into each entry, which rows are held, which of those
 *  a step zeroes, and which have been past their rounding. */
interface Correction {
  x: number[];
  drift: number[];
  zeroing: boolean[];
  target: CorrectionTarget;
  pastRounding: boolean[];
}

/** What first stops a step: the share of it taken, and the row reached there. */
interface Stop {
  share: number;
  row: number;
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

/** Whether the row's excess at x is beyond the rounding of its own terms and x's drift. */
function isPastRounding(state: Correction, row: Constraint): boolean {
  const excess = exactExcess(row, state.x);
  return (row.equality ? Math.abs(excess) : excess) > constraintNoise(row, state);
}

/** The rows that have been past their rounding, this x included; tracked only when a step zeroes just those. */
const pastRoundingSoFar = (rows: readonly Constraint[], state: Correction): boolean[] =>
  state.target === "every held row" ? state.pastRounding : rows.map((row, at) => state.pastRounding[at] === true || isPastRounding(state, row));

/** Whether a step zeroes the row: it is held, and, when only rows past their rounding are zeroed, it has been. */
const isZeroedBy = (state: Correction, at: number): boolean =>
  state.zeroing[at] === true && (state.target === "every held row" || state.pastRounding[at] === true);

/** The step that zeroes the held rows' exact excess as nearly as x's boxes allow, by bounded least squares over the
 *  variables whose box has width (a fixed one does not move), so a variable stays on a bound only while the rows
 *  would carry it past and leaves it once they pull it inward; none when the solve fails. Each row is scaled to its
 *  largest entry, so held inequalities that cannot all be met split the miss instead of the row with the larger
 *  figures taking all of it, which lets the one left clear be released. */
function stepFor(rows: readonly Constraint[], bounds: readonly VariableBound[], state: Correction): number[] {
  const lowerRoom = state.x.map((value, at) => (bounds[at]?.lower ?? -Infinity) - value);
  const upperRoom = state.x.map((value, at) => (bounds[at]?.upper ?? Infinity) - value);
  const movable = state.x.flatMap((_, at) => ((lowerRoom[at] ?? 0) < (upperRoom[at] ?? 0) ? [at] : []));
  const zeroed = rows.filter((_, at) => isZeroedBy(state, at));
  const scaledRows = zeroed.map((row) => movable.map((at) => (row.normal[at] ?? 0) / largest(row.normal)));
  const targets = zeroed.map((row) => -exactExcess(row, state.x) / largest(row.normal));
  const pick = (values: readonly number[]): number[] => movable.map((at) => values[at] ?? 0);
  const fit = boundedLeastSquares(scaledRows, targets, pick(lowerRoom), pick(upperRoom));
  const step = state.x.map(() => 0);
  if (!isSpreadsheetErrorValue(fit)) movable.forEach((variable, at) => (step[variable] = fit.x[at] ?? 0));
  return withoutNoise(step);
}

/** The step with each entry below STEP_NOISE_SHARE of its largest set to 0, so an entry that must stay put does. */
function withoutNoise(step: readonly number[]): number[] {
  const noise = STEP_NOISE_SHARE * largest(step);
  return step.map((value) => (Math.abs(value) <= noise ? 0 : value));
}

/** x moved by `share` of the step, inside its boxes; an entry the step carries onto a bound takes the bound exactly. */
const movedBy = (bounds: readonly VariableBound[], x: readonly number[], step: readonly number[], share: number): number[] =>
  x.map((value, at) => {
    const bound = bounds[at];
    const delta = share * (step[at] ?? 0);
    if (bound !== undefined && delta !== 0 && delta === bound.lower - value) return bound.lower;
    if (bound !== undefined && delta !== 0 && delta === bound.upper - value) return bound.upper;
    return clipped(value + delta, bound);
  });

/** The inequalities not held that x meets and the full step would miss, each with the share of the step that reaches it. */
const rowStops = (rows: readonly Constraint[], state: Correction, step: readonly number[]): Stop[] =>
  rows.flatMap((constraint, row) => {
    if (state.zeroing[row] === true) return [];
    const before = exactExcess(constraint, state.x);
    const after = exactExcess(constraint, plus(state.x, step));
    return after > 0 && before <= 0 ? [{ share: before / (before - after), row }] : [];
  });

/** One step, up to the first inequality it reaches (each one reached there zeroed from then on); the whole step when none. A held inequality
 *  the step leaves clear of is released. Whether the rows a step zeroes changed (held, or newly past their rounding)
 *  comes with it. */
function corrected(rows: readonly Constraint[], bounds: readonly VariableBound[], state: Correction): { next: Correction; changed: boolean } {
  const pastRounding = pastRoundingSoFar(rows, state);
  const step = stepFor(rows, bounds, { ...state, pastRounding });
  const stops = rowStops(rows, state, step);
  const firstShare = stops.reduce((earliest, stop) => Math.min(earliest, stop.share), 1);
  const reached = new Set(stops.filter((stop) => stop.share === firstShare).map((stop) => stop.row));
  const moved = movedBy(bounds, state.x, step, firstShare);
  const zeroing = state.zeroing.map((isZeroed, at) => reached.has(at) || (isZeroed && !isClearOf(rows[at] ?? EMPTY_ROW, moved)));
  const next = { ...state, x: moved, drift: driftAfter(state, moved), zeroing, pastRounding };
  const differs = (now: readonly boolean[], before: readonly boolean[]): boolean => now.some((value, at) => value !== before[at]);
  return { next, changed: differs(zeroing, state.zeroing) || differs(pastRounding, state.pastRounding) };
}

/** Steps until CORRECTION_STEPS in a row change no zeroed row, or MOST_CORRECTION_STEPS in all. */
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

/** The drift after a step: each moved entry's grows by ROUNDING_SHARE of its value and move. */
const driftAfter = (state: Correction, moved: readonly number[]): number[] =>
  state.drift.map((value, at) => {
    const shift = (moved[at] ?? 0) - (state.x[at] ?? 0);
    return shift === 0 ? value : value + ROUNDING_SHARE * (Math.abs(moved[at] ?? 0) + Math.abs(shift));
  });

/** The corrected point, with the drift its steps carried. The point itself when no row is to be zeroed. */
export function correctedPoint(
  rows: readonly Constraint[],
  bounds: readonly VariableBound[],
  point: Point,
  target: CorrectionTarget = "every held row",
): Point {
  const zeroing = rows.map((row) => row.equality || exactExcess(row, point.x) > 0);
  if (!zeroing.includes(true)) return point;
  const start = { x: [...point.x], drift: [...point.drift], zeroing, target, pastRounding: rows.map(() => false) };
  const { x, drift } = correctedUntilSettled(rows, bounds, start, CORRECTION_STEPS, MOST_CORRECTION_STEPS);
  return { x, drift };
}
