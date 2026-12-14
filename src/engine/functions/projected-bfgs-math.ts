/**
 * A local minimum, within a box, of a function whose gradient is known: BFGS on the inverse Hessian, each step
 * projected into the box with the coordinates held at a bound dropped from it, and a backtracking line search.
 * It stops where scipy's L-BFGS-B (as scipy.optimize.minimize calls it by default) stops: the projected gradient
 * within gtol, or a step that lowers the value by no more than ftol relative to it. Pure.
 */

import { dot } from "./linear-algebra-math";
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

// scipy's defaults: gtol, ftol (factr 1e7 times ε), maxfun and maxiter; dcsrch's sufficient-decrease share; maxls.
const GRADIENT_TOLERANCE = 1e-5;
const DECREASE_TOLERANCE = 1e7 * Number.EPSILON;
const MAX_EVALUATIONS = 15000;
const MAX_ITERATIONS = 15000;
const SUFFICIENT_DECREASE = 1e-3;
const LINE_SEARCH_STEPS = 20;
const HALF = 0.5;

interface Point extends ValueAndGradient {
  x: number[];
}

interface Search {
  f: (x: number[]) => ValueAndGradient;
  box: Box;
  evaluations: number;
}

const evaluate = (search: Search, x: number[]): Point => {
  search.evaluations += 1;
  return { x, ...search.f(x) };
};

const clamped = (x: readonly number[], box: Box): number[] => x.map((value, i) => Math.min(Math.max(value, box.lower[i] ?? value), box.upper[i] ?? value));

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
 *  L-BFGS-B minimises over the free subspace); null when that is no descent. */
function direction(inverse: number[][], point: Point, box: Box): number[] | null {
  const free = point.gradient.map((slope, i) => (isHeld(point, box, i) ? 0 : slope));
  const step = inverse.map((row, i) => (isHeld(point, box, i) ? 0 : -dot(row, free)));
  return dot(step, free) < 0 ? step : null;
}

interface Trial {
  point: Point;
  d: number[];
}

/** From `step`, halve until the projected step is a descent and lowers the value enough (Armijo on the step
 *  actually taken; a projection can turn a descent uphill), at most `left` more times; null if it never does or
 *  the projection leaves no step. */
function backtrack(search: Search, trial: Trial, step: number, left: number): Point | null {
  if (left === 0 || search.evaluations >= MAX_EVALUATIONS) return null;
  const { point, d } = trial;
  const x = clamped(
    point.x.map((value, i) => value + step * (d[i] ?? 0)),
    search.box,
  );
  const moved = x.map((value, i) => value - (point.x[i] ?? 0));
  if (moved.every((change) => change === 0)) return null;
  const slope = dot(point.gradient, moved);
  if (slope >= 0) return backtrack(search, trial, step * HALF, left - 1);
  const next = evaluate(search, x);
  if (next.value <= point.value + SUFFICIENT_DECREASE * slope) return next;
  return backtrack(search, trial, step * HALF, left - 1);
}

// scipy's first trial step when every coordinate is bounded on both sides.
const FIRST_STEP = 1;

const lineSearch = (search: Search, point: Point, d: number[]): Point | null => backtrack(search, { point, d }, FIRST_STEP, LINE_SEARCH_STEPS);

const identity = (size: number): number[][] => Array.from({ length: size }, (_, i) => Array.from({ length: size }, (_cell, j) => (i === j ? 1 : 0)));

/** The BFGS update of the inverse Hessian from step s and gradient change y, the first one made from (s·y / y·y)·I
 *  as L-BFGS-B scales its first matrix; skipped, matrix and all, unless s·y > ε·|g·s|, L-BFGS-B's own skip. */
function updated(state: State, s: number[], y: number[], before: Point): Pick<State, "inverse" | "learned"> {
  const sy = dot(s, y);
  if (!(sy > Number.EPSILON * Math.abs(dot(before.gradient, s)))) return { inverse: state.inverse, learned: state.learned };
  const scale = sy / dot(y, y);
  const inverse = state.learned ? state.inverse : state.inverse.map((row) => row.map((value) => value * scale));
  const hy = inverse.map((row) => dot(row, y));
  const yhy = dot(y, hy);
  const next = inverse.map((row, i) =>
    row.map((value, j) => value + ((sy + yhy) * (s[i] ?? 0) * (s[j] ?? 0)) / sy ** 2 - ((hy[i] ?? 0) * (s[j] ?? 0) + (s[i] ?? 0) * (hy[j] ?? 0)) / sy),
  );
  return { inverse: next, learned: true };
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
  return { point: next, ...updated(state, s, y, point) };
}

const isResult = (value: State | ProjectedBfgsResult): value is ProjectedBfgsResult => "settled" in value;

/** A local minimum of f from `start` (clamped into the box). A value that is no finite number should come with a
 *  zero gradient, as scikit-learn's failed likelihood does, and then the search stops there. */
export function projectedBfgs(f: (x: number[]) => ValueAndGradient, start: number[], box: Box): ProjectedBfgsResult {
  const search: Search = { f, box, evaluations: 0 };
  const first = evaluate(search, clamped(start, box));
  const state = { current: { point: first, inverse: identity(start.length), learned: false }, iterations: 0 };
  for (;;) {
    const { point } = state.current;
    if (projectedGradientSize(point, box) <= GRADIENT_TOLERANCE) return { x: point.x, value: point.value, settled: true };
    if (state.iterations >= MAX_ITERATIONS) return { x: point.x, value: point.value, settled: false };
    const next = iterate(search, state.current);
    if (isResult(next)) return next;
    state.current = next;
    state.iterations += 1;
  }
}
