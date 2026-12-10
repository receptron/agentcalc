/**
 * Nonlinear least squares by Levenberg–Marquardt, as scipy's curve_fit runs it by default (MINPACK's lmdif):
 * each step solves (JᵀJ + λ·diag(JᵀJ))·δ = −Jᵀr, a step that lowers the residual sum of squares is taken
 * and λ shrinks, one that does not is refused and λ grows. The Jacobian is taken by central differences.
 * The budget is a count of model evaluations, not time, so an answer never depends on the machine's load.
 */

import { unmetered, type WorkMeter } from "../../core/workMeter";
import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { dot, solveSystem } from "./linear-algebra-math";

/** The residuals (model less data) at some parameters, or null where the model is no finite number. */
export type ResidualsAt = (parameters: readonly number[]) => number[] | null;

export interface LeastSquaresFit {
  parameters: number[];
  residuals: number[];
  /** ∂rᵢ/∂pⱼ at the parameters, one column per parameter. */
  jacobian: number[][];
  evaluations: number;
}

// Model evaluations allowed per parameter (plus one): twice MINPACK's maxfev, as a central-difference Jacobian costs twice its one-sided one.
const EVALUATIONS_PER_PARAMETER = 400;
// Settled once a step moves every parameter by at most this share of its size, or lowers the sum by at most this share.
const STEP_TOLERANCE = 1e-10;
const SUM_TOLERANCE = 1e-15;
const FIRST_DAMPING = 1e-3;
const DAMPING_FACTOR = 2;
const MIN_DAMPING = 1e-12;
const MAX_DAMPING = 1e16;
// ε^(1/3): the central-difference step that balances rounding against the curve's third derivative.
const DIFFERENCE_SHARE = Math.cbrt(Number.EPSILON);

export const evaluationBudget = (parameterCount: number): number => EVALUATIONS_PER_PARAMETER * (parameterCount + 1);

interface Search {
  at: ResidualsAt;
  meter: WorkMeter;
  budget: number;
  evaluations: number;
}

interface Point {
  parameters: number[];
  residuals: number[];
  sum: number;
}

/** The residuals at `parameters`, counted against the budget; null once it is spent or where the model fails. */
function residualsOf(search: Search, parameters: number[]): number[] | null {
  if (search.evaluations >= search.budget) return null;
  search.evaluations += 1;
  search.meter(1);
  const residuals = search.at(parameters);
  return residuals && residuals.every(Number.isFinite) ? residuals : null;
}

function pointAt(search: Search, parameters: number[]): Point | null {
  const residuals = residualsOf(search, parameters);
  return residuals ? { parameters, residuals, sum: dot(residuals, residuals) } : null;
}

/** `parameters` with the jth moved by `change`. */
const moved = (parameters: readonly number[], j: number, change: number): number[] => parameters.map((value, index) => (index === j ? value + change : value));

/** One column of the Jacobian by central differences, the step a number the sum represents exactly; null where the model fails. */
function jacobianColumn(search: Search, parameters: readonly number[], j: number): number[] | null {
  const value = parameters[j] ?? 0;
  const step = value + DIFFERENCE_SHARE * (Math.abs(value) || 1) - value;
  const [ahead, behind] = [residualsOf(search, moved(parameters, j, step)), residualsOf(search, moved(parameters, j, -step))];
  if (!ahead || !behind) return null;
  return ahead.map((residual, row) => (residual - (behind[row] ?? 0)) / (2 * step));
}

function jacobianAt(search: Search, parameters: readonly number[]): number[][] | null {
  const columns = parameters.map((_, j) => jacobianColumn(search, parameters, j));
  return columns.every((column) => column !== null) ? columns.filter((column) => column !== null) : null;
}

/** JᵀJ and Jᵀr. */
const normalEquations = (jacobian: number[][], residuals: number[]): { normal: number[][]; gradient: number[] } => ({
  normal: jacobian.map((left) => jacobian.map((right) => dot(left, right))),
  gradient: jacobian.map((column) => dot(column, residuals)),
});

/** The damped step −(JᵀJ + λ·D)⁻¹·Jᵀr; null when the system is singular. */
function dampedStep(normal: number[][], gradient: number[], scale: readonly number[], damping: number): number[] | null {
  const damped = normal.map((row, i) => row.map((value, j) => (i === j ? value + damping * (scale[i] ?? 1) : value)));
  const solved = solveSystem(
    damped,
    gradient.map((value) => [-value]),
  );
  return isSpreadsheetErrorValue(solved) ? null : solved.map((row) => row[0] ?? 0);
}

/** Whether a step moves every parameter by at most STEP_TOLERANCE of its size. */
const isSmallStep = (step: readonly number[], parameters: readonly number[]): boolean =>
  step.every((change, j) => Math.abs(change) <= STEP_TOLERANCE * (Math.abs(parameters[j] ?? 0) + STEP_TOLERANCE));

/** The fall in the sum the linearised model promises for `step`: −2·Jᵀr·δ − δᵀJᵀJδ. */
const promisedFall = (normal: number[][], gradient: number[], step: number[]): number =>
  -2 * dot(gradient, step) -
  dot(
    step,
    normal.map((row) => dot(row, step)),
  );

/** Whether even the least damping promises no real fall: a step held short by damping in a narrow valley is no minimum. */
function isFlatAt(sum: number, normal: number[][], gradient: number[], scale: readonly number[]): boolean {
  const freest = dampedStep(normal, gradient, scale, MIN_DAMPING);
  return freest === null || promisedFall(normal, gradient, freest) <= SUM_TOLERANCE * sum;
}

/** Nielsen's damping after a step taken with the fall it gave over the fall promised: less damping the better the model held. */
const easedDamping = (damping: number, ratio: number): number => Math.max(damping * Math.max(1 / 3, 1 - (2 * ratio - 1) ** 3), MIN_DAMPING);

/** The search's place: the point, the damping λ and the factor it next grows by, and D, the largest diagonal of JᵀJ yet (MINPACK's scaling). */
interface Walk {
  point: Point;
  damping: number;
  growth: number;
  scale: number[];
}

/** What one iteration did: moved to a lower sum (settled there or not), settled where it stands, or could not go on. */
type Outcome = { kind: "moved"; walk: Walk; settled: boolean } | { kind: "settled" } | { kind: "failed" };

/** Tries damped steps from the walk's point, λ growing on each refusal, until one lowers the sum or one too small to matter does not. */
function dampedMove(search: Search, walk: Walk, normal: number[][], gradient: number[]): Outcome {
  const { point, scale } = walk;
  const refused = (damping: number, growth: number): Outcome => attempt(damping * growth, growth * DAMPING_FACTOR);
  const attempt = (damping: number, growth: number): Outcome => {
    if (damping > MAX_DAMPING || search.evaluations >= search.budget) return { kind: "failed" };
    const step = dampedStep(normal, gradient, scale, damping);
    if (step === null) return refused(damping, growth);
    const small = isSmallStep(step, point.parameters);
    const next = pointAt(
      search,
      point.parameters.map((value, j) => value + (step[j] ?? 0)),
    );
    if (next === null || !(next.sum < point.sum)) return small ? { kind: "settled" } : refused(damping, growth);
    const ratio = (point.sum - next.sum) / promisedFall(normal, gradient, step);
    // A small step is still taken when it lowers the sum: on exact data it is the last one to the rounding floor.
    const settled = (small || point.sum - next.sum <= SUM_TOLERANCE * point.sum) && isFlatAt(point.sum, normal, gradient, scale);
    return { kind: "moved", walk: { point: next, damping: easedDamping(damping, ratio), growth: DAMPING_FACTOR, scale }, settled };
  };
  return attempt(walk.damping, walk.growth);
}

/** One iteration: the Jacobian at the walk's point, D widened by it, and a damped move. */
function iteration(search: Search, walk: Walk): Outcome {
  const jacobian = jacobianAt(search, walk.point.parameters);
  if (jacobian === null) return { kind: "failed" };
  const { normal, gradient } = normalEquations(jacobian, walk.point.residuals);
  const scale = walk.scale.map((largest, j) => Math.max(largest, normal[j]?.[j] ?? 0, Number.MIN_VALUE));
  return dampedMove(search, { ...walk, scale }, normal, gradient);
}

/** Iterates from `start` until a step settles (the point it settles at), or the budget runs out (null). */
function iterate(search: Search, start: Point): Point | null {
  const state: { walk: Walk } = { walk: { point: start, damping: FIRST_DAMPING, growth: DAMPING_FACTOR, scale: start.parameters.map(() => 0) } };
  while (state.walk.point.sum > 0) {
    const outcome = iteration(search, state.walk);
    if (outcome.kind === "failed") return null;
    if (outcome.kind === "settled") return state.walk.point;
    state.walk = outcome.walk;
    if (outcome.settled) return state.walk.point;
  }
  return state.walk.point;
}

/** The least-squares parameters from `start`, with the residuals and the Jacobian there; #NUM! when the model
 *  fails at the start, or the search does not settle within the budget. */
export function leastSquares(at: ResidualsAt, start: readonly number[], meter: WorkMeter = unmetered): LeastSquaresFit | SpreadsheetError {
  const total = evaluationBudget(start.length);
  // The Jacobian at the answer, which the standard errors need, is kept out of the search's share.
  const search: Search = { at, meter, budget: total - 2 * start.length, evaluations: 0 };
  const first = pointAt(search, [...start]);
  const final = first && iterate(search, first);
  search.budget = total;
  const jacobian = final && jacobianAt(search, final.parameters);
  if (!final || !jacobian) return NUM_ERROR;
  return { parameters: final.parameters, residuals: final.residuals, jacobian, evaluations: search.evaluations };
}
