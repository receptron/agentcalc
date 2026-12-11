/**
 * The eigenvectors of a general real matrix from its real Schur form (general-eigen-math.ts), as EISPACK's
 * hqr2 finds them: back substitution on the quasi-triangular matrix (a real vector for a real eigenvalue, the
 * real and imaginary parts of a complex one side by side for a conjugate pair), then the gathered
 * transformations and the balancing undone. Each vector is scaled to unit length and turned so that its
 * component of largest magnitude is real and positive, as numpy leaves the phase to the implementation. Pure.
 */

import type { Complex } from "./complexNumber";
import { divide } from "./complex-math";
import { entry, setEntry } from "./hessenberg-math";
import { euclidean } from "./linear-algebra-math";
import type { Matrix } from "./matrix-math";
import type { Schur } from "./general-eigen-math";

// Components within this share of the largest magnitude tie for the phase rule, so rounding cannot flip it.
const PHASE_TIE_TOLERANCE = 1e-9;
const TWO = 2;

/** What back substitution carries from one row to the next: the left edge of the solved part and the second
 *  row of a 2×2 block, met first going up. */
interface Carry {
  l: number;
  w: number;
  r: number;
  s: number;
  ra: number;
  sa: number;
}

const ZERO_CARRY: Carry = { l: 0, w: 0, r: 0, s: 0, ra: 0, sa: 0 };

const quotient = (a: Complex, b: Complex): Complex => divide(a, b) ?? { re: 0, im: 0 };

/** Σ h[i][j]·h[j][col] over j from `from` to `to`. */
const rowTimesColumn = (h: Matrix, i: number, col: number, from: number, to: number): number =>
  Array.from({ length: to - from + 1 }, (_, offset) => from + offset).reduce((sum, j) => sum + entry(h, i, j) * entry(h, j, col), 0);

/** hqr2's overflow control: the solved part of the columns scaled down when its entry at row i grows past √(1/ε). */
function keepInRange(h: Matrix, i: number, last: number, columns: readonly number[]): void {
  const t = Math.max(...columns.map((col) => Math.abs(entry(h, i, col))));
  if (Number.EPSILON * t * t <= 1) return;
  Array.from({ length: last - i + 1 }, (_, offset) => i + offset).forEach((j) => columns.forEach((col) => setEntry(h, j, col, entry(h, j, col) / t)));
}

/** Row i of the real vector of the eigenvalue p in column n. */
function realRow(h: Matrix, schur: Schur, n: number, i: number, carry: Carry): Carry {
  const w = entry(h, i, i) - (schur.re[n] ?? 0);
  const r = rowTimesColumn(h, i, n, carry.l, n);
  const im = schur.im[i] ?? 0;
  if (im < 0) return { ...carry, w, r, s: r };
  if (im === 0) setEntry(h, i, n, w !== 0 ? -r / w : -r / (Number.EPSILON * schur.norm));
  else {
    const [x, y] = [entry(h, i, i + 1), entry(h, i + 1, i)];
    const gap = (schur.re[i] ?? 0) - (schur.re[n] ?? 0);
    const t = (x * carry.s - carry.w * r) / (gap * gap + im * im);
    setEntry(h, i, n, t);
    setEntry(h, i + 1, n, Math.abs(x) > Math.abs(carry.w) ? (-r - w * t) / x : (-carry.s - y * t) / carry.w);
  }
  keepInRange(h, i, n, [n]);
  return { ...carry, l: i };
}

/** The real vector of the real eigenvalue at n: 1 at row n, then each row above by back substitution. */
function realVector(h: Matrix, schur: Schur, n: number): void {
  setEntry(h, n, n, 1);
  Array.from({ length: n }, (_, offset) => n - 1 - offset).reduce((carry, i) => realRow(h, schur, n, i, carry), { ...ZERO_CARRY, l: n });
}

/** Sets rows i of columns n − 1 and n (the real and imaginary parts) to `value`. */
function setPair(h: Matrix, i: number, n: number, value: Complex): void {
  setEntry(h, i, n - 1, value.re);
  setEntry(h, i, n, value.im);
}

/** Rows i and i + 1 of a complex vector where row i starts a 2×2 block of the Schur form. */
function complexBlockRows(h: Matrix, schur: Schur, n: number, i: number, carry: Carry): void {
  const [p, q] = [schur.re[n] ?? 0, schur.im[n] ?? 0];
  const [x, y, z] = [entry(h, i, i + 1), entry(h, i + 1, i), carry.w];
  const gap = (schur.re[i] ?? 0) - p;
  const im = schur.im[i] ?? 0;
  const w = entry(h, i, i) - p;
  const [ra, sa] = [rowTimesColumn(h, i, n - 1, carry.l, n), rowTimesColumn(h, i, n, carry.l, n)];
  const vi = gap * TWO * q;
  const vrExact = gap * gap + im * im - q * q;
  const vr = vrExact === 0 && vi === 0 ? Number.EPSILON * schur.norm * (Math.abs(w) + Math.abs(q) + Math.abs(x) + Math.abs(y) + Math.abs(z)) : vrExact;
  const top = quotient({ re: x * carry.r - z * ra + q * sa, im: x * carry.s - z * sa - q * ra }, { re: vr, im: vi });
  setPair(h, i, n, top);
  if (Math.abs(x) > Math.abs(z) + Math.abs(q)) setPair(h, i + 1, n, { re: (-ra - w * top.re + q * top.im) / x, im: (-sa - w * top.im - q * top.re) / x });
  else setPair(h, i + 1, n, quotient({ re: -carry.r - y * top.re, im: -carry.s - y * top.im }, { re: z, im: q }));
}

/** Row i of the complex vector of the eigenvalue at n (columns n − 1 and n hold its real and imaginary parts). */
function complexRow(h: Matrix, schur: Schur, n: number, i: number, carry: Carry): Carry {
  const im = schur.im[i] ?? 0;
  const w = entry(h, i, i) - (schur.re[n] ?? 0);
  if (im < 0) return { ...carry, w, r: rowTimesColumn(h, i, n - 1, carry.l, n), s: rowTimesColumn(h, i, n, carry.l, n) };
  if (im === 0) {
    const [ra, sa] = [rowTimesColumn(h, i, n - 1, carry.l, n), rowTimesColumn(h, i, n, carry.l, n)];
    setPair(h, i, n, quotient({ re: -ra, im: -sa }, { re: w, im: schur.im[n] ?? 0 }));
  } else complexBlockRows(h, schur, n, i, carry);
  keepInRange(h, i, n, [n - 1, n]);
  return { ...carry, l: i };
}

/** The complex vector of the eigenvalue at n (the second of its pair, its imaginary part below 0): the last
 *  two rows from the 2×2 block, then each row above by back substitution. */
function complexVector(h: Matrix, schur: Schur, n: number): void {
  const [p, q] = [schur.re[n] ?? 0, schur.im[n] ?? 0];
  const below = entry(h, n, n - 1);
  if (Math.abs(below) > Math.abs(entry(h, n - 1, n))) setPair(h, n - 1, n, { re: q / below, im: -(entry(h, n, n) - p) / below });
  else setPair(h, n - 1, n, quotient({ re: 0, im: -entry(h, n - 1, n) }, { re: entry(h, n - 1, n - 1) - p, im: q }));
  setPair(h, n, n, { re: 0, im: 1 });
  Array.from({ length: Math.max(0, n - 1) }, (_, offset) => n - 2 - offset).reduce((carry, i) => complexRow(h, schur, n, i, carry), {
    ...ZERO_CARRY,
    l: n - 1,
  });
}

/** The vector as a unit vector whose component of largest magnitude (the first of those tying) is real and positive. */
function normalized(vector: readonly Complex[]): Complex[] {
  const size = euclidean(vector.flatMap(({ re, im }) => [re, im]));
  if (size === 0) return [...vector];
  const magnitudes = vector.map(({ re, im }) => Math.hypot(re, im));
  const floor = Math.max(...magnitudes) * (1 - PHASE_TIE_TOLERANCE);
  const lead = vector[magnitudes.findIndex((magnitude) => magnitude >= floor)] ?? { re: 1, im: 0 };
  const turn = { re: lead.re / Math.hypot(lead.re, lead.im), im: -lead.im / Math.hypot(lead.re, lead.im) };
  return vector.map(({ re, im }) => ({ re: (re * turn.re - im * turn.im) / size + 0, im: (re * turn.im + im * turn.re) / size + 0 }));
}

/** Column j of `matrix`. */
const columnOf = (matrix: Matrix, j: number): number[] => matrix.map((row) => row[j] ?? 0);

/** The vectors of the quasi-triangular form by back substitution, column by column from the last, then
 *  carried back through the gathered transformations: Z·T, T's upper part only. */
function backTransformed(schur: Schur): Matrix {
  const h = schur.t.map((row) => [...row]);
  Array.from({ length: h.length }, (_, offset) => h.length - 1 - offset).forEach((n) => {
    const q = schur.im[n] ?? 0;
    if (q === 0) realVector(h, schur, n);
    else if (q < 0) complexVector(h, schur, n);
  });
  return schur.z.map((row) => h.map((_, j) => row.reduce((sum, value, k) => (k <= j ? sum + value * entry(h, k, j) : sum), 0)));
}

/** The eigenvector at each position of the Schur form, as unit columns of the original matrix: real for a real
 *  eigenvalue; for a conjugate pair hqr2 leaves the real and imaginary parts in the pair's two columns, the
 *  vector of the first (its imaginary part above 0) and the second's its conjugate. */
export function quasiTriangularVectors(schur: Schur, scales: readonly number[]): Complex[][] {
  const back = schur.norm === 0 ? schur.z : backTransformed(schur);
  const scaled = back.map((row, i) => row.map((value) => value * (scales[i] ?? 1)));
  return scaled.map((_, j) => {
    const im = schur.im[j] ?? 0;
    if (im === 0) return normalized(columnOf(scaled, j).map((re) => ({ re, im: 0 })));
    const [real, imaginary] = im < 0 ? [columnOf(scaled, j - 1), columnOf(scaled, j)] : [columnOf(scaled, j), columnOf(scaled, j + 1)];
    return normalized(real.map((re, i) => ({ re, im: im > 0 ? (imaginary[i] ?? 0) : -(imaginary[i] ?? 0) })));
  });
}
