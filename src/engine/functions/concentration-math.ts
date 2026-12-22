/**
 * The rules of GINI, LORENZ, HHI, THEIL.INDEX, ABC.CLASS and RLE: the Gini coefficient as the area between the
 * Lorenz curve and the diagonal (R ineq's Gini, reldist's gini with weights), the Lorenz curve (ineq's Lc), the
 * Herfindahl-Hirschman index as the sum of squared shares (the DOJ's definition), Theil's T and L (PySAL's Theil,
 * a zero adding nothing to T), ABC classes by cumulative share, and R's rle. Values are not negative.
 */

import { DIV_ZERO_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { cellIdentity } from "./array-functions-math";

export const DEFAULT_ABC_CUTS: readonly number[] = [0.8, 0.95];
export type TheilKind = 0 | 1;
const FIRST_CLASS = "A".charCodeAt(0);

const total = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0);
function cumulative(values: readonly number[]): number[] {
  const sums: number[] = [];
  values.forEach((value, at) => sums.push((sums[at - 1] ?? 0) + value));
  return sums;
}

/** The values over the largest, which leaves every measure but HHI unchanged and keeps their sums within the doubles. */
const overLargest = (values: readonly number[]): number[] => {
  const largest = values.reduce((top, value) => Math.max(top, value), 0);
  return largest > 0 ? values.map((value) => value / largest) : [...values];
};

/** Why values cannot be measured: a negative one is #NUM!, all zero #DIV/0!. */
export function concentrationFailure(values: readonly number[]): SpreadsheetError | undefined {
  if (values.some((value) => value < 0)) return NUM_ERROR;
  return values.some((value) => value > 0) ? undefined : DIV_ZERO_ERROR;
}

const ascendingOrder = (values: readonly number[]): number[] => values.map((_, at) => at).toSorted((left, right) => (values[left] ?? 0) - (values[right] ?? 0));

/** The Lorenz curve's points from (0, 0): the cumulative share of the weight and of the weighted values, smallest first. */
function lorenzPoints(unscaled: readonly number[], unscaledWeights: readonly number[]): [number, number][] {
  const [values, weights] = [overLargest(unscaled), overLargest(unscaledWeights)];
  const order = ascendingOrder(values);
  const population = cumulative(order.map((at) => weights[at] ?? 0));
  const mass = cumulative(order.map((at) => (weights[at] ?? 0) * (values[at] ?? 0)));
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

/** The Herfindahl-Hirschman index: the shares squared and summed, in whatever unit they are given. */
export const herfindahl = (shares: readonly number[]): number => shares.reduce((sum, share) => sum + share * share, 0);

/** Theil's T (kind 0), the mean of (x/μ)·ln(x/μ), or L (kind 1), the mean log deviation ln(μ/x); a zero is #NUM! for L. */
export function theil(unscaled: readonly number[], kind: TheilKind): number | SpreadsheetError {
  const values = overLargest(unscaled);
  const mean = total(values) / values.length;
  if (kind === 1) return values.some((value) => value === 0) ? NUM_ERROR : total(values.map((value) => Math.log(mean / value))) / values.length;
  return total(values.map((value) => (value === 0 ? 0 : (value / mean) * Math.log(value / mean)))) / values.length;
}

/** Each value's class, "A" for the first cut: largest first, the cumulative share up to and including the
 *  value placed in the first class whose cut it does not pass; ties keep their order. */
export function abcClasses(unscaled: readonly number[], cuts: readonly number[]): string[] {
  const values = Number.isFinite(total(unscaled)) ? unscaled : overLargest(unscaled);
  const order = values.map((_, at) => at).toSorted((left, right) => (values[right] ?? 0) - (values[left] ?? 0));
  const shares = cumulative(order.map((at) => values[at] ?? 0)).map((sum, _, sums) => sum / (sums.at(-1) ?? 1));
  const classes: string[] = [];
  order.forEach((at, rank) => {
    const passed = cuts.filter((cut) => (shares[rank] ?? 0) > cut).length;
    classes[at] = String.fromCharCode(FIRST_CLASS + passed);
  });
  return classes;
}

/** Runs of equal values in order, compared as UNIQUE compares cells: each run's first value and its length. */
export function runLengths(cells: readonly CellValue[]): [CellValue, number][] {
  const runs: [CellValue, number][] = [];
  cells.forEach((cell, at) => {
    const last = runs.at(-1);
    if (last !== undefined && cellIdentity(cells[at - 1] ?? "") === cellIdentity(cell)) last[1] += 1;
    else runs.push([cell, 1]);
  });
  return runs;
}
