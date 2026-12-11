/**
 * The eigenvalues and eigenvectors of a general real square matrix, as numpy.linalg.eig answers them through
 * LAPACK's geev: the matrix balanced and reduced to upper Hessenberg form (hessenberg-math.ts), then the
 * Francis double-shift QR iteration (EISPACK's hqr2) splits it into 1×1 and 2×2 blocks, a 2×2 block with
 * complex eigenvalues giving a conjugate pair, while the transformations are gathered for the vectors
 * (eigenvector-math.ts). A matrix whose largest magnitude lies outside the range geev leaves alone is first
 * shifted by a power of two to that range's edge, as geev scales it, so no step overflows while entries far
 * below the largest stay clear of underflow. Pure.
 */

import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { Complex } from "./complexNumber";
import { scaleExponent } from "./equilibration";
import { quasiTriangularVectors } from "./eigenvector-math";
import { balance, entry, reduceToHessenberg, setEntry } from "./hessenberg-math";
import { shiftedMatrix } from "./linear-algebra-math";
import type { Matrix } from "./matrix-math";
import { timesPowerOfTwo } from "./scaledNumber";

// geev's range for the largest magnitude, √safmin/ε to its reciprocal, as powers of two (about 1e±138).
const LARGEST_EXPONENT = 459;
const SMALLEST_EXPONENT = -LARGEST_EXPONENT;

// EISPACK's bound on the QR steps spent on one eigenvalue (or pair) before it gives up.
const MAX_QR_STEPS = 30;
// After this many steps without a split, EISPACK takes an exceptional shift to break a cycle.
const EXCEPTIONAL_STEPS = new Set([10, 20]);
const EXCEPTIONAL_SHIFT = 0.75;
const EXCEPTIONAL_PRODUCT = -0.4375;
const HALF = 0.5;

/** The real Schur form the iteration leaves: the quasi-triangular matrix, the transformations gathered, and
 *  the eigenvalues by position on its diagonal (a complex pair's first with the positive imaginary part). */
export interface Schur {
  t: Matrix;
  z: Matrix;
  re: number[];
  im: number[];
  /** The 1-norm of the Hessenberg matrix's upper part, before the iteration. */
  norm: number;
}

/** The iteration's state: the Schur form worked down from row `last`, the shift taken out so far. */
interface Iteration extends Schur {
  last: number;
  shift: number;
  steps: number;
  maxSteps: number;
}

/** The shifts of one double step: the trailing 2×2 block's x, y and the product w of its off-diagonal pair. */
interface Shifts {
  x: number;
  y: number;
  w: number;
}

/** The first column of the double-shift polynomial at row m, scaled: p, q, r. */
interface Bulge {
  m: number;
  p: number;
  q: number;
  r: number;
}

/** One reflector of the chase: H = I − (applied through x, y, z and q, r as hqr2 writes it). */
interface Reflection {
  x: number;
  y: number;
  z: number;
  q: number;
  r: number;
}

const sign = (size: number, of: number): number => (of >= 0 ? Math.abs(size) : -Math.abs(size));
const abs = Math.abs;

/** The lowest row l at or above `last` whose subdiagonal entry is negligible (set to 0), or 0. */
function splitRow({ t: a, last, norm }: Iteration): number {
  const rows = Array.from({ length: last }, (_, offset) => last - offset);
  const l = rows.find((row) => abs(entry(a, row, row - 1)) <= Number.EPSILON * (abs(entry(a, row - 1, row - 1)) + abs(entry(a, row, row)) || norm));
  if (l === undefined) return 0;
  setEntry(a, l, l - 1, 0);
  return l;
}

/** Adds the shift taken out back onto a settled diagonal entry, and records its eigenvalue. */
function settleEntry(state: Iteration, n: number): number {
  const value = entry(state.t, n, n) + state.shift;
  setEntry(state.t, n, n, value);
  return value;
}

function settleOne(state: Iteration): void {
  const n = state.last;
  state.re[n] = settleEntry(state, n);
  state.im[n] = 0;
  state.last -= 1;
  state.steps = 0;
}

/** The plane rotation acting on columns (or rows) i and j of `rows`, row by row. */
function rotateColumns(rows: Matrix, i: number, j: number, cos: number, sin: number): void {
  rows.forEach((cells) => {
    const [first = 0, second = 0] = [cells[i], cells[j]];
    cells[i] = cos * first + sin * second;
    cells[j] = cos * second - sin * first;
  });
}

/** A real pair's block turned upper triangular, as hqr2 does, so each value has its own vector. */
function splitRealPair(state: Iteration, n: number, root: number): void {
  const x = entry(state.t, n, n - 1);
  const s = abs(x) + abs(root);
  const [p, q] = [x / s, root / s];
  const size = Math.sqrt(p * p + q * q);
  const [sin, cos] = [p / size, q / size];
  const rowPair = [state.t[n - 1] ?? [], state.t[n] ?? []];
  const pairColumns = rowPair[0]?.map((_, j) => [rowPair[0]?.[j] ?? 0, rowPair[1]?.[j] ?? 0]) ?? [];
  pairColumns.forEach(([top = 0, bottom = 0], j) => {
    if (j < n - 1) return;
    setEntry(state.t, n - 1, j, cos * top + sin * bottom);
    setEntry(state.t, n, j, cos * bottom - sin * top);
  });
  rotateColumns(state.t.slice(0, n + 1), n - 1, n, cos, sin);
  rotateColumns(state.z, n - 1, n, cos, sin);
}

/** The trailing 2×2 block's eigenvalues: a real pair (its block made triangular), or a conjugate pair. */
function settleTwo(state: Iteration): void {
  const { t: a, last: n } = state;
  const w = entry(a, n, n - 1) * entry(a, n - 1, n);
  const p = HALF * (entry(a, n - 1, n - 1) - entry(a, n, n));
  const q = p * p + w;
  const z = Math.sqrt(abs(q));
  const base = settleEntry(state, n);
  settleEntry(state, n - 1);
  if (q >= 0) {
    const root = p + sign(z, p);
    [state.re[n - 1], state.re[n]] = [base + root, root === 0 ? base + root : base - w / root];
    [state.im[n - 1], state.im[n]] = [0, 0];
    splitRealPair(state, n, root);
  } else {
    [state.re[n - 1], state.re[n]] = [base + p, base + p];
    [state.im[n - 1], state.im[n]] = [z, -z];
  }
  state.last -= 2;
  state.steps = 0;
}

/** The shifts for the next step: the trailing block's, or after 10 and 20 idle steps an exceptional one. */
function nextShifts(state: Iteration): Shifts {
  const { t: a, last: n } = state;
  if (!EXCEPTIONAL_STEPS.has(state.steps)) return { x: entry(a, n, n), y: entry(a, n - 1, n - 1), w: entry(a, n, n - 1) * entry(a, n - 1, n) };
  const x = entry(a, n, n);
  state.shift += x;
  a.slice(0, n + 1).forEach((cells, i) => (cells[i] = (cells[i] ?? 0) - x));
  const s = abs(entry(a, n, n - 1)) + abs(entry(a, n - 1, n - 2));
  return { x: EXCEPTIONAL_SHIFT * s, y: EXCEPTIONAL_SHIFT * s, w: EXCEPTIONAL_PRODUCT * s * s };
}

/** The bulge the step starts at row m: the scaled first column of (H − σ₁)(H − σ₂). */
function bulgeAt(a: Matrix, m: number, { x, y, w }: Shifts): Bulge {
  const z = entry(a, m, m);
  const r = x - z;
  const s = y - z;
  const p = (r * s - w) / entry(a, m + 1, m) + entry(a, m, m + 1);
  const q = entry(a, m + 1, m + 1) - z - r - s;
  const third = entry(a, m + 2, m + 1);
  const size = abs(p) + abs(q) + abs(third);
  return { m, p: p / size, q: q / size, r: third / size };
}

/** Whether a step may start at row m: two small consecutive subdiagonal entries split the matrix there. */
function startsHere(a: Matrix, { m, p, q, r }: Bulge): boolean {
  const u = abs(entry(a, m, m - 1)) * (abs(q) + abs(r));
  const v = abs(p) * (abs(entry(a, m - 1, m - 1)) + abs(entry(a, m, m)) + abs(entry(a, m + 1, m + 1)));
  return u <= Number.EPSILON * v;
}

/** The row from `last` − 2 up to l where the step starts, and its bulge. */
function startingBulge(a: Matrix, l: number, last: number, shifts: Shifts): Bulge {
  const rows = Array.from({ length: last - 1 - l }, (_, offset) => last - 2 - offset);
  const bulges = rows.map((m) => bulgeAt(a, m, shifts));
  return bulges.find((bulge) => startsHere(a, bulge)) ?? bulgeAt(a, l, shifts);
}

/** The reflector at row k: from the bulge's column at k = m, else from column k − 1; null when it is zero. */
function reflectorAt(a: Matrix, k: number, last: number, bulge: Bulge): { p: number; q: number; r: number; size: number } | null {
  if (k === bulge.m) return { ...bulge, size: 1 };
  const [p, q, r] = [entry(a, k, k - 1), entry(a, k + 1, k - 1), k + 1 === last ? 0 : entry(a, k + 2, k - 1)];
  const size = abs(p) + abs(q) + abs(r);
  return size === 0 ? null : { p: p / size, q: q / size, r: r / size, size };
}

/** The reflector from the right on columns k..k+2 of each of `rows`. */
function reflectColumns(rows: Matrix, k: number, third: boolean, u: Reflection): void {
  rows.forEach((cells) => {
    const p = u.x * (cells[k] ?? 0) + u.y * (cells[k + 1] ?? 0) + (third ? u.z * (cells[k + 2] ?? 0) : 0);
    if (third) cells[k + 2] = (cells[k + 2] ?? 0) - p * u.r;
    cells[k + 1] = (cells[k + 1] ?? 0) - p * u.q;
    cells[k] = (cells[k] ?? 0) - p;
  });
}

/** Applies the reflector at row k from the left (rows k..k+2, every column from k), from the right (rows up
 *  to k+3), and to the gathered transformations. */
function applyReflector(state: Iteration, k: number, u: Reflection): void {
  const { t: a, last } = state;
  const third = k + 1 !== last;
  a[0]?.forEach((_, j) => {
    if (j < k) return;
    const p = entry(a, k, j) + u.q * entry(a, k + 1, j) + (third ? u.r * entry(a, k + 2, j) : 0);
    if (third) setEntry(a, k + 2, j, entry(a, k + 2, j) - p * u.z);
    setEntry(a, k + 1, j, entry(a, k + 1, j) - p * u.y);
    setEntry(a, k, j, entry(a, k, j) - p * u.x);
  });
  reflectColumns(a.slice(0, Math.min(last, k + 3) + 1), k, third, u);
  reflectColumns(state.z, k, third, u);
}

/** One reflector of the bulge chase, at row k. */
function chaseAt(state: Iteration, l: number, k: number, bulge: Bulge): void {
  const found = reflectorAt(state.t, k, state.last, bulge);
  if (found === null) return;
  const s = sign(Math.hypot(found.p, found.q, found.r), found.p);
  if (s === 0) return;
  if (k !== bulge.m) setEntry(state.t, k, k - 1, -s * found.size);
  else if (l !== bulge.m) setEntry(state.t, k, k - 1, -entry(state.t, k, k - 1));
  const p = found.p + s;
  applyReflector(state, k, { x: p / s, y: found.q / s, z: found.r / s, q: found.q / p, r: found.r / p });
}

/** One Francis double-shift step on the active block from row l to `last`. */
function francisStep(state: Iteration, l: number): void {
  const shifts = nextShifts(state);
  state.steps += 1;
  const bulge = startingBulge(state.t, l, state.last, shifts);
  state.t.slice(bulge.m + 2, state.last + 1).forEach((cells, offset) => {
    const i = bulge.m + 2 + offset;
    cells[i - 2] = 0;
    if (offset > 0) cells[i - 3] = 0;
  });
  Array.from({ length: state.last - bulge.m }, (_, offset) => bulge.m + offset).forEach((k) => chaseAt(state, l, k, bulge));
}

/** Settles the trailing eigenvalue or pair, or takes one more step; false when the steps run out. */
function advance(state: Iteration): boolean {
  const l = splitRow(state);
  if (l === state.last) settleOne(state);
  else if (l === state.last - 1) settleTwo(state);
  else if (state.steps >= state.maxSteps) return false;
  else francisStep(state, l);
  return true;
}

/** The real Schur form of an upper Hessenberg matrix whose reduction is `z`; null when it does not settle. */
function schurOf(a: Matrix, z: Matrix, maxSteps: number): Schur | null {
  const norm = a.reduce((sum, cells, i) => sum + cells.reduce((rowSum, value, j) => rowSum + (j >= i - 1 ? abs(value) : 0), 0), 0);
  const zeros = a.map(() => 0);
  const state: Iteration = { t: a, z, re: [...zeros], im: [...zeros], norm, last: a.length - 1, shift: 0, steps: 0, maxSteps };
  while (state.last >= 0) if (!advance(state)) return null;
  return state;
}

/** numpy's order for complex values: by real part, then imaginary part. */
const byRealThenImaginary = (left: Complex, right: Complex): number => left.re - right.re || left.im - right.im;

const finiteComplex = ({ re, im }: Complex): boolean => Number.isFinite(re) && Number.isFinite(im);

export interface GeneralEigen {
  /** In numpy's sorted order (byRealThenImaginary). */
  values: Complex[];
  /** n × n, the unit vector of values[j] in column j. */
  vectors: Complex[][];
}

/** The power of two geev's scaling divides the matrix by: 0 inside its range, else to the nearer edge. */
function rangeShift(matrix: Matrix): number {
  const exponent = scaleExponent(matrix.flat());
  if (exponent > LARGEST_EXPONENT) return exponent - LARGEST_EXPONENT;
  return exponent < SMALLEST_EXPONENT ? exponent - SMALLEST_EXPONENT : 0;
}

/** The matrix shifted, balanced and reduced, with the transformations so far, then its Schur form; null when
 *  an entry is past the largest number (numpy's eig raises) or the iteration does not settle. */
function decomposed(matrix: Matrix, maxSteps: number): { schur: Schur; exponent: number; scales: number[] } | null {
  if (!matrix.flat().every(Number.isFinite)) return null;
  const exponent = rangeShift(matrix);
  const a = shiftedMatrix(matrix, -exponent);
  const scales = balance(a);
  const z = reduceToHessenberg(a);
  const schur = schurOf(a, z, maxSteps);
  return schur === null ? null : { schur, exponent, scales };
}

const valuesOf = ({ re, im }: Schur, exponent: number): Complex[] =>
  re.map((value, i) => ({ re: timesPowerOfTwo(value, exponent), im: timesPowerOfTwo(im[i] ?? 0, exponent) }));

/** The eigenvalues of a square matrix, in numpy's sorted order (byRealThenImaginary); #NUM! when an entry or
 *  an eigenvalue passes the largest number or the iteration does not settle within `maxSteps` per eigenvalue. */
export function generalEigenvalues(matrix: Matrix, maxSteps = MAX_QR_STEPS): Complex[] | SpreadsheetError {
  const found = decomposed(matrix, maxSteps);
  if (found === null) return NUM_ERROR;
  const values = valuesOf(found.schur, found.exponent);
  return values.every(finiteComplex) ? values.toSorted(byRealThenImaginary) : NUM_ERROR;
}

/** MEIG: the eigenvalues in numpy's sorted order and each one's unit eigenvector (eigenvector-math.ts); #NUM!
 *  as generalEigenvalues answers it. */
export function generalEigen(matrix: Matrix, maxSteps = MAX_QR_STEPS): GeneralEigen | SpreadsheetError {
  const found = decomposed(matrix, maxSteps);
  if (found === null) return NUM_ERROR;
  const values = valuesOf(found.schur, found.exponent);
  if (!values.every(finiteComplex)) return NUM_ERROR;
  const columns = quasiTriangularVectors(found.schur, found.scales);
  const order = values.map((_, index) => index).toSorted((left, right) => byRealThenImaginary(values[left] ?? left, values[right] ?? right));
  const vectors = order.map((index) => columns[index] ?? []);
  return {
    values: order.map((index) => values[index] ?? { re: 0, im: 0 }),
    vectors: (vectors[0] ?? []).map((_, row) => vectors.map((column) => column[row] ?? { re: 0, im: 0 })),
  };
}
