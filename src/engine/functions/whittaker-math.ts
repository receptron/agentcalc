/**
 * Whittaker-Henderson smoothing as scipy's `signal.whittaker_henderson` with a given λ: the x minimising
 * Σ (yᵢ − xᵢ)² + λ Σ (Δᵖ xᵢ)², found from (I + λ DᵀD) x = y, a symmetric band p wide either side solved by LDLᵀ.
 * Where λ swamps the identity or a pivot is lost, the answer is scipy's limit: the least-squares polynomial of degree
 * p − 1. Pure.
 */

import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { dot, euclidean, transpose } from "./linear-algebra-math";
import { tallKeptSvd } from "./svd-math";

// The band, and the polynomial limit's sweeps, cost about n·(p + 1)² steps each; past this many the call is #NUM!,
// so a sheet cannot stall.
export const WHITTAKER_WORK_LIMIT = 4_000_000;
// scipy treats I + λDᵀD as λDᵀD once λ·ε passes this: the identity keeps fewer than about three bits.
const SWAMPED_IDENTITY = 8;
// A solve whose sum or length drifts by more than this share has lost its pivots without one turning negative.
const GROSS_DRIFT = 1e-6;
// Values are shifted by a power of two only as far as this exponent either side: headroom for the substitutions.
const SAFE_EXPONENT = 500;

/** The coefficients of the p-th forward difference, (−1)^(p−m) C(p, m) for m from 0 to p. */
export function differenceWeights(order: number): number[] {
  return Array.from({ length: order }).reduce<number[]>((weights) => [...weights, 0].map((weight, m) => (weights[m - 1] ?? 0) - weight), [1]);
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

/** Whether the smoothing of `count` values at `order` fits the work limit. */
export const fitsWorkLimit = (count: number, order: number): boolean => count * (order + 1) ** 2 <= WHITTAKER_WORK_LIMIT;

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

/** Whether a solve keeps the sum (1ᵀ(I + λDᵀD) = 1ᵀ) and does not lengthen the values (I + λDᵀD ≥ I). */
function isPlausible(smooth: readonly number[], values: readonly number[]): boolean {
  const total = (list: readonly number[]): number => list.reduce((sum, value) => sum + value, 0);
  const size = values.reduce((sum, value) => sum + Math.abs(value), 0);
  return Math.abs(total(smooth) - total(values)) <= GROSS_DRIFT * size && euclidean(smooth) <= (1 + GROSS_DRIFT) * euclidean(values);
}

/** The banded solve, or null where a pivot is not a positive finite number (scipy's LAPACK failure) or the answer
 *  shows that one was lost all the same. */
function bandedSolve(values: readonly number[], lambda: number, order: number): number[] | null {
  const factors = factored(penalisedBand(values.length, lambda, differenceWeights(order)));
  if (!factors.diagonal.every((pivot) => pivot > 0 && Number.isFinite(pivot))) return null;
  const smooth = solved(factors, order, values);
  return isPlausible(smooth, values) ? smooth : null;
}

const timesPowerOfTwo = (value: number, exponent: number): number => value * 2 ** Math.trunc(exponent / 2) * 2 ** (exponent - Math.trunc(exponent / 2));

/** The smooth of values within the safe exponents, which the linear solve and the polynomial both commute with. */
function shiftedSmooth(values: readonly number[], lambda: number, order: number): number[] {
  if (lambda * Number.EPSILON > SWAMPED_IDENTITY) return polynomialLimit(values, order);
  return bandedSolve(values, lambda, order) ?? polynomialLimit(values, order);
}

/** The Whittaker-Henderson smooth of `values` (more than `order` of them) with penalty `lambda`, 0 or more. A constant
 *  series is its own smooth. Values past the safe exponents are shifted by a power of two just inside them first, so
 *  neither end of the double range is lost in the substitutions. */
export function whittaker(values: readonly number[], lambda: number, order: number): number[] {
  const largest = values.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  if (lambda === 0 || values.every((value) => value === values[0])) return [...values];
  const exponent = Math.floor(Math.log2(largest));
  const shift = exponent - Math.min(SAFE_EXPONENT, Math.max(-SAFE_EXPONENT, exponent));
  const smooth = shiftedSmooth(
    values.map((value) => timesPowerOfTwo(value, -shift)),
    lambda,
    order,
  );
  return smooth.map((value) => timesPowerOfTwo(value, shift));
}
