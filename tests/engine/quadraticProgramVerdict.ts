// Judges a QUADPROG answer against the program's exact optimum (quadraticProgramExact.ts): each row met within the
// rounding of the whole answer, and Q·x and the objective at x within what that rounding moves them of an exact
// optimum's: residuals, not a distance to the optimal set. Residuals and allowances are both exact fractions.

import assert from "node:assert/strict";
import { CLOSE_SHARE } from "./quadraticProgramChecks.ts";
import type { QuadraticProgramSpec } from "../../src/engine/functions/quadratic-program-math.ts";
import { isPositiveSemidefinite } from "./exactSemidefinite.ts";
import { absolute, atMostRational, minus, plus, rationalOf, times, type Rational } from "./exactRational.ts";
import { constraintRows, exactDot, exactObjective, exactOptimum, isExactlyInfeasible, type ConstraintRow } from "./quadraticProgramExact.ts";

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

/** The error each entry of x may carry: CLOSE_SHARE × max_j |x_j|, exactly. */
const entryErrorOf = (x: readonly number[]): Rational => exactEntryErrorOf(x.map(rationalOf));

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
export function objectiveAllowance(problem: QuadraticProgramSpec, x: readonly number[]): Rational {
  const exactX = x.map(rationalOf);
  const gradient = problem.q.map((row, i) => plus(exactDot(row, exactX), rationalOf(problem.c[i] ?? 0)));
  const entryError = entryErrorOf(x);
  const curvature = coefficientSum(problem.q.flat());
  return plus(times(entryError, absoluteSum(gradient)), times(HALF, times(curvature, times(entryError, entryError))));
}

/** The entries of Q·x off Q·x* by more than Σ_j|Q_ij| × the entry error, as messages. Q·x is the same at every
 *  optimum of a convex program (f is level between two, so Q is 0 along their difference), so this holds x to the
 *  optimal set's curved directions, where f(x) − f* is only second order in x's error. */
export function curvatureFaults(problem: QuadraticProgramSpec, x: readonly number[], optimum: readonly Rational[]): string[] {
  const exactX = x.map(rationalOf);
  const entryError = entryErrorOf(x);
  return problem.q.flatMap((row, i) => {
    const gap = absolute(minus(exactDot(row, exactX), exactDot(row, optimum)));
    const allowed = times(coefficientSum(row), entryError);
    return atMostRational(gap, allowed) ? [] : [`(Q·x)${i} off the optimum's by ${toDouble(gap)}, allowed ${toDouble(allowed)}`];
  });
}

/** The rows QUADPROG's answer nearly meets: the likely active set. */
const nearlyActive = (rows: readonly ConstraintRow[], x: readonly number[]): number[] => {
  const exactX = x.map(rationalOf);
  const largest = Math.max(1, ...x.map(Math.abs));
  return rows.flatMap((row, at) => {
    const slack = absolute(minus(exactDot(row.normal, exactX), rationalOf(row.rhs)));
    const size = Math.max(1, toDouble(coefficientSum(row.normal)) * largest);
    return atMostRational(slack, rationalOf(NEARLY_ACTIVE_SHARE * size)) ? [at] : [];
  });
};

/** Whether f(x) is within objectiveAllowance of the exact optimal value; a message when not. */
export function objectiveFaults(problem: QuadraticProgramSpec, x: readonly number[], optimum: readonly Rational[]): string[] {
  const gap = absolute(minus(exactObjective(problem, x.map(rationalOf)), exactObjective(problem, optimum)));
  const allowed = objectiveAllowance(problem, x);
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

/** Every way the answer x falls short of the program's exact optimum; empty when it is the optimum up to rounding. */
export function answerFaults(problem: QuadraticProgramSpec, x: readonly number[]): string[] {
  const rows = constraintRows(problem);
  const optimum = exactOptimum(problem, nearlyActive(rows, x));
  if (optimum === null) return ["no active set certifies an optimum"];
  return faultsAgainst(problem, rows, x, optimum);
}

/** The faults of x against a certified optimum: rows, Q·x and the objective. */
const faultsAgainst = (problem: QuadraticProgramSpec, rows: readonly ConstraintRow[], x: readonly number[], optimum: readonly Rational[]): string[] => [
  ...feasibilityFaults(rows, x),
  ...curvatureFaults(problem, x, optimum),
  ...objectiveFaults(problem, x, optimum),
];

/** Fails, naming each fault, unless x is the program's exact optimum up to rounding. */
export function checkAgainstExact(problem: QuadraticProgramSpec, x: readonly number[], label: string): void {
  const faults = answerFaults(problem, x);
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

/** QUADPROG's answer y to `scaled` judged against `scaled`'s own exact optimum, since rounded factors can move the
 *  optimum by more than the answer's rounding where rows chain. When `scaled` has no certified optimum, x = s·y need
 *  only meet `original`'s rows, mapped back exactly, and the caller's gap check judges the objective. */
export function rescaledAnswerFaults(
  original: QuadraticProgramSpec,
  scaled: QuadraticProgramSpec,
  y: readonly number[],
  variableScales: readonly number[],
): RescaledVerdict {
  const fallback = rescaledFallback(scaled);
  if (fallback === "none") return { faults: answerFaults(scaled, y), fallback };
  const x = y.map((value, j) => times(rationalOf(value), rationalOf(variableScales[j] ?? 1)));
  return { faults: exactFeasibilityFaults(constraintRows(original), x), fallback };
}
