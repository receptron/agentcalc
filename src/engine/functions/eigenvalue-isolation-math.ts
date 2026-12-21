/**
 * The permutation half of LAPACK's balancing, as gees runs it (gebal with job "P", LAPACK 3.12's loop order):
 * rows whose off-diagonal entries are zero are swapped to the bottom and columns likewise to the top, so the
 * eigenvalues they isolate are already on the diagonal and the QR iteration works only on rows lo..hi. gebak
 * undoes the swaps on the rows of the Schur vectors. Pure apart from the matrix it is given.
 */

import type { Matrix } from "./matrix-math";

export interface Isolation {
  /** The first and last row and column of the block still to reduce. */
  lo: number;
  hi: number;
  /** swaps[i]: the row and column exchanged with i, for each i outside lo..hi; i itself inside. */
  swaps: number[];
}

/** Exchanges rows and columns i and j: the columns over rows 0..last, the rows over columns from first on. */
function exchange(a: Matrix, i: number, j: number, first: number, last: number): void {
  a.slice(0, last + 1).forEach((cells) => ([cells[i], cells[j]] = [cells[j] ?? 0, cells[i] ?? 0]));
  const [rowI, rowJ] = [a[i] ?? [], a[j] ?? []];
  rowI.forEach((value, col) => {
    if (col < first) return;
    [rowI[col], rowJ[col]] = [rowJ[col] ?? 0, value];
  });
}

const zeroOffRow = (a: Matrix, i: number, from: number, to: number): boolean => (a[i] ?? []).every((value, j) => j === i || j < from || j > to || value === 0);

const zeroOffColumn = (a: Matrix, j: number, from: number, to: number): boolean => a.every((cells, i) => i === j || i < from || i > to || cells[j] === 0);

/** One downward pass over rows from the current last, as gebal's: each row isolating an eigenvalue goes to the
 *  bottom of the block, which shrinks; true when one moved. The pass's range is fixed when it starts. */
function rowPass(a: Matrix, state: Isolation): boolean {
  let moved = false;
  Array.from({ length: state.hi + 1 }, (_, offset) => state.hi - offset).forEach((i) => {
    if (state.hi < 0 || !zeroOffRow(a, i, 0, state.hi)) return;
    state.swaps[state.hi] = i;
    if (i !== state.hi) exchange(a, i, state.hi, state.lo, state.hi);
    moved = true;
    state.hi -= 1;
  });
  return moved;
}

/** One pass over columns from the current first: each column isolating an eigenvalue goes to the top. */
function columnPass(a: Matrix, state: Isolation): boolean {
  let moved = false;
  Array.from({ length: state.hi - state.lo + 1 }, (_, offset) => state.lo + offset).forEach((j) => {
    if (!zeroOffColumn(a, j, state.lo, state.hi)) return;
    state.swaps[state.lo] = j;
    if (j !== state.lo) exchange(a, j, state.lo, state.lo, state.hi);
    moved = true;
    state.lo += 1;
  });
  return moved;
}

/** gebal("P") in place on a square matrix. */
export function isolateEigenvalues(a: Matrix): Isolation {
  const state: Isolation = { lo: 0, hi: a.length - 1, swaps: a.map((_, i) => i) };
  while (rowPass(a, state) && state.hi >= 0);
  if (state.hi < 0) return { ...state, hi: 0 };
  while (columnPass(a, state));
  return state;
}

/** gebak("P", "R"): the swaps undone on the rows of `z`, those above the block from the nearest up, then below. */
export function restoreIsolatedRows(z: Matrix, { lo, hi, swaps }: Isolation): void {
  const above = Array.from({ length: lo }, (_, offset) => lo - 1 - offset);
  const below = Array.from({ length: z.length - hi - 1 }, (_, offset) => hi + 1 + offset);
  [...above, ...below].forEach((i) => {
    const k = swaps[i] ?? i;
    if (k !== i) [z[i], z[k]] = [z[k] ?? [], z[i] ?? []];
  });
}
