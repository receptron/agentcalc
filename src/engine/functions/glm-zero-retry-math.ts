/**
 * Which failed count fits GLM retries from coefficients of 0: two columns and no constant, every count lost beside 1
 * and either 0 or a normal double, and the rows with a positive count spanning both columns. A recession direction
 * must annihilate every positive count's row, so where those rows span the columns none exists and a finite maximum
 * does. And which retried fits it answers: those whose variance inflation is below LOGIT's limit by more than its
 * rounding. Pure.
 */

import { twoProduct } from "./double-double-math";
import { dyadicOf } from "./dyadic-sum-math";
import { constantEntry } from "./glm-settle-math";
import { MAX_INFLATION } from "./logit-math";
import { timesPowerOfTwo } from "./scaledNumber";
import { SMALLEST_NORMAL } from "./survreg-scaling";

// The columns the retry is bounded to, which a two-row determinant certifies.
const RETRY_COLUMNS = 2;

/** Whether a count is lost beside 1, as the counts far below the doubles' unit are, and is 0 or a normal double: a
 *  mean's rounding below the normal doubles is as large as a subnormal count, so its fit would settle off the maximum. */
const tinyNormalCount = (count: number): boolean => count === 0 || (count >= SMALLEST_NORMAL && 1 + count === 1);

/** a·d − b·c ≠ 0 exactly, the products formed in BigInt so neither rounds, overflows nor underflows. */
export function crossNonzero(a: number, b: number, c: number, d: number): boolean {
  const [left, right] = [productOf(a, d), productOf(b, c)];
  const power = Math.min(left.power, right.power);
  return left.integer << BigInt(left.power - power) !== right.integer << BigInt(right.power - power);
}

/** x·y exactly as integer · 2^power. */
function productOf(x: number, y: number): { integer: bigint; power: number } {
  const [first, second] = [dyadicOf(x), dyadicOf(y)];
  return { integer: first.integer * second.integer, power: first.power + second.power };
}

/** Whether the design rows of the positive counts span both columns: some row is not parallel to the first nonzero one. */
export function positiveRowsSpan(ys: readonly number[], design: readonly (readonly number[])[]): boolean {
  const [first = [], second = []] = design;
  const rows = ys.flatMap((y, row) => (y > 0 ? [[first[row] ?? 0, second[row] ?? 0]] : []));
  const pivot = rows.find(([x1 = 0, x2 = 0]) => x1 !== 0 || x2 !== 0);
  if (pivot === undefined) return false;
  const [p1 = 0, p2 = 0] = pivot;
  return rows.some(([x1 = 0, x2 = 0]) => crossNonzero(p1, p2, x1, x2));
}

/** Whether a count fit that failed from its usual start is retried from coefficients of 0. */
export function zeroRetryEligible(ys: readonly number[], design: readonly (readonly number[])[]): boolean {
  if (design.length !== RETRY_COLUMNS || constantEntry(design) !== null) return false;
  if (!design.every((column) => column.every(Number.isFinite))) return false;
  return ys.every(tinyNormalCount) && positiveRowsSpan(ys, design);
}

// The roundings, in units of ε, that one row's product and its place in a sum carry into an information entry, and
// the determinant's own, with room to spare.
const ROUNDINGS_PER_ROW = 4;
const DETERMINANT_ROUNDINGS = 4;

/** Whether a retried fit is answered: an inflation within its rounding of LOGIT's limit would answer in some units of
 *  x only. */
export const retryCertified = (design: readonly (readonly number[])[], etas: readonly number[]): boolean => inflationBound(design, etas) < MAX_INFLATION;

/** Two columns' information Σw·x1², Σw·x1·x2, Σw·x2², with Σ|w·x1·x2|, each row's largest relative rounding and the
 *  most a row's product can lose below the doubles. */
interface TwoColumnInformation {
  a: number;
  b: number;
  c: number;
  crossSize: number;
  rounding: number;
  underflow: number;
}

/** The two columns' information at weights e^η. The weights are divided by the largest and each column by a power of
 *  two near its largest entry, which leaves the inflation as it is and keeps every product inside the doubles. */
function twoColumnInformation(design: readonly (readonly number[])[], etas: readonly number[]): TwoColumnInformation {
  const top = etas.reduce((largest, eta) => Math.max(largest, eta), -Infinity);
  const weights = etas.map((eta) => Math.exp(eta - top));
  const [first = [], second = []] = design.map(unitColumn);
  const products = (left: readonly number[], right: readonly number[]): number[] => weights.map((w, row) => w * (left[row] ?? 0) * (right[row] ?? 0));
  const sumOf = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);
  const cross = products(first, second);
  const farthest = etas.reduce((most, eta) => Math.max(most, top - eta), 0);
  const rounding = Number.EPSILON * (ROUNDINGS_PER_ROW * etas.length + farthest);
  const underflow = etas.length * Number.MIN_VALUE;
  return { a: sumOf(products(first, first)), b: sumOf(cross), c: sumOf(products(second, second)), crossSize: sumOf(cross.map(Math.abs)), rounding, underflow };
}

/** A column divided by the power of two at or above its largest entry. */
function unitColumn(column: readonly number[]): number[] {
  const largest = column.reduce((most, entry) => Math.max(most, Math.abs(entry)), 0);
  const power = largest > 0 && Number.isFinite(largest) ? Math.ceil(Math.log2(largest)) : 0;
  return column.map((entry) => timesPowerOfTwo(entry, -power));
}

/** An upper bound on the variance inflation ac/(ac − b²) of both coefficients, from the determinant less every
 *  rounding the entries and it carry; Infinity where that leaves no positive determinant. */
export function inflationBound(design: readonly (readonly number[])[], etas: readonly number[]): number {
  if (design.length !== RETRY_COLUMNS || !etas.every(Number.isFinite)) return Infinity;
  const { a, b, c, crossSize, rounding, underflow } = twoColumnInformation(design, etas);
  const [product, productLow] = twoProduct(a, c);
  const [square, squareLow] = twoProduct(b, b);
  const determinant = product - square + (productLow - squareLow);
  const entryError = 2 * rounding * (product + Math.abs(b) * crossSize) + underflow * (a + c + 2 * crossSize + underflow);
  const error = entryError + DETERMINANT_ROUNDINGS * Number.EPSILON * (product + square);
  const certain = determinant - error;
  return certain > 0 ? product / certain : Infinity;
}
