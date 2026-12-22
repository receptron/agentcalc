/**
 * Gaussian elimination with partial pivoting over sparse rows, for systems whose nonzeros in a column all
 * lie above a known row, fill-in included: a collocation system, whose interval rows each touch two neighbouring
 * blocks of unknowns and whose boundary rows, placed first, touch the first and last.
 * Pure: rows in, a factorization that solves for any right-hand side out, or null when a pivot is exactly 0.
 */

export type SparseRow = Map<number, number>;

/** Below this row (exclusive) every row with a nonzero in the column is found. */
export type RowWindow = (column: number) => number;

interface Elimination {
  pivotRow: number;
  targets: { row: number; factor: number }[];
}

export interface SparseLu {
  rows: SparseRow[];
  /** One elimination per column, in column order. */
  eliminations: Elimination[];
}

/** The rows not yet pivoted, below the window, with a nonzero in the column; pending runs in row order. */
function candidates(rows: readonly SparseRow[], pending: readonly number[], column: number, window: number): number[] {
  const end = pending.findIndex((row) => row >= window);
  const below = end === -1 ? pending : pending.slice(0, end);
  return below.filter((row) => (rows[row]?.get(column) ?? 0) !== 0);
}

/** The candidate whose entry in the column is largest in size; null when there is none. */
function pivotOf(rows: readonly SparseRow[], found: readonly number[], column: number): number | null {
  const size = (row: number): number => Math.abs(rows[row]?.get(column) ?? 0);
  return found.reduce<number | null>((best, row) => (best === null || size(row) > size(best) ? row : best), null);
}

/** Subtracts factor × the pivot row from the target row, dropping the eliminated column. */
function subtractRow(target: SparseRow, pivot: SparseRow, factor: number, column: number): void {
  pivot.forEach((value, at) => target.set(at, (target.get(at) ?? 0) - factor * value));
  target.delete(column);
}

/** Eliminates one column below its pivot; null when the column has no nonzero left. */
function eliminate(rows: SparseRow[], pending: number[], column: number, window: number): Elimination | null {
  const found = candidates(rows, pending, column, window);
  const pivotRow = pivotOf(rows, found, column);
  const pivot = pivotRow === null ? undefined : rows[pivotRow];
  if (pivotRow === null || !pivot) return null;
  pending.splice(pending.indexOf(pivotRow), 1);
  const pivotValue = pivot.get(column) ?? 0;
  const targets = found.filter((row) => row !== pivotRow).map((row) => ({ row, factor: (rows[row]?.get(column) ?? 0) / pivotValue }));
  targets.forEach(({ row, factor }) => subtractRow(rows[row] ?? new Map(), pivot, factor, column));
  return { pivotRow, targets };
}

/** The factorization of a square system given by rows, or null when it is singular. */
export function sparseLu(given: readonly SparseRow[], window: RowWindow): SparseLu | null {
  const rows = given.map((row) => new Map(row));
  const pending = rows.map((_, index) => index);
  const eliminations: Elimination[] = [];
  for (const column of rows.keys()) {
    const elimination = eliminate(rows, pending, column, window(column));
    if (elimination === null) return null;
    eliminations.push(elimination);
  }
  return { rows, eliminations };
}

/** x with A·x = rhs, A the factored system. */
export function sparseSolve({ rows, eliminations }: SparseLu, rhs: readonly number[]): number[] {
  const reduced = [...rhs];
  eliminations.forEach(({ pivotRow, targets }) =>
    targets.forEach(({ row, factor }) => (reduced[row] = (reduced[row] ?? 0) - factor * (reduced[pivotRow] ?? 0))),
  );
  const solution = rows.map(() => 0);
  eliminations.toReversed().forEach(({ pivotRow }, back) => {
    const column = eliminations.length - 1 - back;
    const row = rows[pivotRow] ?? new Map<number, number>();
    const known = [...row].reduce((sum, [at, value]) => (at === column ? sum : sum + value * (solution[at] ?? 0)), 0);
    solution[column] = ((reduced[pivotRow] ?? 0) - known) / (row.get(column) ?? 1);
  });
  return solution;
}
