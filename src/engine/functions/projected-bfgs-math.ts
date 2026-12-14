/**
 * A local minimum, within a box, of a function whose gradient is known: BFGS on the inverse Hessian, each step
 * projected into the box with the coordinates held at a bound dropped from it, and a backtracking line search.
 * It stops where scipy's L-BFGS-B (as scipy.optimize.minimize calls it by default) stops: the projected gradient
 * within gtol, or a step that lowers the value by no more than ftol relative to it. Pure.
 */

import { dot } from "./linear-algebra-math";
import { extrapolatedStep, extrapolationRange, type StepRange, type StepSample } from "./line-search-step-math";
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

// scipy's defaults: gtol, ftol (factr 1e7 times ε), maxfun and maxiter; dcsrch's sufficient-decrease and
// curvature shares; maxls.
const GRADIENT_TOLERANCE = 1e-5;
const DECREASE_TOLERANCE = 1e7 * Number.EPSILON;
const MAX_EVALUATIONS = 15000;
const MAX_ITERATIONS = 15000;
const SUFFICIENT_DECREASE = 1e-3;
const CURVATURE = 0.9;
const LINE_SEARCH_STEPS = 20;
const HALF = 0.5;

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

const clamped = (x: readonly number[], box: Box): number[] => x.map((value, i) => Math.min(Math.max(value, box.lower[i] ?? value), box.upper[i] ?? value));

/** scipy's projected gradient: a slope pushing out of the box counts only as far as the bound allows. */
const projectedGradientSize = ({ x, gradient }: Point, box: Box): number =>
  gradient.reduce((size, slope, i) => {
    const room = slope < 0 ? Math.max((x[i] ?? 0) - (box.upper[i] ?? 0), slope) : Math.min((x[i] ?? 0) - (box.lower[i] ?? 0), slope);
    return Math.max(size, Math.abs(room));
  }, 0);

/** Whether a move of `change` would push coordinate i through the bound it sits at. */
const pushesOut = (x: readonly number[], change: number, box: Box, i: number): boolean =>
  ((x[i] ?? 0) <= (box.lower[i] ?? -Infinity) && change < 0) || ((x[i] ?? 0) >= (box.upper[i] ?? Infinity) && change > 0);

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

type Attempt = { next: Point; slope: number; moved: number[] } | "still" | "uphill";

/** The point a step of length `step` along d reaches, projected into the box. */
const projectedAt = (search: Search, { point, d }: Trial, step: number): number[] =>
  clamped(
    point.x.map((value, i) => value + step * (d[i] ?? 0)),
    search.box,
  );

/** The projected step of length `step` along d, evaluated unless the projection leaves no step ("still") or
 *  turns it uphill ("uphill"). */
function attempt(search: Search, trial: Trial, step: number): Attempt {
  const { point } = trial;
  const x = projectedAt(search, trial, step);
  const moved = x.map((value, i) => value - (point.x[i] ?? 0));
  if (moved.every((change) => change === 0)) return "still";
  const slope = dot(point.gradient, moved);
  return slope >= 0 ? "uphill" : { next: evaluate(search, x), slope, moved };
}

/** Armijo on the step actually taken. */
const isSufficient = (point: Point, { next, slope }: { next: Point; slope: number }): boolean => next.value <= point.value + SUFFICIENT_DECREASE * slope;

interface Accepted {
  point: Point;
  step: number;
  left: number;
}

const samePoint = (a: readonly number[], b: readonly number[]): boolean => a.every((value, i) => value === b[i]);

/** From `step`, halve until the projected step is a descent that lowers the value enough, at most `left` more
 *  trials; null if it never does or the projection leaves no step. A halving whose projection lands on the point
 *  just rejected is skipped without a trial: it would be rejected again. */
function backtrack(search: Search, trial: Trial, step: number, left: number, rejected: readonly number[] = []): Accepted | null {
  if (left === 0 || search.evaluations >= MAX_EVALUATIONS) return null;
  const x = projectedAt(search, trial, step);
  if (rejected.length > 0 && samePoint(x, rejected)) return backtrack(search, trial, step * HALF, left, rejected);
  const tried = attempt(search, trial, step);
  if (tried === "still") return null;
  if (tried !== "uphill" && isSufficient(trial.point, tried)) return { point: tried.next, step, left: left - 1 };
  return backtrack(search, trial, step * HALF, left - 1, x);
}

/** The slope along d at `reached`, over the coordinates still free to move there. */
function slopeAt(search: Search, trial: Trial, reached: Point): number {
  const along = trial.d.map((value, i) => (pushesOut(reached.x, value, search.box, i) ? 0 : value));
  return dot(reached.gradient, along);
}

/** Whether the slope at `reached` is still steeper than CURVATURE of the start's: Wolfe's curvature condition
 *  fails, the step was too short. */
const isTooShort = (search: Search, trial: Trial, reached: Point): boolean => slopeAt(search, trial, reached) < CURVATURE * dot(trial.point.gradient, trial.d);

interface Extension {
  best: StepSample;
  latest: StepSample;
  reached: Point;
  range: StepRange;
  left: number;
}

/** From a first step accepted whole, lengthen it while it was too short and the longer step still lowers the
 *  value, each next step chosen as scipy's dcsrch extrapolates (dcstep); within the same maxls trials. */
function extend(search: Search, trial: Trial, extension: Extension): Point {
  const { best, latest, reached, range, left } = extension;
  if (left === 0 || search.evaluations >= MAX_EVALUATIONS || !isTooShort(search, trial, reached)) return reached;
  const step = extrapolatedStep(best, latest, range);
  const tried = attempt(search, trial, step);
  if (typeof tried === "string" || !isSufficient(trial.point, tried) || tried.next.value >= reached.value) return reached;
  const next = { step, value: tried.next.value, slope: slopeAt(search, trial, tried.next) };
  return extend(search, trial, { best: latest, latest: next, reached: tried.next, range: extrapolationRange(latest.step, step), left: left - 1 });
}

/** The lengthening after a whole first step, from dcsrch's start: the best step 0, its range 0 to 5 times the step. */
function extendFromStart(search: Search, trial: Trial, reached: Point): Point {
  const best = { step: 0, value: trial.point.value, slope: dot(trial.point.gradient, trial.d) };
  const latest = { step: FIRST_STEP, value: reached.value, slope: slopeAt(search, trial, reached) };
  const range = { lower: 0, upper: extrapolationRange(0, FIRST_STEP).upper };
  return extend(search, trial, { best, latest, reached, range, left: LINE_SEARCH_STEPS - 1 });
}

// scipy's first trial step when every coordinate is bounded on both sides.
const FIRST_STEP = 1;

/** After a whole step rejected: halve along the segment to the point it projected to, which stays in the box so
 *  no halving repeats a point, or along d's projection when that step turned uphill. */
function shortened(search: Search, trial: Trial, whole: Exclude<Attempt, "still">): Point | null {
  const segment = whole === "uphill" ? trial : { point: trial.point, d: whole.moved };
  return backtrack(search, segment, HALF, LINE_SEARCH_STEPS - 1)?.point ?? null;
}

function lineSearch(search: Search, point: Point, d: number[]): Point | null {
  if (search.evaluations >= MAX_EVALUATIONS) return null;
  const trial = { point, d };
  const whole = attempt(search, trial, FIRST_STEP);
  if (whole === "still") return null;
  if (whole === "uphill" || !isSufficient(point, whole)) return shortened(search, trial, whole);
  return search.iterations > 0 ? extendFromStart(search, trial, whole.next) : whole.next;
}

const identity = (size: number): number[][] => Array.from({ length: size }, (_, i) => Array.from({ length: size }, (_cell, j) => (i === j ? 1 : 0)));

/** The inverse Hessian, and whether an update has been made to it since it was last the identity. */
export interface InverseHessian {
  inverse: number[][];
  learned: boolean;
}

/** The BFGS update of the inverse Hessian from step s and gradient change y, the first one made from (s·y / y·y)·I
 *  as L-BFGS-B scales its first matrix; skipped, matrix and all, unless s·y > ε·|g·s|, L-BFGS-B's own skip. */
export function bfgsUpdated(state: InverseHessian, s: readonly number[], y: readonly number[], gradientBefore: readonly number[]): InverseHessian {
  const sy = dot(s, y);
  if (!(sy > Number.EPSILON * Math.abs(dot(gradientBefore, s)))) return { inverse: state.inverse, learned: state.learned };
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
  return { point: next, ...bfgsUpdated(state, s, y, point.gradient) };
}

const isResult = (value: State | ProjectedBfgsResult): value is ProjectedBfgsResult => "settled" in value;

/** A local minimum of f from `start` (clamped into the box). A value that is no finite number should come with a
 *  zero gradient, as scikit-learn's failed likelihood does, and then the search stops there. */
export function projectedBfgs(f: (x: number[]) => ValueAndGradient, start: number[], box: Box): ProjectedBfgsResult {
  const search: Search = { f, box, evaluations: 0, iterations: 0 };
  const first = evaluate(search, clamped(start, box));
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
