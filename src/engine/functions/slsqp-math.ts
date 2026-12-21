/**
 * Constrained minimisation by sequential quadratic programming in the manner of Kraft's SLSQP (scipy's
 * method="SLSQP"): each iteration steps along the subproblem's d (slsqp-subproblem-math.ts) by a backtracking search
 * on the L1 penalty f + Σ μᵢ·violationᵢ, and B follows the Lagrangian's curvature by Powell-damped BFGS. Pure.
 */

import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { LinearRows, VariableBound } from "./linear-program-math";
import { exactDot } from "./exact-residual-math";
import { factorTimes, identityFactor, rankOneUpdated, type LdlFactor } from "./ldl-factor-math";
import type { MeasuredSlope, RowAt } from "./slsqp-flat-rows-math";
import { subproblemStep, type Linearised, type Step } from "./slsqp-subproblem-math";
import type { Read } from "./table-args";
import { restorationStep } from "./slsqp-restoration-math";
import { forwardGradient, forwardJacobian, scipyStep } from "./forward-difference-math";

const MAX_ITERATIONS = 200;
// Kraft's stopping tests, with scipy's default acc: the change in f or the step, and the first-order change along the
// step with the multipliers' share, below it.
const ACCURACY = 1e-6;
// A constraint is met when its violation is within this share of max(1, ‖x‖∞, its own right-hand side).
const FEASIBILITY_TOLERANCE = 1e-9;
// The relaxed subproblem leaving δ this close to 1 makes no progress toward the constraints: they cannot be met.
const RELAXATION_STUCK = 1e-6;
const ARMIJO = 1e-4;
// A second-order difference's step against max(1, ‖x‖∞): ε^(1/3), where its rounding and its truncation balance.
const SECOND_ORDER_STEP = Math.cbrt(Number.EPSILON);
const HALVINGS = 40;
const HALF = 0.5;
const OPEN_BOUND: VariableBound = { lower: -Infinity, upper: Infinity };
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
  // The first infeasible state from which f's step was taken past a left-out missed row, kept for one restoration from
  // there if the search later finds no way toward the rows (that step followed f and may have led away); null once used.
  retryOrigin?: State | null;
}

interface State {
  at: Iterate;
  curvature: LdlFactor;
  penalties: Values;
  // BFGS updates since B last started as the identity.
  updates: number;
  // Kraft's test after the step that reached at: |Δf| or ‖s‖ below ACCURACY.
  settled: boolean;
  // That step was f's, taken past a left-out missed row; restoration clears it.
  pastLeftOut?: boolean;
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
function lambdaRows(search: Search, kind: LambdaKind, x: number[], values: number[]): Read<number[][]> {
  if (values.length === 0) return [];
  return forwardJacobian((point) => lambdaAt(search, kind, point), x, values, search.problem.box);
}

/** f, its gradient (differenced as scipy's SLSQP does; #NUM! when not finite) and the constraints linearised at x,
 *  which for linear rows is exact; a constraint LAMBDA's error where it fails on both sides of a difference. */
function iterateAt(search: Search, x: number[], value: number, values: Values): Read<Iterate> {
  const { constraints, box } = search.problem;
  const gradient = forwardGradient((point) => objectiveAt(search, point), x, value, box);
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
    differenced: { inequalities: inequalityRows.length, equalities: equalityRows.length },
  };
  return { x, value, values, gradient, linearised };
}

const penalty = (values: Values, penalties: Values): number =>
  dot(
    values.inequality.map((value) => Math.max(value, 0)),
    penalties.inequality,
  ) + dot(values.equality.map(Math.abs), penalties.equality);

/** Whether each row's miss is within the tolerance on its own scale: max(1, ‖x‖∞, its right-hand side). */
const isRowMet = (miss: number, rhs: number, x: number[]): boolean => miss <= FEASIBILITY_TOLERANCE * Math.max(1, largest(x), Math.abs(rhs));
const rowsMet = (misses: number[], rhs: number[], x: number[]): boolean => misses.every((miss, at) => isRowMet(miss, rhs[at] ?? 0, x));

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
  value: number;
  values: Values;
}

/** No point along d was taken: d is no descent direction for the penalty, or the budget ended the search. */
interface Missed {
  missed: true;
}

const MISSED: Missed = { missed: true };

/** The next relative share after a trial whose first-order change was `expected` changed the penalty by `change`: as
 *  Kraft's search does, the minimum of the quadratic through both, and no less than SHRINK_FLOOR. */
const nextShare = (expected: number, change: number): number => Math.max(expected / (2 * (expected - change)), SHRINK_FLOOR);

interface Trial extends Found {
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
  const slope = dot(at.gradient, step.d) - (1 - step.relaxation) * penalty(at.values, penalties);
  if (!(slope < 0)) return MISSED;
  const progress = { share: 1, s: step.d, expected: slope };
  for (const index of KRAFT_TRIAL_INDICES) {
    if (!affordsTrial(search)) return MISSED;
    const share = progress.share;
    progress.expected = share * progress.expected;
    progress.s = progress.s.map((entry) => share * entry);
    const trial = trialAt(search, at, progress.s, penalties);
    const last = index === KRAFT_TRIALS - 1;
    // A rejected trial is never taken, not even as the last: it shrinks the step as an unbounded change would.
    if (trial === null && (last || search.malformed)) return MISSED;
    if (trial !== null && (trial.change <= progress.expected / KRAFT_SUFFICIENT_DIVISOR || last))
      return { x: trial.x, value: trial.value, values: trial.values };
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
// A step past a left-out row is sized by f alone, so its short length says nothing about stationarity.
const kraftHolds = (state: State, step: Step): boolean =>
  totalMiss(state.at.values) < ACCURACY && ((state.settled && state.pastLeftOut !== true) || kraftStationary(state.at, step));

/** ∇f + Jᵀλ: the Lagrangian's gradient at an iterate for the step's multipliers. */
const lagrangianGradient = (at: Iterate, step: Step): number[] =>
  at.gradient.map(
    (slope, k) =>
      slope +
      at.linearised.inequalityGradients.reduce((total, row, i) => total + (row[k] ?? 0) * (step.inequalityMultipliers[i] ?? 0), 0) +
      at.linearised.equalityGradients.reduce((total, row, i) => total + (row[k] ?? 0) * (step.equalityMultipliers[i] ?? 0), 0),
  );

/** B's factors after the step s with Lagrangian gradient change y, damped so sᵀy stays positive (Powell): the two
 *  rank-one terms of BFGS applied to the factors, as slsqp.c does, so B's entries are never formed. */
function updatedCurvature(curvature: LdlFactor, s: number[], y: number[]): LdlFactor {
  const bs = factorTimes(curvature, s);
  const sbs = dot(s, bs);
  const sy = dot(s, y);
  const mix = sy >= DAMPING_SHARE * sbs ? 1 : (DAMPING_MIX * sbs) / (sbs - sy);
  const damped = y.map((entry, k) => mix * entry + (1 - mix) * (bs[k] ?? 0));
  const sDamped = dot(s, damped);
  // As slsqp.c: no floor on the curvature, however small beside |s|·|y|; only an exact 0 resets B.
  if (sDamped === 0 || sbs === 0) return identityFactor(s.length);
  return rankOneUpdated(rankOneUpdated(curvature, damped, 1 / sDamped), bs, -1 / sbs);
}

type Outcome = { next: State } | { done: boolean } | SpreadsheetError;

const afresh = (state: State): State => ({ ...state, curvature: identityFactor(state.at.x.length), updates: 0 });

/** One iteration: the subproblem's step, then the search along it and B's update; where the step makes no progress
 *  toward missed constraints, a restoration step instead. Where Kraft's tests hold at a feasible point, it is the
 *  answer, as in scipy. */
function advance(search: Search, state: State): Outcome {
  const { at } = state;
  const step = subproblemStep({
    curvature: state.curvature,
    gradient: at.gradient,
    box: shiftedBox(search.problem.box, at.x),
    slopeAlong: (row, direction) => slopeAlong(search, at, row, direction),
    ...at.linearised,
  });
  // B can learn a curvature so flat that the subproblem has no solution; the identity's always has one.
  if (isSpreadsheetErrorValue(step)) return state.updates === 0 ? NUM_ERROR : { next: afresh(state) };
  const feasible = isFeasible(search.problem, at);
  const leftOut = leftOutMisses(search.problem, at, step);
  // Past a left-out missed row f's step is searched as any other, as scipy's is, until it settles short of the rows.
  const restoring = leftOut ? state.settled && state.pastLeftOut === true : step.relaxation >= 1 - RELAXATION_STUCK;
  if (!feasible && restoring) return restoredOrUnmet(search, state);
  if (feasible && kraftHolds(state, step)) return { done: true };
  const outcome = moved(search, state, step);
  if (isMissed(outcome)) return stalled(search, state, step, feasible);
  return !feasible && leftOut && !isSpreadsheetErrorValue(outcome) && "next" in outcome ? pastLeftOut(search, state, outcome.next) : outcome;
}

/** f's step taken past a left-out missed row from `state`: marked so, and `state` kept as the retry origin if none was. */
function pastLeftOut(search: Search, state: State, next: State): Outcome {
  if (search.retryOrigin === undefined) search.retryOrigin = state;
  return { next: { ...next, pastLeftOut: true } };
}

/** Whether the flat-row rule left out a missed row's linearisation. */
function leftOutMisses(problem: ConstrainedProblem, at: Iterate, step: Step): boolean {
  const { kept } = step;
  if (!kept) return false;
  const [inequalityRhs, equalityRhs] = [problem.constraints.linearInequalities.rhs, problem.constraints.linearEqualities.rhs];
  const missed = [
    ...at.values.inequality.map((value, row) => ({
      met: isRowMet(Math.max(value, 0), inequalityRhs[row] ?? 0, at.x),
      leftOut: kept.inequalities[row] === false,
    })),
    ...at.values.equality.map((value, row) => ({ met: isRowMet(Math.abs(value), equalityRhs[row] ?? 0, at.x), leftOut: kept.equalities[row] === false })),
  ].filter((row) => !row.met);
  return missed.some((row) => row.leftOut);
}

/** A slope's samples: (offset along the direction, weight), beside the weight on g at x itself. */
interface Stencil {
  samples: [number, number][];
  atX: number;
}

/** A one-sided second-order difference toward `preferred` (±1 along the direction) where the box has room for two
 *  steps, else the other way; none where neither side does. One-sided so that slopes of opposite sign across a kink
 *  at x cannot cancel. */
function stencilFor(box: VariableBound[], x: number[], direction: number[], step: number, preferred: number): Stencil | undefined {
  const inside = (t: number): boolean =>
    x.every((entry, k) => {
      const moved = entry + t * (direction[k] ?? 0);
      return moved >= (box[k]?.lower ?? -Infinity) && moved <= (box[k]?.upper ?? Infinity);
    });
  const side = [preferred, -preferred].find((sign) => inside(sign * step) && inside(2 * sign * step));
  if (side === undefined) return undefined;
  const width = 2 * side * step;
  return {
    samples: [
      [side * step, 4 / width],
      [2 * side * step, -1 / width],
    ],
    atX: -3 / width,
  };
}

/** +1 or −1 along the direction: the side the forward Jacobian's probes took, so the measurement sees what they saw. */
function probeSide(box: VariableBound[], x: number[], direction: number[]): number {
  const agreement = direction.reduce((total, entry, k) => total + entry * Math.sign(scipyStep(x[k] ?? 0, box[k] ?? OPEN_BOUND)), 0);
  return agreement < 0 ? -1 : 1;
}

/** g's slope for one LAMBDA row along a unit direction, measured by `stencilFor`'s difference; undefined where g fails,
 *  the box leaves no room or the budget cannot spare the calls. */
function slopeAlong(search: Search, at: Iterate, row: RowAt, direction: number[]): MeasuredSlope | undefined {
  const { problem } = search;
  const step = SECOND_ORDER_STEP * Math.max(1, largest(at.x.filter((_, k) => (direction[k] ?? 0) !== 0)));
  const stencil = stencilFor(problem.box, at.x, direction, step, probeSide(problem.box, at.x, direction));
  if (!stencil || search.evaluations + stencil.samples.length + pointCost(problem) + jacobianCost(problem) > problem.evaluations) return undefined;
  const linear = (row.equality ? problem.constraints.linearEqualities : problem.constraints.linearInequalities).coefficients.length;
  const atX = (row.equality ? at.values.equality : at.values.inequality)[row.index] ?? Number.NaN;
  const terms = stencil.samples.map(([offset, weight]) => {
    const values = lambdaAt(
      search,
      row.equality ? "equalities" : "inequalities",
      at.x.map((entry, k) => entry + offset * (direction[k] ?? 0)),
    );
    return isSpreadsheetErrorValue(values) ? Number.NaN : weight * (values[row.index - linear] ?? Number.NaN);
  });
  const allTerms = [stencil.atX * atX, ...terms];
  const slope = allTerms.reduce((total, term) => total + term, 0);
  const rounding = allTerms.reduce((total, term) => total + Number.EPSILON * Math.abs(term), 0);
  return Number.isFinite(slope) ? { slope, rounding } : undefined;
}

/** The next state along the step, B updated by damped BFGS; Missed when the search takes no point. */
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
  return { next: { at: next, curvature: updatedCurvature(state.curvature, s, y), penalties, updates: state.updates + 1, settled } };
}

/** d is no descent direction (Kraft resets B there). A feasible point where Kraft's tests hold is the answer.
 *  Otherwise B starts afresh; with B the identity, a feasible point is unconverged (#NUM!) and an infeasible one is
 *  restored. */
function stalled(search: Search, state: State, step: Step, feasible: boolean): Outcome {
  if (feasible && kraftHolds(state, step)) return { done: true };
  if (state.updates > 0) return { next: afresh(state) };
  return feasible ? { done: false } : restoredOrUnmet(search, state);
}

const squaredMiss = (values: Values): number =>
  values.inequality.reduce((total, value) => total + Math.max(value, 0) ** 2, 0) + values.equality.reduce((total, value) => total + value ** 2, 0);

const missesOf = (values: Values): number[] => [...values.inequality.map((value) => Math.max(value, 0)), ...values.equality.map(Math.abs)];
const largestMiss = (values: Values): number => missesOf(values).reduce((most, miss) => Math.max(most, miss), 0);
const scaledSquaredMiss = (values: Values, scale: number): number => missesOf(values).reduce((total, miss) => total + (miss / scale) ** 2, 0);

/** Whether the squared miss at `values` is below `factor` times the start's. Where the start's squares overflow and a
 *  constraint LAMBDA is given, both misses are divided by one common scale first, so a finite miss that falls reads as
 *  falling; with linear rows alone the comparison is as it was before LAMBDA rows existed. */
function missFalls(search: Search, values: Values, startValues: Values, start: number, factor: number): boolean {
  const { inequalities, equalities } = search.problem.constraints;
  const scale = Math.max(largestMiss(values), largestMiss(startValues));
  if (Number.isFinite(start) || (!inequalities && !equalities) || !Number.isFinite(scale)) return squaredMiss(values) < factor * start;
  return scaledSquaredMiss(values, scale) < factor * scaledSquaredMiss(startValues, scale);
}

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
    if (search.malformed) return null;
    const falls = !isSpreadsheetErrorValue(values) && missFalls(search, values, at.values, start, 1 - ARMIJO * share);
    misses.fell ||= falls;
    const value = falls ? objectiveAt(search, x) : Infinity;
    if (Number.isFinite(value) && !isSpreadsheetErrorValue(values)) return { x, value, values };
  }
  return misses.fell ? NUM_ERROR : null;
}

/** Restoration from an infeasible point; where it reaches no point, `unmet` decides. */
function restoredOrUnmet(search: Search, state: State): Outcome {
  const restoration = restored(search, state);
  return restoration && !isSpreadsheetErrorValue(restoration) ? restoration : unmet(search, restoration);
}

/** No way toward the rows from here: restoration from the search's retry origin, once; else `failure`, or #N/A. */
function unmet(search: Search, failure: Outcome | null): Outcome {
  const origin = search.retryOrigin;
  if (!origin) return failure ?? NA_ERROR;
  search.retryOrigin = null;
  const retried = restored(search, origin);
  if (!retried || isSpreadsheetErrorValue(retried) || !("next" in retried)) return failure ?? retried ?? NA_ERROR;
  return { next: nearestCrossing(search, origin, retried.next) };
}

/** The point nearest `origin`, among halvings of the way to `reached`, that still meets the rows with f finite:
 *  restoration's linearisation can carry the retry far past a row's crossing, where f may be higher. */
function nearestCrossing(search: Search, origin: State, reached: State): State {
  const way = reached.at.x.map((entry, k) => entry - (origin.at.x[k] ?? 0));
  const nearest: { found: { x: number[]; value: number; values: Values } | null } = { found: null };
  SHARES.slice(1).every((share) => {
    if (!affordsTrial(search)) return false;
    const x = origin.at.x.map((entry, k) => entry + share * (way[k] ?? 0));
    const values = valuesAt(search, x);
    if (isSpreadsheetErrorValue(values) || search.malformed || totalMiss(values) >= ACCURACY) return false;
    const value = objectiveAt(search, x);
    if (Number.isFinite(value)) nearest.found = { x, value, values };
    return Number.isFinite(value);
  });
  if (!nearest.found) return reached;
  const at = iterateAt(search, nearest.found.x, nearest.found.value, nearest.found.values);
  return isSpreadsheetErrorValue(at) ? reached : { ...reached, at };
}

/** A step toward the constraints from an infeasible point: Gauss–Newton's, the miss falling by Armijo's share. Null when
 *  no share of the step lowers the miss enough. */
function restored(search: Search, state: State): Outcome | null {
  const { at } = state;
  const d = restorationStep(at.linearised, shiftedBox(search.problem.box, at.x));
  const found = d ? restoredPoint(search, at, d) : null;
  if (!found || isSpreadsheetErrorValue(found)) return found;
  const next = iterateAt(search, found.x, found.value, found.values);
  return isSpreadsheetErrorValue(next) ? next : { next: { ...state, at: next, settled: false, pastLeftOut: false } };
}

/** The first iterate: f first, so that its error at the start is the answer before a constraint's; #VALUE! once a
 *  constraint LAMBDA answers anything but numbers. */
function firstIterate(search: Search, x: number[]): Read<Iterate> {
  const value = objectiveAt(search, x);
  const values = valuesAt(search, x);
  if (search.malformed) return VALUE_ERROR;
  if (isSpreadsheetErrorValue(values)) return values;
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
