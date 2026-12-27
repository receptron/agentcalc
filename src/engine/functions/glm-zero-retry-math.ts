/**
 * Which failed count fits GLM retries from coefficients of 0: two columns and no constant, every count lost beside 1
 * and either 0 or a normal double, and the rows with a positive count spanning both columns. A recession direction
 * must annihilate every positive count's row, so where those rows span the columns none exists and a finite maximum
 * does. And which retried fits it answers: those whose variance inflation is below LOGIT's limit by more than its
 * rounding. Pure.
 */

import { ddAdd, ddMultiply, ddNegate, ddOf, ddProduct, twoProduct, type DoubleDouble } from "./double-double-math";
import { ddExp, LN2_PAIR } from "./double-double-log-math";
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

// The share of a coefficient that one more Newton step, from its exact score, may move it for the fit to count as
// settled: LOGIT's step tolerance.
const SETTLED_STEP_SHARE = 1e-11;
// Past this |e^x|'s exponent ddExp leaves its domain; a row so far below the heaviest is under the pair's last digit.
const PAIR_EXP_REACH = 340;

/** Whether a retried fit is answered: one Newton step from its score, formed in double-double arithmetic, moves no
 *  coefficient by more than a small share of itself, and the inflation is below LOGIT's limit by more than its
 *  rounding. The fit's own doubles lose what the score reads in this range, the means below the normal doubles and
 *  differences in η below its rounding, so its settling test cannot vouch for it. */
export function retryCertified(
  ys: readonly number[],
  design: readonly (readonly number[])[],
  etas: readonly number[],
  coefficients: readonly number[],
): boolean {
  return inflationBound(design, etas) < MAX_INFLATION && newtonStepSettled(ys, design, coefficients);
}

/** Two columns' information Σw·x1², Σw·x1·x2, Σw·x2² and Σ|w·x1·x2| at weights e^(η − top), times a power of two,
 *  with each row's largest relative rounding and the most the rows' products can lose below the doubles, in those
 *  units. */
interface TwoColumnInformation {
  a: number;
  b: number;
  c: number;
  crossSize: number;
  rounding: number;
  underflow: number;
}

/** The two columns' information at weights e^η, or null where no row carries any. The weights are divided by the
 *  largest a row with a predictor carries, each column by a power of two near its largest entry and the entries by
 *  one near the largest: that leaves the inflation as it is and keeps every product inside the doubles. */
function twoColumnInformation(design: readonly (readonly number[])[], etas: readonly number[]): TwoColumnInformation | null {
  if (design.length !== RETRY_COLUMNS || !etas.every(Number.isFinite)) return null;
  const [first = [], second = []] = design.map((column) => unitColumn(column).column);
  const carries = etas.map((_, row) => (first[row] ?? 0) !== 0 || (second[row] ?? 0) !== 0);
  const top = etas.reduce((largest, eta, row) => (carries[row] === true ? Math.max(largest, eta) : largest), -Infinity);
  if (top === -Infinity) return null;
  const weights = etas.map((eta, row) => (carries[row] === true ? Math.exp(eta - top) : 0));
  const sums = informationSums(weights, first, second);
  const largest = Math.max(sums.a, sums.c);
  if (!(largest > 0)) return null;
  const entryPower = -Math.floor(Math.log2(largest));
  const scaled = (value: number): number => timesPowerOfTwo(value, entryPower);
  const farthest = etas.reduce((most, eta, row) => (carries[row] === true ? Math.max(most, top - eta) : most), 0);
  const rounding = Number.EPSILON * (ROUNDINGS_PER_ROW * etas.length + farthest);
  const underflow = scaled(etas.length * Number.MIN_VALUE);
  return { a: scaled(sums.a), b: scaled(sums.b), c: scaled(sums.c), crossSize: scaled(sums.crossSize), rounding, underflow };
}

/** Σw·x1², Σw·x1·x2, Σw·x2² and Σ|w·x1·x2|. */
function informationSums(weights: readonly number[], first: readonly number[], second: readonly number[]) {
  const products = (left: readonly number[], right: readonly number[]): number[] => weights.map((w, row) => w * (left[row] ?? 0) * (right[row] ?? 0));
  const sumOf = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);
  const cross = products(first, second);
  return { a: sumOf(products(first, first)), b: sumOf(cross), c: sumOf(products(second, second)), crossSize: sumOf(cross.map(Math.abs)) };
}

interface UnitColumn {
  column: number[];
  power: number;
}

/** A column divided by the power of two at or above its largest entry, and that power. */
function unitColumn(column: readonly number[]): UnitColumn {
  const largest = column.reduce((most, entry) => Math.max(most, Math.abs(entry)), 0);
  const power = largest > 0 && Number.isFinite(largest) ? Math.ceil(Math.log2(largest)) : 0;
  return { column: column.map((entry) => timesPowerOfTwo(entry, -power)), power };
}

/** ac, and the determinant ac − b² less every rounding the entries and it carry; that is not positive where ac is too
 *  near the doubles' floor for a two-product to hold its low part. */
function certainDeterminant({ a, b, c, crossSize, rounding, underflow }: TwoColumnInformation): { product: number; certain: number } {
  const [product, productLow] = twoProduct(a, c);
  if (product < SMALLEST_NORMAL / Number.EPSILON) return { product, certain: 0 };
  const [square, squareLow] = twoProduct(b, b);
  const determinant = product - square + (productLow - squareLow);
  const entryError = 2 * rounding * (product + Math.abs(b) * crossSize) + underflow * (a + c + 2 * crossSize + underflow);
  const error = entryError + DETERMINANT_ROUNDINGS * Number.EPSILON * (product + square) + Number.MIN_VALUE;
  return { product, certain: determinant - error };
}

/** An upper bound on the variance inflation ac/(ac − b²) of both coefficients; Infinity where no positive determinant
 *  is certain. */
export function inflationBound(design: readonly (readonly number[])[], etas: readonly number[]): number {
  const information = twoColumnInformation(design, etas);
  if (information === null) return Infinity;
  const { product, certain } = certainDeterminant(information);
  return certain > 0 ? product / certain : Infinity;
}

/** A row's count and its mean as a pair, both times 2^-shift, and its predictors in column units. */
interface ScaledRow {
  count: number;
  mean: DoubleDouble;
  predictors: readonly number[];
}

/** Whether one Newton step from the exact score at the coefficients moves each by at most its share. Each column is
 *  taken in units of a power of two, its coefficient in the inverse, and the counts and means are divided by the
 *  power of two nearest the largest mean a row with a predictor has: every step and coefficient then scales alike. */
export function newtonStepSettled(ys: readonly number[], design: readonly (readonly number[])[], coefficients: readonly number[]): boolean {
  if (design.length !== RETRY_COLUMNS || coefficients.length !== RETRY_COLUMNS) return false;
  const units = design.map(unitColumn);
  const unitCoefficients = coefficients.map((coefficient, at) => timesPowerOfTwo(coefficient, units[at]?.power ?? 0));
  const rows = scaledRows(ys, units, unitCoefficients);
  if (rows === null) return false;
  const step = newtonStep(rows);
  return step.every((move, at) => Number.isFinite(move) && Math.abs(move) <= SETTLED_STEP_SHARE * Math.abs(unitCoefficients[at] ?? 0));
}

/** The rows with a predictor, scaled; null where none has one or a scaled count leaves the doubles. */
function scaledRows(ys: readonly number[], units: readonly UnitColumn[], unitCoefficients: readonly number[]): ScaledRow[] | null {
  const predictorRows = ys.map((_, row) => units.map(({ column }) => column[row] ?? 0)).map((predictors, row) => ({ predictors, row }));
  const carrying = predictorRows.filter(({ predictors }) => predictors.some((x) => x !== 0));
  const etas = carrying.map(({ predictors }) => predictors.reduce((eta, x, at) => ddAdd(eta, ddProduct(unitCoefficients[at] ?? 0, x)), ddOf(0)));
  const top = etas.reduce((largest, eta) => Math.max(largest, eta.hi), -Infinity);
  if (!Number.isFinite(top)) return null;
  const shift = Math.round(top / Math.LN2);
  const rows = carrying.map(({ predictors, row }, at) => ({
    count: timesPowerOfTwo(ys[row] ?? 0, -shift),
    mean: shiftedExp(etas[at] ?? ddOf(0), shift),
    predictors,
  }));
  return rows.every(({ count }) => Number.isFinite(count)) ? rows : null;
}

/** e^(η − shift·ln 2) as a pair; a row too far below the heaviest is far under the pair's last digit. */
function shiftedExp(eta: DoubleDouble, shift: number): DoubleDouble {
  const reduced = ddAdd(eta, ddNegate(ddMultiply(ddOf(shift), LN2_PAIR)));
  if (reduced.hi < -PAIR_EXP_REACH) return ddOf(Math.exp(reduced.hi));
  const power = ddExp(reduced.hi);
  return ddAdd(power, ddOf(power.hi * reduced.lo));
}

/** The Newton step I⁻¹·s from the score s = Σ(y − μ)x, summed in pairs, and the information I = Σμ·x·xᵀ. */
function newtonStep(rows: readonly ScaledRow[]): number[] {
  const score = [0, 1].map((at) =>
    rows.reduce((total, { count, mean, predictors }) => ddAdd(total, ddMultiply(ddAdd(ddOf(count), ddNegate(mean)), ddOf(predictors[at] ?? 0))), ddOf(0)),
  );
  const entry = (left: number, right: number): number =>
    rows.reduce((total, { mean, predictors }) => total + mean.hi * (predictors[left] ?? 0) * (predictors[right] ?? 0), 0);
  const [a, b, c] = [entry(0, 0), entry(0, 1), entry(1, 1)];
  const [first = 0, second = 0] = score.map(({ hi, lo }) => hi + lo);
  const determinant = a * c - b * b;
  return [(c * first - b * second) / determinant, (a * second - b * first) / determinant];
}
