/**
 * Whittaker-Henderson smoothing as scipy's `signal.whittaker_henderson` with a given λ: the x minimising
 * Σ (yᵢ − xᵢ)² + λ Σ (Δᵖ xᵢ)². Its normal equations (I + λDᵀD) x = y have condition 1 + λ·4ᵖ at most, and the solver is
 * chosen by it: near the identity (λ·4ᵖ ≤ 1) their band is factored by LDLᵀ as scipy does, accurate to each value's
 * own size; beyond that the least-squares form [I; √λ·D] x ≈ [y; 0] is reduced by Givens rotations, whose condition
 * is the square root; and where even that passes 2^32 the answer is scipy's limit, the least-squares polynomial of
 * degree p − 1, which scipy switches to there too (its factorisation fails, or λ·ε passes 8). Pure.
 */

import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { dot, euclidean, transpose } from "./linear-algebra-math";
import { tallKeptSvd } from "./svd-math";

// The factorisations, and the polynomial limit's sweeps, cost about n·(p + 1)² steps; past this many the call is
// #NUM!, so a sheet cannot stall.
export const WHITTAKER_WORK_LIMIT = 4_000_000;
// log₂ of λ·4ᵖ past which the rotations' condition, its square root, passes 2^32 and half the digits are gone.
const LOST_DIGITS_LOG2 = 64;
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

/** A symmetric band matrix: entry(i, k) is the entry at row i, column i − k, for k from 0 to width. */
interface Band {
  size: number;
  width: number;
  entry: (i: number, k: number) => number;
}

/** Σ wᵢ₋ᵣ·wᵢ₋ₖ₋ᵣ over the difference rows r that reach both columns i and i − k, r ascending. */
function penaltyAt(weights: readonly number[], lastRow: number, i: number, k: number): number {
  const first = Math.max(0, i - weights.length + 1);
  const rows = Array.from({ length: Math.max(0, Math.min(i - k, lastRow) - first + 1) }, (_, at) => first + at);
  return rows.reduce((sum, r) => sum + (weights[i - r] ?? 0) * (weights[i - k - r] ?? 0), 0);
}

/** I + λ DᵀD for D the (size − p) × size p-th difference matrix. Rows every difference row reaches share one sum per
 *  diagonal, worked out once. */
function penalisedBand(size: number, lambda: number, weights: readonly number[]): Band {
  const width = weights.length - 1;
  const lastRow = size - 1 - width;
  const interior = Array.from({ length: width + 1 }, (_, k) => penaltyAt(weights, width, width, k));
  const entry = (i: number, k: number): number => {
    const product = i >= width && i - k <= lastRow ? (interior[k] ?? 0) : penaltyAt(weights, lastRow, i, k);
    return (k === 0 ? 1 : 0) + lambda * product;
  };
  return { size, width, entry };
}

interface Factors {
  /** lower[i][k − 1] is L at row i, column i − k. */
  lower: number[][];
  diagonal: number[];
}

const lowerAt = ({ lower }: Factors, i: number, j: number): number => (i === j ? 1 : (lower[i]?.[i - j - 1] ?? 0));

/** The LDLᵀ factors of a symmetric positive definite band. */
function factored({ size, width, entry }: Band): Factors {
  const factors: Factors = { lower: [], diagonal: [] };
  Array.from({ length: size }).forEach((_, i) => {
    const row: number[] = Array.from({ length: Math.min(width, i) }, () => 0);
    factors.lower.push(row);
    const reach = Math.max(0, i - width);
    const carried = (j: number): number =>
      Array.from({ length: j - reach }, (__, at) => reach + at).reduce(
        (sum, m) => sum + lowerAt(factors, i, m) * lowerAt(factors, j, m) * (factors.diagonal[m] ?? 0),
        0,
      );
    Array.from({ length: i - reach }, (__, at) => reach + at).forEach((j) => {
      row[i - j - 1] = (entry(i, i - j) - carried(j)) / (factors.diagonal[j] ?? 1);
    });
    factors.diagonal.push(entry(i, 0) - carried(i));
  });
  return factors;
}

/** x solving L D Lᵀ x = y, for factors of a band `width` wide. */
function solved(factors: Factors, width: number, values: readonly number[]): number[] {
  const forward: number[] = [];
  values.forEach((value, i) => forward.push(value - (factors.lower[i] ?? []).reduce((sum, entry, at) => sum + entry * (forward[i - at - 1] ?? 0), 0)));
  const backward: number[] = values.map(() => 0);
  forward.forEach((_, at) => {
    const i = values.length - 1 - at;
    const below = Array.from({ length: Math.min(width, values.length - 1 - i) }, (__, offset) => i + offset + 1);
    const later = below.reduce((sum, q) => sum + lowerAt(factors, q, i) * (backward[q] ?? 0), 0);
    backward[i] = (forward[i] ?? 0) / (factors.diagonal[i] ?? 1) - later;
  });
  return backward;
}

/** The least-squares polynomial of degree order − 1 through the values at 0, 1, …, as numpy's Polynomial.fit: x mapped
 *  onto [−1, 1], Vandermonde columns scaled to unit length, singular values at or below n·ε of the largest dropped. The
 *  fit is the projection onto the kept left singular vectors, so no left vector is completed for the rest. */
function polynomialLimit(values: readonly number[], order: number): number[] {
  const step = 2 / (values.length - 1);
  const powers = Array.from({ length: order - 1 }).reduce<number[][]>(
    (columns) => [...columns, values.map((_, at) => (columns.at(-1)?.[at] ?? 1) * (at * step - 1))],
    [],
  );
  const columns = [values.map(() => 1), ...powers].map((column) => {
    const length = euclidean(column) || 1;
    return column.map((value) => value / length);
  });
  const svd = tallKeptSvd(transpose(columns), values.length * Number.EPSILON);
  if (isSpreadsheetErrorValue(svd)) return values.map(() => Number.NaN);
  const weights = transpose(svd.u).map((direction) => dot(direction, values));
  return svd.u.map((row) => dot(row, weights));
}

/** Whether the smoothing of `count` values at `order` fits the work limit. */
export const fitsWorkLimit = (count: number, order: number): boolean => count * (order + 1) ** 2 <= WHITTAKER_WORK_LIMIT;

const timesPowerOfTwo = (value: number, exponent: number): number => value * 2 ** Math.trunc(exponent / 2) * 2 ** (exponent - Math.trunc(exponent / 2));

/** log₂(λ·4ᵖ), the log of the normal equations' condition less 1. */
const penaltyLog2 = (lambda: number, order: number): number => Math.log2(lambda) + 2 * order;

/** The smooth by the solver the conditioning calls for (see the header). */
function solvedSmooth(values: readonly number[], lambda: number, order: number): number[] {
  const log2 = penaltyLog2(lambda, order);
  if (log2 > LOST_DIGITS_LOG2) return polynomialLimit(values, order);
  if (log2 <= 0) return solved(factored(penalisedBand(values.length, lambda, differenceWeights(order))), order, values);
  return backSubstituted(reduced(values, lambda, order));
}

/** The smooth of values less `centre`, times 2^−shift, scaled back and the centre restored; every solver commutes with
 *  both, since constants are smoothed to themselves. */
function shiftedSmooth(values: readonly number[], lambda: number, order: number, [centre, shift]: readonly [number, number]): number[] {
  const shifted = values.map((value) => timesPowerOfTwo(value - centre, -shift));
  return solvedSmooth(shifted, lambda, order).map((value) => timesPowerOfTwo(value, shift) + centre);
}

/** The smallest and the largest value. */
const rangeOf = (values: readonly number[]): [number, number] =>
  values.reduce<[number, number]>(([low, high], value) => [Math.min(low, value), Math.max(high, value)], [Infinity, -Infinity]);

/** The Whittaker-Henderson smooth of `values` (more than `order` of them) with penalty `lambda`, 0 or more; a constant
 *  series is its own. Tiny values are shifted up first; where values near the largest number overflow on the way,
 *  they are solved again about their midpoint, shifted to about 1. */
export function whittaker(values: readonly number[], lambda: number, order: number): number[] {
  if (lambda === 0 || values.every((value) => value === values[0])) return [...values];
  const [low, high] = rangeOf(values);
  const exponent = Math.floor(Math.log2(Math.max(-low, high)));
  const direct = shiftedSmooth(values, lambda, order, [0, Math.min(0, exponent + SMALLEST_SAFE_EXPONENT)]);
  const centre = low / 2 + high / 2;
  return direct.every(Number.isFinite) ? direct : shiftedSmooth(values, lambda, order, [centre, Math.floor(Math.log2(high / 2 - low / 2))]);
}
