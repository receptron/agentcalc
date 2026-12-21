/**
 * The principal square root of a real quasi upper triangular matrix T (a real Schur form) in real arithmetic, by
 * Higham's block method (1987): each 1×1 or 2×2 diagonal block's principal root, then each block R_ij above the
 * diagonal from the Sylvester equation R_ii·R_ij + R_ij·R_jj = T_ij − Σ R_ik·R_kj, a column of blocks at a time
 * and up from the diagonal. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { halfScaleExponent } from "./equilibration";
import { shiftedMatrix, solveSystem } from "./linear-algebra-math";
import type { Matrix } from "./matrix-math";
import { SMALL_NORM } from "./real-schur-math";
import { timesPowerOfTwo } from "./scaledNumber";

const HALF = 0.5;

/** A diagonal block of T: its first row and its size, 1 or 2. */
export interface Block {
  start: number;
  size: number;
}

/** T's diagonal blocks from row `start` on, a 2×2 one wherever the subdiagonal entry is not zero. */
export function diagonalBlocks(t: Matrix, start = 0): Block[] {
  if (start >= t.length) return [];
  const size = (t[start + 1]?.[start] ?? 0) !== 0 ? 2 : 1;
  return [{ start, size }, ...diagonalBlocks(t, start + size)];
}

const indicesOf = ({ start, size }: Block): number[] => Array.from({ length: size }, (_, offset) => start + offset);

const slice = (m: Matrix, rows: readonly number[], cols: readonly number[]): Matrix => rows.map((i) => cols.map((j) => m[i]?.[j] ?? 0));

function write(r: Matrix, rows: readonly number[], cols: readonly number[], x: Matrix): void {
  rows.forEach((i, a) =>
    cols.forEach((j, b) => {
      const row = r[i];
      if (row) row[j] = x[a]?.[b] ?? 0;
    }),
  );
}

/** The real part α of the principal root α + βi of θ + μi (μ > 0), without cancellation when θ < 0. */
function rootRealPart(theta: number, mu: number): number {
  return theta >= 0 ? Math.sqrt(HALF * (Math.hypot(theta, mu) + theta)) : mu / (2 * rootImaginaryPart(theta, mu));
}

/** The imaginary part β of the principal root α + βi of θ + μi (μ > 0), halved before its root so it cannot overflow
 *  there; |λ| − θ (and α's |λ| + θ) itself still overflows for θ and μ near the largest number. */
const rootImaginaryPart = (theta: number, mu: number): number => Math.sqrt(HALF * (Math.hypot(theta, mu) - theta));

/** Half the even power of two a matrix whose entries are all below gees's smallest scaled norm is shifted up by, so
 *  that its eigenvalues are not rounded at the bottom of the range; 0 for any other, where the shift's ln 2 multiple
 *  would cancel a small logarithm or a shift down could flush an entry. */
export const tinyHalfShift = (m: Matrix): number => (m.every((row) => row.every((value) => Math.abs(value) < SMALL_NORM)) ? halfScaleExponent(m.flat()) : 0);

/** The principal root of a standard 2×2 block B, from B shifted by 2^-2h for its tiny half shift h, times 2^h. */
function rootOfPair(block: Matrix): Matrix {
  const half = tinyHalfShift(block);
  return rootOfPairInRange(shiftedMatrix(block, -2 * half)).map((row) => row.map((value) => timesPowerOfTwo(value, half)));
}

/** A standard 2×2 block's θ and μ (eigenvalues θ ± μi), and (B − θ·I)/μ entry by entry, with b/μ and c/μ taken as
 *  ±√|b|/√|c| and ±√|c|/√|b| so that neither overflows where μ is tiny or rounded. */
export function pairParts(block: Matrix): { theta: number; mu: number; overMu: Matrix } {
  const theta = HALF * ((block[0]?.[0] ?? 0) + (block[1]?.[1] ?? 0));
  const [rootB, rootC] = [Math.sqrt(Math.abs(block[0]?.[1] ?? 0)), Math.sqrt(Math.abs(block[1]?.[0] ?? 0))];
  const ratios = [
    [0, rootB / rootC],
    [rootC / rootB, 0],
  ];
  const overMu = block.map((row, i) => row.map((value, j) => (i === j ? (value - theta) / rootB / rootC : Math.sign(value) * (ratios[i]?.[j] ?? 0))));
  return { theta, mu: rootB * rootC, overMu };
}

/** The principal root α + βi of θ + μi applied to a standard 2×2 block: α·I + (B − θ·I)/(2α) (Higham 1987), the
 *  quotient taken as β·(B − θ·I)/μ when θ < 0, where α can be too small to divide by, unless b/μ overflows. */
function rootOfPairInRange(block: Matrix): Matrix {
  const { theta, mu, overMu } = pairParts(block);
  const alpha = rootRealPart(theta, mu);
  const beta = rootImaginaryPart(theta, mu);
  const part = (value: number, scaled: number): number => (theta >= 0 || !Number.isFinite(beta * scaled) ? value / (2 * alpha) : beta * scaled);
  return block.map((row, i) => row.map((value, j) => (i === j ? alpha : 0) + part(value - (i === j ? theta : 0), overMu[i]?.[j] ?? 0)));
}

/** A diagonal block's principal root; null for a negative 1×1 block, whose root is not real. */
function diagonalRoot(t: Matrix, block: Block): Matrix | null {
  const value = t[block.start]?.[block.start] ?? 0;
  if (block.size === 2) return rootOfPair(slice(t, indicesOf(block), indicesOf(block)));
  return value < 0 ? null : [[Math.sqrt(value)]];
}

/** X with P·X + X·Q = C for P of size p and Q of size q, solved as one system in X's entries, column by column. */
function sylvester(p: Matrix, q: Matrix, c: Matrix): Matrix | SpreadsheetError {
  const rows = p.length;
  const cells = Array.from({ length: rows * q.length }, (_, k) => ({ row: k % rows, col: Math.floor(k / rows) }));
  const coefficients = cells.map(({ row, col }) =>
    cells.map((cell) => (cell.col === col ? (p[row]?.[cell.row] ?? 0) : 0) + (cell.row === row ? (q[cell.col]?.[col] ?? 0) : 0)),
  );
  const solved = solveSystem(
    coefficients,
    cells.map(({ row, col }) => [c[row]?.[col] ?? 0]),
  );
  if (isSpreadsheetErrorValue(solved)) return NUM_ERROR;
  return c.map((cRow, i) => cRow.map((_, j) => solved[j * rows + i]?.[0] ?? 0));
}

/** T_ij − Σ R_ik·R_kj over the rows k strictly between block i's last row and block j's first. */
function sylvesterSide(t: Matrix, r: Matrix, rows: readonly number[], cols: readonly number[]): Matrix {
  const [after, before] = [(rows.at(-1) ?? 0) + 1, cols[0] ?? 0];
  const between = Array.from({ length: Math.max(0, before - after) }, (_, offset) => after + offset);
  return rows.map((i) => cols.map((j) => between.reduce((sum, k) => sum - (r[i]?.[k] ?? 0) * (r[k]?.[j] ?? 0), t[i]?.[j] ?? 0)));
}

/** R's block above the diagonal in block row `above` and the columns `cols`; an error when its equation is singular. */
function fillAbove(t: Matrix, r: Matrix, above: Block, cols: readonly number[]): SpreadsheetError | null {
  const rows = indicesOf(above);
  const x = sylvester(slice(r, rows, rows), slice(r, cols, cols), sylvesterSide(t, r, rows, cols));
  if (isSpreadsheetErrorValue(x)) return x;
  write(r, rows, cols, x);
  return null;
}

/** R's block column `index`: its diagonal block, then the blocks above it from the nearest up. */
function fillColumn(t: Matrix, r: Matrix, blocks: readonly Block[], index: number): SpreadsheetError | null {
  const block = blocks[index] ?? { start: 0, size: 1 };
  const diagonal = diagonalRoot(t, block);
  if (diagonal === null) return NUM_ERROR;
  const cols = indicesOf(block);
  write(r, cols, cols, diagonal);
  return [...blocks.slice(0, index)].reverse().reduce<SpreadsheetError | null>((failure, above) => failure ?? fillAbove(t, r, above, cols), null);
}

/** The principal square root of quasi triangular T; #NUM! for a negative real eigenvalue (no real principal root) or
 *  a singular block equation (zero eigenvalues met twice, where the recurrence cannot find a root). */
export function quasiTriangularRoot(t: Matrix): Matrix | SpreadsheetError {
  const blocks = diagonalBlocks(t);
  const r = t.map((row) => row.map(() => 0));
  const failure = blocks.reduce<SpreadsheetError | null>((found, _, index) => found ?? fillColumn(t, r, blocks, index), null);
  return failure ?? r;
}
