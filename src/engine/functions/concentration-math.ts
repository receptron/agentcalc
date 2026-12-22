/**
 * The rules of GINI, LORENZ, HHI, THEIL.INDEX, ABC.CLASS and RLE: the Gini coefficient as the area between the
 * Lorenz curve and the diagonal (R ineq's Gini, reldist's gini with weights), the Lorenz curve (ineq's Lc), the
 * Herfindahl-Hirschman index as the sum of squared shares (the DOJ's definition), Theil's T and L (PySAL's Theil,
 * a zero adding nothing to T), ABC classes by cumulative share, and R's rle. Values are not negative.
 */

import { DIV_ZERO_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { cellIdentity } from "./array-functions-math";
import { scaleExponent } from "./equilibration";
import { timesPowerOfTwo } from "./scaledNumber";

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
      sums.push(next + carried + dropped);
      return [next, carried + dropped];
    },
    [0, 0],
  );
  return sums;
}

/** The values times the power of two that brings the largest into [1, 2): exact, so shares and ties are kept and
 *  no sum leaves the doubles. */
function framed(values: readonly number[]): { values: number[]; shift: number } {
  const shift = -scaleExponent(values);
  return { values: values.map((value) => timesPowerOfTwo(value, shift)), shift };
}

/** Each weight × value over a power of two near the largest product, each factor scaled apart first so a product
 *  of a huge and a tiny number is neither lost nor infinite. */
/** A number as a mantissa in [1, 2) and its power of two. */
function factor(value: number): { mantissa: number; exponent: number } {
  const exponent = scaleExponent([value]);
  return { mantissa: timesPowerOfTwo(value, -exponent), exponent };
}

function relativeProducts(values: readonly number[], weights: readonly number[]): number[] {
  const factors = values.map((value, at) => {
    const [ofValue, ofWeight] = [factor(value), factor(weights[at] ?? 0)];
    return { mantissa: ofValue.mantissa * ofWeight.mantissa, exponent: ofValue.exponent + ofWeight.exponent };
  });
  const top = factors.reduce((largest, { mantissa, exponent }) => (mantissa > 0 ? Math.max(largest, exponent) : largest), Number.NEGATIVE_INFINITY);
  return factors.map(({ mantissa, exponent }) => (mantissa > 0 ? timesPowerOfTwo(mantissa, exponent - top) : 0));
}

/** Why values cannot be measured: a negative one is #NUM!, all zero #DIV/0!. */
export function concentrationFailure(values: readonly number[]): SpreadsheetError | undefined {
  if (values.some((value) => value < 0)) return NUM_ERROR;
  return values.some((value) => value > 0) ? undefined : DIV_ZERO_ERROR;
}

const ascendingOrder = (values: readonly number[]): number[] => values.map((_, at) => at).toSorted((left, right) => (values[left] ?? 0) - (values[right] ?? 0));

/** The Lorenz curve's points from (0, 0): the cumulative share of the weight and of the weighted values, smallest first. */
function lorenzPoints(values: readonly number[], weights: readonly number[]): [number, number][] {
  const order = ascendingOrder(values);
  const [scaledWeights, products] = [framed(weights).values, relativeProducts(values, weights)];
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

/** The Gini coefficient, twice the area between the diagonal and the Lorenz curve, as reldist's sum over its steps. */
export function gini(values: readonly number[], weights: readonly number[]): number {
  const points = lorenzPoints(values, weights);
  return points.slice(1).reduce((sum, [share, amount], at) => {
    const [previousShare, previousAmount] = points[at] ?? [0, 0];
    return sum + amount * previousShare - previousAmount * share;
  }, 0);
}

/** The Herfindahl-Hirschman index: the shares squared and summed, in whatever unit they are given, scaled apart
 *  and back in one rounding so neither tiny nor huge shares lose a representable total. */
export function herfindahl(shares: readonly number[]): number {
  const { values, shift } = framed(shares);
  return timesPowerOfTwo(total(values.map((share) => share * share)), -2 * shift);
}

/** ln(μ/x) from the framed mean and value, through logarithms when the framed value lost its digits below the normal doubles. */
const logOfMeanOver = (mean: number, framedValue: number, value: number, shift: number): number =>
  framedValue >= SMALLEST_NORMAL ? Math.log(mean / framedValue) : Math.log(mean) - shift * Math.LN2 - Math.log(value);

/** Theil's T (kind 0), the mean of (x/μ)·ln(x/μ), or L (kind 1), the mean log deviation ln(μ/x); a zero is #NUM! for L. */
export function theil(unscaled: readonly number[], kind: TheilKind): number | SpreadsheetError {
  const { values, shift } = framed(unscaled);
  const mean = total(values) / values.length;
  if (kind === 0) return total(values.map((value) => (value === 0 ? 0 : (value / mean) * Math.log(value / mean)))) / values.length;
  if (unscaled.some((value) => value === 0)) return NUM_ERROR;
  return total(unscaled.map((value, at) => logOfMeanOver(mean, values[at] ?? 0, value, shift))) / values.length;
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
