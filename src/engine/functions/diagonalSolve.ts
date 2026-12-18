/**
 * MSOLVE on a diagonal A, or one with its rows shuffled: each unknown is one entry of B over one entry of A, so
 * X is answered by those divisions, each rounded once as division rounds it, signs of zero included. Solving
 * such a system at a power of two chosen for the whole column can round an entry below the normal range twice.
 * Pure.
 */

import type { Matrix } from "./matrix-math";

const nonzeroColumns = (row: readonly number[]): number[] => row.flatMap((value, col) => (value === 0 ? [] : [col]));

/** For each row of a square `a` with finite entries, the one column holding its nonzero entry, each column
 *  taken once; null when `a` is not such a matrix. */
export function permutedDiagonalColumns(a: Matrix): number[] | null {
  if (!a.every((row) => row.length === a.length && row.every(Number.isFinite))) return null;
  const columns = a.map(nonzeroColumns);
  if (!columns.every((cols) => cols.length === 1)) return null;
  const columnOfRow = columns.map((cols) => cols[0] ?? 0);
  return new Set(columnOfRow).size === a.length ? columnOfRow : null;
}

/** X with A·X = B for A whose row r holds its one nonzero entry in column columnOfRow[r]. */
export function permutedDiagonalSolution(a: Matrix, b: Matrix, columnOfRow: readonly number[]): Matrix {
  const rowOfColumn = new Map(columnOfRow.map((col, row) => [col, row]));
  return a.map((_, unknown) => {
    const row = rowOfColumn.get(unknown) ?? unknown;
    const divisor = a[row]?.[unknown] ?? 1;
    return (b[row] ?? []).map((value) => value / divisor);
  });
}
