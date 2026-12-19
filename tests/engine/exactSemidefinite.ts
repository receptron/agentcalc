// Whether a symmetric matrix of doubles is exactly positive semidefinite, by the signs of all its principal minors in
// BigInt fractions. The KKT certificate of the exact reference holds only for a convex program, and rounding a rescaled
// Q to doubles can leave it slightly indefinite.

import { dividedBy, minus, rationalOf, times, type Rational } from "./exactRational.ts";
import { subsetsUpTo } from "./quadraticProgramExact.ts";

const ZERO: Rational = { numerator: 0n, denominator: 1n };
const ONE: Rational = { numerator: 1n, denominator: 1n };
const negated = (value: Rational): Rational => ({ numerator: -value.numerator, denominator: value.denominator });

/** The rows after the first column is eliminated with row `pivotAt`, that row and column dropped. */
function eliminated(matrix: readonly Rational[][], pivotAt: number): Rational[][] {
  const pivotRow = matrix[pivotAt] ?? [];
  const pivot = pivotRow[0] ?? ONE;
  return matrix
    .filter((_, at) => at !== pivotAt)
    .map((row) => row.slice(1).map((value, k) => minus(value, times(dividedBy(row[0] ?? ZERO, pivot), pivotRow[k + 1] ?? ZERO))));
}

/** The exact determinant, by elimination down the first column; moving the pivot row to the top flips the sign once
 *  for each row it passes. */
export function exactDeterminant(matrix: readonly Rational[][]): Rational {
  if (matrix.length === 0) return ONE;
  const pivotAt = matrix.findIndex((row) => (row[0] ?? ZERO).numerator !== 0n);
  if (pivotAt < 0) return ZERO;
  const product = times((matrix[pivotAt] ?? [])[0] ?? ZERO, exactDeterminant(eliminated(matrix, pivotAt)));
  return pivotAt % 2 === 0 ? product : negated(product);
}

/** Whether every principal minor of the symmetric `q` is ≥ 0, which is exactly positive semidefiniteness. */
export function isPositiveSemidefinite(q: readonly (readonly number[])[]): boolean {
  const indices = q.map((_, i) => i);
  return subsetsUpTo(indices, indices.length).every(
    (chosen) => exactDeterminant(chosen.map((i) => chosen.map((j) => rationalOf(q[i]?.[j] ?? 0)))).numerator >= 0n,
  );
}
