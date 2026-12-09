/**
 * MEDIAN.WEIGHTED, PERCENTILE.WEIGHTED and STDEV.WEIGHTED over value–weight pairs already read.
 * The percentile is statsmodels' DescrStatsW.quantile definition (SAS's weighted one); the
 * standard deviation is DescrStatsW's std with its ddof.
 */

import { DIV_ZERO_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { weightedAverage, type Weighted } from "./sheets-statistics-math";

// pW lands on a cumulative weight when within this share of the total: statsmodels' 1e-10, but
// relative, so the answer does not depend on the unit the weights are written in. It is wide
// enough for a k typed to 15 digits (as 0.333333333333333 for a third) to land.
const BOUNDARY_TOLERANCE = 1e-10;
const MEDIAN_POINT = 0.5;
// A rescaled value and its deviation are within ±4, so their weighted sums stay finite below this.
const SAFE_WEIGHT_TOTAL = Number.MAX_VALUE / 16;

export interface CumulativePoint {
  value: number;
  cumulative: number;
}

const finiteOrNum = (value: number): number | SpreadsheetError => (Number.isFinite(value) ? value : NUM_ERROR);

/** A negative weight is #NUM!; weights adding to 0 (or none at all) #DIV/0!, past the largest number #NUM!. */
function totalWeight(pairs: readonly Weighted[]): number | SpreadsheetError {
  if (pairs.some((pair) => pair.weight < 0)) return NUM_ERROR;
  const total = pairs.reduce((sum, pair) => sum + pair.weight, 0);
  return total === 0 ? DIV_ZERO_ERROR : finiteOrNum(total);
}

/** The distinct values ascending, each with the weight of it and every smaller value; a value of
 *  weight 0 is left out. */
export function cumulativeWeights(pairs: readonly Weighted[]): CumulativePoint[] {
  const ascending = pairs.filter((pair) => pair.weight > 0).toSorted((left, right) => left.value - right.value);
  const distinct: Weighted[] = [];
  ascending.forEach((pair) => {
    const last = distinct.at(-1);
    if (last?.value === pair.value) distinct.splice(-1, 1, { value: pair.value, weight: last.weight + pair.weight });
    else distinct.push(pair);
  });
  const running = { total: 0 };
  return distinct.map((pair) => {
    running.total += pair.weight;
    return { value: pair.value, cumulative: running.total };
  });
}

/** The average of two values; halved first when their sum would pass the largest number. */
const midpoint = (left: number, right: number): number => (Number.isFinite(left + right) ? (left + right) / 2 : left / 2 + right / 2);

/** The point at `target` along the cumulative weights: the first value whose cumulative weight
 *  reaches it, or the average of that value and the next when the target lands on it exactly. */
function valueAtWeight(points: readonly CumulativePoint[], target: number, tolerance: number): number {
  const index = points.findIndex((point) => point.cumulative >= target - tolerance);
  const point = points[index] ?? points.at(-1);
  const next = points[index + 1];
  if (point === undefined) return Number.NaN;
  const lands = Math.abs(point.cumulative - target) <= tolerance;
  return lands && next !== undefined ? midpoint(point.value, next.value) : point.value;
}

/** The weighted k-th percentile, k from 0 to 1 (#NUM! outside, as PERCENTILE.INC). */
export function weightedPercentile(pairs: readonly Weighted[], k: number): number | SpreadsheetError {
  const total = totalWeight(pairs);
  if (typeof total !== "number") return total;
  if (!(k >= 0 && k <= 1)) return NUM_ERROR;
  const points = cumulativeWeights(pairs);
  // The ends are the first and last values by definition, whatever rounding does to W beside a weight
  // below the tolerance; inside, such a weight is within the tolerance of its neighbour's running weight.
  if (k === 0) return points[0]?.value ?? NUM_ERROR;
  if (k === 1) return points.at(-1)?.value ?? NUM_ERROR;
  return valueAtWeight(points, k * total, BOUNDARY_TOLERANCE * total);
}

export const weightedMedian = (pairs: readonly Weighted[]): number | SpreadsheetError => weightedPercentile(pairs, MEDIAN_POINT);

/** The values of weight above 0 brought within ±2 (divided by the largest magnitude, then taken from
 *  the first), so no square overflows and values that never vary give exactly 0; the weights are made
 *  shares of the total only when it is large enough for a weighted sum to overflow, since dividing
 *  small weights by it would lose them to underflow. */
function rescaled(pairs: readonly Weighted[], total: number): { scale: number; pairs: Weighted[]; weightUnit: number } {
  const weighted = pairs.filter((pair) => pair.weight > 0);
  const scale = Math.max(...weighted.map((pair) => Math.abs(pair.value))) || 1;
  const origin = (weighted[0]?.value ?? 0) / scale;
  const weightUnit = total > SAFE_WEIGHT_TOTAL ? total : 1;
  return { scale, pairs: weighted.map((pair) => ({ value: pair.value / scale - origin, weight: pair.weight / weightUnit })), weightUnit };
}

/** √(Σw(x − x̄)² / (Σw − ddof)), x̄ the weighted mean, over the values of weight above 0: ddof below 0
 *  is #NUM!, Σw − ddof at or below 0 #DIV/0!. */
export function weightedStdev(pairs: readonly Weighted[], ddof: number): number | SpreadsheetError {
  const total = totalWeight(pairs);
  if (typeof total !== "number") return total;
  if (!(ddof >= 0)) return NUM_ERROR;
  const freedom = total - ddof;
  if (freedom <= 0) return DIV_ZERO_ERROR;
  const { scale, pairs: scaled, weightUnit } = rescaled(pairs, total);
  const mean = weightedAverage(scaled);
  if (typeof mean !== "number") return mean;
  const squares = scaled.reduce((sum, pair) => sum + pair.weight * (pair.value - mean) ** 2, 0);
  // Square roots taken apart, as their product could underflow before the root brings it back.
  return finiteOrNum(scale * (Math.sqrt(squares) * Math.sqrt(weightUnit / freedom)));
}
