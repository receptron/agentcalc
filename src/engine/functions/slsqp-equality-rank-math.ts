/**
 * scipy's SLSQP stops with status 6 ("Singular matrix C in LSQ subproblem") where a diagonal entry of the linearised
 * equalities' RQ factor is below machine epsilon in absolute size (lsei in slsqp.c), and with status 2 before that
 * where there are more equality rows than variables. The RQ factor here is LAPACK's dgerq2 (Householder reflectors
 * from the last row up), but its rounding is not any one BLAS's: a BLAS kernel's summation order moves a diagonal by
 * the factor's rounding, so scipy's own verdict near epsilon differs between builds. A diagonal within that rounding
 * of epsilon is counted as below it, so a row that might be singular gives an error rather than a converged point.
 * Pure.
 */

/** sqrt(x² + y²) without overflow, as LAPACK's dlapy2. */
function hypotenuse(x: number, y: number): number {
  const larger = Math.max(Math.abs(x), Math.abs(y));
  const smaller = Math.min(Math.abs(x), Math.abs(y));
  return smaller === 0 || larger > Number.MAX_VALUE ? larger : larger * Math.sqrt(1 + (smaller / larger) ** 2);
}

// Blue's thresholds in reference dnrm2: entries between them are squared and summed as they are, without scaling.
const SMALLEST_UNSCALED = 2 ** -511;
const LARGEST_UNSCALED = 2 ** 486;

const isUnscaled = (value: number): boolean => value === 0 || (Math.abs(value) >= SMALLEST_UNSCALED && Math.abs(value) <= LARGEST_UNSCALED);

/** The Euclidean norm as reference dnrm2 takes it: the plain sum of squares where every entry is of ordinary size;
 *  scaled by the largest entry against overflow and underflow otherwise. */
function norm(values: readonly number[]): number {
  if (values.every(isUnscaled)) return Math.sqrt(values.reduce((sum, value) => sum + value * value, 0));
  const largest = values.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  if (largest === 0 || !Number.isFinite(largest)) return largest;
  return largest * Math.sqrt(values.reduce((sum, value) => sum + (value / largest) ** 2, 0));
}

/** dlarfg on a row's first `length` entries, its last the diagonal: the reflector's tail v (its last entry 1 is
 *  implied), tau, and the diagonal it leaves. */
function reflector(row: readonly number[], length: number): { v: number[]; tau: number; diagonal: number } {
  const alpha = row[length - 1] ?? 0;
  const tail = row.slice(0, length - 1);
  const tailNorm = norm(tail);
  if (tailNorm === 0) return { v: tail.map(() => 0), tau: 0, diagonal: alpha };
  const beta = -Math.sign(alpha || 1) * hypotenuse(alpha, tailNorm);
  const scale = 1 / (alpha - beta);
  return { v: tail.map((value) => value * scale), tau: (beta - alpha) / beta, diagonal: beta };
}

/** A row above, with the reflector (v, 1) applied from the right on its first `length` entries, as dlarf (dgemv,
 *  then dger) does. */
function reflected(row: readonly number[], v: readonly number[], tau: number, length: number): number[] {
  const full = [...v, 1];
  const w = full.reduce((sum, value, j) => sum + (row[j] ?? 0) * value, 0);
  return row.map((value, j) => (j < length ? value + w * (-tau * (full[j] ?? 0)) : value));
}

/** The diagonal of dgerq2's R for rows of at most as many entries as rows, from the last row up. */
function rqDiagonal(rows: readonly (readonly number[])[]): number[] {
  const columns = rows[0]?.length ?? 0;
  const work = rows.map((row) => [...row]);
  const diagonal: number[] = [];
  work.forEach((_, fromEnd) => {
    const at = work.length - 1 - fromEnd;
    const length = columns - work.length + at + 1;
    const { v, tau, diagonal: entry } = reflector(work[at] ?? [], length);
    diagonal.unshift(entry);
    if (tau !== 0) work.slice(0, at).forEach((row, above) => (work[above] = reflected(row, v, tau, length)));
  });
  return diagonal;
}

// A row's diagonal carries the rounding of the reflections that reduced it: a few ε of the row's own size for each
// entry summed into it, since a long row's small squares can each round away. The reflections keep that size.
const FACTOR_ROUNDING_SHARE = 64 * Number.EPSILON;
const ENTRY_ROUNDING_SHARE = Number.EPSILON;

/** How far the rows below a row magnify rounding into its diagonal: their largest norm over their smallest diagonal,
 *  as a small pivot below turns the reflectors that reach the row by the rounding beside it. */
function amplification(rows: readonly (readonly number[])[], diagonal: readonly number[], at: number): number {
  const below = rows.slice(at + 1);
  if (below.length === 0) return 1;
  const largestNorm = below.reduce((most, row) => Math.max(most, norm(row)), 0);
  const smallestPivot = diagonal.slice(at + 1).reduce((least, entry) => Math.min(least, Math.abs(entry)), Infinity);
  return Math.max(1, largestNorm / smallestPivot);
}

/** The size below which a row's diagonal counts as singular: epsilon, widened by the factor's rounding. */
const singularBelow = (row: readonly number[], magnified: number): number =>
  Number.EPSILON + (FACTOR_ROUNDING_SHARE + ENTRY_ROUNDING_SHARE * row.length) * Math.max(norm(row), Number.EPSILON) * magnified;

/** Whether there are more rows than variables (status 2), or some diagonal entry of the rows' RQ factor is below
 *  machine epsilon, or within the factor's rounding of it, or is not a number (status 6). */
export function isEqualitySingular(rows: readonly (readonly number[])[]): boolean {
  if (rows.length > (rows[0]?.length ?? 0)) return true;
  const diagonal = rqDiagonal(rows);
  return diagonal.some((entry, at) => !(Math.abs(entry) >= singularBelow(rows[at] ?? [], amplification(rows, diagonal, at))));
}
