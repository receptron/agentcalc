/**
 * A local minimum of a function of several numbers by a quasi-Newton search: BFGS's inverse-Hessian update,
 * the gradient by central differences, and a backtracking line search. Given a box, every point is projected
 * into it and the coordinates held at a bound drop out of the step, which is what L-BFGS-B does; the problems
 * a sheet poses are small, so the whole inverse Hessian is kept rather than a limited memory. Pure.
 */

import type { Box } from "./nelder-mead-math";

export type VectorObjective = (x: number[]) => number;

export interface QuasiNewtonLimits {
  evaluations: number;
  bounds?: Box;
}

export interface QuasiNewtonResult {
  x: number[];
  value: number;
  evaluations: number;
  converged: boolean;
}

// The relative gradient the search aims for (each slope times max(1, |x|), over max(1, |f|): Dennis and Schnabel's
// scale-free test, which an objective falling without bound never meets); and scipy's gtol, accepted once a line
// search can no longer lower f (the difference gradient's rounding stops it short of the aim).
const GRADIENT_TOLERANCE = 1e-9;
const SCIPY_GRADIENT_TOLERANCE = 1e-5;
// The difference step's share of max(1, |x|): ∛ε balances truncation against rounding in a central difference.
const DIFFERENCE_STEP = Math.cbrt(Number.EPSILON);
// Armijo's sufficient-decrease share, and how many times a step may be halved.
const ARMIJO = 1e-4;
const HALVINGS = 60;
const HALF = 0.5;
// An update is skipped unless s·y exceeds this share of |s|·|y|, which keeps the inverse Hessian positive definite.
const CURVATURE_FLOOR = 1e-10;

interface Search {
  f: VectorObjective;
  bounds?: Box;
  evaluations: number;
  budget: number;
}

interface Point {
  x: number[];
  value: number;
  gradient: number[];
}

const dot = (a: number[], b: number[]): number => a.reduce((total, value, index) => total + value * (b[index] ?? 0), 0);
const norm = (a: number[]): number => Math.sqrt(dot(a, a));
const scale = (value: number): number => Math.max(1, Math.abs(value));
const identity = (size: number): number[][] =>
  Array.from({ length: size }, (_, row) => Array.from({ length: size }, (_cell, column) => (row === column ? 1 : 0)));
const times = (matrix: number[][], vector: number[]): number[] => matrix.map((row) => dot(row, vector));

const projected = (x: number[], bounds: Box | undefined): number[] =>
  bounds ? x.map((value, index) => Math.min(Math.max(value, bounds.lower[index] ?? value), bounds.upper[index] ?? value)) : x;

/** f at x, +∞ for no finite number or once the budget is spent. */
function evaluate(search: Search, x: number[]): number {
  if (search.evaluations >= search.budget) return Number.POSITIVE_INFINITY;
  search.evaluations += 1;
  const value = search.f(x);
  return Number.isFinite(value) ? value : Number.POSITIVE_INFINITY;
}

/** f with coordinate `index` of x moved by `offset`. */
const movedAlong =
  (search: Search, x: number[], index: number) =>
  (offset: number): number =>
    evaluate(
      search,
      x.map((entry, position) => (position === index ? (x[index] ?? 0) + offset : entry)),
    );

/** One coordinate's derivative, to second order either way: central where both sides have room for the step; else
 *  the three-point one-sided formula toward the room a bound leaves (a plain one-sided difference errs by f''·h/2,
 *  which a ∛ε step makes far too coarse); the step shrinks to fit a narrow box, and a fixed coordinate has none. */
function partial(search: Search, x: number[], value: number, index: number): number {
  const at = x[index] ?? 0;
  const [below, above] = [at - (search.bounds?.lower[index] ?? -Infinity), (search.bounds?.upper[index] ?? Infinity) - at];
  const standard = DIFFERENCE_STEP * scale(at);
  const [central, oneSided] = [Math.min(standard, below, above), Math.min(standard, Math.max(below, above) / 2)];
  const moved = movedAlong(search, x, index);
  if (central > 0 && central >= oneSided) return (moved(central) - moved(-central)) / (2 * central);
  if (!(oneSided > 0)) return 0;
  const h = above >= below ? oneSided : -oneSided;
  return (4 * moved(h) - moved(2 * h) - 3 * value) / (2 * h);
}

function pointAt(search: Search, x: number[], value: number): Point {
  return { x, value, gradient: x.map((_, index) => partial(search, x, value, index)) };
}

/** Whether a coordinate sits at a bound with the gradient pushing it out of the box. */
function held(point: Point, bounds: Box | undefined, index: number): boolean {
  const [at, slope] = [point.x[index] ?? 0, point.gradient[index] ?? 0];
  return (at <= (bounds?.lower[index] ?? -Infinity) && slope > 0) || (at >= (bounds?.upper[index] ?? Infinity) && slope < 0);
}

/** The gradient with the held coordinates zeroed: what the search must drive to zero. */
const projectedGradient = (point: Point, bounds: Box | undefined): number[] => point.gradient.map((slope, index) => (held(point, bounds, index) ? 0 : slope));

const gradientSize = (point: Point, bounds: Box | undefined): number =>
  Math.max(0, ...projectedGradient(point, bounds).map((slope, index) => (Math.abs(slope) * scale(point.x[index] ?? 0)) / scale(point.value)));

const heldSet = (point: Point, bounds: Box | undefined): boolean[] => point.x.map((_, index) => held(point, bounds, index));

const difference = (a: number[], b: number[]): number[] => a.map((value, index) => value - (b[index] ?? 0));

/** The next point along the projected path x + t·d, halving t until f falls enough; null when it never does. f must fall
 *  strictly: near the minimum Armijo's allowance rounds away, and accepting an equal f lets the search drift on forever. */
function lineSearch(search: Search, point: Point, direction: number[], first: number): { x: number[]; value: number } | null {
  for (let halvings = 0; halvings < HALVINGS; halvings += 1) {
    const step = first * HALF ** halvings;
    const x = projected(
      point.x.map((value, index) => value + step * (direction[index] ?? 0)),
      search.bounds,
    );
    if (x.every((value, index) => value === point.x[index])) return null;
    const value = evaluate(search, x);
    if (value < point.value && value <= point.value + ARMIJO * dot(point.gradient, difference(x, point.x))) return { x, value };
  }
  return null;
}

/** The inverse Hessian after BFGS's update for the step s and the gradient's change y; null when s·y is too small to keep it positive definite. */
function updated(inverse: number[][], s: number[], y: number[]): number[][] | null {
  const sy = dot(s, y);
  if (!(sy > CURVATURE_FLOOR * norm(s) * norm(y))) return null;
  const rho = 1 / sy;
  const hy = times(inverse, y);
  const outer = rho * rho * dot(y, hy) + rho;
  return inverse.map((row, i) =>
    row.map((entry, j) => entry - rho * ((s[i] ?? 0) * (hy[j] ?? 0) + (hy[i] ?? 0) * (s[j] ?? 0)) + outer * (s[i] ?? 0) * (s[j] ?? 0)),
  );
}

interface State {
  point: Point;
  inverse: number[][];
  /** Whether the inverse Hessian has been updated since it was last the identity. */
  learned: boolean;
  /** The coordinates held at a bound: the inverse Hessian learns only the others, and starts over when they change. */
  held: boolean[];
}

/** The quasi-Newton direction −H·g over the coordinates not held at a bound. */
function stepDirection(state: State, bounds: Box | undefined): number[] {
  const steepest = times(state.inverse, projectedGradient(state.point, bounds));
  return steepest.map((value, index) => (held(state.point, bounds, index) ? 0 : -value));
}

/** The first update starts from the identity scaled by s·y / y·y, so the first steps are of the right size. */
const startingInverse = (state: State, s: number[], y: number[]): number[][] =>
  state.learned ? state.inverse : identity(s.length).map((row) => row.map((entry) => (entry * dot(s, y)) / dot(y, y)));

/** A state at `point` that has learned nothing yet. */
const fresh = (point: Point, bounds: Box | undefined): State => ({ point, inverse: identity(point.x.length), learned: false, held: heldSet(point, bounds) });

/** The first step along −g before anything is learned: at most 1, and no longer than 1 in any free coordinate. */
const steepestStep = (point: Point, bounds: Box | undefined): number => Math.min(1, 1 / Math.max(0, ...projectedGradient(point, bounds).map(Math.abs)));

/** One step of the search; null when the line search finds no lower point. */
function iterate(search: Search, state: State): State | null {
  const first = state.learned ? 1 : steepestStep(state.point, search.bounds);
  const next = lineSearch(search, state.point, stepDirection(state, search.bounds), first);
  if (!next) return null;
  const point = pointAt(search, next.x, next.value);
  const moved = fresh(point, search.bounds);
  if (moved.held.some((value, index) => value !== state.held[index])) return moved;
  const free = (vector: number[]): number[] => vector.map((value, index) => (state.held[index] ? 0 : value));
  const [s, y] = [free(difference(point.x, state.point.x)), free(difference(point.gradient, state.point.gradient))];
  const inverse = updated(startingInverse(state, s, y), s, y);
  return inverse ? { ...state, point, inverse, learned: true } : { ...state, point };
}

/** Whether a search that can no longer lower f stopped at a minimum: the gradient within scipy's gtol, measured as scipy
 *  does (its largest slope) or relative to x and f; where f is flat to its rounding far from 0, only the first is met. */
const stalledAtMinimum = (point: Point, bounds: Box | undefined): boolean =>
  Math.min(gradientSize(point, bounds), Math.max(0, ...projectedGradient(point, bounds).map(Math.abs))) <= SCIPY_GRADIENT_TOLERANCE;

/** Whether the search may stop here: converged, out of budget, or stuck (null). */
function settled(search: Search, state: State): boolean | null {
  if (search.evaluations >= search.budget) return false;
  const size = gradientSize(state.point, search.bounds);
  return size <= GRADIENT_TOLERANCE ? true : null;
}

/** A local minimum of f from `start` (projected into the bounds), within the evaluation budget. A value that is no finite number counts as +∞. */
export function quasiNewton(f: VectorObjective, start: number[], limits: QuasiNewtonLimits): QuasiNewtonResult {
  const search: Search = { f, bounds: limits.bounds, evaluations: 0, budget: limits.evaluations };
  const origin = projected(start, limits.bounds);
  const state: { current: State } = { current: fresh(pointAt(search, origin, evaluate(search, origin)), limits.bounds) };
  const finish = (converged: boolean): QuasiNewtonResult => ({ ...state.current.point, evaluations: search.evaluations, converged });
  for (;;) {
    const done = settled(search, state.current);
    if (done !== null) return finish(done);
    const next = iterate(search, state.current);
    if (next) state.current = next;
    else if (state.current.learned) state.current = fresh(state.current.point, limits.bounds);
    else return finish(stalledAtMinimum(state.current.point, search.bounds));
  }
}
