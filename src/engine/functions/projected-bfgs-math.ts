/**
 * A local minimum, within a box, of a function whose gradient is known: BFGS on the inverse Hessian, the coordinates
 * held at a bound dropped from each step, and L-BFGS-B's line search (dcsrch) towards the step projected into the box.
 * It stops where scipy's L-BFGS-B (as scipy.optimize.minimize calls it by default) stops: the projected gradient
 * within gtol, or a step that lowers the value by no more than ftol relative to it. Pure.
 */

import { dot } from "./linear-algebra-math";
import { boxedDirection, clampedIntoBox, largestFeasibleStep } from "./box-step-math";
import { dcsrchNext, dcsrchStart, type DcsrchLimits, type DcsrchState } from "./dcsrch-math";
import type { Box } from "./nelder-mead-math";

export interface ValueAndGradient {
  value: number;
  gradient: number[];
}

export interface ProjectedBfgsResult {
  x: number[];
  value: number;
  settled: boolean;
}

// scipy's defaults: gtol, ftol (factr 1e7 times ε), maxfun and maxiter; maxls.
const GRADIENT_TOLERANCE = 1e-5;
const DECREASE_TOLERANCE = 1e7 * Number.EPSILON;
const MAX_EVALUATIONS = 15000;
const MAX_ITERATIONS = 15000;
const LINE_SEARCH_STEPS = 20;

interface Point extends ValueAndGradient {
  x: number[];
}

interface Search {
  f: (x: number[]) => ValueAndGradient;
  box: Box;
  evaluations: number;
  iterations: number;
}

const evaluate = (search: Search, x: number[]): Point => {
  search.evaluations += 1;
  return { x, ...search.f(x) };
};

/** scipy's projected gradient: a slope pushing out of the box counts only as far as the bound allows. */
const projectedGradientSize = ({ x, gradient }: Point, box: Box): number =>
  gradient.reduce((size, slope, i) => {
    const room = slope < 0 ? Math.max((x[i] ?? 0) - (box.upper[i] ?? 0), slope) : Math.min((x[i] ?? 0) - (box.lower[i] ?? 0), slope);
    return Math.max(size, Math.abs(room));
  }, 0);

/** Whether coordinate i sits at a bound that the gradient pushes it through: held there for this step. */
const isHeld = ({ x, gradient }: Point, box: Box, i: number): boolean =>
  ((x[i] ?? 0) <= (box.lower[i] ?? -Infinity) && (gradient[i] ?? 0) > 0) || ((x[i] ?? 0) >= (box.upper[i] ?? Infinity) && (gradient[i] ?? 0) < 0);

/** −H·g over the free coordinates only, the held ones at 0 (their gradient kept out of the others' step, as
 *  L-BFGS-B minimises over the free subspace), as a line inside the box; null when that is no descent. */
function direction(inverse: number[][], point: Point, box: Box): number[] | null {
  const free = point.gradient.map((slope, i) => (isHeld(point, box, i) ? 0 : slope));
  const step = inverse.map((row, i) => (isHeld(point, box, i) ? 0 : -dot(row, free)));
  return dot(step, free) < 0 ? boxedDirection(point.x, point.gradient, step, box) : null;
}

// L-BFGS-B's dcsrch settings: ftol and gtol (the sufficient-decrease and curvature shares), xtol, and its largest
// step, 1 on the first iteration when every coordinate is bounded and after it the step to the nearest bound, capped
// at scipy's `big`.
const LINE_SEARCH = { ftol: 1e-3, gtol: 0.9, xtol: 0.1, stpmin: 0 };
const FIRST_ITERATION_MAX_STEP = 1;
const LATER_MAX_STEP = 1e10;
// scipy's first trial step when every coordinate is bounded on both sides.
const FIRST_STEP = 1;

/** The trial at `step` along d, clamped against rounding past a bound; null where it does not move. */
function trialAt(search: Search, point: Point, d: readonly number[], step: number): Point | null {
  const x = clampedIntoBox(
    point.x.map((value, i) => value + step * (d[i] ?? 0)),
    search.box,
  );
  return x.every((value, i) => value === point.x[i]) ? null : evaluate(search, x);
}

/** dcsrch's trials from `state`, at most `left` more; the point it stops at, or null if it does not stop. */
function searchFrom(search: Search, line: Line, state: DcsrchState, left: number): Point | null {
  if (left === 0 || search.evaluations >= MAX_EVALUATIONS) return null;
  const tried = trialAt(search, line.point, line.d, state.step);
  if (tried === null) return null;
  const outcome = dcsrchNext(state, { value: tried.value, slope: dot(tried.gradient, line.d) }, line.limits);
  if (outcome.done) return Number.isFinite(tried.value) ? tried : null;
  return searchFrom(search, line, outcome.state, left - 1);
}

interface Line {
  point: Point;
  d: number[];
  limits: DcsrchLimits;
}

/** The largest step: P(x + p) lies in the box, so the step to the nearest bound is at least 1 but for rounding. */
const maxStep = (search: Search, point: Point, d: readonly number[]): number =>
  search.iterations === 0 ? FIRST_ITERATION_MAX_STEP : Math.max(FIRST_STEP, largestFeasibleStep(point.x, d, search.box, LATER_MAX_STEP));

/** L-BFGS-B's line search: dcsrch from a first step of 1, within maxls trials. */
function lineSearch(search: Search, point: Point, d: number[]): Point | null {
  const line = { point, d, limits: { ...LINE_SEARCH, stpmax: maxStep(search, point, d) } };
  const state = dcsrchStart({ value: point.value, slope: dot(point.gradient, d) }, FIRST_STEP, line.limits);
  return searchFrom(search, line, state, LINE_SEARCH_STEPS);
}

const identity = (size: number): number[][] => Array.from({ length: size }, (_, i) => Array.from({ length: size }, (_cell, j) => (i === j ? 1 : 0)));

/** The inverse Hessian, and whether an update has been made to it since it was last the identity. */
export interface InverseHessian {
  inverse: number[][];
  learned: boolean;
}

/** (I − ρ s yᵀ) H (I − ρ y sᵀ) + ρ s sᵀ with ρ = 1 / s·y, each ρ taken with one factor first so no product passes
 *  the largest double, and no difference of large terms cancels the small result. */
function productForm(inverse: number[][], s: readonly number[], y: readonly number[], sy: number): number[][] {
  const size = s.length;
  const v = Array.from({ length: size }, (_, i) => Array.from({ length: size }, (_cell, j) => (i === j ? 1 : 0) - ((y[i] ?? 0) / sy) * (s[j] ?? 0)));
  const hv = inverse.map((row) => v[0]?.map((_cell, j) => row.reduce((sum, value, k) => sum + value * (v[k]?.[j] ?? 0), 0)) ?? []);
  return v.map(
    (_row, i) => hv[0]?.map((_cell, j) => hv.reduce((sum, row, k) => sum + (v[k]?.[i] ?? 0) * (row[j] ?? 0), 0) + ((s[i] ?? 0) / sy) * (s[j] ?? 0)) ?? [],
  );
}

/** The BFGS update of the inverse Hessian from step s and gradient change y, the first one made from (s·y / y·y)·I
 *  as L-BFGS-B scales its first matrix; skipped, matrix and all, unless s·y > ε·|g·s|, L-BFGS-B's own skip. */
export function bfgsUpdated(state: InverseHessian, s: readonly number[], y: readonly number[], gradientBefore: readonly number[]): InverseHessian {
  const sy = dot(s, y);
  if (!(sy > Number.EPSILON * Math.abs(dot(gradientBefore, s)))) return { inverse: state.inverse, learned: state.learned };
  const scale = sy / dot(y, y);
  const inverse = state.learned ? state.inverse : state.inverse.map((row) => row.map((value) => value * scale));
  return { inverse: productForm(inverse, s, y, sy), learned: true };
}

/** Whether a step from `before` to `after` lowered the value by no more than ftol relative to it. */
const barelyLowered = (before: Point, after: Point): boolean =>
  before.value - after.value <= DECREASE_TOLERANCE * Math.max(Math.abs(before.value), Math.abs(after.value), 1);

interface State {
  point: Point;
  inverse: number[][];
  learned: boolean;
}

/** One iteration: the next state, a finished result, or a fresh start of the inverse Hessian when its step fails. */
function iterate(search: Search, state: State): State | ProjectedBfgsResult {
  const { point } = state;
  const d = direction(state.inverse, point, search.box);
  const next = d === null ? null : lineSearch(search, point, d);
  if (next === null) {
    if (state.learned) return { point, inverse: identity(point.x.length), learned: false };
    return { x: point.x, value: point.value, settled: false };
  }
  if (barelyLowered(point, next)) return { x: next.x, value: next.value, settled: true };
  const s = next.x.map((value, i) => value - (point.x[i] ?? 0));
  const y = next.gradient.map((value, i) => value - (point.gradient[i] ?? 0));
  return { point: next, ...bfgsUpdated(state, s, y, point.gradient) };
}

const isResult = (value: State | ProjectedBfgsResult): value is ProjectedBfgsResult => "settled" in value;

/** A local minimum of f from `start` (clamped into the box). A value that is no finite number should come with a
 *  zero gradient, as scikit-learn's failed likelihood does, and then the search stops there. */
export function projectedBfgs(f: (x: number[]) => ValueAndGradient, start: number[], box: Box): ProjectedBfgsResult {
  const search: Search = { f, box, evaluations: 0, iterations: 0 };
  const first = evaluate(search, clampedIntoBox(start, box));
  const state = { current: { point: first, inverse: identity(start.length), learned: false } };
  for (;;) {
    const { point } = state.current;
    if (projectedGradientSize(point, box) <= GRADIENT_TOLERANCE) return { x: point.x, value: point.value, settled: true };
    if (search.iterations >= MAX_ITERATIONS) return { x: point.x, value: point.value, settled: false };
    const next = iterate(search, state.current);
    if (isResult(next)) return next;
    state.current = next;
    search.iterations += 1;
  }
}
