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

/** dgerq2's R for rows of at most as many entries as rows, from the last row up: each row as it stood when its own
 *  reflector was taken (its entries right of the diagonal are R's), and the diagonal. */
function rqFactor(rows: readonly (readonly number[])[]): { reduced: number[][]; diagonal: number[] } {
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
  return { reduced: work, diagonal };
}

// Each row's R is exact for the row moved by a few ε of its own size for each entry summed into it (a long row's small
// squares can each round away); a row's diagonal also moves with the rows below in proportion to its weight on each.
const FACTOR_ROUNDING_SHARE = 64 * Number.EPSILON;
const ENTRY_ROUNDING_SHARE = Number.EPSILON;

/** The weights of the rows below row `at` in its part along their diagonals: R's triangular system solved forward. */
function weightsBelow(reduced: readonly (readonly number[])[], diagonal: readonly number[], at: number): number[] {
  const offset = (reduced[0]?.length ?? 0) - reduced.length;
  const weights: number[] = [];
  diagonal.slice(at + 1).forEach((pivot, step) => {
    const below = at + 1 + step;
    const column = offset + below;
    const carried = weights.reduce((sum, weight, k) => sum + weight * (reduced[at + 1 + k]?.[column] ?? 0), 0);
    weights.push(((reduced[at]?.[column] ?? 0) - carried) / pivot);
  });
  return weights;
}

/** The size below which row `at`'s diagonal counts as singular: epsilon, widened by the rounding of the row and of
 *  the rows below as weighted in it. */
function singularBelow(rows: readonly (readonly number[])[], reduced: readonly (readonly number[])[], diagonal: readonly number[], at: number): number {
  const share = FACTOR_ROUNDING_SHARE + ENTRY_ROUNDING_SHARE * (rows[0]?.length ?? 0);
  const carried = weightsBelow(reduced, diagonal, at).reduce((sum, weight, k) => sum + Math.abs(weight) * norm(rows[at + 1 + k] ?? []), 0);
  return Number.EPSILON + share * (Math.max(norm(rows[at] ?? []), Number.EPSILON) + carried);
}

/** Whether there are more rows than variables (status 2), or some diagonal entry of the rows' RQ factor is below
 *  machine epsilon, or within the factor's rounding of it, or is not a number (status 6). */
export function isEqualitySingular(rows: readonly (readonly number[])[]): boolean {
  if (rows.length > (rows[0]?.length ?? 0)) return true;
  const { reduced, diagonal } = rqFactor(rows);
  return diagonal.some((entry, at) => !(Math.abs(entry) >= singularBelow(rows, reduced, diagonal, at)));
}
