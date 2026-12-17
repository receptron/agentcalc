// Judges a QUADPROG answer against the program's exact optimum (quadraticProgramExact.ts): each row met within the
// rounding of the whole answer, and Q·x and the objective at x within what that rounding moves them of an exact
// optimum's: residuals, not a distance to the optimal set.

import assert from "node:assert/strict";
import { CLOSE_SHARE } from "./quadraticProgramChecks.ts";
import type { QuadraticProgramSpec } from "../../src/engine/functions/quadratic-program-math.ts";
import { absolute, atMostRational, minus, plus, rationalOf, type Rational } from "./exactRational.ts";
import { constraintRows, exactDot, exactObjective, exactOptimum, type ConstraintRow } from "./quadraticProgramExact.ts";

// Rows within this share of their size at x are tried first as the optimum's active set: a search, not a verdict.
const NEARLY_ACTIVE_SHARE = 1e-6;
// Below the largest double's bit length, so a fraction's parts convert to finite doubles.
const DOUBLE_BITS = 1000;

const largestEntry = (x: readonly number[]): number => Math.max(0, ...x.map(Math.abs));

const coefficientSum = (normal: readonly number[]): number => normal.reduce((sum, value) => sum + Math.abs(value), 0);

/** A row's size against the whole answer: Σ|a_k| × max_j |x_j|. A row's own terms at x would miss the rounding of 0
 *  that a solve carries into an entry from x's other entries. A met row's |b| is at most this, so it adds nothing. */
export const rowSize = (row: ConstraintRow, x: readonly number[]): number => coefficientSum(row.normal) * largestEntry(x);

/** How far the row is from met at x, exactly: past b for an inequality (≤ 0 when met), |a·x − b| for an equality. */
function exactMiss(row: ConstraintRow, x: readonly Rational[]): Rational {
  const gap = minus(exactDot(row.normal, x), rationalOf(row.rhs));
  return row.isEquality ? absolute(gap) : gap;
}

/** The rows x misses by more than CLOSE_SHARE of their size, as messages. */
export function feasibilityFaults(rows: readonly ConstraintRow[], x: readonly number[]): string[] {
  const exactX = x.map(rationalOf);
  return rows.flatMap((row, at) => {
    const allowed = CLOSE_SHARE * rowSize(row, x);
    return atMostRational(exactMiss(row, exactX), rationalOf(allowed)) ? [] : [`row ${at} ${JSON.stringify(row)} missed by more than ${allowed}`];
  });
}

/** How far f(x) may sit from the optimal value when each entry of x is off by up to CLOSE_SHARE × max_j |x_j|:
 *  |∇f(x)|₁ of that, plus the curvature's ½·Σ|Q_ij| of its square. The gradient is summed exactly, so large terms
 *  that cancel in it do not widen the allowance as a share of the objective's own terms would. */
export function objectiveAllowance(problem: QuadraticProgramSpec, x: readonly number[]): number {
  const exactX = x.map(rationalOf);
  const gradientSize = problem.q.reduce((sum, row, i) => sum + Math.abs(toDouble(plus(exactDot(row, exactX), rationalOf(problem.c[i] ?? 0)))), 0);
  const entryError = CLOSE_SHARE * largestEntry(x);
  const curvature = problem.q.flat().reduce((sum, value) => sum + Math.abs(value), 0);
  return entryError * gradientSize + (curvature * entryError * entryError) / 2;
}

/** The entries of Q·x off Q·x* by more than Σ_j|Q_ij| × CLOSE_SHARE × max_j|x_j|, as messages. Q·x is the same at
 *  every optimum of a convex program (f is level between two, so Q is 0 along their difference), so this holds x to
 *  the optimal set's curved directions, where f(x) − f* is only second order in x's error. */
export function curvatureFaults(problem: QuadraticProgramSpec, x: readonly number[], optimum: readonly Rational[]): string[] {
  const exactX = x.map(rationalOf);
  const entryError = CLOSE_SHARE * largestEntry(x);
  return problem.q.flatMap((row, i) => {
    const gap = absolute(minus(exactDot(row, exactX), exactDot(row, optimum)));
    const allowed = coefficientSum(row) * entryError;
    return atMostRational(gap, rationalOf(allowed)) ? [] : [`(Q·x)${i} off the optimum's by ${toDouble(gap)}, allowed ${allowed}`];
  });
}

/** The rows QUADPROG's answer nearly meets: the likely active set. */
const nearlyActive = (rows: readonly ConstraintRow[], x: readonly number[]): number[] => {
  const exactX = x.map(rationalOf);
  return rows.flatMap((row, at) => {
    const slack = absolute(minus(exactDot(row.normal, exactX), rationalOf(row.rhs)));
    return atMostRational(slack, rationalOf(NEARLY_ACTIVE_SHARE * Math.max(1, rowSize(row, x)))) ? [at] : [];
  });
};

/** Whether f(x) is within objectiveAllowance of the exact optimal value; a message when not. */
export function objectiveFaults(problem: QuadraticProgramSpec, x: readonly number[], optimum: readonly Rational[]): string[] {
  const gap = absolute(minus(exactObjective(problem, x.map(rationalOf)), exactObjective(problem, optimum)));
  const allowed = objectiveAllowance(problem, x);
  return atMostRational(gap, rationalOf(allowed))
    ? []
    : [`objective ${toDouble(gap)} from the optimum ${toDouble(exactObjective(problem, optimum))}, allowed ${allowed}`];
}

/** A fraction's nearest-ish double, for messages and sizes. */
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
  return [...feasibilityFaults(rows, x), ...curvatureFaults(problem, x, optimum), ...objectiveFaults(problem, x, optimum)];
}

/** Fails, naming each fault, unless x is the program's exact optimum up to rounding. */
export function checkAgainstExact(problem: QuadraticProgramSpec, x: readonly number[], label: string): void {
  const faults = answerFaults(problem, x);
  assert.deepEqual(faults, [], `${label} at x ${JSON.stringify(x)}`);
}
