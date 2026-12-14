/**
 * Constrained minimisation by sequential quadratic programming in the manner of Kraft's SLSQP (scipy's
 * method="SLSQP"): each iteration steps along the subproblem's d (slsqp-subproblem-math.ts) by a backtracking search
 * on the L1 penalty f + Σ μᵢ·violationᵢ, and B follows the Lagrangian's curvature by Powell-damped BFGS. Pure.
 */

import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { LinearRows, VariableBound } from "./linear-program-math";
import { exactDot } from "./exact-residual-math";
import { identity, type Matrix } from "./matrix-math";
import { subproblemStep, type Linearised, type Step } from "./slsqp-subproblem-math";
import type { Read } from "./table-args";
import { restorationStep } from "./slsqp-restoration-math";
import { DIFFERENCE_STEP, differenceError, differencedJacobian } from "./vector-difference-math";

const MAX_ITERATIONS = 200;
// Converged once the step is this share of max(1, ‖x‖∞). The step's first-order change in f is no test: it can cancel
// to 0 along a long step that trades one coordinate against another.
const STEP_TOLERANCE = 1e-10;
// After the search can no longer lower the penalty, a step this short still counts as converged: it is within the
// gradient's difference error.
const STALLED_STEP_TOLERANCE = 1e-6;
// The line search compares penalties rounded to a few units in f's last place: a decrease below this share of |f|
// is one it cannot see.
const ROUNDING_RESOLUTION = 16 * Number.EPSILON;
// The rounding-error estimate takes each unit at its worst once; the evaluation of f can stack a few.
const DIFFERENCE_ERROR_MARGIN = 4;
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
// The halvings from here down move x by so little that what they see is f's rounding.
const NOISE_HALVINGS = 30;
const NOISE_SHARE = HALF ** NOISE_HALVINGS;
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
  fresh: boolean;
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

/** A search that found no lower penalty: its slope along d and the penalty's change over the whole step and over the
 *  shortest share tried (NaN when the budget allowed no trial, or stopped the halvings). */
interface Missed {
  slope: number;
  change: number;
  shortest: number;
  noise: number;
}

const isMissed = (outcome: unknown): outcome is Missed => typeof outcome === "object" && outcome !== null && "slope" in outcome && "change" in outcome;

/** The point along d where the penalty falls enough, with its values; else what the search measured. */
function searched(search: Search, state: State, step: Step, penalties: Values): Found | Missed {
  const { at } = state;
  const start = at.value + penalty(at.values, penalties);
  const slope = Math.min(dot(at.gradient, step.d) - (1 - step.relaxation) * penalty(at.values, penalties), 0);
  const missed = { slope, change: NaN, shortest: NaN, noise: 0 };
  const near = DIFFERENCE_STEP * Math.max(1, largest(at.x));
  for (const share of SHARES) {
    if (!affordsTrial(search)) return { ...missed, shortest: NaN };
    const x = clipped(
      at.x.map((entry, k) => entry + share * (step.d[k] ?? 0)),
      search.problem.box,
    );
    const values = valuesAt(search.problem, x);
    const value = objectiveAt(search, x);
    const penalised = value + penalty(values, penalties);
    if (share === 1) missed.change = penalised - start;
    missed.shortest = penalised - start;
    // Within the difference step and this far down the halvings, f's true change is far below its rounding: what is
    // seen is f's noise, which cancelling terms inside f can make much larger than a unit of |f|.
    if (share <= NOISE_SHARE && share * largest(step.d) <= near) missed.noise = Math.max(missed.noise, Math.abs(penalised - start));
    // Strictly lower: a flat penalty at a step's rounding is no progress, and accepting it would repeat the step.
    if (penalised < start + ARMIJO * share * slope) return { x, value, values };
  }
  return missed;
}

/** Whether no point along the step could lower the penalty by more than f's rounding: the halvings reached shares
 *  where the penalty no longer changes beyond it (else they never came near x), and the quadratic through the slope
 *  and the whole step's change, t·slope + k·t², falls at most slope²/(4k). No curvature (k ≤ 0) means the slope is not
 *  to be trusted, and is no such proof. */
function unmeasurable(missed: Missed, resolution: number): boolean {
  const curvature = missed.change - missed.slope;
  if (!(Math.abs(missed.shortest) <= resolution && Number.isFinite(curvature) && curvature > 0)) return false;
  return missed.slope ** 2 / (4 * curvature) <= resolution;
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

/** One iteration: the subproblem's step, then the search along it and B's update; where the step makes no progress
 *  toward missed constraints, a restoration step instead. */
function advance(search: Search, state: State): Outcome {
  const { at } = state;
  const step = subproblemStep({ hessian: symmetric(state.hessian), gradient: at.gradient, box: shiftedBox(search.problem.box, at.x), ...at.linearised });
  // B can learn a curvature so flat that the subproblem has no solution; the identity's always has one.
  if (isSpreadsheetErrorValue(step)) return state.fresh ? NUM_ERROR : { next: { ...state, hessian: identity(at.x.length), fresh: true } };
  const feasible = isFeasible(search.problem, at);
  if (!feasible && step.relaxation >= 1 - RELAXATION_STUCK) return restored(search, state) ?? NA_ERROR;
  if (isConverged(state, step, feasible)) return { done: true };
  const outcome = moved(search, state, step);
  return isMissed(outcome) ? stalled(search, state, step, feasible, outcome) : outcome;
}

/** The next state along the step, B updated; what the search measured when no point along it lowers the penalty. */
function moved(search: Search, state: State, step: Step): Outcome | Missed {
  const { at } = state;
  const penalties = updatedPenalties(state.penalties, step);
  const found = searched(search, state, step, penalties);
  if (isMissed(found)) return found;
  const next = iterateAt(search, found.x, found.value, found.values);
  if (isSpreadsheetErrorValue(next)) return next;
  const s = next.x.map((entry, k) => entry - (at.x[k] ?? 0));
  const y = lagrangianGradient(next, step).map((entry, k) => entry - (lagrangianGradient(at, step)[k] ?? 0));
  // A step no longer than the stopping test's is rounding: y over it is the gradient's difference noise, and Powell's
  // damping would turn that into a huge entry of B, so B learns nothing from it.
  const learns = largest(s) > STEP_TOLERANCE * Math.max(1, largest(at.x));
  return { next: { at: next, hessian: learns ? updatedHessian(state.hessian, s, y) : state.hessian, penalties, fresh: false } };
}

/** With B the identity, d is the gradient projected onto what the rows allow; no longer than the gradient's own
 *  rounding error, it is that error, and x is stationary as far as differences can tell. */
const withinDifferenceError = (at: Iterate, step: Step, resolution: number): boolean =>
  norm(step.d) <= DIFFERENCE_ERROR_MARGIN * norm(differenceError(at.x, at.gradient, resolution));

/** f's rounding near x: the noise the failed search saw, or at least a few units of |f|. */
const resolutionOf = (missed: Missed, value: number): number => Math.max(ROUNDING_RESOLUTION * Math.max(1, Math.abs(value)), missed.noise);

/** No step lowers the penalty: a short enough step at a feasible point is converged, the learned B's step included
 *  (the identity's can overshoot a steep curvature), and so is an identity step along which the measured curvature
 *  leaves no decrease f's rounding would show; else start B afresh once, and after that restore an infeasible point. */
function stalled(search: Search, state: State, step: Step, feasible: boolean, missed: Missed): Outcome {
  const short = largest(step.d) <= STALLED_STEP_TOLERANCE * Math.max(1, largest(state.at.x));
  const resolution = resolutionOf(missed, state.at.value);
  if (feasible && (short || (state.fresh && (unmeasurable(missed, resolution) || withinDifferenceError(state.at, step, resolution))))) return { done: true };
  if (!state.fresh) return { next: { ...state, hessian: identity(state.at.x.length), fresh: true } };
  return feasible ? { done: false } : (restored(search, state) ?? NA_ERROR);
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
  return isSpreadsheetErrorValue(next) ? next : { next: { ...state, at: next } };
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
      fresh: true,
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
