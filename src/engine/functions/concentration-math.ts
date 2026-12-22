/**
 * The rules of GINI, LORENZ, HHI, THEIL.INDEX, ABC.CLASS and RLE: the Gini coefficient as twice the area between
 * the Lorenz curve and the diagonal (R ineq's Gini, reldist's gini with weights), the Lorenz curve (ineq's Lc), the
 * Herfindahl-Hirschman index as the sum of squared shares (the DOJ's definition), Theil's T and L (PySAL's Theil,
 * a zero adding its limit 0 to T, where PySAL puts the smallest normal double in its place), ABC classes by cumulative share, and R's rle. Values are not negative.
 */

import { DIV_ZERO_ERROR, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { SparseGrid } from "../sparseCells";
import { blockFirstError } from "./cellBlock";
import type { CellValue } from "../types";
import { cellIdentity } from "./array-functions-math";
import { scaleExponent } from "./equilibration";
import { timesPowerOfTwo, type ScaledNumber } from "./scaledNumber";

export const DEFAULT_ABC_CUTS: readonly number[] = [0.8, 0.95];
export type TheilKind = 0 | 1;
const FIRST_CLASS = "A".charCodeAt(0);
const SMALLEST_NORMAL = 2 ** -1022;
// A share within this of a cut lands on it, as MEDIAN.WEIGHTED judges a boundary: a decimal cut such as 0.95 is no
// double, so a tie in decimals, such as the 19th of twenty equal values, is otherwise decided by rounding.
const CUT_TOLERANCE = 1e-10;
const total = (values: readonly number[]): number => cumulative(values).at(-1) ?? 0;

/** Running sums, each carrying what rounding dropped (Neumaier), so a sum of equal parts lands where the total does. */
function cumulative(values: readonly number[]): number[] {
  const sums: number[] = [];
  values.reduce(
    ([sum, carried], value) => {
      const next = sum + value;
      const dropped = Math.abs(sum) >= Math.abs(value) ? sum - next + value : value - next + sum;
      sums.push(next + (carried + dropped));
      return [next, carried + dropped];
    },
    [0, 0],
  );
  return sums;
}

/** The values times the power of two that brings the largest into [1, 2): exact unless a value falls below the normal
 *  doubles, so shares and ties are kept and
 *  no sum leaves the doubles. */
function framed(values: readonly number[]): { values: number[]; shift: number } {
  const shift = -scaleExponent(values);
  return { values: values.map((value) => timesPowerOfTwo(value, shift)), shift };
}

/** A number as a mantissa in [1, 2) and its power of two. */
function factor(value: number): ScaledNumber {
  const exponent = scaleExponent([value]);
  return { mantissa: timesPowerOfTwo(value, -exponent), exponent };
}

/** Each weight × value over a power of two near the largest product, each factor scaled apart first so a product of
 *  a huge and a tiny number is neither lost nor infinite before it is put in that common scale. */
function relativeProducts(values: readonly number[], weights: readonly number[]): { parts: number[]; top: number } {
  return inCommonFrame(values.map((value, at) => product([factor(value), factor(weights[at] ?? 0)])));
}

/** Scaled numbers as plain parts over one power of two, that of the largest, so they can be summed and scaled once. */
function inCommonFrame(factors: readonly ScaledNumber[]): { parts: number[]; top: number } {
  const top = factors.reduce((largest, { mantissa, exponent }) => (mantissa > 0 ? Math.max(largest, exponent) : largest), Number.NEGATIVE_INFINITY);
  return { parts: factors.map(({ mantissa, exponent }) => (mantissa > 0 ? timesPowerOfTwo(mantissa, exponent - top) : 0)), top };
}

const product = (factors: readonly ScaledNumber[]): ScaledNumber =>
  factors.reduce((whole, { mantissa, exponent }) => ({ mantissa: whole.mantissa * mantissa, exponent: whole.exponent + exponent }), {
    mantissa: 1,
    exponent: 0,
  });

/** Σ weight × value as a scaled number. */
function weightedMass(values: readonly number[], weights: readonly number[]): ScaledNumber {
  const { parts: products, top } = relativeProducts(values, weights);
  return factorAt(total(products), top);
}

/** A number times 2^exponent as a mantissa in [1, 2) and its power of two. */
function factorAt(value: number, exponent: number): ScaledNumber {
  const { mantissa, exponent: own } = factor(value);
  return { mantissa, exponent: own + exponent };
}

/** The weights summed before and after each place, and in all, each sum over its own power of two. */
function weightSums(weights: readonly number[]): { before: ScaledNumber[]; after: ScaledNumber[]; whole: ScaledNumber } {
  const before = runningSums(weights);
  return { before, after: runningSums(weights.toReversed()).toReversed(), whole: before.at(-1) ?? factor(0) };
}

interface RunningSum {
  sum: number;
  carried: number;
  exponent: number;
}

/** Adds a value to a compensated sum kept over its own power of two, halved only when the plain sum would overflow. */
function addScaled(running: RunningSum, value: number): RunningSum {
  const scaled = timesPowerOfTwo(value, -running.exponent);
  const next = running.sum + scaled;
  if (!Number.isFinite(next)) return addScaled({ sum: running.sum / 2, carried: running.carried / 2, exponent: running.exponent + 1 }, value);
  const dropped = Math.abs(running.sum) >= Math.abs(scaled) ? running.sum - next + scaled : scaled - next + running.sum;
  return { sum: next, carried: running.carried + dropped, exponent: running.exponent };
}

/** A running sum with its carried rounding added, both halved first where the plain total would overflow. */
function correctedSum({ sum, carried, exponent }: RunningSum): ScaledNumber {
  const corrected = sum + carried;
  return Number.isFinite(corrected) ? factorAt(corrected, exponent) : factorAt(sum / 2 + carried / 2, exponent + 1);
}

function runningSums(values: readonly number[]): ScaledNumber[] {
  const sums: ScaledNumber[] = [];
  values.reduce(
    (running: RunningSum, value) => {
      const next = addScaled(running, value);
      sums.push(correctedSum(next));
      return next;
    },
    { sum: 0, carried: 0, exponent: 0 },
  );
  return sums;
}

/** Why values cannot be measured: a negative one is #NUM!, all zero #DIV/0!. */
export const isMeasurable = (value: number): boolean => Number.isFinite(value) && value >= 0;

export function concentrationFailure(values: readonly number[]): SpreadsheetError | undefined {
  if (!values.every(isMeasurable)) return NUM_ERROR;
  return values.some((value) => value > 0) ? undefined : DIV_ZERO_ERROR;
}

const ascendingOrder = (values: readonly number[]): number[] => values.map((_, at) => at).toSorted((left, right) => (values[left] ?? 0) - (values[right] ?? 0));

/** The Lorenz curve's points from (0, 0): the cumulative share of the weight and of the weighted values, smallest first. */
function lorenzPoints(values: readonly number[], weights: readonly number[]): [number, number][] {
  const order = ascendingOrder(values);
  const [scaledWeights, { parts: products }] = [framed(weights).values, relativeProducts(values, weights)];
  const population = cumulative(order.map((at) => scaledWeights[at] ?? 0));
  const mass = cumulative(order.map((at) => products[at] ?? 0));
  const [people, amount] = [population.at(-1) ?? 1, mass.at(-1) ?? 1];
  return [[0, 0], ...population.map((count, at): [number, number] => [count / people, (mass[at] ?? 0) / amount])];
}

/** The Lorenz curve of equally weighted values. */
export const lorenzCurve = (values: readonly number[]): [number, number][] =>
  lorenzPoints(
    values,
    values.map(() => 1),
  );

/** The Gini coefficient as the weighted mean difference over twice the mean: each gap between adjacent values,
 *  smallest first, times the weight below and the weight above it, over the total weight and the weighted mass. Each
 *  term is a product of scaled factors, so none is lost however far values and weights are from 1 (up to the rounding
 *  of each into one common scale), and none is below 0; it equals twice the area between the diagonal and the Lorenz curve. */
export function gini(values: readonly number[], weights: readonly number[]): number {
  const order = ascendingOrder(values);
  const sorted = order.map((at) => values[at] ?? 0);
  const { before, after, whole } = weightSums(order.map((at) => weights[at] ?? 0));
  const below = product([whole, weightedMass(values, weights)]);
  const above = inCommonFrame(
    sorted.slice(1).map((value, at) => product([factor(value - (sorted[at] ?? 0)), before[at] ?? factor(0), after[at + 1] ?? factor(0)])),
  );
  return Math.min(1, timesPowerOfTwo(total(above.parts) / below.mantissa, above.top - below.exponent));
}

/** The Herfindahl-Hirschman index: the shares squared and summed, in whatever unit they are given, scaled apart
 *  and back in one rounding so neither tiny nor huge shares lose a representable total. */
export function herfindahl(shares: readonly number[]): number {
  const { values, shift } = framed(shares);
  return timesPowerOfTwo(total(values.map((share) => share * share)), -2 * shift);
}

const SERIES_BELOW = 1e-2;
// Past this |d|, 1 + d loses the digits of a value far below the mean, so the term is taken through x/μ itself.
const THROUGH_RATIO_BEYOND = 0.5;
// Sterbenz: a difference of two doubles within a factor of two of each other is exact.
const WITHIN_FACTOR = 2;
const SERIES_TERMS = 12;

/** Σ (−1)^n·dⁿ/divisor(n) from n = 2, smallest terms first. */
const alternatingSeries = (d: number, divisor: (power: number) => number): number =>
  Array.from({ length: SERIES_TERMS }, (_, at) => at + 2).reduceRight((sum, power) => sum + (-d) ** power / divisor(power), 0);

/** Theil's term about the mean, d = x/μ − 1: (1 + d)·ln(1 + d) − d for T and d − ln(1 + d) for L, both never below 0
 *  and summing to the index because the d sum to 0; by their series where the difference would round away. Far from
 *  the mean, (x/μ)·ln(x/μ) − d and d − ln(x/μ). */
function theilTerm(d: number, ratio: number, logRatio: number, kind: TheilKind): number {
  if (Math.abs(d) < SERIES_BELOW) return alternatingSeries(d, (power) => (kind === 0 ? power * (power - 1) : power));
  if (Math.abs(d) <= THROUGH_RATIO_BEYOND) return kind === 1 ? d - Math.log1p(d) : (1 + d) * Math.log1p(d) - d;
  if (kind === 1) return d - logRatio;
  return ratio === 0 ? -d : ratio * logRatio - d;
}

/** ln(μ/x) through logarithms, for a value that lost its digits below the normal doubles when framed. */
const logOfMeanOver = (mean: number, value: number, shift: number): number => Math.log(mean) - shift * Math.LN2 - Math.log(value);

/** Theil's T (kind 0), the mean of (x/μ)·ln(x/μ), or L (kind 1), the mean log deviation ln(μ/x); a zero is #NUM! for L. */
export function theil(unscaled: readonly number[], kind: TheilKind): number | SpreadsheetError {
  if (kind === 1 && unscaled.some((value) => value === 0)) return NUM_ERROR;
  if (unscaled.every((value) => value === unscaled[0])) return 0;
  const { values, shift } = framed(unscaled);
  const origin = closeOrigin(values);
  const offsets = values.map((value) => value - origin);
  const meanOffset = total(offsets) / values.length;
  const mean = origin === 0 ? meanOffset : origin + meanOffset;
  const terms = values.map((value, at) => {
    const d = ((offsets[at] ?? 0) - meanOffset) / mean;
    const logRatio = value < SMALLEST_NORMAL && (unscaled[at] ?? 0) > 0 ? -logOfMeanOver(mean, unscaled[at] ?? 0, shift) : Math.log(value / mean);
    return theilTerm(d, value / mean, logRatio, kind);
  });
  return total(terms) / values.length;
}

/** The first value when every value lies within a factor of two of it, so each offset from it is exact; 0 otherwise. */
function closeOrigin(values: readonly number[]): number {
  const first = values[0] ?? 0;
  return values.every((value) => value <= first * WITHIN_FACTOR && value * WITHIN_FACTOR >= first) ? first : 0;
}

/** Each value's class, "A" for the first cut: largest first, the cumulative share up to and including the
 *  value placed in the first class whose cut it does not pass; ties keep their order. */
export function abcClasses(unscaled: readonly number[], cuts: readonly number[]): string[] {
  const { values } = framed(unscaled);
  const order = values.map((_, at) => at).toSorted((left, right) => (values[right] ?? 0) - (values[left] ?? 0));
  const sums = cumulative(order.map((at) => values[at] ?? 0));
  const whole = sums.at(-1) ?? 1;
  const classes: string[] = [];
  order.forEach((at, rank) => {
    const passed = cuts.filter((cut) => (sums[rank] ?? 0) / whole > cut + CUT_TOLERANCE).length;
    classes[at] = String.fromCharCode(FIRST_CLASS + passed);
  });
  return classes;
}

/** Runs of equal values from pieces in order, each a cell and how many times it repeats, compared as UNIQUE
 *  compares cells: each run's first value and its length. */
export function runLengths(pieces: readonly (readonly [CellValue, number])[]): [CellValue, number][] {
  const runs: [CellValue, number][] = [];
  pieces.forEach(([cell, count]) => {
    const last = runs.at(-1);
    if (last !== undefined && cellIdentity(last[0]) === cellIdentity(cell)) last[1] += count;
    else runs.push([cell, count]);
  });
  return runs;
}

/** A one-row or one-column sparse series with a blank place answers its first error, else #VALUE!, without being laid
 *  out; undefined when every place holds a cell, so it is read whole. */
export function sparseSeriesFailure(sparse: SparseGrid): SpreadsheetError | undefined {
  if (sparse.places.length === sparse.size || sparse.fillers !== undefined) return undefined;
  return blockFirstError(sparse) ?? VALUE_ERROR;
}
