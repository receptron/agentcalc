/**
 * LAPACK's lahqr with the Schur form and vectors wanted, as hseqr runs it for the matrices gees reduces: the
 * double-shift QR iteration on the Hessenberg block lo..hi, deflating where a subdiagonal entry is negligible by
 * Ahues and Tisseur's test, with exceptional shifts every tenth and twentieth step since the last deflation, each
 * trailing 2×2 block brought to standard form by lanv2 (standard-block-math.ts). Every transformation is applied
 * to the whole matrix and gathered into Z. Pure apart from the matrices it is given.
 */

import type { Reflector } from "./factorization-math";
import { rotateColumns } from "./general-eigen-math";
import { lapackReflector } from "./hessenberg-form-math";
import { entry, setEntry } from "./hessenberg-math";
import type { Matrix } from "./matrix-math";
import { standardBlock } from "./standard-block-math";

const SAFE_MINIMUM = 2 ** -1022;
const ULP = Number.EPSILON;
// lahqr's KEXSH: an exceptional shift every this many steps without a deflation.
const EXCEPTIONAL_PERIOD = 10;
const EXCEPTIONAL_SHIFT = 0.75;
const EXCEPTIONAL_PRODUCT = -0.4375;
// lahqr's budget: this many steps per row of the block (at least MIN_BUDGET_ROWS rows) for each deflation.
const STEPS_PER_ROW = 30;
const MIN_BUDGET_ROWS = 10;
const HALF = 0.5;

interface Iteration {
  h: Matrix;
  z: Matrix;
  lo: number;
  hi: number;
  smallest: number;
  /** Steps since the last deflation, for the exceptional shifts. */
  sinceDeflation: number;
}

/** A pair of shifts, the eigenvalues of a 2×2 block: (re1 + i·im1, re2 + i·im2). */
interface Shifts {
  re1: number;
  im1: number;
  re2: number;
  im2: number;
}

const abs = Math.abs;

/** lahqr's scale for the test at row k: the two diagonal entries, or their neighbours when both are zero. */
function neighbourhood({ h, lo, hi }: Iteration, k: number): number {
  const diagonal = abs(entry(h, k - 1, k - 1)) + abs(entry(h, k, k));
  if (diagonal !== 0) return diagonal;
  return (k - 2 >= lo ? abs(entry(h, k - 1, k - 2)) : 0) + (k + 1 <= hi ? abs(entry(h, k + 1, k)) : 0);
}

/** Ahues and Tisseur's test: whether h[k][k−1] is negligible beside its neighbours. */
function negligible(state: Iteration, k: number): boolean {
  const { h, smallest } = state;
  const sub = abs(entry(h, k, k - 1));
  if (sub <= smallest) return true;
  if (sub > ULP * neighbourhood(state, k)) return false;
  const [ab, ba] = [Math.max(sub, abs(entry(h, k - 1, k))), Math.min(sub, abs(entry(h, k - 1, k)))];
  const diff = abs(entry(h, k - 1, k - 1) - entry(h, k, k));
  const [aa, bb] = [Math.max(abs(entry(h, k, k)), diff), Math.min(abs(entry(h, k, k)), diff)];
  const s = aa + ab;
  return ba * (ab / s) <= Math.max(smallest, ULP * (bb * (aa / s)));
}

/** The lowest row l in (lower, i] whose subdiagonal entry is negligible, or `lower`. */
function deflationRow(state: Iteration, i: number, lower: number): number {
  const rows = Array.from({ length: i - lower }, (_, offset) => i - offset);
  return rows.find((k) => negligible(state, k)) ?? lower;
}

/** The 2×2 block whose eigenvalues are the next shifts: the trailing one, or an exceptional one. */
function shiftBlock({ h, sinceDeflation }: Iteration, i: number, l: number): [number, number, number, number] {
  if (sinceDeflation % (2 * EXCEPTIONAL_PERIOD) === 0) {
    const s = abs(entry(h, i, i - 1)) + abs(entry(h, i - 1, i - 2));
    const corner = EXCEPTIONAL_SHIFT * s + entry(h, i, i);
    return [corner, EXCEPTIONAL_PRODUCT * s, s, corner];
  }
  if (sinceDeflation % EXCEPTIONAL_PERIOD === 0) {
    const s = abs(entry(h, l + 1, l)) + abs(entry(h, l + 2, l + 1));
    const corner = EXCEPTIONAL_SHIFT * s + entry(h, l, l);
    return [corner, EXCEPTIONAL_PRODUCT * s, s, corner];
  }
  return [entry(h, i - 1, i - 1), entry(h, i - 1, i), entry(h, i, i - 1), entry(h, i, i)];
}

/** The block's eigenvalues as lahqr takes them: a real pair becomes the one nearer h22, twice. */
function shiftsOf([h11, h12, h21, h22]: [number, number, number, number]): Shifts {
  const s = abs(h11) + abs(h12) + abs(h21) + abs(h22);
  if (s === 0) return { re1: 0, im1: 0, re2: 0, im2: 0 };
  const [a, b, c, d] = [h11 / s, h12 / s, h21 / s, h22 / s];
  const tr = HALF * (a + d);
  const det = (a - tr) * (d - tr) - b * c;
  const rtdisc = Math.sqrt(abs(det));
  if (det >= 0) return { re1: tr * s, im1: rtdisc * s, re2: tr * s, im2: -rtdisc * s };
  const [first, second] = [tr + rtdisc, tr - rtdisc];
  const nearer = (abs(first - d) <= abs(second - d) ? first : second) * s;
  return { re1: nearer, im1: 0, re2: nearer, im2: 0 };
}

/** The scaled first column of (H − σ₁)(H − σ₂) at row m. */
function bulgeAt(h: Matrix, m: number, { re1, im1, re2, im2 }: Shifts): [number, number, number] {
  const s0 = abs(entry(h, m, m) - re2) + abs(im2) + abs(entry(h, m + 1, m));
  const h21s = entry(h, m + 1, m) / s0;
  const v1 = h21s * entry(h, m, m + 1) + (entry(h, m, m) - re1) * ((entry(h, m, m) - re2) / s0) - im1 * (im2 / s0);
  const v2 = h21s * (entry(h, m, m) + entry(h, m + 1, m + 1) - re1 - re2);
  const v3 = h21s * entry(h, m + 2, m + 1);
  const s = abs(v1) + abs(v2) + abs(v3);
  return [v1 / s, v2 / s, v3 / s];
}

/** Whether the step may start at row m > l: the bulge there leaves h[m][m−1] negligible. */
function startsAt(h: Matrix, m: number, [v1, v2, v3]: [number, number, number]): boolean {
  const left = abs(entry(h, m, m - 1)) * (abs(v2) + abs(v3));
  return left <= ULP * abs(v1) * (abs(entry(h, m - 1, m - 1)) + abs(entry(h, m, m)) + abs(entry(h, m + 1, m + 1)));
}

/** The row m from i − 2 down to l where the step starts, and its bulge. */
function startingBulge(h: Matrix, i: number, l: number, shifts: Shifts): { m: number; v: [number, number, number] } {
  for (let m = i - 2; m > l; m -= 1) {
    const v = bulgeAt(h, m, shifts);
    if (startsAt(h, m, v)) return { m, v };
  }
  return { m: l, v: bulgeAt(h, l, shifts) };
}

/** H·M on rows k.. of `m`, for each of `columns`; lahqr's t = τ·v taken once. */
function applyFromLeft(m: Matrix, k: number, { v, tau }: Reflector, columns: readonly number[]): void {
  const t = v.map((vi) => tau * vi);
  columns.forEach((j) => {
    const sum = v.reduce((total, vi, offset) => total + vi * entry(m, k + offset, j), 0);
    t.forEach((ti, offset) => setEntry(m, k + offset, j, entry(m, k + offset, j) - sum * ti));
  });
}

/** M·H on columns k.. of `m`, for each of `rows`. */
function applyFromRight(m: Matrix, k: number, { v, tau }: Reflector, rows: readonly number[]): void {
  const t = v.map((vi) => tau * vi);
  rows.forEach((j) => {
    const sum = v.reduce((total, vi, offset) => total + vi * entry(m, j, k + offset), 0);
    t.forEach((ti, offset) => setEntry(m, j, k + offset, entry(m, j, k + offset) - sum * ti));
  });
}

const range = (from: number, to: number): number[] => Array.from({ length: Math.max(0, to - from + 1) }, (_, offset) => from + offset);

/** One reflector of the bulge chase at row k, of order nr (3, or 2 at the bottom). */
function chaseAt(state: Iteration, k: number, i: number, l: number, start: { m: number; v: [number, number, number] }): void {
  const { h, z } = state;
  const nr = Math.min(3, i - k + 1);
  const column = k > start.m ? range(k, k + nr - 1).map((row) => entry(h, row, k - 1)) : start.v.slice(0, nr);
  const reflector = lapackReflector(column);
  if (k > start.m) {
    setEntry(h, k, k - 1, reflector.beta);
    setEntry(h, k + 1, k - 1, 0);
    if (k < i - 1) setEntry(h, k + 2, k - 1, 0);
  } else if (start.m > l) setEntry(h, k, k - 1, entry(h, k, k - 1) * (1 - reflector.tau));
  applyFromLeft(h, k, reflector, range(k, h.length - 1));
  applyFromRight(h, k, reflector, range(0, Math.min(k + 3, i)));
  applyFromRight(z, k, reflector, range(state.lo, state.hi));
}

/** One double-shift step on the active block l..i. */
function qrStep(state: Iteration, i: number, l: number): void {
  state.sinceDeflation += 1;
  const shifts = shiftsOf(shiftBlock(state, i, l));
  const start = startingBulge(state.h, i, l, shifts);
  range(start.m, i - 1).forEach((k) => chaseAt(state, k, i, l, start));
}

/** A settled 2×2 block at rows i − 1, i brought to standard form, its rotation applied across H and into Z. */
function settlePair(state: Iteration, i: number): void {
  const { h, z } = state;
  const block = standardBlock(entry(h, i - 1, i - 1), entry(h, i - 1, i), entry(h, i, i - 1), entry(h, i, i));
  [
    [i - 1, i - 1, block.a],
    [i - 1, i, block.b],
    [i, i - 1, block.c],
    [i, i, block.d],
  ].forEach(([row = 0, col = 0, value = 0]) => setEntry(h, row, col, value));
  const [upper, lower] = [h[i - 1] ?? [], h[i] ?? []];
  range(i + 1, h.length - 1).forEach((j) => {
    const [x, y] = [upper[j] ?? 0, lower[j] ?? 0];
    [upper[j], lower[j]] = [block.cs * x + block.sn * y, block.cs * y - block.sn * x];
  });
  rotateColumns(h.slice(0, i - 1), i - 1, i, block.cs, block.sn);
  rotateColumns(z.slice(state.lo, state.hi + 1), i - 1, i, block.cs, block.sn);
}

/** Steps on the block ending at row i, each searching for a split no lower than the last one found, until a 1×1 or 2×2 block splits off; that block's first row, or null when
 *  the budget runs out. */
function deflate(state: Iteration, i: number, budget: number): number | null {
  let l = state.lo;
  for (let step = 0; step <= budget; step += 1) {
    l = deflationRow(state, i, l);
    if (l > state.lo) setEntry(state.h, l, l - 1, 0);
    if (l >= i - 1) return l;
    qrStep(state, i, l);
  }
  return null;
}

/** lahqr on rows and columns lo..hi of the upper Hessenberg `h`, Z gathering the transformations on its rows
 *  lo..hi; false when a block does not settle within the budget (hseqr's rescue by another iteration is not taken). */
export function schurIteration(h: Matrix, z: Matrix, lo: number, hi: number): boolean {
  if (lo >= hi) return true;
  range(lo, hi - 3).forEach((j) => [setEntry(h, j + 2, j, 0), setEntry(h, j + 3, j, 0)]);
  if (lo <= hi - 2) setEntry(h, hi, hi - 2, 0);
  const rows = hi - lo + 1;
  const state: Iteration = { h, z, lo, hi, smallest: SAFE_MINIMUM * (rows / ULP), sinceDeflation: 0 };
  const budget = STEPS_PER_ROW * Math.max(MIN_BUDGET_ROWS, rows);
  let i = hi;
  while (i >= lo) {
    const l = deflate(state, i, budget);
    if (l === null) return false;
    if (l === i - 1) settlePair(state, i);
    state.sinceDeflation = 0;
    i = l - 1;
  }
  return true;
}
