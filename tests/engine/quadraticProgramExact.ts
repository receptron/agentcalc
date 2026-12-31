// An exact reference for a QUADPROG program: its optimal value, from the KKT system of an active set solved with
// BigInt fractions, so a generated property judges the solver's answer against the true optimum rather than against a
// rounding allowance estimated from that answer. It shares no code with the engine.

import type { QuadraticProgramSpec } from "../../src/engine/functions/quadratic-program-math.ts";
import { hasExactlyFeasiblePoint } from "./exactFeasibility.ts";
import { atMostRational, exactFractionSolution, plus, rationalOf, times, type Rational } from "./exactRational.ts";

/** One constraint as normal·x ≤ rhs, or = rhs for an equality; a box side is a unit normal. */
export interface ConstraintRow {
  normal: readonly number[];
  rhs: number;
  isEquality: boolean;
}

/** Every inequality, every finite box side (x_j ≤ u as e_j, x_j ≥ l as −e_j ≤ −l), then every equality. */
export function constraintRows(problem: QuadraticProgramSpec): ConstraintRow[] {
  const n = problem.c.length;
  const unit = (at: number, sign: number): number[] => Array.from({ length: n }, (_, j) => (j === at ? sign : 0));
  const rows = (given: QuadraticProgramSpec["inequalities"], isEquality: boolean): ConstraintRow[] =>
    given.coefficients.map((normal, at) => ({ normal, rhs: given.rhs[at] ?? 0, isEquality }));
  const sides = problem.bounds.flatMap((bound, at) => [
    ...(Number.isFinite(bound.upper) ? [{ normal: unit(at, 1), rhs: bound.upper, isEquality: false }] : []),
    ...(Number.isFinite(bound.lower) ? [{ normal: unit(at, -1), rhs: -bound.lower, isEquality: false }] : []),
  ]);
  return [...rows(problem.inequalities, false), ...sides, ...rows(problem.equalities, true)];
}

const ZERO: Rational = { numerator: 0n, denominator: 1n };
const HALF: Rational = { numerator: 1n, denominator: 2n };

/** Σ normal_k · x_k, exactly. */
export const exactDot = (normal: readonly number[], x: readonly Rational[]): Rational =>
  normal.reduce((sum, value, k) => (value === 0 ? sum : plus(sum, times(rationalOf(value), x[k] ?? ZERO))), ZERO);

/** ½·xᵀ·Q·x + cᵀ·x, exactly. */
export const exactObjective = (problem: QuadraticProgramSpec, x: readonly Rational[]): Rational => {
  const curvature = problem.q.reduce((sum, row, i) => plus(sum, times(x[i] ?? ZERO, exactDot(row, x))), ZERO);
  return plus(times(HALF, curvature), exactDot(problem.c, x));
};

/** The point and multipliers of the KKT system [Q Aᵀ; A 0]·[x; μ] = [−c; b + shifts] for the rows in `active`; null
 *  when the system is singular (dependent normals, or Q not definite on their null space). */
function activeSetPoint(
  problem: QuadraticProgramSpec,
  rows: readonly ConstraintRow[],
  active: readonly number[],
  shifts: readonly Rational[] = [],
): { x: Rational[]; mu: Rational[] } | null {
  const n = problem.c.length;
  const normals = active.map((at) => rows[at]?.normal ?? []);
  const top = problem.q.map((row, i) => [...row, ...normals.map((normal) => normal[i] ?? 0)]);
  const bottom = normals.map((normal) => [...normal, ...normals.map(() => 0)]);
  const sides = active.map((at, k) => [plus(rationalOf(rows[at]?.rhs ?? 0), shifts[k] ?? ZERO)]);
  const solved = exactFractionSolution([...top, ...bottom], [...problem.c.map((value) => [rationalOf(-value)]), ...sides]);
  if (solved === null) return null;
  const values = solved.map((entry) => entry[0] ?? ZERO);
  return { x: values.slice(0, n), mu: values.slice(n) };
}

/** Whether x meets every row exactly. */
export const isExactlyFeasible = (rows: readonly ConstraintRow[], x: readonly Rational[]): boolean =>
  rows.every((row) => {
    const value = exactDot(row.normal, x);
    const bound = rationalOf(row.rhs);
    return row.isEquality ? atMostRational(value, bound) && atMostRational(bound, value) : atMostRational(value, bound);
  });

/** A certified optimum: its x, the rows (indices into constraintRows) its active set holds, and their multipliers. */
export interface CertifiedOptimum {
  x: Rational[];
  active: number[];
  mu: Rational[];
}

/** Whether every active inequality's multiplier is ≥ 0. */
const isSigned = (rows: readonly ConstraintRow[], active: readonly number[], mu: readonly Rational[]): boolean =>
  mu.every((value, at) => rows[active[at] ?? 0]?.isEquality === true || atMostRational(ZERO, value));

/** The active set's KKT point when it is a certified optimum: exactly feasible, every inequality's multiplier ≥ 0. A
 *  convex program's KKT point is a global minimiser. */
function certifiedPoint(problem: QuadraticProgramSpec, rows: readonly ConstraintRow[], active: number[]): CertifiedOptimum | null {
  const point = activeSetPoint(problem, rows, active);
  if (point === null || !isExactlyFeasible(rows, point.x)) return null;
  return isSigned(rows, active, point.mu) ? { x: point.x, active, mu: point.mu } : null;
}

/** Every subset of `items` with at most `largest` members, smaller ones first. */
export function subsetsUpTo<T>(items: readonly T[], largest: number): T[][] {
  const from = (start: number, room: number): T[][] =>
    room <= 0 ? [[]] : [[], ...items.slice(start).flatMap((item, offset) => from(start + offset + 1, room - 1).map((rest) => [item, ...rest]))];
  return from(0, largest).sort((left, right) => left.length - right.length);
}

/** A certified optimum among the active sets drawn from `candidates`, larger sets first, as an optimum of few curved
 *  directions needs many rows to fix it. */
function optimumAmong(problem: QuadraticProgramSpec, rows: readonly ConstraintRow[], candidates: readonly number[]): CertifiedOptimum | null {
  return subsetsUpTo(candidates, problem.c.length)
    .reverse()
    .reduce<CertifiedOptimum | null>((point, active) => point ?? certifiedPoint(problem, rows, active), null);
}

/** Whether phase 1 proves that no point meets every row exactly; false when some variable has no finite lower bound
 *  to start from. */
export function isExactlyInfeasible(problem: QuadraticProgramSpec): boolean {
  const lower = problem.bounds.map((bound) => bound.lower);
  return lower.length === problem.c.length && lower.every(Number.isFinite) && !hasExactlyFeasiblePoint(constraintRows(problem), lower);
}

/** The optimal x of a convex program, exactly: the KKT point of an active set whose multipliers have the right signs.
 *  Equalities are drawn like the rest, so a dependent one can stay out; every point is checked against all of them.
 *  The sets of `nearlyActive` (rows QUADPROG's answer nearly meets) are tried first, then every set; null only when
 *  no set certifies, which a feasible program whose optimal set has a vertex cannot give. */
export function certifiedOptimum(problem: QuadraticProgramSpec, nearlyActive: readonly number[] = []): CertifiedOptimum | null {
  const rows = constraintRows(problem);
  const everyRow = rows.map((_, at) => at);
  if (isExactlyInfeasible(problem)) return null;
  return optimumAmong(problem, rows, nearlyActive) ?? optimumAmong(problem, rows, everyRow);
}

/** certifiedOptimum's x. */
export const exactOptimum = (problem: QuadraticProgramSpec, nearlyActive: readonly number[] = []): Rational[] | null =>
  certifiedOptimum(problem, nearlyActive)?.x ?? null;

/** The KKT point of `optimum`'s active set once each active row's right side moves by its entry of `shifts`, when it
 *  is the shifted program's certified optimum: every other row met exactly, every inequality's multiplier ≥ 0. */
export function shiftedOptimum(problem: QuadraticProgramSpec, optimum: CertifiedOptimum, shifts: readonly Rational[]): CertifiedOptimum | null {
  const rows = constraintRows(problem);
  const point = activeSetPoint(problem, rows, optimum.active, shifts);
  if (point === null) return null;
  const others = rows.filter((_, at) => !optimum.active.includes(at));
  return isSigned(rows, optimum.active, point.mu) && isExactlyFeasible(others, point.x) ? { x: point.x, active: optimum.active, mu: point.mu } : null;
}
