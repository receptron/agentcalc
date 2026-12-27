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
// The share of a coefficient, in any unit of its x, that means rounded below the normal doubles may move it, under the digits an
// answer reports.
const ROUNDED_MEAN_SHARE = 1e-13;
const LOG_MIN_VALUE = Math.log(Number.MIN_VALUE);
// The roundings, in units of ε of the largest |η|, that forming η from x and the coefficients carries.
const PREDICTOR_ROUNDINGS = 4;

/** Whether a retried fit is answered: an inflation within its rounding of LOGIT's limit would answer in some units of
 *  x only, and means rounded below the normal doubles may have settled it off the maximum. */
export function retryCertified(design: readonly (readonly number[])[], etas: readonly number[], coefficients: readonly number[]): boolean {
  const information = twoColumnInformation(design, etas);
  if (information === null) return false;
  const { product, certain } = certainDeterminant(information);
  return certain > 0 && product / certain < MAX_INFLATION && roundedMeansHold(information, certain, coefficients);
}

/** Two columns' information Σw·x1², Σw·x1·x2, Σw·x2² and Σ|w·x1·x2| at weights e^(η − top), times 2^entryPower, with
 *  each row's largest relative rounding and the most the rows' products can lose below the doubles, in those units.
 *  Each column is x divided by 2^power, and roundedSizes are Σ|x / 2^power| over the rows whose mean is below the
 *  normal doubles; etaSize is the largest |η| of a row with a predictor. */
interface TwoColumnInformation {
  a: number;
  b: number;
  c: number;
  crossSize: number;
  rounding: number;
  underflow: number;
  top: number;
  powers: readonly number[];
  entryPower: number;
  roundedSizes: readonly number[];
  etaSize: number;
}

interface UnitColumn {
  column: number[];
  power: number;
}

/** The two columns' information at weights e^η, or null where no row carries any. The weights are divided by the
 *  largest a row with a predictor carries, each column by a power of two near its largest entry and the entries by
 *  one near the largest: that leaves the inflation as it is and keeps every product inside the doubles. */
function twoColumnInformation(design: readonly (readonly number[])[], etas: readonly number[]): TwoColumnInformation | null {
  if (design.length !== RETRY_COLUMNS || !etas.every(Number.isFinite)) return null;
  const units = design.map(unitColumn);
  const [first = [], second = []] = units.map(({ column }) => column);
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
  const rounded = etas.map((eta) => Math.exp(eta) < SMALLEST_NORMAL);
  const roundedSizes = [first, second].map((column) => column.reduce((total, x, row) => (rounded[row] === true ? total + Math.abs(x) : total), 0));
  const rounding = Number.EPSILON * (ROUNDINGS_PER_ROW * etas.length + farthest);
  const underflow = scaled(etas.length * Number.MIN_VALUE);
  const powers = units.map(({ power }) => power);
  const etaSize = etas.reduce((most, eta, row) => (carries[row] === true ? Math.max(most, Math.abs(eta)) : most), 0);
  return {
    a: scaled(sums.a),
    b: scaled(sums.b),
    c: scaled(sums.c),
    crossSize: scaled(sums.crossSize),
    rounding,
    underflow,
    top,
    powers,
    entryPower,
    roundedSizes,
    etaSize,
  };
}

/** Σw·x1², Σw·x1·x2, Σw·x2² and Σ|w·x1·x2|. */
function informationSums(weights: readonly number[], first: readonly number[], second: readonly number[]) {
  const products = (left: readonly number[], right: readonly number[]): number[] => weights.map((w, row) => w * (left[row] ?? 0) * (right[row] ?? 0));
  const sumOf = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);
  const cross = products(first, second);
  return { a: sumOf(products(first, first)), b: sumOf(cross), c: sumOf(products(second, second)), crossSize: sumOf(cross.map(Math.abs)) };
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

/** Whether each coefficient moves by at most its share from the means below the normal doubles: each such mean is off
 *  by at most the least subnormal, which moves the score by that times its row and the coefficients by the inverse
 *  information times that, e^-top · 2^(entryPower − power) · M⁻¹ · roundedSizes in the scaled units. */
function roundedMeansHold(information: TwoColumnInformation, certain: number, coefficients: readonly number[]): boolean {
  const { a, c, crossSize, rounding, underflow, top, powers, entryPower, roundedSizes } = information;
  const [first = 0, second = 0] = roundedSizes;
  // The entries' rounding, not only their value: a cross sum that cancels to 0 may still carry the other column's.
  const [aUpper, cUpper] = [a, c].map((entry) => entry * (1 + rounding) + underflow);
  const crossUpper = Math.abs(information.b) + rounding * crossSize + underflow;
  const reaches = [(cUpper ?? 0) * first + crossUpper * second, (aUpper ?? 0) * second + crossUpper * first];
  return reaches.every((reach, column) => {
    const logShift = LOG_MIN_VALUE - top + Math.LN2 * (entryPower - (powers[column] ?? 0)) + Math.log(reach / certain);
    return logShift <= Math.log(ROUNDED_MEAN_SHARE * resolvedSize(information, coefficients[column] ?? 0, powers[column] ?? 0));
  });
}

/** The least |β| can be once the part η cannot resolve is taken off: a change in β that moves no η by more than its
 *  rounding, at |x| above 2^(power − 1), is noise; 0 where nothing is left. */
function resolvedSize({ etaSize }: TwoColumnInformation, coefficient: number, power: number): number {
  const unresolved = timesPowerOfTwo(PREDICTOR_ROUNDINGS * Number.EPSILON * etaSize, 1 - power);
  return Math.max(Math.abs(coefficient) - unresolved, 0);
}
