/**
 * An unconstrained minimiser for a smooth objective of a few parameters: BFGS with gradients by central
 * differences and a backtracking (Armijo) line search, as the maximum-likelihood fits use it. A point where
 * the objective is not finite counts as uphill, so the search backs away from it.
 */

import { identity, type Matrix } from "./matrix-math";
import { unmetered, type WorkMeter } from "../workMeter";

export type Objective = (point: readonly number[]) => number;

export interface Minimum {
  point: number[];
  value: number;
  /** The gradient's largest entry at the point is within the tolerance. */
  converged: boolean;
}

// The central-difference step relative to the parameter's size: the cube root of machine epsilon balances
// truncation against rounding.
const STEP_SHARE = Math.cbrt(Number.EPSILON);
const MAX_ITERATIONS = 1000;
const MAX_HALVINGS = 60;
// Armijo's sufficient-decrease share.
const SUFFICIENT_DECREASE = 1e-4;
// Below this gradient the minimum is reached to the precision central differences allow.
const GRADIENT_FLOOR = 1e-9;
// A final gradient up to this counts as converged; beyond it the search stalled away from a minimum.
const CONVERGED_GRADIENT = 1e-4;
// Iterations in a row that improve the value by less than this share end the search.
const STALL_SHARE = 1e-15;
const STALL_COUNT = 3;
// The update is skipped when the curvature along the step is below this share of the step and change sizes.
const CURVATURE_SHARE = 1e-12;

const norm = (vector: readonly number[]): number => Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
const largest = (vector: readonly number[]): number => Math.max(0, ...vector.map(Math.abs));
const dot = (left: readonly number[], right: readonly number[]): number => left.reduce((sum, value, i) => sum + value * (right[i] ?? 0), 0);
const times = (matrix: Matrix, vector: readonly number[]): number[] => matrix.map((row) => dot(row, vector));
const finiteOrUp = (value: number): number => (Number.isFinite(value) ? value : Number.POSITIVE_INFINITY);

/** The step for one parameter's central difference. */
export const differenceStep = (value: number): number => STEP_SHARE * Math.max(1, Math.abs(value));

/** The gradient by central differences. */
function centralGradient(objective: Objective, point: readonly number[]): number[] {
  return point.map((value, i) => {
    const step = differenceStep(value);
    const moved = (delta: number): number => objective(point.map((x, j) => (j === i ? x + delta : x)));
    return (moved(step) - moved(-step)) / (2 * step);
  });
}

/** The BFGS update of the inverse Hessian for a step and the gradient's change; unchanged when the curvature is too small. */
function bfgsUpdate(inverse: Matrix, step: readonly number[], change: readonly number[]): Matrix {
  const curvature = dot(step, change);
  if (curvature <= CURVATURE_SHARE * norm(step) * norm(change)) return inverse;
  const rho = 1 / curvature;
  const hy = times(inverse, change);
  const yhy = dot(change, hy);
  return inverse.map((row, i) =>
    row.map(
      (cell, j) => cell - rho * ((hy[i] ?? 0) * (step[j] ?? 0) + (step[i] ?? 0) * (hy[j] ?? 0)) + (rho * rho * yhy + rho) * (step[i] ?? 0) * (step[j] ?? 0),
    ),
  );
}

interface Probe {
  point: number[];
  value: number;
}

/** The first step length, halving from 1, that lowers the value enough along the direction; null when none does. */
function lineSearch(objective: Objective, from: Probe, direction: readonly number[], slope: number): Probe | null {
  for (let halving = 0, length = 1; halving < MAX_HALVINGS; halving++, length /= 2) {
    const point = from.point.map((x, i) => x + length * (direction[i] ?? 0));
    const value = finiteOrUp(objective(point));
    if (value <= from.value + SUFFICIENT_DECREASE * length * slope) return { point, value };
  }
  return null;
}

interface Search {
  at: Probe;
  gradient: number[];
  inverse: Matrix;
  /** The inverse Hessian is the identity it restarts from. */
  fresh: boolean;
  stalls: number;
}

/** One iteration: a step along the quasi-Newton direction (steepest descent when that does not go downhill). */
function iterate(objective: Objective, search: Search): Search | null {
  const proposed = times(search.inverse, search.gradient).map((value) => -value);
  const descends = dot(proposed, search.gradient) < 0;
  const direction = descends ? proposed : search.gradient.map((value) => -value);
  const next = lineSearch(objective, search.at, direction, dot(direction, search.gradient));
  if (!next) return search.fresh ? null : { ...search, inverse: identity(search.gradient.length), fresh: true };
  const gradient = centralGradient(objective, next.point);
  const step = next.point.map((x, i) => x - (search.at.point[i] ?? 0));
  const change = gradient.map((g, i) => g - (search.gradient[i] ?? 0));
  const stalled = search.at.value - next.value <= STALL_SHARE * Math.max(1, Math.abs(next.value));
  return { at: next, gradient, inverse: bfgsUpdate(search.inverse, step, change), fresh: false, stalls: stalled ? search.stalls + 1 : 0 };
}

/** The minimum BFGS reaches from `start`. */
export function minimizeBfgs(objective: Objective, start: readonly number[], meter: WorkMeter = unmetered): Minimum {
  const first: Probe = { point: [...start], value: finiteOrUp(objective(start)) };
  const state: { search: Search } = {
    search: { at: first, gradient: centralGradient(objective, first.point), inverse: identity(start.length), fresh: true, stalls: 0 },
  };
  for (let iteration = 0; iteration < MAX_ITERATIONS; iteration++) {
    meter(start.length + 1);
    if (largest(state.search.gradient) <= GRADIENT_FLOOR || state.search.stalls >= STALL_COUNT) break;
    const next = iterate(objective, state.search);
    if (!next) break;
    state.search = next;
  }
  const { at, gradient } = state.search;
  return { point: at.point, value: at.value, converged: Number.isFinite(at.value) && largest(gradient) <= CONVERGED_GRADIENT };
}
