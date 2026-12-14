/**
 * Constrained minimisation by sequential quadratic programming in the manner of Kraft's SLSQP (scipy's
 * method="SLSQP"): each iteration steps along the subproblem's d (slsqp-subproblem-math.ts) by a backtracking search
 * on the L1 penalty f + Σ μᵢ·violationᵢ, and B follows the Lagrangian's curvature by Powell-damped BFGS. Pure.
 */

import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { LinearRows, VariableBound } from "./linear-program-math";
import { identity, type Matrix } from "./matrix-math";
import { subproblemStep, type Linearised, type Step } from "./slsqp-subproblem-math";
import type { Read } from "./table-args";
import { restorationStep } from "./slsqp-restoration-math";
import { differencedJacobian } from "./vector-difference-math";

const MAX_ITERATIONS = 200;
// Converged once the step is this share of max(1, ‖x‖∞). The step's first-order change in f is no test: it can cancel
// to 0 along a long step that trades one coordinate against another.
const STEP_TOLERANCE = 1e-10;
// After the search can no longer lower the penalty, a step this short still counts as converged: it is within the
// gradient's difference error.
const STALLED_STEP_TOLERANCE = 1e-6;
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

/** What a constraint LAMBDA answers that is not its values: anything but numbers, which ends the search with #VALUE!
 *  (its own error, by contrast, only rejects the point). */
export const NOT_NUMBERS = "not numbers";
export type ConstraintValues = (x: number[]) => Read<number[]> | typeof NOT_NUMBERS;

export interface ConstraintSet {
  linearInequalities: LinearRows;
  linearEqualities: LinearRows;
  inequalities?: ConstraintValues;
  equalities?: ConstraintValues;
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

type LambdaKind = "inequalities" | "equalities";

interface Search {
  problem: ConstrainedProblem;
  evaluations: number;
  // How many values each constraint LAMBDA answered at the start, and whether one has answered something other than
  // that many numbers.
  counts: Partial<Record<LambdaKind, number>>;
  malformed: boolean;
  // The budget has no room for another trial point and its Jacobian: the search ends unconverged.
  spent: boolean;
}

interface State {
  at: Iterate;
  hessian: Matrix;
  penalties: Values;
  fresh: boolean;
}

const dot = (a: number[], b: number[]): number => a.reduce((total, value, index) => total + value * (b[index] ?? 0), 0);
const norm = (values: number[]): number => Math.sqrt(dot(values, values));
const largest = (values: number[]): number => values.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
const rowValues = (rows: LinearRows, x: number[]): number[] => rows.coefficients.map((row, at) => dot(row, x) - (rows.rhs[at] ?? 0));

/** A constraint LAMBDA's values at x; #VALUE! once it answers anything but numbers, or another count than at the
 *  start, which ends the search. */
function lambdaAt(search: Search, kind: LambdaKind, x: number[]): Read<number[]> {
  const f = search.problem.constraints[kind];
  if (!f) return [];
  search.evaluations += 1;
  const values = f(x);
  if (isSpreadsheetErrorValue(values)) return values;
  if (values !== NOT_NUMBERS) search.counts[kind] ??= values.length;
  if (values !== NOT_NUMBERS && values.length === search.counts[kind]) return values;
  search.malformed = true;
  return VALUE_ERROR;
}

/** The constraint values at x, inequalities (≤ 0) and equalities (= 0): linear rows first, then the LAMBDAs'. */
function valuesAt(search: Search, x: number[]): Read<Values> {
  const set = search.problem.constraints;
  const inequality = lambdaAt(search, "inequalities", x);
  if (isSpreadsheetErrorValue(inequality)) return inequality;
  const equality = lambdaAt(search, "equalities", x);
  if (isSpreadsheetErrorValue(equality)) return equality;
  return { inequality: [...rowValues(set.linearInequalities, x), ...inequality], equality: [...rowValues(set.linearEqualities, x), ...equality] };
}

function objectiveAt(search: Search, x: number[]): number {
  search.evaluations += 1;
  return search.problem.objective(x);
}

/** A constraint LAMBDA's rows of the Jacobian, by differences; linear rows are exact. */
const lambdaRows = (search: Search, kind: LambdaKind, x: number[], values: number[]): Read<Matrix> =>
  values.length === 0 ? [] : differencedJacobian((point) => lambdaAt(search, kind, point), x, values, search.problem.box);

/** f, its gradient and the constraints linearised at x; a constraint LAMBDA's error at a difference step, or #NUM! for a
 *  gradient that is not finite. */
function iterateAt(search: Search, x: number[], value: number, values: Values): Read<Iterate> {
  const { constraints, box } = search.problem;
  const gradient = differencedJacobian((point) => [objectiveAt(search, point)], x, [value], box);
  if (isSpreadsheetErrorValue(gradient)) return gradient;
  const linear = [constraints.linearInequalities.coefficients.length, constraints.linearEqualities.coefficients.length];
  const inequalityRows = lambdaRows(search, "inequalities", x, values.inequality.slice(linear[0]));
  if (isSpreadsheetErrorValue(inequalityRows)) return inequalityRows;
  const equalityRows = lambdaRows(search, "equalities", x, values.equality.slice(linear[1]));
  if (isSpreadsheetErrorValue(equalityRows)) return equalityRows;
  const linearised = {
    inequalityValues: values.inequality,
    inequalityGradients: [...constraints.linearInequalities.coefficients, ...inequalityRows],
    equalityValues: values.equality,
    equalityGradients: [...constraints.linearEqualities.coefficients, ...equalityRows],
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

const pointCost = (problem: ConstrainedProblem): number => 1 + [problem.constraints.inequalities, problem.constraints.equalities].filter(Boolean).length;
// Central or one-sided, each coordinate's partials take two points.
const jacobianCost = (problem: ConstrainedProblem): number => 2 * problem.start.length * pointCost(problem);

/** Whether the budget leaves room for a trial point and the Jacobian there; once not, the search is spent. */
function affordsTrial(search: Search): boolean {
  const { problem } = search;
  search.spent ||= search.evaluations + pointCost(problem) + jacobianCost(problem) > problem.evaluations;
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

/** The point along d where the penalty falls enough, with its values; null when no halving of the step does. */
function searched(search: Search, state: State, step: Step, penalties: Values): { x: number[]; value: number; values: Values } | null {
  const { at } = state;
  const start = at.value + penalty(at.values, penalties);
  const slope = Math.min(dot(at.gradient, step.d) - (1 - step.relaxation) * penalty(at.values, penalties), 0);
  for (const share of SHARES) {
    if (!affordsTrial(search)) return null;
    const x = clipped(
      at.x.map((entry, k) => entry + share * (step.d[k] ?? 0)),
      search.problem.box,
    );
    const values = valuesAt(search, x);
    const value = objectiveAt(search, x);
    // Strictly lower: a flat penalty at a step's rounding is no progress, and accepting it would repeat the step.
    if (!isSpreadsheetErrorValue(values) && value + penalty(values, penalties) < start + ARMIJO * share * slope) return { x, value, values };
  }
  return null;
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

function isConverged(state: State, step: Step, feasible: boolean): boolean {
  if (!feasible || step.relaxation > 0) return false;
  return largest(step.d) <= STEP_TOLERANCE * Math.max(1, largest(state.at.x));
}

type Outcome = { next: State } | { done: boolean } | SpreadsheetError;

/** One iteration: the subproblem's step, then the search along it and B's update. Where the step makes no progress
 *  toward missed constraints, a restoration step first, and the step itself only when none restores. */
function advance(search: Search, state: State): Outcome {
  const { at } = state;
  const box = shiftedBox(search.problem.box, at.x);
  const step = subproblemStep({ hessian: symmetric(state.hessian), gradient: at.gradient, box, meetLevel: meetLevel(search.problem, at.x), ...at.linearised });
  if (isSpreadsheetErrorValue(step)) return NUM_ERROR;
  const feasible = isFeasible(search.problem, at);
  if (!feasible && step.relaxation >= 1 - RELAXATION_STUCK) return restored(search, state) ?? moved(search, state, step) ?? NA_ERROR;
  if (isConverged(state, step, feasible)) return { done: true };
  return moved(search, state, step) ?? stalled(search, state, step, feasible);
}

/** The next state along the step, B updated; null when no point along it lowers the penalty. */
function moved(search: Search, state: State, step: Step): Outcome | null {
  const { at } = state;
  const penalties = updatedPenalties(state.penalties, step);
  const found = searched(search, state, step, penalties);
  if (!found) return null;
  const next = iterateAt(search, found.x, found.value, found.values);
  if (isSpreadsheetErrorValue(next)) return next;
  const s = next.x.map((entry, k) => entry - (at.x[k] ?? 0));
  const y = lagrangianGradient(next, step).map((entry, k) => entry - (lagrangianGradient(at, step)[k] ?? 0));
  // A step no longer than the stopping test's is rounding: y over it is the gradient's difference noise, and Powell's
  // damping would turn that into a huge entry of B, so B learns nothing from it.
  const learns = largest(s) > STEP_TOLERANCE * Math.max(1, largest(at.x));
  return { next: { at: next, hessian: learns ? updatedHessian(state.hessian, s, y) : state.hessian, penalties, fresh: false } };
}

/** No step lowers the penalty: start B afresh once; after that, a short enough step at a feasible point is converged,
 *  and an infeasible one is restored toward the constraints. */
function stalled(search: Search, state: State, step: Step, feasible: boolean): Outcome {
  if (!state.fresh) return { next: { ...state, hessian: identity(state.at.x.length), fresh: true } };
  if (!feasible) return restored(search, state) ?? NA_ERROR;
  return { done: largest(step.d) <= STALLED_STEP_TOLERANCE * Math.max(1, largest(state.at.x)) };
}

const squaredMiss = (values: Values): number =>
  values.inequality.reduce((total, value) => total + Math.max(value, 0) ** 2, 0) + values.equality.reduce((total, value) => total + value ** 2, 0);

/** The point along a restoration step where the squared miss falls by its sufficient share and f is finite; null when
 *  none is. However short the step, what it does to the miss decides. */
function restoredPoint(search: Search, at: Iterate, d: number[]): { x: number[]; value: number; values: Values } | null {
  const start = squaredMiss(at.values);
  for (const share of SHARES) {
    if (!affordsTrial(search)) return null;
    const x = clipped(
      at.x.map((entry, k) => entry + share * (d[k] ?? 0)),
      search.problem.box,
    );
    const values = valuesAt(search, x);
    const value = !isSpreadsheetErrorValue(values) && squaredMiss(values) < (1 - ARMIJO * share) * start ? objectiveAt(search, x) : Infinity;
    if (!isSpreadsheetErrorValue(values) && Number.isFinite(value)) return { x, value, values };
  }
  return null;
}

/** A Gauss–Newton step toward the constraints from an infeasible point; null when no such step lowers their miss. */
function restored(search: Search, state: State): Outcome | null {
  const { at } = state;
  const d = restorationStep(at.linearised, shiftedBox(search.problem.box, at.x));
  const found = d ? restoredPoint(search, at, d) : null;
  if (!found) return null;
  const next = iterateAt(search, found.x, found.value, found.values);
  return isSpreadsheetErrorValue(next) ? next : { next: { ...state, at: next } };
}

/** The constrained minimum from the start (moved into the box): a constraint's error at the start, #VALUE! when a
 *  constraint LAMBDA answers anything but numbers or changes its count, #N/A when the constraints cannot be met,
 *  #NUM! when a gradient or the subproblem fails. A constraint's error at a later point rejects that point, as f's
 *  error counts as +∞. */
export function constrainedMinimum(problem: ConstrainedProblem): Read<ConstrainedResult> {
  const search: Search = { problem, evaluations: 0, counts: {}, malformed: false, spent: false };
  const x = clipped(problem.start, problem.box);
  // f first, so that its error at the start is the answer before a constraint's.
  const value = objectiveAt(search, x);
  const values = valuesAt(search, x);
  if (search.malformed) return VALUE_ERROR;
  if (isSpreadsheetErrorValue(values)) return values;
  if (search.evaluations + jacobianCost(problem) > problem.evaluations) return { x, value, evaluations: search.evaluations, converged: false };
  const first = iterateAt(search, x, value, values);
  if (search.malformed) return VALUE_ERROR;
  if (isSpreadsheetErrorValue(first)) return first;
  const state = {
    current: {
      at: first,
      hessian: identity(x.length),
      penalties: { inequality: values.inequality.map(() => 0), equality: values.equality.map(() => 0) },
      fresh: true,
    },
  };
  for (let iteration = 0; iteration < MAX_ITERATIONS && search.evaluations < problem.evaluations; iteration += 1) {
    const outcome = advance(search, state.current);
    if (search.malformed) return VALUE_ERROR;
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
