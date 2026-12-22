/**
 * Powell's hybrid method for F(x) = 0 with as many equations as unknowns, as MINPACK's hybrd runs it (scipy's
 * `root(method="hybr")`): a dogleg between the Gauss–Newton step and the steepest descent of ‖F‖² inside a trust
 * region scaled by the Jacobian's column norms. The Jacobian is taken by forward differences, kept up to date
 * between steps by Broyden's rank-one update, and taken afresh after two poor steps in a row. Pure.
 */

import { unmetered, type WorkMeter } from "../workMeter";
import { qrReduction } from "./factorization-math";
import { dot, euclidean, transpose } from "./linear-algebra-math";
import type { ResidualsAt } from "./levenberg-marquardt";

/** Where the search stopped: x, F(x) there, and whether it stopped on hybrd's convergence test. */
export interface HybridStop {
  x: number[];
  residuals: number[];
  converged: boolean;
}

// hybrd's defaults for the budget per unknown and the first region's factor, and scipy's xtol.
const EVALUATIONS_PER_UNKNOWN = 200;
const FIRST_RADIUS_FACTOR = 100;
const STEP_TOLERANCE = 1.49012e-8;
// hybrd's thresholds on the ratio of actual to predicted reduction: taken, poor, good, and close to the model.
const TAKEN_RATIO = 1e-4;
const POOR_RATIO = 0.1;
const GOOD_RATIO = 0.5;
const MODEL_MATCH = 0.1;
// hybrd's progress tests: this many Jacobians, or steps, without a real reduction end the search.
const SLOW_JACOBIANS = 5;
const SLOW_STEPS = 10;
const SLOW_STEP_REDUCTION = 1e-3;
const POOR_STEPS_FOR_JACOBIAN = 2;
// fdjac1's forward-difference share: √ε of |x|, or √ε itself at 0.
const DIFFERENCE_SHARE = Math.sqrt(Number.EPSILON);

export const hybridBudget = (unknowns: number): number => EVALUATIONS_PER_UNKNOWN * (unknowns + 1);

interface Search {
  at: ResidualsAt;
  meter: WorkMeter;
  budget: number;
  evaluations: number;
}

/** F at x, counted against the budget; null once it is spent, or where F fails or is not finite. */
function residualsOf(search: Search, x: readonly number[]): number[] | null {
  if (search.evaluations >= search.budget) return null;
  search.evaluations += 1;
  search.meter(1);
  const residuals = search.at(x);
  return residuals && residuals.every(Number.isFinite) ? residuals : null;
}

/** The Jacobian by forward differences, one row per equation; null where F fails at a difference point. */
function differenceJacobian(search: Search, x: readonly number[], residuals: readonly number[]): number[][] | null {
  const columns = x.map((value, j) => {
    const step = value + (DIFFERENCE_SHARE * Math.abs(value) || DIFFERENCE_SHARE) - value;
    const ahead = residualsOf(
      search,
      x.map((entry, index) => (index === j ? value + step : entry)),
    );
    return ahead && ahead.map((entry, row) => (entry - (residuals[row] ?? 0)) / step);
  });
  return columns.every((column) => column !== null) ? transpose(columns.filter((column) => column !== null)) : null;
}

const timesVector = (matrix: readonly number[][], vector: readonly number[]): number[] => matrix.map((row) => dot(row, vector));
const scaledBy = (vector: readonly number[], factor: number): number[] => vector.map((value) => value * factor);

/** R's diagonal entry in column j, or where it is 0, ε times the largest entry above it in that column (hybrd's
 *  dogleg): a singular J still gives a Gauss–Newton direction, long along its null space, for the dogleg to cut. */
function pivotOf(r: number[][], j: number): number {
  const diagonal = r[j]?.[j] ?? 0;
  if (diagonal !== 0) return diagonal;
  const largest = Math.max(...r.slice(0, j + 1).map((row) => Math.abs(row[j] ?? 0)));
  return Number.EPSILON * largest || Number.EPSILON;
}

/** The Gauss–Newton step q with J·q = −F, by J's QR factors and back substitution. */
function gaussNewton(jacobian: number[][], residuals: readonly number[]): number[] {
  const { r, qty } = qrReduction(
    jacobian,
    residuals.map((value) => -value),
  );
  const step = qty.map(() => 0);
  qty.forEach((_, offset) => {
    const j = qty.length - 1 - offset;
    const above = dot((r[j] ?? []).slice(j + 1), step.slice(j + 1));
    step[j] = ((qty[j] ?? 0) - above) / pivotOf(r, j);
  });
  return step;
}

/** The point along `from` → `to` at length `radius`, `from` inside the region and `to` outside. */
function onBoundary(from: number[], to: number[], radius: number): number[] {
  const toward = to.map((value, index) => value - (from[index] ?? 0));
  const [a, b, c] = [dot(toward, toward), 2 * dot(from, toward), dot(from, from) - radius * radius];
  const share = (-b + Math.sqrt(Math.max(b * b - 4 * a * c, 0))) / (2 * a);
  return from.map((value, index) => value + share * (toward[index] ?? 0));
}

/** The dogleg step in scaled coordinates: Gauss–Newton inside the region, else steepest descent to the region or
 *  its Cauchy point, then on toward Gauss–Newton up to the region's edge. */
function doglegStep(jacobian: number[][], residuals: readonly number[], radius: number): number[] {
  const newton = gaussNewton(jacobian, residuals);
  if (euclidean(newton) <= radius) return newton;
  const descent = timesVector(transpose(jacobian), residuals).map((value) => -value);
  const [descentLength, curvature] = [euclidean(descent), euclidean(timesVector(jacobian, descent))];
  if (curvature === 0) return scaledBy(newton, radius / euclidean(newton));
  const cauchy = scaledBy(descent, (descentLength / curvature) ** 2);
  if (euclidean(cauchy) >= radius) return scaledBy(descent, radius / descentLength);
  return onBoundary(cauchy, newton, radius);
}

/** Where the search stands: x and F(x), the Jacobian, the scale D, the region's radius, and hybrd's counters. */
interface Walk {
  x: number[];
  residuals: number[];
  jacobian: number[][];
  scale: number[];
  radius: number;
  successes: number;
  failures: number;
  slowSteps: number;
  slowJacobians: number;
  freshJacobian: boolean;
  first: boolean;
}

/** One proposed step: the step p in x, its scaled length ‖D·p‖, the point it reaches (or null), and the ratio. */
interface Trial {
  step: number[];
  length: number;
  reached: number[] | null;
  ratio: number;
  actual: number;
}

/** A share of ‖F‖² that `norm` falls short of `from`; −1 (hybrd's) where it does not fall. */
const reduction = (from: number, norm: number): number => (norm < from ? 1 - (norm / from) ** 2 : -1);

/** The dogleg step from the walk's point and how F answered it. */
function trialFrom(search: Search, walk: Walk): Trial {
  const scaledJacobian = walk.jacobian.map((row) => row.map((value, j) => value / (walk.scale[j] ?? 1)));
  const scaledStep = doglegStep(scaledJacobian, walk.residuals, walk.radius);
  const step = scaledStep.map((value, j) => value / (walk.scale[j] ?? 1));
  const reached = residualsOf(
    search,
    walk.x.map((value, j) => value + (step[j] ?? 0)),
  );
  const norm = euclidean(walk.residuals);
  const predicted = Math.max(reduction(norm, euclidean(walk.residuals.map((value, row) => value + dot(walk.jacobian[row] ?? [], step)))), 0);
  const actual = reached ? reduction(norm, euclidean(reached)) : -1;
  return { step, length: euclidean(scaledStep), reached, ratio: predicted > 0 ? actual / predicted : 0, actual };
}

/** hybrd's radius after a trial: halved after a poor step, widened after good ones, and set by a step the model predicted well. */
function nextRadius(walk: Walk, trial: Trial, successes: number): number {
  if (trial.ratio < POOR_RATIO) return walk.radius / 2;
  if (Math.abs(trial.ratio - 1) <= MODEL_MATCH) return trial.length / GOOD_RATIO;
  return trial.ratio >= GOOD_RATIO || successes > 1 ? Math.max(walk.radius, trial.length / GOOD_RATIO) : walk.radius;
}

/** Broyden's update in hybrd's scaled form: J + (F(x + p) − F(x) − J·p)·(D²·p)ᵀ / ‖D·p‖². */
function broydenUpdate(walk: Walk, trial: Trial, reached: readonly number[]): number[][] {
  const miss = reached.map((value, row) => value - (walk.residuals[row] ?? 0) - dot(walk.jacobian[row] ?? [], trial.step));
  // Divided by the length before multiplying, so a tiny step's squared length cannot underflow to 0.
  const weights = trial.step.map((value, j) => (((walk.scale[j] ?? 1) * value) / trial.length) * ((walk.scale[j] ?? 1) / trial.length));
  return walk.jacobian.map((row, i) => row.map((value, j) => value + (miss[i] ?? 0) * (weights[j] ?? 0)));
}

/** The walk after a trial: the point moved when the step is taken, the radius and counters as hybrd keeps them. */
function steppedWalk(walk: Walk, trial: Trial): Walk {
  const poor = trial.ratio < POOR_RATIO;
  const successes = poor ? 0 : walk.successes + 1;
  const radius = nextRadius({ ...walk, radius: walk.first ? Math.min(walk.radius, trial.length) : walk.radius }, trial, successes);
  const taken = trial.reached !== null && trial.ratio >= TAKEN_RATIO;
  const jacobian = trial.reached ? broydenUpdate(walk, trial, trial.reached) : walk.jacobian;
  return {
    ...walk,
    x: taken ? walk.x.map((value, j) => value + (trial.step[j] ?? 0)) : walk.x,
    residuals: taken && trial.reached ? trial.reached : walk.residuals,
    jacobian,
    radius,
    successes,
    failures: poor ? walk.failures + 1 : 0,
    slowSteps: trial.actual >= SLOW_STEP_REDUCTION ? 0 : walk.slowSteps + 1,
    slowJacobians: trial.actual >= POOR_RATIO ? 0 : walk.slowJacobians + (walk.freshJacobian ? 1 : 0),
    freshJacobian: false,
    first: walk.first && !taken,
  };
}

const scaledNorm = (x: readonly number[], scale: readonly number[]): number => euclidean(x.map((value, j) => value * (scale[j] ?? 1)));

/** The walk with a fresh difference Jacobian and D widened by its column norms; until a step is taken, the region
 *  is hybrd's first, FIRST_RADIUS_FACTOR·‖D·x‖ (or the factor at 0). Null where F fails. */
function refreshed(search: Search, walk: Walk): Walk | null {
  const jacobian = differenceJacobian(search, walk.x, walk.residuals);
  if (jacobian === null) return null;
  const norms = transpose(jacobian).map((column) => euclidean(column));
  const scale = norms.map((norm, j) => Math.max(walk.scale[j] ?? 0, norm) || 1);
  const radius = walk.first ? FIRST_RADIUS_FACTOR * scaledNorm(walk.x, scale) || FIRST_RADIUS_FACTOR : walk.radius;
  return { ...walk, jacobian, scale, radius, freshJacobian: true };
}

/** Whether hybrd stops: converged (the region within xtol of ‖D·x‖, or F = 0), out of budget, or out of progress. */
function stopping(search: Search, walk: Walk): "converged" | "exhausted" | "stalled" | undefined {
  if (walk.radius <= STEP_TOLERANCE * scaledNorm(walk.x, walk.scale) || euclidean(walk.residuals) === 0) return "converged";
  if (search.evaluations >= search.budget) return "exhausted";
  return walk.slowJacobians >= SLOW_JACOBIANS || walk.slowSteps >= SLOW_STEPS ? "stalled" : undefined;
}

/** The first walk from x: the Jacobian there and hybrd's first region. */
function firstWalk(search: Search, x: number[], residuals: number[]): Walk | null {
  const counters = { successes: 0, failures: 0, slowSteps: 0, slowJacobians: 0 };
  return refreshed(search, { x, residuals, jacobian: [], scale: x.map(() => 0), radius: 0, ...counters, freshJacobian: true, first: true });
}

/** Walks from `start` until hybrd's tests stop it; null where F fails at the start or at a difference point, or
 *  the budget runs out first (a stop out of progress is returned, for the caller's residual test). */
export function powellHybrid(at: ResidualsAt, start: readonly number[], meter: WorkMeter = unmetered): HybridStop | null {
  const search: Search = { at, meter, budget: hybridBudget(start.length), evaluations: 0 };
  const residuals = residualsOf(search, start);
  const state: { walk: Walk | null } = { walk: residuals && firstWalk(search, [...start], residuals) };
  while (state.walk) {
    const stop = stopping(search, state.walk);
    if (stop === "exhausted") return null;
    if (stop) return { x: state.walk.x, residuals: state.walk.residuals, converged: stop === "converged" };
    // As in hybrd, the stop tests come before the fresh Jacobian two poor steps call for.
    const walk = state.walk.failures === POOR_STEPS_FOR_JACOBIAN && !state.walk.freshJacobian ? refreshed(search, state.walk) : state.walk;
    const trial = walk && trialFrom(search, walk);
    // A step of length 0 (F already 0 to the model) can move nowhere.
    if (walk && trial?.length === 0) return { x: walk.x, residuals: walk.residuals, converged: false };
    state.walk = walk && trial && steppedWalk(walk, trial);
  }
  return null;
}
