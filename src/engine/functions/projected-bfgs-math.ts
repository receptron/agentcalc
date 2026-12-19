/**
 * A local minimum, within a box, of a function whose gradient is known: BFGS on the inverse Hessian, the coordinates
 * held at a bound dropped from each step, and L-BFGS-B's line search (dcsrch) towards the step projected into the box.
 * It stops where scipy's L-BFGS-B (as scipy.optimize.minimize calls it by default) stops: the projected gradient
 * within gtol, or a step that lowers the value by no more than ftol relative to it. A gradient so large that its
 * slope along the shifted step is no double (within a factor of 2 or so of the largest) overflows L-BFGS-B's own
 * arithmetic as well; the search then ends where it is, unsettled, rather than claim a minimum.
 * Contract: L-BFGS-B's own arithmetic. Inputs whose intermediates are not doubles even after the power-of-two
 * fallbacks are outside it. Pure.
 */

import { dot } from "./linear-algebra-math";
import { boxedLine, clampedIntoBox, lineStepRange, type BoxedLine } from "./box-step-math";
import { bfgsUpdated } from "./bfgs-update-math";
import { scaleExponent } from "./equilibration";
import { timesPowerOfTwo } from "./scaledNumber";
import { dcsrchNext, dcsrchStart, type DcsrchLimits, type DcsrchState } from "./dcsrch-math";
import type { Box } from "./nelder-mead-math";

export interface ValueAndGradient {
  value: number;
  gradient: number[];
}

/** Which of scipy's stopping rules ended the search: the projected gradient within gtol, a step lowering the value by
 *  no more than ftol, a line search failing even from fresh curvature, or maxiter / maxfun. */
export type StopReason = "gtol" | "ftol" | "line search" | "budget";

export interface ProjectedBfgsResult {
  x: number[];
  value: number;
  settled: boolean;
  stop: StopReason;
  /** The value at the point the last accepted step started from; null where no step was accepted. */
  previousValue: number | null;
  /** Accepted steps and evaluations of f, as scipy's maxiter and maxfun count them. */
  iterations: number;
  evaluations: number;
  /** Evaluations counted when the last step was accepted, the count maxfun is checked against; the start's where none was. */
  evaluationsAtLastStep: number;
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
  evaluationsAtLastStep: number;
  iterations: number;
  last: Point | null;
}

/** f at x, counted; a point equal to the last one evaluated reuses it uncounted, as scipy's objective cache does. */
const evaluate = (search: Search, x: number[]): Point => {
  const { last } = search;
  if (last !== null && x.every((value, i) => value === last.x[i])) return last;
  search.evaluations += 1;
  const point = { x, ...search.f(x) };
  search.last = point;
  return point;
};

/** scipy's projected gradient: a slope pushing out of the box counts only as far as the bound allows. */
const projectedGradientSize = ({ x, gradient }: Point, box: Box): number =>
  gradient.reduce((size, slope, i) => {
    const room = slope < 0 ? Math.max((x[i] ?? 0) - (box.upper[i] ?? Infinity), slope) : Math.min((x[i] ?? 0) - (box.lower[i] ?? -Infinity), slope);
    return Math.max(size, Math.abs(room));
  }, 0);

/** Whether coordinate i sits at a bound that the gradient pushes it through: held there for this step. */
const isHeld = ({ x, gradient }: Point, box: Box, i: number): boolean =>
  ((x[i] ?? 0) <= (box.lower[i] ?? -Infinity) && (gradient[i] ?? 0) > 0) || ((x[i] ?? 0) >= (box.upper[i] ?? Infinity) && (gradient[i] ?? 0) < 0);

/** −H·g over the free coordinates only, the held ones at 0 (their gradient kept out of the others' step, as
 *  L-BFGS-B minimises over the free subspace), as a line inside the box; null when that is no descent. */
function direction(inverse: number[][], point: Point, box: Box): BoxedLine | null {
  const free = point.gradient.map((slope, i) => (isHeld(point, box, i) ? 0 : slope));
  const step = inverse.map((row, i) => (isHeld(point, box, i) ? 0 : -dot(row, free)));
  return dot(step, free) < 0 ? boxedLine(point.x, point.gradient, step, box) : null;
}

// L-BFGS-B's dcsrch settings: ftol and gtol (the sufficient-decrease and curvature shares) and xtol.
const LINE_SEARCH = { ftol: 1e-3, gtol: 0.9, xtol: 0.1, stpmin: 0 };

/** The trial at `step` along d, clamped against rounding past a bound. One that rounds back to the start is still
 *  handed to dcsrch, so it can extrapolate past it as L-BFGS-B does. */
function trialAt(search: Search, line: Line, step: number): Point {
  const x =
    step === line.wholeStep
      ? line.endpoint
      : clampedIntoBox(
          line.point.x.map((value, i) => value + step * (line.d[i] ?? 0)),
          search.box,
        );
  return evaluate(search, x);
}

/** Where a line search stops, and the step it took there as L-BFGS-B keeps it for the update: stp·d, not the
 *  difference of the two points, which rounding can change. */
interface Accepted {
  point: Point;
  s: number[];
}

/** dcsrch's trials from `state`, at most `left` more; the point it stops at, or null if it does not stop. */
function searchFrom(search: Search, line: Line, state: DcsrchState, left: number): Accepted | null {
  if (left === 0) return null;
  const tried = trialAt(search, line, state.step);
  const outcome = dcsrchNext(state, { value: tried.value, slope: dot(tried.gradient, line.d) }, line.limits);
  if (!outcome.done) return searchFrom(search, line, outcome.state, left - 1);
  return Number.isFinite(tried.value) ? { point: tried, s: line.d.map((value) => state.step * value) } : null;
}

/** The line dcsrch runs on: d shifted by a power of two, the step that undoes the shift (a whole step, which
 *  reaches `endpoint` exactly, as lnsrlb copies its point z at stp = 1), and dcsrch's limits in shifted steps. */
interface Line {
  point: Point;
  d: number[];
  wholeStep: number;
  endpoint: number[];
  limits: DcsrchLimits;
}

/** L-BFGS-B's line search: dcsrch from lnsrlb's first step, within maxls trials. dcsrch is unchanged by taking
 *  d·2⁻ᵉ with every step ·2ᵉ, exactly, so it runs along d shifted to [1, 2) at its largest entry, where g·d cannot
 *  overflow for a gradient that is a double. */
function lineSearch(search: Search, point: Point, boxed: BoxedLine): Accepted | null {
  const d = boxed.direction;
  const range = lineStepRange(point.x, d, search.box, search.iterations === 0);
  const exponent = scaleExponent(d);
  const unit = d.map((value) => timesPowerOfTwo(value, -exponent));
  const limits = { ...LINE_SEARCH, stpmax: timesPowerOfTwo(range.largest, exponent) };
  const line = { point, d: unit, wholeStep: timesPowerOfTwo(1, exponent), endpoint: boxed.endpoint, limits };
  const state = dcsrchStart({ value: point.value, slope: dot(point.gradient, unit) }, timesPowerOfTwo(range.first, exponent), line.limits);
  return searchFrom(search, line, state, LINE_SEARCH_STEPS);
}

const identity = (size: number): number[][] => Array.from({ length: size }, (_, i) => Array.from({ length: size }, (_cell, j) => (i === j ? 1 : 0)));

/** Whether a step from `before` to `after` lowered the value by no more than ftol relative to it. */
const barelyLowered = (before: Point, after: Point): boolean =>
  before.value - after.value <= DECREASE_TOLERANCE * Math.max(Math.abs(before.value), Math.abs(after.value), 1);

interface State {
  point: Point;
  inverse: number[][];
  learned: boolean;
  previousValue: number | null;
}

/** scipy's maxiter and maxfun, checked as it checks them: after each accepted step and before any convergence test,
 *  so a line search runs to its end even past maxfun. */
const budgetSpent = (search: Search): boolean => search.iterations >= MAX_ITERATIONS || search.evaluations > MAX_EVALUATIONS;

/** One iteration: the next state, a finished result, or a fresh start of the inverse Hessian when its step fails. */
function iterate(search: Search, state: State): State | ProjectedBfgsResult {
  const { point } = state;
  const d = direction(state.inverse, point, search.box);
  const accepted = d === null ? null : lineSearch(search, point, d);
  if (accepted === null) {
    if (state.learned) return { ...state, inverse: identity(point.x.length), learned: false };
    return stopped(search, point, "line search", state.previousValue);
  }
  const next = accepted.point;
  search.iterations += 1;
  search.evaluationsAtLastStep = search.evaluations;
  if (budgetSpent(search)) return stopped(search, next, "budget", point.value);
  if (barelyLowered(point, next)) return stopped(search, next, "ftol", point.value);
  const y = next.gradient.map((value, i) => value - (point.gradient[i] ?? 0));
  return { point: next, previousValue: point.value, ...bfgsUpdated(state, accepted.s, y, point.gradient) };
}

/** The search's result where it stops at `point`, with its counts. */
const stopped = (search: Search, point: Point, stop: StopReason, previousValue: number | null): ProjectedBfgsResult => ({
  x: point.x,
  value: point.value,
  settled: stop === "gtol" || stop === "ftol",
  stop,
  previousValue,
  iterations: search.iterations,
  evaluations: search.evaluations,
  evaluationsAtLastStep: search.evaluationsAtLastStep,
});

const isResult = (value: State | ProjectedBfgsResult): value is ProjectedBfgsResult => "settled" in value;

/** A local minimum of f from `start` (clamped into the box). A value that is no finite number should come with a
 *  zero gradient, as scikit-learn's failed likelihood does, and then the search stops there. */
export function projectedBfgs(f: (x: number[]) => ValueAndGradient, start: number[], box: Box): ProjectedBfgsResult {
  const search: Search = { f, box, evaluations: 0, evaluationsAtLastStep: 0, iterations: 0, last: null };
  const first = evaluate(search, clampedIntoBox(start, box));
  search.evaluationsAtLastStep = search.evaluations;
  const state: { current: State } = { current: { point: first, inverse: identity(start.length), learned: false, previousValue: null } };
  for (;;) {
    const { point, previousValue } = state.current;
    if (projectedGradientSize(point, box) <= GRADIENT_TOLERANCE) return stopped(search, point, "gtol", previousValue);
    const next = iterate(search, state.current);
    if (isResult(next)) return next;
    state.current = next;
  }
}

/** Whether the line search fails from x with fresh curvature (the step −g), as the search runs it after `iterations`
 *  accepted steps: the evidence a "line search" stop rests on, re-run from outside the search. */
export function freshStepFails(f: (x: number[]) => ValueAndGradient, x: number[], box: Box, iterations: number): boolean {
  const search: Search = { f, box, evaluations: 0, evaluationsAtLastStep: 0, iterations, last: null };
  const point = evaluate(search, x);
  const d = direction(identity(x.length), point, box);
  return d === null || lineSearch(search, point, d) === null;
}
