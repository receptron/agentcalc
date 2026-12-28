/**
 * Constrained minimisation by sequential quadratic programming in the manner of Kraft's SLSQP (scipy's
 * method="SLSQP"): each iteration steps along the subproblem's d (slsqp-subproblem-math.ts) by a backtracking search
 * on the L1 penalty f + Σ μᵢ·violationᵢ, and B follows the Lagrangian's curvature by Powell-damped BFGS. Pure.
 */

import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { LinearRows, VariableBound } from "./linear-program-math";
import { exactDot } from "./exact-residual-math";
import { factorTimes, identityFactor, rankOneUpdated, type LdlFactor } from "./ldl-factor-math";
import { subproblemStep, type Linearised, type Step, type SubproblemInput } from "./slsqp-subproblem-math";
import type { Read } from "./table-args";
import { restorationStep } from "./slsqp-restoration-math";
import { isLinearisationUnmet } from "./slsqp-unmet-math";
import { isRefused, lambdaSubproblemStep } from "./slsqp-lambda-step-math";
import { differencedGradient, forwardJacobian, type ProbedJacobian } from "./forward-difference-math";
import { isUnresolvedStep, type DifferencedEnd } from "./slsqp-unresolved-step-math";
import { isLeastSquaresSingular } from "./slsqp-least-squares-math";
import { freeCount } from "./slsqp-least-distance-math";
import { MAX_TABLE_CELLS } from "../cellArray";

const MAX_ITERATIONS = 200;
// scipy's default maxiter: with a constraint LAMBDA, a move past it is one scipy never takes (its mode 9).
const SCIPY_MAX_ITERATIONS = 100;
// Kraft's stopping tests, with scipy's default acc: the change in f or the step, and the first-order change along the
// step with the multipliers' share, below it.
const ACCURACY = 1e-6;
// A constraint is met when its violation is within this share of max(1, ‖x‖∞, its own right-hand side).
const FEASIBILITY_TOLERANCE = 1e-9;
const ARMIJO = 1e-4;
const HALVINGS = 40;
const HALF = 0.5;
// Kraft's search (scipy's slsqp.c): a trial is taken where the penalty falls by its first-order change divided by
// this, the step shrinks by no more than this share at a trial, and the trial after this many is taken whatever it does.
const KRAFT_SUFFICIENT_DIVISOR = 10;
const SHRINK_FLOOR = 0.1;
const KRAFT_TRIALS = 11;
const KRAFT_TRIAL_INDICES = Array.from({ length: KRAFT_TRIALS }, (_, index) => index);
const SHARES = Array.from({ length: HALVINGS }, (_, halvings) => HALF ** halvings);
// Powell's damping: the curvature sᵀy kept at least this share of sᵀBs, by mixing in this share of B·s.
const DAMPING_SHARE = 0.2;
const DAMPING_MIX = 0.8;

/** What a constraint LAMBDA answers that is not its values: anything but numbers, which ends the search with #VALUE!
 *  (its own error, by contrast, only rejects the point). */
export const NOT_NUMBERS = "not numbers";
export type ConstraintValues = (x: number[]) => Read<number[]> | typeof NOT_NUMBERS;

export interface ConstraintSet {
  linearInequalities: LinearRows;
  linearEqualities: LinearRows;
  /** g_ub and g_eq: LAMBDAs for g_ub(x) ≤ 0 and g_eq(x) = 0, their rows after the linear ones. */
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
  // The width each slope of the gradient was differenced over.
  gradientWidths: number[];
  linearised: Linearised;
  // A constraint LAMBDA failed ahead of x on some coordinate, so its column was differenced behind (scipy stops there).
  probeFellBack: boolean;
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
  curvature: LdlFactor;
  penalties: Values;
  // BFGS updates since B last started as the identity.
  updates: number;
  // Kraft's test after the step that reached at: |Δf| or ‖s‖ below ACCURACY.
  settled: boolean;
  // B has learned from a step whose y was the differenced gradients' rounding alone since it last started afresh.
  roundingTaught: boolean;
  // settled by the step's length alone, on a step that such a B chose: no proof of a minimum.
  settledOnRounding: boolean;
  // A constraint LAMBDA's failure shaped the move that reached at, or a search from at since (scipy can stop at one): a
  // rejected trial shrank a step, or a column of the Jacobian at the point it left was taken behind.
  failureShaped: boolean;
}

const dot = (a: number[], b: number[]): number => a.reduce((total, value, index) => total + value * (b[index] ?? 0), 0);
const norm = (values: number[]): number => Math.sqrt(dot(values, values));
const largest = (values: number[]): number => values.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
// a·x − b accumulated exactly: rounded, large terms can cancel a miss, or make exactly dependent rows disagree.
const rowValues = (rows: LinearRows, x: number[]): number[] => rows.coefficients.map((row, at) => exactDot([...row, rows.rhs[at] ?? 0], [...x, -1]));

/** A constraint LAMBDA's values at x; #VALUE! once it answers anything but numbers, or another count than at the
 *  start, which ends the search. */
function lambdaAt(search: Search, kind: LambdaKind, x: number[]): Read<number[]> {
  const g = search.problem.constraints[kind];
  if (!g) return [];
  if (search.malformed) return VALUE_ERROR;
  search.evaluations += 1;
  const values = g(x);
  if (isSpreadsheetErrorValue(values)) return values;
  if (values !== NOT_NUMBERS) search.counts[kind] ??= values.length;
  if (values !== NOT_NUMBERS && values.length === search.counts[kind]) return values;
  search.malformed = true;
  return VALUE_ERROR;
}

/** The constraint values at x, inequalities (≤ 0) and equalities (= 0): linear rows first, then the LAMBDAs'. */
function valuesAt(search: Search, x: number[]): Read<Values> {
  const { constraints } = search.problem;
  const inequality = lambdaAt(search, "inequalities", x);
  if (isSpreadsheetErrorValue(inequality)) return inequality;
  const equality = lambdaAt(search, "equalities", x);
  if (isSpreadsheetErrorValue(equality)) return equality;
  return {
    inequality: [...rowValues(constraints.linearInequalities, x), ...inequality],
    equality: [...rowValues(constraints.linearEqualities, x), ...equality],
  };
}

function objectiveAt(search: Search, x: number[]): number {
  search.evaluations += 1;
  return search.problem.objective(x);
}

/** A constraint LAMBDA's rows of the Jacobian, differenced as f's gradient is; linear rows are exact. */
function lambdaRows(search: Search, kind: LambdaKind, x: number[], values: number[]): Read<ProbedJacobian> {
  if (values.length === 0) return { rows: [], fellBack: false };
  return forwardJacobian((point) => lambdaAt(search, kind, point), x, values, search.problem.box);
}

/** f, its gradient (differenced as scipy's SLSQP does; #NUM! when not finite) and the constraints linearised at x,
 *  which for linear rows is exact; a constraint LAMBDA's error where it fails on both sides of a difference. */
function iterateAt(search: Search, x: number[], value: number, values: Values): Read<Iterate> {
  const { constraints, box } = search.problem;
  const differenced = differencedGradient((point) => objectiveAt(search, point), x, value, box);
  if (isSpreadsheetErrorValue(differenced)) return differenced;
  const linear = [constraints.linearInequalities.coefficients.length, constraints.linearEqualities.coefficients.length];
  const inequalityRows = lambdaRows(search, "inequalities", x, values.inequality.slice(linear[0]));
  if (isSpreadsheetErrorValue(inequalityRows)) return inequalityRows;
  const equalityRows = lambdaRows(search, "equalities", x, values.equality.slice(linear[1]));
  if (isSpreadsheetErrorValue(equalityRows)) return equalityRows;
  const linearised = {
    inequalityValues: values.inequality,
    inequalityGradients: [...constraints.linearInequalities.coefficients, ...inequalityRows.rows],
    equalityValues: values.equality,
    equalityGradients: [...constraints.linearEqualities.coefficients, ...equalityRows.rows],
  };
  const { slopes: gradient, widths: gradientWidths } = differenced;
  return { x, value, values, gradient, gradientWidths, linearised, probeFellBack: inequalityRows.fellBack || equalityRows.fellBack };
}

const penalty = (values: Values, penalties: Values): number =>
  dot(
    values.inequality.map((value) => Math.max(value, 0)),
    penalties.inequality,
  ) + dot(values.equality.map(Math.abs), penalties.equality);

/** Whether each row's miss is within the tolerance on its own scale: max(1, ‖x‖∞, its right-hand side). */
const rowsMet = (misses: number[], rhs: number[], x: number[]): boolean =>
  misses.every((miss, at) => miss <= FEASIBILITY_TOLERANCE * Math.max(1, largest(x), Math.abs(rhs[at] ?? 0)));

/** Whether every constraint is met, each judged on its own miss and scale (a repeated row must not double it, and an
 *  unrelated large row must not loosen it). */
const isFeasible = (problem: ConstrainedProblem, at: Iterate): boolean =>
  rowsMet(
    at.values.inequality.map((value) => Math.max(value, 0)),
    problem.constraints.linearInequalities.rhs,
    at.x,
  ) && rowsMet(at.values.equality.map(Math.abs), problem.constraints.linearEqualities.rhs, at.x);

// A point costs f and each constraint LAMBDA once.
const pointCost = (problem: ConstrainedProblem): number => 1 + [problem.constraints.inequalities, problem.constraints.equalities].filter(Boolean).length;
// Each partial takes one point, two where the LAMBDA is not finite ahead.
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

/** Powell's rule, as scipy's slsqp.c takes it: each μ at least |λ|, and kept above the mean of the old μ and |λ| so it
 *  does not fall at once. */
const updatedPenalty = (penalty: number, multiplier: number): number => {
  const floor = Math.abs(multiplier);
  return Math.max(floor, (penalty + floor) / 2);
};

const updatedPenalties = (penalties: Values, step: Step): Values => ({
  inequality: step.inequalityMultipliers.map((multiplier, at) => updatedPenalty(penalties.inequality[at] ?? 0, multiplier)),
  equality: step.equalityMultipliers.map((multiplier, at) => updatedPenalty(penalties.equality[at] ?? 0, multiplier)),
});

interface Found {
  x: number[];
  /** The step as the search scaled it, before x + s rounds. */
  s: number[];
  value: number;
  values: Values;
  // A trial before this point was rejected where a constraint LAMBDA failed.
  rejectedTrial: boolean;
  // The penalty fell by its share here; otherwise this is Kraft's last trial, taken whatever it did.
  sufficient: boolean;
}

/** No point along d was taken: d is no descent direction for the penalty, or the budget ended the search; and whether
 *  a trial was rejected where a constraint LAMBDA failed. */
interface Missed {
  missed: true;
  rejectedTrial: boolean;
}

const MISSED: Missed = { missed: true, rejectedTrial: false };

/** The next relative share after a trial whose first-order change was `expected` changed the penalty by `change`: as
 *  Kraft's search does, the minimum of the quadratic through both, and no less than SHRINK_FLOOR. */
const nextShare = (expected: number, change: number): number => Math.max(expected / (2 * (expected - change)), SHRINK_FLOOR);

interface Trial extends Omit<Found, "rejectedTrial" | "s" | "sufficient"> {
  change: number;
}

/** The trial at x + s; null where a constraint LAMBDA fails there, which rejects the point. */
const trialAt = (search: Search, at: Iterate, s: number[], penalties: Values): Trial | null => {
  const x = clipped(
    at.x.map((entry, k) => entry + (s[k] ?? 0)),
    search.problem.box,
  );
  const values = valuesAt(search, x);
  if (isSpreadsheetErrorValue(values)) return null;
  const value = objectiveAt(search, x);
  return { x, value, values, change: value + penalty(values, penalties) - (at.value + penalty(at.values, penalties)) };
};

/** Kraft's search along d, in slsqp.c's arithmetic: each trial scales the last step and its first-order change by the
 *  new share, so the rounding is scipy's. The first trial where the penalty falls by a tenth of that change is taken,
 *  or his last trial whatever it does. Missed where d is no descent direction or the budget ends the search. */
function searched(search: Search, state: State, step: Step, penalties: Values): Found | Missed {
  const { at } = state;
  const slope = dot(at.gradient, step.d) - (step.shedShare ?? 1 - step.relaxation) * penalty(at.values, penalties);
  if (!(slope < 0)) return MISSED;
  const progress = { share: 1, s: step.d, expected: slope, rejectedTrial: false };
  for (const index of KRAFT_TRIAL_INDICES) {
    if (!affordsTrial(search)) return { missed: true, rejectedTrial: progress.rejectedTrial };
    const share = progress.share;
    progress.expected = share * progress.expected;
    progress.s = progress.s.map((entry) => share * entry);
    const trial = trialAt(search, at, progress.s, penalties);
    const last = index === KRAFT_TRIALS - 1;
    // A rejected trial is never taken, not even as the last: it shrinks the step as an unbounded change would.
    if (trial === null && (last || search.malformed)) return { missed: true, rejectedTrial: true };
    const sufficient = trial !== null && trial.change <= progress.expected / KRAFT_SUFFICIENT_DIVISOR;
    if (trial !== null && (sufficient || last))
      return { x: trial.x, s: progress.s, value: trial.value, values: trial.values, rejectedTrial: progress.rejectedTrial, sufficient };
    progress.rejectedTrial ||= trial === null;
    progress.share = trial === null ? SHRINK_FLOOR : nextShare(progress.expected, trial.change);
  }
  return MISSED;
}

const isMissed = (outcome: Outcome | Found | Missed): outcome is Missed => "missed" in outcome;

/** Kraft's test before the search: the first-order change along d and each multiplier times its row's value, below
 *  ACCURACY (feasibility is judged apart, on each row's own miss). */
const kraftStationary = (at: Iterate, step: Step): boolean =>
  Math.abs(dot(at.gradient, step.d)) +
    dot(step.inequalityMultipliers.map(Math.abs), at.values.inequality.map(Math.abs)) +
    dot(step.equalityMultipliers.map(Math.abs), at.values.equality.map(Math.abs)) <
  ACCURACY;

/** The rows' total miss at x, which Kraft's tests hold below ACCURACY however large x or b is. */
const totalMiss = (values: Values): number =>
  values.inequality.reduce((total, value) => total + Math.max(value, 0), 0) + values.equality.reduce((total, value) => total + Math.abs(value), 0);

/** Kraft's tests at x: the rows' total miss below ACCURACY, and after the step that reached it, or before this one on
 *  its first-order change (slsqp.c tests the step's length only after taking it). */
// After the last move only its own test remains, as scipy checks a step before its iteration limit.
// scipy's badlin skips an augmented step's first-order test but is reset before its test after the search.
const kraftHolds = (state: State, step: Step, last: boolean): boolean =>
  settledHolds(state) || (totalMiss(state.at.values) < ACCURACY && !last && step.inconsistent !== true && kraftStationary(state.at, step));

/** Kraft's test after the step that reached x: the change in f or the step below ACCURACY, the rows' total miss too. */
const settledHolds = (state: State): boolean => state.settled && totalMiss(state.at.values) < ACCURACY;

/** Where Kraft's tests hold, whether that is the answer: not where a constraint LAMBDA's failure shaped the last step or
 *  this Jacobian, where scipy can stop with an error and the tests can hold off the minimum. */
const convergedAt = (state: State): boolean => !state.failureShaped && !state.at.probeFellBack;

/** ∇f + Jᵀλ: the Lagrangian's gradient at an iterate for the step's multipliers. */
const lagrangianGradient = (at: Iterate, step: Step): number[] =>
  at.gradient.map(
    (slope, k) =>
      slope +
      at.linearised.inequalityGradients.reduce((total, row, i) => total + (row[k] ?? 0) * (step.inequalityMultipliers[i] ?? 0), 0) +
      at.linearised.equalityGradients.reduce((total, row, i) => total + (row[k] ?? 0) * (step.equalityMultipliers[i] ?? 0), 0),
  );

/** B's factors after the step s with Lagrangian gradient change y, damped so sᵀy stays positive (Powell): the two
 *  rank-one terms of BFGS applied to the factors, as slsqp.c does, so B's entries are never formed. With `keepsTarget`,
 *  a damped step's denominator is the target 0.2·sᵀBs itself, as slsqp.c keeps it, not sᵀ of the mixed vector, which
 *  cancellation can leave at 0. Undefined where B starts afresh instead. */
function updatedCurvature(curvature: LdlFactor, s: number[], y: number[], keepsTarget: boolean): LdlFactor | undefined {
  const bs = factorTimes(curvature, s);
  const sbs = dot(s, bs);
  const sy = dot(s, y);
  const isDamped = sy < DAMPING_SHARE * sbs;
  const target = DAMPING_SHARE * sbs;
  // slsqp.c's numerator is sᵀBs − 0.2·sᵀBs, which rounds apart from 0.8·sᵀBs.
  const mix = isDamped ? (keepsTarget ? sbs - target : DAMPING_MIX * sbs) / (sbs - sy) : 1;
  const damped = y.map((entry, k) => mix * entry + (1 - mix) * (bs[k] ?? 0));
  const sDamped = keepsTarget && isDamped ? target : dot(s, damped);
  // As slsqp.c: no floor on the curvature, however small beside |s|·|y|; only an exact 0 resets B (undefined).
  if (sDamped === 0 || sbs === 0) return undefined;
  return rankOneUpdated(rankOneUpdated(curvature, damped, 1 / sDamped), bs, -1 / sbs);
}

type Outcome = { next: State } | { done: boolean } | SpreadsheetError;

/** Whether the box fixes every coordinate and some row misses at all: scipy then checks the rows exactly and solves
 *  nothing (status: infeasible). */
const isFixedAndMissed = (problem: ConstrainedProblem, values: Values): boolean =>
  freeCount(problem.box, problem.start.length) === 0 && !(values.inequality.every((value) => value <= 0) && values.equality.every((value) => value === 0));

const afresh = (state: State): State => ({ ...state, curvature: identityFactor(state.at.x.length), updates: 0, roundingTaught: false });

/** A subproblem with no solution: #NUM! from the identity, which always has one, or where a constraint LAMBDA's learned
 *  curvature fails scipy's least-squares test (scipy stops there, status 5 or 7); otherwise B starts afresh. */
function unsolved(search: Search, state: State, last: boolean): Outcome {
  if (state.updates === 0) return NUM_ERROR;
  if (hasLambdaRows(search.problem) && isLeastSquaresSingular(subproblemOf(search, state))) return NUM_ERROR;
  return last ? { done: false } : { next: afresh(state) };
}

/** One iteration: the subproblem's step, then the search along it and B's update; where the step makes no progress
 *  toward missed constraints, a restoration step instead. Where Kraft's tests hold at a feasible point, it is the
 *  answer, as in scipy. */
function advance(search: Search, state: State, last = false): Outcome {
  const { at } = state;
  const lambdaRows = hasLambdaRows(search.problem);
  if (lambdaRows && isFixedAndMissed(search.problem, at.values)) return NA_ERROR;
  // scipy tests the step after its search before it solves the next subproblem, which may then fail.
  if (lambdaRows && settledHolds(state) && isFeasible(search.problem, at)) return { done: convergedAt(state) };
  const step = lambdaRows ? lambdaSubproblemStep(subproblemOf(search, state)) : subproblemStep(subproblemOf(search, state));
  if (isRefused(step)) return step.refused;
  // B can learn a curvature so flat that the subproblem has no solution; the identity's always has one.
  if (isSpreadsheetErrorValue(step)) return unsolved(search, state, last);
  const feasible = isFeasible(search.problem, at);
  if (!lambdaRows && isLinearisationUnmet(step.relaxation, feasible)) return restoredOrUnmet(search, state);
  if (feasible && kraftHolds(state, step, last)) return verifiedStop(search, state, step, last);
  if (last) return { done: false };
  const outcome = moved(search, state, step);
  return isMissed(outcome) ? stalled(search, { ...state, failureShaped: state.failureShaped || outcome.rejectedTrial }, step, feasible) : outcome;
}

/** Kraft's stop at a feasible point. Where only the length of a step that a rounding-taught B chose holds it, the
 *  identity's step from there decides: a sufficient fall of the penalty moves on, anything else stops there. */
function verifiedStop(search: Search, state: State, step: Step, last: boolean): Outcome {
  const stop = { done: convergedAt(state) };
  if (!state.settledOnRounding) return stop;
  const fresh = afresh({ ...state, settled: false, settledOnRounding: false });
  if (last || kraftHolds(fresh, step, last)) return stop;
  const identityStep = subproblemStep(subproblemOf(search, fresh));
  if (isSpreadsheetErrorValue(identityStep) || kraftHolds(fresh, identityStep, last)) return stop;
  const penalties = updatedPenalties(fresh.penalties, identityStep);
  const found = searched(search, fresh, identityStep, penalties);
  if (isMissed(found) || !found.sufficient) return stop;
  return movedTo(search, fresh, identityStep, penalties, found);
}

const differencedEnd = (at: Iterate): DifferencedEnd => ({ value: at.value, steps: at.gradientWidths });

/** The next state along the step, B updated by damped BFGS; Missed when the search takes no point. */
function moved(search: Search, state: State, step: Step): Outcome | Missed {
  const penalties = updatedPenalties(state.penalties, step);
  const found = searched(search, state, step, penalties);
  return isMissed(found) ? found : movedTo(search, state, step, penalties, found);
}

/** The state at the point the search found, B updated by damped BFGS. */
function movedTo(search: Search, state: State, step: Step, penalties: Values, found: Found): Outcome {
  const { at } = state;
  const next = iterateAt(search, found.x, found.value, found.values);
  if (isSpreadsheetErrorValue(next)) return next;
  const lambdaRows = hasLambdaRows(search.problem);
  // With a constraint LAMBDA, scipy's test and update read the step itself, which x + s can round away beside a large x.
  const s = lambdaRows ? found.s : next.x.map((entry, k) => entry - (at.x[k] ?? 0));
  const y = lagrangianGradient(next, step).map((entry, k) => entry - (lagrangianGradient(at, step)[k] ?? 0));
  const settled = Math.abs(next.value - at.value) < ACCURACY || norm(s) < ACCURACY;
  const failureShaped = found.rejectedTrial || at.probeFellBack;
  return { next: { ...learnedAlong(state, next, s, y, lambdaRows), at: next, penalties, updates: state.updates + 1, settled, failureShaped } };
}

/** B after the step s to next, whether it has now learned from rounding (a B started afresh has not), and whether the
 *  step settles only by its length, chosen by a B that had. */
function learnedAlong(
  state: State,
  next: Iterate,
  s: number[],
  y: number[],
  lambdaRows: boolean,
): Pick<State, "curvature" | "roundingTaught" | "settledOnRounding"> {
  const { at } = state;
  const learned = updatedCurvature(state.curvature, s, y, lambdaRows);
  const unresolved = !lambdaRows && isUnresolvedStep(s, y, [differencedEnd(at), differencedEnd(next)]);
  const lengthOnly = !(Math.abs(next.value - at.value) < ACCURACY) && norm(s) < ACCURACY;
  return {
    curvature: learned ?? identityFactor(s.length),
    roundingTaught: learned !== undefined && (state.roundingTaught || unresolved),
    settledOnRounding: lengthOnly && state.roundingTaught,
  };
}

/** d is no descent direction (Kraft resets B there). A feasible point where Kraft's tests hold is the answer.
 *  Otherwise B starts afresh; with B the identity, a feasible point is unconverged (#NUM!) and an infeasible one is
 *  restored. */
function stalled(search: Search, state: State, step: Step, feasible: boolean): Outcome {
  if (feasible && kraftHolds(state, step, false)) return { done: convergedAt(state) };
  if (state.updates > 0) return { next: afresh(state) };
  return feasible ? { done: false } : restoredOrUnmet(search, state);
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
    const values = valuesAt(search, x);
    const falls = !isSpreadsheetErrorValue(values) && squaredMiss(values) < (1 - ARMIJO * share) * start;
    misses.fell ||= falls;
    const value = falls ? objectiveAt(search, x) : Infinity;
    if (Number.isFinite(value) && !isSpreadsheetErrorValue(values)) return { x, value, values };
  }
  return misses.fell ? NUM_ERROR : null;
}

const subproblemOf = (search: Search, state: State): SubproblemInput => ({
  curvature: state.curvature,
  gradient: state.at.gradient,
  box: shiftedBox(search.problem.box, state.at.x),
  ...state.at.linearised,
});

const hasLambdaRows = (problem: ConstrainedProblem): boolean => Boolean(problem.constraints.inequalities ?? problem.constraints.equalities);

/** Restoration where the linearised rows cannot be met; #N/A with a constraint LAMBDA, whose linearisation restoration
 *  would follow is only differenced. */
function restoredOrUnmet(search: Search, state: State): Outcome {
  if (hasLambdaRows(search.problem)) return NA_ERROR;
  return restored(search, state) ?? NA_ERROR;
}

/** A Gauss–Newton step toward the constraints from an infeasible point; null when no such step lowers their miss. */
function restored(search: Search, state: State): Outcome | null {
  const { at } = state;
  const d = restorationStep(at.linearised, shiftedBox(search.problem.box, at.x));
  const found = d ? restoredPoint(search, at, d) : null;
  if (!found || isSpreadsheetErrorValue(found)) return found;
  const next = iterateAt(search, found.x, found.value, found.values);
  return isSpreadsheetErrorValue(next) ? next : { next: { ...state, at: next, settled: false, settledOnRounding: false, failureShaped: false } };
}

/** Whether the constraints' Jacobian, differenced where a constraint LAMBDA is given, outgrows a table. */
const isJacobianTooLarge = (values: Values, x: number[]): boolean => (values.inequality.length + values.equality.length) * x.length > MAX_TABLE_CELLS;

/** The first iterate: f first, so that its error at the start is the answer before a constraint's; #VALUE! once a
 *  constraint LAMBDA answers anything but numbers. */
function firstIterate(search: Search, x: number[]): Read<Iterate> {
  const value = objectiveAt(search, x);
  const values = valuesAt(search, x);
  if (search.malformed) return VALUE_ERROR;
  if (isSpreadsheetErrorValue(values)) return values;
  if (hasLambdaRows(search.problem) && isJacobianTooLarge(values, x)) return NUM_ERROR;
  const first = iterateAt(search, x, value, values);
  return search.malformed ? VALUE_ERROR : first;
}

/** The constrained minimum from the start (moved into the box): a constraint's error at the start, #VALUE! when a
 *  constraint LAMBDA answers anything but numbers or changes its count, #N/A when the constraints cannot be met,
 *  #NUM! when a gradient or the subproblem fails, unconverged when the budget runs out. A constraint's error at a
 *  later point rejects that point, as f's error counts as +∞. */
export function constrainedMinimum(problem: ConstrainedProblem): Read<ConstrainedResult> {
  const search: Search = { problem, evaluations: 0, counts: {}, malformed: false, spent: false };
  const x = clipped(problem.start, problem.box);
  if (pointCost(problem) + jacobianCost(problem) > problem.evaluations) return { x, value: NaN, evaluations: 0, converged: false };
  const first = firstIterate(search, x);
  if (isSpreadsheetErrorValue(first)) return first;
  const { values } = first;
  const state = {
    current: {
      at: first,
      curvature: identityFactor(x.length),
      penalties: { inequality: values.inequality.map(() => 0), equality: values.equality.map(() => 0) },
      updates: 0,
      settled: false,
      roundingTaught: false,
      settledOnRounding: false,
      failureShaped: false,
    },
  };
  const iterations = hasLambdaRows(problem) ? SCIPY_MAX_ITERATIONS : MAX_ITERATIONS;
  for (let iteration = 0; iteration < iterations && search.evaluations < problem.evaluations; iteration += 1) {
    const outcome = advance(search, state.current);
    const ended = endOf(search, state.current, outcome);
    if (ended) return ended;
    if ("next" in outcome) state.current = outcome.next;
  }
  const outOfMoves = hasLambdaRows(problem) && search.evaluations < problem.evaluations;
  return (outOfMoves && endOf(search, state.current, advance(search, state.current, true))) || result(search, state.current.at, false);
}

/** The answer an iteration's outcome settles, if any: a further state settles nothing. */
function endOf(search: Search, current: State, outcome: Outcome): Read<ConstrainedResult> | undefined {
  if (search.malformed) return VALUE_ERROR;
  if (search.spent) return result(search, current.at, false);
  if (isSpreadsheetErrorValue(outcome)) return outcome;
  return "done" in outcome ? result(search, current.at, outcome.done) : undefined;
}

const result = (search: Search, at: Iterate, converged: boolean): ConstrainedResult => ({
  x: at.x,
  value: at.value,
  evaluations: search.evaluations,
  converged,
});
