/**
 * A Poisson/log fit's score per column, Σ x·w·(y − μ), summed exactly and rounded once, as a double times its own power
 * of two. Over merged rows each column's fixed Σ x·w·y is kept as exact pieces, less the rows' x·W·μ. Where every
 * factor and piece lies safely inside the doubles the terms are summed as plain doubles; scaled pieces otherwise. Pure.
 */

import { exactSum, productPieces, scaledOf, scaledSum, scaledSumOfProducts, type Piece } from "./exact-residual-math";
import { twoProduct, twoSum } from "./double-double-math";
import { timesPowerOfTwo, type ScaledNumber } from "./scaledNumber";
import { SMALLEST_NORMAL } from "./survreg-scaling";
import { nearOneExponent, scaledBy } from "./pairScale";
import type { CountRows } from "./glm-rows-math";
import type { GlmData } from "./glm-math";

/** Each score as a double times 2 to its own power, which its covariance term carries, so a score past the doubles
 *  whose move is not still moves, and one far below another column's is not lost beside it. */
export interface ScaledScores {
  scaled: number[];
  exponents: number[];
}

/** A count fit's Σ x·w·(y − μ) per column (the canonical link's w·g′ is the weight itself), divided by 2^exponent: the
 *  counts and means as they stand, x·w split exactly into two parts, summed exactly and divided once, so no term is
 *  lost before the sum, whether near the smallest double or beside a count near the largest. */
export function countScores(data: GlmData, means: readonly number[], exponent: number): ScaledScores {
  const sums = isCountRows(data) ? mergedCountSums(data, means) : rowCountSums(data, means);
  return { scaled: sums.map((sum) => sum.mantissa), exponents: sums.map((sum) => sum.exponent - exponent) };
}

const isCountRows = (data: GlmData): data is CountRows => "outcomeParts" in data;

/** Each column's fixed Σ x·w·y less Σ x·W·μ over the merged rows, summed exactly and rounded once. */
const mergedCountSums = (data: CountRows, means: readonly number[]): ScaledNumber[] =>
  data.design.map((column, at) => {
    const outcome = data.outcomeParts[at] ?? [];
    const plain = plainSum(outcome, column, data.weights, means);
    return plain ?? scaledSum([...outcome, ...column.flatMap((x, row) => meanPieces(x, data.weights[row] ?? 1, means[row] ?? 0))]);
  });

/** −x·w·μ exactly, as pieces. */
const meanPieces = (x: number, weight: number, mean: number): Piece[] =>
  mean === 0 ? [] : twoProduct(x, weight).flatMap((part) => (part === 0 ? [] : productPieces(scaledOf(part), scaledOf(-mean))));

/** Each column's Σ x·w·(y − μ) over the rows as given, summed exactly and rounded once. */
function rowCountSums(data: GlmData, means: readonly number[]): ScaledNumber[] {
  const values = [...data.ys, ...data.ys, ...means.map((mean) => -mean), ...means.map((mean) => -mean)];
  return data.design.map((column) => {
    const parts = column.map((x, row) => twoProduct(x, data.weights[row] ?? 1));
    const factors = [...parts.map(([high]) => high), ...parts.map(([, low]) => low)];
    return scaledSumOfProducts(0, [...factors, ...factors], values);
  });
}

// Factors within 2^±PLAIN_POWER multiply, rounding error included, inside the normal doubles, as exact-residual-math's
// plain path takes them; terms within 2^SUMMABLE_POWER sum exactly without overflow however many there are.
const PLAIN_POWER = 450;
const PLAIN_LIMIT = 2 ** PLAIN_POWER;
const SUMMABLE_LIMIT = 2 ** (2 * PLAIN_POWER);

const isPlain = (value: number): boolean => value === 0 || (Math.abs(value) <= PLAIN_LIMIT && Math.abs(value) >= 1 / PLAIN_LIMIT);

/** An outcome piece as the double it is exactly, or undefined where that double would round it or sum past range. */
function plainPiece([value, power]: Piece): number | undefined {
  const term = timesPowerOfTwo(value, power);
  return Math.abs(term) <= SUMMABLE_LIMIT && timesPowerOfTwo(term, -power) === value ? term : undefined;
}

/** The doubles a merged column's score sums exactly: the outcome pieces, and each x·W·μ's parts with their rounding
 *  errors; undefined where a factor or piece lies outside the plain range. */
function plainTerms(
  outcome: readonly Piece[],
  column: readonly number[],
  weights: readonly number[],
  means: readonly number[],
  shiftedMeans: readonly number[],
): number[] | undefined {
  const terms: number[] = [];
  const outcomeKept = outcome.every((piece) => {
    const term = plainPiece(piece);
    if (term !== undefined) terms.push(term);
    return term !== undefined;
  });
  if (!outcomeKept) return undefined;
  return column.every((x, row) => pushedMeanTerms(terms, x, weights[row] ?? 1, means[row] ?? 0, shiftedMeans[row] ?? 0)) ? terms : undefined;
}

/** Whether −x·w·μ's exact parts, μ shifted, were pushed onto `terms`: false where a factor or part lies outside the
 *  plain range, a mean the shift took to 0 included. */
function pushedMeanTerms(terms: number[], x: number, weight: number, mean: number, shiftedMean: number): boolean {
  if (x === 0 || mean === 0) return true;
  if (shiftedMean === 0 || !isPlain(x) || !isPlain(weight) || !isPlain(shiftedMean)) return false;
  const [high, low] = twoProduct(x, weight);
  if (!isPlain(high) || !isPlain(low)) return false;
  terms.push(...twoProduct(high, -shiftedMean));
  if (low !== 0) terms.push(...twoProduct(low, -shiftedMean));
  return true;
}

// A double's relative rounding.
const UNIT_ROUNDOFF = Number.EPSILON / 2;

/** Σ terms rounded once, from a running sum whose rounding errors are carried apart: their own rounding is at most
 *  (n·u)² of Σ|terms|, so where both ends of that interval round alike, that is the sum rounded once; else undefined. */
export function boundedSum(terms: readonly number[]): number | undefined {
  const running = { high: 0, low: 0, size: 0 };
  terms.forEach((term) => {
    const [sum, error] = twoSum(running.high, term);
    Object.assign(running, { high: sum, low: running.low + error, size: running.size + Math.abs(term) });
  });
  const { high, low, size } = running;
  const bound = (terms.length * UNIT_ROUNDOFF) ** 2 * size * 2;
  const widened = bound + 2 * UNIT_ROUNDOFF * (Math.abs(low) + bound);
  const [below, above] = [high + (low - widened), high + (low + widened)];
  return below === above && Number.isFinite(below) ? below : undefined;
}

// The largest exponent 2^−exponent is a normal double for, so one multiplication by it is exact wherever its product is.
const NORMAL_POWER = 1022;

/** values / 2^shift: one multiplication, exact wherever a product is plain, which is all the fast path takes. */
const shiftedBy = (values: readonly number[], shift: number): number[] =>
  shift === 0 ? [...values] : Math.abs(shift) <= NORMAL_POWER ? values.map((value) => value * 2 ** -shift) : scaledBy(values, shift);

/** The column's score summed as plain doubles, the means and outcome taken by the means' power of two near 1, where
 *  its terms are then plain and the sum is a normal double or 0. */
function plainSum(outcome: readonly Piece[], column: readonly number[], weights: readonly number[], means: readonly number[]): ScaledNumber | undefined {
  const shift = nearOneExponent(means);
  const shiftedOutcome = outcome.map(([value, power]): Piece => [value, power - shift]);
  const terms = plainTerms(shiftedOutcome, column, weights, means, shiftedBy(means, shift));
  if (terms === undefined) return undefined;
  const sum = boundedSum(terms) ?? exactSum(terms);
  if (sum === 0) return { mantissa: 0, exponent: 0 };
  return Math.abs(sum) >= SMALLEST_NORMAL && Number.isFinite(sum) ? scaledOf(sum, shift) : undefined;
}
