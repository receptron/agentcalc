// Judges a QUADPROG answer against the program's exact optimum (quadraticProgramExact.ts): each row met within the
// rounding of the whole answer, and Q·x and the objective at x within what that rounding moves them of an exact
// optimum's (for a generated program failing that, the optimum x's own row misses move it to, rowRoundedOptimum):
// residuals, not a distance to the optimal set. Residuals and allowances are both exact fractions.

import assert from "node:assert/strict";
import { CLOSE_SHARE } from "./quadraticProgramChecks.ts";
import type { QuadraticProgramSpec } from "../../src/engine/functions/quadratic-program-math.ts";
import { isPositiveSemidefinite } from "./exactSemidefinite.ts";
import { absolute, atMostRational, minus, plus, rationalOf, times, type Rational } from "./exactRational.ts";
import {
  certifiedOptimum,
  constraintRows,
  exactDot,
  exactObjective,
  isExactlyInfeasible,
  shiftedOptimum,
  type CertifiedOptimum,
  type ConstraintRow,
} from "./quadraticProgramExact.ts";

// Rows within this share of their size at x are tried first as the optimum's active set: a search, not a verdict.
const NEARLY_ACTIVE_SHARE = 1e-6;
// Below the largest double's bit length, so a fraction's parts convert to finite doubles.
const DOUBLE_BITS = 1000;

const ZERO: Rational = { numerator: 0n, denominator: 1n };
const HALF: Rational = { numerator: 1n, denominator: 2n };

/** Σ|values|, exactly. */
const absoluteSum = (values: readonly Rational[]): Rational => values.reduce((sum, value) => plus(sum, absolute(value)), ZERO);

const coefficientSum = (normal: readonly number[]): Rational => absoluteSum(normal.map(rationalOf));

/** The error each entry of an exact x may carry: CLOSE_SHARE × max_j |x_j|. */
const exactEntryErrorOf = (x: readonly Rational[]): Rational =>
  times(
    rationalOf(CLOSE_SHARE),
    x.map(absolute).reduce((largest, value) => (atMostRational(value, largest) ? largest : value), ZERO),
  );

/** CLOSE_SHARE of the row's own terms at x, Σ|a_k·x_k| + |b|: the miss a backward-stable answer leaves on it. Unlike
 *  the feasibility allowance it counts no other entry's size, which would excuse a slack row beside a large one. */
const ownTermsAllowance = (row: ConstraintRow, x: readonly Rational[]): Rational =>
  times(rationalOf(CLOSE_SHARE), plus(absoluteSum(row.normal.map((value, k) => times(rationalOf(value), x[k] ?? ZERO))), absolute(rationalOf(row.rhs))));

/** How far the row is from met at x, exactly: past b for an inequality (≤ 0 when met), |a·x − b| for an equality. */
function exactMiss(row: ConstraintRow, x: readonly Rational[]): Rational {
  const gap = minus(exactDot(row.normal, x), rationalOf(row.rhs));
  return row.isEquality ? absolute(gap) : gap;
}

/** The rows the exact x misses by more than their allowance, as messages: Σ|a_k| × CLOSE_SHARE × max_j |x_j|, the row's
 *  size against the whole answer. A row's own terms at x would miss the rounding of 0 that a solve carries into an entry
 *  from x's other entries. A met row's |b| is at most this. */
export function exactFeasibilityFaults(rows: readonly ConstraintRow[], x: readonly Rational[]): string[] {
  const entryError = exactEntryErrorOf(x);
  return rows.flatMap((row, at) => {
    const allowed = times(coefficientSum(row.normal), entryError);
    return atMostRational(exactMiss(row, x), allowed) ? [] : [`row ${at} ${JSON.stringify(row)} missed by more than ${toDouble(allowed)}`];
  });
}

/** The rows x misses by more than their allowance, as messages. */
export const feasibilityFaults = (rows: readonly ConstraintRow[], x: readonly number[]): string[] => exactFeasibilityFaults(rows, x.map(rationalOf));

/** How far f(x) may sit from the optimal value when each entry of x is off by up to the entry error e: e × |∇f(x)|₁,
 *  plus ½·Σ|Q_ij| × e². The gradient is summed exactly, so large terms that cancel in it do not widen the allowance
 *  as a share of the objective's own terms would. */
export function objectiveAllowance(problem: QuadraticProgramSpec, exactX: readonly Rational[]): Rational {
  const gradient = problem.q.map((row, i) => plus(exactDot(row, exactX), rationalOf(problem.c[i] ?? 0)));
  const entryError = exactEntryErrorOf(exactX);
  const curvature = coefficientSum(problem.q.flat());
  return plus(times(entryError, absoluteSum(gradient)), times(HALF, times(curvature, times(entryError, entryError))));
}

/** The entries of Q·x off Q·x* by more than Σ_j|Q_ij| × the entry error plus CLOSE_SHARE × max_k |c_k|, as messages.
 *  Q·x is the same at every optimum of a convex program (f is level between two, so Q is 0 along their difference),
 *  so this holds x to the optimal set's curved directions, where f(x) − f* is only second order in x's error. A solve
 *  balances Q·x against −c only to the rounding of the gradient, and its projections carry every entry's rounding into
 *  each: at an optimum of 0 the entry error alone would ask Q·x for digits no rounded step can give. */
export function curvatureFaults(problem: QuadraticProgramSpec, exactX: readonly Rational[], optimum: readonly Rational[]): string[] {
  const entryError = exactEntryErrorOf(exactX);
  const linearRounding = exactEntryErrorOf(problem.c.map(rationalOf));
  return problem.q.flatMap((row, i) => {
    const gap = absolute(minus(exactDot(row, exactX), exactDot(row, optimum)));
    const allowed = plus(times(coefficientSum(row), entryError), linearRounding);
    return atMostRational(gap, allowed) ? [] : [`(Q·x)${i} off the optimum's by ${toDouble(gap)}, allowed ${toDouble(allowed)}`];
  });
}

/** The rows QUADPROG's answer nearly meets: the likely active set. */
const nearlyActive = (rows: readonly ConstraintRow[], exactX: readonly Rational[]): number[] => {
  const largest = Math.max(1, ...exactX.map((value) => Math.abs(toDouble(value))));
  return rows.flatMap((row, at) => {
    const slack = absolute(minus(exactDot(row.normal, exactX), rationalOf(row.rhs)));
    const size = Math.max(1, toDouble(coefficientSum(row.normal)) * largest);
    return atMostRational(slack, rationalOf(NEARLY_ACTIVE_SHARE * size)) ? [at] : [];
  });
};

/** How far below the optimal value x's actual row misses can carry f: Σ|μ_i| × x's miss of active row i (|a·x − b|
 *  for an equality, the excess past b for an inequality). For a convex program f(x) − f* = −Σ μ_i·(a_i·x − b_i) +
 *  ½(x − x*)ᵀQ(x − x*), so a large multiplier turns a row miss within its allowance into a deficit the entry-error
 *  allowance does not cover. */
export function rowDeficitAllowance(rows: readonly ConstraintRow[], optimum: CertifiedOptimum, exactX: readonly Rational[]): Rational {
  return optimum.active.reduce((sum, rowAt, at) => {
    const row = rows[rowAt];
    if (row === undefined) return sum;
    const miss = exactMiss(row, exactX);
    return atMostRational(miss, ZERO) ? sum : plus(sum, times(absolute(optimum.mu[at] ?? ZERO), miss));
  }, ZERO);
}

/** Whether f(x) is within objectiveAllowance of the exact optimal value, plus `deficit` where f(x) is below it; a
 *  message when not. */
export function objectiveFaults(problem: QuadraticProgramSpec, exactX: readonly Rational[], optimum: readonly Rational[], deficit: Rational = ZERO): string[] {
  const difference = minus(exactObjective(problem, exactX), exactObjective(problem, optimum));
  const gap = absolute(difference);
  const isBelow = !atMostRational(ZERO, difference);
  const allowed = isBelow ? plus(objectiveAllowance(problem, exactX), deficit) : objectiveAllowance(problem, exactX);
  return atMostRational(gap, allowed)
    ? []
    : [`objective ${toDouble(gap)} from the optimum ${toDouble(exactObjective(problem, optimum))}, allowed ${toDouble(allowed)}`];
}

/** A fraction's nearest-ish double, for messages and the search's sizes. */
export function toDouble(value: Rational): number {
  const bits = (integer: bigint): number => (integer < 0n ? -integer : integer).toString(2).length;
  const shift = BigInt(Math.max(0, bits(value.numerator) - DOUBLE_BITS, bits(value.denominator) - DOUBLE_BITS));
  return Number(value.numerator >> shift) / Number(value.denominator >> shift);
}

/** Which checks a verdict makes: every one, or rows and objective alone where Q·x, a forward error, is out of reach;
 *  the latter with the row deficit (rowDeficitAllowance) allowed below the optimum, for a rescaled program. */
export type VerdictChecks =
  "rows, Q·x and objective" | "rows, Q·x and objective, else of the row-rounded optimum" | "rows and objective" | "rows and objective, row deficit allowed";

/** The checks a generated program of small integer rows is held to: the plain checks, or failing them, the same with Q·x
 *  and the objective against rowRoundedOptimum, which can be the stricter where a move leaves a direction free.
 *  The plain checks stay the default, as a hand program's row of tiny coefficient can hide a whole step in a
 *  rounding-sized slack, which the moved reference would accept. */
export const GENERATED_CHECKS: VerdictChecks = "rows, Q·x and objective, else of the row-rounded optimum";

/** Whether row `at` of constraintRows is a box side, which QUADPROG meets exactly (docs/functions.md), so it never moves. */
const isBoxSide = (problem: QuadraticProgramSpec, rows: readonly ConstraintRow[], at: number): boolean =>
  at >= problem.inequalities.coefficients.length && at < rows.length - problem.equalities.coefficients.length;

/** The optimum Q·x and the objective are held to: `optimum`'s active set with each active row's right side moved to
 *  its value at x, when every move is within ownTermsAllowance and the moved program certifies; else `optimum`.
 *  A backward-stable answer meets its rows only to rounding, and where they fix x through an ill-conditioned system
 *  that rounding moves x far past its entry error (QUADPROG_SEED=925807). */
export function rowRoundedOptimum(
  problem: QuadraticProgramSpec,
  rows: readonly ConstraintRow[],
  optimum: CertifiedOptimum,
  exactX: readonly Rational[],
): CertifiedOptimum {
  const moves = optimum.active.flatMap((at) => {
    const row = rows[at];
    const allowed = row === undefined || isBoxSide(problem, rows, at) ? ZERO : ownTermsAllowance(row, exactX);
    return row === undefined ? [] : [{ shift: minus(exactDot(row.normal, exactX), rationalOf(row.rhs)), allowed }];
  });
  const withinRounding = moves.length === optimum.active.length && moves.every(({ shift, allowed }) => atMostRational(absolute(shift), allowed));
  return (
    (withinRounding
      ? shiftedOptimum(
          problem,
          optimum,
          moves.map(({ shift }) => shift),
        )
      : null) ?? optimum
  );
}

/** Every way the exact x falls short of the program's exact optimum under `checks`; empty when it is the optimum up
 *  to rounding. */
export function exactAnswerFaults(problem: QuadraticProgramSpec, exactX: readonly Rational[], checks: VerdictChecks = "rows, Q·x and objective"): string[] {
  if (checks === GENERATED_CHECKS) return exactAnswerFaults(problem, exactX).length === 0 ? [] : rowRoundedFaults(problem, exactX);
  const rows = constraintRows(problem);
  const optimum = certifiedOptimum(problem, nearlyActive(rows, exactX));
  if (optimum === null) return ["no active set certifies an optimum"];
  const curvature = checks === "rows, Q·x and objective" ? curvatureFaults(problem, exactX, optimum.x) : [];
  const objective =
    checks === "rows and objective, row deficit allowed" ? deficitObjectiveFaults(problem, rows, optimum, exactX) : objectiveFaults(problem, exactX, optimum.x);
  return [...exactFeasibilityFaults(rows, exactX), ...curvature, ...objective];
}

/** The plain checks' faults with Q·x and the objective held to rowRoundedOptimum. */
function rowRoundedFaults(problem: QuadraticProgramSpec, exactX: readonly Rational[]): string[] {
  const rows = constraintRows(problem);
  const certified = certifiedOptimum(problem, nearlyActive(rows, exactX));
  if (certified === null) return ["no active set certifies an optimum"];
  const optimum = rowRoundedOptimum(problem, rows, certified, exactX);
  return [...exactFeasibilityFaults(rows, exactX), ...curvatureFaults(problem, exactX, optimum.x), ...objectiveFaults(problem, exactX, optimum.x)];
}

/** Σ μᵢ·(bᵢ − aᵢ·x) over the certified active inequalities (bounds included) x leaves slack: f's rise from leaving
 *  them, which a descent along a direction no row constrains can offset. */
function activeSlackCost(rows: readonly ConstraintRow[], optimum: CertifiedOptimum, exactX: readonly Rational[]): Rational {
  return optimum.active.reduce((sum, rowAt, at) => {
    const row = rows[rowAt];
    if (row === undefined || row.isEquality) return sum;
    const slack = minus(rationalOf(row.rhs), exactDot(row.normal, exactX));
    return atMostRational(slack, ZERO) ? sum : plus(sum, times(optimum.mu[at] ?? ZERO, slack));
  }, ZERO);
}

/** The part of f(x) − f* the rows' misses do not account for: ½·dᵀQd for d = x − x*, plus the active slack cost; as a
 *  message when it exceeds objectiveAllowance. For a convex program f(x) − f* = −Σ μᵢ(aᵢ·x − bᵢ) + ½·dᵀQd. */
export function unexplainedFaults(
  problem: QuadraticProgramSpec,
  rows: readonly ConstraintRow[],
  optimum: CertifiedOptimum,
  exactX: readonly Rational[],
): string[] {
  const d = exactX.map((value, i) => minus(value, optimum.x[i] ?? ZERO));
  const remainder = times(
    HALF,
    d.reduce((sum, value, i) => plus(sum, times(value, exactDot(problem.q[i] ?? [], d))), ZERO),
  );
  const unexplained = plus(remainder, activeSlackCost(rows, optimum, exactX));
  const allowed = objectiveAllowance(problem, exactX);
  return atMostRational(unexplained, allowed) ? [] : [`unexplained objective change ${toDouble(unexplained)}, allowed ${toDouble(allowed)}`];
}

/** objectiveFaults, where the row deficit may cover f below the optimum only when the unexplained change fits the
 *  objective allowance: the deficit bounds every point below the optimum, so alone it would also pass a descent along
 *  a direction no row constrains. */
function deficitObjectiveFaults(
  problem: QuadraticProgramSpec,
  rows: readonly ConstraintRow[],
  optimum: CertifiedOptimum,
  exactX: readonly Rational[],
): string[] {
  const plain = objectiveFaults(problem, exactX, optimum.x);
  if (plain.length === 0) return [];
  const rescued = objectiveFaults(problem, exactX, optimum.x, rowDeficitAllowance(rows, optimum, exactX));
  const unexplained = unexplainedFaults(problem, rows, optimum, exactX);
  return rescued.length === 0 && unexplained.length === 0 ? [] : [...plain, ...unexplained];
}

/** Every way the answer x falls short of the program's exact optimum; empty when it is the optimum up to rounding. */
export const answerFaults = (problem: QuadraticProgramSpec, x: readonly number[], checks?: VerdictChecks): string[] =>
  exactAnswerFaults(problem, x.map(rationalOf), checks);

/** Fails, naming each fault, unless x is the program's exact optimum up to rounding. */
export function checkAgainstExact(problem: QuadraticProgramSpec, x: readonly number[], label: string, checks?: VerdictChecks): void {
  const faults = answerFaults(problem, x, checks);
  assert.deepEqual(faults, [], `${label} at x ${JSON.stringify(x)}`);
}

/** Why a rescaled program has no exact optimum to judge by: none when it has one. */
export type RescaledFallback = "none" | "infeasible" | "indefinite";

/** The verdict on an answer to a rescaled program, and why it fell back to the original's rows, if it did. */
export interface RescaledVerdict {
  faults: string[];
  fallback: RescaledFallback;
}

/** Why `scaled` has no certified optimum: its rounded rows are exactly infeasible, or its rounded Q is not positive
 *  semidefinite, so it is not convex and a KKT point need not be its optimum. */
export function rescaledFallback(scaled: QuadraticProgramSpec): RescaledFallback {
  if (isExactlyInfeasible(scaled)) return "infeasible";
  return isPositiveSemidefinite(scaled.q) ? "none" : "indefinite";
}

/** y = QUADPROG's answer to the rescaled program, mapped back to x = s·y in fractions. */
export const mappedBack = (y: readonly number[], variableScales: readonly number[]): Rational[] =>
  y.map((value, j) => times(rationalOf(value), rationalOf(variableScales[j] ?? 1)));

// Rescaling by up to 1e±12 can leave the KKT system so ill-conditioned that a backward-stable answer's forward error
// exceeds Q·x's allowance (QUADPROG_SCALE_SEED=214008), so a rescaled answer is held to rows and objective.
const RESCALED_CHECKS: VerdictChecks = "rows and objective";
// At a vertex of large multipliers, the rescaled program's actual row misses, within their allowance, carry f below
// its optimum past the entry-error allowance (QUADPROG_SCALE_SEED=814020).
const RESCALED_OWN_CHECKS: VerdictChecks = "rows and objective, row deficit allowed";

/** QUADPROG's answer y to `scaled`, accepted when its rows and objective match `scaled`'s exact optimum or x = s·y's
 *  match `original`'s: rounded factors move the optimum where rows chain (then only the first holds) or meet at a degenerate
 *  vertex (then only the second). When `scaled` has no certified optimum, x need only meet `original`'s rows, and the
 *  caller's gap check judges the objective. */
export function rescaledAnswerFaults(
  original: QuadraticProgramSpec,
  scaled: QuadraticProgramSpec,
  y: readonly number[],
  variableScales: readonly number[],
): RescaledVerdict {
  const fallback = rescaledFallback(scaled);
  const x = mappedBack(y, variableScales);
  if (fallback !== "none") return { faults: exactFeasibilityFaults(constraintRows(original), x), fallback };
  const rescaledFaults = exactAnswerFaults(scaled, y.map(rationalOf), RESCALED_OWN_CHECKS);
  if (rescaledFaults.length === 0) return { faults: [], fallback };
  const originalFaults = exactAnswerFaults(original, x, RESCALED_CHECKS);
  if (originalFaults.length === 0) return { faults: [], fallback };
  return { faults: [...rescaledFaults.map((fault) => `rescaled: ${fault}`), ...originalFaults.map((fault) => `original: ${fault}`)], fallback };
}
