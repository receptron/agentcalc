/**
 * Constrained minimisation by sequential quadratic programming in the manner of Kraft's SLSQP (scipy's
 * method="SLSQP"): each iteration steps along the subproblem's d (slsqp-subproblem-math.ts) by a backtracking search
 * on the L1 penalty f + Σ μᵢ·violationᵢ, and B follows the Lagrangian's curvature by Powell-damped BFGS. Pure.
 */

import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { LinearRows, VariableBound } from "./linear-program-math";
import { exactDot } from "./exact-residual-math";
import { identity, type Matrix } from "./matrix-math";
import { symmetricEigen } from "./eigen-math";
import { subproblemStep, type Linearised, type Step } from "./slsqp-subproblem-math";
import type { Read } from "./table-args";
import { restorationStep } from "./slsqp-restoration-math";
import { differencedJacobian } from "./vector-difference-math";

const MAX_ITERATIONS = 200;
// Kraft's stopping tests, with scipy's default acc: the change in f or the step, and the first-order change along the
// step with the multipliers' share, below it.
const ACCURACY = 1e-6;
// Kraft's tests are absolute, so they hold far from a minimum of a small f, and a learned B can overstate curvature
// where it has not explored: an answer must also be stationary by f's measured curvature, its step moving no
// coordinate by more than this share of max(1, |x_k|).
const STATIONARY_SHARE = 1e-8;
// Where no point along that step lowers f (its change there is within f's rounding), the step may be up to this share:
// a tenth of the location the answer promises.
const STALLED_SHARE = 1e-5;
// A constraint is met when its violation is within this share of max(1, ‖x‖∞, the largest right-hand side).
const FEASIBILITY_TOLERANCE = 1e-9;
// The relaxed subproblem leaving δ this close to 1 makes no progress toward the constraints: they cannot be met.
const RELAXATION_STUCK = 1e-6;
const ARMIJO = 1e-4;
// μ kept this far above |λ|: at μ = |λ| the penalty's first-order change along d is only −dᵀBd, which vanishes below
// rounding near a solution, so a point just outside a constraint could never be moved onto it.
const PENALTY_MARGIN = 2;
const HALVINGS = 40;
const HALF = 0.5;
const SHARES = Array.from({ length: HALVINGS }, (_, halvings) => HALF ** halvings);
// Powell's damping: the curvature sᵀy kept at least this share of sᵀBs, by mixing in this share of B·s.
const DAMPING_SHARE = 0.2;
const DAMPING_MIX = 0.8;
// An update is also skipped unless s·y exceeds this share of |s|·|y|, as the quasi-Newton search does.
const CURVATURE_FLOOR = 1e-10;

export interface ConstraintSet {
  linearInequalities: LinearRows;
  linearEqualities: LinearRows;
}

export interface ConstrainedProblem {
  objective: (x: number[]) => number;
  start: number[];
  box: VariableBound[];
  constraints: ConstraintSet;
  evaluations: number;
}

export interface ConstrainedResult {
  x: number[];
  value: number;
  evaluations: number;
  converged: boolean;
}

interface Values {
  inequality: number[];
  equality: number[];
}

interface Iterate {
  x: number[];
  value: number;
  values: Values;
  gradient: number[];
  linearised: Linearised;
}

interface Search {
  problem: ConstrainedProblem;
  evaluations: number;
  // The budget has no room for another trial point and its Jacobian: the search ends unconverged.
  spent: boolean;
}

interface State {
  at: Iterate;
  hessian: Matrix;
  penalties: Values;
  // BFGS updates since B last started as the identity.
  updates: number;
  // Kraft's test after the step that reached at: |Δf| or ‖s‖ below ACCURACY.
  settled: boolean;
  // B is f's curvature measured at `at`, not yet moved from.
  measured: boolean;
}

const dot = (a: number[], b: number[]): number => a.reduce((total, value, index) => total + value * (b[index] ?? 0), 0);
const norm = (values: number[]): number => Math.sqrt(dot(values, values));
const largest = (values: number[]): number => values.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
// a·x − b accumulated exactly: rounded, large terms can cancel a miss, or make exactly dependent rows disagree.
const rowValues = (rows: LinearRows, x: number[]): number[] => rows.coefficients.map((row, at) => exactDot([...row, rows.rhs[at] ?? 0], [...x, -1]));

/** The constraint values at x, inequalities (≤ 0) and equalities (= 0). */
const valuesAt = (problem: ConstrainedProblem, x: number[]): Values => ({
  inequality: rowValues(problem.constraints.linearInequalities, x),
  equality: rowValues(problem.constraints.linearEqualities, x),
});

function objectiveAt(search: Search, x: number[]): number {
  search.evaluations += 1;
  return search.problem.objective(x);
}

/** f, its gradient (#NUM! when not finite) and the constraints linearised at x, which for linear rows is exact. */
function iterateAt(search: Search, x: number[], value: number, values: Values): Read<Iterate> {
  const { constraints, box } = search.problem;
  const gradient = differencedJacobian((point) => [objectiveAt(search, point)], x, [value], box);
  if (isSpreadsheetErrorValue(gradient)) return gradient;
  const linearised = {
    inequalityValues: values.inequality,
    inequalityGradients: constraints.linearInequalities.coefficients,
    equalityValues: values.equality,
    equalityGradients: constraints.linearEqualities.coefficients,
  };
  return { x, value, values, gradient: gradient[0] ?? [], linearised };
}

const penalty = (values: Values, penalties: Values): number =>
  dot(
    values.inequality.map((value) => Math.max(value, 0)),
    penalties.inequality,
  ) + dot(values.equality.map(Math.abs), penalties.equality);

const largestMiss = (values: Values): number =>
  Math.max(
    values.inequality.reduce((most, value) => Math.max(most, value), 0),
    largest(values.equality),
  );

/** How far a constraint may miss and still count as met at x. */
function meetLevel(problem: ConstrainedProblem, x: number[]): number {
  const rhs = [...problem.constraints.linearInequalities.rhs, ...problem.constraints.linearEqualities.rhs];
  return FEASIBILITY_TOLERANCE * Math.max(1, largest(x), largest(rhs));
}

/** Whether every constraint is met, each judged on its own miss (a repeated row must not double it). */
const isFeasible = (problem: ConstrainedProblem, at: Iterate): boolean => largestMiss(at.values) <= meetLevel(problem, at.x);

// Central or one-sided, each coordinate's partial of f takes two evaluations.
const gradientCost = (problem: ConstrainedProblem): number => 2 * problem.start.length;

/** Whether the budget leaves room for a trial point and the gradient there; once not, the search is spent. */
function affordsTrial(search: Search): boolean {
  const { problem } = search;
  search.spent ||= search.evaluations + 1 + gradientCost(problem) > problem.evaluations;
  return !search.spent;
}

const clipped = (x: number[], box: VariableBound[]): number[] =>
  x.map((value, at) => Math.min(Math.max(value, box[at]?.lower ?? -Infinity), box[at]?.upper ?? Infinity));

const shiftedBox = (box: VariableBound[], x: number[]): VariableBound[] =>
  box.map((side, at) => ({ lower: side.lower - (x[at] ?? 0), upper: side.upper - (x[at] ?? 0) }));

/** Powell's rule on PENALTY_MARGIN·|λ|: each μ at least that, and kept above the mean of the old μ and that so it does
 *  not fall at once. */
const updatedPenalty = (penalty: number, multiplier: number): number => {
  const floor = PENALTY_MARGIN * Math.abs(multiplier);
  return Math.max(floor, (penalty + floor) / 2);
};

const updatedPenalties = (penalties: Values, step: Step): Values => ({
  inequality: step.inequalityMultipliers.map((multiplier, at) => updatedPenalty(penalties.inequality[at] ?? 0, multiplier)),
  equality: step.equalityMultipliers.map((multiplier, at) => updatedPenalty(penalties.equality[at] ?? 0, multiplier)),
});

interface Found {
  x: number[];
  value: number;
  values: Values;
}

/** The point along d where the penalty falls enough, with its values; null when none does within the halvings or the
 *  budget. */
function searched(search: Search, state: State, step: Step, penalties: Values): Found | null {
  const { at } = state;
  const start = at.value + penalty(at.values, penalties);
  const slope = Math.min(dot(at.gradient, step.d) - (1 - step.relaxation) * penalty(at.values, penalties), 0);
  for (const share of SHARES) {
    if (!affordsTrial(search)) return null;
    const x = clipped(
      at.x.map((entry, k) => entry + share * (step.d[k] ?? 0)),
      search.problem.box,
    );
    const values = valuesAt(search.problem, x);
    const value = objectiveAt(search, x);
    // Strictly lower: a flat penalty at a step's rounding is no progress, and accepting it would repeat the step.
    if (value + penalty(values, penalties) < start + ARMIJO * share * slope) return { x, value, values };
  }
  return null;
}

/** Kraft's test before the search: the first-order change along d and each multiplier times its row's value, below
 *  ACCURACY (feasibility is judged apart, on each row's own miss). */
const kraftStationary = (at: Iterate, step: Step): boolean =>
  Math.abs(dot(at.gradient, step.d)) +
    dot(step.inequalityMultipliers.map(Math.abs), at.values.inequality.map(Math.abs)) +
    dot(step.equalityMultipliers.map(Math.abs), at.values.equality.map(Math.abs)) <
  ACCURACY;

/** Whether the step moves no coordinate past this share of max(1, |x_k|). */
const isWithin = (at: Iterate, step: Step, share: number): boolean =>
  step.d.every((entry, k) => Math.abs(entry) <= share * Math.max(1, Math.abs(at.x[k] ?? 0)));

/** f's differenced gradient at x, from f(x) and samples around it. */
function gradientAt(search: Search, x: number[]): Read<number[]> {
  const sample = (point: number[]): Read<number[]> => [objectiveAt(search, point)];
  const value = objectiveAt(search, x);
  const jacobian = differencedJacobian(sample, x, [value], search.problem.box);
  return isSpreadsheetErrorValue(jacobian) ? jacobian : (jacobian[0] ?? []);
}

/** f's Hessian at an iterate, differenced from its differenced gradient (for linear rows, the Lagrangian's); null when
 *  the budget cannot afford it (the search is then spent) or a gradient around x fails. */
function measuredCurvature(search: Search, at: Iterate): Matrix | null {
  const { problem } = search;
  const gradientCost = 1 + 2 * at.x.length;
  search.spent ||= search.evaluations + 2 * at.x.length * gradientCost > problem.evaluations;
  if (search.spent) return null;
  const hessian = differencedJacobian((x) => gradientAt(search, x), at.x, at.gradient, problem.box);
  return isSpreadsheetErrorValue(hessian) ? null : convexified(symmetric(hessian));
}

/** H with each eigenvalue replaced by its size: the subproblem needs a convex model, and a saddle or a nonconvex f's
 *  curvature still says how far x is from a point where the slope vanishes. Null when H has no decomposition. */
function convexified(hessian: Matrix): Matrix | null {
  const eigen = symmetricEigen(hessian);
  if (isSpreadsheetErrorValue(eigen)) return null;
  const sizes = eigen.values.map(Math.abs);
  const vectors = eigen.vectors;
  return hessian.map((_, i) => hessian.map((__, j) => sizes.reduce((total, size, k) => total + size * (vectors[i]?.[k] ?? 0) * (vectors[j]?.[k] ?? 0), 0)));
}

/** The step with f's measured curvature: how far x is from the minimum of its quadratic model, with the rows. */
const measuredStep = (search: Search, at: Iterate, hessian: Matrix): Step | null => {
  const step = subproblemStep({ hessian, gradient: at.gradient, box: shiftedBox(search.problem.box, at.x), ...at.linearised });
  return isSpreadsheetErrorValue(step) ? null : step;
};

/** At a feasible point: converged where the step with the measured curvature moves no coordinate past the share; else
 *  the next state with B that curvature (when it gives a step), so the search continues by Newton's steps. */
function measured(search: Search, state: State, share: number): Outcome | null {
  const hessian = measuredCurvature(search, state.at);
  const step = hessian ? measuredStep(search, state.at, hessian) : null;
  if (!hessian || !step) return null;
  if (isWithin(state.at, step, share)) return { done: true };
  return { next: { ...state, hessian, updates: state.at.x.length, settled: false, measured: true } };
}

/** ∇f + Jᵀλ: the Lagrangian's gradient at an iterate for the step's multipliers. */
const lagrangianGradient = (at: Iterate, step: Step): number[] =>
  at.gradient.map(
    (slope, k) =>
      slope +
      at.linearised.inequalityGradients.reduce((total, row, i) => total + (row[k] ?? 0) * (step.inequalityMultipliers[i] ?? 0), 0) +
      at.linearised.equalityGradients.reduce((total, row, i) => total + (row[k] ?? 0) * (step.equalityMultipliers[i] ?? 0), 0),
  );

/** B after the step s with Lagrangian gradient change y, damped so sᵀy stays positive (Powell). */
function updatedHessian(hessian: Matrix, s: number[], y: number[]): Matrix {
  const bs = hessian.map((row) => dot(row, s));
  const sbs = dot(s, bs);
  if (!(sbs > 0)) return hessian;
  const sy = dot(s, y);
  const mix = sy >= DAMPING_SHARE * sbs ? 1 : (DAMPING_MIX * sbs) / (sbs - sy);
  const damped = y.map((entry, k) => mix * entry + (1 - mix) * (bs[k] ?? 0));
  const curvature = dot(s, damped);
  if (!(curvature > CURVATURE_FLOOR * norm(s) * norm(damped))) return hessian;
  return hessian.map((row, i) => row.map((entry, j) => entry + ((damped[i] ?? 0) * (damped[j] ?? 0)) / curvature - ((bs[i] ?? 0) * (bs[j] ?? 0)) / sbs));
}

const symmetric = (matrix: Matrix): Matrix => matrix.map((row, i) => row.map((entry, j) => (entry + (matrix[j]?.[i] ?? entry)) / 2));

type Outcome = { next: State } | { done: boolean } | SpreadsheetError;

const afresh = (state: State): State => ({ ...state, hessian: identity(state.at.x.length), updates: 0, measured: false });

/** One iteration: the subproblem's step, then the search along it and B's update; where the step makes no progress
 *  toward missed constraints, a restoration step instead. Converged where Kraft's tests hold and x is stationary. */
function advance(search: Search, state: State): Outcome {
  const { at } = state;
  const step = subproblemStep({ hessian: symmetric(state.hessian), gradient: at.gradient, box: shiftedBox(search.problem.box, at.x), ...at.linearised });
  // B can learn a curvature so flat that the subproblem has no solution; the identity's always has one.
  if (isSpreadsheetErrorValue(step)) return state.updates === 0 ? NUM_ERROR : { next: afresh(state) };
  const feasible = isFeasible(search.problem, at);
  if (!feasible && step.relaxation >= 1 - RELAXATION_STUCK) return restored(search, state) ?? NA_ERROR;
  const kraft = state.settled || kraftStationary(at, step);
  if (feasible && kraft) {
    if (state.measured && isWithin(at, step, STATIONARY_SHARE)) return { done: true };
    const checked = state.measured ? null : measured(search, state, STATIONARY_SHARE);
    if (checked || search.spent) return checked ?? { done: false };
  }
  return moved(search, state, step) ?? stalled(search, state, step, feasible);
}

/** The next state along the step, B updated by damped BFGS; null when no point along it lowers the penalty. */
function moved(search: Search, state: State, step: Step): Outcome | null {
  const { at } = state;
  const penalties = updatedPenalties(state.penalties, step);
  const found = searched(search, state, step, penalties);
  if (!found) return null;
  const next = iterateAt(search, found.x, found.value, found.values);
  if (isSpreadsheetErrorValue(next)) return next;
  const s = next.x.map((entry, k) => entry - (at.x[k] ?? 0));
  const y = lagrangianGradient(next, step).map((entry, k) => entry - (lagrangianGradient(at, step)[k] ?? 0));
  const settled = Math.abs(next.value - at.value) < ACCURACY || norm(s) < ACCURACY;
  return { next: { at: next, hessian: updatedHessian(state.hessian, s, y), penalties, updates: state.updates + 1, settled, measured: false } };
}

/** No step lowers the penalty. At a feasible point, converged where the step with f's measured curvature is within
 *  STALLED_SHARE (f's rounding hides the rest), else the search goes on with that curvature; where it was already
 *  measured here, unconverged (#NUM!). An infeasible point starts B afresh once, then is restored. */
function stalled(search: Search, state: State, step: Step, feasible: boolean): Outcome {
  if (feasible) return state.measured ? { done: isWithin(state.at, step, STALLED_SHARE) } : (measured(search, state, STALLED_SHARE) ?? { done: false });
  if (state.updates > 0) return { next: afresh(state) };
  return restored(search, state) ?? NA_ERROR;
}

const squaredMiss = (values: Values): number =>
  values.inequality.reduce((total, value) => total + Math.max(value, 0) ** 2, 0) + values.equality.reduce((total, value) => total + value ** 2, 0);

/** The point along a restoration step where the squared miss falls by its sufficient share and f is finite; null when
 *  the miss falls nowhere, #NUM! when it falls only where f is not finite (the rows may be met elsewhere). However
 *  short the step, what it does to the miss decides. */
function restoredPoint(search: Search, at: Iterate, d: number[]): Read<{ x: number[]; value: number; values: Values }> | null {
  const start = squaredMiss(at.values);
  const misses = { fell: false };
  for (const share of SHARES) {
    if (!affordsTrial(search)) return null;
    const x = clipped(
      at.x.map((entry, k) => entry + share * (d[k] ?? 0)),
      search.problem.box,
    );
    const values = valuesAt(search.problem, x);
    const falls = squaredMiss(values) < (1 - ARMIJO * share) * start;
    misses.fell ||= falls;
    const value = falls ? objectiveAt(search, x) : Infinity;
    if (Number.isFinite(value)) return { x, value, values };
  }
  return misses.fell ? NUM_ERROR : null;
}

/** A Gauss–Newton step toward the constraints from an infeasible point; null when no such step lowers their miss. */
function restored(search: Search, state: State): Outcome | null {
  const { at } = state;
  const d = restorationStep(at.linearised, shiftedBox(search.problem.box, at.x));
  const found = d ? restoredPoint(search, at, d) : null;
  if (!found || isSpreadsheetErrorValue(found)) return found;
  const next = iterateAt(search, found.x, found.value, found.values);
  return isSpreadsheetErrorValue(next) ? next : { next: { ...state, at: next, settled: false, measured: false } };
}

/** The constrained minimum from the start (moved into the box): #N/A when the constraints cannot be met, #NUM! when a
 *  gradient or the subproblem fails, unconverged when the budget runs out. */
export function constrainedMinimum(problem: ConstrainedProblem): Read<ConstrainedResult> {
  const search: Search = { problem, evaluations: 0, spent: false };
  const x = clipped(problem.start, problem.box);
  if (1 + gradientCost(problem) > problem.evaluations) return { x, value: NaN, evaluations: 0, converged: false };
  const value = objectiveAt(search, x);
  const values = valuesAt(problem, x);
  const first = iterateAt(search, x, value, values);
  if (isSpreadsheetErrorValue(first)) return first;
  const state = {
    current: {
      at: first,
      hessian: identity(x.length),
      penalties: { inequality: values.inequality.map(() => 0), equality: values.equality.map(() => 0) },
      updates: 0,
      settled: false,
      measured: false,
    },
  };
  for (let iteration = 0; iteration < MAX_ITERATIONS && search.evaluations < problem.evaluations; iteration += 1) {
    const outcome = advance(search, state.current);
    if (search.spent) return result(search, state.current.at, false);
    if (isSpreadsheetErrorValue(outcome)) return outcome;
    if ("done" in outcome) return result(search, state.current.at, outcome.done);
    state.current = outcome.next;
  }
  return result(search, state.current.at, false);
}

const result = (search: Search, at: Iterate, converged: boolean): ConstrainedResult => ({
  x: at.x,
  value: at.value,
  evaluations: search.evaluations,
  converged,
});
