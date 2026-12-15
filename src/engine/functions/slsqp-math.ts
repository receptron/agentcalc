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
import { differencedJacobian } from "./vector-difference-math";

const MAX_ITERATIONS = 200;
// Kraft's stopping tests, with scipy's default acc: the change in f or the step, and the first-order change along the
// step with the multipliers' share, below it.
const ACCURACY = 1e-6;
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
// Kraft's search shrinks the share by no more than this at a trial, and after this many trials takes the last one and
// applies its stopping tests to it: where no point lowers the penalty, those tests decide whether x is stationary.
const SHRINK_FLOOR = 0.1;
const KRAFT_TRIALS = 10;
// scipy's difference step for SLSQP. The usual step, the cube root of ε, balances rounding against truncation for a
// smooth f, but a large third derivative can turn its slope around; before a stalled point is unconverged, its
// gradient is differenced again with this one.
const SCIPY_DIFFERENCE_STEP = Math.sqrt(Number.EPSILON);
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
  // The descent check moved x to `at`: B's own step comes next.
  probed: boolean;
  // `at`'s gradient was differenced again with scipy's step.
  refined: boolean;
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

/** f, its gradient (#NUM! when not finite; differenced with `step`, or the usual one) and the constraints linearised at
 *  x, which for linear rows is exact. */
function iterateAt(search: Search, x: number[], value: number, values: Values, step?: number): Read<Iterate> {
  const { constraints, box } = search.problem;
  const gradient = differencedJacobian((point) => [objectiveAt(search, point)], x, [value], box, step);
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

/** No point along d lowered the penalty; `kraftSettled` when Kraft's tests hold for the trial his search would take. */
interface Missed {
  kraftSettled: boolean;
}

/** The next share after a trial at `share` changed the penalty by `change`: as Kraft's search does, the minimum of the
 *  quadratic through the slope and that change, kept between SHRINK_FLOOR and half of the share. */
function nextShare(share: number, slope: number, change: number): number {
  const curvature = (change - slope * share) / share ** 2;
  const interpolated = curvature > 0 ? -slope / (2 * curvature) : HALF * share;
  return Math.max(SHRINK_FLOOR * share, Math.min(HALF * share, interpolated));
}

interface Trial extends Found {
  change: number;
}

const trialAt = (search: Search, at: Iterate, step: Step, share: number, penalties: Values): Trial => {
  const x = clipped(
    at.x.map((entry, k) => entry + share * (step.d[k] ?? 0)),
    search.problem.box,
  );
  const values = valuesAt(search.problem, x);
  const value = objectiveAt(search, x);
  return { x, value, values, change: value + penalty(values, penalties) - (at.value + penalty(at.values, penalties)) };
};

/** Kraft's stopping tests on a trial: the change in f, or the step to it, below ACCURACY. */
const kraftSettledAt = (at: Iterate, step: Step, share: number, trial: Trial): boolean =>
  Math.abs(trial.value - at.value) < ACCURACY || share * norm(step.d) < ACCURACY;

/** The point along d where the penalty falls enough, with its values; Missed when none does within the trials or the
 *  budget. */
function searched(search: Search, state: State, step: Step, penalties: Values): Found | Missed {
  const { at } = state;
  const slope = Math.min(dot(at.gradient, step.d) - (1 - step.relaxation) * penalty(at.values, penalties), 0);
  const progress = { share: 1, kraftSettled: false };
  for (const index of SHARES.keys()) {
    if (!affordsTrial(search)) return { kraftSettled: false };
    const trial = trialAt(search, at, step, progress.share, penalties);
    // Strictly lower: a flat penalty at a step's rounding is no progress, and accepting it would repeat the step.
    if (trial.change < ARMIJO * progress.share * slope) return { x: trial.x, value: trial.value, values: trial.values };
    if (index === KRAFT_TRIALS - 1) progress.kraftSettled = kraftSettledAt(at, step, progress.share, trial);
    progress.share = nextShare(progress.share, slope, trial.change);
  }
  return { kraftSettled: progress.kraftSettled };
}

const isMissed = (outcome: Outcome | Found | Missed): outcome is Missed => "kraftSettled" in outcome;

/** Kraft's test before the search: the first-order change along d and each multiplier times its row's value, below
 *  ACCURACY (feasibility is judged apart, on each row's own miss). */
const kraftStationary = (at: Iterate, step: Step): boolean =>
  Math.abs(dot(at.gradient, step.d)) +
    dot(step.inequalityMultipliers.map(Math.abs), at.values.inequality.map(Math.abs)) +
    dot(step.equalityMultipliers.map(Math.abs), at.values.equality.map(Math.abs)) <
  ACCURACY;

/** Kraft's tests at x: after the step that reached it, or before this one (its first-order change, or the step itself,
 *  below ACCURACY: a steep f's change never falls below it where its step does). */
const kraftHolds = (state: State, step: Step): boolean => state.settled || kraftStationary(state.at, step) || norm(step.d) < ACCURACY;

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

const afresh = (state: State): State => ({ ...state, hessian: identity(state.at.x.length), updates: 0 });

/** One iteration: the subproblem's step, then the search along it and B's update; where the step makes no progress
 *  toward missed constraints, a restoration step instead. Where Kraft's tests hold at a feasible point, the descent
 *  check decides. */
function advance(search: Search, state: State): Outcome {
  const { at } = state;
  const step = subproblemStep({ hessian: symmetric(state.hessian), gradient: at.gradient, box: shiftedBox(search.problem.box, at.x), ...at.linearised });
  // B can learn a curvature so flat that the subproblem has no solution; the identity's always has one.
  if (isSpreadsheetErrorValue(step)) return state.updates === 0 ? NUM_ERROR : { next: afresh(state) };
  const feasible = isFeasible(search.problem, at);
  if (!feasible && step.relaxation >= 1 - RELAXATION_STUCK) return restored(search, state) ?? NA_ERROR;
  // After the descent check moved x, B's own step comes next, so the search is not reduced to steepest descent.
  if (feasible && !state.probed && kraftHolds(state, step)) return descended(search, state) ?? { done: true };
  const outcome = moved(search, state, step);
  return isMissed(outcome) ? stalled(search, state, step, { feasible, kraftSettled: outcome.kraftSettled }) : outcome;
}

/** The descent check before answering: one search along the projected gradient (the step with B the identity). A
 *  lower penalty there means x is no minimum yet, and the search goes on from that point; null when none is lower. */
function descended(search: Search, state: State): Outcome | null {
  const { at } = state;
  const step = subproblemStep({ hessian: identity(at.x.length), gradient: at.gradient, box: shiftedBox(search.problem.box, at.x), ...at.linearised });
  if (isSpreadsheetErrorValue(step)) return null;
  const outcome = moved(search, state, step);
  if (search.spent) return { done: false };
  if (isMissed(outcome)) return null;
  return "next" in outcome ? { next: { ...outcome.next, settled: false, probed: true } } : outcome;
}

/** The next state along the step, B updated by damped BFGS; Missed when no point along it lowers the penalty. */
function moved(search: Search, state: State, step: Step): Outcome | Missed {
  const { at } = state;
  const penalties = updatedPenalties(state.penalties, step);
  const found = searched(search, state, step, penalties);
  if (isMissed(found)) return found;
  const next = iterateAt(search, found.x, found.value, found.values);
  if (isSpreadsheetErrorValue(next)) return next;
  const s = next.x.map((entry, k) => entry - (at.x[k] ?? 0));
  const y = lagrangianGradient(next, step).map((entry, k) => entry - (lagrangianGradient(at, step)[k] ?? 0));
  const settled = Math.abs(next.value - at.value) < ACCURACY || norm(s) < ACCURACY;
  return { next: { at: next, hessian: updatedHessian(state.hessian, s, y), penalties, updates: state.updates + 1, settled, probed: false, refined: false } };
}

/** No step lowers the penalty. At a feasible point where Kraft's tests do not hold by its own gradient, that gradient is
 *  differenced again with scipy's step first (once), since a large higher derivative can turn the usual step's slope
 *  around. Then a feasible point is stationary where Kraft's tests hold at it or at the trial his search would take,
 *  and the descent check decides (with B already the identity, the search just made was that check). Otherwise B
 *  starts afresh once, and after that a feasible point is unconverged (#NUM!); an infeasible one is restored. */
function stalled(search: Search, state: State, step: Step, missed: { feasible: boolean; kraftSettled: boolean }): Outcome {
  const stationaryHere = missed.feasible && kraftHolds(state, step);
  const again = missed.feasible && !stationaryHere && affordsGradient(search) ? refined(search, state) : null;
  if (again) return again;
  if (stationaryHere || (missed.feasible && missed.kraftSettled)) return state.updates === 0 ? { done: true } : (descended(search, state) ?? { done: true });
  if (state.updates > 0) return { next: afresh(state) };
  return missed.feasible ? { done: false } : (restored(search, state) ?? NA_ERROR);
}

const affordsGradient = (search: Search): boolean => search.evaluations + gradientCost(search.problem) <= search.problem.evaluations;

/** The state with `at`'s gradient differenced again with scipy's step; null where it already was, or the budget
 *  cannot afford it (the search is then spent), or a sample there fails. */
function refined(search: Search, state: State): Outcome | null {
  if (state.refined) return null;
  search.spent ||= search.evaluations + gradientCost(search.problem) > search.problem.evaluations;
  if (search.spent) return null;
  const { at } = state;
  const again = iterateAt(search, at.x, at.value, at.values, SCIPY_DIFFERENCE_STEP);
  return isSpreadsheetErrorValue(again) ? null : { next: { ...state, at: again, refined: true } };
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
  return isSpreadsheetErrorValue(next) ? next : { next: { ...state, at: next, settled: false, probed: false, refined: false } };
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
      probed: false,
      refined: false,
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
