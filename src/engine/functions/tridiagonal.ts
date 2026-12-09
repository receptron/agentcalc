/**
 * A tridiagonal system solved by Gaussian elimination with partial pivoting, as LAPACK's `gtsv` does
 * (and so scipy's `solve_banded`): rows that are not diagonally dominant, such as a spline's
 * not-a-knot ends, stay accurate.
 */

/** Row i reads `lower[i]·u[i−1] + diagonal[i]·u[i] + upper[i]·u[i+1] = rhs[i]`; lower[0] and upper[n−1] are unused. */
export interface TridiagonalSystem {
  lower: readonly number[];
  diagonal: readonly number[];
  upper: readonly number[];
  rhs: readonly number[];
}

/** The working rows: `beyond[i]` is the coefficient two places right of the diagonal a row swap brings in. */
interface Elimination {
  lower: number[];
  diagonal: number[];
  upper: number[];
  beyond: number[];
  rhs: number[];
}

const at = (values: readonly number[], index: number): number => values[index] ?? 0;

/** Row i+1 less a multiple of row i, which keeps its pivot. */
function eliminateBelow(rows: Elimination, i: number): void {
  const factor = at(rows.lower, i + 1) / at(rows.diagonal, i);
  rows.diagonal[i + 1] = at(rows.diagonal, i + 1) - factor * at(rows.upper, i);
  rows.rhs[i + 1] = at(rows.rhs, i + 1) - factor * at(rows.rhs, i);
  rows.beyond[i] = 0;
}

/** Rows i and i+1 swapped, row i+1's larger entry the pivot, and the new row i+1 reduced by it. */
function swapAndEliminate(rows: Elimination, i: number): void {
  const factor = at(rows.diagonal, i) / at(rows.lower, i + 1);
  const [pivotRowDiagonal, pivotRowUpper, pivotRowRhs] = [at(rows.diagonal, i + 1), at(rows.upper, i + 1), at(rows.rhs, i + 1)];
  rows.diagonal[i] = at(rows.lower, i + 1);
  rows.diagonal[i + 1] = at(rows.upper, i) - factor * pivotRowDiagonal;
  rows.beyond[i] = pivotRowUpper;
  rows.upper[i + 1] = -factor * pivotRowUpper;
  rows.upper[i] = pivotRowDiagonal;
  rows.rhs[i + 1] = at(rows.rhs, i) - factor * pivotRowRhs;
  rows.rhs[i] = pivotRowRhs;
}

/** The unknowns from the last up, once the rows are upper triangular. */
function backSubstituted(rows: Elimination): number[] {
  const solution = rows.diagonal.map(() => 0);
  rows.diagonal.forEach((_, offset) => {
    const i = rows.diagonal.length - 1 - offset;
    const known = at(rows.upper, i) * at(solution, i + 1) + at(rows.beyond, i) * at(solution, i + 2);
    solution[i] = (at(rows.rhs, i) - known) / at(rows.diagonal, i);
  });
  return solution;
}

/** The solution of the system; a singular one answers non-finite numbers. */
export function solveTridiagonal(system: TridiagonalSystem): number[] {
  const rows: Elimination = {
    lower: [...system.lower],
    diagonal: [...system.diagonal],
    upper: [...system.upper],
    beyond: system.diagonal.map(() => 0),
    rhs: [...system.rhs],
  };
  rows.upper[rows.upper.length - 1] = 0;
  rows.diagonal.slice(1).forEach((_, i) => {
    const keepsPivot = Math.abs(at(rows.diagonal, i)) >= Math.abs(at(rows.lower, i + 1));
    if (keepsPivot) eliminateBelow(rows, i);
    else swapAndEliminate(rows, i);
  });
  return backSubstituted(rows);
}
