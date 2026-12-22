/**
 * Whittaker-Henderson smoothing as scipy's `signal.whittaker_henderson` with a given λ: the x minimising
 * Σ (yᵢ − xᵢ)² + λ Σ (Δᵖ xᵢ)², found from (I + λ DᵀD) x = y, a symmetric band p wide either side solved by LDLᵀ.
 * Where λ swamps the identity or a pivot is lost, the answer is scipy's limit: the least-squares polynomial of degree
 * p − 1. Pure.
 */

import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { polynomialAt, polynomialFit } from "./polynomial-math";

// The band costs about n·(p + 1)² steps; past this many the call is #NUM!, so a sheet cannot stall.
export const WHITTAKER_WORK_LIMIT = 10_000_000;
// scipy treats I + λDᵀD as λDᵀD once λ·ε passes this: the identity keeps fewer than about three bits.
const SWAMPED_IDENTITY = 8;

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

/** I + λ DᵀD for D the (size − p) × size p-th difference matrix. */
function penalisedBand(size: number, lambda: number, weights: readonly number[]): Band {
  const width = weights.length - 1;
  const lastRow = size - 1 - width;
  const entry = (i: number, k: number): number => {
    const rows = Array.from({ length: Math.max(0, Math.min(i - k, lastRow) - Math.max(0, i - width) + 1) }, (_, at) => Math.max(0, i - width) + at);
    const product = rows.reduce((sum, r) => sum + (weights[i - r] ?? 0) * (weights[i - k - r] ?? 0), 0);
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

/** The least-squares polynomial of degree order − 1 through the values at 0, 1, …, mapped onto [−1, 1] as numpy's
 *  Polynomial.fit does. */
function polynomialLimit(values: readonly number[], order: number): number[] {
  const scale = 2 / (values.length - 1);
  const xs = values.map((_, at) => at * scale - 1);
  const coefficients = polynomialFit({ xs, ys: values }, order - 1);
  return isSpreadsheetErrorValue(coefficients) ? values.map(() => Number.NaN) : xs.map((x) => polynomialAt(coefficients, x));
}

/** The banded solve, or null where a pivot is not a positive finite number (scipy's LAPACK failure). */
function bandedSolve(values: readonly number[], lambda: number, order: number): number[] | null {
  const factors = factored(penalisedBand(values.length, lambda, differenceWeights(order)));
  return factors.diagonal.every((pivot) => pivot > 0 && Number.isFinite(pivot)) ? solved(factors, order, values) : null;
}

const timesPowerOfTwo = (value: number, exponent: number): number => value * 2 ** Math.trunc(exponent / 2) * 2 ** (exponent - Math.trunc(exponent / 2));

/** The smooth of values scaled near 1, which the linear solve and the polynomial both commute with. */
function scaledSmooth(values: readonly number[], lambda: number, order: number): number[] {
  if (lambda * Number.EPSILON > SWAMPED_IDENTITY) return polynomialLimit(values, order);
  return bandedSolve(values, lambda, order) ?? polynomialLimit(values, order);
}

/** The Whittaker-Henderson smooth of `values` (more than `order` of them) with penalty `lambda`, 0 or more. The values
 *  are scaled by a power of two near 1 first, so neither end of the double range is lost in the substitutions. */
export function whittaker(values: readonly number[], lambda: number, order: number): number[] {
  const largest = values.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  if (lambda === 0 || largest === 0) return [...values];
  const exponent = Math.floor(Math.log2(largest));
  const smooth = scaledSmooth(
    values.map((value) => timesPowerOfTwo(value, -exponent)),
    lambda,
    order,
  );
  return smooth.map((value) => timesPowerOfTwo(value, exponent));
}
