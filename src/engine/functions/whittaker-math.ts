/**
 * Whittaker-Henderson smoothing as scipy's `signal.whittaker_henderson` with a given λ: the x minimising
 * Σ (yᵢ − xᵢ)² + λ Σ (Δᵖ xᵢ)², the least-squares solution of [I; √λ·D] x = [y; 0]. It is solved by Givens rotations
 * into a banded R rather than from the normal equations (I + λDᵀD) x = y that scipy factors, so its conditioning is the
 * square root of theirs. Past λ·ε > 8, where scipy switches to the least-squares polynomial of degree p − 1, the
 * stable solve approaches that same limit, so no switch is needed. Pure.
 */

// The rotations cost about n·(p + 1)² steps; past this many the call is #NUM!, so a sheet cannot stall.
export const WHITTAKER_WORK_LIMIT = 4_000_000;
// Values whose largest is below 2^−this are shifted up to it, so rotations of subnormals keep their digits.
const SMALLEST_SAFE_EXPONENT = 500;

/** The coefficients of the p-th forward difference, (−1)^(p−m) C(p, m) for m from 0 to p. */
export function differenceWeights(order: number): number[] {
  return Array.from({ length: order }).reduce<number[]>((weights) => [...weights, 0].map((weight, m) => (weights[m - 1] ?? 0) - weight), [1]);
}

/** A banded upper-triangular R: row j holds columns j to j + p, with its share of Qᵀ[y; 0]. */
interface BandedR {
  rows: (number[] | undefined)[];
  rhs: number[];
}

/** One step of adding a row: rotate it against R's row at `column` (or take that row's place when it is empty), then
 *  drop its now-zero first entry. Answers the row left over, or null once placed or zero. */
function rotateInto(r: BandedR, column: number, row: number[], rhs: number): [number[], number] | null {
  const existing = r.rows[column];
  if (existing === undefined) {
    r.rows[column] = row;
    r.rhs[column] = rhs;
    return null;
  }
  const [lead = 0, incoming = 0] = [existing[0], row[0]];
  const length = Math.hypot(lead, incoming);
  const [cosine, sine] = length === 0 ? [1, 0] : [lead / length, incoming / length];
  const leftover = row.map((value, k) => cosine * value - sine * (existing[k] ?? 0));
  existing.forEach((value, k) => (existing[k] = cosine * value + sine * (row[k] ?? 0)));
  const ownRhs = r.rhs[column] ?? 0;
  r.rhs[column] = cosine * ownRhs + sine * rhs;
  const rest = [...leftover.slice(1), 0];
  // A row with no entries left carries only residual, which the solution does not need.
  return rest.some((value) => value !== 0) ? [rest, cosine * rhs - sine * ownRhs] : null;
}

/** Adds a row whose entries start at `column` to R, rotating it down the band until it is placed or zero; it never
 *  travels more than about p + 1 rows, since the rows past those it reaches are still empty. */
function addRow(r: BandedR, column: number, row: number[], rhs: number): void {
  if (column >= r.rows.length) return;
  const next: [number[], number] | null = row[0] === 0 && r.rows[column] !== undefined ? [[...row.slice(1), 0], rhs] : rotateInto(r, column, row, rhs);
  if (next !== null) addRow(r, column + 1, ...next);
}

/** R and Qᵀ[y; 0] for [I; √λ·D], rows added in order of their first column. */
function reduced(values: readonly number[], lambda: number, order: number): BandedR {
  const scaled = differenceWeights(order).map((weight) => weight * Math.sqrt(lambda));
  const r: BandedR = { rows: values.map(() => undefined), rhs: values.map(() => 0) };
  values.forEach((value, i) => {
    addRow(r, i, [1, ...scaled.map(() => 0)], value);
    if (i + order < values.length) addRow(r, i, [...scaled], 0);
  });
  return r;
}

/** x solving R x = Qᵀ[y; 0] by back substitution. */
function backSubstituted({ rows, rhs }: BandedR): number[] {
  const x: number[] = rows.map(() => 0);
  rows.forEach((_, at) => {
    const j = rows.length - 1 - at;
    const row = rows[j] ?? [1];
    const later = row.slice(1).reduce((sum, entry, k) => sum + entry * (x[j + k + 1] ?? 0), 0);
    x[j] = ((rhs[j] ?? 0) - later) / (row[0] ?? 1);
  });
  return x;
}

/** Whether the smoothing of `count` values at `order` fits the work limit. */
export const fitsWorkLimit = (count: number, order: number): boolean => count * (order + 1) ** 2 <= WHITTAKER_WORK_LIMIT;

const timesPowerOfTwo = (value: number, exponent: number): number => value * 2 ** Math.trunc(exponent / 2) * 2 ** (exponent - Math.trunc(exponent / 2));

/** The smooth of values times 2^−shift, scaled back; the linear solve commutes with it. */
function shiftedSmooth(values: readonly number[], lambda: number, order: number, shift: number): number[] {
  const shifted = values.map((value) => timesPowerOfTwo(value, -shift));
  return backSubstituted(reduced(shifted, lambda, order)).map((value) => timesPowerOfTwo(value, shift));
}

/** At order 1 the smooth is a weighted average of the values ((I + λDᵀD)⁻¹ is nonnegative with unit row sums), so it
 *  is kept within their range, which rounding near the largest number can step past. */
function withinRange(smooth: readonly number[], values: readonly number[], order: number): number[] {
  if (order !== 1) return [...smooth];
  const [low, high] = [Math.min(...values), Math.max(...values)];
  return smooth.map((value) => Math.min(high, Math.max(low, value)));
}

/** The Whittaker-Henderson smooth of `values` (more than `order` of them) with penalty `lambda`, 0 or more; a constant
 *  series is its own. Tiny values are shifted up first; where values near the largest number overflow on the way,
 *  they are solved again shifted to about 1. */
export function whittaker(values: readonly number[], lambda: number, order: number): number[] {
  if (lambda === 0 || values.every((value) => value === values[0])) return [...values];
  const exponent = Math.floor(Math.log2(values.reduce((most, value) => Math.max(most, Math.abs(value)), 0)));
  const direct = shiftedSmooth(values, lambda, order, Math.min(0, exponent + SMALLEST_SAFE_EXPONENT));
  const smooth = direct.every(Number.isFinite) ? direct : shiftedSmooth(values, lambda, order, exponent);
  return withinRange(smooth, values, order);
}
