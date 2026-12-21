/**
 * Whether a point meets a linear program as it was stated, each row judged in its own terms: how far its exact sum
 * passes its right side, against `tolerance` times its right side and its products, each value counted as at least 1
 * as the simplex's own test counts its right sides, so rounding around 0 is not judged against itself. No other
 * row's size enters, so a large right side elsewhere cannot excuse a missed row. Upper bounds are judged the same way;
 * lower bounds are not, as the simplex keeps its columns at 0 or more by construction. Pure.
 */

import { sumOfProducts } from "./exact-residual-math";
import type { LinearRows, VariableBound } from "./linear-program-math";

/** The rows and bounds of a program as stated. */
export interface StatedProgram {
  inequalities: LinearRows;
  equalities: LinearRows;
  bounds: VariableBound[];
}

/** a·x − b worked exactly and rounded once, and the row's size |b| + Σ|aⱼ|·max(1, |xⱼ|). */
function rowExcess(coefficients: readonly number[], rhs: number, x: readonly number[]): { excess: number; size: number } {
  const excess = sumOfProducts(-rhs, coefficients, x);
  const size = coefficients.reduce((total, coefficient, at) => total + Math.abs(coefficient) * Math.max(1, Math.abs(x[at] ?? 0)), Math.abs(rhs));
  return { excess, size };
}

/** Whether x keeps a·x ≤ b (or = b) within `tolerance` of the row's own size. A right side of +∞ is always met. */
export function meetsStatedRow(coefficients: readonly number[], rhs: number, x: readonly number[], equality: boolean, tolerance: number): boolean {
  if (!equality && rhs === Infinity) return true;
  if (!Number.isFinite(rhs)) return false;
  const { excess, size } = rowExcess(coefficients, rhs, x);
  const allowed = tolerance * size;
  return equality ? Math.abs(excess) <= allowed : excess <= allowed;
}

/** Whether a value is no more than `tolerance` of its own size, at least 1, above its upper bound. */
export const meetsUpperBound = (bound: VariableBound, value: number, tolerance: number): boolean =>
  !(value > bound.upper) || value - bound.upper <= tolerance * Math.max(1, Math.abs(bound.upper), Math.abs(value));

/** Whether x meets every inequality, equality and upper bound of the program, each in its own terms. */
export function meetsStatedProgram(program: StatedProgram, x: readonly number[], tolerance: number): boolean {
  const rowsMet = (rows: LinearRows, equality: boolean): boolean =>
    rows.coefficients.every((coefficients, at) => meetsStatedRow(coefficients, rows.rhs[at] ?? 0, x, equality, tolerance));
  return (
    x.every(Number.isFinite) &&
    rowsMet(program.inequalities, false) &&
    rowsMet(program.equalities, true) &&
    program.bounds.every((bound, at) => meetsUpperBound(bound, x[at] ?? 0, tolerance))
  );
}
